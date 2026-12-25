// Builds the save payload GameModal.jsx sends to onSave() — pulled out of
// handleSave() into a pure function (Dec 2026, ROADMAP.md item 15) so the
// type- and ownership-dependent field-clearing rules here are actually
// testable. This is exactly the regression-prone shape two real bugs
// already lived in before this extraction: the dashboard's bulk "Set
// platform" action offering itself for consoles even though this exact
// save path silently wipes `platforms` back to empty for any non-game
// type, and the bulk "Set ownership" action leaving `for_sale`/
// `asking_price`/`wishlist_priority`/`price_alert_threshold` stale after
// an ownership change when this save path already clears them (see
// CHANGELOG.md, Sept 2026). Keeping the same rules in one pure function
// means both this form AND any future bulk-action code can share real
// tested logic instead of each reimplementing it separately and risking
// the two diverging again.
//
// `form` is GameModal's local form state (the same shape as a `games`
// row); `currency` is the viewer's current profile currency (Settings >
// Currency), used only as a fallback for a price-like field that's being
// set with no currency tag of its own yet.
export function buildGameSavePayload(form, currency) {
  const isGame = form.item_type === 'game';
  const isComic = form.item_type === 'comic';
  const isCard = form.item_type === 'trading_card';
  const isVinyl = form.item_type === 'vinyl';
  const isBook = form.item_type === 'book';
  const isDvd = form.item_type === 'dvd';
  const isVhs = form.item_type === 'vhs';
  const isCd = form.item_type === 'cd';
  const isConsole = form.item_type === 'console';
  const isFunko = form.item_type === 'funko_pop';
  const isLego = form.item_type === 'lego';
  const isManga = form.item_type === 'manga';
  const isBoardGame = form.item_type === 'board_game';
  const isActionFigure = form.item_type === 'action_figure';
  const isMediaLike = isBook || isDvd || isVhs || isCd;

  return {
    ...form,
    title: form.title.trim(),
    price: form.price === '' ? null : parseFloat(form.price),
    // Falls back to the current profile currency if somehow untagged
    // (e.g. a Quick Add prefill that never touched the field's own
    // onChange) — same "assume it's in the currency it's displayed in"
    // rule this codebase already applied to every price before this
    // column existed, just made explicit now instead of implicit.
    price_currency: form.price === '' ? null : form.price_currency || currency,
    purchase_date: form.purchase_date || null,
    // Universal — unlike most of the fields below, not cleared per type,
    // since any item type can have a genuine original release year (see
    // the field's own comment above for why this isn't type-gated).
    release_year: form.release_year === '' || form.release_year == null ? null : parseInt(form.release_year, 10),
    // keep the fields that don't apply to this type cleared out
    platforms: isGame ? form.platforms : [],
    play_status: isGame ? form.play_status : 'backlog',
    condition: isComic ? '' : form.condition,
    series: isComic ? form.series : '',
    issue_number: isComic ? form.issue_number : '',
    publisher: isComic || isCard || isVinyl || isMediaLike || isConsole || isFunko || isLego || isManga || isBoardGame || isActionFigure ? form.publisher : '',
    writer: isComic || isMediaLike || isManga || isBoardGame ? form.writer : '',
    artist: isComic || isVinyl ? form.artist : '',
    grade: isComic || isCard || isConsole || isFunko || isLego || isActionFigure ? form.grade : '',
    is_variant: isComic || isCard || isFunko || isLego || isActionFigure ? form.is_variant : false,
    variant_notes: isComic || isCard || isFunko || isLego || isActionFigure ? form.variant_notes : '',
    // Whether this LEGO set has actually been assembled — a genuinely
    // LEGO-specific concept (unlike fully_completed's "beyond play
    // status/condition" scope, which already applies to every type),
    // so it's scoped to isLego only rather than reusing fully_completed
    // and conflating "I have all the pieces" with "I've built it."
    built: isLego ? form.built : false,
    format: isVinyl || isMediaLike || isConsole || isBoardGame || isActionFigure ? form.format : '',
    edition: isVinyl || isMediaLike || isConsole || isBoardGame ? form.edition : '',
    card_set: isCard || isFunko || isLego || isManga || isActionFigure ? form.card_set : '',
    card_number: isCard || isFunko || isLego || isManga || isActionFigure ? form.card_number : '',
    player_name: isCard || isFunko || isLego || isActionFigure ? form.player_name : '',
    // Board-game-only — no other item type has either concept.
    player_count: isBoardGame ? form.player_count : '',
    play_time: isBoardGame ? form.play_time : '',
    region: isGame || isConsole ? form.region : '',
    completeness: isGame || isConsole ? form.completeness : '',
    // A console, a Funko Pop, or a VHS tape is always a physical object
    // you own — "digital" here means something different for games (no
    // physical copy exists at all), which doesn't apply, so it's never
    // set for these types regardless of what the (hidden, for all
    // three) selector says. LEGO joined this list when the type shipped
    // for the same reason — a LEGO set is always a physical object. Board
    // games joined this list when the type shipped (Dec 2026) for the
    // same reason — no digital-board-game collecting concept in this app.
    // Action figures joined the same round for the same reason.
    copy_type: isConsole || isFunko || isVhs || isLego || isBoardGame || isActionFigure ? 'physical' : form.copy_type,
    // Switching Copy to Digital hides the price-check UI, but a value
    // set earlier (while it was still Physical, or before this field was
    // touched at all) would otherwise sit there stale — there's no eBay
    // resale market for a digital copy, so it shouldn't show a value.
    market_price:
      form.copy_type === 'digital' && !isConsole && !isFunko && !isVhs && !isLego && !isBoardGame && !isActionFigure
        ? null
        : form.market_price,
    market_price_checked_at:
      form.copy_type === 'digital' && !isConsole && !isFunko && !isVhs && !isLego && !isBoardGame && !isActionFigure
        ? null
        : form.market_price_checked_at,
    market_price_currency:
      form.copy_type === 'digital' && !isConsole && !isFunko && !isVhs && !isLego && !isBoardGame && !isActionFigure
        ? null
        : form.market_price_currency,
    trophy_platinum: isGame ? form.trophy_platinum : false,
    trophy_completion: isGame
      ? form.trophy_completion === '' || form.trophy_completion == null
        ? null
        : Math.max(0, Math.min(100, parseFloat(form.trophy_completion)))
      : null,
    // Only meaningful for a wishlist item — cleared if ownership changes
    // away from Wishlist.
    price_alert_threshold:
      form.ownership === 'wishlist' && form.price_alert_threshold !== '' ? parseFloat(form.price_alert_threshold) : null,
    price_alert_threshold_currency:
      form.ownership === 'wishlist' && form.price_alert_threshold !== '' ? form.price_alert_threshold_currency || currency : null,
    // Same rule as price_alert_threshold above — only meaningful on a
    // wishlist row, cleared if ownership changes away from Wishlist so a
    // stale "High priority" doesn't linger once something's actually
    // owned.
    wishlist_priority:
      form.ownership === 'wishlist' && form.wishlist_priority !== '' ? parseInt(form.wishlist_priority, 10) : null,
    // "For sale" is owned-items-only. Cleared if ownership changes away
    // from Owned, and asking_price is cleared whenever the checkbox
    // itself is off, same "don't leave a stale value behind" rule as
    // price_alert_threshold/wishlist_priority.
    for_sale: form.ownership === 'owned' ? form.for_sale : false,
    asking_price:
      form.ownership === 'owned' && form.for_sale && form.asking_price !== '' ? parseFloat(form.asking_price) : null,
    asking_price_currency:
      form.ownership === 'owned' && form.for_sale && form.asking_price !== '' ? form.asking_price_currency || currency : null,
  };
}
