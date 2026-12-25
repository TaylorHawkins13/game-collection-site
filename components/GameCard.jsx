'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { getCoverColor, colorToCss, shadeColor, readableTextColor } from '@/lib/coverColor';
import { currencySymbol } from '@/lib/currency';
import StarRating from './StarRating';
import CategoryIcon from './CategoryIcon';

function cap(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Same mismatch-flagging idea as market_price/market_price_currency just
// below (see ROADMAP.md "price/asking_price/price_alert_threshold have no
// stored currency of their own") — asking_price now carries its own
// entered-in currency, so a stale asking price left over from before a
// Settings > Currency change reads as "$40 (GBP)" rather than silently
// relabeling the same number under the new symbol. `storedCurrency` null
// (a row saved before this column existed) falls back to the viewer's
// own currency, same "no way to know, so assume today's" rule this app
// already applied to every one of these values before the column existed.
function formatTaggedPrice(amount, storedCurrency, viewerCurrency) {
  const priceCurrency = storedCurrency || viewerCurrency;
  const mismatched = viewerCurrency && priceCurrency !== viewerCurrency;
  return mismatched
    ? `${currencySymbol(priceCurrency)}${amount} (${priceCurrency})`
    : `${currencySymbol(priceCurrency)}${amount}`;
}

// See ROADMAP.md "Gift list items have no priority/ranking" — wishlist-only
// field (GameModal.jsx), 1/2/3 stored on the row, shown here as a badge so
// it's visible wherever a wishlist item's card renders: the dashboard grid,
// a profile's Collection tab, and the public gift-list page at
// /u/[username]/wishlist, which is the one this was actually built for.
const WISHLIST_PRIORITY_LABELS = { 1: 'High priority', 2: 'Medium priority', 3: 'Low priority' };

// The type-specific "which fields matter" logic used to build a card's
// stat-row list — pulled out so ItemDetailModal (the card's read-only
// detail view, opened by the default click; see ROADMAP.md "Collection/
// profile cards") can render the exact same rows without duplicating this
// switch, rather than the two views silently drifting apart over time.
export function getStatRows(game, currency) {
  const isComic = game.item_type === 'comic';
  const isCard = game.item_type === 'trading_card';
  const isVinyl = game.item_type === 'vinyl';
  const isBook = game.item_type === 'book';
  const isDvd = game.item_type === 'dvd';
  const isVhs = game.item_type === 'vhs';
  const isCd = game.item_type === 'cd';
  const isConsole = game.item_type === 'console';
  const isFunko = game.item_type === 'funko_pop';
  const isLego = game.item_type === 'lego';
  const isManga = game.item_type === 'manga';
  const isBoardGame = game.item_type === 'board_game';
  const isActionFigure = game.item_type === 'action_figure';
  const isMediaLike = isBook || isDvd || isVhs || isCd;
  const rating = Number(game.rating) || 0;

  const statRows = [];
  if (isComic) {
    statRows.push({ label: 'Series', value: game.series || game.title });
    statRows.push({ label: 'Issue', value: game.issue_number || '—' });
    statRows.push({ label: 'Publisher', value: game.publisher || '—' });
    if (game.writer || game.artist) {
      statRows.push({ label: 'Creators', value: [game.writer, game.artist].filter(Boolean).join(' / ') });
    }
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else if (isCard) {
    statRows.push({ label: 'Set', value: game.card_set || '—' });
    statRows.push({ label: 'Card #', value: game.card_number || '—' });
    statRows.push({ label: 'Player', value: game.player_name || '—' });
    statRows.push({ label: 'Brand', value: game.publisher || '—' });
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else if (isVinyl) {
    statRows.push({ label: 'Artist', value: game.artist || '—' });
    statRows.push({ label: 'Label', value: game.publisher || '—' });
    statRows.push({ label: 'Format', value: game.format || '—' });
    if (game.edition) statRows.push({ label: 'Edition', value: game.edition });
  } else if (isMediaLike) {
    const creatorLabel = isDvd || isVhs ? 'Director' : isCd ? 'Artist' : 'Author';
    const publisherLabel = isDvd || isVhs ? 'Studio' : isCd ? 'Label' : 'Publisher';
    statRows.push({ label: creatorLabel, value: game.writer || '—' });
    statRows.push({ label: publisherLabel, value: game.publisher || '—' });
    statRows.push({ label: 'Format', value: game.format || '—' });
    if (game.edition) statRows.push({ label: 'Edition', value: game.edition });
  } else if (isConsole) {
    statRows.push({ label: 'Manufacturer', value: game.publisher || '—' });
    statRows.push({ label: 'Storage', value: game.format || '—' });
    if (game.edition) statRows.push({ label: 'Edition', value: game.edition });
    if (game.region) statRows.push({ label: 'Region', value: game.region });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
    if (game.completeness) {
      const compLabel = { loose: 'Loose', no_manual: 'Missing manual', cib: 'CIB', box_only: 'Box only' }[game.completeness] || game.completeness;
      statRows.push({ label: 'Completeness', value: compLabel });
    }
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else if (isFunko) {
    statRows.push({ label: 'Series', value: game.card_set || '—' });
    statRows.push({ label: 'Pop! #', value: game.card_number || '—' });
    statRows.push({ label: 'Character', value: game.player_name || '—' });
    if (game.publisher) statRows.push({ label: 'Exclusive', value: game.publisher });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else if (isLego) {
    statRows.push({ label: 'Theme', value: game.card_set || '—' });
    statRows.push({ label: 'Set #', value: game.card_number || '—' });
    if (game.player_name) statRows.push({ label: 'Minifigures', value: game.player_name });
    if (game.publisher) statRows.push({ label: 'Exclusive', value: game.publisher });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else if (isManga) {
    statRows.push({ label: 'Series', value: game.card_set || game.title });
    statRows.push({ label: 'Volume #', value: game.card_number || '—' });
    statRows.push({ label: 'Author', value: game.writer || '—' });
    if (game.publisher) statRows.push({ label: 'Publisher', value: game.publisher });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
  } else if (isBoardGame) {
    statRows.push({ label: 'Designer', value: game.writer || '—' });
    statRows.push({ label: 'Publisher', value: game.publisher || '—' });
    if (game.player_count) statRows.push({ label: 'Players', value: game.player_count });
    if (game.play_time) statRows.push({ label: 'Play time', value: game.play_time });
    if (game.edition) statRows.push({ label: 'Edition', value: game.edition });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
  } else if (isActionFigure) {
    statRows.push({ label: 'Line', value: game.card_set || '—' });
    statRows.push({ label: 'Item #', value: game.card_number || '—' });
    statRows.push({ label: 'Character', value: game.player_name || '—' });
    if (game.publisher) statRows.push({ label: 'Brand', value: game.publisher });
    if (game.format) statRows.push({ label: 'Scale', value: game.format });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
    statRows.push({ label: 'Grade', value: game.grade || 'Ungraded' });
  } else {
    statRows.push({
      label: 'Platform',
      value: game.platforms && game.platforms.length ? game.platforms.join(', ') : 'Unknown',
    });
    if (game.region) statRows.push({ label: 'Region', value: game.region });
    statRows.push({ label: 'Genre', value: game.genre || '—' });
    statRows.push({ label: 'Progress', value: cap(game.play_status) || 'Backlog' });
    if (game.condition) statRows.push({ label: 'Condition', value: game.condition });
    if (game.completeness) {
      const compLabel = { loose: 'Loose', no_manual: 'Missing manual', cib: 'CIB', box_only: 'Box only' }[game.completeness] || game.completeness;
      statRows.push({ label: 'Completeness', value: compLabel });
    }
    if (game.trophy_platinum || game.trophy_completion != null) {
      statRows.push({
        label: 'Trophies',
        value: game.trophy_platinum ? 'Platinum' : `${game.trophy_completion}%`,
      });
    }
  }
  if (game.market_price != null) {
    // Older rows checked before regional pricing shipped never got a
    // currency stored — those were always USD back then, so that's a safe
    // fallback rather than just guessing the viewer's own currency.
    const priceCurrency = game.market_price_currency || 'USD';
    // Market value is a frozen snapshot from whenever it was last
    // checked — there's no live conversion, so it stays in whatever
    // currency it was checked in even after you change your profile
    // currency in Settings. That's expected (see ROADMAP.md "Live
    // currency conversion"), but silently showing a different symbol
    // than your own reads as a bug rather than a stale snapshot — so
    // flag it explicitly whenever the two don't match.
    const mismatched = currency && priceCurrency !== currency;
    statRows.push({
      label: 'Value',
      value: mismatched
        ? `${currencySymbol(priceCurrency)}${game.market_price} (${priceCurrency})`
        : `${currencySymbol(priceCurrency)}${game.market_price}`,
    });
  }
  statRows.push({
    label: 'Rating',
    value: rating > 0 ? <StarRating value={rating} size={13} /> : 'Unrated',
    isRating: true,
  });
  return statRows;
}

export default function GameCard({
  game,
  onClick,
  featured = false,
  currency,
  selectMode = false,
  selected = false,
  onToggleSelect,
  // Only passed on the owner's own dashboard, where there's a tag filter
  // to jump to — public/read-only card views (profile, mosaic, compare)
  // don't pass it, so tags there stay plain, non-interactive badges.
  onTagClick,
}) {
  const isComic = game.item_type === 'comic';
  const [artColor, setArtColor] = useState(null);
  const [coverFailed, setCoverFailed] = useState(false);

  // Pull a dominant color from the cover art (when the image host allows
  // it) so the slab strip and nameplate feel tied to the artwork instead
  // of always using the same fixed accent color.
  useEffect(() => {
    let active = true;
    setCoverFailed(false);
    if (game.cover) {
      getCoverColor(game.cover).then((c) => {
        if (active) setArtColor(c);
      });
    } else {
      setArtColor(null);
    }
    return () => {
      active = false;
    };
  }, [game.cover]);

  const titleStyle = artColor
    ? {
        background: `linear-gradient(135deg, ${colorToCss(artColor)}, ${shadeColor(artColor, -45)})`,
        color: readableTextColor(artColor),
      }
    : undefined;
  const stripStyle = artColor
    ? {
        background: `linear-gradient(90deg, ${shadeColor(artColor, 50)}, ${colorToCss(artColor)}, ${shadeColor(artColor, -35)})`,
        backgroundSize: '200% 100%',
      }
    : undefined;

  const isCard = game.item_type === 'trading_card';
  const isFunko = game.item_type === 'funko_pop';
  const isLego = game.item_type === 'lego';
  const isActionFigure = game.item_type === 'action_figure';

  const statRows = getStatRows(game, currency);

  return (
    <div
      className={`card${onClick ? ' clickable' : ''}${featured ? ' featured' : ''}${selectMode ? ' select-mode' : ''}${selected ? ' selected' : ''}`}
      onClick={selectMode ? () => onToggleSelect?.(game.id) : onClick}
    >
      {selectMode && (
        <label className="card-select-check" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect?.(game.id)} />
        </label>
      )}
      {featured && <div className="card-featured-flag">Featured</div>}
      <div className={`card-ownership-flag ${game.ownership}`}>{game.ownership}</div>
      <div className="card-cover-wrap">
        {game.cover && !coverFailed ? (
          // `.card-cover-wrap` already had `position: relative` for other
          // reasons, so it was already the right shape for next/image's
          // `fill` mode — switched over Sept 2026 (see ROADMAP.md's "App
          // feels laggy" item) so this, the single most-repeated cover
          // render in the app, gets resized/lazy-loaded instead of pulling
          // every third-party host's full original image on every card.
          <Image
            className="cover"
            src={game.cover}
            alt={game.title}
            fill
            sizes="(max-width: 480px) 45vw, (max-width: 900px) 30vw, 220px"
            style={{ objectFit: 'cover' }}
            onError={() => setCoverFailed(true)}
            // A handful of real rows have `cover` stored as a data: URI
            // rather than a real URL (an old aborted-upload edge case) —
            // next/image's remote loader can't handle those, so skip
            // optimization for exactly that case rather than erroring.
            unoptimized={game.cover.startsWith('data:')}
          />
        ) : (
          <div className="cover placeholder">
            <CategoryIcon type={game.item_type} size={26} className="cover-placeholder-icon" />
            <span className="cover-placeholder-label">No Cover</span>
          </div>
        )}
      </div>
      <div className="card-title" style={titleStyle}>{game.title}</div>
      <div className="card-body">
        <div className="stat-list">
          <div className="slab-strip" style={stripStyle} aria-hidden="true" />
          <div className="slab-header">
            <span className="slab-wordmark">SHELF LIFE</span>
            <span className="slab-cert">#{game.id.slice(0, 8).toUpperCase()}</span>
          </div>
          <div className="stat-rows">
            {statRows.map((row) => (
              <div className={`stat-row${row.className ? ` ${row.className}` : ''}`} key={row.label}>
                <span className="stat-label" title={row.label}>{row.label}</span>
                <span className="stat-value">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
        {(((isComic || isCard || isFunko || isLego || isActionFigure) && game.is_variant) || (isLego && game.built) || game.copy_type || game.fully_completed || game.showcase_order != null || (game.ownership === 'wishlist' && game.wishlist_priority) || (game.ownership === 'owned' && game.for_sale) || (game.tags || []).length > 0) && (
          <div className="badge-row">
            {(isComic || isCard || isFunko || isLego || isActionFigure) && game.is_variant && (
              <span className="badge tag">{isFunko ? 'Chase' : isLego ? 'Exclusive' : isCard ? 'Parallel' : isActionFigure ? 'Exclusive' : 'Variant'}</span>
            )}
            {isLego && game.built && <span className="badge tag built-badge">Built</span>}
            {game.copy_type && (
              <span className={`badge tag copy-${game.copy_type}`}>{cap(game.copy_type)}</span>
            )}
            {game.fully_completed && (
              <span className="badge tag complete-100">100% Complete</span>
            )}
            {game.showcase_order != null && (
              <span className="badge tag showcase-badge">Showcased</span>
            )}
            {game.ownership === 'wishlist' && game.wishlist_priority && (
              <span className={`badge tag priority-${game.wishlist_priority}`}>
                {WISHLIST_PRIORITY_LABELS[game.wishlist_priority]}
              </span>
            )}
            {game.ownership === 'owned' && game.for_sale && (
              <span className="badge tag for-sale-badge">
                For sale
                {game.asking_price != null
                  ? ` · ${formatTaggedPrice(game.asking_price, game.asking_price_currency, currency)}`
                  : ''}
              </span>
            )}
            {(game.tags || []).map((t) =>
              onTagClick ? (
                <button
                  type="button"
                  className="badge tag"
                  key={t}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTagClick(t);
                  }}
                >
                  {t}
                </button>
              ) : (
                <span className="badge tag" key={t}>{t}</span>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
