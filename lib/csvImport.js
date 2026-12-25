// Normalizes a raw CSV row (an object keyed by header name, as produced by
// Papa.parse with header:true) into a games-table-ready row, mirroring the
// exact same "clear out fields that don't apply to this item type" rules
// GameModal's handleSave uses, so a CSV import and a manually-entered item
// end up with identically-shaped data.
//
// Fixed (Aug 2026 — closes the "doesn't carry gift priority or the
// price-drop threshold" item flagged in ROADMAP.md): price_alert_threshold
// and wishlist_priority are both wishlist-only fields (see the gift-list
// priority feature in CHANGELOG.md) that never round-tripped through CSV
// import/export before. Both mirror GameModal's own rule — cleared to
// null unless ownership is 'wishlist' — and wishlist_priority is
// validated against the same 1/2/3 (High/Medium/Low) the database's check
// constraint enforces.

export const ITEM_TYPES = ['game', 'comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga', 'board_game', 'action_figure'];
const OWNERSHIP = ['owned', 'wishlist', 'sold'];
const PLAY_STATUS = ['backlog', 'playing', 'completed', 'abandoned'];
const COPY_TYPES = ['', 'physical', 'digital'];
const COMPLETENESS = ['', 'loose', 'no_manual', 'cib', 'box_only'];

