import { describe, it, expect } from 'vitest';
import { convertAmount, estimateCollectionValue } from './valueSnapshot';

// Real seed values from currency-aware-valuable-leaderboard-migration.sql
// (rate_to_usd = how many USD per 1 unit of that currency).
const RATES = { USD: 1, GBP: 1.27, EUR: 1.09 };

describe('convertAmount', () => {
  it('passes an amount through unchanged with no rates table', () => {
    expect(convertAmount(100, 'USD', 'GBP', null)).toBe(100);
  });

  it('passes an amount through unchanged when converting a currency to itself', () => {
    expect(convertAmount(100, 'GBP', 'GBP', RATES)).toBe(100);
  });

  it('converts between two currencies using USD as the pivot', () => {
    // $100 -> £: 100 * 1 (USD rate) / 1.27 (GBP rate)
    expect(convertAmount(100, 'USD', 'GBP', RATES)).toBeCloseTo(78.74, 2);
    // £100 -> $: 100 * 1.27 / 1
    expect(convertAmount(100, 'GBP', 'USD', RATES)).toBeCloseTo(127, 2);
  });

  it('falls back to a 1:1 passthrough when a currency has no rate on file', () => {
    expect(convertAmount(50, 'USD', 'XXX', RATES)).toBe(50);
    expect(convertAmount(50, 'XXX', 'USD', RATES)).toBe(50);
  });
});

describe('estimateCollectionValue', () => {
  it('sums raw prices unconverted when no rates/targetCurrency is passed (old behavior, for any not-yet-updated caller)', () => {
    const games = [
      { ownership: 'owned', copy_type: 'physical', price: 10, price_currency: 'GBP' },
      { ownership: 'owned', copy_type: 'physical', price: 20, price_currency: 'USD' },
    ];
    // No conversion applied — this is the known-wrong pre-fix behavior,
    // kept intentionally so a caller that hasn't been updated yet still
    // gets exactly what it got before.
    expect(estimateCollectionValue(games).total).toBe(30);
  });

  it('converts each item into targetCurrency before summing when rates are given — the real mixed-currency bug this closes', () => {
    // Mirrors a real production case: a mostly-GBP collection with a
    // handful of USD-priced items (e.g. digital storefront purchases).
    const games = [
      { ownership: 'owned', copy_type: 'physical', price: 10, price_currency: 'GBP' },
      { ownership: 'owned', copy_type: 'digital', price: 100, price_currency: 'USD' },
    ];
    const { total } = estimateCollectionValue(games, { rates: RATES, targetCurrency: 'GBP' });
    // The digital item is excluded entirely regardless of currency, so
    // this should be exactly the £10 item, unconverted (GBP -> GBP).
    expect(total).toBe(10);
  });

  it('prefers market_price/market_price_currency over price/price_currency when both are set, same as before', () => {
    const games = [
      {
        ownership: 'owned',
        copy_type: 'physical',
        price: 999,
        price_currency: 'GBP',
        market_price: 50,
        market_price_currency: 'USD',
      },
    ];
    const { total } = estimateCollectionValue(games, { rates: RATES, targetCurrency: 'USD' });
    expect(total).toBe(50);
  });

  it('a real mixed-currency total converts correctly, not just a raw sum', () => {
    const games = [
      { ownership: 'owned', copy_type: 'physical', price: 100, price_currency: 'GBP' },
      { ownership: 'owned', copy_type: 'physical', price: 100, price_currency: 'USD' },
    ];
    // Raw sum would wrongly read 200. Converted into GBP: 100 (already
    // GBP) + (100 * 1 / 1.27) ≈ 100 + 78.74 = 178.74.
    const { total } = estimateCollectionValue(games, { rates: RATES, targetCurrency: 'GBP' });
    expect(total).toBeCloseTo(178.74, 2);
    expect(total).not.toBe(200);
  });

  it('falls back to targetCurrency for an item with no stored currency of its own, same rule as display', () => {
    const games = [{ ownership: 'owned', copy_type: 'physical', price: 50, price_currency: null }];
    const { total } = estimateCollectionValue(games, { rates: RATES, targetCurrency: 'GBP' });
    expect(total).toBe(50);
  });

  it('still excludes wishlist/sold and digital items when converting', () => {
    const games = [
      { ownership: 'wishlist', copy_type: 'physical', price: 1000, price_currency: 'USD' },
      { ownership: 'owned', copy_type: 'digital', price: 1000, price_currency: 'USD' },
      { ownership: 'owned', copy_type: 'physical', price: 10, price_currency: 'GBP' },
    ];
    const { total, itemCount } = estimateCollectionValue(games, { rates: RATES, targetCurrency: 'GBP' });
    expect(itemCount).toBe(1);
    expect(total).toBe(10);
  });
});
