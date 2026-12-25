import { describe, it, expect } from 'vitest';
import {
  bulkPlatformEligibleIds,
  bulkPriorityTargetIds,
  parseBulkPriorityValue,
  nextTagsForItem,
  bulkAddToListTargetIds,
  bulkRemoveFromListTargetIds,
  bulkDeletePhotoUrls,
} from './bulkActionHelpers.js';

function item(overrides = {}) {
  return { id: 'id', item_type: 'game', ownership: 'owned', condition_photos: [], ...overrides };
}

describe('bulkPlatformEligibleIds', () => {
  it('includes only games, even when other selected items are caught up in the same selection', () => {
    const games = [
      item({ id: 'g1', item_type: 'game' }),
      item({ id: 'c1', item_type: 'console' }),
      item({ id: 'cm1', item_type: 'comic' }),
    ];
    const result = bulkPlatformEligibleIds(games, new Set(['g1', 'c1', 'cm1']));
    expect(result).toEqual(['g1']);
  });

  // Regression test: console used to be (wrongly) included here until a
  // real dead-write bug was found and fixed (Sept 2026, see this file's
  // own comment above bulkPlatformEligibleIds).
  it('excludes console specifically, not just non-games in general', () => {
    const games = [item({ id: 'c1', item_type: 'console' })];
    expect(bulkPlatformEligibleIds(games, new Set(['c1']))).toEqual([]);
  });

  it('ignores items not in the selection at all', () => {
    const games = [item({ id: 'g1', item_type: 'game' }), item({ id: 'g2', item_type: 'game' })];
    expect(bulkPlatformEligibleIds(games, new Set(['g1']))).toEqual(['g1']);
  });
});

describe('bulkPriorityTargetIds', () => {
  it('includes only wishlist items', () => {
    const games = [
      item({ id: 'w1', ownership: 'wishlist' }),
      item({ id: 'o1', ownership: 'owned' }),
      item({ id: 's1', ownership: 'sold' }),
    ];
    const result = bulkPriorityTargetIds(games, new Set(['w1', 'o1', 's1']));
    expect(result).toEqual(['w1']);
  });
});

describe('parseBulkPriorityValue', () => {
  it('treats an empty string as clearing the priority (null), not NaN', () => {
    expect(parseBulkPriorityValue('')).toBeNull();
  });

  it('parses a real priority value as an integer', () => {
    expect(parseBulkPriorityValue('2')).toBe(2);
  });
});

describe('nextTagsForItem', () => {
  it('appends a new tag to an item with existing tags', () => {
    expect(nextTagsForItem(['retro'], 'mint')).toEqual(['retro', 'mint']);
  });

  it('treats a missing tags array as empty rather than throwing', () => {
    expect(nextTagsForItem(undefined, 'mint')).toEqual(['mint']);
  });

  it('returns null (skip) when the item already has that tag', () => {
    expect(nextTagsForItem(['mint', 'retro'], 'mint')).toBeNull();
  });
});

describe('bulkAddToListTargetIds / bulkRemoveFromListTargetIds', () => {
  it('add: skips items already on the list', () => {
    const result = bulkAddToListTargetIds(new Set(['a', 'b', 'c']), new Set(['b']));
    expect(result.sort()).toEqual(['a', 'c']);
  });

  it('remove: only targets items actually on the list', () => {
    const result = bulkRemoveFromListTargetIds(new Set(['a', 'b', 'c']), new Set(['b', 'c']));
    expect(result.sort()).toEqual(['b', 'c']);
  });
});

describe('bulkDeletePhotoUrls', () => {
  it('gathers condition photos across every selected item into one flat list', () => {
    const games = [
      item({ id: 'g1', condition_photos: ['a.jpg', 'b.jpg'] }),
      item({ id: 'g2', condition_photos: ['c.jpg'] }),
      item({ id: 'g3', condition_photos: [] }),
    ];
    const result = bulkDeletePhotoUrls(games, new Set(['g1', 'g2', 'g3']));
    expect(result).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
  });

  it('treats a missing condition_photos as empty rather than throwing', () => {
    const games = [{ id: 'g1' }];
    expect(bulkDeletePhotoUrls(games, new Set(['g1']))).toEqual([]);
  });

  it('only gathers photos from items actually selected', () => {
    const games = [item({ id: 'g1', condition_photos: ['a.jpg'] }), item({ id: 'g2', condition_photos: ['b.jpg'] })];
    expect(bulkDeletePhotoUrls(games, new Set(['g1']))).toEqual(['a.jpg']);
  });
});
