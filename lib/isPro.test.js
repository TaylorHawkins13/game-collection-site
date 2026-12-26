import { describe, it, expect } from 'vitest';
import { isProUser } from './isPro.js';

describe('isProUser', () => {
  it('is true once pro_purchased_at has ever been set', () => {
    expect(isProUser({ pro_purchased_at: '2026-12-26T00:00:00.000Z' })).toBe(true);
  });

  it('is false when pro_purchased_at is null', () => {
    expect(isProUser({ pro_purchased_at: null })).toBe(false);
  });

  it('is false when pro_purchased_at is missing entirely', () => {
    expect(isProUser({})).toBe(false);
  });

  it('is false for a null/undefined profile rather than throwing', () => {
    expect(isProUser(null)).toBe(false);
    expect(isProUser(undefined)).toBe(false);
  });

  it('does not treat an empty string as set', () => {
    expect(isProUser({ pro_purchased_at: '' })).toBe(false);
  });
});
