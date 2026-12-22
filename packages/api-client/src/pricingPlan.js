/**
 * Single source of truth for DressApp subscription tiers, credit grants,
 * top-up packs, and Atzmai Sachir processing fee (5% flat, no fixed fee).
 *
 * Payment routing:
 *  - Plans, Ad Campaigns, and Credit Packs -> Atzmai Sachir (5% flat fee)
 *  - Marketplace transactions -> PayPal (configured in backend/app/config.py)
 */

export const ATZMAI_FEE_PERCENT = 5;

/** @type {Record<string, { id: string, name: string, monthly_price_cents: number, annual_price_cents: number, monthly_price: number, annual_price: number, monthly_credits: number, onboarding_credits: number, daily_limit: number, closet_limit: number | null, features: string[] }>} */
export const PLAN_CONFIG = Object.freeze({
  free: Object.freeze({
    id: 'free',
    name: 'Free',
    monthly_price_cents: 0,
    annual_price_cents: 0,
    monthly_price: 0,
    annual_price: 0,
    monthly_credits: 0,
    onboarding_credits: 5,
    daily_limit: 10,
    closet_limit: 100,
    features: Object.freeze([
      '5 onboarding credits',
      'Up to 100 closet items',
      'Up to 10 requests per day',
      'Cluster upload (with 15+ credits)',
      'Community support',
    ]),
  }),
  manager: Object.freeze({
    id: 'manager',
    name: 'Manager',
    monthly_price_cents: 999,
    annual_price_cents: 9900,
    monthly_price: 9.99,
    annual_price: 99,
    monthly_credits: 60,
    onboarding_credits: 0,
    daily_limit: 999999,
    closet_limit: null,
    features: Object.freeze([
      '60 AI credits / month (not cumulative)',
      'Cluster garment upload included',
      'Unlimited closet items',
      'Unlimited daily requests',
      'Marketplace selling & renting',
      'Trend Scout',
      'Scheduler & push notifications',
      'Priority support',
    ]),
  }),
  professional: Object.freeze({
    id: 'professional',
    name: 'Professional',
    monthly_price_cents: 1999,
    annual_price_cents: 19900,
    monthly_price: 19.99,
    annual_price: 199,
    monthly_credits: 180,
    onboarding_credits: 0,
    daily_limit: 999999,
    closet_limit: null,
    features: Object.freeze([
      '180 AI credits / month (not cumulative)',
      'Cluster garment upload included',
      'Unlimited closet items',
      'Unlimited daily requests',
      'Marketplace selling & renting',
      'Trend Scout',
      'Scheduler & push notifications',
      'Ad Campaigns included',
      'Dedicated support',
    ]),
  }),
});

export const CREDIT_PACK_CONFIG = Object.freeze([
  Object.freeze({ pack: '10', id: 'pack_10', credits: 10, price_cents: 300, price_usd: 3, name: 'Starter Pack' }),
  Object.freeze({ pack: '50', id: 'pack_50', credits: 50, price_cents: 1200, price_usd: 12, name: 'Popular Pack' }),
  Object.freeze({ pack: '100', id: 'pack_100', credits: 100, price_cents: 2000, price_usd: 20, name: 'Power Stylist' }),
]);

export const DEFAULT_PRICING_TIERS = Object.freeze([
  Object.freeze({ ...PLAN_CONFIG.free, price: PLAN_CONFIG.free.monthly_price_cents }),
  Object.freeze({ ...PLAN_CONFIG.manager, price: PLAN_CONFIG.manager.monthly_price_cents }),
  Object.freeze({
    ...PLAN_CONFIG.professional,
    price: PLAN_CONFIG.professional.monthly_price_cents,
    recommended: true,
  }),
]);

/**
 * Look up plan configuration by tier name (case-insensitive, defaults to `free`).
 * @param {string | null | undefined} tier
 */
export function getPlanConfig(tier) {
  const key = String(tier || 'free').trim().toLowerCase();
  if (key === 'pro' || key === 'manager') return PLAN_CONFIG.manager;
  if (key === 'business' || key === 'professional') return PLAN_CONFIG.professional;
  return PLAN_CONFIG.free;
}

/**
 * Format a USD price for display (omits `.00` on whole dollars, keeps `.99`).
 * @param {number} dollars
 * @returns {string}
 */
export function formatPlanPrice(dollars) {
  const num = Number(dollars || 0);
  if (Number.isInteger(num)) return `$${num}`;
  return `$${num.toFixed(2)}`;
}

/**
 * Return formatted price + subtitle strings for a tier and billing cadence.
 * @param {string | null | undefined} tierName
 * @param {boolean} isAnnual
 */
export function getTierDisplayPrice(tierName, isAnnual = false) {
  const cfg = getPlanConfig(tierName);
  const amount = isAnnual ? cfg.annual_price : cfg.monthly_price;
  const priceStr = formatPlanPrice(amount);
  const periodStr = cfg.id === 'free' ? '' : isAnnual ? '/yr' : '/mo';
  return {
    cfg,
    amount,
    priceStr,
    periodStr,
    rawAmount: Number.isInteger(amount) ? String(amount) : amount.toFixed(2),
  };
}

/**
 * Compute Atzmai Sachir processing fee (5% flat, rounded to nearest cent).
 * @param {number} amountCents
 * @returns {number}
 */
export function computeAtzmaiFeeCents(amountCents) {
  const cents = Math.max(0, Math.round(Number(amountCents) || 0));
  return Math.round(cents * (ATZMAI_FEE_PERCENT / 100));
}
