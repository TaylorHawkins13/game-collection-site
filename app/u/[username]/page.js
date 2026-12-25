import { notFound } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { GitCompare, Pencil, ChevronDown, Lock } from 'lucide-react';
import { createClient } from '@/lib/supabaseServer';
import FollowButton from './FollowButton';
import RefreshPricesButton from './RefreshPricesButton';
import ProfileTabs from './ProfileTabs';
import ShareProfileButton from '@/components/ShareProfileButton';
import ShowcaseButton from '@/components/ShowcaseButton';
import ShowcaseSection from '@/components/ShowcaseSection';
import CustomListsButton from '@/components/CustomListsButton';
import ReportProfileButton from '@/components/ReportProfileButton';
import ActionMenu from '@/components/ActionMenu';
import GameCard from '@/components/GameCard';
import { estimateCollectionValue } from '@/lib/valueSnapshot';
import { formatMoney } from '@/lib/currency';

export async function generateMetadata({ params }) {
  const { username } = await params;
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, username, display_name, bio, avatar_url, is_public')
    .eq('username', username)
    .single();

  if (!profile) return { title: 'Collector not found' };

  const name = profile.display_name || profile.username;
  if (!profile.is_public) {
    return {
      title: `@${profile.username}`,
      description: `${name}'s shelf on Shelf Life is private.`,
      robots: { index: false },
    };
  }

  const { count } = await supabase
    .from('games')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', profile.id)
    .eq('ownership', 'owned');

  const description =
    profile.bio ||
    `See ${name}'s collection on Shelf Life${count ? ` — ${count} item${count === 1 ? '' : 's'} and counting.` : '.'}`;

  return {
    title: `@${profile.username}`,
    description,
    openGraph: {
      title: `${name} (@${profile.username}) on Shelf Life`,
      description,
      type: 'profile',
      images: profile.avatar_url ? [profile.avatar_url] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: `${name} (@${profile.username}) on Shelf Life`,
      description,
    },
  };
}

