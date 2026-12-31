/**
 * Content script entry point.
 *
 * UX (in order of preference, falling through automatically):
 *
 *   1. Single persistent floating button (FAB) at bottom-left.
 *   2. On FAB click → AUTO detection (HTML chart → image chart).
 *   3. If AUTO finds nothing → automatically enter PICK MODE: a
 *      hover-highlight overlay invites the user to click the chart
 *      directly. We then use exactly that element.
 *   4. As a final last resort, the user can grant the optional
 *      `<all_urls>` permission to enable a full-viewport screenshot.
 *
 * Pick mode is the reliability win for sites where the chart lives
 * inside cross-origin iframes (AliExpress's localized hosts), shadow
 * roots, lazy-mounted tabs, or has otherwise-anonymous markup. The
 * user always has a manual way out.
 */
import { getAdapter } from './adapters/sites.js';
import generic from './adapters/generic.js';
import { autoFindSizeChart } from './autoChartExtractor.js';
import { messages, sendToBackground } from '@/lib/messages.js';
import { mountOverlay, mountSpinner, dismissOverlay } from './overlay.js';
import i18n, { isRtl } from '@/lib/i18n.js';

let _preferredUnits = 'cm';

const HOST = location.hostname;
const adapter = getAdapter(HOST);
const ANCHOR_MOUNTED_ATTR = 'data-dressapp-mounted';
const FAB_ID = 'dressapp-fab';
const INIT_FLAG = '__dressappContentInitialized';
const LOG_PREFIX = `[DressApp/${adapter.name}]`;
const isTopFrame = window === window.top;

function log(...args) {
  if (window.localStorage?.getItem('dressapp_debug')) console.info(LOG_PREFIX, ...args);
}

// ---------------------------------------------------------------------
// Legacy anchor button cleanup (keep only the single floating FAB)
// ---------------------------------------------------------------------
function removeLegacyAnchorButtons() {
  document.querySelectorAll('.dressapp-anchor-btn').forEach((btn) => btn.remove());
  document.querySelectorAll(`[${ANCHOR_MOUNTED_ATTR}]`).forEach((el) => {
    el.removeAttribute(ANCHOR_MOUNTED_ATTR);
  });
}

// ---------------------------------------------------------------------
// Persistent FAB (bottom-left corner) — top frame only
// ---------------------------------------------------------------------
function ensureFab() {
  if (!isTopFrame) return null;
  removeLegacyAnchorButtons();
  const existingFabs = document.querySelectorAll(`#${FAB_ID}, .dressapp-fab`);
  if (existingFabs.length > 0) {
    for (let i = 1; i < existingFabs.length; i += 1) {
      existingFabs[i].remove();
    }
    return existingFabs[0];
  }
  const fab = document.createElement('button');
  fab.id = FAB_ID;
  fab.type = 'button';
  fab.className = 'dressapp-fab';
  fab.setAttribute('aria-label', i18n.t('buttonFabAria', { defaultValue: 'Get DressApp size recommendation' }));
  fab.setAttribute('data-testid', 'dressapp-fab');
  fab.title = i18n.t('buttonFabTitle', { defaultValue: 'Click for a DressApp size recommendation. If we can\'t find the chart automatically, you\'ll be asked to click it.' });
  fab.innerHTML = `
    <span class="dressapp-fab-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2 9 8l-7 1 5 5-1 7 6-3 6 3-1-7 5-5-7-1z"></path>
      </svg>
    </span>
    <span class="dressapp-fab-label">${i18n.t('title', { defaultValue: 'DressApp' })}</span>
  `;
  fab.addEventListener('click', onAnalyze);
  document.body.appendChild(fab);
  return fab;
}

function hideFab() {
  const fab = document.getElementById(FAB_ID);
  if (fab) fab.style.opacity = '0';
}
function showFab() {
  const fab = document.getElementById(FAB_ID);
  if (fab) fab.style.opacity = '';
}

// ---------------------------------------------------------------------
// Image -> base64 helpers
// ---------------------------------------------------------------------
async function _fetchImageWithMime(img) {
  const src = img.currentSrc || img.src || img.dataset?.src || img.getAttribute('data-src');
  if (!src) return null;
  if (/^data:image\//i.test(src)) {
    const mimeMatch = src.match(/^data:(image\/[^;]+);base64,/i);
    return { b64: _stripDataPrefix(src), mime: mimeMatch?.[1] || 'image/jpeg' };
  }
  // First try background service worker fetch to bypass page CORS restrictions (e.g. alicdn, shein, cdn)
  try {
    const bgRes = await sendToBackground({ type: messages.FETCH_IMAGE_B64, url: src });
    if (bgRes?.ok && bgRes.image_b64) {
      return { b64: bgRes.image_b64, mime: bgRes.mime || 'image/jpeg' };
    }
  } catch (_) { /* fallback to fetch / canvas */ }
  try {
    const resp = await fetch(src, { credentials: 'omit', cache: 'force-cache' });
    if (resp.ok) {
      const blob = await resp.blob();
      return { b64: await blobToB64(blob), mime: blob.type || 'image/jpeg' };
    }
  } catch (_) { /* try canvas */ }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { b64: _stripDataPrefix(canvas.toDataURL('image/jpeg', 0.85)), mime: 'image/jpeg' };
  } catch (_) { return null; }
}

