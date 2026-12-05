/**
 * Safe currency code normalization and formatting helpers.
 *
 * `Intl.NumberFormat(..., { style: 'currency', currency })` throws a `RangeError`
 * whenever `currency` is not a valid 3-letter ISO-4217 code (for example if a
 * browser translation extension, autofill, or legacy record stored `" دينار USD"`
 * or `"€"`). Every price formatter across the app should go through these helpers
 * so malformed currency values degrade gracefully instead of crashing the page.
 */

const SYMBOL_TO_CURRENCY = {
  '$': 'USD',
  'US$': 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '₪': 'ILS',
  '¥': 'JPY',
  '₹': 'INR',
  '₽': 'RUB',
  '₩': 'KRW',
  '₺': 'TRY',
  '฿': 'THB',
  '₫': 'VND',
  '₴': 'UAH',
  '₱': 'PHP',
  '₦': 'NGN',
  'CHF': 'CHF',
};

const KNOWN_ISO_CODES = new Set([
  'USD', 'EUR', 'GBP', 'ILS', 'CAD', 'AUD', 'JPY', 'INR', 'RUB', 'CNY',
  'BRL', 'MXN', 'CHF', 'AED', 'SAR', 'ZAR', 'SGD', 'HKD', 'SEK', 'NOK',
  'TRY', 'NZD', 'KRW', 'TWD', 'ARS', 'CLP', 'COP', 'PEN', 'UYU', 'MYR',
  'THB', 'IDR', 'PHP', 'EGP', 'DKK', 'PLN', 'JOD', 'KWD', 'QAR', 'BHD',
  'OMR', 'LBP', 'MAD', 'TND', 'DZD', 'IQD', 'CZK', 'HUF', 'RON', 'BGN',
  'HRK', 'ISK', 'UAH', 'NGN', 'KES', 'GHS', 'PKR', 'BDT', 'LKR', 'VND',
]);

function isIntlSupportedCurrency(code) {
  try {
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
    return true;
  } catch {
    return false;
  }
}

export function normalizeCurrency(raw, fallback = 'USD') {
  const safeFallback =
    typeof fallback === 'string' && /^[A-Z]{3}$/.test(fallback.trim().toUpperCase())
      ? fallback.trim().toUpperCase()
      : 'USD';

  if (typeof raw !== 'string') return safeFallback;
  const trimmed = raw.trim();
  if (!trimmed) return safeFallback;

  if (SYMBOL_TO_CURRENCY[trimmed]) {
    return SYMBOL_TO_CURRENCY[trimmed];
  }

  const upper = trimmed.toUpperCase();
  if (/^[A-Z]{3}$/.test(upper) && isIntlSupportedCurrency(upper)) {
    return upper;
  }

  // Extract a standalone 3-letter ISO currency token such as `" دينار USD"`.
  const tokens = upper.match(/\b[A-Z]{3}\b/g) || [];
  for (const token of tokens) {
    if (KNOWN_ISO_CODES.has(token) && isIntlSupportedCurrency(token)) {
      return token;
    }
  }

  return safeFallback;
}

export function formatCurrency(cents, cur = 'USD', { locale = 'en-US', amountIsUnits = false } = {}) {
  const numeric = Number(cents);
  const amount = Number.isFinite(numeric) ? (amountIsUnits ? numeric : numeric / 100) : 0;
  const currency = normalizeCurrency(cur, 'USD');
  const safeLocale = typeof locale === 'string' && locale.trim() ? locale : 'en-US';

  try {
    return new Intl.NumberFormat(safeLocale, { style: 'currency', currency }).format(amount);
  } catch {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
    } catch {
      return `$${amount.toFixed(2)}`;
    }
  }
}