// Manga (Sept 2026, ROADMAP.md item 28) joins HAS_PUBLISHER/HAS_WRITER
// (Publisher/Author, same "writer" column Book already labels Author)
// but not HAS_GRADE/HAS_VARIANT — no grading or variant-cover concept on
// its GameModal.jsx field block, unlike trading cards/Funko/LEGO.
// Board games (Dec 2026, ROADMAP.md item 22) join HAS_PUBLISHER/HAS_WRITER
// too — "writer" is the same column GameModal.jsx labels "Designer" for
// this type — plus HAS_FORMAT (format/edition both apply: e.g. "Base
// Game"/"Kickstarter Edition" as format, "2nd Edition" as edition), but
// not HAS_GRADE/HAS_VARIANT/HAS_CARD_FIELDS — no grading, variant-cover,
// or trading-card-style set/number/character concept here.
// Action figures (Dec 2026, ROADMAP.md item 22) join HAS_PUBLISHER (the
// "Brand/manufacturer" label for this type) and HAS_GRADE/HAS_VARIANT/
// HAS_CARD_FIELDS (same reused card_set/card_number/player_name/grade/
// is_variant shape Funko Pops already use) — but NOT HAS_WRITER, since
// this type has no "Designer"/"Author"-style creator concept. Scale is
// its own format-only list below (FORMAT_ONLY_NO_EDITION) rather than
// joining HAS_FORMAT, since unlike board games this type has no separate
// "Edition" concept — reusing just the one column, not both.
const HAS_PUBLISHER = ['comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga', 'board_game', 'action_figure'];
const HAS_WRITER = ['comic', 'book', 'dvd', 'vhs', 'cd', 'manga', 'board_game'];
const HAS_ARTIST = ['comic', 'vinyl'];
const HAS_GRADE = ['comic', 'trading_card', 'console', 'funko_pop', 'lego', 'action_figure'];
const HAS_VARIANT = ['comic', 'trading_card', 'funko_pop', 'lego', 'action_figure'];
const HAS_FORMAT = ['vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'board_game'];
// Action-figure-only — format (labeled "Scale" on GameModal.jsx) applies,
// but edition doesn't, unlike every type in HAS_FORMAT above which gates
// both columns identically.
const FORMAT_ONLY_NO_EDITION = ['action_figure'];
const HAS_REGION_COMPLETENESS = ['game', 'console'];
const HAS_CARD_FIELDS = ['trading_card', 'funko_pop', 'lego', 'action_figure'];
// card_set/card_number (Series/Volume #) only — manga has no player_name
// concept (no "character" the way a trading card/Funko/LEGO minifig
// does), so it's deliberately its own list rather than added to
// HAS_CARD_FIELDS above, which also gates player_name.
const HAS_CARD_SET_NUMBER = [...HAS_CARD_FIELDS, 'manga'];
// Board-game-only player count / play time — no other item type has
// either concept, so this is its own list rather than folded into an
// existing one.
const HAS_PLAYER_COUNT_TIME = ['board_game'];
// LEGO-only "Built" checkbox (Sep 2026, legobuilt-migration.sql) --
// separate from fully_completed below, which applies to every item type
// and means something different ("I have every piece/box/manual") than
// "I've actually assembled this set".
const HAS_BUILT = ['lego'];
// VHS added Sep 2026 — found while auditing every "built for one type,
// silently extended to all" assumption after the CeX/Amazon buy-link
// fixes: unlike DVD/CD/Book/Vinyl, which genuinely have digital editions,
// there's no such thing as a digital VHS tape, but it had been left off
// this list since it shipped — see components/GameModal.jsx's matching
// fix for the full chain this fed into. LEGO joined this list when the
// type shipped (Sep 2026) for the same reason — a LEGO set is always a
// physical object. Board games joined this list when the type shipped
// (Dec 2026) for the same reason — there's no digital-board-game
// collecting concept in this app. Action figures joined the same round
// for the same reason.
const ALWAYS_PHYSICAL = ['console', 'funko_pop', 'vhs', 'lego', 'board_game', 'action_figure'];

function splitList(val) {
  return (val || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

function truthy(val) {
  const v = (val || '').trim().toLowerCase();
  return v === 'true' || v === 'yes' || v === '1';
}

function parsePrice(val) {
  const v = (val || '').trim();
  if (!v) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function parseRating(val) {
  const n = parseFloat(val);
  if (!Number.isFinite(n)) return 0;
  // Ratings go in 0.5 steps — round anything in between to the nearest one.
  return Math.round(Math.max(0, Math.min(5, n)) * 2) / 2;
}

function parseDate(val) {
  const v = (val || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

// wishlist_priority is a smallint check(1, 2, 3) at the database level
// (see wishlist-priority-migration.sql) — 1/2/3 only, same as the "High/
// Medium/Low" select in GameModal.jsx. Anything else in the CSV is
// dropped with a warning rather than sent through and rejected by the
// database check constraint.
function parseWishlistPriority(val) {
  const v = (val || '').trim();
  if (!v) return null;
  const n = parseInt(v, 10);
  return [1, 2, 3].includes(n) ? n : null;
}

// Returns { data, warnings }. data is null when the row can't be used at
// all (no title) — warnings then explains why it was skipped.
export function normalizeRow(raw) {
  const warnings = [];
  const title = (raw.title || '').trim();
  if (!title) {
    return { data: null, warnings: ['missing title — row skipped'] };
  }

  let item_type = (raw.item_type || '').trim().toLowerCase();
  if (!ITEM_TYPES.includes(item_type)) {
    if (item_type) warnings.push(`unrecognized type "${raw.item_type}" — defaulted to Video Game`);
    item_type = 'game';
  }
  const isGame = item_type === 'game';
  const isComic = item_type === 'comic';

  let ownership = (raw.ownership || '').trim().toLowerCase();
  if (!OWNERSHIP.includes(ownership)) ownership = 'owned';

  let play_status = (raw.play_status || '').trim().toLowerCase();
  if (!PLAY_STATUS.includes(play_status)) play_status = 'backlog';

  let copy_type = (raw.copy_type || '').trim().toLowerCase();
  if (!COPY_TYPES.includes(copy_type)) copy_type = '';

  let completeness = (raw.completeness || '').trim().toLowerCase();
  // Old exports (before the "box" value was split into box_only/no_manual)
  // used a single "box" value that actually meant "complete minus the
  // manual" — map it forward so old CSVs still import sensibly.
  if (completeness === 'box') completeness = 'no_manual';
  if (!COMPLETENESS.includes(completeness)) completeness = '';

  const purchase_date = parseDate(raw.purchase_date);
  if (raw.purchase_date && raw.purchase_date.trim() && !purchase_date) {
    warnings.push(`purchase_date "${raw.purchase_date}" ignored — use YYYY-MM-DD`);
  }

  const price = parsePrice(raw.price);
  if (raw.price && raw.price.trim() && price === null) {
    warnings.push(`price "${raw.price}" ignored — not a number`);
  }

  // Both wishlist-only, same rule GameModal's handleSave already enforces:
  // cleared to null unless ownership is actually 'wishlist', so switching
  // an item's ownership away from Wishlist can't leave a stale priority/
  // threshold behind (same as editing an existing item by hand).
  const priceAlertThreshold = ownership === 'wishlist' ? parsePrice(raw.price_alert_threshold) : null;
  if (ownership === 'wishlist' && raw.price_alert_threshold && raw.price_alert_threshold.trim() && priceAlertThreshold === null) {
    warnings.push(`price_alert_threshold "${raw.price_alert_threshold}" ignored — not a number`);
  }
  const wishlistPriority = ownership === 'wishlist' ? parseWishlistPriority(raw.wishlist_priority) : null;
  if (ownership === 'wishlist' && raw.wishlist_priority && raw.wishlist_priority.trim() && wishlistPriority === null) {
    warnings.push(`wishlist_priority "${raw.wishlist_priority}" ignored — must be 1 (High), 2 (Medium), or 3 (Low)`);
  }

  // A console or Funko Pop is always physical — "digital" describes a
  // game with no physical copy at all, which doesn't apply to either, so
  // any digital/physical value in the CSV is ignored for these types
  // (same rule GameModal's handleSave enforces when the type is switched
  // there).
  if (ALWAYS_PHYSICAL.includes(item_type)) copy_type = 'physical';

  const data = {
    item_type,
    title,
    platforms: isGame ? splitList(raw.platforms) : [],
    region: HAS_REGION_COMPLETENESS.includes(item_type) ? (raw.region || '').trim() : '',
    genre: (raw.genre || '').trim(),
    barcode: (raw.barcode || '').trim(),
    tags: splitList(raw.tags),
    cover: (raw.cover || '').trim(),
    ownership,
    condition: isComic ? '' : (raw.condition || '').trim(),
    copy_type,
    completeness: HAS_REGION_COMPLETENESS.includes(item_type) ? completeness : '',
    price,
    purchase_date,
    play_status: isGame ? play_status : 'backlog',
    rating: parseRating(raw.rating),
    notes: (raw.notes || '').trim(),
    series: isComic ? (raw.series || '').trim() : '',
    issue_number: isComic ? (raw.issue_number || '').trim() : '',
    publisher: HAS_PUBLISHER.includes(item_type) ? (raw.publisher || '').trim() : '',
    writer: HAS_WRITER.includes(item_type) ? (raw.writer || '').trim() : '',
    artist: HAS_ARTIST.includes(item_type) ? (raw.artist || '').trim() : '',
    grade: HAS_GRADE.includes(item_type) ? (raw.grade || '').trim() : '',
    is_variant: HAS_VARIANT.includes(item_type) ? truthy(raw.is_variant) : false,
    variant_notes: HAS_VARIANT.includes(item_type) ? (raw.variant_notes || '').trim() : '',
    format: HAS_FORMAT.includes(item_type) || FORMAT_ONLY_NO_EDITION.includes(item_type) ? (raw.format || '').trim() : '',
    edition: HAS_FORMAT.includes(item_type) ? (raw.edition || '').trim() : '',
    card_set: HAS_CARD_SET_NUMBER.includes(item_type) ? (raw.card_set || '').trim() : '',
    card_number: HAS_CARD_SET_NUMBER.includes(item_type) ? (raw.card_number || '').trim() : '',
    player_name: HAS_CARD_FIELDS.includes(item_type) ? (raw.player_name || '').trim() : '',
    player_count: HAS_PLAYER_COUNT_TIME.includes(item_type) ? (raw.player_count || '').trim() : '',
    play_time: HAS_PLAYER_COUNT_TIME.includes(item_type) ? (raw.play_time || '').trim() : '',
    fully_completed: truthy(raw.fully_completed),
    built: HAS_BUILT.includes(item_type) ? truthy(raw.built) : false,
    price_alert_threshold: priceAlertThreshold,
    wishlist_priority: wishlistPriority,
  };

  return { data, warnings };
}
