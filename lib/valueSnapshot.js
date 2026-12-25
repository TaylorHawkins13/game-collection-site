// Converts an amount from one currency to another using a rates table
// shaped like the currency_rates_to_usd table (code -> "USD per 1 unit
// of code", the same direction api/cron/refresh-currency-rates/route.js
// writes and leaderboard/page.js already reads). Falls back to a 1:1
// passthrough whenever either currency's rate is missing (rates not
// loaded yet, or a currency code not in the table) rather than
// producing NaN or throwing — same "coalesce to 1:1 rather than vanish"
// rule currency-aware-valuable-leaderboard-migration.sql already uses
// server-side for the leaderboard ranking.
export function convertAmount(amount, fromCode, toCode, rates) {
  if (!rates || !fromCode || !toCode || fromCode === toCode) return amount;
  const fromRate = rates[fromCode];
  const toRate = rates[toCode];
  if (!fromRate || !toRate) return amount;
  const usd = amount * fromRate;
  return usd / toRate;
}

// Blends the two price signals a game item can have into a single
// "estimated value": the last eBay "Check price" result when there is
// one (a live market signal), falling back to the manually-entered
// purchase price otherwise. Only counts owned items — wishlist/sold
// items aren't part of "what your collection is worth." Digital items
// are excluded entirely (not just from the eBay side) — there's no
// resale market for them, so even a manually-entered purchase price
// shouldn't count toward collection value.
//
// Pass `{ rates, targetCurrency }` (rates shaped as above, targetCurrency
// the currency the returned total should be expressed in) to convert each
// item's own price — tagged with market_price_currency or price_currency,
// whichever field actually backed the value used — into that currency
// before summing, closing ROADMAP.md's "Live currency conversion": an
// account with items priced in more than one currency (a real case, not
// hypothetical — confirmed against production data) used to have this
// silently sum raw numbers across currencies as if they were the same
// unit. Omit `opts` entirely (or pass one without both `rates` and
// `targetCurrency`) and this behaves exactly as before — a plain,
// unconverted sum — so any caller not yet updated for this keeps working
// unchanged. A line item with no stored currency of its own (a row saved
// before that column existed) falls back to targetCurrency, same
// "no way to know, so assume today's" rule components/GameCard.jsx's
// formatTaggedPrice already applies to display.
export function estimateCollectionValue(games, opts = {}) {
  const { rates, targetCurrency } = opts;
  const convert = Boolean(rates && targetCurrency);
  const owned = (games || []).filter((g) => g.ownership === 'owned' && g.copy_type !== 'digital');
  let total = 0;
  let pricedCount = 0;
  for (const g of owned) {
    const usingMarket = g.market_price != null;
    const raw = usingMarket ? g.market_price : g.price;
    const v = raw != null ? parseFloat(raw) : NaN;
    if (!Number.isNaN(v)) {
      if (convert) {
        const itemCurrency = (usingMarket ? g.market_price_currency : g.price_currency) || targetCurrency;
        total += convertAmount(v, itemCurrency, targetCurrency, rates);
      } else {
        total += v;
      }
      pricedCount += 1;
    }
  }
  return {
    total: Math.round(total * 100) / 100,
    itemCount: owned.length,
    pricedCount,
  };
}
