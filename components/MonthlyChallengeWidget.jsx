'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Star, BarChart3, Gamepad2, Trophy, Gift, Check } from 'lucide-react';
import CollapseToggle from './CollapseToggle';

// This month's challenge, hardcoded (see lib/articles.js for the matching
// long-form write-up — this widget is the "visual, not a long list" version
// Taylor asked for after that article shipped; see CHANGELOG.md).
// A new month's challenge means updating CHALLENGE_ID (so last month's
// checked-off state doesn't carry over) and the five ITEMS below — this
// isn't a generic engine, same spirit as PlayNextWidget being special-cased
// rather than built as a pluggable system nobody asked for yet.
const CHALLENGE_ID = '2026-12';
const CHALLENGE_TITLE = "This month: give your shelf a year-end review";
const ARTICLE_HREF = '/articles/december-2026-challenge-year-end-shelf-review';

function buildItems(games) {
  const unrated = games.filter((g) => g.ownership === 'owned' && !(Number(g.rating) > 0));
  const backlog = games.filter(
    (g) => g.item_type === 'game' && g.ownership === 'owned' && g.play_status === 'backlog'
  );
  const wishlist = games.filter((g) => g.ownership === 'wishlist');

  return [
    {
      key: 'rate',
      icon: Star,
      label: 'Rate what you\u2019ve finished',
      detail:
        unrated.length > 0
          ? `${unrated.length} unrated item${unrated.length === 1 ? '' : 's'} in your collection`
          : 'Everything you own is already rated \u2014 nice.',
    },
    {
      key: 'insights',
      icon: BarChart3,
      label: 'Read your Collection Insights',
      detail: 'Spending, backlog health, and genre/platform breakdowns for the year',
      href: '/dashboard/insights',
    },
    {
      key: 'backlog',
      icon: Gamepad2,
      label: 'Be honest about your backlog',
      detail:
        backlog.length > 0
          ? `${backlog.length} game${backlog.length === 1 ? '' : 's'} still in Backlog`
          : 'Nothing sitting in Backlog right now.',
    },
    {
      key: 'trophies',
      icon: Trophy,
      label: 'Check trophy progress',
      detail: 'Anything one or two items from done? Worth closing out now.',
    },
    {
      key: 'wishlist',
      icon: Gift,
      label: 'Clean up your Wishlist',
      detail:
        wishlist.length > 0
          ? `${wishlist.length} item${wishlist.length === 1 ? '' : 's'} on your Wishlist`
          : 'Your Wishlist is empty right now.',
    },
  ];
}

// A visual, checkable version of the monthly challenge instead of a long
// article to read (see ROADMAP.md item 17 / CHANGELOG.md, and Taylor's "id
// like the challenge to be more visual rather than a long list"). Checked
// state is per-device, keyed by CHALLENGE_ID so next month's challenge
// starts fresh without any extra reset logic.
export default function MonthlyChallengeWidget({ games, collapsed, onToggleCollapse }) {
  const [checked, setChecked] = useState({});

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`gct_challenge_${CHALLENGE_ID}`) || '{}');
      setChecked(saved);
    } catch {
      // ignore malformed/missing localStorage value
    }
  }, []);

  function toggleItem(key) {
    setChecked((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(`gct_challenge_${CHALLENGE_ID}`, JSON.stringify(next));
      } catch {
        // worst case it just doesn't stick between visits
      }
      return next;
    });
  }

  const items = buildItems(games);
  const doneCount = items.filter((item) => checked[item.key]).length;

  return (
    <div className="challenge-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h4 className="challenge-heading" style={{ margin: 0 }}>{CHALLENGE_TITLE}</h4>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {!collapsed && (
            <span className="sub" style={{ fontSize: 'var(--fs-sm)' }}>
              {doneCount} of {items.length} done
            </span>
          )}
          <CollapseToggle collapsed={collapsed} onToggle={onToggleCollapse} />
        </div>
      </div>
      {!collapsed && (
        <>
          <div className="challenge-list">
            {items.map((item) => {
              const Icon = item.icon;
              const isDone = !!checked[item.key];
              return (
                <div key={item.key} className={`challenge-item${isDone ? ' is-done' : ''}`}>
                  <button
                    type="button"
                    className="challenge-check"
                    onClick={() => toggleItem(item.key)}
                    aria-pressed={isDone}
                    aria-label={isDone ? `Mark "${item.label}" as not done` : `Mark "${item.label}" as done`}
                  >
                    {isDone ? <Check size={14} /> : null}
                  </button>
                  <Icon size={18} className="challenge-item-icon" aria-hidden="true" />
                  <div className="challenge-item-body">
                    {item.href ? (
                      <Link href={item.href} className="challenge-item-label">
                        {item.label}
                      </Link>
                    ) : (
                      <span className="challenge-item-label">{item.label}</span>
                    )}
                    <div className="challenge-item-detail">{item.detail}</div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="sub" style={{ margin: '10px 0 0' }}>
            <Link href={ARTICLE_HREF}>Read the full write-up &rarr;</Link>
          </p>
        </>
      )}
    </div>
  );
}
