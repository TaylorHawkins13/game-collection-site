'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import CollapseToggle from './CollapseToggle';
import StarRating from './StarRating';

// Weighted-random pick — higher weight means more likely, not guaranteed,
// so hitting "Try another" doesn't just cycle the same top pick over and
// over on a small backlog.
function weightedPick(candidates, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return candidates[Math.floor(Math.random() * candidates.length)];
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// Suggests one game to play next from your own backlog (falling back to
// wishlist if the backlog's empty), weighted toward the genres/platforms
// of games you've already rated highly. Purely client-side — everything
// it needs is already in the `games` prop, no extra fetch.
export default function PlayNextWidget({ games, onOpen, collapsed, onToggleCollapse }) {
  const { pool, genreScore, platformScore, hasRatings } = useMemo(() => {
    // Supabase can hand numeric columns back as strings — coerce before
    // any arithmetic (a bare `+` between a number and a rating string
    // would silently concatenate instead of adding).
    const rated = games.filter((g) => g.item_type === 'game' && Number(g.rating) >= 4);
    const genreScore = {};
    const platformScore = {};
    rated.forEach((g) => {
      const r = Number(g.rating) || 0;
      if (g.genre) genreScore[g.genre] = (genreScore[g.genre] || 0) + r;
      (g.platforms || []).forEach((p) => {
        platformScore[p] = (platformScore[p] || 0) + r;
      });
    });

    let pool = games.filter((g) => g.item_type === 'game' && g.ownership === 'owned' && g.play_status === 'backlog');
    if (pool.length === 0) {
      pool = games.filter((g) => g.item_type === 'game' && g.ownership === 'wishlist');
    }
    return { pool, genreScore, platformScore, hasRatings: rated.length > 0 };
  }, [games]);

  const [suggestion, setSuggestion] = useState(null);

  function suggest() {
    // Exclude the current suggestion so "Try another" on a small backlog
    // doesn't just hand the same game right back.
    const candidates = pool.length > 1 && suggestion ? pool.filter((g) => g.id !== suggestion.id) : pool;
    const weights = candidates.map((g) => {
      let w = 1;
      if (g.genre && genreScore[g.genre]) w += genreScore[g.genre];
      (g.platforms || []).forEach((p) => {
        if (platformScore[p]) w += platformScore[p];
      });
      return w;
    });
    setSuggestion(weightedPick(candidates, weights));
  }

  if (pool.length === 0) {
    return (
      <div className="playnext-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          {/* h4 — this widget always renders as a sibling of DashboardClient.
              jsx's other Tools > Insights panels ("On this day",
              "Recommended for you", etc.), which all sit one level under
              the Insights h3; see ROADMAP.md "Screen readers (VoiceOver /
              TalkBack)" for why that nesting matters. */}
          <h4 className="playnext-heading" style={{ margin: 0 }}>What should I play next?</h4>
          <CollapseToggle collapsed={collapsed} onToggle={onToggleCollapse} />
        </div>
        {!collapsed && (
          <p className="sub" style={{ margin: '10px 0 0' }}>
            Nothing in your backlog or wishlist yet — add a game and mark it Backlog to get a suggestion here.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="playnext-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h4 className="playnext-heading" style={{ margin: 0 }}>What should I play next?</h4>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {!collapsed && (
            <button className="btn-ghost" type="button" onClick={suggest}>
              {suggestion ? 'Try another' : 'Suggest something'}
            </button>
          )}
          <CollapseToggle collapsed={collapsed} onToggle={onToggleCollapse} />
        </div>
      </div>
      {!collapsed && suggestion && (
        <>
          <button type="button" className="playnext-suggestion" onClick={() => onOpen(suggestion)}>
            {suggestion.cover ? (
              <div className="playnext-suggestion-cover">
                <Image
                  src={suggestion.cover}
                  alt={suggestion.title}
                  fill
                  sizes="48px"
                  style={{ objectFit: 'cover' }}
                  onError={(e) => {
                    e.currentTarget.parentElement.outerHTML = '<div class="playnext-suggestion-cover placeholder">No Cover</div>';
                  }}
                  unoptimized={suggestion.cover.startsWith('data:')}
                />
              </div>
            ) : (
              <div className="playnext-suggestion-cover placeholder">No Cover</div>
            )}
            <div className="playnext-suggestion-body">
              <div className="playnext-suggestion-title">{suggestion.title}</div>
              <div className="playnext-suggestion-meta">
                {suggestion.platforms && suggestion.platforms.length ? suggestion.platforms.join(', ') : 'Unknown platform'}
                {suggestion.genre ? ` · ${suggestion.genre}` : ''}
              </div>
              {Number(suggestion.rating) > 0 && (
                <div className="playnext-suggestion-meta">
                  <StarRating value={Number(suggestion.rating)} size={12} />
                </div>
              )}
            </div>
          </button>
          <p className="sub" style={{ marginTop: 10, marginBottom: 0 }}>
            {hasRatings
              ? "Picked from your backlog, weighted toward genres/platforms you've rated highly."
              : 'Picked at random — rate a few games 4-5 stars and picks will start leaning toward what you actually like.'}
          </p>
        </>
      )}
    </div>
  );
}
