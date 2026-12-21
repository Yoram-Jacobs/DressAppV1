/**
 * packages/api-client/src/shoppingCatalog.js
 *
 * Platform-agnostic curated retail store directory, URL helpers, and
 * personalized brand sizing logic shared by DressApp Web and Mobile.
 */

export const SAVED_SHOPPING_STORES_KEY = 'dressapp.saved_shopping_stores';
export const SHOPPING_FAB_POS_KEY = 'dressapp.shopping_fab_pos';
export const CHROME_EXTENSION_STORE_URL =
  'https://chromewebstore.google.com/detail/dressapp-shopping-assista/jdhaijhhipacplnjlhmnjaljhfmeoidp';

export const STORE_CATEGORIES = [
  { id: 'all', labelKey: 'shoppingHub.catAll', defaultLabel: 'All Stores' },
  { id: 'fast_fashion', labelKey: 'shoppingHub.catFastFashion', defaultLabel: 'Fast Fashion' },
  { id: 'marketplaces', labelKey: 'shoppingHub.catMarketplaces', defaultLabel: 'Marketplaces' },
  { id: 'contemporary', labelKey: 'shoppingHub.catContemporary', defaultLabel: 'Contemporary & Luxury' },
  { id: 'sportswear', labelKey: 'shoppingHub.catSportswear', defaultLabel: 'Sportswear' },
];

export const CURATED_PLATFORMS = [
  // Fast Fashion
  {
    id: 'zara',
    name: 'Zara',
    category: 'fast_fashion',
    domain: 'zara.com',
    url: 'https://www.zara.com',
    appScheme: 'zara://',
    color: '#000000',
    logoText: 'ZARA',
    isFrameProtected: true,
  },
  {
    id: 'hm',
    name: 'H&M',
    category: 'fast_fashion',
    domain: 'hm.com',
    url: 'https://www2.hm.com',
    appScheme: 'hm://',
    color: '#e50010',
    logoText: 'H&M',
    isFrameProtected: true,
  },
  {
    id: 'mango',
    name: 'Mango',
    category: 'fast_fashion',
    domain: 'mango.com',
    url: 'https://shop.mango.com',
    appScheme: 'mango://',
    color: '#111111',
    logoText: 'MANGO',
    isFrameProtected: true,
  },
  {
    id: 'pullandbear',
    name: 'Pull & Bear',
    category: 'fast_fashion',
    domain: 'pullandbear.com',
    url: 'https://www.pullandbear.com',
    appScheme: 'pullandbear://',
    color: '#1e293b',
    logoText: 'P&B',
    isFrameProtected: true,
  },
  {
    id: 'bershka',
    name: 'Bershka',
    category: 'fast_fashion',
    domain: 'bershka.com',
    url: 'https://www.bershka.com',
    appScheme: 'bershka://',
    color: '#0f172a',
    logoText: 'BSK',
    isFrameProtected: true,
  },
  {
    id: 'stradivarius',
    name: 'Stradivarius',
    category: 'fast_fashion',
    domain: 'stradivarius.com',
    url: 'https://www.stradivarius.com',
    appScheme: 'stradivarius://',
    color: '#2d3748',
    logoText: 'STR',
    isFrameProtected: true,
  },

  // Marketplaces
  {
    id: 'asos',
    name: 'ASOS',
    category: 'marketplaces',
    domain: 'asos.com',
    url: 'https://www.asos.com',
    appScheme: 'asos://',
    color: '#2d2d2d',
    logoText: 'asos',
    isFrameProtected: true,
  },
  {
    id: 'shein',
    name: 'SHEIN',
    category: 'marketplaces',
    domain: 'shein.com',
    url: 'https://www.shein.com',
    appScheme: 'shein://',
    color: '#000000',
    logoText: 'SHEIN',
    isFrameProtected: true,
  },
  {
    id: 'aliexpress',
    name: 'AliExpress',
    category: 'marketplaces',
    domain: 'aliexpress.com',
    url: 'https://www.aliexpress.com',
    appScheme: 'aliexpress://',
    color: '#e62e04',
    logoText: 'Ali',
    isFrameProtected: false,
  },
  {
    id: 'amazon_fashion',
    name: 'Amazon Fashion',
    category: 'marketplaces',
    domain: 'amazon.com',
    url: 'https://www.amazon.com/fashion',
    appScheme: 'amazon://',
    color: '#ff9900',
    logoText: 'AMZN',
    isFrameProtected: true,
  },
  {
    id: 'zalando',
    name: 'Zalando',
    category: 'marketplaces',
    domain: 'zalando.com',
    url: 'https://www.zalando.com',
    appScheme: 'zalando://',
    color: '#ff6900',
    logoText: 'ZAL',
    isFrameProtected: true,
  },

  // Contemporary & Luxury
  {
    id: 'cos',
    name: 'COS',
    category: 'contemporary',
    domain: 'cos.com',
    url: 'https://www.cos.com',
    appScheme: 'cos://',
    color: '#1a202c',
    logoText: 'COS',
    isFrameProtected: true,
  },
  {
    id: 'massimodutti',
    name: 'Massimo Dutti',
    category: 'contemporary',
    domain: 'massimodutti.com',
    url: 'https://www.massimodutti.com',
    appScheme: 'massimodutti://',
    color: '#1e293b',
    logoText: 'MD',
    isFrameProtected: true,
  },
  {
    id: 'farfetch',
    name: 'Farfetch',
    category: 'contemporary',
    domain: 'farfetch.com',
    url: 'https://www.farfetch.com',
    appScheme: 'farfetch://',
    color: '#000000',
    logoText: 'FF',
    isFrameProtected: true,
  },
  {
    id: 'aritzia',
    name: 'Aritzia',
    category: 'contemporary',
    domain: 'aritzia.com',
    url: 'https://www.aritzia.com',
    appScheme: 'aritzia://',
    color: '#334155',
    logoText: 'ARZ',
    isFrameProtected: true,
  },
  {
    id: 'nordstrom',
    name: 'Nordstrom',
    category: 'contemporary',
    domain: 'nordstrom.com',
    url: 'https://www.nordstrom.com',
    appScheme: 'nordstrom://',
    color: '#0f172a',
    logoText: 'ND',
    isFrameProtected: true,
  },

  // Sportswear & Streetwear
  {
    id: 'nike',
    name: 'Nike',
    category: 'sportswear',
    domain: 'nike.com',
    url: 'https://www.nike.com',
    appScheme: 'nike://',
    color: '#111827',
    logoText: 'NIKE',
    isFrameProtected: true,
  },
  {
    id: 'adidas',
    name: 'Adidas',
    category: 'sportswear',
    domain: 'adidas.com',
    url: 'https://www.adidas.com',
    appScheme: 'adidas://',
    color: '#000000',
    logoText: 'ADI',
    isFrameProtected: true,
  },
  {
    id: 'uniqlo',
    name: 'Uniqlo',
    category: 'sportswear',
    domain: 'uniqlo.com',
    url: 'https://www.uniqlo.com',
    appScheme: 'uniqlo://',
    color: '#ef4444',
    logoText: 'UQ',
    isFrameProtected: true,
  },
  {
    id: 'urbanoutfitters',
    name: 'Urban Outfitters',
    category: 'sportswear',
    domain: 'urbanoutfitters.com',
    url: 'https://www.urbanoutfitters.com',
    appScheme: 'urbanoutfitters://',
    color: '#3b82f6',
    logoText: 'UO',
    isFrameProtected: true,
  },
];

