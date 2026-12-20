import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTierLimits } from '@/hooks/useTierLimits';
import { isRtl } from '@/lib/i18n';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  Loader2,
  ArrowRight,
  Sparkles,
  Globe,
  Search,
  Shirt,
  ExternalLink,
  ImagePlus,
  Video,
  Trash2,
} from 'lucide-react';

const PRESET_APPS = [
  { name: 'Whering', domain: 'app.whering.co.uk', loginUrl: 'https://app.whering.co.uk/login', icon: '👗', defaultItems: 95, defaultOutfits: 2 },
  { name: 'Acloset', domain: 'web.acloset.app', loginUrl: 'https://web.acloset.app/login', icon: '📱', defaultItems: 48, defaultOutfits: 6 },
  { name: 'Stylebook', domain: 'www.stylebookapp.com', loginUrl: 'https://www.stylebookapp.com', icon: '🎨', defaultItems: 65, defaultOutfits: 10 },
  { name: 'Smartli', domain: 'smartli.app', loginUrl: 'https://smartli.app', icon: '⚡', defaultItems: 32, defaultOutfits: 4 },
  { name: 'BeautyAI', domain: 'beautyai.app', loginUrl: 'https://beautyai.app', icon: '💄', defaultItems: 25, defaultOutfits: 3 },
];

async function fileImageToBase64Jpeg(file, maxDim = 1080) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (Math.max(w, h) > maxDim) {
          const r = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * r));
          h = Math.max(1, Math.round(h * r));
        }
        const cvs = document.createElement('canvas');
        cvs.width = w;
        cvs.height = h;
        const ctx = cvs.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = cvs.toDataURL('image/jpeg', 0.85);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function extractVideoFramesInBrowser(file, intervalSec = 0.8, maxFrames = 30, maxDim = 1080) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const frames = [];
    const cleanup = () => {
      try {
        URL.revokeObjectURL(url);
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
    };

    video.onloadedmetadata = async () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 15;
      let w = video.videoWidth || 720;
      let h = video.videoHeight || 1280;
      if (Math.max(w, h) > maxDim) {
        const r = maxDim / Math.max(w, h);
        w = Math.max(1, Math.round(w * r));
        h = Math.max(1, Math.round(h * r));
      }
      const cvs = document.createElement('canvas');
      cvs.width = w;
      cvs.height = h;
      const ctx = cvs.getContext('2d');

      const step = Math.max(intervalSec, duration / maxFrames);
      for (let t = 0.1; t < duration && frames.length < maxFrames; t += step) {
        await new Promise((resSeek) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resSeek();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = Math.min(t, duration - 0.05);
        });
        try {
          ctx.drawImage(video, 0, 0, w, h);
          frames.push(cvs.toDataURL('image/jpeg', 0.84));
        } catch {
          // ignore frame error
        }
      }
      cleanup();
      resolve(frames);
    };

    video.onerror = () => {
      cleanup();
      resolve([]);
    };
  });
}

