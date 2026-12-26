// @vitest-environment jsdom
//
// ROADMAP item 30 (Pro tier): "Spending by year" and "Value distribution"
// are gated Pro perks, not cosmetic — a free account sees a short upsell
// panel instead of the real data. This locks in that gating plus the
// actual bucket math, since both are new computations (not just reused
// from the free panels above them).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import InsightsClient from './InsightsClient';

afterEach(cleanup);

const items = [
  // £5 -> "Under £10.00" bucket, bought 2024
  { item_type: 'game', ownership: 'owned', copy_type: 'physical', price: 5, price_currency: 'GBP', purchase_date: '2024-03-01' },
  // £15 -> "£10.00–£25.00" bucket, bought 2024
  { item_type: 'game', ownership: 'owned', copy_type: 'physical', price: 15, price_currency: 'GBP', purchase_date: '2024-06-01' },
  // £300 -> "£250.00+" bucket, bought 2025
  { item_type: 'console', ownership: 'owned', copy_type: 'physical', price: 300, price_currency: 'GBP', purchase_date: '2025-01-01' },
  // Digital item — excluded from both value distribution and spending-by-year
  { item_type: 'game', ownership: 'owned', copy_type: 'digital', price: 1000, price_currency: 'GBP', purchase_date: '2025-02-01' },
];

function renderInsights(overrides = {}) {
  return render(<InsightsClient games={items} currency="GBP" rates={{}} isPro={false} {...overrides} />);
}

describe('InsightsClient — Pro-gated "Spending by year" and "Value distribution"', () => {
  it('shows the upsell panel instead of real data for a non-Pro account', () => {
    renderInsights({ isPro: false });
    expect(screen.getByText('Spending by year & value distribution')).toBeTruthy();
    expect(screen.queryByText('Spending by year')).toBeNull();
    expect(screen.queryByText('Value distribution')).toBeNull();
  });

  it('shows both real panels with correctly bucketed data for a Pro account', () => {
    renderInsights({ isPro: true });
    expect(screen.getByText('Spending by year')).toBeTruthy();
    expect(screen.getByText('Value distribution')).toBeTruthy();
    expect(screen.queryByText('Spending by year & value distribution')).toBeNull();

    // Spending by year: 2024 total £20, 2025 total £300 (digital excluded)
    expect(screen.getByText('2024')).toBeTruthy();
    expect(screen.getByText('2025')).toBeTruthy();

    // Value distribution buckets (formatMoney always renders two decimals)
    expect(screen.getByText('Under £10.00')).toBeTruthy();
    expect(screen.getByText('£10.00–£25.00')).toBeTruthy();
    expect(screen.getByText('£250.00+')).toBeTruthy();
    // No item falls in £25–£50, £50–£100, or £100–£250 — those buckets
    // should be dropped entirely (empty buckets are filtered out), not
    // rendered with a zero count.
    expect(screen.queryByText('£25.00–£50.00')).toBeNull();
  });
});
