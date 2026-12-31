/**
 * Multi-language automatic size-chart finder, opener, and extractor
 * for the DressApp Chrome Extension and mobile bookmarklet.
 *
 * Ported from apps/mobile/src/components/shopping/sizeChartExtractor.ts:
 *   1. Detects any already-open size chart across HTML <table>, ARIA/div
 *      grids, and explicit size-chart <img> elements (including same-origin
 *      iframes).
 *   2. If no chart is visible yet, locates and clicks the page's
 *      Size Guide / Size Chart trigger across 11 languages, polls up to
 *      ~2.8s for the modal/drawer/tab to render, switches to the user's
 *      preferred units (cm/in) inside the modal, and re-extracts.
 *   3. Infers garment_type across multiple languages.
 */

const GARMENT_RULES = [
  { re: /(\b(shoes?|sneakers?|boots?|sandals?|loafers?|heels?|flats?|slippers?|trainers?|footwear)\b|נעליים|נעל|מגפיים|סניקרס|סנדלים)/i, type: 'shoes' },
  { re: /(\b(tracksuit|sweatsuit|jogging\s*suit|two[- ]?piece|2[- ]?piece|matching\s*set|co-?ord)\b|חליפת\s*טרנינג|טרנינג)/i, type: 'tracksuit' },
  { re: /(\b(pants?|trousers?|jeans?|shorts?|leggings?|joggers?|cargo|chinos?|slacks?)\b|מכנסיים|מכנס|ג'?ינס|שורטס|טייץ)/i, type: 'pants' },
  { re: /(\b(skirts?|skorts?)\b|חצאית|חצאיות)/i, type: 'skirt' },
  { re: /(\b(dress|dresses|jumpsuit|romper|gown|playsuit)\b|שמלה|שמלות|אוברול)/i, type: 'dress' },
  { re: /(\b(jacket|coat|blazer|parka|trench|cardigan|hoodie|sweater|pullover|sweatshirt|vest)\b|ז'?קט|ג'?קט|מעיל|בלייזר|סוודר|קפוצ'?ון|קרדיגן)/i, type: 'jacket' },
  { re: /(\b(t-?shirt|tee|shirt|blouse|top|polo|tank|camisole|bodysuit)\b|חולצה|חולצת|טישירט|טי-שירט|גופייה|פולו)/i, type: 'shirt' },
];

const AREA_WORDS = [
  'size', 'bust', 'chest', 'waist', 'hip', 'hips', 'inseam', 'outseam',
  'thigh', 'shoulder', 'sleeve', 'length', 'foot', 'insole', 'neck', 'heel',
  'xs', 'xl', 'xxl', 'xxs', 'cm', 'inch',
  'pecho', 'busto', 'cintura', 'cadera', 'hombro', 'manga', 'largo', 'talla',
  'poitrine', 'taille', 'hanches', 'épaule', 'manche', 'longueur',
  'brust', 'hüfte', 'schulter', 'ärmel', 'länge', 'größe',
  'taglia', 'vita', 'fianchi', 'spalla', 'manica',
  'размер', 'грудь', 'талия', 'бедра', 'плечо', 'рукав', 'длина',
  'מידה', 'חזה', 'מותן', 'ירכיים', 'כתף', 'שרוול', 'אורך',
  '尺码', '胸围', '腰围', '臀围', '肩宽', '袖长', '衣长',
  'サイズ', 'バスト', 'ウエスト', 'ヒップ', '肩幅', '袖丈', '着丈',
  'المقاس', 'الصدر', 'الخصر', 'الأرداف',
];

const GUIDE_TRIGGER_RE = /^(?:view |show |see |open |find )?(?:product |my |the )?(?:size ?(?:guide|chart|table|info|matrix|measurements?)|sizing ?(?:guide|chart|info)|fit ?guide|find (?:my|your) size|measurement guide|gu[ií]a de tallas|tabla de tallas|guide des tailles|tableau des tailles|gr[öo][ßs]entabelle|gr[öo][ßs]enberatung|gr[öo][ßs]enf[üu]hrer|guida alle taglie|tabella taglie|guia de tamanhos|tabela de tamanhos|таблица размеров|гид по размерам|מדריך מידות|טבלת מידות|尺码表|尺寸表|尺码指南|サイズガイド|サイズ表|دليل المقاسات|جدول المقاسات)$/i;
const GUIDE_CONTAINS_RE = /(size\s*guide|size\s*chart|sizing\s*guide|sizing\s*chart|fit\s*guide|find\s+(?:my|your)\s+size|gu[ií]a\s+de\s+tallas|tabla\s+de\s+tallas|guide\s+des\s+tailles|gr[öo][ßs]entabelle|guida\s+alle\s+taglie|guia\s+de\s+tamanhos|таблица\s+размеров|מדריך\s+מידות|טבלת\s+מידות|尺码表|尺寸表|サイズガイド|サイズ表|دليل\s+المقاسات|جدول\s+المقاسات)/i;
const STRICT_CHART_IMG_RE = /(size[-_ ]?chart|size[-_ ]?guide|sizechart|sizeguide|measur(?:e|ement)|spec[-_ ]?table)/i;

function cleanCell(s) {
  return (s || '')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '/')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .trim();
}

function isVisible(el) {
  if (!el || !el.isConnected || !el.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return false;
  const view = el.ownerDocument?.defaultView || window;
  const style = view?.getComputedStyle ? view.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0)) {
    return false;
  }
  return true;
}

function isInModalOrDialog(el) {
  let cur = el;
  let depth = 0;
  const view = el.ownerDocument?.defaultView || window;
  while (cur && depth < 8) {
    const role = (cur.getAttribute && cur.getAttribute('role')) || '';
    const cls = (typeof cur.className === 'string' ? cur.className : '') + ' ' + (cur.id || '');
    if (/dialog|modal|drawer|sheet|overlay|popup|size[-_ ]?guide|size[-_ ]?chart/i.test(role + ' ' + cls)) {
      return true;
    }
    if (view?.getComputedStyle) {
      const st = view.getComputedStyle(cur);
      if ((st.position === 'fixed' || st.position === 'sticky') && parseInt(st.zIndex || '0', 10) >= 10) {
        return true;
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }
  return false;
}

function collectDocuments(root = document) {
  const docs = [root];
  try {
    const iframes = root.querySelectorAll('iframe');
    iframes.forEach((frame) => {
      if (!isVisible(frame)) return;
      try {
        if (frame.contentDocument?.body) {
          docs.push(frame.contentDocument);
        }
      } catch (_) { /* cross-origin iframe */ }
    });
  } catch (_) {}
  return docs;
}

function scoreChartText(txt) {
  if (!txt || txt.length < 22) return 0;
  const lower = txt.toLowerCase();
  let kwHits = 0;
  for (let i = 0; i < AREA_WORDS.length; i += 1) {
    if (lower.indexOf(AREA_WORDS[i]) >= 0) kwHits += 1;
  }
  if (kwHits < 2) return 0;
  let score = kwHits * 15;
  if (/\b(xxs|xs|s|m|l|xl|xxl|2xl|3xl|4xl)\b/i.test(txt)) score += 30;
  if (/\d{2,3}(\.\d)?\s*[-–~]\s*\d{2,3}/.test(txt)) score += 25;
  if (/\d{2,3}(\.\d)?/.test(txt)) score += 10;
  return score;
}

function tableToRows(tbl) {
  const trs = tbl.querySelectorAll('tr');
  const out = [];
  for (let i = 0; i < trs.length; i += 1) {
    const cells = trs[i].querySelectorAll('th, td');
    const vals = [];
    let nonEmptyCount = 0;
    for (let j = 0; j < cells.length; j += 1) {
      const v = cleanCell(cells[j].innerText || cells[j].textContent || '');
      if (v) nonEmptyCount += 1;
      vals.push(v); // Preserve empty corner cells so horizontal headers stay aligned
    }
    if (nonEmptyCount >= 2) {
      out.push(vals.join(' | '));
    }
  }
  return out.join('\n');
}

function ariaGridToRows(container) {
  const rows = container.querySelectorAll('[role="row"], [class*="table-row"], [class*="tr--"], [class*="size-row"]');
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    const cells = rows[i].querySelectorAll('[role="columnheader"], [role="rowheader"], [role="cell"], [role="gridcell"], div, span');
    const vals = [];
    for (let j = 0; j < cells.length; j += 1) {
      const c = cells[j];
      if (c.children && c.children.length > 0 && c.tagName !== 'TD' && c.tagName !== 'TH') continue;
      const v = cleanCell(c.innerText || c.textContent || '');
      if (v && v.length <= 28) vals.push(v);
    }
    if (vals.length >= 2) out.push(vals.join(' | '));
  }
  return out.join('\n');
}

export function inferGarmentType(doc = document) {
  const h1 = doc.querySelector('h1');
  const blob = `${doc.title || ''} ${h1?.innerText || ''} ${location.pathname || ''}`;
  for (let i = 0; i < GARMENT_RULES.length; i += 1) {
    if (GARMENT_RULES[i].re.test(blob)) return GARMENT_RULES[i].type;
  }
  return null;
}

export function extractChart(root = document) {
  let bestText = '';
  let bestScore = 0;
  let bestEl = null;
  const chartImgEls = [];
  const seenSrc = new Set();

  const docs = collectDocuments(root);
  for (const doc of docs) {
    // 1. HTML <table> elements
    const tables = doc.querySelectorAll('table');
    for (let t = 0; t < tables.length; t += 1) {
      const tbl = tables[t];
      if (!isVisible(tbl)) continue;
      const r = tbl.getBoundingClientRect();
      if (r.width < 120 || r.height < 55) continue;
      const txt = tableToRows(tbl);
      let sc = scoreChartText(txt);
      if (sc <= 0) continue;
      if (isInModalOrDialog(tbl)) sc += 60;
      if (r.top >= -100 && r.top <= (window.innerHeight || 1e6) + 100) sc += 25;
      if (sc > bestScore) {
        bestScore = sc;
        bestText = txt.slice(0, 6000);
        bestEl = tbl;
      }
    }

    // 2. ARIA / CSS-Grid / Div tables
    if (bestScore < 60) {
      const containers = doc.querySelectorAll(
        '[role="table"], [role="grid"], [class*="size-chart"], [class*="sizeChart"], [class*="size-guide"], [class*="sizeGuide"], [class*="size_table"], [data-testid*="size-guide"], [data-testid*="size-chart"]'
      );
      for (let c = 0; c < containers.length; c += 1) {
        const el = containers[c];
        if (!isVisible(el)) continue;
        // Skip our own extension chrome
        if (el.closest?.('#dressapp-overlay-root, #dressapp-fab, #dressapp-crop-banner')) continue;
        const cr = el.getBoundingClientRect();
        if (cr.width < 150 || cr.height < 80) continue;
        const gTxt = ariaGridToRows(el);
        let gSc = scoreChartText(gTxt);
        if (gSc <= 0) continue;
        if (isInModalOrDialog(el)) gSc += 50;
        if (gSc > bestScore) {
          bestScore = gSc;
          bestText = gTxt.slice(0, 6000);
          bestEl = el;
        }
      }
    }

    // 3. Explicit size-chart <img> elements
    const imgs = doc.querySelectorAll('img');
    for (let m = 0; m < imgs.length; m += 1) {
      const img = imgs[m];
      if (!isVisible(img)) continue;
      const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
      if (!src || !/^https?:\/\//i.test(src) || src.startsWith('data:')) continue;
      if (/\.(svg|gif)(\?|$)/i.test(src)) continue;
      if (seenSrc.has(src)) continue;
      const ir = img.getBoundingClientRect();
      const w = img.naturalWidth || ir.width || 0;
      const h = img.naturalHeight || ir.height || 0;
      if (w < 240 || h < 120) continue;
      const meta = `${img.alt || ''} ${img.title || ''} ${typeof img.className === 'string' ? img.className : ''} ${src}`;
      const inChartContainer = Boolean(img.closest?.('[role="dialog"], [aria-modal="true"], [class*="size-guide" i], [class*="size-chart" i], [class*="sizeChart" i], [class*="sizeGuide" i]'));
      if (!STRICT_CHART_IMG_RE.test(meta) && !(inChartContainer && w >= 280 && h >= 140)) continue;
      seenSrc.add(src);
      chartImgEls.push(img);
      if (chartImgEls.length >= 6) break;
    }
  }

  return { text: bestText, el: bestEl, imageEls: chartImgEls, score: bestScore };
}

export function findSizeGuideTrigger(root = document) {
  const selector = 'button, a, [role="button"], [role="link"], summary, label, span, div[tabindex]';
  let bestEl = null;
  let bestScore = 0;
  let bestLabel = '';

  const docs = collectDocuments(root);
  for (const doc of docs) {
    const nodes = doc.querySelectorAll(selector);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (!isVisible(el)) continue;
      if (el.closest?.('#dressapp-overlay-root, #dressapp-fab, #dressapp-crop-banner')) continue;
      const txt = cleanCell(el.innerText || el.textContent || '');
      const aria = cleanCell(el.getAttribute ? (el.getAttribute('aria-label') || '') : '');
      const testId = cleanCell(el.getAttribute ? (el.getAttribute('data-testid') || '') : '');
      const href = cleanCell(el.getAttribute ? (el.getAttribute('href') || '') : '');
      const label = txt || aria;
      if (!label || label.length < 2 || label.length > 42) continue;

      if (el.querySelectorAll && el.querySelectorAll('button, a, input').length > 0 && el.tagName !== 'BUTTON' && el.tagName !== 'A') {
        continue;
      }

      if (/add to (bag|cart)|buy now|checkout|select size|choose size/i.test(label)) continue;

      let sc = 0;
      if (GUIDE_TRIGGER_RE.test(label)) sc += 100;
      else if (GUIDE_CONTAINS_RE.test(label)) sc += 65;
      else if (GUIDE_CONTAINS_RE.test(aria) || GUIDE_CONTAINS_RE.test(testId) || /#size[-_]?guide|#size[-_]?chart/i.test(href)) sc += 55;
      else continue;

      const tag = el.tagName.toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || el.getAttribute('role') === 'button') sc += 30;
      if (label.length <= 16) sc += 10;

      if (sc > bestScore) {
        bestScore = sc;
        bestEl = el;
        bestLabel = label;
      }
    }
  }
  return bestEl ? { el: bestEl, label: bestLabel } : null;
}

function _bgLuminance(el) {
  try {
    const view = el.ownerDocument?.defaultView || window;
    const bg = view?.getComputedStyle?.(el)?.backgroundColor || '';
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
    if (!m) return null;
    if (m[4] !== undefined && parseFloat(m[4]) < 0.2) return null;
    const [r, g, b] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  } catch (_) {
    return null;
  }
}

function _isToggleActive(el) {
  if (!el) return false;
  if (el.getAttribute?.('aria-pressed') === 'true') return true;
  if (el.getAttribute?.('aria-selected') === 'true') return true;
  if (el.getAttribute?.('aria-checked') === 'true') return true;
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(active|selected|checked|current|on)\b/i.test(cls)) return true;
  return false;
}

export function detectActiveModalUnits(root = document) {
  let cmEl = null;
  let inEl = null;
  try {
    const docs = collectDocuments(root);
    for (const doc of docs) {
      const nodes = doc.querySelectorAll('button, [role="tab"], [role="radio"], [role="button"], span, label');
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i];
        if (!isVisible(el) || !isInModalOrDialog(el)) continue;
        const txt = cleanCell(el.innerText || el.textContent || '');
        if (!cmEl && /^(cm|cms)$/i.test(txt)) cmEl = el;
        if (!inEl && /^(in|inch|inches)$/i.test(txt)) inEl = el;
      }
      if (cmEl && inEl) break;
    }
  } catch (_) {}

  if (!cmEl || !inEl) return null;
  const cmActive = _isToggleActive(cmEl);
  const inActive = _isToggleActive(inEl);
  if (inActive && !cmActive) return 'in';
  if (cmActive && !inActive) return 'cm';

  // Fallback for visual pill toggles like AliExpress (dark active pill vs light inactive pill)
  const cmLum = _bgLuminance(cmEl);
  const inLum = _bgLuminance(inEl);
  if (cmLum !== null && inLum !== null && Math.abs(cmLum - inLum) > 0.25) {
    return inLum < cmLum ? 'in' : 'cm';
  }
  return null;
}