async function imageToB64Jpeg(img) {
  const res = await _fetchImageWithMime(img);
  return res?.b64 || null;
}

/**
 * Find the best <img> overlapping a viewport-coordinate crop rectangle
 * (including images inside same-origin iframes). Scores by coverage of
 * the user's crop rect so tall seller description images containing a
 * size chart at the top still match cleanly.
 */
function _findBestOverlappingImage(cropRect) {
  const cropArea = Math.max(1, cropRect.w * cropRect.h);
  const candidates = [];

  function collect(doc, offsetX, offsetY) {
    let imgs;
    try {
      imgs = doc.querySelectorAll('img');
    } catch (_) {
      return;
    }
    imgs.forEach((img) => {
      if (!_isVisible(img)) return;
      const r = img.getBoundingClientRect();
      const left = r.left + offsetX;
      const top = r.top + offsetY;
      const right = left + r.width;
      const bottom = top + r.height;
      const ix = Math.max(cropRect.x, left);
      const iy = Math.max(cropRect.y, top);
      const iw = Math.min(cropRect.x + cropRect.w, right) - ix;
      const ih = Math.min(cropRect.y + cropRect.h, bottom) - iy;
      if (iw <= 0 || ih <= 0) return;
      const interArea = iw * ih;
      const coverage = interArea / cropArea;
      const imgArea = Math.max(1, r.width * r.height);
      if (coverage >= 0.5) {
        candidates.push({ img, rect: { left, top, width: r.width, height: r.height }, coverage, imgArea });
      }
    });

    let iframes;
    try {
      iframes = doc.querySelectorAll('iframe');
    } catch (_) {
      return;
    }
    iframes.forEach((frame) => {
      if (!_isVisible(frame)) return;
      try {
        if (frame.contentDocument) {
          const fr = frame.getBoundingClientRect();
          collect(frame.contentDocument, offsetX + fr.left, offsetY + fr.top);
        }
      } catch (_) { /* cross-origin iframe */ }
    });
  }

  collect(document, 0, 0);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    if (Math.abs(b.coverage - a.coverage) > 0.05) return b.coverage - a.coverage;
    return a.imgArea - b.imgArea;
  });
  return candidates[0];
}

