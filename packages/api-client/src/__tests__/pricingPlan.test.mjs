import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATZMAI_FEE_PERCENT,
  PLAN_CONFIG,
  CREDIT_PACK_CONFIG,
  getPlanConfig,
  getTierDisplayPrice,
  computeAtzmaiFeeCents,
} from '../pricingPlan.js';

describe('PricingPlan (@dressapp/api-client)', () => {
  it('defines updated Manager (9.99 / 60 cr) and Professional (19.99 / 180 cr) ladder', () => {
    assert.equal(PLAN_CONFIG.manager.monthly_price_cents, 999);
    assert.equal(PLAN_CONFIG.manager.annual_price_cents, 9900);
    assert.equal(PLAN_CONFIG.manager.monthly_credits, 60);

    assert.equal(PLAN_CONFIG.professional.monthly_price_cents, 1999);
    assert.equal(PLAN_CONFIG.professional.annual_price_cents, 19900);
    assert.equal(PLAN_CONFIG.professional.monthly_credits, 180);

    assert.equal(getPlanConfig('pro').id, 'manager');
    assert.equal(getPlanConfig('business').id, 'professional');
    assert.equal(getPlanConfig('unknown').id, 'free');
  });

  it('keeps every credit pack strictly more expensive per credit than subscribing', () => {
    const managerRate = PLAN_CONFIG.manager.monthly_price_cents / PLAN_CONFIG.manager.monthly_credits;
    const proRate = PLAN_CONFIG.professional.monthly_price_cents / PLAN_CONFIG.professional.monthly_credits;
    for (const pack of CREDIT_PACK_CONFIG) {
      const packRate = pack.price_cents / pack.credits;
      assert.ok(packRate > managerRate, `${pack.pack} should exceed Manager rate`);
      assert.ok(packRate > proRate, `${pack.pack} should exceed Pro rate`);
    }
  });

  it('formats display prices and computes flat 5% Atzmai fee', () => {
    assert.equal(ATZMAI_FEE_PERCENT, 5);
    assert.equal(getTierDisplayPrice('manager', false).priceStr, '$9.99');
    assert.equal(getTierDisplayPrice('manager', true).priceStr, '$99');
    assert.equal(getTierDisplayPrice('professional', false).priceStr, '$19.99');
    assert.equal(getTierDisplayPrice('professional', true).priceStr, '$199');
    assert.equal(computeAtzmaiFeeCents(300), 15);
    assert.equal(computeAtzmaiFeeCents(999), 50);
    assert.equal(computeAtzmaiFeeCents(1999), 100);
  });
});