export function trySwitchUnitsIfNeeded(preferredUnits = 'cm', root = document) {
  try {
    const active = detectActiveModalUnits(root);
    if (active === preferredUnits) return false;
    const targetRe = preferredUnits === 'in' ? /^(in|inch|inches)$/i : /^(cm|cms)$/i;
    const docs = collectDocuments(root);
    for (const doc of docs) {
      const nodes = doc.querySelectorAll('button, [role="tab"], [role="radio"], [role="button"], span, label');
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i];
        if (!isVisible(el) || !isInModalOrDialog(el)) continue;
        const txt = cleanCell(el.innerText || el.textContent || '');
        if (targetRe.test(txt)) {
          el.click();
          return true;
        }
      }
    }
  } catch (_) {}
  return false;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function autoFindSizeChart({ preferredUnits = 'cm', onStatus } = {}) {
  const safeUnits = preferredUnits === 'in' ? 'in' : 'cm';

  // Stage 1: Check if a size chart is already open / rendered on the page
  let initial = extractChart(document);
  if ((initial.text && initial.score >= 55) || initial.imageEls.length > 0) {
    if (trySwitchUnitsIfNeeded(safeUnits, document)) {
      await delay(250);
      initial = extractChart(document);
    }
    onStatus?.('reading');
    return {
      found: true,
      autoOpened: false,
      triggerLabel: '',
      text: initial.text || null,
      el: initial.el || null,
      imageEls: initial.imageEls,
      chartUnits: detectActiveModalUnits(document),
      garmentType: inferGarmentType(document),
    };
  }

  // Stage 2: Automatically locate and click the Size Guide / Size Chart trigger
  const trigger = findSizeGuideTrigger(document);
  if (!trigger) {
    return {
      found: Boolean(initial.text && initial.text.length > 20),
      autoOpened: false,
      triggerLabel: '',
      text: initial.text && initial.text.length > 20 ? initial.text : null,
      el: initial.el || null,
      imageEls: initial.imageEls,
      chartUnits: detectActiveModalUnits(document),
      garmentType: inferGarmentType(document),
    };
  }

  onStatus?.('opening', trigger.label);
  try {
    trigger.el.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    trigger.el.click();
  } catch (_) {
    return {
      found: false,
      autoOpened: false,
      triggerLabel: trigger.label,
      text: null,
      el: null,
      imageEls: [],
      chartUnits: null,
      garmentType: inferGarmentType(document),
    };
  }

  // Poll up to ~2.8s for the modal / drawer / tab to render
  const maxAttempts = 8;
  let lastAfter = null;
  let switchedUnits = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await delay(350);
    if (!switchedUnits) {
      switchedUnits = trySwitchUnitsIfNeeded(safeUnits, document);
      if (switchedUnits) {
        // Give the modal a brief moment to re-render values in the requested unit
        await delay(250);
      }
    }
    const after = extractChart(document);
    lastAfter = after;
    if ((after.text && after.score >= 45) || after.imageEls.length > 0) {
      onStatus?.('reading');
      return {
        found: true,
        autoOpened: true,
        triggerLabel: trigger.label,
        text: after.text || null,
        el: after.el || null,
        imageEls: after.imageEls,
        chartUnits: detectActiveModalUnits(document),
        garmentType: inferGarmentType(document),
      };
    }
  }

  const finalRes = lastAfter?.text ? lastAfter : initial;
  return {
    found: Boolean((finalRes.text && finalRes.text.length > 20) || finalRes.imageEls.length > 0),
    autoOpened: true,
    triggerLabel: trigger.label,
    text: finalRes.text && finalRes.text.length > 20 ? finalRes.text : null,
    el: finalRes.el || null,
    imageEls: finalRes.imageEls || [],
    chartUnits: detectActiveModalUnits(document),
    garmentType: inferGarmentType(document),
  };
}
