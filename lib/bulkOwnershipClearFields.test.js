import { describe, it, expect } from 'vitest';
import { bulkOwnershipClearFields } from './bulkOwnershipClearFields.js';

describe('bulkOwnershipClearFields', () => {
  // Regression test for a real, previously-shipped bug: a bulk
  // Set-ownership to "Sold" left for_sale/asking_price untouched on a
  // genuinely for-sale item (CHANGELOG.md, Sept 2026).
  it('clears for_sale/asking_price and wishlist fields when moving to sold', () => {
    const result = bulkOwnershipClearFields('sold');
    expect(result).toEqual({
      price_alert_threshold: null,
      price_alert_threshold_currency: null,
      wishlist_priority: null,
      for_sale: false,
      asking_price: null,
      asking_price_currency: null,
    });
  });

  it('keeps for_sale/asking_price fields out of the clear set when moving to owned, but clears wishlist fields', () => {
    const result = bulkOwnershipClearFields('owned');
    expect(result).toEqual({
      price_alert_threshold: null,
      price_alert_threshold_currency: null,
      wishlist_priority: null,
    });
    expect(result).not.toHaveProperty('for_sale');
    expect(result).not.toHaveProperty('asking_price');
    expect(result).not.toHaveProperty('asking_price_currency');
  });

  it('keeps wishlist fields out of the clear set when moving to wishlist, but clears for_sale/asking_price', () => {
    const result = bulkOwnershipClearFields('wishlist');
    expect(result).toEqual({
      for_sale: false,
      asking_price: null,
      asking_price_currency: null,
    });
    expect(result).not.toHaveProperty('price_alert_threshold');
    expect(result).not.toHaveProperty('price_alert_threshold_currency');
    expect(result).not.toHaveProperty('wishlist_priority');
  });
});
