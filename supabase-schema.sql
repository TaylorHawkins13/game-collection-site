-- ============================================================
-- Game Collection Tracker — Supabase schema
-- Run this once in your Supabase project's SQL editor
-- (Project → SQL Editor → New query → paste → Run)
-- ============================================================

-- Needed for gen_random_uuid()
create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- profiles: one row per user, public-facing identity
-- ------------------------------------------------------------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text,
  avatar_url text,
  bio text,
  is_public boolean not null default true,
  currency text not null default 'USD',
  -- verified SteamID64 from "Log in with Steam" — null if not connected
  steam_id text,
  -- Set the moment self-service account deletion is requested
  -- (app/api/account/delete); the actual cleanup runs later, once
  -- GRACE_PERIOD_HOURS (lib/accountDeletion.js) has passed — see
  -- app/api/cron/process-account-deletions. Null means no deletion is
  -- pending. Signing back in during the window offers a way to clear
  -- this back to null instead.
  deletion_requested_at timestamptz,
  -- Set once, the moment a Stripe checkout.session.completed webhook
  -- confirms a real Pro purchase (see app/api/stripe/webhook) -- a
  -- one-time lifetime unlock, not a subscription, so there's no
  -- expiry/renewal column to go with it. Null means not Pro. See
  -- lib/isPro.js for the one place this gets read.
  pro_purchased_at timestamptz,
  created_at timestamptz not null default now()
);

alter table profiles enable row level security;

create policy "Profiles are publicly readable"
  on profiles for select
  using (true);

create policy "Users can insert their own profile"
  on profiles for insert
  with check ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on profiles for update
  using ((select auth.uid()) = id);

-- Auto-create a profile row when someone signs up.
-- Expects username to be passed in signUp() options.data.username
create or replace function handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', 'player_' || substr(new.id::text, 1, 8)),
    coalesce(new.raw_user_meta_data->>'username', 'Player')
  );
  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- Supabase grants EXECUTE on every new public-schema function to
-- anon/authenticated directly (via its own default-privilege setup,
-- separate from plain Postgres's PUBLIC default — revoking from just
-- `public` doesn't touch this). This function can only actually run as
-- a trigger (calling it directly errors out — Postgres blocks calling a
-- RETURNS TRIGGER function any other way), but Supabase's Security
-- Advisor still flags the exposed grant itself as unnecessary API
-- surface, so revoke it explicitly from every role — nothing needs to
-- call this directly, only the trigger below does.
revoke execute on function handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- ------------------------------------------------------------
-- games: each row is one collection entry owned by a user
-- ------------------------------------------------------------
create table if not exists games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  -- Kept in sync with the live production constraint by hand: this file
  -- is the fresh-install reference, not what production actually runs
  -- off of (that's this same list plus whatever *-migration.sql files
  -- have shipped since). It had drifted — 'lego' shipped to production
  -- via lego-migration.sql back in Sept 2026 but was never back-ported
  -- here, so a fresh install of this file alone would have silently
  -- rejected 'lego' as an item_type. Caught and fixed here alongside
  -- adding 'manga' (manga-migration.sql) in the same pass.
  item_type text not null default 'game' check (item_type in ('game', 'comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga', 'board_game', 'action_figure')),
  title text not null,
  platforms text[] not null default '{}',
  genre text default '',
  -- The item's own original release year (not when you bought it — that's
  -- purchase_date above) — added via release-year-migration.sql (Dec
  -- 2026) specifically to make decade-spanning milestone badges possible
  -- (see achievement_defs/award_achievements_for below: 'decades-3'/
  -- 'decades-5'). Auto-filled by GameModal.jsx's applySearchResult/
  -- applyComicResult/applyLegoResult wherever the matching external
  -- lookup (IGDB, Comic Vine, Rebrickable, Open Library, AniList,
  -- Scryfall, TCMDb/OMDb-style movie lookup, MusicBrainz) returns one, and
  -- always manually editable too — Pokémon cards (TCGdex has no cheap
  -- release-date field) and consoles (static catalogue, no API) are the
  -- two types that never auto-fill it, same graceful-degradation pattern
  -- every other type-specific field here already follows. Nullable, and
  -- deliberately not backfilled for anything saved before this column
  -- existed — only a future save or re-search populates it.
  release_year integer,
  cover text default '',
  ownership text not null default 'owned' check (ownership in ('owned','wishlist','sold')),
  condition text default '',
  price numeric,
  -- which currency `price` was actually entered in (see
  -- pricecurrency-migration.sql) -- without this, changing Settings >
  -- Currency silently relabels an old entry under the new symbol instead
  -- of flagging it as stale, the same problem market_price_currency
  -- below already solved for market-price snapshots.
  price_currency text,
  purchase_date date,
  play_status text not null default 'backlog' check (play_status in ('backlog','playing','completed','abandoned')),
  -- half-star steps: 0, 0.5, 1, 1.5, ... 5
  rating numeric(2,1) not null default 0 check (rating >= 0 and rating <= 5 and mod(rating * 10, 5) = 0),
  tags text[] not null default '{}',
  barcode text default '',
  notes text default '',
  -- comic-specific fields (ignored/blank for item_type = 'game').
  -- Several of these are reused by newer types too: publisher doubles as
  -- a vinyl "label" or media "publisher/studio", writer doubles as a
  -- media "author/director", artist doubles as a vinyl "artist", grade
  -- doubles as a trading-card grade, and is_variant/variant_notes double
  -- as a trading-card "special version" flag.
  series text default '',
  issue_number text default '',
  publisher text default '',
  writer text default '',
  artist text default '',
  grade text default '',
  is_variant boolean not null default false,
  variant_notes text default '',
  -- shared fields for vinyl/media
  format text default '',
  edition text default '',
  -- trading-card-specific fields
  card_set text default '',
  card_number text default '',
  player_name text default '',
  -- board-game-specific (see board-game-migration.sql) -- free text, not
  -- an integer: a real box usually says "3-4 players" or "60-90 min", a
  -- range rather than a single number.
  player_count text not null default '',
  play_time text not null default '',
  -- game-specific: PAL / NTSC-U / NTSC-J / etc
  region text default '',
  -- game-specific: loose / cib / box
  completeness text default '',
  -- applies to any item type: 'physical' or 'digital'
  copy_type text default '',
  -- last "Check eBay price" result: average of current active listings on
  -- whichever eBay site matches the buyer's currency (see
  -- lib/ebayMarketplace.js) — market_price_currency records which one, so
  -- the stored number can still be displayed correctly later.
  market_price numeric,
  market_price_checked_at timestamptz,
  market_price_currency text,
  -- applies to any item type: fully completed (all extras/achievements
  -- done, full series/set collected, etc.) beyond play_status/condition
  fully_completed boolean not null default false,
  -- null = not on the public profile showcase; 1..5 = display position
  showcase_order integer,
  -- set when this row was imported from Steam, so re-importing skips it
  steam_appid integer,
  -- set when this row was imported from Discogs (Vinyl/CD only — see
  -- discogs-import-migration.sql), same re-import-dedup role as
  -- steam_appid above
  discogs_release_id integer,
  -- real Xbox/PlayStation trophy or achievement completion for this game —
  -- separate from Shelf Life's own collection-milestone trophies
  trophy_platinum boolean not null default false,
  trophy_completion numeric,
  -- optional wishlist-only price-drop alert threshold, and whether the
  -- item is currently below it (see app/api/cron/price-drop-check)
  price_alert_threshold numeric,
  -- see price_currency's comment above -- same fix, same reasoning
  -- (see pricecurrency-migration.sql)
  price_alert_threshold_currency text,
  price_alert_active boolean not null default false,
  -- optional wishlist-only 1/2/3 (High/Medium/Low) gift-list priority
  -- (see wishlist-priority-migration.sql, components/GameModal.jsx)
  wishlist_priority smallint check (wishlist_priority in (1, 2, 3)),
  -- owned-items-only "For sale" flag + asking price, shown as a badge on
  -- the card and on the public profile (see forsale-migration.sql,
  -- ROADMAP.md "'For sale' flag on owned items, shown on your profile")
  for_sale boolean not null default false,
  asking_price numeric,
  -- see price_currency's comment above -- same fix, same reasoning
  -- (see pricecurrency-migration.sql)
  asking_price_currency text,
  -- LEGO-only: have you actually assembled this set? (see
  -- legobuilt-migration.sql, ROADMAP.md). Deliberately separate from
  -- fully_completed above -- that means "I have every piece/box/manual"
  -- (collector-completeness), this means "I've put it together"; a set can
  -- be fully_completed and not built, or built with a missing piece.
  built boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists games_user_id_idx on games (user_id);