export default async function ProfilePage({ params }) {
  const { username } = await params;
  const supabase = await createClient();

  const { data: { user: viewer } } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .single();

  if (!profile) notFound();

  const isOwner = viewer?.id === profile.id;
  const canView = profile.is_public || isOwner;
  // Separate from canView — see app/u/[username]/wishlist/page.js and
  // ROADMAP.md/CHANGELOG.md "Gift list link can't be shared without
  // making the whole profile public." A profile can have wishlist_public
  // on while is_public stays off, so the "Gift list" link in the header
  // below needs its own visibility check rather than reusing canView,
  // which would otherwise hide it even when the gift list itself is
  // genuinely shareable.
  const canViewWishlist = profile.is_public || profile.wishlist_public || isOwner;

  const [
    { data: games },
    { count: followerCount },
    { count: followingCount },
    { data: comments },
    { data: achievementDefs },
    { data: earnedAchievements },
    { data: customLists },
    { data: rarityRows },
    { data: ownActivityRaw },
    { data: rateRows },
  ] = await Promise.all([
    canView
      ? supabase.from('games').select('*').eq('user_id', profile.id).order('title', { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', profile.id),
    supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', profile.id),
    canView
      ? supabase
          .from('comments')
          .select('id, body, created_at, author:profiles!comments_author_id_fkey(username, display_name, avatar_url)')
          .eq('profile_id', profile.id)
          .order('created_at', { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
    supabase.from('achievement_defs').select('*'),
    supabase.from('user_achievements').select('key').eq('user_id', profile.id),
    canView
      ? supabase.from('custom_lists').select('*').eq('user_id', profile.id).order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase.rpc('trophy_rarity'),
    // This collector's own recent add/complete/rate/trophy events — same
    // activity_events table /feed already reads for people you follow,
    // just scoped to this one profile instead. activity_events' own RLS
    // policy already allows anyone to read a public profile's events (not
    // just followers — see supabase-schema.sql), so this is a genuinely
    // new, real signal for the "lead with social content" half of
    // ROADMAP.md's "Public profile still partly reads as a copy of the
    // dashboard," not just a UI reshuffle. Fetched regardless of canView
    // gating below (RLS already enforces is_public itself; a private,
    // non-owner viewer never reaches the point in this file that renders
    // it anyway).
    canView
      ? supabase
          .from('activity_events')
          .select('id, event_type, created_at, game:games(title, cover, item_type, rating), trophy:achievement_defs(name, tier)')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    // For estimateCollectionValue's currency conversion below — same
    // table the leaderboard already reads (see app/leaderboard/page.js),
    // publicly readable regardless of canView.
    supabase.from('currency_rates_to_usd').select('code, rate_to_usd'),
  ]);

  // Same shape-guard /feed's own query applies: an event whose game or
  // trophy row no longer resolves (deleted item, since-removed trophy
  // def) is dropped rather than rendered with missing data.
  const ownActivity = (ownActivityRaw || []).filter(
    (e) => e.game || (e.event_type === 'trophy' && e.trophy)
  );

  const rarity = (rarityRows || []).reduce((acc, r) => {
    acc[r.key] = Number(r.pct);
    return acc;
  }, {});

  // Items per list — looked up from `games` (already fetched above) rather
  // than a second join query, since the whole collection's already in memory.
  let listsWithItems = [];
  if (canView && customLists && customLists.length) {
    const listIds = customLists.map((l) => l.id);
    const { data: listItems } = await supabase
      .from('custom_list_items')
      .select('list_id, game_id, sort_order')
      .in('list_id', listIds)
      .order('sort_order', { ascending: true });
    const gamesById = new Map((games || []).map((g) => [g.id, g]));
    const itemsByList = {};
    (listItems || []).forEach((it) => {
      const game = gamesById.get(it.game_id);
      if (!game) return;
      (itemsByList[it.list_id] ||= []).push(game);
    });
    listsWithItems = customLists
      .map((l) => ({ ...l, items: itemsByList[l.id] || [] }))
      .filter((l) => l.items.length > 0);
  }

  let alreadyFollowing = false;
  if (viewer && !isOwner) {
    const { data: followRow } = await supabase
      .from('follows')
      .select('follower_id')
      .eq('follower_id', viewer.id)
      .eq('following_id', profile.id)
      .maybeSingle();
    alreadyFollowing = !!followRow;
  }

  const owned = (games || []).filter((g) => g.ownership === 'owned').length;
  const completed = (games || []).filter((g) => g.play_status === 'completed').length;
  // Whether the "Gift list" link (app/u/[username]/wishlist) is worth
  // showing — for a viewer, only if there's actually something on it;
  // the owner always sees it, same as Showcase/Manage lists, since it
  // doubles as the entry point for "here's how to send this to someone."
  // `games` above is only fetched when canView is true (the whole
  // collection), so a wishlist-public-but-otherwise-private profile needs
  // its own narrow, wishlist-only query here instead — deliberately never
  // fetches (or has in scope) any owned/other-item data for a profile
  // this viewer isn't allowed to see the rest of.
  let wishlistCount = 0;
  if (canView) {
    wishlistCount = (games || []).filter((g) => g.ownership === 'wishlist').length;
  } else if (canViewWishlist) {
    const { count } = await supabase
      .from('games')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', profile.id)
      .eq('ownership', 'wishlist');
    wishlistCount = count || 0;
  }
  // Same blend DashboardClient's own "Collection value" stat uses: the
  // last eBay check where there is one, purchase price otherwise, digital
  // items excluded. Shown in the collector's own currency, not the
  // viewer's — it's their collection, their prices. Converts any item
  // priced in a different currency into profile.currency before summing
  // (see ROADMAP.md "Live currency conversion", lib/valueSnapshot.js) —
  // previously summed raw numbers across currencies as if they were the
  // same unit.
  const currencyRates = Object.fromEntries((rateRows || []).map((r) => [r.code, r.rate_to_usd]));
  const { total: collectionValue } = estimateCollectionValue(games || [], {
    rates: currencyRates,
    targetCurrency: profile.currency || 'USD',
  });
  const showcaseGames = (games || [])
    .filter((g) => g.showcase_order != null)
    .sort((a, b) => a.showcase_order - b.showcase_order);

  // Faint decorative mosaic behind the profile header (brief section 5,
  // Public Profile Header) — only ever this collector's own real cover
  // art, never placeholders or other people's items, and only when
  // `games` was actually fetched (canView above) so a private profile
  // never leaks cover art through this.
  const mosaicCovers = (games || []).map((g) => g.cover).filter(Boolean).slice(0, 8);

  return (
    <main className="container">
      <div className="profile-header" style={{ marginTop: 20 }}>
        {mosaicCovers.length > 0 && (
          <div className="profile-header-mosaic" aria-hidden="true">
            {mosaicCovers.map((src, i) => (
              // Each tile needs its own position:relative wrapper (rather
              // than `fill` directly on the grid item) since these are CSS
              // grid children — taking one out of flow with `fill` would
              // break the 4x2 grid arrangement (Sept 2026, ROADMAP.md's
              // "App feels laggy" item).
              <div key={i} style={{ position: 'relative' }}>
                <Image
                  src={src}
                  alt=""
                  fill
                  sizes="12vw"
                  style={{ objectFit: 'cover', filter: 'grayscale(0.45)' }}
                  unoptimized={src.startsWith('data:')}
                />
              </div>
            ))}
          </div>
        )}
        <div className="avatar">
          {profile.avatar_url ? (
            <Image src={profile.avatar_url} alt={profile.username} fill sizes="72px" style={{ objectFit: 'cover' }} />
          ) : (
            (profile.display_name || profile.username || '?').slice(0, 1).toUpperCase()
          )}
        </div>
        <div style={{ flex: 1 }}>
          <div className="profile-name">
            {profile.display_name || profile.username}
            {canView && (
              <span className={`profile-visibility-badge${profile.is_public ? '' : ' private'}`}>
                {profile.is_public ? 'Public shelf' : 'Private'}
              </span>
            )}
          </div>
          <div className="profile-username">
            @{profile.username} ·{' '}
            <Link href={`/u/${profile.username}/followers`} style={{ color: 'inherit' }}>
              {followerCount || 0} followers
            </Link>{' '}
            ·{' '}
            <Link href={`/u/${profile.username}/following`} style={{ color: 'inherit' }}>
              {followingCount || 0} following
            </Link>
          </div>
          {profile.bio && <div className="profile-bio">{profile.bio}</div>}
        </div>
        {viewer && !isOwner && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <FollowButton profileId={profile.id} initialFollowing={alreadyFollowing} />
            {/* Compare collections stays a primary, always-visible button —
                genuinely unconditional and the one thing a visitor is most
                likely to want right after Follow. Everything else used to
                also render directly in this row (flagged directly: "too
                many buttons," "looks messy," once the mosaic behind it
                got fixed to actually show recognizable cover art — see
                CHANGELOG.md), the very row a previous round had *just*
                promoted these into from a menu that looked broken/near-
                empty (a single screenshot showing it open to just "Shelf
                mosaic" — because every other item's own real relevance
                check happened to fail on that particular profile, not
                because the menu itself was missing content). Grouping
                them back into one labeled "More" menu fixes the count
                without reintroducing that original problem: every item
                inside still keeps its own real relevance check (owned>0,
                a wishlist that isn't empty, canView), and Report profile
                being permanently in there means the menu is never
                actually empty even on a profile where nothing else
                qualifies. A labeled trigger ("More" + a trailing chevron,
                not a bare "⋯") so it reads as an obvious, findable group
                of secondary actions rather than a mystery icon — matches
                Navbar's Discover/Account triggers (real icons rolled out
                across the app, see CHANGELOG.md). */}
            <Link href={`/compare/${profile.username}`} className="btn-ghost profile-action-icon-btn" style={{ textDecoration: 'none' }}>
              <GitCompare aria-hidden="true" />
              Compare collections
            </Link>
            <ActionMenu
              label="More profile actions"
              trigger={<>More <ChevronDown aria-hidden="true" /></>}
              triggerClassName="btn-ghost action-menu-trigger"
            >
              {canView && owned > 0 && (
                <Link href={`/u/${profile.username}/mosaic`} className="btn-ghost" style={{ textDecoration: 'none' }}>
                  Shelf mosaic
                </Link>
              )}
              {canViewWishlist && wishlistCount > 0 && (
                <Link href={`/u/${profile.username}/wishlist`} className="btn-ghost" style={{ textDecoration: 'none' }}>
                  Gift list
                </Link>
              )}
              {canView && <RefreshPricesButton games={games || []} currency={profile.currency} />}
              <ReportProfileButton profileId={profile.id} />
            </ActionMenu>
          </div>
        )}
        {isOwner && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <ShareProfileButton username={profile.username} itemCount={owned} />
            <Link href="/dashboard?settings=1" className="btn-ghost profile-action-icon-btn" style={{ textDecoration: 'none' }}>
              <Pencil aria-hidden="true" />
              Edit profile
            </Link>
            {/* Share + Edit profile are the two things an owner reaches
                for most — everything below is real but lower-frequency
                "manage" work, so it moved into one labeled "Manage" menu
                (trailing chevron, matching the "More" trigger above and
                Navbar's Discover/Account triggers) instead of sitting in
                the row as 4 more full-width
                buttons (flagged directly: "too many buttons," "looks
                messy," once the mosaic behind this row got fixed to
                actually show recognizable cover art — see CHANGELOG.md).
                This had briefly been the reverse — promoted out of a
                menu entirely, in an earlier round — because that menu's
                own contents were conditionally hidden in a way that once
                made it look broken/near-empty on a profile where the one
                real condition (owned>0) failed. That's not a risk here:
                Gift list/Manage showcase/Manage lists are unconditional,
                so this menu always has at least 3 real items in it. */}
            <ActionMenu
              label="Manage your profile"
              trigger={<>Manage <ChevronDown aria-hidden="true" /></>}
              triggerClassName="btn-ghost action-menu-trigger"
            >
              {owned > 0 && (
                <Link href={`/u/${profile.username}/mosaic`} className="btn-ghost" style={{ textDecoration: 'none' }}>
                  Shelf mosaic
                </Link>
              )}
              <Link href={`/u/${profile.username}/wishlist`} className="btn-ghost" style={{ textDecoration: 'none' }}>
                Gift list
              </Link>
              <ShowcaseButton userId={profile.id} />
              <CustomListsButton userId={profile.id} />
            </ActionMenu>
          </div>
        )}
      </div>

      {!canView ? (
        <div className="empty-state">
          <span className="empty-state-icon-badge"><Lock aria-hidden="true" /></span>
          <div>This collector's shelf is private.</div>
        </div>
      ) : (
        <>
          <div className="stats-bar">
            <div className="stat">
              <div className="num">{games.length}</div>
              <div className="label">Total items</div>
            </div>
            <div className="stat">
              <div className="num">{owned}</div>
              <div className="label">Owned</div>
            </div>
            <div className="stat">
              <div className="num">{completed}</div>
              <div className="label">Completed</div>
            </div>
            <div className="stat">
              <div className="num">{formatMoney(collectionValue, profile.currency)}</div>
              <div className="label">Collection value</div>
            </div>
          </div>

          {/* ShowcaseSection and the custom-list blocks below are passed as
              children rather than rendered directly here, so ProfileTabs can
              place them AFTER its own leading "Recent activity" feed instead
              of before it — see ProfileTabs.jsx for why: the whole point of
              this reshuffle (ROADMAP.md "Public profile still partly reads
              as a copy of the dashboard," the full-restyle half) is that
              genuine social content leads the page, with curated showcases
              and the raw collection grid both pushed further down as
              secondary, "browse when you want to" content. Both are already
              self-contained client components with their own state, so
              reparenting them like this changes nothing about how either
              one works. */}
          <ProfileTabs
            games={games || []}
            achievementDefs={achievementDefs || []}
            earnedKeys={(earnedAchievements || []).map((r) => r.key)}
            rarity={rarity}
            comments={comments || []}
            ownActivity={ownActivity}
            canComment={!!viewer}
            profileId={profile.id}
            currency={profile.currency}
            ownerName={profile.display_name || profile.username}
            isOwnProfile={viewer?.id === profile.id}
            enabledTypes={profile.enabled_item_types}
          >
            <ShowcaseSection
              showcaseGames={showcaseGames}
              allGames={games || []}
              currency={profile.currency}
              isOwner={isOwner}
              ownerName={profile.display_name || profile.username}
            />

            {listsWithItems.map((list) => (
              <div className="profile-list-block" key={list.id}>
                <h3 className="profile-list-heading">{list.name}</h3>
                <div className="grid">
                  {list.items.map((g) => (
                    <GameCard key={g.id} game={g} currency={profile.currency} />
                  ))}
                </div>
              </div>
            ))}
          </ProfileTabs>
        </>
      )}
    </main>
  );
}
