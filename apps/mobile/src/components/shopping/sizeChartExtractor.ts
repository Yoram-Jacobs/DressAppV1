/**
 * apps/mobile/src/components/shopping/sizeChartExtractor.ts
 *
 * Universal, retailer-agnostic WebView injection script that:
 *   1. Detects any already-open size chart across HTML <table>, ARIA/div grids,
 *      and explicit size-chart <img> elements (never random product photos).
 *   2. If no chart is visible yet, dynamically locates and clicks the page's
 *      Size Guide / Size Chart trigger across 11 languages, polls up to ~2.8s
 *      for the modal/drawer/tab to render, optionally switches to the user's
 *      preferred units (cm/in), and re-extracts the opened chart.
 *   3. Infers garment_type and extracts product title + og:image metadata so
 *      the backend matches the right body dimensions (upper/lower/footwear).
 *
 * Uses strictly read-only inspection + clicking the visible Size Guide button.
 * Does NOT touch anti-bot protections, CAPTCHAs, checkout, or auth flows.
 */

export function buildAutoFindSizeChartScript(preferredUnits: 'cm' | 'in' = 'cm'): string {
  const safeUnits = preferredUnits === 'in' ? 'in' : 'cm';
  return `
(function() {
  var PREFERRED_UNITS = '${safeUnits}';
  var post = function(payload) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    } catch (e) {}
  };

  var GARMENT_RULES = [
    { re: /(\\b(shoes?|sneakers?|boots?|sandals?|loafers?|heels?|flats?|slippers?|trainers?|footwear)\\b|נעליים|נעל|מגפיים|סניקרס|סנדלים)/i, type: 'shoes' },
    { re: /(\\b(tracksuit|sweatsuit|jogging\\s*suit|two[- ]?piece|2[- ]?piece|matching\\s*set|co-?ord)\\b|חליפת\\s*טרנינג|טרנינג)/i, type: 'tracksuit' },
    { re: /(\\b(pants?|trousers?|jeans?|shorts?|leggings?|joggers?|cargo|chinos?|slacks?)\\b|מכנסיים|מכנס|ג'?ינס|שורטס|טייץ)/i, type: 'pants' },
    { re: /(\\b(skirts?|skorts?)\\b|חצאית|חצאיות)/i, type: 'skirt' },
    { re: /(\\b(dress|dresses|jumpsuit|romper|gown|playsuit)\\b|שמלה|שמלות|אוברול)/i, type: 'dress' },
    { re: /(\\b(jacket|coat|blazer|parka|trench|cardigan|hoodie|sweater|pullover|sweatshirt|vest)\\b|ז'?קט|ג'?קט|מעיל|בלייזר|סוודר|קפוצ'?ון|קרדיגן)/i, type: 'jacket' },
    { re: /(\\b(t-?shirt|tee|shirt|blouse|top|polo|tank|camisole|bodysuit)\\b|חולצה|חולצת|טישירט|טי-שירט|גופייה|פולו)/i, type: 'shirt' }
  ];

  // Multi-language size-chart column keywords
  var AREA_WORDS = [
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
    'المقاس', 'الصدر', 'الخصر', 'الأرداف'
  ];

  // Multi-language triggers that open a size chart/guide modal or section
  var GUIDE_TRIGGER_RE = /^(?:view |show |see |open |find )?(?:product |my |the )?(?:size ?(?:guide|chart|table|info|matrix|measurements?)|sizing ?(?:guide|chart|info)|fit ?guide|find (?:my|your) size|measurement guide|gu[ií]a de tallas|tabla de tallas|guide des tailles|tableau des tailles|gr[öo][ßs]entabelle|gr[öo][ßs]enberatung|gr[öo][ßs]enf[üu]hrer|guida alle taglie|tabella taglie|guia de tamanhos|tabela de tamanhos|таблица размеров|гид по размерам|מדריך מידות|טבלת מידות|尺码表|尺寸表|尺码指南|サイズガイド|サイズ表|دليل المقاسات|جدول المقاسات)$/i;
  var GUIDE_CONTAINS_RE = /(size\\s*guide|size\\s*chart|sizing\\s*guide|sizing\\s*chart|fit\\s*guide|find\\s+(?:my|your)\\s+size|gu[ií]a\\s+de\\s+tallas|tabla\\s+de\\s+tallas|guide\\s+des\\s+tailles|gr[öo][ßs]entabelle|guida\\s+alle\\s+taglie|guia\\s+de\\s+tamanhos|таблица\\s+размеров|מדריך\\s+מידות|טבלת\\s+מידות|尺码表|尺寸表|サイズガイド|サイズ表|دليل\\s+المقاسات|جدول\\s+المقاسات)/i;
  var STRICT_CHART_IMG_RE = /(size[-_ ]?chart|size[-_ ]?guide|sizechart|sizeguide|measur(?:e|ement)|spec[-_ ]?table)/i;

  function cleanCell(s) {
    return (s || '').replace(/\\s+/g, ' ').replace(/\\|/g, '/').replace(/[\\u200B-\\u200F\\uFEFF]/g, '').trim();
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0)) {
      return false;
    }
    return true;
  }

  function inferGarmentType() {
    var h1 = document.querySelector('h1');
    var blob = (document.title || '') + ' ' + (h1 ? (h1.innerText || '') : '') + ' ' + window.location.pathname;
    for (var i = 0; i < GARMENT_RULES.length; i++) {
      if (GARMENT_RULES[i].re.test(blob)) return GARMENT_RULES[i].type;
    }
    return '';
  }

  function scoreChartText(txt) {
    if (!txt || txt.length < 22) return 0;
    var lower = txt.toLowerCase();
    var kwHits = 0;
    for (var i = 0; i < AREA_WORDS.length; i++) {
      if (lower.indexOf(AREA_WORDS[i]) >= 0) kwHits++;
    }
    if (kwHits < 2) return 0;
    var score = kwHits * 15;
    if (/\\b(xxs|xs|s|m|l|xl|xxl|2xl|3xl|4xl)\\b/i.test(txt)) score += 30;
    if (/\\d{2,3}(\\.\\d)?\\s*[-–~]\\s*\\d{2,3}/.test(txt)) score += 25;
    if (/\\d{2,3}(\\.\\d)?/.test(txt)) score += 10;
    return score;
  }

  function isInModalOrDialog(el) {
    var cur = el;
    var depth = 0;
    while (cur && depth < 8) {
      var role = (cur.getAttribute && cur.getAttribute('role')) || '';
      var cls = (typeof cur.className === 'string' ? cur.className : '') + ' ' + (cur.id || '');
      if (/dialog|modal|drawer|sheet|overlay|popup|size[-_ ]?guide|size[-_ ]?chart/i.test(role + ' ' + cls)) {
        return true;
      }
      if (window.getComputedStyle) {
        var st = window.getComputedStyle(cur);
        if ((st.position === 'fixed' || st.position === 'sticky') && parseInt(st.zIndex || '0', 10) >= 10) {
          return true;
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function tableToRows(tbl) {
    var trs = tbl.querySelectorAll('tr');
    var out = [];
    for (var i = 0; i < trs.length; i++) {
      var cells = trs[i].querySelectorAll('th, td');
      var vals = [];
      var nonEmptyCount = 0;
      for (var j = 0; j < cells.length; j++) {
        var v = cleanCell(cells[j].innerText || cells[j].textContent || '');
        if (v) nonEmptyCount++;
        vals.push(v); // Keep empty corner cells so H&M/Zara horizontal headers stay aligned!
      }
      if (nonEmptyCount >= 2) {
        out.push(vals.join(' | '));
      }
    }
    return out.join('\\n');
  }

  function ariaGridToRows(container) {
    var rows = container.querySelectorAll('[role="row"], [class*="table-row"], [class*="tr--"], [class*="size-row"]');
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var cells = rows[i].querySelectorAll('[role="columnheader"], [role="rowheader"], [role="cell"], [role="gridcell"], div, span');
      var vals = [];
      for (var j = 0; j < cells.length; j++) {
        var c = cells[j];
        if (c.children && c.children.length > 0 && c.tagName !== 'TD' && c.tagName !== 'TH') continue;
        var v = cleanCell(c.innerText || c.textContent || '');
        if (v && v.length <= 28) vals.push(v);
      }
      if (vals.length >= 2) out.push(vals.join(' | '));
    }
    return out.join('\\n');
  }

  function extractChart() {
    var bestText = '';
    var bestScore = 0;

    // 1. HTML <table> elements (SHEIN, Zara, H&M, ASOS, Amazon, Uniqlo, Nordstrom, Nike, etc.)
    var tables = document.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var tbl = tables[t];
      if (!isVisible(tbl)) continue;
      var r = tbl.getBoundingClientRect();
      if (r.width < 120 || r.height < 55) continue;
      var txt = tableToRows(tbl);
      var sc = scoreChartText(txt);
      if (sc <= 0) continue;
      if (isInModalOrDialog(tbl)) sc += 60;
      if (r.top >= -100 && r.top <= window.innerHeight + 100) sc += 25;
      if (sc > bestScore) {
        bestScore = sc;
        bestText = txt.slice(0, 6000);
      }
    }

    // 2. ARIA / CSS-Grid / Div tables (modern React/Next.js retail apps)
    if (bestScore < 60) {
      var containers = document.querySelectorAll(
        '[role="table"], [role="grid"], [class*="size-chart"], [class*="sizeChart"], [class*="size-guide"], [class*="sizeGuide"], [class*="size_table"], [data-testid*="size-guide"], [data-testid*="size-chart"]'
      );
      for (var c = 0; c < containers.length; c++) {
        var el = containers[c];
        if (!isVisible(el)) continue;
        var cr = el.getBoundingClientRect();
        if (cr.width < 150 || cr.height < 80) continue;
        var gTxt = ariaGridToRows(el);
        var gSc = scoreChartText(gTxt);
        if (gSc <= 0) continue;
        if (isInModalOrDialog(el)) gSc += 50;
        if (gSc > bestScore) {
          bestScore = gSc;
          bestText = gTxt.slice(0, 6000);
        }
      }
    }

    // 3. Explicit size-chart <img> elements ONLY (AliExpress, Asian boutiques, etc.)
    var chartImgs = [];
    var seenSrc = new Set();
    var imgs = document.querySelectorAll('img');
    for (var m = 0; m < imgs.length; m++) {
      var img = imgs[m];
      var src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
      if (!src || !/^https?:\\/\\//i.test(src) || src.startsWith('data:')) continue;
      if (/\\.(svg|gif)(\\?|$)/i.test(src)) continue;
      if (seenSrc.has(src)) continue;
      var ir = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0 };
      var w = img.naturalWidth || ir.width || 0;
      var h = img.naturalHeight || ir.height || 0;
      if (w < 240 || h < 120) continue;
      var meta = ((img.alt || '') + ' ' + (img.title || '') + ' ' + (img.className || '') + ' ' + src);
      if (!STRICT_CHART_IMG_RE.test(meta)) continue;
      seenSrc.add(src);
      chartImgs.push(src);
      if (chartImgs.length >= 6) break;
    }

    return { text: bestText, imageUrls: chartImgs, score: bestScore };
  }

  function findSizeGuideTrigger() {
    var selector = 'button, a, [role="button"], [role="link"], summary, label, span, div[tabindex]';
    var nodes = document.querySelectorAll(selector);
    var bestEl = null;
    var bestScore = 0;
    var bestLabel = '';

    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isVisible(el)) continue;
      var txt = cleanCell(el.innerText || el.textContent || '');
      var aria = cleanCell(el.getAttribute ? (el.getAttribute('aria-label') || '') : '');
      var testId = cleanCell(el.getAttribute ? (el.getAttribute('data-testid') || '') : '');
      var href = cleanCell(el.getAttribute ? (el.getAttribute('href') || '') : '');
      var label = txt || aria;
      if (!label || label.length < 2 || label.length > 42) continue;

      // Avoid clicking giant wrapper containers with lots of child controls
      if (el.querySelectorAll && el.querySelectorAll('button, a, input').length > 0 && el.tagName !== 'BUTTON' && el.tagName !== 'A') {
        continue;
      }

      var sc = 0;
      if (GUIDE_TRIGGER_RE.test(label)) sc += 100;
      else if (GUIDE_CONTAINS_RE.test(label)) sc += 65;
      else if (GUIDE_CONTAINS_RE.test(aria) || GUIDE_CONTAINS_RE.test(testId) || /#size[-_]?guide|#size[-_]?chart/i.test(href)) sc += 55;
      else continue;

      var tag = el.tagName.toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || el.getAttribute('role') === 'button') sc += 30;
      if (label.length <= 16) sc += 10;
      if (/add to (bag|cart)|buy now|checkout|select size|choose size/i.test(label)) continue;

      if (sc > bestScore) {
        bestScore = sc;
        bestEl = el;
        bestLabel = label;
      }
    }
    return bestEl ? { el: bestEl, label: bestLabel } : null;
  }

  function trySwitchUnitsIfNeeded() {
    try {
      var targetRe = PREFERRED_UNITS === 'in' ? /^(in|inch|inches)$/i : /^(cm|cms)$/i;
      var nodes = document.querySelectorAll('button, [role="tab"], [role="radio"], [role="button"], span, label');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!isVisible(el) || !isInModalOrDialog(el)) continue;
        var txt = cleanCell(el.innerText || el.textContent || '');
        if (targetRe.test(txt)) {
          el.click();
          break;
        }
      }
    } catch (e) {}
  }

  function normalizeUrl(u) {
    if (!u) return '';
    u = String(u).trim();
    if (u.indexOf('//') === 0) return 'https:' + u;
    return /^https?:\\/\\//i.test(u) ? u : '';
  }

  function isJunkProductImg(url, alt) {
    if (!url) return true;
    var blob = (url + ' ' + (alt || '')).toLowerCase();
    if (/\\.(svg|gif)(\\?|$)/i.test(url)) return true;
    return /(logo|favicon|sprite|icon|badge|avatar|placeholder|size[-_ ]?chart|size[-_ ]?guide|sizechart|sizeguide|payment|visa|mastercard|paypal|qrcode|qr[-_]?code|app[-_]?store|play[-_]?store|shein[-_]?share|default[-_]?share|blank|1x1|pixel|loading)/i.test(blob);
  }

  function pickProductImage() {
    var ogEl = document.querySelector('meta[property="og:image"]');
    var twEl = document.querySelector('meta[name="twitter:image"]');
    var ogUrl = normalizeUrl((ogEl && ogEl.getAttribute('content')) || (twEl && twEl.getAttribute('content')) || '');

    // Prefer a real visible product hero photo over og:image (SHEIN/Temu often set og:image to their brand logo!)
    var bestImg = '';
    var bestScore = 0;
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (!isVisible(img)) continue;
      if (isInModalOrDialog(img)) continue;
      var src = normalizeUrl(img.currentSrc || img.src || img.getAttribute('data-src') || img.getAttribute('data-original') || '');
      if (!src || isJunkProductImg(src, img.alt || img.title || '')) continue;
      var r = img.getBoundingClientRect();
      var natW = img.naturalWidth || r.width || 0;
      var natH = img.naturalHeight || r.height || 0;
      if (r.width < 140 || r.height < 140 || natW < 220 || natH < 220) continue;
      var ratio = natW / Math.max(natH, 1);
      if (ratio < 0.35 || ratio > 1.8) continue;

      var cls = (typeof img.className === 'string' ? img.className : '') + ' ' + (img.alt || '') + ' ' + ((img.parentElement && typeof img.parentElement.className === 'string') ? img.parentElement.className : '');
      var sc = Math.min(r.width * r.height, 250000) / 5000;
      if (/product|goods|gallery|carousel|swiper|slider|main[-_]?img|hero|detail|crop/i.test(cls)) sc += 40;
      if (ratio >= 0.55 && ratio <= 1.15) sc += 20;
      if (r.top >= -150 && r.top <= window.innerHeight * 1.4) sc += 15;
      if (img.naturalWidth >= 400) sc += 15;
      if (sc > bestScore) {
        bestScore = sc;
        bestImg = src;
      }
    }
    if (bestImg) return bestImg;
    return isJunkProductImg(ogUrl, '') ? '' : ogUrl;
  }

  function pickProductTitle() {
    var badRe = /^(product summary|skip to|main content|menu|search|home|cart|bag|סיכום המוצר|דלג אל|תוכן ראשי)/i;
    var candidates = [
      document.querySelector('#productTitle'),
      document.querySelector('[data-testid="product-title"]'),
      document.querySelector('[data-testid="productName"]'),
      document.querySelector('meta[property="og:title"]'),
      document.querySelector('meta[name="twitter:title"]')
    ];
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!el) continue;
      var raw = el.tagName === 'META' ? el.getAttribute('content') : (el.innerText || el.textContent);
      var cleaned = cleanCell(raw || '').replace(/\\s*[\\|–—-]\\s*(amazon|shein|h&m|zara|asos|uniqlo|mango).*$/i, '');
      if (cleaned && cleaned.length >= 3 && !badRe.test(cleaned)) {
        return cleaned.slice(0, 140);
      }
    }
    var h1s = document.querySelectorAll('h1');
    for (var j = 0; j < h1s.length; j++) {
      var ht = cleanCell(h1s[j].innerText || h1s[j].textContent || '');
      if (ht && ht.length >= 3 && !badRe.test(ht)) return ht.slice(0, 140);
    }
    return cleanCell(document.title || '').slice(0, 140);
  }

  function parsePriceNumber(raw) {
    if (raw === null || raw === undefined) return '';
    var s = String(raw).replace(/\\s+/g, '').replace(/[^0-9.,]/g, '');
    if (!s) return '';
    var lastComma = s.lastIndexOf(',');
    var lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot && lastComma >= 0 && s.length - lastComma - 1 <= 2) {
      s = s.replace(/\\./g, '').replace(',', '.');
    } else if (lastDot > lastComma && lastDot >= 0) {
      s = s.replace(/,/g, '');
    } else if (lastComma >= 0 && lastDot < 0) {
      s = (s.length - lastComma - 1 <= 2) ? s.replace(',', '.') : s.replace(/,/g, '');
    }
    var n = parseFloat(s);
    if (!isFinite(n) || n <= 0 || n > 100000) return '';
    return n.toFixed(2).replace(/\\.00$/, '');
  }

  function detectCurrency(text, fallback) {
    var t = String(text || '');
    if (/₪|\\bILS\\b|\\bNIS\\b/i.test(t)) return 'ILS';
    if (/€|\\bEUR\\b/i.test(t)) return 'EUR';
    if (/£|\\bGBP\\b/i.test(t)) return 'GBP';
    if (/\\bCAD\\b|C\\$/i.test(t)) return 'CAD';
    if (/\\bAUD\\b|A\\$/i.test(t)) return 'AUD';
    if (/\\bCHF\\b/i.test(t)) return 'CHF';
    if (/\\bPLN\\b|zł/i.test(t)) return 'PLN';
    if (/\\bTRY\\b|₺/i.test(t)) return 'TRY';
    if (/₹|\\bINR\\b/i.test(t)) return 'INR';
    if (/₽|\\bRUB\\b/i.test(t)) return 'RUB';
    if (/R\\$|\\bBRL\\b/i.test(t)) return 'BRL';
    if (/\\bJPY\\b/i.test(t)) return 'JPY';
    if (/\\bCNY\\b|\\bRMB\\b/i.test(t)) return 'CNY';
    if (/\\bUSD\\b|US\\$|\\$/i.test(t)) return 'USD';
    return fallback || '';
  }

  function pickProductPrice() {
    // 1. Structured JSON-LD Product schema (most reliable across Zara, H&M, ASOS, Nike, etc.)
    try {
      var ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (var i = 0; i < ldScripts.length; i++) {
        var txt = ldScripts[i].textContent || '';
        if (!txt || txt.indexOf('price') < 0) continue;
        var data = JSON.parse(txt);
        var queue = Array.isArray(data) ? data.slice() : [data];
        while (queue.length > 0) {
          var node = queue.shift();
          if (!node || typeof node !== 'object') continue;
          if (Array.isArray(node['@graph'])) {
            for (var g = 0; g < node['@graph'].length; g++) queue.push(node['@graph'][g]);
          }
          var offers = node.offers;
          if (offers) {
            var offerList = Array.isArray(offers) ? offers : [offers];
            for (var o = 0; o < offerList.length; o++) {
              var of = offerList[o];
              if (!of || typeof of !== 'object') continue;
              var pVal = parsePriceNumber(of.price !== undefined ? of.price : of.lowPrice);
              if (pVal) {
                var curr = String(of.priceCurrency || '').trim().toUpperCase();
                return { price: pVal, currency: curr || 'USD' };
              }
            }
          }
        }
      }
    } catch (e) {}

    // 2. OpenGraph / schema.org meta tags
    var pMeta = document.querySelector(
      'meta[property="product:price:amount"], meta[property="og:price:amount"], meta[itemprop="price"]'
    );
    var cMeta = document.querySelector(
      'meta[property="product:price:currency"], meta[property="og:price:currency"], meta[itemprop="priceCurrency"]'
    );
    if (pMeta) {
      var mp = parsePriceNumber(pMeta.getAttribute('content') || pMeta.innerText || '');
      if (mp) {
        var mc = cMeta ? String(cMeta.getAttribute('content') || cMeta.innerText || '').trim().toUpperCase() : '';
        return { price: mp, currency: mc || detectCurrency(pMeta.innerText, '') || 'USD' };
      }
    }

    // 3. Visible price DOM selectors (Amazon, SHEIN, AliExpress, H&M, Zara, generic)
    var selectors = [
      '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
      '#corePrice_feature_div .a-price .a-offscreen',
      '.a-price .a-offscreen',
      '[data-testid="current-price"]',
      '[data-testid*="product-price"]',
      '[class*="price-current"]',
      '[class*="current-price"]',
      '[class*="sale-price"]',
      '[class*="product-price"]',
      '[class*="ProductPrice"]',
      '[class*="goods-price"]',
      '[class*="price--current"]',
      '[class*="priceValue"]'
    ];
    for (var s = 0; s < selectors.length; s++) {
      var els = document.querySelectorAll(selectors[s]);
      for (var k = 0; k < els.length; k++) {
        var el = els[k];
        if (!el) continue;
        // Skip strikethrough "was" prices
        var cls = (typeof el.className === 'string' ? el.className : '') + ' ' + ((el.parentElement && typeof el.parentElement.className === 'string') ? el.parentElement.className : '');
        if (/strike|old[-_]?price|orig[-_]?price|was[-_]?price|line[-_]?through|before/i.test(cls)) continue;
        var rawTxt = cleanCell(el.innerText || el.textContent || '');
        if (!rawTxt || rawTxt.length > 36) continue;
        var m = rawTxt.match(/([₪€£₹₽₺]|US\\$|C\\$|A\\$|R\\$|\\$|ILS|NIS|EUR|GBP|USD|CAD|AUD|CHF|PLN|TRY|INR|RUB|BRL|JPY|CNY)?\\s*([0-9][0-9.,]{0,11})\\s*([₪€£₹₽₺]|ILS|NIS|EUR|GBP|USD|CAD|AUD|CHF|PLN|TRY|INR|RUB|BRL|JPY|CNY)?/i);
        if (!m) continue;
        var num = parsePriceNumber(m[2]);
        if (!num) continue;
        var sym = (m[1] || '') + ' ' + (m[3] || '');
        var cur = detectCurrency(sym, '') || detectCurrency(rawTxt, '');
        if (cur) {
          return { price: num, currency: cur };
        }
      }
    }
    return { price: '', currency: '' };
  }

  function buildMeta() {
    var priceInfo = pickProductPrice();
    return {
      url: window.location.href,
      pageTitle: pickProductTitle(),
      productImage: pickProductImage(),
      garmentType: inferGarmentType(),
      price: priceInfo.price,
      currency: priceInfo.currency
    };
  }

  function emitResult(res, autoOpened, triggerLabel) {
    var meta = buildMeta();
    post({
      type: 'DRESSAPP_AUTO_SIZE_RESULT',
      found: Boolean((res.text && res.text.length > 20) || (res.imageUrls && res.imageUrls.length > 0)),
      autoOpened: Boolean(autoOpened),
      triggerLabel: triggerLabel || '',
      url: meta.url,
      pageTitle: meta.pageTitle,
      productImage: meta.productImage,
      garmentType: meta.garmentType,
      price: meta.price,
      currency: meta.currency,
      text: res.text || '',
      imageUrls: res.imageUrls || []
    });
  }

  // Stage 1: Check if a size chart is already open / rendered on the page
  var initial = extractChart();
  if ((initial.text && initial.score >= 55) || (initial.imageUrls && initial.imageUrls.length > 0)) {
    post({ type: 'DRESSAPP_SIZE_STATUS', stage: 'reading' });
    emitResult(initial, false, '');
    return;
  }

  // Stage 2: Automatically locate and click the Size Guide / Size Chart trigger
  var trigger = findSizeGuideTrigger();
  if (!trigger) {
    emitResult(initial, false, '');
    return;
  }

  post({ type: 'DRESSAPP_SIZE_STATUS', stage: 'opening', label: trigger.label });
  try {
    if (trigger.el.scrollIntoView) {
      trigger.el.scrollIntoView({ behavior: 'instant', block: 'center' });
    }
    trigger.el.click();
  } catch (e) {
    emitResult(initial, false, trigger.label);
    return;
  }

  // Poll up to ~2.8s for modal / drawer / tab to render
  var attempts = 0;
  var maxAttempts = 8;
  var timer = setInterval(function() {
    attempts++;
    if (attempts === 2) {
      trySwitchUnitsIfNeeded();
    }
    var after = extractChart();
    if ((after.text && after.score >= 45) || (after.imageUrls && after.imageUrls.length > 0)) {
      clearInterval(timer);
      post({ type: 'DRESSAPP_SIZE_STATUS', stage: 'reading' });
      emitResult(after, true, trigger.label);
      return;
    }
    if (attempts >= maxAttempts) {
      clearInterval(timer);
      emitResult(after.text ? after : initial, true, trigger.label);
    }
  }, 350);
})();
true;
`;
}