async function _cropImageElement(match, cropRect) {
  const { img, rect: imgRect } = match;
  const fetched = await _fetchImageWithMime(img);
  if (!fetched?.b64) return null;
  const loaded = await _loadImage(`data:${fetched.mime};base64,${fetched.b64}`);
  const scaleX = loaded.width / Math.max(1, imgRect.width);
  const scaleY = loaded.height / Math.max(1, imgRect.height);

  const ix = Math.max(cropRect.x, imgRect.left);
  const iy = Math.max(cropRect.y, imgRect.top);
  const iw = Math.min(cropRect.x + cropRect.w, imgRect.left + imgRect.width) - ix;
  const ih = Math.min(cropRect.y + cropRect.h, imgRect.top + imgRect.height) - iy;
  if (iw < 8 || ih < 8) return fetched.b64;

  const sx = Math.max(0, Math.round((ix - imgRect.left) * scaleX));
  const sy = Math.max(0, Math.round((iy - imgRect.top) * scaleY));
  const sw = Math.min(loaded.width - sx, Math.max(8, Math.round(iw * scaleX)));
  const sh = Math.min(loaded.height - sy, Math.max(8, Math.round(ih * scaleY)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fetched.b64;
  ctx.drawImage(loaded, sx, sy, sw, sh, 0, 0, sw, sh);
  return _stripDataPrefix(canvas.toDataURL('image/jpeg', 0.88));
}

async function blobToB64(blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onloadend = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
  return _stripDataPrefix(dataUrl);
}

function _stripDataPrefix(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const i = dataUrl.indexOf(',');
  return i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
}

/**
 * Capture a JPEG screenshot of the active tab's viewport.
 *
 * Returns either a base64 string (success) or
 * ``{ error: string, needs_permission?: boolean, stale_context?: boolean }``
 * (failure) so the caller can surface a meaningful diagnostic to the
 * user instead of the generic "couldn't capture this region" toast.
 */
async function _captureViewportWithPermission() {
  let cap = await sendToBackground({ type: messages.CAPTURE_VISIBLE_TAB });
  if (cap?.ok && cap.image_b64) return cap.image_b64;

  // Orphaned content script after extension reload — the SW connection
  // is dead. Page reload fixes it. Surface a distinct flag so the
  // caller can render a tailored "reload this tab" message.
  const errMsg = cap?.error || '';
  if (/extension context invalidated|message port closed|receiving end does not exist/i.test(errMsg)) {
    return {
      error: errMsg,
      stale_context: true,
    };
  }

  if (cap?.needs_permission || /<all_urls>|activeTab|host permission/i.test(errMsg)) {
    // Note: chrome.permissions.request is unavailable inside content scripts.
    // Return needs_permission so cropAndAnalyze falls back to direct image
    // fetching (via the service worker) or DOM table extraction.
    log('captureVisibleTab requires activeTab/<all_urls>; falling back', errMsg);
    return { error: errMsg || 'permission required', needs_permission: true };
  }
  log('captureVisibleTab unavailable', cap?.error);
  return {
    error: cap?.error || 'unknown captureVisibleTab failure',
    needs_permission: !!cap?.needs_permission,
  };
}

// ---------------------------------------------------------------------
// Visible-region scopes
// ---------------------------------------------------------------------
function findVisibleScopes() {
  const scopes = [];
  // 1. Modals, dialogs, drawers, and overlay popups
  document.querySelectorAll(
    '[role="dialog"], [aria-modal="true"], dialog[open], ' +
    '[class*=modal i], [class*=popup i], [class*=drawer i], [id*=modal i], [id*=popup i], ' +
    '[class*=layer i], [class*=overlay i], [class*=comet-v2 i], [class*=bundle i], [class*=quickview i]'
  ).forEach((el) => { if (_isVisible(el)) scopes.push(el); });

  // If an active modal / dialog is open on the page, the user is focused on it.
  // ONLY return the modal scopes so background feed products are NEVER touched.
  if (scopes.length > 0) {
    return Array.from(new Set(scopes));
  }

  // 2. Tab panels and description sections on standard product pages
  document.querySelectorAll(
    '[role="tabpanel"]:not([hidden]):not([aria-hidden="true"]), [class*=tab-panel i]:not([aria-hidden="true"])'
  ).forEach((el) => { if (_isVisible(el) && _intersectsViewport(el)) scopes.push(el); });
  document.querySelectorAll(
    '[id*=description i], [class*=description i], [id*=detail i], [class*=detail i], [class*=size-guide i], [class*=size-chart i]'
  ).forEach((el) => { if (_isVisible(el)) scopes.push(el); });
  return Array.from(new Set(scopes));
}

function _isVisible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  const cs = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
  if (!cs) return true;
  return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
}
function _intersectsViewport(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < (window.innerHeight || 1e6);
}

function findInScopes(detector) {
  const scopes = findVisibleScopes();
  if (scopes.length > 0) {
    for (const s of scopes) {
      const found = detector(s);
      if (found) return found;
    }
    // A modal or focused section is open!
    // Never fall back to document root because doing so scans background elements
    // from other products on the page (e.g. bundle deals / feed items).
    return null;
  }
  return detector(document) || null;
}

// ---------------------------------------------------------------------
// Auto analyze flow
// ---------------------------------------------------------------------
async function onAnalyze(ev) {
  ev?.preventDefault?.();
  ev?.stopPropagation?.();
  if (!isTopFrame) return;
  hideFab();
  mountSpinner();
  try {
    const isExtContext = typeof chrome !== 'undefined' && !!chrome.runtime?.sendMessage;
    const status = await sendToBackground({ type: messages.AUTH_STATUS });
    const statusErr = status?.error || '';
    if (
      (isExtContext && !chrome.runtime?.id) ||
      /extension context invalidated|message port closed|receiving end does not exist/i.test(statusErr)
    ) {
      mountOverlay({
        kind: 'warn',
        title: 'DressApp was just updated',
        message: 'Reload this tab (press F5 / ⌘R) so DressApp can re-attach to the page, then try again.',
        retry: () => { try { location.reload(); } catch { /* noop */ } },
        onDismiss: showFab,
      });
      return;
    }
    if (!status?.ok || !status.token) {
      mountOverlay({
        kind: 'auth',
        title: i18n.t('connectFirstTitle', { defaultValue: 'Connect DressApp first' }),
        message: i18n.t('connectFirstPrompt', { defaultValue: 'Open the DressApp extension popup and click "Connect to DressApp" to enable size recommendations.' }),
        onDismiss: showFab,
      });
      return;
    }

    _preferredUnits = status.user?.profile?.preferred_units === 'in' ? 'in' : 'cm';

    // Stage 1 & 2 (ported from mobile StoreWebViewBrowser): detect any open
    // chart (HTML table, ARIA/div grid, or size-chart <img>) — and if none is
    // open yet, automatically click the page's Size Guide / Size Chart link
    // across 11 languages, switch units, and poll for the modal to render.
    const auto = await autoFindSizeChart({
      preferredUnits: _preferredUnits,
      onStatus: (stage, label) => {
        if (stage === 'opening' && label) {
          mountSpinner(`Opening "${label}"…`);
        } else if (stage === 'reading') {
          mountSpinner(i18n.t('spinnerLoading', { defaultValue: 'DressApp is reading the size chart…' }));
        }
      },
    });
    log('autoFindSizeChart result', {
      found: auto.found,
      autoOpened: auto.autoOpened,
      triggerLabel: auto.triggerLabel,
      textLen: auto.text?.length || 0,
      imageCount: auto.imageEls?.length || 0,
      garmentType: auto.garmentType,
    });

    if (auto.text && auto.text.trim().length > 20) {
      const unitHeader = auto.chartUnits ? `Units: ${auto.chartUnits}\n` : '';
      await _sendForAnalysis({
        chart_text: `${unitHeader}${auto.text.trim()}`,
        garment_type: auto.garmentType || generic.detectGarmentType(document),
      });
      return;
    }

    if (auto.imageEls && auto.imageEls.length > 0) {
      for (const imgEl of auto.imageEls) {
        try {
          const b64 = await imageToB64Jpeg(imgEl);
          if (b64) {
            await _sendForAnalysis({
              chart_screenshot_b64: b64,
              garment_type: auto.garmentType || generic.detectGarmentType(document),
            });
            return;
          }
        } catch (e) {
          log('auto image fetch failed', e);
        }
      }
    }

    // Legacy site-adapter / generic fallback before entering manual crop mode
    let chartEl = findInScopes((doc) => adapter.detectChart(doc) || generic.detectChart(doc));
    let chartImg = chartEl ? null : findInScopes((doc) => generic.detectChartImage(doc));

    if (!chartEl && !chartImg) {
      _logDetectionDiagnostics();
      // No automatic match — invite the user to crop the chart manually.
      dismissOverlay();
      enterCropMode({ reason: 'auto-failed' });
      return;
    }

    // If we detected a chart image or element on screen, send its image directly (via background service worker)
    // or tightly crop its CSS rect from the viewport screenshot.
    if (chartImg) {
      try {
        let chart_screenshot_b64 = await imageToB64Jpeg(chartImg);
        if (chart_screenshot_b64) {
          await _sendForAnalysis({
            chart_screenshot_b64,
            garment_type: generic.detectGarmentType(document),
          });
          return;
        }
      } catch (e) {
        log('imageToB64Jpeg direct failed', e);
      }

      try {
        const r = chartImg.getBoundingClientRect();
        const rect = {
          x: Math.max(0, Math.floor(r.left)),
          y: Math.max(0, Math.floor(r.top)),
          w: Math.ceil(r.width),
          h: Math.ceil(r.height),
        };
        if (rect.w >= 32 && rect.h >= 32) {
          await cropAndAnalyze(rect, chartImg);
          return;
        }
      } catch { /* fall through to manual crop */ }

      dismissOverlay();
      enterCropMode({ reason: 'auto-no-image' });
      return;
    }

    if (chartEl) {
      // Try to capture the chart element's CSS rect as a tight crop.
      try {
        const r = chartEl.getBoundingClientRect();
        const rect = {
          x: Math.max(0, Math.floor(r.left)),
          y: Math.max(0, Math.floor(r.top)),
          w: Math.ceil(r.width),
          h: Math.ceil(r.height),
        };
        if (rect.w >= 32 && rect.h >= 32) {
          await cropAndAnalyze(rect, chartEl);
          return;
        }
      } catch { /* fall through to manual crop */ }
      dismissOverlay();
      enterCropMode({ reason: 'auto-no-rect' });
      return;
    }

    if (!chart_screenshot_b64) {
      dismissOverlay();
      enterCropMode({ reason: 'auto-no-image' });
      return;
    }

    await _sendForAnalysis({
      chart_screenshot_b64,
      garment_type: generic.detectGarmentType(document),
    });
  } catch (e) {
    mountOverlay({
      kind: 'error',
      title: 'Analysis failed',
      message: e?.message || String(e),
      retry: () => onAnalyze(),
      onDismiss: showFab,
    });
  }
}

async function _sendForAnalysis({ chart_screenshot_b64, chart_html, chart_text, garment_type }) {
  mountSpinner();
  const payload = {
    chart_screenshot_b64,
    chart_html,
    chart_text,
    garment_type: garment_type ?? generic.detectGarmentType(document),
    store: HOST.replace(/^www\./, ''),
    page_url: location.href,
    page_title: document.title,
    user_preferred_units: _preferredUnits,
  };
  log('analyze payload (preview)', {
    chart_screenshot_len: payload.chart_screenshot_b64?.length || 0,
    chart_text_len: payload.chart_text?.length || 0,
    garment_type: payload.garment_type,
    user_preferred_units: payload.user_preferred_units,
  });
  const r = await sendToBackground({ type: messages.ANALYZE_CHART, payload });
  if (!r?.ok) {
    mountOverlay({
      kind: 'error',
      title: 'Analysis failed',
      message: r?.error || 'Unknown error',
      retry: () => onAnalyze(),
      onDismiss: showFab,
    });
    return;
  }
  mountOverlay({
    kind: 'recommendation',
    result: r.result,
    store: payload.store,
    onDismiss: showFab,
    // If the recommendation came back without a size, give the user
    // a way to retry by picking the chart manually — the backend's
    // ``reasoning`` field already tells them *why* it couldn't pick.
    retry: r.result?.recommended_size ? null : () => enterCropMode({ reason: 'manual' }),
  });
}

function _logDetectionDiagnostics() {
  if (!window.localStorage?.getItem('dressapp_debug')) return;
  const imgs = Array.from(document.querySelectorAll('img'));
  const visImgs = imgs.filter(_isVisible);
  console.groupCollapsed(`${LOG_PREFIX} detection diagnostics`);
  console.log('total <img>:', imgs.length, 'visible:', visImgs.length);
  console.log('frames:', window.frames.length);
  visImgs.slice(0, 10).forEach((img, i) => {
    const r = img.getBoundingClientRect();
    console.log(`#${i}`, {
      area: Math.round(r.width * r.height),
      w: Math.round(r.width), h: Math.round(r.height),
      alt: img.alt?.slice(0, 60),
      src: (img.currentSrc || img.src || '').slice(0, 80),
    });
  });
  console.groupEnd();
}

// ---------------------------------------------------------------------
// Crop mode — user drags a rectangle around the chart, clicks Apply.
//
// Why crop:
//   * The chart is often a single <img> on the page that our heuristic
//     misses (e.g. AliExpress's seller-uploaded JPGs in cross-origin
//     iframes), and a viewport screenshot of the whole tab carries
//     too much noise (product photos, ads) for the OCR to focus.
//   * Letting the user define the exact rectangle gives the backend
//     the cleanest possible image to feed Gemma's chart-extraction
//     pass. It also works inside iframes, shadow roots, lazy-loaded
//     panels — anywhere a screenshot can reach.
// ---------------------------------------------------------------------
const CROP_BANNER_ID = 'dressapp-crop-banner';
const CROP_OVERLAY_ID = 'dressapp-crop-overlay';
const CROP_RECT_ID = 'dressapp-crop-rect';
let _cropActive = false;

function enterCropMode({ reason = 'manual' } = {}) {
  if (_cropActive) return;
  _cropActive = true;
  hideFab();
  dismissOverlay();

  // Banner with size readout + Apply / Cancel.
  const banner = document.createElement('div');
  banner.id = CROP_BANNER_ID;
  banner.className = 'dressapp-pick-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('data-testid', 'dressapp-crop-banner');
  if (isRtl(i18n.language)) {
    banner.dir = 'rtl';
  }
  banner.innerHTML = `
    <div class="dressapp-pick-text">
      <strong>${i18n.t('cropBannerTitle', { defaultValue: 'Drag a box around the size chart' })}</strong>
      <span data-role="hint">${reason === 'auto-failed' ? i18n.t('cropBannerHintAutoFailed', { defaultValue: "We couldn't find it automatically." }) : i18n.t('cropBannerHintDefault', { defaultValue: 'Drag corners or edges to refine. Click Apply.' })}</span>
    </div>
    <span class="dressapp-crop-size" data-testid="dressapp-crop-size" hidden>0×0</span>
    <button type="button" class="dressapp-pick-cancel" data-testid="dressapp-crop-cancel">${i18n.t('cropCancel', { defaultValue: 'Cancel' })}</button>
    <button type="button" class="dressapp-crop-apply" data-testid="dressapp-crop-apply" disabled>${i18n.t('cropApply', { defaultValue: 'Apply' })}</button>
  `;
  document.body.appendChild(banner);

  // Dim overlay covering the whole viewport.
  const dim = document.createElement('div');
  dim.id = CROP_OVERLAY_ID;
  dim.className = 'dressapp-crop-overlay';
  dim.setAttribute('aria-hidden', 'true');
  document.body.appendChild(dim);

  // The crop rectangle. Once the user has finished drawing it, we
  // mount 8 resize handles (NW/N/NE/E/SE/S/SW/W) inside it and let
  // them drag the rect around as a whole as well.
  const rectEl = document.createElement('div');
  rectEl.id = CROP_RECT_ID;
  rectEl.className = 'dressapp-crop-rect';
  rectEl.setAttribute('aria-hidden', 'true');
  rectEl.setAttribute('data-testid', 'dressapp-crop-rect');
  // Handles. Pointer-events:auto on each handle so they can be grabbed
  // even though the parent rect itself is non-interactive when idle.
  const HANDLE_KEYS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  HANDLE_KEYS.forEach((k) => {
    const h = document.createElement('div');
    h.className = `dressapp-crop-handle dressapp-crop-handle-${k}`;
    h.dataset.handle = k;
    rectEl.appendChild(h);
  });
  document.body.appendChild(rectEl);

  const applyBtn = banner.querySelector('[data-testid="dressapp-crop-apply"]');
  const cancelBtn = banner.querySelector('[data-testid="dressapp-crop-cancel"]');
  const sizeReadout = banner.querySelector('[data-testid="dressapp-crop-size"]');
  const hintEl = banner.querySelector('[data-role="hint"]');

  // Single rect-state object so each gesture mutates it in-place.
  let rect = null;            // { x, y, w, h } in CSS pixels
  let mode = 'idle';          // 'idle' | 'draw' | 'move' | 'resize-<handle>'
  let anchor = null;          // gesture-specific reference state

  function isOurChrome(t) { return banner === t || banner.contains(t); }
  function isOurRect(t)   { return rectEl === t || rectEl.contains(t); }

  function commitRect(next) {
    rect = _normaliseRect(next);
    rectEl.style.left = `${rect.x}px`;
    rectEl.style.top = `${rect.y}px`;
    rectEl.style.width = `${rect.w}px`;
    rectEl.style.height = `${rect.h}px`;
    rectEl.style.display = 'block';
    const big = rect.w >= 24 && rect.h >= 16;
    applyBtn.disabled = !big;
    sizeReadout.hidden = !big;
    sizeReadout.textContent = `${Math.round(rect.w)}×${Math.round(rect.h)}`;
    if (big && hintEl) hintEl.textContent = i18n.t('cropBannerHintDefault', { defaultValue: 'Drag corners or edges to refine. Click Apply.' });
  }

  function onDown(e) {
    if (e.button !== 0) return;
    if (isOurChrome(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    // Resize handle?
    if (e.target?.classList?.contains('dressapp-crop-handle')) {
      mode = `resize-${e.target.dataset.handle}`;
      anchor = { startX: e.clientX, startY: e.clientY, base: { ...rect } };
      return;
    }
    // Inside the rect (drag-to-move)?
    if (rect && isOurRect(e.target)) {
      mode = 'move';
      anchor = { startX: e.clientX, startY: e.clientY, base: { ...rect } };
      return;
    }
    // Anywhere else: start drawing a fresh rectangle.
    mode = 'draw';
    anchor = { startX: e.clientX, startY: e.clientY };
    commitRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
  }

  function onMove(e) {
    if (mode === 'idle') return;
    if (mode === 'draw') {
      const { startX, startY } = anchor;
      commitRect({
        x: Math.min(startX, e.clientX),
        y: Math.min(startY, e.clientY),
        w: Math.abs(e.clientX - startX),
        h: Math.abs(e.clientY - startY),
      });
      return;
    }
    if (mode === 'move') {
      const dx = e.clientX - anchor.startX;
      const dy = e.clientY - anchor.startY;
      const b = anchor.base;
      const x = Math.max(0, Math.min(window.innerWidth - b.w, b.x + dx));
      const y = Math.max(0, Math.min(window.innerHeight - b.h, b.y + dy));
      commitRect({ x, y, w: b.w, h: b.h });
      return;
    }
    if (mode.startsWith('resize-')) {
      const handle = mode.slice('resize-'.length);
      const dx = e.clientX - anchor.startX;
      const dy = e.clientY - anchor.startY;
      const b = anchor.base;
      let { x, y, w, h } = b;
      if (handle.includes('w')) { x = b.x + dx; w = b.w - dx; }
      if (handle.includes('e')) { w = b.w + dx; }
      if (handle.includes('n')) { y = b.y + dy; h = b.h - dy; }
      if (handle.includes('s')) { h = b.h + dy; }
      commitRect({ x, y, w, h });
    }
  }

  function onUp() {
    if (mode === 'idle') return;
    // If the user did a tiny click without dragging, treat it as a
    // false-start and reset the rect so the next drag starts fresh.
    if (mode === 'draw' && rect && (rect.w < 8 || rect.h < 8)) {
      rect = null;
      rectEl.style.display = 'none';
      applyBtn.disabled = true;
      sizeReadout.hidden = true;
    }
    mode = 'idle';
    anchor = null;
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
      showFab();
    } else if (e.key === 'Enter' && rect && !applyBtn.disabled) {
      e.preventDefault();
      void doApply();
    }
  }

  function cleanup() {
    _cropActive = false;
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('mouseup', onUp, true);
    document.removeEventListener('keydown', onKey, true);
    banner.remove();
    dim.remove();
    rectEl.remove();
  }

  async function doApply() {
    if (!rect) return;
    const r = rect;
    cleanup();
    await cropAndAnalyze(r);
  }

  applyBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void doApply();
  });
  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    cleanup();
    showFab();
  });

  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('mouseup', onUp, true);
  document.addEventListener('keydown', onKey, true);
}

