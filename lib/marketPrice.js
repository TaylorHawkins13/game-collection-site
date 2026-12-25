// Builds a search string tailored to the item type for eBay price lookups —
// a bare title finds a lot of unrelated junk, so tack on whatever extra
// detail narrows it down best for that type. Shared between the per-item
// "Check eBay price" button (GameModal) and the "Refresh all prices" bulk
// action (DashboardClient) so both search the same way.
// Completeness swings a game's real value hugely — a loose cart and a
// complete-in-box copy of the same game can be 3-5x apart in price — so
// it's worth folding into the search itself rather than just averaging
// across whatever eBay happens to return.
const COMPLETENESS_TERMS = {
  loose: 'loose',
  no_manual: 'CIB',
  cib: 'CIB',
  box_only: 'box only',
};

export function buildPriceQuery(item) {
  const title = (item.title || '').trim();
  if (!title) return '';
  // Digital copies have no eBay resale market — nothing to search for, so
  // this quietly disables "Check eBay price" (and skips them in "Refresh
  // all prices") for anything marked digital, everywhere buildPriceQuery
  // is used. Doesn't apply to consoles, Funko Pops, or VHS — those are
  // always physical (there's no such thing as a digital VHS tape, unlike
  // DVD/CD/Book/Vinyl, which genuinely have digital editions — VHS joined
  // this list Sep 2026, having been silently left off since it shipped;
  // see components/GameModal.jsx's matching fix), and the Copy field
  // doesn't even show for any of the three, but the underlying copy_type
  // can briefly still hold a stale 'digital' value from before the item's
  // Type was switched (cleared for real on save). LEGO sets joined this
  // list when the type shipped (Sep 2026) for the same reason. Board
  // games joined this list when the type shipped (Dec 2026) for the same
  // reason — no digital-board-game collecting concept in this app. Action
  // figures joined the same round for the same reason.
  const alwaysPhysical =
    item.item_type === 'console' ||
    item.item_type === 'funko_pop' ||
    item.item_type === 'vhs' ||
    item.item_type === 'lego' ||
    item.item_type === 'board_game' ||
    item.item_type === 'action_figure';
  if (item.copy_type === 'digital' && !alwaysPhysical) return '';

  const parts = [title];
  if (item.item_type === 'game' || item.item_type === 'console') {
    if (item.item_type === 'game' && item.platforms?.[0]) parts.push(item.platforms[0]);
    // Completeness (loose/CIB/box only) is common marketplace shorthand
    // sellers actually write in their listing titles, so it's safe to
    // search on directly.
    if (item.completeness && COMPLETENESS_TERMS[item.completeness]) {
      parts.push(COMPLETENESS_TERMS[item.completeness]);
    }
    // Condition (Sealed/Mint/Good/Fair/Poor) is deliberately NOT added
    // here, even though it once was — eBay's search is closer to "match
    // every word" than a smart natural-language search, and a grading
    // adjective like "good" or "fair" almost never appears verbatim in a
    // listing title. Tacking it on quietly zeroed out results for
    // anything without a lot of active listings (a niche/indie title, for
    // instance) instead of narrowing the search the way it was intended
    // to. Completeness terms are actual marketplace shorthand sellers
    // write; condition words generally aren't.
  }
  if (item.item_type === 'trading_card' && item.card_set) parts.push(item.card_set);
  if (item.item_type === 'vinyl' && item.format) parts.push(item.format);
  if (item.item_type === 'comic' && item.issue_number) parts.push(item.issue_number);
  // The Pop! # is the one thing collectors reliably write in a listing
  // title (it's the definitive identifier for a specific figure), unlike
  // a condition adjective — safe to search on directly.
  if (item.item_type === 'funko_pop' && item.card_number) parts.push(item.card_number);
  // Same logic as the Pop! # above — a LEGO set number is the definitive,
  // listing-title-reliable identifier for a specific set.
  if (item.item_type === 'lego' && item.card_number) parts.push(item.card_number);
  // Manga listings reliably write "Vol. N" (or "#N") in the title — same
  // reasoning as the Pop!/set-number cases above — and Series (card_set)
  // disambiguates a generic-sounding title/volume number from an
  // unrelated series that happens to share one.
  if (item.item_type === 'manga') {
    if (item.card_set) parts.push(item.card_set);
    if (item.card_number) parts.push(`Vol ${String(item.card_number).replace(/^#/, '')}`);
  }
  // A board game's edition (e.g. "5th Edition") is the thing that
  // actually distinguishes listings when it matters — same reasoning as
  // vinyl's format above.
  if (item.item_type === 'board_game' && item.edition) parts.push(item.edition);
  // Same reasoning as the Pop! #/LEGO set # cases above — an action
  // figure's item # (printed on the box) is the definitive,
  // listing-title-reliable identifier for a specific figure.
  if (item.item_type === 'action_figure' && item.card_number) parts.push(item.card_number);
  return parts.filter(Boolean).join(' ');
}