export const DEFAULT_SAVED_STORE_IDS = ['zara', 'asos', 'hm', 'shein'];

const BRAND_TIP_IDS = new Set([
  'zara',
  'shein',
  'mango',
  'hm',
  'asos',
  'nike',
  'adidas',
  'aliexpress',
  'uniqlo',
]);

export function getBrandFitTipKey(brandId) {
  const id = String(brandId || '').toLowerCase();
  return BRAND_TIP_IDS.has(id)
    ? `shoppingHub.tips.${id}`
    : 'shoppingHub.tips.default';
}

export function isUrlString(str) {
  if (!str) return false;
  const s = String(str).trim();
  return (
    /^https?:\/\//i.test(s) ||
    /^www\./i.test(s) ||
    /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(\/.*)?$/i.test(s)
  );
}

export function normalizeShoppingUrl(str) {
  let s = String(str || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) {
    s = `https://${s}`;
  }
  return s;
}

export function extractUrlFromText(rawUrl, rawText = '') {
  const combined = `${rawUrl || ''} ${rawText || ''}`.trim();
  if (!combined) return '';
  const match = combined.match(/https?:\/\/[^\s"'<>]+/i);
  if (match) return match[0];
  if (isUrlString(rawUrl)) return normalizeShoppingUrl(rawUrl);
  if (isUrlString(rawText)) return normalizeShoppingUrl(rawText);
  return String(rawUrl || '').trim();
}

export function isProductUrl(url) {
  if (!url) return false;
  const s = String(url).trim();
  return (
    /product|item|garment|\/p\/|\.html|\/pd\/|\/dp\/|detail|prd\//i.test(s) ||
    s.split('/').length > 4
  );
}

export function extractHostname(urlOrHost) {
  if (!urlOrHost) return '';
  const normalized = normalizeShoppingUrl(urlOrHost);
  try {
    return new URL(normalized).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return String(urlOrHost)
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .toLowerCase();
  }
}

export function matchCuratedPlatform(urlOrHost) {
  const host = extractHostname(urlOrHost);
  if (!host) return null;
  return (
    CURATED_PLATFORMS.find(
      (p) =>
        p.domain.toLowerCase() === host ||
        host.endsWith(`.${p.domain.toLowerCase()}`) ||
        host.includes(p.domain.toLowerCase()),
    ) || null
  );
}

export function buildCustomStoreFromUrl(url) {
  const fullUrl = normalizeShoppingUrl(url);
  const host = extractHostname(fullUrl) || 'store';
  return {
    id: `custom_${host.replace(/[^a-z0-9]/gi, '_')}`,
    name: host,
    domain: host,
    url: fullUrl,
    color: '#0f172a',
    logoText: host.slice(0, 2).toUpperCase(),
    category: 'custom',
    isFrameProtected: false,
  };
}

export function calculateBrandSizes(brandId, user) {
  const bm = user?.body_measurements || user?.measurements || {};
  const sex = String(user?.sex || user?.gender || 'unisex').toLowerCase();

  // 1. Tops / Shirts
  let topSize = bm.shirt_size || bm.top_size || '';
  if (!topSize && bm.chest) {
    const c = parseFloat(bm.chest);
    if (!Number.isNaN(c)) {
      if (sex === 'female') {
        if (c < 82) topSize = 'XS (34)';
        else if (c < 88) topSize = 'S (36)';
        else if (c < 94) topSize = 'M (38)';
        else if (c < 102) topSize = 'L (40)';
        else if (c < 110) topSize = 'XL (42)';
        else topSize = 'XXL (44)';
      } else {
        if (c < 90) topSize = 'XS (46)';
        else if (c < 96) topSize = 'S (48)';
        else if (c < 104) topSize = 'M (50)';
        else if (c < 112) topSize = 'L (52)';
        else if (c < 120) topSize = 'XL (54)';
        else topSize = 'XXL (56)';
      }
    }
  }

  // 2. Bottoms / Pants
  let bottomSize = bm.pants_size || bm.bottom_size || '';
  if (!bottomSize && bm.waist) {
    const w = parseFloat(bm.waist);
    if (!Number.isNaN(w)) {
      if (sex === 'female') {
        if (w < 64) bottomSize = '32 (XXS)';
        else if (w < 68) bottomSize = '34 (XS)';
        else if (w < 74) bottomSize = '36 (S)';
        else if (w < 80) bottomSize = '38 (M)';
        else if (w < 86) bottomSize = '40 (L)';
        else if (w < 94) bottomSize = '42 (XL)';
        else bottomSize = '44 (XXL)';
      } else {
        if (w < 76) bottomSize = '28-29 (XS)';
        else if (w < 82) bottomSize = '30-31 (S)';
        else if (w < 88) bottomSize = '32-33 (M)';
        else if (w < 94) bottomSize = '34-35 (L)';
        else if (w < 100) bottomSize = '36-38 (XL)';
        else bottomSize = '40+ (XXL)';
      }
    }
  }

  // 3. Shoes
  let shoeSize = bm.shoe_size || '';
  if (!shoeSize && bm.foot_length) {
    const fl = parseFloat(bm.foot_length);
    if (!Number.isNaN(fl)) {
      const eu = Math.round((fl + 1.5) * 1.5);
      shoeSize = `${eu} EU`;
    }
  }

  const hasCustomMeasurements = Boolean(
    bm.chest ||
      bm.waist ||
      bm.hip ||
      bm.hips ||
      bm.foot_length ||
      bm.shirt_size ||
      bm.top_size ||
      bm.pants_size ||
      bm.bottom_size ||
      bm.shoe_size,
  );

  return {
    brandId: brandId || null,
    topSize: topSize || 'M',
    bottomSize: bottomSize || '38',
    shoeSize: shoeSize || '41 EU',
    hasCustomMeasurements,
    chest: bm.chest,
    waist: bm.waist,
    hip: bm.hip || bm.hips,
    footLength: bm.foot_length,
  };
}