/**
 * Clamp a rect to the viewport, keep w/h non-negative, and ensure
 * the rect always has positive dimensions so handle math stays sane
 * when the user drags one edge past its opposite (the rect "flips").
 */
function _normaliseRect({ x, y, w, h }) {
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  x = Math.max(0, x);
  y = Math.max(0, y);
  w = Math.min(window.innerWidth - x, Math.max(0, w));
  h = Math.min(window.innerHeight - y, Math.max(0, h));
  return { x, y, w, h };
}

/**
 * Capture the viewport, crop to the user's CSS-pixel rectangle, send
 * the result for analysis. The crop happens locally in a canvas so we
 * never ship the surrounding (potentially-sensitive) viewport content
 * to the backend — only the bounded chart region.
 *
 * Per product direction we ship the **screenshot only** (no HTML
 * extraction). The backend's Gemini 2.5 Flash vision call OCRs the
 * chart and returns the size recommendation in one shot.
 */
async function cropAndAnalyze(rect, targetEl = null) {
  mountSpinner();
  try {
    // Capture and crop the viewport screenshot for the vision call.
    const cap = await _captureViewportWithPermission();
    const screenshot = typeof cap === 'string' ? cap : null;
    const captureError = typeof cap === 'string' ? null : (cap?.error || 'no screenshot');
    const needsPermission = typeof cap === 'string' ? false : !!cap?.needs_permission;
    const staleContext = typeof cap === 'string' ? false : !!cap?.stale_context;
    let cropped = null;
    let fallbackHtml = null;
    let fallbackText = null;

    if (screenshot) {
      try {
        const dataUrl = `data:image/jpeg;base64,${screenshot}`;
        const img = await _loadImage(dataUrl);
        const dpr = window.devicePixelRatio || 1;
        const sx = Math.max(0, Math.round(rect.x * dpr));
        const sy = Math.max(0, Math.round(rect.y * dpr));
        const sw = Math.min(img.width - sx, Math.round(rect.w * dpr));
        const sh = Math.min(img.height - sy, Math.round(rect.h * dpr));
        if (sw >= 8 && sh >= 8) {
          const canvas = document.createElement('canvas');
          canvas.width = sw;
          canvas.height = sh;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
            cropped = _stripDataPrefix(canvas.toDataURL('image/jpeg', 0.88));
          }
        }
        if (window.localStorage?.getItem('dressapp_debug')) {
          console.info(LOG_PREFIX, 'crop sent', {
            cssRect: rect,
            sourceImg: { w: img.width, h: img.height },
            cropPx: { sx, sy, sw, sh },
            dpr,
            b64Len: cropped?.length || 0,
          });
        }
      } catch (e) {
        log('crop canvas failed', e);
      }
    } else {
      // Fallback 1: If the user cropped an <img> size chart, fetch that image
      // directly via the service worker (bypasses CORS and works without
      // captureVisibleTab / <all_urls> permission) and crop to their box.
      try {
        const directImg = targetEl?.tagName?.toLowerCase() === 'img'
          ? { img: targetEl, rect: targetEl.getBoundingClientRect() }
          : _findBestOverlappingImage(rect);
        if (directImg) {
          cropped = await _cropImageElement(directImg, rect);
        }
      } catch (e) {
        log('direct image crop fallback failed', e);
      }

      // Fallback 2: Extract HTML/text from the best matching DOM element
      if (!cropped) {
        try {
          let container = targetEl;
          if (!container) {
            let allEls = document.body.getElementsByTagName('*');
            let bestEl = document.body;
            let bestIou = 0;
            for (let i = 0; i < allEls.length; i++) {
              let el = allEls[i];
              let r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              let ix = Math.max(rect.x, r.left);
              let iy = Math.max(rect.y, r.top);
              let iw = Math.min(rect.x + rect.w, r.right) - ix;
              let ih = Math.min(rect.y + rect.h, r.bottom) - iy;
              if (iw > 0 && ih > 0) {
                let intersectionArea = iw * ih;
                let unionArea = (rect.w * rect.h) + (r.width * r.height) - intersectionArea;
                let iou = intersectionArea / unionArea;
                if (iou > bestIou) {
                  bestIou = iou;
                  bestEl = el;
                }
              }
            }
            container = bestEl;
            if (container && container.tagName && container.tagName.toLowerCase() === 'iframe') {
              try {
                if (container.contentDocument && container.contentDocument.body) {
                  container = container.contentDocument.body;
                }
              } catch (e) { /* cross-origin */ }
            }
          }
          if (container) {
            fallbackHtml = container.outerHTML;
            fallbackText = container.innerText || container.textContent;
          }
        } catch (e) {
          log('DOM extraction fallback failed', e);
        }
      }
    }

    if (!cropped && (!fallbackText || !fallbackText.trim())) {
      // Surface the actual underlying error so we can debug what's
      // blocking captureVisibleTab. Three known causes:
      //   1. Extension was reloaded → orphaned content script (stale_context).
      //   2. Tab screenshot needs activeTab/<all_urls> and no image/table was found.
      //   3. SW lifecycle issue / privileged content blocking capture.
      let title = 'Couldn\'t capture this region';
      let explainer;
      let retry = () => enterCropMode({ reason: 'manual' });
      if (staleContext) {
        title = 'DressApp was just updated';
        explainer = 'Reload this tab (press F5 / ⌘R) so DressApp can re-attach to the page, then retry the crop.';
        // The retry button should reload the page since reattaching
        // an orphaned content script isn't possible from inside it.
        retry = () => { try { location.reload(); } catch { /* noop */ } };
      } else if (needsPermission) {
        explainer = 'Chrome blocked the viewport screenshot on this site, and we could not read the chart image or table directly. Try drawing the box tightly over just the size chart image or table, then click Apply.';
      } else {
        explainer = `Browser blocked the screenshot: ${captureError}. Try reloading the tab and re-running the crop.`;
      }
      mountOverlay({
        kind: 'warn',
        title,
        message: explainer,
        retry,
        onDismiss: showFab,
      });
      return;
    }

    let sendHtml = fallbackHtml;
    let sendText = fallbackText;
    if (!sendHtml && targetEl) {
      try {
        const tbl = targetEl.tagName?.toLowerCase() === 'table' ? targetEl : targetEl.querySelector('table');
        if (tbl) {
          sendHtml = tbl.outerHTML;
          sendText = tbl.innerText || tbl.textContent;
        } else {
          sendHtml = targetEl.outerHTML;
          sendText = targetEl.innerText || targetEl.textContent;
        }
      } catch (_) {}
    }

    await _sendForAnalysis({
      chart_screenshot_b64: cropped,
      chart_html: sendHtml || null,
      chart_text: sendText || null,
      garment_type: generic.detectGarmentType(document),
    });
  } catch (e) {
    mountOverlay({
      kind: 'error',
      title: 'Analysis failed',
      message: e?.message || String(e),
      retry: () => cropAndAnalyze(rect, targetEl),
      onDismiss: showFab,
    });
  }
}