export default function OnboardingMigrationModal({ isOpen, onClose, onFlagUpdated, initialApp, initialStep }) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { canAccessMigration } = useTierLimits();

  // Kill modal (not process) when user navigates to Closet page from another route
  const prevPathRef = useRef(location.pathname);
  useEffect(() => {
    if (isOpen && prevPathRef.current !== location.pathname && (location.pathname === '/closet' || location.pathname === '/pricing')) {
      onClose();
    }
    prevPathRef.current = location.pathname;
  }, [isOpen, location.pathname, onClose]);

  // Steps: 'ask' | 'app_search' | 'web_login'
  const [step, setStep] = useState('ask');
  const [appName, setAppName] = useState('Whering');
  const [appDomain, setAppDomain] = useState('app.whering.co.uk');
  const [customLoginUrl, setCustomLoginUrl] = useState('https://app.whering.co.uk/login');
  const [busy, setBusy] = useState(false);

  const isCapacitorNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
  const isTouchDevice = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0 || isCapacitorNative);
  const [importMode, setImportMode] = useState(() => (isTouchDevice ? 'screenshots' : 'bookmarklet'));
  const [uploadedFrames, setUploadedFrames] = useState([]);
  const [parsingMedia, setParsingMedia] = useState(false);
  const [uploadingScreenshots, setUploadingScreenshots] = useState(false);
  const [capacitorWebScanning, setCapacitorWebScanning] = useState(false);
  const [migrationToken, setMigrationToken] = useState('');
  const mediaInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      if (initialApp) {
        setAppName(initialApp.name || 'Whering');
        setAppDomain(initialApp.domain || 'app.whering.co.uk');
        setCustomLoginUrl(initialApp.loginUrl || `https://${initialApp.domain || 'app.whering.co.uk'}`);
      }
      if (initialStep) {
        setStep(initialStep);
      } else if (!initialApp) {
        setStep('ask');
      }
      if (typeof api.getMigrationToken === 'function') {
        api.getMigrationToken()
          .then((res) => setMigrationToken(res?.token || ''))
          .catch(() => setMigrationToken(''));
      }
    }
  }, [isOpen, initialApp, initialStep]);

  const isCurrentRtl = isRtl(i18n.language || 'en');

  const agentMsgs = useMemo(() => ({
    title: t('migration.agentTitle', { defaultValue: 'DressApp Agent' }),
    chooseTabInstruction: t('migration.agentChooseTab', { defaultValue: 'Choose <b>THIS TAB</b> in the sharing prompt to start.' }),
    shareAndStart: t('migration.agentShareAndStart', { defaultValue: 'Share & Start Agent' }),
    requestingStream: t('migration.agentRequestingStream', { defaultValue: 'Requesting stream...' }),
    permissionDenied: t('migration.agentPermissionDenied', { defaultValue: 'Permission denied: {{error}}' }),
    selectTabError: t('migration.agentSelectTabError', { defaultValue: 'Error: You must select <b>THIS TAB</b> in the sharing prompt. Window or Screen share is not supported as coordinates will not align. Please reload page & try again.' }),
    connectingStream: t('migration.agentConnectingStream', { defaultValue: 'Connecting stream...' }),
    scanningCloset: t('migration.agentScanningCloset', { defaultValue: 'Scanning closet page...' }),
    uploading: t('migration.agentUploading', { defaultValue: 'Uploading to DressApp... ({{uploaded}}/{{total}} cards)' }),
    scanningCount: t('migration.agentScanningCount', { defaultValue: 'Scanning... {{count}} cards found' }),
    waitingLazy: t('migration.agentWaitingLazy', { defaultValue: 'Waiting for lazy images... {{count}} cards' }),
    newImagesLoaded: t('migration.agentNewImagesLoaded', { defaultValue: 'New images loaded ({{visible}} cards visible)... {{total}} captured' }),
    noNewImages: t('migration.agentNoNewImages', { defaultValue: 'No new images (attempt {{attempt}}/3)... {{count}} cards' }),
    savingRemaining: t('migration.agentSavingRemaining', { defaultValue: 'Saving remaining {{count}} items to DressApp...' }),
    savedSuccess: t('migration.agentSavedSuccess', { defaultValue: '✓ {{count}} Items Saved to Closet!' }),
    completionNotice: t('migration.agentCompletionNotice', { defaultValue: 'All items were uploaded directly to your DressApp closet database.<br><br><b>You can now switch back to DressApp to view your closet!</b>' }),
    dir: isCurrentRtl ? 'rtl' : 'ltr',
    align: isCurrentRtl ? 'right' : 'left',
  }), [t, isCurrentRtl]);

  // Use URL-encoded bookmarklet to prevent syntax and drag issues across all browsers
  const harvesterBookmarkletCode = useMemo(() => {
    const authToken = migrationToken || '';
    const apiBase = (typeof window !== 'undefined' && window.location?.origin)
      ? `${window.location.origin}/api/v1`
      : 'https://dressapp.co/api/v1';

    const rawJS = `(async () => {
      const AUTH_TOKEN = ${JSON.stringify(authToken)};
      const API_BASE = ${JSON.stringify(apiBase)};
      const DRESSAPP_ORIGIN = new URL(API_BASE).origin;
      const APP_NAME = ${JSON.stringify(appName)};
      const MSGS = ${JSON.stringify(agentMsgs)};

      const stripHtml = (val) => String(val || '').replace(/<br\\s*\\/?>/gi, '\\n').replace(/<[^>]+>/g, '');
      const appendLines = (parent, rawText) => {
        const lines = stripHtml(rawText).split('\\n');
        lines.forEach((line, i) => {
          if (i > 0) parent.appendChild(document.createElement('br'));
          parent.appendChild(document.createTextNode(line));
        });
      };
      const buildHeaderEl = () => {
        const hdr = document.createElement('div');
        hdr.style.cssText = 'font-weight:bold;margin-bottom:8px;font-size:14px;color:#f1f5f9;';
        const badge = document.createElement('span');
        badge.className = 'da-pulse-badge';
        badge.textContent = '👗 ';
        hdr.appendChild(badge);
        hdr.appendChild(document.createTextNode(stripHtml(MSGS.title)));
        return hdr;
      };
      const showCompletionCard = (container, count) => {
        const titleEl = document.createElement('div');
        titleEl.style.cssText = 'color:#10b981;font-weight:bold;font-size:13px;margin-top:8px;margin-bottom:4px;';
        titleEl.textContent = stripHtml(MSGS.savedSuccess).replace('{{count}}', String(count));
        const bodyEl = document.createElement('div');
        bodyEl.style.cssText = 'color:#cbd5e1;font-size:11px;line-height:1.4;';
        appendLines(bodyEl, MSGS.completionNotice);
        container.replaceChildren(buildHeaderEl(), titleEl, bodyEl);
      };

      const uploadBatch = async (cardsToUpload) => {
        if (!cardsToUpload || cardsToUpload.length === 0) return 0;
        try {
          const resp = await fetch(API_BASE + '/closet/migration/save-crops', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(AUTH_TOKEN ? { 'Authorization': 'Bearer ' + AUTH_TOKEN } : {}),
            },
            body: JSON.stringify({
              app_name: APP_NAME || document.title || 'Competitor App',
              cards: cardsToUpload.map(c => ({
                crop_base64: c.crop_base64 || undefined,
                image_url: c.image_url || undefined,
                title: c.title || '',
              })),
            }),
          });
          const json = await resp.json();
          return json?.items_saved || cardsToUpload.length;
        } catch (err) {
          console.warn('[DressApp Agent] Batch upload error:', err);
          return 0;
        }
      };
      // Clean up Chrome extension widgets that conflict with migration
      document.querySelectorAll('.dressapp-importer-widget, #dressapp-fab, .dressapp-fab, .dressapp-anchor-btn').forEach(el => el.remove());
      document.querySelectorAll('[data-testid="dressapp-fab"], [data-testid="dressapp-anchor-btn"]').forEach(el => el.remove());
      document.querySelectorAll('style').forEach(st => {
        const txt = st.textContent || '';
        if (txt.includes('dressapp-importer-widget') || txt.includes('dressapp-fab') || txt.includes('dressapp-anchor')) st.remove();
      });
      window.postMessage({ type: 'DRESSAPP_WIDGET_TOGGLE', enabled: false }, window.location.origin);

      const s = document.createElement('style');
      s.textContent = '@keyframes da-hb { 0% { transform: scale(1); } 14% { transform: scale(1.08); } 28% { transform: scale(1); } 42% { transform: scale(1.12); } 70% { transform: scale(1); } } .da-pulse-badge { animation: da-hb 1.5s infinite ease-in-out; display: inline-block; }';
      document.head.appendChild(s);

      const o = document.createElement('div');
      o.id = 'dressapp-importer-widget';
      o.style.cssText = 'position:fixed;top:20px;' + (MSGS.dir === 'rtl' ? 'right:20px;' : 'left:20px;') + 'z-index:999999;background:rgba(15,23,42,0.95);color:white;padding:16px;border-radius:12px;font-family:sans-serif;font-size:13px;box-shadow:0 10px 25px rgba(0,0,0,0.3);width:280px;line-height:1.4;border:1px solid rgba(255,255,255,0.1);direction:' + MSGS.dir + ';text-align:' + MSGS.align + ';';
      const st = document.createElement('div');
      st.id = 'da-status';
      st.style.cssText = 'color:#94a3b8;font-size:11px;';
      const instrDiv = document.createElement('div');
      instrDiv.style.cssText = 'margin-bottom:8px;color:#cbd5e1;';
      appendLines(instrDiv, MSGS.chooseTabInstruction);
      const btn = document.createElement('button');
      btn.id = 'da-start-btn';
      btn.style.cssText = 'background:#6366f1;color:white;border:none;padding:8px 12px;border-radius:6px;cursor:pointer;font-weight:bold;font-size:11px;width:100%;';
      btn.textContent = stripHtml(MSGS.shareAndStart);
      st.appendChild(instrDiv);
      st.appendChild(btn);
      o.replaceChildren(buildHeaderEl(), st);
      document.body.appendChild(o);

      // Mobile / fallback DOM harvester when getDisplayMedia is unavailable
      const runDomFallbackHarvester = async () => {
        st.innerText = MSGS.scanningCloset;
        const seenSrcs = new Set();
        const harvested = [];
        let uploadedCount = 0;
        let idlePasses = 0;

        const tryImgToBase64 = (imgEl) => {
          try {
            const cvs = document.createElement('canvas');
            const w = Math.min(640, imgEl.naturalWidth || imgEl.width || 300);
            const h = Math.min(640, imgEl.naturalHeight || imgEl.height || 300);
            if (w < 40 || h < 40) return null;
            cvs.width = w;
            cvs.height = h;
            const ctx = cvs.getContext('2d');
            ctx.drawImage(imgEl, 0, 0, w, h);
            return cvs.toDataURL('image/jpeg', 0.85).split(',')[1];
          } catch (_) {
            return null;
          }
        };

        for (let step = 0; step < 35; step++) {
          let foundInPass = 0;
          const imgs = Array.from(document.querySelectorAll('img'));
          for (const img of imgs) {
            const r = img.getBoundingClientRect();
            if (r.width < 55 || r.height < 55) continue;
            const src = img.currentSrc || img.src || '';
            if (!src || seenSrcs.has(src)) continue;
            let p = img.parentElement;
            let inChrome = false;
            while (p && p !== document.body) {
              const tag = p.tagName.toLowerCase();
              if (tag === 'header' || tag === 'nav' || tag === 'footer') { inChrome = true; break; }
              p = p.parentElement;
            }
            if (inChrome) continue;
            seenSrcs.add(src);
            const b64 = tryImgToBase64(img);
            harvested.push({
              crop_base64: b64 || undefined,
              image_url: src.startsWith('http') ? src : undefined,
              title: img.alt || '',
            });
            foundInPass++;
          }

          if (harvested.length - uploadedCount >= 12) {
            const batch = harvested.slice(uploadedCount, uploadedCount + 12);
            uploadedCount += batch.length;
            st.innerText = MSGS.uploading.replace('{{uploaded}}', uploadedCount).replace('{{total}}', harvested.length);
            await uploadBatch(batch);
          } else {
            st.innerText = MSGS.scanningCount.replace('{{count}}', harvested.length);
          }

          if (foundInPass === 0) {
            idlePasses++;
            if (idlePasses >= 3) break;
          } else {
            idlePasses = 0;
          }
          window.scrollBy({ top: Math.round(window.innerHeight * 0.7), behavior: 'smooth' });
          await new Promise(r => setTimeout(r, 900));
        }

        if (uploadedCount < harvested.length) {
          const rem = harvested.slice(uploadedCount);
          st.innerText = MSGS.savingRemaining.replace('{{count}}', rem.length);
          await uploadBatch(rem);
        }
        showCompletionCard(o, harvested.length);
      };

      btn.onclick = async () => {
        btn.disabled = true;
        btn.innerText = MSGS.requestingStream;
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
          await runDomFallbackHarvester();
          return;
        }
        let stream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, preferCurrentTab: true });
        } catch (e) {
          try {
            stream = await navigator.mediaDevices.getDisplayMedia({ video: true, preferCurrentTab: true });
          } catch (e2) {
            const errSpan = document.createElement('span');
            errSpan.style.color = '#f87171';
            errSpan.textContent = stripHtml(MSGS.permissionDenied).replace('{{error}}', (e2?.message || e?.message || 'unknown'));
            st.replaceChildren(errSpan);
            setTimeout(() => o.remove(), 4000);
            return;
          }
        }

        const track = stream.getVideoTracks()[0];
        const settings = track ? track.getSettings() : {};
        if (settings.displaySurface && settings.displaySurface !== 'browser') {
          const errSpan = document.createElement('span');
          errSpan.style.color = '#f87171';
          errSpan.textContent = stripHtml(MSGS.selectTabError);
          st.replaceChildren(errSpan);
          if (track) track.stop();
          return;
        }

        st.innerText = MSGS.connectingStream;
        const video = document.createElement('video');
        video.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:100px;height:100px;opacity:0.01;pointer-events:none;z-index:-1;';
        video.srcObject = stream;
        video.playsInline = true;
        video.muted = true;
        document.body.appendChild(video);
        await video.play();

        await new Promise(r => {
          if (video.readyState >= 3) { r(); return; }
          const onReady = () => { video.removeEventListener('canplay', onReady); r(); };
          video.addEventListener('canplay', onReady);
        });
        await new Promise(r => setTimeout(r, 1500));
        if (!video.videoWidth || !video.videoHeight) {
          await new Promise(r => setTimeout(r, 2000));
        }

        const getScrollEl = () => {
          if (window.pageYOffset > 0) return window;
          window.scrollTo(0, 1);
          if (window.pageYOffset > 0) {
            window.scrollTo(0, 0);
            return window;
          }
          const common = ['main', '[class*=scroll]', '[class*=content]', '#root', '.app-container'];
          for (const sel of common) {
            const el = document.querySelector(sel);
            if (el && el.scrollHeight > el.clientHeight) {
              if (el.scrollTop > 0) return el;
              el.scrollTop = 1;
              if (el.scrollTop > 0) {
                el.scrollTop = 0;
                return el;
              }
            }
          }
          return document.scrollingElement || document.documentElement || document.body;
        };

        const scrollEl = getScrollEl();
        if (scrollEl && scrollEl !== window && scrollEl !== document.body && scrollEl !== document.documentElement) {
          scrollEl.scrollTop = 0;
        }
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        await new Promise(r => setTimeout(r, 500));
        let scrollPos = 0;

        const getVisibleGarmentRects = () => {
          const vpTop = 0;
          const vpBottom = window.innerHeight;
          const rects = [];

          const imgCandidates = Array.from(document.querySelectorAll('img')).filter(img => {
            const imgRect = img.getBoundingClientRect();
            if (imgRect.width < 40 || imgRect.height < 40) return false;
            if (imgRect.bottom < 40 || imgRect.top > window.innerHeight - 20) return false;
            let p = img.parentElement;
            while (p && p !== document.body) {
              const tag = p.tagName.toLowerCase();
              if (tag === 'header' || tag === 'nav' || tag === 'footer') return false;
              p = p.parentElement;
            }
            return true;
          });

          for (const img of imgCandidates) {
            const imgRect = img.getBoundingClientRect();
            let cardEl = null;
            let p = img.parentElement;
            while (p && p !== document.body) {
              const r = p.getBoundingClientRect();
              if (r.width >= 80 && r.width <= 600 && r.height >= 80 && r.height <= 800) {
                const ratio = r.height / r.width;
                if (ratio >= 0.7 && ratio <= 2.5) {
                  cardEl = p;
                  break;
                }
              }
              p = p.parentElement;
            }

            if (cardEl) {
              const r = cardEl.getBoundingClientRect();
              if (imgRect.width < r.width / 2 || imgRect.height < r.height / 2) continue;
              if (r.top < vpTop || r.bottom > vpBottom) continue;
              rects.push({ left: r.left, top: r.top, width: r.width, height: r.height });
            } else {
              const cardW = Math.max(imgRect.width * 1.18, 150);
              const cardH = Math.max(imgRect.height * 1.18, cardW * 1.35);
              if (imgRect.width < cardW / 2 || imgRect.height < cardH / 2) continue;
              const cx = imgRect.left + imgRect.width / 2;
              const cy = imgRect.top + imgRect.height / 2;
              const cardRect = { left: cx - cardW / 2, top: cy - cardH / 2, width: cardW, height: cardH };
              if (cardRect.top < vpTop || cardRect.top + cardRect.height > vpBottom) continue;
              rects.push(cardRect);
            }
          }

          if (rects.length === 0) {
            const allEls = document.querySelectorAll('div, li, a, section');
            for (const el of allEls) {
              const r = el.getBoundingClientRect();
              if (r.width < 80 || r.width > 600 || r.height < 80 || r.height > 800) continue;
              if (r.bottom < 40 || r.top > window.innerHeight - 20) continue;
              if (r.top < vpTop || r.bottom > vpBottom) continue;
              const ratio = r.height / r.width;
              if (ratio < 0.7 || ratio > 2.5) continue;
              const bg = window.getComputedStyle(el).backgroundImage;
              const hasBg = bg && bg !== 'none' && !bg.includes('linear-gradient') && !bg.includes('radial-gradient');
              const hasImg = el.querySelector('img');
              if (!hasBg && !hasImg) continue;
              rects.push({ left: r.left, top: r.top, width: r.width, height: r.height });
            }
          }

          const uniqueRects = [];
          for (const r of rects) {
            const isDup = uniqueRects.some(u =>
              Math.abs(u.left - r.left) < 20 &&
              Math.abs(u.top - r.top) < 20
            );
            if (!isDup) {
              uniqueRects.push(r);
            }
          }

          return uniqueRects;
        };

        const groupIntoRows = (cardRects) => {
          if (cardRects.length === 0) return [];
          const sorted = [...cardRects].sort((a, b) => a.top - b.top);
          const rows = [];
          let currentRow = [sorted[0]];
          for (let i = 1; i < sorted.length; i++) {
            const card = sorted[i];
            const rowCenter = currentRow.reduce((s, c) => s + c.top + c.height / 2, 0) / currentRow.length;
            const cardCenter = card.top + card.height / 2;
            if (Math.abs(cardCenter - rowCenter) < 30) {
              currentRow.push(card);
            } else {
              rows.push(currentRow);
              currentRow = [card];
            }
          }
          rows.push(currentRow);
          return rows;
        };

        const getScrollState = () => {
          return {
            window: window.scrollY || window.pageYOffset,
            doc: document.documentElement.scrollTop,
            body: document.body.scrollTop,
            el: (scrollEl && scrollEl !== window) ? scrollEl.scrollTop : 0
          };
        };

        const harvestedCards = [];
        let uploadedCount = 0;
        let noChangeCount = 0;
        let reachedBottom = false;

        const cropCardFromStream = (rect) => {
          try {
            if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;

            const vW = video.videoWidth;
            const vH = video.videoHeight;
            const scaleX = vW / window.innerWidth;
            const scaleY = vH / window.innerHeight;

            let srcX = rect.left * scaleX;
            let srcY = rect.top * scaleY;
            let srcW = rect.width * scaleX;
            let srcH = rect.height * scaleY;

            if (srcX < 0) { srcW += srcX; srcX = 0; }
            if (srcY < 0) { srcH += srcY; srcY = 0; }
            if (srcX + srcW > vW) { srcW = vW - srcX; }
            if (srcY + srcH > vH) { srcH = vH - srcY; }

            if (srcW <= 10 || srcH <= 10) return null;

            const outW = Math.round(srcW);
            const outH = Math.round(srcH);

            if (outW <= 10 || outH <= 10) return null;

            const cvs = document.createElement('canvas');
            cvs.width = outW;
            cvs.height = outH;
            const ctx = cvs.getContext('2d');
            ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

            try {
              const imgData = ctx.getImageData(0, 0, outW, outH).data;
              let sumR = 0, sumG = 0, sumB = 0, n = 0;
              for (let i = 0; i < imgData.length; i += 64) {
                sumR += imgData[i]; sumG += imgData[i+1]; sumB += imgData[i+2]; n++;
              }
              if (n > 0) {
                const avgR = sumR / n, avgG = sumG / n, avgB = sumB / n;
                let variance = 0;
                for (let i = 0; i < imgData.length; i += 64) {
                  variance += (imgData[i] - avgR) ** 2 + (imgData[i+1] - avgG) ** 2 + (imgData[i+2] - avgB) ** 2;
                }
                variance = Math.sqrt(variance / (n * 3));
                if (variance < 2) return null;
              }
            } catch {}

            if (rect.width > rect.height * 5 || rect.height > rect.width * 5) return null;

            return cvs.toDataURL('image/jpeg', 0.85).split(',')[1];
          } catch (_) {
            return null;
          }
        };

        st.innerText = MSGS.scanningCloset;

        while (!reachedBottom) {
          o.style.display = 'none';
          await new Promise(r => setTimeout(r, 300));
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          const cardRects = getVisibleGarmentRects();

          for (const rect of cardRects) {
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2 + scrollPos;
            const alreadyHarvested = harvestedCards.some(c =>
              Math.abs(c.cx - cx) < 20 && Math.abs(c.cy - cy) < 20
            );
            if (alreadyHarvested) continue;

            const b64 = cropCardFromStream(rect);
            if (b64) {
              harvestedCards.push({ crop_base64: b64, cx, cy });
            }
          }

          if (harvestedCards.length - uploadedCount >= 15) {
            const batch = harvestedCards.slice(uploadedCount, uploadedCount + 15);
            uploadedCount += 15;
            o.style.display = 'block';
            st.innerText = MSGS.uploading.replace('{{uploaded}}', uploadedCount).replace('{{total}}', harvestedCards.length);
            await uploadBatch(batch);
            try {
              const bc = new BroadcastChannel('dressapp_migration');
              bc.postMessage({ type: 'DRESSAPP_MIGRATION_STREAM', cards: batch.map(c => ({ crop_base64: c.crop_base64 })), app_name: APP_NAME });
            } catch (_) {}
            if (window.opener) {
              try {
                window.opener.postMessage({ type: 'DRESSAPP_MIGRATION_STREAM', cards: batch.map(c => ({ crop_base64: c.crop_base64 })), app_name: APP_NAME }, DRESSAPP_ORIGIN);
              } catch (_) {}
            }
          }

          o.style.display = 'block';
          st.innerText = MSGS.scanningCount.replace('{{count}}', harvestedCards.length);

          const prevRectCount = cardRects.length;
          const s1 = getScrollState();
          const prevScrollPos = (scrollEl && scrollEl !== window && scrollEl !== document.documentElement && scrollEl !== document.body)
            ? scrollEl.scrollTop
            : (window.scrollY || window.pageYOffset || document.documentElement.scrollTop);

          const rows = groupIntoRows(cardRects);
          let scrollAmount;
          if (rows.length >= 2) {
            const rowHeight = rows[0].reduce((s, c) => s + c.height, 0) / rows[0].length;
            scrollAmount = Math.round(rowHeight);
          } else if (rows.length === 1) {
            const rowHeight = rows[0].reduce((s, c) => s + c.height, 0) / rows[0].length;
            scrollAmount = Math.round(rowHeight * 1.2);
          } else {
            scrollAmount = Math.round((scrollEl && scrollEl !== window && scrollEl.clientHeight) ? scrollEl.clientHeight * 0.6 : window.innerHeight * 0.6);
          }

          const targetScroll = prevScrollPos + scrollAmount;
          if (scrollEl && scrollEl !== window && scrollEl !== document.body && scrollEl !== document.documentElement) {
            scrollEl.scrollTop = targetScroll;
          }
          window.scrollTo(0, targetScroll);
          document.documentElement.scrollTop = targetScroll;
          document.body.scrollTop = targetScroll;

          await new Promise(r => setTimeout(r, 400));
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

          const freshCards = getVisibleGarmentRects();
          const freshRows = groupIntoRows(freshCards);
          if (freshRows.length > 0) {
            const centerRow = freshRows[Math.floor(freshRows.length / 2)];
            const rowTop = Math.min(...centerRow.map(c => c.top));
            const rowBottom = Math.max(...centerRow.map(c => c.top + c.height));
            const rowCenter = (rowTop + rowBottom) / 2;
            const vpCenter = window.innerHeight / 2;
            const centerDelta = Math.round(rowCenter - vpCenter);
            if (Math.abs(centerDelta) > 10) {
              const actualPos = (scrollEl && scrollEl !== window && scrollEl !== document.documentElement && scrollEl !== document.body)
                ? scrollEl.scrollTop
                : (window.scrollY || window.pageYOffset || document.documentElement.scrollTop);
              const centeredScroll = actualPos + centerDelta;
              if (scrollEl && scrollEl !== window && scrollEl !== document.body && scrollEl !== document.documentElement) {
                scrollEl.scrollTop = centeredScroll;
              }
              window.scrollTo(0, centeredScroll);
              document.documentElement.scrollTop = centeredScroll;
              document.body.scrollTop = centeredScroll;
              await new Promise(r => setTimeout(r, 300));
            }
          }

          st.innerText = MSGS.waitingLazy.replace('{{count}}', harvestedCards.length);
          const pollStart = Date.now();
          const POLL_TIMEOUT = 12000;
          const POLL_INTERVAL = 600;
          let newRectsFound = false;
          while (Date.now() - pollStart < POLL_TIMEOUT) {
            await new Promise(r => setTimeout(r, POLL_INTERVAL));
            const freshRects = getVisibleGarmentRects();
            if (freshRects.length > prevRectCount) {
              newRectsFound = true;
              st.innerText = MSGS.newImagesLoaded.replace('{{visible}}', freshRects.length).replace('{{total}}', harvestedCards.length);
              break;
            }
          }

          let s2 = getScrollState();
          let changed = (s2.window !== s1.window) || (s2.doc !== s1.doc) || (s2.body !== s1.body) || (s2.el !== s1.el);
          const actualScrollPos = (scrollEl && scrollEl !== window && scrollEl !== document.documentElement && scrollEl !== document.body)
            ? scrollEl.scrollTop
            : (window.scrollY || window.pageYOffset || document.documentElement.scrollTop);
          scrollPos = actualScrollPos;

          if (!newRectsFound && !changed) {
            noChangeCount++;
            if (noChangeCount >= 3) {
              break;
            }
            st.innerText = MSGS.noNewImages.replace('{{attempt}}', noChangeCount).replace('{{count}}', harvestedCards.length);
            const retryTarget = actualScrollPos + 200;
            if (scrollEl && scrollEl !== window) scrollEl.scrollTop = retryTarget;
            window.scrollTo(0, retryTarget);
            document.documentElement.scrollTop = retryTarget;
            document.body.scrollTop = retryTarget;
            const retryStart = Date.now();
            while (Date.now() - retryStart < 5000) {
              await new Promise(r => setTimeout(r, 600));
              const freshRects = getVisibleGarmentRects();
              if (freshRects.length > prevRectCount) {
                newRectsFound = true;
                break;
              }
            }
            s2 = getScrollState();
            changed = (s2.window !== s1.window) || (s2.doc !== s1.doc) || (s2.body !== s1.body) || (s2.el !== s1.el);
            const retryScrollPos = (scrollEl && scrollEl !== window && scrollEl !== document.documentElement && scrollEl !== document.body)
              ? scrollEl.scrollTop
              : (window.scrollY || window.pageYOffset || document.documentElement.scrollTop);
            scrollPos = retryScrollPos;
          }

          noChangeCount = newRectsFound ? 0 : noChangeCount;

          const isShort = scrollEl ? (scrollEl.scrollHeight <= scrollEl.clientHeight + 15) : true;
          reachedBottom = (!changed && !newRectsFound && noChangeCount >= 3) || isShort;
        }

        stream.getTracks().forEach(t => t.stop());
        video.remove();

        const totalCaptured = harvestedCards.length;
        if (uploadedCount < totalCaptured) {
          const remaining = harvestedCards.slice(uploadedCount);
          o.style.display = 'block';
          st.innerText = MSGS.savingRemaining.replace('{{count}}', remaining.length);
          await uploadBatch(remaining);
          uploadedCount = totalCaptured;
        }

        try {
          const bc = new BroadcastChannel('dressapp_migration');
          bc.postMessage({
            type: 'DRESSAPP_MIGRATION_COMPLETE',
            total_cards: totalCaptured,
            app_name: APP_NAME || document.title || 'Competitor App'
          });
        } catch (_) {}

        if (window.opener) {
          try {
            window.opener.postMessage({
              type: 'DRESSAPP_MIGRATION_COMPLETE',
              total_cards: totalCaptured,
              app_name: APP_NAME || document.title || 'Competitor App'
            }, DRESSAPP_ORIGIN);
          } catch (_) {}
        }
        harvestedCards.length = 0;

        o.style.display = 'block';
        showCompletionCard(o, totalCaptured);
      };
    })();`;
    return 'javascript:' + encodeURIComponent(rawJS);
  }, [appName, agentMsgs, migrationToken]);

  const bookmarkletRef = useRef(null);

  useEffect(() => {
    if (bookmarkletRef.current) {
      bookmarkletRef.current.setAttribute('href', harvesterBookmarkletCode);
    }
  });

  const targetLoginUrl = useMemo(() => {
    const preset = PRESET_APPS.find((a) => a.name.toLowerCase() === appName.trim().toLowerCase());
    if (preset) return preset.loginUrl;
    if (customLoginUrl && (customLoginUrl.startsWith('http://') || customLoginUrl.startsWith('https://'))) {
      return customLoginUrl;
    }
    return `https://${appDomain}`;
  }, [appName, appDomain, customLoginUrl]);

  const handleNoClick = async () => {
    setBusy(true);
    try {
      await api.updateMigrationFlag({ migration_flag: 'New' });
      toast.success(t('migration.flaggedNew', { defaultValue: 'Welcome to DressApp! Your account is set up.' }));
      if (onFlagUpdated) onFlagUpdated('New');
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('common.errorOccurred', { defaultValue: 'An error occurred.' }));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPreset = (app) => {
    setAppName(app.name);
    setAppDomain(app.domain);
    setCustomLoginUrl(app.loginUrl);
  };

  const handleGoToWebLogin = (e) => {
    e.preventDefault();
    if (!appName.trim()) {
      toast.error(t('migration.appNameRequired', { defaultValue: 'Please enter your previous wardrobe app name.' }));
      return;
    }
    onClose();
    navigate(`/migration?app=${encodeURIComponent(appName.trim())}`);
  };

  const handleOpenPopupWindow = async () => {
    onClose();
    navigate(`/migration?app=${encodeURIComponent(appName.trim() || 'whering')}`);
  };

  const handleSelectScreenshotsOrVideo = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setParsingMedia(true);
    try {
      const extracted = [];
      for (const file of files) {
        if (file.type.startsWith('video/')) {
          const vFrames = await extractVideoFramesInBrowser(file, 0.8, 30, 1080);
          extracted.push(...vFrames);
        } else if (file.type.startsWith('image/')) {
          const b64 = await fileImageToBase64Jpeg(file, 1080);
          if (b64) extracted.push(b64);
        }
      }
      if (extracted.length > 0) {
        setUploadedFrames((prev) => [...prev, ...extracted].slice(0, 40));
      } else {
        toast.error(t('migration.noFramesExtracted', { defaultValue: 'Could not read frames from the selected file.' }));
      }
    } catch {
      toast.error(t('common.errorOccurred', { defaultValue: 'An error occurred.' }));
    } finally {
      setParsingMedia(false);
      if (mediaInputRef.current) mediaInputRef.current.value = '';
    }
  };

  const handleUploadScreenshotsMigration = async () => {
    if (!uploadedFrames.length) return;
    setUploadingScreenshots(true);
    try {
      const res = await api.uploadMigrationScreenshots({
        app_name: appName || 'Competitor App',
        frames_base64: uploadedFrames,
      });
      const savedCount = res?.items_saved ?? 0;
      await api.updateMigrationFlag({ migration_flag: 'Migrated' }).catch(() => {});
      if (onFlagUpdated) onFlagUpdated('Migrated');
      toast.success(
        t('migration.screenshotsImportedSuccess', {
          count: savedCount,
          appName,
          defaultValue: `Imported ${savedCount} garments from ${appName}! AI analysis is running in the background.`,
        })
      );
      setUploadedFrames([]);
      onClose();
      if (location.pathname !== '/closet') {
        navigate('/closet');
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('common.errorOccurred', { defaultValue: 'An error occurred.' }));
    } finally {
      setUploadingScreenshots(false);
    }
  };

  const handleStartCapacitorWebViewScan = async () => {
    const capBrowser = window.Capacitor?.Plugins?.InAppBrowser;
    if (!capBrowser || typeof capBrowser.openWebView !== 'function') {
      toast.info(t('migration.screenshotsInstructions', {
        appName,
        defaultValue: `Take screenshots of your ${appName} closet grid (or record your screen while scrolling through your closet) and upload them below. DressApp will automatically slice and deduplicate every garment card.`,
      }));
      setImportMode('screenshots');
      return;
    }

    setCapacitorWebScanning(true);
    try {
      const injectCode = decodeURIComponent(harvesterBookmarkletCode.replace(/^javascript:/, ''));
      await capBrowser.openWebView({
        url: targetLoginUrl,
        title: `${appName} — ${t('migration.scanAndImportClosetBtn', { defaultValue: 'Scan & Import Closet' })}`,
      });
      if (typeof capBrowser.executeScript === 'function') {
        await capBrowser.executeScript({ code: injectCode });
      }
    } catch (err) {
      toast.error(err?.message || t('common.errorOccurred', { defaultValue: 'An error occurred.' }));
    } finally {
      setCapacitorWebScanning(false);
    }
  };

  const handleCancelForm = () => {
    setStep('ask');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md w-full bg-white border-border rounded-[12px] flex flex-col max-h-[90vh] overflow-hidden p-6 gap-4 animate-in fade-in zoom-in-95 duration-200">
        {!canAccessMigration ? (
          <div className="space-y-4 text-center shrink-0 py-4">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-2">
              <Sparkles className="w-6 h-6 text-primary-brand" />
            </div>
            <DialogTitle className="text-xl font-bold text-dark-brand">
              {t('common.upgradeToUse', { feature: t('common.features.migration') })}
            </DialogTitle>
            <DialogDescription className="text-sm text-text-brand">
              {t('migration.upgradePrompt', { defaultValue: 'Wardrobe migration from other apps is available on Manager and Professional plans.' })}
            </DialogDescription>
            <div className="flex flex-col sm:flex-row gap-3 pt-4 justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="rounded-xl h-10 font-semibold"
              >
                {t('common.close', { defaultValue: 'Close' })}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/pricing');
                }}
                className="rounded-xl h-10 font-semibold"
              >
                {t('nav.pricing', { defaultValue: 'View Plans & Upgrade' })}
              </Button>
            </div>
          </div>
        ) : (
          <>
        {/* STEP 1: INITIAL CONTEXT QUESTION */}
        {step === 'ask' && (
          <div className="space-y-4 text-center shrink-0">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary-shadow flex items-center justify-center mb-2 animate-bounce">
              <Shirt className="w-6 h-6 text-primary-brand" />
            </div>
            <DialogTitle>{t('migration.welcomeTitle', { defaultValue: 'New to DressApp?' })}</DialogTitle>
            <DialogDescription>{t('migration.welcomeSub', { defaultValue: 'Would you like to import your wardrobe details and clothes from another platform?' })}</DialogDescription>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleNoClick}
                disabled={busy}
                className="rounded-xl h-10 font-semibold"
                data-testid="migration-ask-no-btn"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : t('migration.noStartFresh', { defaultValue: 'No, Start Fresh' })}
              </Button>
              <Button
                type="button"
                onClick={() => setStep('app_search')}
                className="rounded-xl h-10 bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-1 shadow-sm hover:opacity-95"
                data-testid="migration-ask-yes-btn"
              >
                <span>{t('migration.yesImportBtn', { defaultValue: 'Yes, Import Closet' })}</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </Button>
            </div>
          </div>
        )}
        {/* STEP 2: SEARCH PLATFORM & LOGIN PRESETS */}
        {step === 'app_search' && (
          <form onSubmit={handleGoToWebLogin} className="space-y-4 text-start flex flex-col overflow-hidden shrink-0">
            <DialogTitle>{t('migration.selectAppTitle', { defaultValue: 'Select Previous Platform' })}</DialogTitle>
            <DialogDescription>
              {t('migration.selectAppSub', { defaultValue: 'Pick an application to import your wardrobe structure, items list, and layouts.' })}
            </DialogDescription>
            <div className="flex-1 overflow-y-auto space-y-3 pe-1 max-h-[300px]">
              {/* Presets List */}
              <div className="grid grid-cols-1 gap-2">
                {PRESET_APPS.map((app) => (
                  <button
                    key={app.name}
                    type="button"
                    onClick={() => handleSelectPreset(app)}
                    className={`flex items-center justify-between p-3 rounded-[12px] border transition-all text-start ${appName === app.name
                      ? 'border-primary-brand bg-primary-shadow'
                      : 'border-border hover:border-primary-brand hover:bg-primary-shadow'
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-lg">{app.icon}</span>
                      <div>
                        <span className="font-bold text-[14px] block text-dark-brand">{app.name}</span>
                        <span className="text-[12px] text-text-brand font-semibold block">{app.domain}</span>
                      </div>
                    </div>
                    <span className="text-[10px] bg-yellow-shadow px-2.5 py-1 rounded-full font-bold text-dark-brand">
                      {t('components.onboardingMigration.approxItems', { count: app.defaultItems, defaultValue: `~${app.defaultItems} items` })}
                    </span>
                  </button>
                ))}
              </div>
              {/* App Name Input */}
              <div className="space-y-3 pt-1">
                <div>
                  <Label htmlFor="appNameInput">
                    {t('migration.appNameLabel', { defaultValue: 'Previous App Name / Platform *' })}
                  </Label>
                  <div className="relative mt-1">
                    <Search className="w-4 h-4 absolute left-3 rtl:left-auto rtl:right-3 top-3 text-text-brand" />
                    <Input
                      id="appNameInput"
                      placeholder={t('migration.searchAppPlaceholder', { defaultValue: 'e.g. Acloset, Stylebook, Whering, Smartli, BeautyAI' })}
                      value={appName}
                      onChange={(e) => {
                        setAppName(e.target.value);
                        const d = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') + '.app';
                        setAppDomain(d);
                        setCustomLoginUrl(`https://${d}`);
                      }}
                      className="pl-9 rtl:pl-3 rtl:pr-9"
                      required
                      data-testid="migration-form-appname-input"
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={handleCancelForm}
                data-testid="migration-form-cancel-btn"
              >
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button
                type="submit"
                data-testid="migration-form-login-btn"
              >
                <ExternalLink className="w-4 h-4" />
                {t('migration.loginToAppBtn', { appName, defaultValue: `Open ${appName} & Connect` })}
              </Button>
            </div>
          </form>
        )}
        {/* STEP 3: SCREENSHOT / VIDEO SLICER OR BROWSER BOOKMARKLET */}
        {step === 'web_login' && (
          <div className="flex flex-col h-full space-y-3 overflow-hidden">
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary-brand shrink-0 animate-pulse" />
              {t('migration.screenshotPipelineTitle', { defaultValue: 'Wardrobe Migration Agent' })}
            </DialogTitle>
            <DialogDescription>
              {t('migration.screenshotPipelineSub', { defaultValue: "DressApp will capture garment cards from your competitor's wardrobe via screen capture." })}
            </DialogDescription>

            {/* Mode Selector Tabs (#2 Screenshots/Video vs Browser Agent) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-primary-shadow rounded-[10px] border border-border shrink-0">
              <button
                type="button"
                onClick={() => setImportMode('screenshots')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-[8px] text-[12px] font-bold transition-all ${
                  importMode === 'screenshots'
                    ? 'bg-white text-primary-brand shadow-sm'
                    : 'text-text-brand hover:text-dark-brand'
                }`}
                data-testid="migration-tab-screenshots"
              >
                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {t('migration.modeScreenshotsTab', { defaultValue: 'Screenshots / Video' })}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setImportMode('bookmarklet')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-[8px] text-[12px] font-bold transition-all ${
                  importMode === 'bookmarklet'
                    ? 'bg-white text-primary-brand shadow-sm'
                    : 'text-text-brand hover:text-dark-brand'
                }`}
                data-testid="migration-tab-bookmarklet"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {isCapacitorNative
                    ? t('migration.modeWebViewScannerTab', { defaultValue: 'In-App Web Scanner' })
                    : t('migration.modeBookmarkletTab', { defaultValue: 'Browser Agent' })}
                </span>
              </button>
            </div>

            {importMode === 'screenshots' ? (
              <>
                <div className="flex-1 relative bg-primary-shadow rounded-[12px] border border-border overflow-y-auto p-3 space-y-3 text-start">
                  <p className="text-[12px] font-semibold text-text-brand leading-relaxed">
                    {t('migration.screenshotsInstructions', {
                      appName,
                      defaultValue: `Take screenshots of your ${appName} closet grid (or record your screen while scrolling through your closet) and upload them below. DressApp will automatically slice and deduplicate every garment card.`,
                    })}
                  </p>

                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={handleSelectScreenshotsOrVideo}
                    className="hidden"
                    data-testid="migration-screenshots-input"
                  />

                  <div className="flex flex-col items-center justify-center p-4 bg-white border border-dashed border-primary-brand/40 rounded-[12px] gap-2">
                    <div className="flex items-center gap-2 text-primary-brand">
                      <ImagePlus className="w-5 h-5" />
                      <Video className="w-5 h-5" />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={parsingMedia || uploadingScreenshots}
                      onClick={() => mediaInputRef.current?.click()}
                      className="rounded-full text-[12px] h-9 font-bold border-primary-brand/40 text-primary-brand"
                      data-testid="migration-pick-media-btn"
                    >
                      {parsingMedia ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin me-1.5" />
                          <span>{t('migration.extractingFrames', { defaultValue: 'Extracting frames...' })}</span>
                        </>
                      ) : (
                        <span>{t('migration.selectScreenshotsOrVideoBtn', { defaultValue: 'Select Screenshots or Screen Recording' })}</span>
                      )}
                    </Button>
                    <span className="text-[10px] text-text-brand font-semibold text-center">
                      {t('migration.screenshotsSupportHint', { defaultValue: 'Works on iOS & Android with any wardrobe app (PNG, JPG, MP4, MOV)' })}
                    </span>
                  </div>

                  {uploadedFrames.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-dark-brand">
                          {t('migration.framesReadyBadge', {
                            count: uploadedFrames.length,
                            defaultValue: `${uploadedFrames.length} closet frames ready to slice`,
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setUploadedFrames([])}
                          className="inline-flex items-center gap-1 text-[11px] text-red-600 font-semibold hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{t('common.clear', { defaultValue: 'Clear' })}</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {uploadedFrames.slice(0, 12).map((src, idx) => (
                          <img
                            key={idx}
                            src={src}
                            alt={`Frame ${idx + 1}`}
                            className="w-14 h-20 object-cover rounded-[8px] border border-border shrink-0"
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="bg-white border border-border rounded-[12px] p-3 flex items-center justify-between shrink-0 gap-2">
                  <div className="flex items-center gap-1.5">
                    <Shirt className="w-4 h-4 text-primary-brand shrink-0" />
                    <span className="text-[12px] font-semibold text-text-brand">
                      {t('migration.garmentVisionReady', { defaultValue: 'Agentic Ingestion Ready' })}
                    </span>
                  </div>
                  <Button
                    type="button"
                    disabled={uploadedFrames.length === 0 || uploadingScreenshots || parsingMedia}
                    onClick={handleUploadScreenshotsMigration}
                    className="!gap-1.5 hover:opacity-95"
                    data-testid="migration-slice-import-btn"
                  >
                    {uploadingScreenshots ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('migration.slicingAndImporting', { defaultValue: 'Slicing & Importing...' })}</span>
                      </>
                    ) : (
                      <>
                        <span>{t('migration.sliceAndImportBtn', { defaultValue: 'Slice & Import Closet' })}</span>
                        <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                      </>
                    )}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {/* Content area */}
                <div className="flex-1 relative bg-primary-shadow rounded-[12px] border border-border overflow-y-auto p-3 h-[200px]">
                  <div className="flex flex-col text-start space-y-2 py-2">
                    <div className="flex items-center gap-2 shrink-0">
                      <Globe className="!w-4 !h-4 text-primary-brand" />
                      <h3 className="text-[14px] font-bold text-dark-brand">
                        {t('migration.connectToAppTitle', { appName, defaultValue: `Connect to ${appName}` })}
                      </h3>
                    </div>
                    <p className="text-text-brand text-[12px] font-semibold">
                      {isTouchDevice
                        ? t('migration.bookmarkletInstallInstructionsMobile', { defaultValue: 'Tap the button below to copy the bookmarklet script, then create a new bookmark and paste it as the URL:' })
                        : t('migration.bookmarkletInstallInstructions', { appName, defaultValue: `Drag the DressApp Agent bookmarklet below to your browser's Bookmarks Bar, then log in to ${appName} and navigate to your closet page.` })}
                    </p>
                    <div className="flex flex-col items-center justify-center p-3 bg-white border border-border rounded-[12px] gap-2">
                      <a
                        ref={bookmarkletRef}
                        href={harvesterBookmarkletCode}
                        title={`👗 ${t('migration.bookmarkletBtn', { defaultValue: 'DressApp Agent' })}`}
                        onClick={(e) => {
                          e.preventDefault();
                          if (!harvesterBookmarkletCode) return;
                          if (isTouchDevice) {
                            const ta = document.createElement('textarea');
                            ta.value = harvesterBookmarkletCode;
                            ta.setAttribute('readonly', '');
                            ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0;';
                            document.body.appendChild(ta);
                            ta.focus();
                            ta.select();
                            try {
                              document.execCommand('copy');
                              toast.success(t('migration.bookmarkletCopied', { defaultValue: 'Bookmarklet copied! Now create a new bookmark and paste it as the URL.' }), { duration: 6000 });
                            } catch {
                              toast.error(t('migration.copyFailed', { defaultValue: 'Copy failed. Please try again.' }));
                            } finally {
                              document.body.removeChild(ta);
                            }
                          } else {
                            toast.info(t('migration.bookmarkletClickTip', { defaultValue: 'Drag this button to your bookmarks bar. Do not click it directly!' }));
                          }
                        }}
                        className="inline-flex items-center gap-1.5 justify-center px-5 py-2.5 text-[12px] bg-primary-brand text-white font-semibold rounded-full shadow-sm hover:opacity-90 cursor-grab active:cursor-grabbing select-none transition-all duration-200"
                      >
                        <span className="pointer-events-none">👗</span>
                        <span className="pointer-events-none">{t('migration.bookmarkletBtn', { defaultValue: 'DressApp Agent' })}</span>
                      </a>
                      <span className="text-[10px] text-text-brand font-semibold">
                        {isTouchDevice
                          ? t('migration.bookmarkletMobileSaveTip', { defaultValue: 'Tap to copy → Open ⋮ menu → Bookmarks → + → paste as URL' })
                          : t('migration.dragTip', { defaultValue: 'Drag this to your Bookmarks Bar' })}
                      </span>
                    </div>
                    <p className="text-text-brand text-[12px] font-semibold">
                      {t('migration.bookmarkletUsageInstructions', { appName, defaultValue: `After installing, click "Import wardrobe" below to initialize. Log in to ${appName}, go to your closet page, then click the "DressApp Agent" bookmarklet.` })}
                    </p>
                    <div className="mt-2.5 p-3 bg-amber-500/10 text-amber-600 rounded-[12px] border border-amber-500/20 text-[11px] leading-normal font-medium space-y-1">
                      <div>{t('migration.tabSleepAlert', { defaultValue: 'Tab Sleep Alert: Do not switch tabs inside the competitor window while importing (Browsers may sleep or throttle the background scroller).' })}</div>
                      <div>{t('migration.proTip', { defaultValue: 'Pro-Tip: Drag the competitor tab out of your browser window into its own window to keep it running in focus while you multitask!' })}</div>
                    </div>
                  </div>
                </div>
                {/* Actions */}
                <div className="bg-white border border-border rounded-[12px] p-3 flex items-center justify-between shrink-0 gap-2">
                  <div className="flex items-center gap-1">
                    <Shirt className="w-4 h-4 text-primary-brand shrink-0" />
                    <span className="text-[12px] font-semibold text-text-brand">
                      {t('migration.garmentVisionReady', { defaultValue: 'Agentic Ingestion Ready' })}
                    </span>
                  </div>

                  <Button
                    type="button"
                    disabled={capacitorWebScanning}
                    onClick={isCapacitorNative ? handleStartCapacitorWebViewScan : handleOpenPopupWindow}
                    className="!gap-1 hover:opacity-95"
                    data-testid="migration-weblogin-proceed-btn"
                  >
                    {capacitorWebScanning ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('migration.scanningInProgressBtn', { defaultValue: 'Scanning...' })}</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {isCapacitorNative
                            ? t('migration.scanAndImportClosetBtn', { defaultValue: 'Scan & Import Closet' })
                            : t('migration.importWardrobeBtn', { defaultValue: 'Import wardrobe' })}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}

            {/* Bottom Navigation */}
            <div className="flex items-center justify-between shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep('app_search')}
                className=""
              >
                {t('common.back', { defaultValue: 'Back' })}
              </Button>
              <span className="text-[10px] text-text-brand font-semibold">
                {t('migration.mattingNotice', { defaultValue: 'All assets matting is handled by GarmentVision.' })}
              </span>
            </div>
          </div>
        )}
        </>
        )}
      </DialogContent>
    </Dialog>
  );
}
