-- Adds "Manga" as a new trackable item type — requested directly, ROADMAP.md
-- item 28 (Sept 2026). No new columns needed — reuses existing fields the
-- same way trading cards/Funko Pops/LEGO sets already do:
--   card_set    -> Series (e.g. One Piece, Berserk, Chainsaw Man)
--   card_number -> Volume # (e.g. #5) — entered per copy, since AniList's
--     free auto-fill (lib/mangaLookup.js) only has whole-series data, not
--     a per-volume database to pull this from.
--   writer      -> Author (the mangaka — Author is the label used here,
--     same convention Book/CD/DVD/VHS already share on this column)
--   publisher   -> Publisher (e.g. Viz Media, Kodansha, Yen Press)
--   condition, tags, cover, rating, ownership, price/market_price,
--   copy_type (Physical/Digital — digital manga is real and common,
--   unlike LEGO/Funko/VHS/consoles, so this is NOT forced to Physical),
--   etc. all already work the same as other types.
--
-- Same historical-record purpose as lego-migration.sql/funko-migration.sql
-- — run this against production once (via the Supabase SQL editor, or
-- mcp__Supabase__apply_migration) rather than a "run this yourself on your
-- own project" instruction like most of the *-migration.sql files in this
-- repo predate.
alter table games drop constraint if exists games_item_type_check;
alter table games add constraint games_item_type_check
  check (item_type in ('game', 'comic', 'trading_card', 'vinyl', 'book', 'dvd', 'vhs', 'cd', 'console', 'funko_pop', 'lego', 'manga'));
