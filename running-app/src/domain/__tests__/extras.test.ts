/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitnessFromHistory, historySummary, levelHint, mergeImports } from '../history.ts';
import { createInitialState, importHistory, onboard } from '../engine.ts';
import { addDays } from '../dates.ts';
import { currentFiveK } from '../fitness.ts';
import type { ImportedRun } from '../types.ts';

const TODAY = '2026-03-01';
function hist(n: number, paceSec = 330, km = 6): ImportedRun[] {
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(TODAY, -i * 3 - 1);
    return { id: `h${i}`, source: 'apple_health', externalId: `x${i}`, date, startedAt: Date.parse(date) + 8 * 3600e3, durationSec: km * paceSec, distanceM: km * 1000, title: 'Running' };
  });
}

test('imports dedupe by id, by overlap with recorded runs, and skip tiny entries', () => {
  const s = onboard(createInitialState(TODAY), { level: 'consistent', frequency: null, goal: 'habit', issues: [], includeQuality: false }, TODAY);
  const runs = hist(5);
  const withRecorded = { ...s, activities: [{ id: 'mine', date: runs[0].date, startedAt: runs[0].startedAt + 60_000, endedAt: 0, kind: 'run' as const, title: 'x', durationSec: 1800, xpEarned: 50, completion: 1 }] };
  const m = mergeImports(withRecorded, [...runs, { ...runs[1] }, { ...runs[2], externalId: 'short', startedAt: 1, durationSec: 60 }]);
  assert.equal(m.added, 4, 'one overlaps a Steady run, one duplicate, one too short');
  assert.equal(mergeImports({ ...withRecorded, importedRuns: m.runs }, runs).added, 0);
});

test('history sets fitness when there is none, never awards XP, and hints at level', () => {
  let s = onboard(createInitialState(TODAY), { level: 'consistent', frequency: null, goal: 'habit', issues: [], includeQuality: false }, TODAY);
  assert.equal(currentFiveK(s), null);
  const r = importHistory(s, hist(10, 330, 6), TODAY);
  s = r.state;
  assert.equal(r.added, 10);
  // 6 km training runs at 5:30/km ≈ a 23:00 5K once adjusted for training effort.
  assert.ok(currentFiveK(s)! > 1320 && currentFiveK(s)! < 1450, `history 5K ${currentFiveK(s)}`);
  assert.equal(s.rank.seasonXp, 0, 'no XP from imports');
  assert.equal(Object.keys(s.badges).length, 0, 'no badges from imports');
  assert.ok(r.events.some((e) => e.type === 'history_imported' && e.count === 10));
  assert.equal(fitnessFromHistory(hist(1), TODAY), null, 'needs at least 2 runs');
  assert.match(levelHint(historySummary(hist(20), TODAY), 'new')!, /Returning/);
  // New runners: imports never set paces.
  const n = importHistory(onboard(createInitialState(TODAY), { level: 'new', frequency: 0, goal: 'habit', issues: [], includeQuality: false }, TODAY), hist(10), TODAY).state;
  assert.equal(currentFiveK(n), null);
});
