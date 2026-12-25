// Pure helper functions for the dashboard's remaining bulk actions in
// app/dashboard/DashboardClient.jsx (Dec 2026, continuing ROADMAP.md item
// 15, after lib/buildGameSavePayload.js and
// lib/bulkOwnershipClearFields.js) — the "which items does this bulk
// action actually apply to, and what does it do to them" decisions,
// pulled out so they're unit-tested instead of only exercised by hand
// through the bulk toolbar.

// handleBulkPlatform: only games have a platforms field. `console` used
// to be included here too ("games/consoles use platforms in practice")
// until an audit (Sept 2026) found nothing ever actually reads a
// console's platforms field, and GameModal's own save handler
// unconditionally wipes it back to [] for every non-game type — so
// bulk-setting it on a console wrote a value nothing displayed, reported
// success, and then got silently erased next time that console was
// opened and saved. This function is the one place that eligibility
// rule lives now.
export function bulkPlatformEligibleIds(games, selectedIds) {
  return games.filter((g) => selectedIds.has(g.id) && g.item_type === 'game').map((g) => g.id);
}

// handleBulkPriority: gift priority is wishlist-only (same check
// constraint as the single-item form's "Gift priority" select), so an
// owned/sold item caught up in the same selection is silently skipped
// rather than erroring.
export function bulkPriorityTargetIds(games, selectedIds) {
  return games.filter((g) => selectedIds.has(g.id) && g.ownership === 'wishlist').map((g) => g.id);
}

// '' (the "Clear priority" option) means null, not NaN.
export function parseBulkPriorityValue(bulkPriority) {
  return bulkPriority === '' ? null : parseInt(bulkPriority, 10);
}

// handleBulkAddTag: each selected item keeps its own existing tags and
// just gets the new one appended — but only if it isn't already there.
// Returns null when there's nothing to do (already tagged), so the
// caller can skip writing that item at all rather than sending an
// identical update.
export function nextTagsForItem(existingTags, tag) {
  if ((existingTags || []).includes(tag)) return null;
  return [...(existingTags || []), tag];
}

// handleBulkAddToList / handleBulkRemoveFromList: selectedIds is every
// checked item on the dashboard; alreadyOnList/onList is the custom
// list's own current membership. Each bulk action only acts on the
// items where that would actually change something — adding skips what's
// already on the list, removing skips what's already off it — rather
// than erroring or no-op-writing on items already in the target state.
export function bulkAddToListTargetIds(selectedIds, alreadyOnList) {
  return [...selectedIds].filter((id) => !alreadyOnList.has(id));
}

export function bulkRemoveFromListTargetIds(selectedIds, onList) {
  return [...selectedIds].filter((id) => onList.has(id));
}

// handleBulkDelete: gathers every selected item's condition photos
// (Supabase Storage URLs) up front so they can all be removed in one
// batched call instead of one Storage request per item.
export function bulkDeletePhotoUrls(games, selectedIds) {
  return games.filter((g) => selectedIds.has(g.id)).flatMap((g) => g.condition_photos || []);
}
