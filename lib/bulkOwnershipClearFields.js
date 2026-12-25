// The exact rule the dashboard's bulk "Set ownership" action uses to
// decide which ownership-dependent fields need clearing when several
// items change ownership at once — pulled out of handleBulkOwnership()
// in app/dashboard/DashboardClient.jsx (Dec 2026, ROADMAP.md item 15) so
// it's unit-tested instead of only covered by hand-testing the bulk
// toolbar. Mirrors GameModal.jsx's single-item save handler (see
// lib/buildGameSavePayload.js): price_alert_threshold/
// price_alert_threshold_currency/wishlist_priority are wishlist-only,
// for_sale/asking_price/asking_price_currency are owned-only — each
// cleared whenever ownership moves away from the one value it applies
// to, so a stale "High priority" or "For sale · $50" can't linger on a
// row that's no longer a wishlist/owned item. This exact gap was a real,
// shipped bug (Sept 2026): a bulk Set-ownership to "Sold" left
// for_sale/asking_price untouched on a genuinely for-sale item, because
// this rule existed in GameModal's single-item save but not here.
//
// `ownership` is the new value every selected item is about to be set
// to ('owned' | 'wishlist' | 'sold'). Returns just the fields that need
// clearing -- spread this into the update alongside { ownership } itself.
export function bulkOwnershipClearFields(ownership) {
  return {
    ...(ownership !== 'wishlist'
      ? { price_alert_threshold: null, price_alert_threshold_currency: null, wishlist_priority: null }
      : {}),
    ...(ownership !== 'owned' ? { for_sale: false, asking_price: null, asking_price_currency: null } : {}),
  };
}
