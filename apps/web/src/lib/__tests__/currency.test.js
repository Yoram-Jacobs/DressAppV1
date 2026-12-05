import { formatCurrency, normalizeCurrency } from '@/lib/currency';

describe('currency normalization and safe formatting', () => {
  test('extracts valid ISO currency from corrupted translated strings like " دينار USD"', () => {
    expect(normalizeCurrency(' دينار USD')).toBe('USD');
    expect(normalizeCurrency('ils')).toBe('ILS');
    expect(normalizeCurrency('€')).toBe('EUR');
    expect(normalizeCurrency('₪')).toBe('ILS');
    expect(normalizeCurrency('')).toBe('USD');
    expect(normalizeCurrency(null)).toBe('USD');
    expect(normalizeCurrency('NOTACURRENCY')).toBe('USD');
  });

  test('formatCurrency never throws RangeError on malformed currency or cents', () => {
    expect(formatCurrency(20000, ' دينار USD')).toBe('$200.00');
    expect(formatCurrency(10000, 'ILS')).toBe('₪100.00');
    expect(formatCurrency(null, '???')).toBe('$0.00');
    expect(formatCurrency(25, ' دينار USD', { amountIsUnits: true })).toBe('$25.00');
  });
});