function _loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e?.message || 'image load failed');
    img.src = src;
  });
}

// ---------------------------------------------------------------------
// Mount lifecycle & Toggle State
// ---------------------------------------------------------------------
let widgetEnabled = true;

async function checkEnabledState() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(['widget_enabled']);
      widgetEnabled = res.widget_enabled !== false;
    } else {
      const res = localStorage.getItem('dressapp_widget_enabled');
      widgetEnabled = res !== 'false';
    }
  } catch (_) {
    widgetEnabled = true;
  }
}

function removeWidget() {
  document.querySelectorAll(`#${FAB_ID}, .dressapp-fab`).forEach((el) => el.remove());
  removeLegacyAnchorButtons();
  dismissOverlay();
}

let pending = false;
let mounting = false;
let rerunMount = false;
async function scheduleMount() {
  if (pending) return;
  if (mounting) {
    rerunMount = true;
    return;
  }
  pending = true;
  requestAnimationFrame(async () => {
    pending = false;
    mounting = true;
    try {
      await checkEnabledState();
      if (!widgetEnabled) {
        removeWidget();
        return;
      }
      ensureFab();
    } finally {
      mounting = false;
      if (rerunMount) {
        rerunMount = false;
        void scheduleMount();
      }
    }
  });
}

if (!window[INIT_FLAG]) {
  window[INIT_FLAG] = true;

  // Watch for storage changes in extension environment
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.widget_enabled) {
        widgetEnabled = changes.widget_enabled.newValue !== false;
        if (widgetEnabled) {
          void scheduleMount();
        } else {
          removeWidget();
        }
      }
    });
  }

  // Watch for postMessage changes in mobile/webview/bookmarklet environment
  window.addEventListener('message', async (e) => {
    if (!e.data) return;

    if (e.data.type === 'DRESSAPP_WIDGET_TOGGLE') {
      widgetEnabled = e.data.enabled !== false;
      if (widgetEnabled) {
        void scheduleMount();
      } else {
        removeWidget();
      }
    }

    if (e.data.type === 'DRESSAPP_EXT_TOKEN') {
      const isBookmarklet = typeof chrome === 'undefined' || !chrome.runtime?.sendMessage;
      if (isBookmarklet || e.data.ext_id === 'bookmarklet') {
        await sendToBackground({
          type: messages.RECEIVE_HANDOFF,
          payload: e.data
        });
      }
      void scheduleMount();
    }
  });

  const observer = new MutationObserver(scheduleMount);
  observer.observe(document.documentElement, { subtree: true, childList: true });
  void scheduleMount();

  // Support dynamic SPA transitions (e.g. user navigating between products on Shein, Zara, ASOS)
  window.addEventListener('popstate', scheduleMount);
  window.addEventListener('hashchange', scheduleMount);
  let _lastUrl = location.href;
  setInterval(() => {
    if (location.href !== _lastUrl) {
      _lastUrl = location.href;
      scheduleMount();
    }
  }, 1000);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !_cropActive) {
      dismissOverlay();
      if (widgetEnabled) showFab();
    }
  }, true);
} else {
  void scheduleMount();
}
