-- Adds "Board Game" as a new trackable item type — ROADMAP.md item 22
-- (Dec 2026). Reuses existing fields the same way trading cards/Funko
-- Pops/LEGO sets/manga already do:
--   writer      -> Designer (e.g. Klaus Teuber)
--   publisher   -> Publisher (e.g. Catan Studio, Hasbro, Days of Wonder)
--   format      -> a base-game/exclusive-edition distinction (e.g.
--     "Kickstarter Exclusive"), same column vinyl/books/DVDs/consoles
--     already share
--   edition     -> e.g. "5th Edition"
--   condition, tags, cover, rating, ownership, price/market_price, etc.
--   all already work the same as other types. copy_type is forced to
--   Physical (see lib/buildGameSavePayload.js) — no digital-board-game
--   collecting concept in this app, same reasoning as console/Funko/
--   VHS/LEGO.
--
-- Two genuinely new columns this type needs that no existing type has a
-- field for: player count and play time. Both free text (not integers) —
-- a real box usually says "3-4 players" or "60-90 min", a range rather
-- than a single number, and this app has no sorting/filtering UI that
-- would benefit from a stricter numeric type today.
--
-- Checked before building this: BoardGameGeek's XML API, the one real
-- free collector database for board games, now requires registering an
-- application and waiting on BGG's own approval before any request can
-- even be authorized (confirmed live — a direct request returned
-- "Unauthorized," and BGG's own current API terms page, dated 2025-07-02,
-- confirms registration + an application Bearer token are required). So
-- this type ships manual-entry only for now, same shape as Funko Pops —
-- see ROADMAP.md item 22 for the registration steps if title-search
-- auto-fill is wanted later.
--
-- Same historical-record purpose as manga-migration.sql/lego-migration.sql
-- — run this against production once (via the Supabase SQL editor, or
-- mcp__Supabase__apply_migration) rather than a "run this yourself on your
-- own project" instruction like most of the *-migration.sql files in this
-- repo predate.
alter table games add column if not exists player_count text not null default '';
alter table games add column if not exists play_time text not null default '';

alter table games drop constraint if exists games_item_type_check;
alter table games add constraint games_item_type_check
  check (item_type in ('game', 'comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga', 'board_game'));