create index if not exists games_title_idx on games (lower(title));
create index if not exists games_item_type_idx on games (item_type);

alter table games enable row level security;

-- Readable by anyone if the owner's profile is public, or by the owner themself
create policy "Games readable if profile is public or owner"
  on games for select
  using (
    user_id = (select auth.uid())
    or exists (select 1 from profiles p where p.id = games.user_id and p.is_public = true)
  );

create policy "Owners can insert their own games"
  on games for insert
  with check (user_id = (select auth.uid()));

create policy "Owners can update their own games"
  on games for update
  using (user_id = (select auth.uid()));

create policy "Owners can delete their own games"
  on games for delete
  using (user_id = (select auth.uid()));

-- keep updated_at fresh
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql set search_path = public;

drop trigger if exists games_set_updated_at on games;
create trigger games_set_updated_at
  before update on games
  for each row execute function set_updated_at();

-- Lets a signed-in visitor refresh eBay prices on someone ELSE's public
-- collection, not just their own — "Owners can update their own games"
-- above only allows the row's own user_id to update it, which is right
-- for everything except this one case (checking a current market price
-- doesn't touch anything the owner actually curated). SECURITY DEFINER
-- bypasses that RLS policy, so the authorization check has to happen
-- inside the function itself: only the item's actual owner may write to
-- it. (This used to also allow anyone when the owner's profile was
-- public — that was a copy-paste of the *read* rule onto a *write*
-- operation, and meant any signed-in user could overwrite any public
-- collector's market price to an arbitrary value via a direct API call.
-- Fixed — visibility for reading is a separate question, already handled
-- correctly by the games SELECT RLS policy above.) Only ever touches the
-- three market-price columns — title, price, ownership, etc. stay
-- untouchable by anyone but the real owner.
create or replace function refresh_item_market_price(
  p_game_id uuid,
  p_market_price numeric,
  p_currency text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'must be signed in';
  end if;

  select g.user_id into v_owner_id
  from games g
  where g.id = p_game_id;

  if v_owner_id is null then
    raise exception 'item not found';
  end if;

  if auth.uid() <> v_owner_id then
    raise exception 'not allowed';
  end if;

  update games
  set market_price = p_market_price,
      market_price_checked_at = now(),
      market_price_currency = p_currency
  where id = p_game_id;
end;
$$;

-- Supabase grants EXECUTE on every new public-schema function to
-- anon/authenticated directly by default — revoke that first so only
-- the explicit grant below actually applies. (The function's own
-- auth.uid() is null check already blocked signed-out callers either
-- way, but the grant existing at all is what Supabase's Security
-- Advisor flags on a SECURITY DEFINER function.)
revoke execute on function refresh_item_market_price(uuid, numeric, text) from public, anon, authenticated;
grant execute on function refresh_item_market_price(uuid, numeric, text) to authenticated;

-- ------------------------------------------------------------
-- follows: social graph
-- ------------------------------------------------------------
create table if not exists follows (
  follower_id uuid not null references profiles(id) on delete cascade,
  following_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

alter table follows enable row level security;

create policy "Follows are publicly readable"
  on follows for select
  using (true);

create policy "Users can follow as themselves"
  on follows for insert
  with check (follower_id = (select auth.uid()));

create policy "Users can unfollow as themselves"
  on follows for delete
  using (follower_id = (select auth.uid()));

-- ------------------------------------------------------------
-- comments: lightweight "wall" comments on a profile
-- ------------------------------------------------------------
create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  author_id uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists comments_profile_id_idx on comments (profile_id);

alter table comments enable row level security;

create policy "Comments readable if profile is public or owner/author"
  on comments for select
  using (
    author_id = (select auth.uid())
    or exists (
      select 1 from profiles p
      where p.id = comments.profile_id
      and (p.is_public = true or p.id = (select auth.uid()))
    )
  );

create policy "Logged-in users can post comments as themselves"
  on comments for insert
  with check (author_id = (select auth.uid()));

create policy "Authors or profile owners can delete comments"
  on comments for delete
  using (author_id = (select auth.uid()) or profile_id = (select auth.uid()));

-- Server-enforced rate limit — max 5 comments per author per 5 minutes,
-- regardless of how the insert is made.
create or replace function enforce_comment_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent_count int;
begin
  select count(*) into v_recent_count
  from comments
  where author_id = new.author_id
    and created_at > now() - interval '5 minutes';

  if v_recent_count >= 5 then
    raise exception 'rate_limited: too many comments — slow down and try again in a few minutes';
  end if;

  return new;
end;
$$;

drop trigger if exists comments_rate_limit on comments;
create trigger comments_rate_limit
  before insert on comments
  for each row execute function enforce_comment_rate_limit();

-- This is a trigger function — it needs the NEW record from the trigger
-- context to do anything, it was never meant to be callable directly as
-- an RPC. Same reasoning as handle_new_user()'s revoke near the top of
-- this file: Supabase grants EXECUTE on every new function by default,
-- which is just unnecessary exposed API surface for something trigger-only.
revoke execute on function enforce_comment_rate_limit() from public, anon, authenticated;

-- ------------------------------------------------------------
-- achievement_defs / user_achievements: Shelf Life's own PlayStation
-- Trophies-style badges for collection milestones (first item, 10/100
-- items, follower counts, etc.) — separate from the trophy_platinum/
-- trophy_completion fields on games, which track someone's *real*
-- Xbox/PlayStation trophies and are entered by hand.
-- ------------------------------------------------------------
create table if not exists achievement_defs (
  key text primary key,
  name text not null,
  description text not null,
  tier text not null check (tier in ('bronze', 'silver', 'gold', 'platinum')),
  sort_order int not null
);

alter table achievement_defs enable row level security;

create policy "Achievement definitions are publicly readable"
  on achievement_defs for select
  using (true);

grant select on achievement_defs to anon, authenticated;

insert into achievement_defs (key, name, description, tier, sort_order) values
  ('first-item',      'First Pickup',          'Add your first item to your collection.',        'bronze',   1),
  ('first-comment',   'Say Something',         'Leave your first comment on someone''s shelf.',   'bronze',   2),
  ('first-follow',    'Making Friends',        'Follow another collector.',                       'bronze',   3),
  ('first-follower',  'Getting Noticed',       'Gain your first follower.',                       'bronze',   4),
  ('first-rating',    'Critic in Training',    'Rate your first item.',                           'bronze',   5),
  ('items-10',        'Double Digits',         'Own 10 items.',                                   'silver',   6),
  ('comics-10',       'Bookworm',              'Own 10 comics.',                                  'silver',   7),
  ('platforms-5',     'Multi-Platform',        'Own games across 5 different platforms.',         'silver',   8),
  ('genres-5',        'Genre Explorer',        'Own items across 5 different genres.',            'silver',   9),
  ('ratings-10',      'Seasoned Critic',       'Rate 10 items.',                                  'silver',  10),
  ('comments-10',     'Regular',               'Leave 10 comments.',                              'silver',  11),
  ('followers-5',     'Building a Following',  'Gain 5 followers.',                               'silver',  12),
  ('items-100',       'Centurion',             'Own 100 items.',                                  'gold',    13),
  ('completed-25',    'Completionist',         'Mark 25 items as completed.',                     'gold',    14),
  ('variants-10',     'Variant Hunter',        'Own 10 variant comic covers.',                    'gold',    15),
  ('followers-25',    'Community Favorite',    'Gain 25 followers.',                              'gold',    16),
  ('comics-50',       'Longbox Legend',        'Own 50 comics.',                                  'gold',    17),
  ('platinum-shelf',  'Platinum Shelf',        'Earn every other trophy.',                        'platinum', 18),
  ('wishlist-10',           'Window Shopping',    'Add 10 items to your wishlist.',                    'bronze', 19),
  ('types-5',                'Renaissance Collector', 'Own items across 5 different item types.',       'silver', 20),
  ('cards-25',               'Card Shark',          'Own 25 trading cards.',                             'silver', 21),
  ('vinyl-10',               'Crate Digger',        'Own 10 vinyl records.',                             'silver', 22),
  ('showcase-full',          'Curator',             'Fill all 5 showcase slots.',                        'silver', 23),
  ('following-10',           'Social Butterfly',    'Follow 10 collectors.',                             'silver', 24),
  ('comments-received-10',   'Popular Shelf',       'Get 10 comments on your profile.',                  'silver', 25),
  ('platforms-10',           'Platform Hopper',     'Own games across 10 different platforms.',          'gold',   26),
  ('items-500',              'Half a Thousand',     'Own 500 items.',                                    'gold',   27),
  ('first-platinum',         'First Platinum',      'Mark your first game fully Platinum''d.',           'gold',   28),
  ('platform-depth-20',      'Platform Loyalist',   'Own 20 items for the same platform.',               'silver', 29),
  ('genres-10',              'Genre Connoisseur',   'Own items across 10 different genres.',             'gold',   30),
  ('types-10',               'Jack of All Trades',  'Own at least one item of every collectible type.',  'gold',   31),
  ('tagged-10',              'Well Tagged',         'Add a tag to 10 items.',                            'bronze', 32),
  ('notes-10',               'Archivist',           'Write notes on 10 items.',                          'silver', 33),
  ('condition-photos-5',     'Detail Oriented',     'Attach condition photos to 5 items.',               'silver', 34),
  ('forsale-5',              'Yard Sale',           'Mark 5 owned items for sale.',                      'bronze', 35),
  ('sold-10',                'Downsizer',           'Mark 10 items as sold.',                            'silver', 36),
  -- Decade-spanning — the one breadth signal trophy-variety-migration.sql
  -- explicitly called out as not buildable yet (no release-date field
  -- existed on games at the time). release-year-migration.sql added
  -- release_year; these two are the badges it was added for. Thresholds
  -- of 3/5 (vs. the 5/10 every other breadth badge uses) are deliberately
  -- lower — a real collection spanning even 3 decades is already a
  -- meaningful spread, and 10 decades isn't realistically reachable for
  -- anything a person actually collects.
  ('decades-3',              'Decade Hopper',       'Own items spanning 3 different decades.',           'silver', 37),
  ('decades-5',              'Time Capsule',        'Own items spanning 5 different decades.',           'gold',   38)
on conflict (key) do nothing;

create table if not exists user_achievements (
  user_id uuid not null references profiles(id) on delete cascade,
  key text not null references achievement_defs(key) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table user_achievements enable row level security;

create policy "Earned achievements are publicly readable"
  on user_achievements for select
  using (true);

grant select on user_achievements to anon, authenticated;

-- Deliberately no insert/update/delete policy for regular users here.
-- Trophies are only ever awarded by the trusted functions below, so
-- nobody can grant themselves a trophy by calling the API directly.

-- "X% of collectors have this" per trophy — profile rows and achievement
-- definitions are both publicly readable already, so this doesn't need
-- security definer.
create or replace function trophy_rarity()
returns table(key text, pct numeric)
language sql
stable
set search_path = public
as $$
  select
    ad.key,
    round(
      coalesce(count(ua.user_id), 0)::numeric
      / nullif((select count(*) from profiles), 0) * 100,
      1
    ) as pct
  from achievement_defs ad
  left join user_achievements ua on ua.key = ad.key
  group by ad.key;
$$;

grant execute on function trophy_rarity() to anon, authenticated;

-- The real logic: recomputes stats from games/comments/follows and
-- awards anything newly earned, returning just the newly-unlocked
-- trophies (so callers can show a "trophy earned" popup). Not exposed
-- to the API directly — only called from the trusted wrapper below.
create or replace function award_achievements_for(p_user_id uuid)
returns table(key text, name text, tier text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_items int;
  v_total_comics int;
  v_completed int;
  v_rated int;
  v_platforms int;
  v_genres int;
  v_variants int;
  v_comments int;
  v_followers int;
  v_following int;
  v_wishlist int;
  v_types int;
  v_cards int;
  v_vinyl int;
  v_showcase int;
  v_comments_received int;
  v_real_platinums int;
  v_platform_depth int;
  v_tagged int;
  v_noted int;
  v_condition_photos int;
  v_forsale int;
  v_sold int;
  v_decades int;
  v_earned_count int;
  v_total_defs int;
  v_new_keys text[];
begin
  if p_user_id is null then
    return;
  end if;

  select count(*) into v_total_items from games where user_id = p_user_id;
  select count(*) into v_total_comics from games where user_id = p_user_id and item_type = 'comic';
  select count(*) into v_completed from games where user_id = p_user_id and play_status = 'completed';
  select count(*) into v_rated from games where user_id = p_user_id and rating > 0;
  select count(distinct platform) into v_platforms
    from games g, unnest(g.platforms) as platform
    where g.user_id = p_user_id;
  select count(distinct genre) into v_genres
    from games where user_id = p_user_id and genre is not null and genre <> '';
  select count(*) into v_variants from games where user_id = p_user_id and is_variant = true;
  select count(*) into v_comments from comments where author_id = p_user_id;
  select count(*) into v_followers from follows where following_id = p_user_id;
  select count(*) into v_following from follows where follower_id = p_user_id;
  select count(*) into v_wishlist from games where user_id = p_user_id and ownership = 'wishlist';
  select count(distinct item_type) into v_types from games where user_id = p_user_id;
  select count(*) into v_cards from games where user_id = p_user_id and item_type = 'trading_card';
  select count(*) into v_vinyl from games where user_id = p_user_id and item_type = 'vinyl';
  select count(*) into v_showcase from games where user_id = p_user_id and showcase_order is not null;
  select count(*) into v_comments_received from comments where profile_id = p_user_id;
  select count(*) into v_real_platinums from games where user_id = p_user_id and trophy_platinum = true;
  -- Depth on a single platform, not breadth across many (platforms-5/10
  -- above already cover breadth) — the largest group of items sharing
  -- one platform value, same unnest-and-count approach as v_platforms.
  select coalesce(max(cnt), 0) into v_platform_depth
    from (
      select count(*) as cnt
      from games g, unnest(g.platforms) as platform
      where g.user_id = p_user_id
      group by platform
    ) t;
  -- array_length() returns null (not 0) for an empty array, so these
  -- three deliberately don't need a coalesce/nullif guard — "null > 0"
  -- is false, which already excludes untagged/photo-less/note-less rows.
  select count(*) into v_tagged from games where user_id = p_user_id and array_length(tags, 1) > 0;
  select count(*) into v_noted from games where user_id = p_user_id and notes is not null and notes <> '';
  select count(*) into v_condition_photos from games where user_id = p_user_id and array_length(condition_photos, 1) > 0;
  select count(*) into v_forsale from games where user_id = p_user_id and for_sale = true;
  select count(*) into v_sold from games where user_id = p_user_id and ownership = 'sold';
  -- Integer-divide each item's release_year by 10 to bucket it into a
  -- decade (1987 -> 198, 2015 -> 201), then count distinct buckets. Items
  -- with no release_year (anything saved before this column existed, or a
  -- type/source that doesn't auto-fill it — see release_year's own
  -- comment on the games table above) are simply excluded rather than
  -- miscounted as some shared "unknown" decade.
  select count(distinct release_year / 10) into v_decades
    from games where user_id = p_user_id and release_year is not null;

  with ins as (
    insert into user_achievements (user_id, key)
    select p_user_id, t.k
    from (values
      ('first-item',            v_total_items  >= 1),
      ('first-comment',         v_comments     >= 1),
      ('first-follow',          v_following    >= 1),
      ('first-follower',        v_followers    >= 1),
      ('first-rating',          v_rated        >= 1),
      ('items-10',               v_total_items  >= 10),
      ('comics-10',              v_total_comics >= 10),
      ('platforms-5',            v_platforms    >= 5),
      ('genres-5',               v_genres       >= 5),
      ('ratings-10',             v_rated        >= 10),
      ('comments-10',            v_comments     >= 10),
      ('followers-5',            v_followers    >= 5),
      ('items-100',              v_total_items  >= 100),
      ('completed-25',           v_completed    >= 25),
      ('variants-10',            v_variants     >= 10),
      ('followers-25',           v_followers    >= 25),
      ('comics-50',              v_total_comics >= 50),
      ('wishlist-10',            v_wishlist           >= 10),
      ('types-5',                v_types              >= 5),
      ('cards-25',               v_cards              >= 25),
      ('vinyl-10',               v_vinyl              >= 10),
      ('showcase-full',          v_showcase           >= 5),
      ('following-10',           v_following          >= 10),
      ('comments-received-10',   v_comments_received  >= 10),
      ('platforms-10',           v_platforms          >= 10),
      ('items-500',              v_total_items        >= 500),
      ('first-platinum',         v_real_platinums     >= 1),
      ('platform-depth-20',      v_platform_depth     >= 20),
      ('genres-10',              v_genres             >= 10),
      ('types-10',               v_types              >= 10),
      ('tagged-10',              v_tagged             >= 10),
      ('notes-10',               v_noted              >= 10),
      ('condition-photos-5',     v_condition_photos   >= 5),
      ('forsale-5',              v_forsale            >= 5),
      ('sold-10',                v_sold               >= 10),
      ('decades-3',              v_decades            >= 3),
      ('decades-5',              v_decades            >= 5)
    ) as t(k, cond)
    where t.cond
    on conflict do nothing
    returning user_achievements.key
  )
  select coalesce(array_agg(ins.key), '{}'::text[]) into v_new_keys from ins;

  -- Platinum: earn every other trophy, same as a PlayStation platinum.
  select count(*) into v_earned_count from user_achievements ua where ua.user_id = p_user_id and ua.key <> 'platinum-shelf';
  select count(*) into v_total_defs from achievement_defs ad where ad.key <> 'platinum-shelf';
  if v_total_defs > 0 and v_earned_count >= v_total_defs then
    with ins2 as (
      insert into user_achievements (user_id, key)
      select p_user_id, 'platinum-shelf'
      on conflict do nothing
      returning user_achievements.key
    )
    select v_new_keys || coalesce(array_agg(ins2.key), '{}'::text[]) into v_new_keys from ins2;
  end if;

  return query
  select d.key, d.name, d.tier
  from achievement_defs d
  where d.key = any(v_new_keys)
  order by d.sort_order;
end;
$$;

-- The only version exposed to the app — only ever checks/awards for
-- whoever is calling it, and hands back any trophies newly unlocked.
create or replace function check_and_award_achievements(p_user_id uuid)
returns table(key text, name text, tier text)
language plpgsql
security definer
set search_path = public
as $$
begin
  -- `is distinct from` (not `<>`) on purpose: `<>` against a null
  -- auth.uid() (a signed-out/anon caller) evaluates to NULL rather than
  -- true, and plpgsql's `if` treats NULL as "don't enter the branch" —
  -- so the old `p_user_id <> auth.uid()` check silently let an anon
  -- caller through instead of rejecting them. `is distinct from` treats
  -- null sanely and is always true/false, never null.
  if p_user_id is null or p_user_id is distinct from auth.uid() then
    return;
  end if;
  return query select * from award_achievements_for(p_user_id);
end;
$$;

-- Supabase grants EXECUTE on every new public-schema function to
-- anon/authenticated directly by default — revoke that first so only
-- the explicit grant below actually applies. Same for
-- award_achievements_for just below: it's deliberately not granted to
-- anyone, since it has no auth.uid() check of its own and must only
-- ever be reachable from the trusted SQL editor or the wrapper above
-- (which itself runs as this function's owner when it calls it, so it
-- doesn't need its own grant).
revoke execute on function check_and_award_achievements(uuid) from public, anon, authenticated;
grant execute on function check_and_award_achievements(uuid) to authenticated;
revoke execute on function award_achievements_for(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- value_snapshots: periodic "collection value over time" data points,
-- recorded automatically after "Refresh all prices" (or manually via
-- "Record snapshot"). Owner-only — never shown on public profiles.
-- ------------------------------------------------------------
create table if not exists value_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  total_value numeric not null,
  item_count int not null,
  taken_at timestamptz not null default now()
);

create index if not exists value_snapshots_user_id_idx on value_snapshots (user_id, taken_at);

alter table value_snapshots enable row level security;

create policy "Owners can read their own value snapshots"
  on value_snapshots for select
  using (user_id = (select auth.uid()));

create policy "Owners can insert their own value snapshots"
  on value_snapshots for insert
  with check (user_id = (select auth.uid()));

-- ------------------------------------------------------------
-- custom_lists / custom_list_items: curated sub-lists within a
-- collection (e.g. "Favorites," "For sale," "Currently replaying")
-- beyond the 5-item showcase. Same visibility rule as everything else —
-- readable by the owner, or by anyone if the owning profile is public.
-- ------------------------------------------------------------
create table if not exists custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists custom_lists_user_id_idx on custom_lists (user_id, sort_order);

alter table custom_lists enable row level security;

create policy "Lists readable if owner or profile is public"
  on custom_lists for select
  using (
    user_id = (select auth.uid())
    or exists (select 1 from profiles p where p.id = custom_lists.user_id and p.is_public = true)
  );

create policy "Owners can create their own lists"
  on custom_lists for insert
  with check (user_id = (select auth.uid()));

create policy "Owners can update their own lists"
  on custom_lists for update
  using (user_id = (select auth.uid()));

create policy "Owners can delete their own lists"
  on custom_lists for delete
  using (user_id = (select auth.uid()));

create table if not exists custom_list_items (
  list_id uuid not null references custom_lists(id) on delete cascade,
  game_id uuid not null references games(id) on delete cascade,
  sort_order int not null default 0,
  added_at timestamptz not null default now(),
  primary key (list_id, game_id)
);

create index if not exists custom_list_items_list_id_idx on custom_list_items (list_id, sort_order);

alter table custom_list_items enable row level security;

create policy "List items readable if list is readable"
  on custom_list_items for select
  using (
    exists (
      select 1 from custom_lists l
      where l.id = custom_list_items.list_id
      and (
        l.user_id = (select auth.uid())
        or exists (select 1 from profiles p where p.id = l.user_id and p.is_public = true)
      )
    )
  );

create policy "Owners can add items to their own lists"
  on custom_list_items for insert
  with check (
    exists (select 1 from custom_lists l where l.id = custom_list_items.list_id and l.user_id = (select auth.uid()))
  );

create policy "Owners can reorder items in their own lists"
  on custom_list_items for update
  using (
    exists (select 1 from custom_lists l where l.id = custom_list_items.list_id and l.user_id = (select auth.uid()))
  );

create policy "Owners can remove items from their own lists"
  on custom_list_items for delete
  using (
    exists (select 1 from custom_lists l where l.id = custom_list_items.list_id and l.user_id = (select auth.uid()))
  );

-- ------------------------------------------------------------
-- activity_events: a log of when someone adds, completes, or rates an
-- item, shown to the people who follow them on /feed. Same visibility
-- rule as games/comments — public profile, or the actor themself.
-- ------------------------------------------------------------
create table if not exists activity_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  game_id uuid references games(id) on delete cascade,
  event_type text not null check (event_type in ('added', 'completed', 'rated', 'trophy')),
  -- set only for event_type = 'trophy' — which Shelf Life milestone badge
  -- was earned
  trophy_key text references achievement_defs(key) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists activity_events_user_id_idx on activity_events (user_id, created_at desc);
create index if not exists activity_events_created_at_idx on activity_events (created_at desc);

alter table activity_events enable row level security;

create policy "Activity readable if profile is public or owner"
  on activity_events for select
  using (
    user_id = (select auth.uid())
    or exists (select 1 from profiles p where p.id = activity_events.user_id and p.is_public = true)
  );

create policy "Owners can insert their own activity"
  on activity_events for insert
  with check (user_id = (select auth.uid()));

-- ------------------------------------------------------------
-- notifications: a bell/inbox for follows, comments, and trophies, so
-- those moments don't only exist as an in-the-moment toast. actor_id is
-- who triggered it (null for trophy notifications, since those are about
-- you and nobody else). Recipients only ever see their own inbox; only
-- the actor (or, for trophies, the recipient themself) can create a row.
-- ------------------------------------------------------------
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  actor_id uuid references profiles(id) on delete cascade,
  type text not null check (type in ('follow', 'comment', 'trophy', 'reaction', 'price_drop')),
  comment_id uuid references comments(id) on delete cascade,
  trophy_key text references achievement_defs(key) on delete cascade,
  -- set for type = 'price_drop', so the notification can link to which
  -- wishlist item dropped in price
  game_id uuid references games(id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_id_idx on notifications (user_id, created_at desc);

alter table notifications enable row level security;

create policy "Recipients can read their own notifications"
  on notifications for select
  using (user_id = (select auth.uid()));

create policy "Actors can notify others, or notify themselves about trophies"
  on notifications for insert
  with check (
    actor_id = (select auth.uid())
    or (type = 'trophy' and actor_id is null and user_id = (select auth.uid()))
  );

create policy "Recipients can mark their own notifications read"
  on notifications for update
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Recipients can delete their own notifications"
  on notifications for delete
  using (user_id = (select auth.uid()));

-- ------------------------------------------------------------
-- activity_reactions: a plain "like" on a /feed activity_events entry.
-- ------------------------------------------------------------
create table if not exists activity_reactions (
  event_id uuid not null references activity_events(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index if not exists activity_reactions_event_id_idx on activity_reactions (event_id);

alter table activity_reactions enable row level security;

create policy "Reactions readable if the underlying event is readable"
  on activity_reactions for select
  using (
    exists (
      select 1 from activity_events ae
      join profiles p on p.id = ae.user_id
      where ae.id = activity_reactions.event_id
        and (p.is_public = true or ae.user_id = (select auth.uid()))
    )
  );

create policy "Signed-in users can react as themselves"
  on activity_reactions for insert
  with check (user_id = (select auth.uid()));

create policy "Users can remove their own reaction"
  on activity_reactions for delete
  using (user_id = (select auth.uid()));

-- ------------------------------------------------------------
-- recommend_games: "Recommended for you" on the dashboard. Finds other
-- public collectors who rated the same things highly as you, then
-- surfaces titles they rated highly that you don't already own.
--
-- Deliberately NOT security definer — it should only ever see what the
-- calling user is already allowed to see under RLS (their own ratings,
-- plus anyone else's if that profile is public).
-- ------------------------------------------------------------
create or replace function recommend_games(p_user_id uuid, p_limit int default 8)
returns table (
  title text,
  item_type text,
  cover text,
  avg_rating numeric,
  recommender_count bigint
)
language sql
stable
set search_path = public
as $$
  with my_liked as (
    select distinct lower(title) as title_key
    from games
    where user_id = p_user_id and rating >= 4
  ),
  my_owned as (
    select distinct lower(title) as title_key
    from games
    where user_id = p_user_id
  ),
  similar_users as (
    select distinct g.user_id
    from games g
    where g.user_id <> p_user_id
      and g.rating >= 4
      and lower(g.title) in (select title_key from my_liked)
  )
  select
    (array_agg(g.title order by g.created_at))[1] as title,
    (array_agg(g.item_type order by g.created_at))[1] as item_type,
    (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover,
    round(avg(g.rating), 1) as avg_rating,
    count(distinct g.user_id) as recommender_count
  from games g
  where g.user_id in (select user_id from similar_users)
    and g.rating >= 4
    and lower(g.title) not in (select title_key from my_owned)
  group by lower(g.title)
  order by recommender_count desc, avg_rating desc
  limit greatest(p_limit, 0);
$$;

grant execute on function recommend_games(uuid, int) to authenticated;

-- ------------------------------------------------------------
-- Leaderboard views (only consider public profiles)
-- ------------------------------------------------------------
-- `with (security_invoker = true)` on every view below: Postgres views
-- run with the view OWNER's permissions by default (effectively acting
-- like SECURITY DEFINER, even without saying so), which is what
-- Supabase's Security Advisor flags as "Security Definer View" on
-- each of these. security_invoker makes a view run with the actual
-- querying user's own permissions/RLS instead. Checked this is safe
-- here: every underlying table these views touch (profiles, games,
-- follows, achievement_defs, user_achievements) already has RLS
-- policies that allow exactly the reads these views need (public
-- profiles/follows/achievements are fully public-readable; games is
-- readable whenever the owner's profile is public, which is exactly
-- what these views already filter for) — so this only tightens
-- permission *enforcement*, it doesn't change what the leaderboards
-- actually show.
create or replace view leaderboard_most_owned
  with (security_invoker = true) as
select
  lower(g.title) as title_key,
  (array_agg(g.title order by g.created_at))[1] as title,
  count(*) as owner_count,
  (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover
from games g
join profiles p on p.id = g.user_id
where g.ownership = 'owned' and p.is_public = true
group by lower(g.title)
order by owner_count desc
limit 50;

create or replace view leaderboard_biggest_collections
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  count(g.id) as game_count
from profiles p
join games g on g.user_id = p.id
where p.is_public = true
group by p.id, p.username, p.display_name, p.avatar_url
order by game_count desc
limit 50;

create or replace view leaderboard_trending
  with (security_invoker = true) as
select
  lower(g.title) as title_key,
  (array_agg(g.title order by g.created_at desc))[1] as title,
  count(*) as recent_adds,
  (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover
from games g
join profiles p on p.id = g.user_id
where p.is_public = true and g.created_at > now() - interval '14 days'
group by lower(g.title)
order by recent_adds desc
limit 50;

-- Ranks public collectors by Shelf Life trophies earned (bronze through
-- platinum, from achievements-migration.sql), not by collection size.
create or replace view leaderboard_trophies
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  count(ua.key) as trophy_count,
  count(ua.key) filter (where ad.tier = 'platinum') as platinum_count
from profiles p
join user_achievements ua on ua.user_id = p.id
join achievement_defs ad on ad.key = ua.key
where p.is_public = true
group by p.id, p.username, p.display_name, p.avatar_url
order by trophy_count desc, platinum_count desc
limit 50;

-- A fixed, hand-maintained USD conversion table — NOT live rates. Exists
-- solely so the "most valuable" leaderboards below can rank collectors
-- fairly across different display currencies instead of comparing raw
-- numbers as if they were the same unit (a €5,000 collection used to
-- outrank a real $6,000 one just because 5,000 > 6,000 as plain
-- numbers). Deliberately not wired to a live rates API — that's real
-- currency conversion sitewide, a bigger project of its own (see
-- ROADMAP.md "Live currency conversion"). Update the values below by
-- hand occasionally; a ranking like this doesn't need to-the-minute
-- accuracy, just to not be wildly stale.
create table if not exists currency_rates_to_usd (
  code text primary key,
  rate_to_usd numeric not null,
  updated_at timestamptz not null default now()
);

alter table currency_rates_to_usd enable row level security;

create policy "Currency rates are publicly readable"
  on currency_rates_to_usd for select
  using (true);

grant select on currency_rates_to_usd to anon, authenticated;

insert into currency_rates_to_usd (code, rate_to_usd) values
  ('USD', 1),
  ('EUR', 1.09),
  ('GBP', 1.27),
  ('JPY', 0.0067),
  ('CAD', 0.73),
  ('AUD', 0.65),
  ('NZD', 0.60),
  ('CHF', 1.14),
  ('CNY', 0.14),
  ('INR', 0.012),
  ('BRL', 0.17),
  ('MXN', 0.055),
  ('KRW', 0.00072),
  ('SEK', 0.094),
  ('ZAR', 0.055)
on conflict (code) do nothing;

-- Ranks public collectors by estimated collection value: same "market
-- price if we have one, else the entered purchase price" rule used by
-- lib/valueSnapshot.js's estimateCollectionValue(), owned + non-digital
-- items only. `total_value` (what's actually displayed) stays in each
-- collector's own profile currency — only the ranking itself
-- (`total_value_usd`, via currency_rates_to_usd above) is converted, so
-- a collector whose currency isn't in the rate table yet still shows up
-- (coalesce to a 1:1 fallback) rather than silently vanishing from the
-- board.
create or replace view leaderboard_most_valuable
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  p.currency,
  round(sum(coalesce(g.market_price, g.price))::numeric, 2) as total_value,
  count(g.id) filter (where coalesce(g.market_price, g.price) is not null) as priced_count,
  round((sum(coalesce(g.market_price, g.price)) * coalesce(r.rate_to_usd, 1))::numeric, 2) as total_value_usd
from profiles p
join games g on g.user_id = p.id
left join currency_rates_to_usd r on r.code = p.currency
where p.is_public = true
  and g.ownership = 'owned'
  and g.copy_type is distinct from 'digital'
group by p.id, p.username, p.display_name, p.avatar_url, p.currency, r.rate_to_usd
having sum(coalesce(g.market_price, g.price)) is not null
order by total_value_usd desc
limit 50;

-- A smaller, more personal "who's ahead" than the site-wide rankings —
-- ranks by trophy count, but only among people the *querying user*
-- follows. Unlike the other leaderboard views, this one isn't the same
-- for everyone: it's scoped inline via `auth.uid()`, which Postgres
-- re-evaluates per query using the requester's session, not baked in
-- at view-creation time. A signed-out visitor (auth.uid() is null)
-- just gets an empty result — no separate code path needed for that.
-- left join (not join) on purpose: someone you follow with zero
-- trophies should still show up at 0, not disappear — this is your
-- actual follow list, not a sparse global ranking.
create or replace view leaderboard_friends
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  count(ua.key) as trophy_count,
  count(ua.key) filter (where ad.tier = 'platinum') as platinum_count
from profiles p
join follows f on f.following_id = p.id and f.follower_id = auth.uid()
left join user_achievements ua on ua.user_id = p.id
left join achievement_defs ad on ad.key = ua.key
where p.is_public = true
group by p.id, p.username, p.display_name, p.avatar_url
order by trophy_count desc, platinum_count desc
limit 50;

-- Friends-scoped versions of the other 4 rankings, same auth.uid()-scoping
-- trick as leaderboard_friends above. Unlike leaderboard_friends (trophies),
-- these use a left join to games so a followed collector with nothing
-- added yet still shows at 0 for "biggest" — but most_valuable stays an
-- inner join + having-not-null (like its global counterpart), since a $0
-- "value" for someone with no priced items isn't a meaningful ranking.
create or replace view leaderboard_friends_biggest
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  count(g.id) as game_count
from profiles p
join follows f on f.following_id = p.id and f.follower_id = auth.uid()
left join games g on g.user_id = p.id
where p.is_public = true
group by p.id, p.username, p.display_name, p.avatar_url
order by game_count desc
limit 50;

create or replace view leaderboard_friends_most_valuable
  with (security_invoker = true) as
select
  p.id as user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  p.currency,
  round(sum(coalesce(g.market_price, g.price))::numeric, 2) as total_value,
  count(g.id) filter (where coalesce(g.market_price, g.price) is not null) as priced_count,
  round((sum(coalesce(g.market_price, g.price)) * coalesce(r.rate_to_usd, 1))::numeric, 2) as total_value_usd
from profiles p
join follows f on f.following_id = p.id and f.follower_id = auth.uid()
join games g on g.user_id = p.id
left join currency_rates_to_usd r on r.code = p.currency
where p.is_public = true
  and g.ownership = 'owned'
  and g.copy_type is distinct from 'digital'
group by p.id, p.username, p.display_name, p.avatar_url, p.currency, r.rate_to_usd
having sum(coalesce(g.market_price, g.price)) is not null
order by total_value_usd desc
limit 50;

create or replace view leaderboard_friends_most_owned
  with (security_invoker = true) as
select
  lower(g.title) as title_key,
  (array_agg(g.title order by g.created_at))[1] as title,
  count(*) as owner_count,
  (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover
from games g
join profiles p on p.id = g.user_id
join follows f on f.following_id = p.id and f.follower_id = auth.uid()
where g.ownership = 'owned' and p.is_public = true
group by lower(g.title)
order by owner_count desc
limit 50;

create or replace view leaderboard_friends_trending
  with (security_invoker = true) as
select
  lower(g.title) as title_key,
  (array_agg(g.title order by g.created_at desc))[1] as title,
  count(*) as recent_adds,
  (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover
from games g
join profiles p on p.id = g.user_id
join follows f on f.following_id = p.id and f.follower_id = auth.uid()
where p.is_public = true and g.created_at > now() - interval '14 days'
group by lower(g.title)
order by recent_adds desc
limit 50;

-- Make sure the API roles can read the leaderboard views
grant select on leaderboard_most_owned to anon, authenticated;
grant select on leaderboard_biggest_collections to anon, authenticated;
grant select on leaderboard_trending to anon, authenticated;
grant select on leaderboard_trophies to anon, authenticated;
grant select on leaderboard_most_valuable to anon, authenticated;
grant select on leaderboard_friends to anon, authenticated;
grant select on leaderboard_friends_biggest to anon, authenticated;
grant select on leaderboard_friends_most_valuable to anon, authenticated;
grant select on leaderboard_friends_most_owned to anon, authenticated;
grant select on leaderboard_friends_trending to anon, authenticated;

-- ------------------------------------------------------------
-- public_lists: powers the /lists directory (see ROADMAP.md's
-- competitor-pass note — Backloggd and Grouvee both make "browse public
-- lists" a real discovery surface, and Shelf Life's custom_lists already
-- existed but were only ever visible on their owner's own profile).
-- Non-empty public lists only, via the inner joins below — nothing
-- useful to browse in an empty one. security_invoker = true, and the
-- explicit p.is_public = true filter is kept even though custom_lists'
-- own RLS already enforces it, matching every leaderboard view above
-- (defense in depth) — this never touches a `games` row for anyone but
-- a confirmed-public list owner, so it's safe from the wishlist-RLS
-- carve-out ROADMAP.md flags elsewhere.
-- ------------------------------------------------------------
create or replace view public_lists
  with (security_invoker = true) as
select
  l.id,
  l.name,
  l.user_id,
  p.username,
  p.display_name,
  p.avatar_url,
  l.created_at,
  count(cli.game_id) as item_count,
  (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1] as cover
from custom_lists l
join profiles p on p.id = l.user_id
join custom_list_items cli on cli.list_id = l.id
join games g on g.id = cli.game_id
where p.is_public = true
group by l.id, l.name, l.user_id, p.username, p.display_name, p.avatar_url, l.created_at
order by count(cli.game_id) desc, l.created_at desc
limit 200;

grant select on public_lists to anon, authenticated;

-- ------------------------------------------------------------
-- recommend_collectors: "Collectors you might like" on the dashboard —
-- the same shared-high-rating signal recommend_games already uses to
-- recommend items, turned around to recommend people instead (see
-- ROADMAP.md's competitor-pass note). Excludes the caller, anyone
-- already followed, and non-public profiles. Deliberately NOT security
-- definer, same reasoning as recommend_games — only ever sees what the
-- calling user's own RLS already permits (their own ratings, plus
-- anyone else's if that profile is public).
-- ------------------------------------------------------------
create or replace function recommend_collectors(p_user_id uuid, p_limit int default 6)
returns table (
  user_id uuid,
  username text,
  display_name text,
  avatar_url text,
  shared_count bigint
)
language sql
stable
set search_path = public
as $$
  with my_liked as (
    select distinct lower(title) as title_key
    from games
    where user_id = p_user_id and rating >= 4
  )
  select
    g.user_id,
    p.username,
    p.display_name,
    p.avatar_url,
    count(distinct lower(g.title)) as shared_count
  from games g
  join profiles p on p.id = g.user_id
  where g.user_id <> p_user_id
    and p.is_public = true
    and g.rating >= 4
    and lower(g.title) in (select title_key from my_liked)
    and not exists (
      select 1 from follows f
      where f.follower_id = p_user_id and f.following_id = g.user_id
    )
  group by g.user_id, p.username, p.display_name, p.avatar_url
  order by shared_count desc
  limit greatest(p_limit, 0);
$$;

grant execute on function recommend_collectors(uuid, int) to authenticated;

-- ------------------------------------------------------------
-- find_wantlist_matches: "Wishlist matches" on the dashboard — closes
-- ROADMAP.md's "Wantlist matching / trading" ("surface when someone you
-- follow has something on your wishlist, or a duplicate they might
-- trade"). Both signals fold into one query: for each of the caller's
-- own wishlist items, find public collectors they follow who own it,
-- with a count of how many copies — 2+ is the "maybe a spare" signal,
-- same tile rather than a second feature. See
-- wantlist-matches-migration.sql for the standalone version used when
-- updating an existing project. Deliberately NOT security definer, same
-- reasoning as recommend_games/recommend_collectors above — only ever
-- sees what the calling user's own RLS already permits (their own
-- wishlist, plus a followed profile's owned items if that profile is
-- public); the explicit `p.is_public = true` below is belt-and-suspenders
-- on top of that RLS backstop.
-- ------------------------------------------------------------
create or replace function find_wantlist_matches(p_user_id uuid, p_limit int default 30)
returns table (
  wishlist_game_id uuid,
  title text,
  item_type text,
  cover text,
  owner_user_id uuid,
  owner_username text,
  owner_display_name text,
  owned_copies bigint
)
language sql
stable
set search_path = public
as $$
  select
    w.id as wishlist_game_id,
    w.title,
    w.item_type,
    coalesce(
      nullif(w.cover, ''),
      (array_agg(g.cover) filter (where g.cover is not null and g.cover <> ''))[1]
    ) as cover,
    g.user_id as owner_user_id,
    p.username as owner_username,
    p.display_name as owner_display_name,
    count(g.id) as owned_copies
  from games w
  join follows f on f.follower_id = p_user_id
  join games g
    on g.user_id = f.following_id
    and g.item_type = w.item_type
    and lower(g.title) = lower(w.title)
    and g.ownership = 'owned'
  join profiles p on p.id = g.user_id and p.is_public = true
  where w.user_id = p_user_id
    and w.ownership = 'wishlist'
  group by w.id, w.title, w.item_type, w.cover, g.user_id, p.username, p.display_name
  order by w.title
  limit greatest(p_limit, 0);
$$;

grant execute on function find_wantlist_matches(uuid, int) to authenticated;

-- ============================================================
-- Feedback / "contact us", newsletter opt-in, condition photos
-- (folded into the master schema so fresh installs get them too —
-- see feedback-migration.sql, newsletter-optin-migration.sql, and
-- condition-photos-migration.sql for the standalone versions used
-- when updating an existing project instead of starting fresh)
-- ============================================================

-- Opted in by default for new accounts, with an opt-out toggle in
-- Profile Settings (existing accounts keep whatever they'd already
-- chosen — this only changes what a brand-new signup starts with, it's
-- never retroactively applied to anyone). See
-- newsletter-optin-default-migration.sql.
alter table public.profiles
  add column if not exists newsletter_opt_in boolean not null default true;

alter table public.games
  add column if not exists condition_photos text[] not null default '{}'::text[];

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  email text,
  type text not null default 'suggestion' check (type in ('bug','issue','suggestion')),
  message text not null check (char_length(message) >= 1 and char_length(message) <= 2000),
  page_url text,
  status text not null default 'new' check (status in ('new','read','resolved')),
  created_at timestamptz not null default now()
);

alter table public.feedback enable row level security;

create policy "Anyone can submit feedback" on public.feedback
  for insert
  with check (true);

-- ============================================================
-- Passkey (WebAuthn / Face ID / Touch ID) sign-in
-- (see passkey-migration.sql for the standalone version used when
-- updating an existing project)
-- ============================================================

create table if not exists public.passkey_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0,
  transports text[],
  device_type text,
  backed_up boolean not null default false,
  nickname text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists passkey_credentials_user_id_idx on public.passkey_credentials(user_id);

alter table public.passkey_credentials enable row level security;

create policy "Users can view their own passkeys"
  on public.passkey_credentials for select
  using ((select auth.uid()) = user_id);

create policy "Users can delete their own passkeys"
  on public.passkey_credentials for delete
  using ((select auth.uid()) = user_id);

-- ============================================================
-- WebAuthn rate limiting
-- (see webauthn-rate-limit-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

create table if not exists webauthn_rate_limit_events (
  id bigint generated always as identity primary key,
  identifier text not null,
  created_at timestamptz not null default now()
);

create index if not exists webauthn_rate_limit_events_identifier_idx
  on webauthn_rate_limit_events (identifier, created_at desc);

alter table webauthn_rate_limit_events enable row level security;
-- No policies at all — only ever touched by the service-role client
-- (lib/supabaseAdmin.js), same reasoning as passkey_credentials above.
revoke all on webauthn_rate_limit_events from anon, authenticated;

-- ============================================================
-- Feedback rate limiting
-- (see feedback-rate-limit-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

create table if not exists feedback_rate_limit_events (
  id bigint generated always as identity primary key,
  identifier text not null,
  created_at timestamptz not null default now()
);

create index if not exists feedback_rate_limit_events_identifier_idx
  on feedback_rate_limit_events (identifier, created_at desc);

alter table feedback_rate_limit_events enable row level security;
-- No policies at all — only ever touched by the service-role client
-- (lib/supabaseAdmin.js), same reasoning as webauthn_rate_limit_events above.
revoke all on feedback_rate_limit_events from anon, authenticated;

-- ============================================================
-- Reports (moderation)
-- (see report-migration.sql for the standalone version used when
-- updating an existing project)
-- ============================================================

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles(id) on delete cascade,
  target_type text not null check (target_type in ('comment', 'profile')),
  -- No foreign key here on purpose — target_id points at either
  -- comments(id) or profiles(id) depending on target_type, and the
  -- target can legitimately be deleted after a report's filed without
  -- the report itself needing to disappear too.
  target_id uuid not null,
  reason text check (char_length(reason) <= 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'actioned')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists reports_status_idx on reports (status, created_at desc);

alter table reports enable row level security;

create policy "Signed-in users can file a report as themselves"
  on reports for insert
  to authenticated
  with check (reporter_id = (select auth.uid()));

revoke all on reports from anon, authenticated;
grant insert on reports to authenticated;

create or replace function enforce_report_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent_count int;
begin
  select count(*) into v_recent_count
  from reports
  where reporter_id = new.reporter_id
    and created_at > now() - interval '5 minutes';

  if v_recent_count >= 5 then
    raise exception 'rate_limited: too many reports — slow down and try again in a few minutes';
  end if;

  return new;
end;
$$;

drop trigger if exists reports_rate_limit on reports;
create trigger reports_rate_limit
  before insert on reports
  for each row execute function enforce_report_rate_limit();

-- ============================================================
-- Cron heartbeat
-- (see cron-heartbeat-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

create table if not exists cron_runs (
  job_name text primary key,
  last_run_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_status text not null default 'unknown' check (last_status in ('success', 'error', 'unknown')),
  updated_at timestamptz not null default now()
);

alter table cron_runs enable row level security;
-- No policies at all — only ever touched by the service-role client
-- (lib/cronHeartbeat.js), same reasoning as feedback_rate_limit_events above.
revoke all on cron_runs from anon, authenticated;

-- ============================================================
-- Per-category notification mute
-- (see notification-mute-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Which of notifications.type's values this profile doesn't want to
-- receive — filtered out at read time by NotificationBell.jsx (both the
-- unread count and the dropdown list), not at insert time, so muting is
-- retroactive-free (existing rows are never deleted, just no longer
-- surfaced) and every existing notification insert call site (follow,
-- comment, trophy, reaction, price_drop) needed zero changes. Empty
-- array — the default — means every type is delivered, same as before
-- this column existed.
alter table public.profiles
  add column if not exists muted_notification_types text[] not null default '{}'::text[];

-- ============================================================
-- Gift list (wishlist) sharing independent of full-profile privacy
-- (see wishlist-public-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Lets someone share app/u/[username]/wishlist without making their
-- whole profile/collection public via profiles.is_public — see
-- ROADMAP.md "Gift list link can't be shared without making the whole
-- profile public." Defaults to false, so nobody's existing privacy
-- changes just because this column now exists.
alter table public.profiles
  add column if not exists wishlist_public boolean not null default false;

-- The column above is necessary but not sufficient on its own: games
-- select access is actually enforced by the policy below, not by
-- anything in app code, so a viewer who isn't the owner still couldn't
-- see a shared gift list's items without this. Widens the existing
-- policy with a third, narrower clause — readable if the *item itself*
-- is a wishlist row and the owning profile has wishlist_public set,
-- regardless of is_public. The first two clauses (owner, or the whole
-- profile is public) are unchanged.
alter policy "Games readable if profile is public or owner"
  on public.games
  using (
    user_id = (select auth.uid())
    or exists (select 1 from profiles p where p.id = games.user_id and p.is_public = true)
    or (
      games.ownership = 'wishlist'
      and exists (select 1 from profiles p where p.id = games.user_id and p.wishlist_public = true)
    )
  );

-- ============================================================
-- "What do you collect?" preferences
-- (see collection-types-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Which of the item types this collector actually collects — see
-- ROADMAP.md/CHANGELOG.md and components/CollectingPrompt.jsx. Everything
-- else hides from the Add Item type list, Quick add (search)'s item type
-- picker, and the dashboard Filters "type" dropdown, reachable again
-- anytime from Settings > Collecting. Defaults to every type enabled, so
-- an existing account sees zero behavior change until it (or its owner)
-- actually goes through the prompt or narrows things down by hand.
-- types_onboarded_at stays null until the prompt is answered (or
-- explicitly skipped) — that's what gates whether CollectingPrompt shows
-- on the next dashboard visit; skipping still sets it, just without
-- narrowing enabled_item_types down from the all-enabled default.
--
-- This default array is cosmetic for any account that already exists
-- (app/dashboard/DashboardClient.jsx falls back to the full CATEGORY_ORDER
-- list in code whenever enabled_item_types is null/empty, so a brand-new
-- type showing up here doesn't silently narrow anyone's existing
-- selection) — but it had still drifted from the CHECK constraint above:
-- 'lego' was missing here too. Fixed alongside adding 'manga', then again
-- alongside adding 'board_game', then 'action_figure' (both Dec 2026).
alter table public.profiles
  add column if not exists enabled_item_types text[] not null default array[
    'game', 'comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga', 'board_game', 'action_figure'
  ]::text[],
  add column if not exists types_onboarded_at timestamptz;

-- ============================================================
-- Opt-in monthly email data backup
-- (see email-backup-migration.sql for the standalone version used when
-- updating an existing project)
-- ============================================================

-- Whether to email this account a monthly backup (the same CSV + JSON
-- "Export CSV"/"Download my data" already produce on demand) — see
-- ROADMAP.md "Opt-in automatic backup of exports" and
-- app/api/cron/email-data-backup. Defaults to false: this sends an actual
-- email with attachments once a month, so it's opt-in rather than
-- something every existing account suddenly starts receiving.
alter table public.profiles
  add column if not exists email_backup_enabled boolean not null default false;

-- ============================================================
-- Pokémon master-set variant cache
-- (see master-set-cache-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Precomputed, real per-card TCGdex variant data for a Pokémon set —
-- closes ROADMAP.md's "Pokémon master sets: show variants you don't own
-- yet." See lib/tcgdexSetLookup.js's module comment for the full
-- reasoning: fetching full detail for every card in a 100-250+ card set
-- on every live "See master set" click isn't viable (Vercel timeout risk,
-- bad-citizen load on a free community API), so a background cron
-- (app/api/cron/refresh-master-sets) pre-fetches it instead, only for
-- sets someone here has actually logged a trading card from. `entries` is
-- a plain { [tcgdexCardId]: { variants: {...} } } object — just the
-- variants flag object each card needs, not the full TCGdex card detail,
-- to keep the row small. Same reasoning as cron_runs above for no RLS
-- policies at all: only ever touched by the service-role client (the
-- refresh cron writes it, /api/pokemon-master-set reads it) — public
-- TCGdex catalog data, not user data, but still no reason to expose it
-- to anon/authenticated directly.
create table if not exists master_set_cache (
  set_id text primary key,
  set_name text not null,
  entries jsonb not null,
  refreshed_at timestamptz not null default now()
);

alter table master_set_cache enable row level security;
revoke all on master_set_cache from anon, authenticated;

-- ============================================================
-- Opt-in weekly activity digest
-- (see activity-digest-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Whether to email this account a weekly digest (your own week's
-- adds/completions/ratings/trophies, plus a summary of what the public
-- collectors you follow have been up to) — see ROADMAP.md "Notification
-- digest emails" and app/api/cron/email-activity-digest. Defaults to
-- false, same reasoning as email_backup_enabled above: this sends an
-- actual weekly email, so it's opt-in rather than something every
-- existing account suddenly starts receiving.
alter table public.profiles
  add column if not exists email_activity_digest_enabled boolean not null default false;

-- ============================================================
-- Public read-only API / personal access tokens
-- (see api-tokens-migration.sql for the standalone version used when
-- updating an existing project)
-- ============================================================

-- ROADMAP.md "Public read-only API / personal access tokens" — lets a
-- collector generate an API key scoped to just their own data, so a
-- spreadsheet, personal dashboard, or script can pull their collection
-- directly instead of exporting a CSV by hand. See lib/apiTokens.js /
-- lib/apiAuth.js / app/api/v1/*.
--
-- Only a sha256 hash of the actual token is ever stored — the raw token
-- (sl_live_<48 hex chars>, see lib/apiTokens.js) is generated server-side
-- in app/api/tokens/route.js and shown to the owner exactly once at
-- creation time, the same "you won't see this again" pattern any real
-- API-key product uses, so a leaked database dump alone can never be
-- used to authenticate as someone's token. token_prefix (the token's
-- first several characters) is stored in the clear purely so the owner
-- can tell their tokens apart in the list UI without ever re-deriving
-- the full value.
create table if not exists api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  token_hash text not null unique,
  token_prefix text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists api_tokens_user_id_idx on api_tokens (user_id);

alter table api_tokens enable row level security;

create policy "Users can view their own tokens"
  on api_tokens for select
  using (user_id = (select auth.uid()));

create policy "Users can create their own tokens"
  on api_tokens for insert
  with check (user_id = (select auth.uid()));

create policy "Users can delete their own tokens"
  on api_tokens for delete
  using (user_id = (select auth.uid()));

-- Deliberately no update policy for normal users — see
-- api-tokens-migration.sql; the only writer of last_used_at is the
-- service-role client in lib/apiAuth.js.

create table if not exists api_rate_limit_events (
  id bigint generated always as identity primary key,
  identifier text not null,
  created_at timestamptz not null default now()
);

create index if not exists api_rate_limit_events_identifier_idx
  on api_rate_limit_events (identifier, created_at desc);

alter table api_rate_limit_events enable row level security;
revoke all on api_rate_limit_events from anon, authenticated;

-- ============================================================
-- Per-item reviews (separate from personal rating)
-- (see item-reviews-migration.sql for the standalone version used when
-- updating an existing project)
-- ============================================================

create table if not exists item_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  item_type text not null,
  title text not null,
  rating numeric(2,1) not null check (rating >= 0.5 and rating <= 5 and mod(rating * 10, 5) = 0),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists item_reviews_item_idx on item_reviews (item_type, lower(title));
create unique index if not exists item_reviews_user_item_uidx on item_reviews (user_id, item_type, lower(title));

alter table item_reviews enable row level security;

create policy "Reviews readable if reviewer is public or the viewer's own"
  on item_reviews for select
  using (
    user_id = (select auth.uid())
    or exists (select 1 from profiles p where p.id = item_reviews.user_id and p.is_public = true)
  );

create policy "Only owners of the item can review it"
  on item_reviews for insert
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from games g
      where g.user_id = (select auth.uid())
        and g.item_type = item_reviews.item_type
        and lower(g.title) = lower(item_reviews.title)
        and g.ownership = 'owned'
    )
  );

create policy "Reviewers can edit their own review"
  on item_reviews for update
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Reviewers can delete their own review"
  on item_reviews for delete
  using (user_id = (select auth.uid()));

drop trigger if exists item_reviews_set_updated_at on item_reviews;
create trigger item_reviews_set_updated_at
  before update on item_reviews
  for each row execute function set_updated_at();

create or replace function enforce_review_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent_count int;
begin
  select count(*) into v_recent_count
  from item_reviews
  where user_id = new.user_id
    and created_at > now() - interval '5 minutes';

  if v_recent_count >= 5 then
    raise exception 'rate_limited: too many reviews — slow down and try again in a few minutes';
  end if;

  return new;
end;
$$;

drop trigger if exists item_reviews_rate_limit on item_reviews;
create trigger item_reviews_rate_limit
  before insert on item_reviews
  for each row execute function enforce_review_rate_limit();

-- ============================================================
-- Upcoming Releases cache
-- (see upcoming-releases-migration.sql for the standalone version used
-- when updating an existing project)
-- ============================================================

-- Precomputed upcoming (not-yet-released) entries for a game
-- franchise/collection or comic series someone here actually owns an
-- item from — closes ROADMAP.md's "Pull list / upcoming-release calendar
-- with spend forecasting." Same reasoning as master_set_cache above:
-- resolving a franchise's/series's upcoming releases from IGDB/Comic
-- Vine on every live page load doesn't scale (2 external API calls per
-- distinct series, per viewer, per visit), so a background cron
-- (app/api/cron/refresh-upcoming-releases) pre-fetches it instead, once
-- per distinct series across all users, on the shared cron schedule.
-- `series_key` is the same "game:"/"comic:"-prefixed normalized key
-- lib/upcomingReleases.js's buildSeriesKey() produces, but built from the
-- *resolved* franchise/series name the cron gets back from IGDB/Comic
-- Vine (e.g. owning "Super Mario Land" resolves to the "Mario" franchise,
-- cached as `game:mario`), not from whatever title the owner actually
-- typed in — see upcoming_release_aliases just below for why a lookup
-- here does need a second step after all (a real bug this fixed, Sep
-- 2026 — see CHANGELOG.md). `entries` is a plain array of
-- { id, name/title, cover, releaseDate, ... } objects shaped by
-- lib/igdbSearch.js's getFranchiseGames() / lib/comicVineSeriesLookup.js's
-- getUpcomingComicIssues() — see lib/upcomingReleases.js's
-- flattenUpcomingEntries for how a viewer's page reads this back out
-- (and why a stale past-dated entry left in here by a missed refresh
-- still can't leak into the calendar). No RLS policies, same reasoning as
-- master_set_cache and cron_runs: only ever touched by the service-role
-- client (the refresh cron writes it, app/dashboard/upcoming-releases
-- reads it) — public catalog data, not user data, but still no reason
-- to expose it to anon/authenticated directly.
create table if not exists upcoming_release_cache (
  series_key text primary key,
  item_type text not null check (item_type in ('game', 'comic', 'trading_card')),
  series_name text not null,
  entries jsonb not null default '[]',
  refreshed_at timestamptz not null default now()
);

alter table upcoming_release_cache enable row level security;
revoke all on upcoming_release_cache from anon, authenticated;

-- Maps a raw, as-typed title/series key (what a signed-in user's own
-- item is actually stored as, e.g. `game:super mario land`) to the
-- resolved cache row it belongs to (`game:mario`) — see the long comment
-- on upcoming_release_cache above for the bug this exists to fix. The
-- cron populates a row here every time it successfully resolves a title,
-- and both the cron's own freshness check and
-- app/dashboard/upcoming-releases/page.js's read now go through this
-- table first instead of assuming a raw title's key already equals its
-- resolved franchise's key. Same "server-only, no RLS policies needed
-- beyond enabling it and revoking direct grants" reasoning as
-- upcoming_release_cache.
create table if not exists upcoming_release_aliases (
  raw_key text primary key,
  resolved_key text not null,
  updated_at timestamptz not null default now()
);

alter table upcoming_release_aliases enable row level security;
revoke all on upcoming_release_aliases from anon, authenticated;
