-- Widens upcoming_release_cache's item_type CHECK constraint to allow
-- 'trading_card' alongside the existing 'game'/'comic' — ROADMAP.md item
-- 29's trading-card leg (Upcoming Magic sets, Dec 2026). Same pattern as
-- every other collectible-type migration in this project (see
-- action-figure-migration.sql, board-game-migration.sql, etc.), applied
-- to a cache table this time instead of the main `games` table.
alter table upcoming_release_cache drop constraint if exists upcoming_release_cache_item_type_check;
alter table upcoming_release_cache add constraint upcoming_release_cache_item_type_check
  check (item_type in ('game', 'comic', 'trading_card'));
