/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageRepPace, repStatsFromStream, repVerdict, repWindows } from '../reps.ts';
import type { Stream } from '../streams.ts';
import { runXp } from '../xp.ts';

const w = { warmupMin: 1, runSec: 60, walkSec: 60, repeats: 3, cooldownMin: 1 };

/** 1 Hz stream: 2.5 m/s easy, 4 m/s in reps (= 4:10/km); optional 30 s standing stop. */
function simulate(stopAt?: number): Stream {
  const t: number[] = [];
  const d: number[] = [];
  let dist = 0;
  let moving = 0;
  for (let s = 0; s <= 60 + 3 * 120 + 60 + (stopAt != null ? 30 : 0); s++) {
    const stopped = stopAt != null && s > stopAt && s <= stopAt + 30;
    if (!stopped && s > 0) {
      moving++;
      const inRep = repWindows(w).some(([a, b]) => moving > a && moving <= b);
      dist += inRep ? 4 : 2.5;
    }
    t.push(s);
    d.push(dist);
  }
  return { t, d };
}

test('rep windows follow the structure', () => {
  assert.deepEqual(repWindows(w), [[60, 120], [180, 240], [300, 360]]);
});

test('per-rep distance and pace come only from inside each rep', () => {
  const reps = repStatsFromStream(simulate(), w);
  assert.equal(reps.length, 3);
  for (const r of reps) {
    assert.ok(Math.abs(r.distanceM - 240) < 5, `rep ${r.index} ${r.distanceM} m`);
    assert.ok(Math.abs(r.paceSecPerKm! - 250) < 5, `rep pace ${r.paceSecPerKm}`);
  }
  assert.ok(Math.abs(averageRepPace(reps)! - 250) < 5);
});

test('a stop mid-workout does not distort rep timing', () => {
  const reps = repStatsFromStream(simulate(150), w);
  assert.equal(reps.length, 3);
  for (const r of reps) assert.ok(Math.abs(r.paceSecPerKm! - 250) < 8, `rep ${r.index} ${r.paceSecPerKm}`);
});

test('a run cut short only reports finished reps', () => {
  const s = simulate();
  const cut = { t: s.t.slice(0, 200), d: s.d.slice(0, 200) };
  assert.equal(repStatsFromStream(cut, w).length, 1);
});

test('verdicts', () => {
  assert.equal(repVerdict(250, 250), 'on_target');
  assert.equal(repVerdict(235, 250), 'quick');
  assert.equal(repVerdict(270, 250), 'slow');
});

test('workout XP uses average rep pace against the target', () => {
  const target = { durationSec: 1800, repPaceTarget: 300 };
  const c = { planned: true, runType: 'intervals' as const, level: 'consistent' as const, baseline: { avgDurationSec: null, avgPaceSecPerKm: null } };
  const hit = runXp({ ...c, durationSec: 1800, distanceM: 5000, target: { ...target, repPace: 298 } });
  const slow = runXp({ ...c, durationSec: 1800, distanceM: 5000, target: { ...target, repPace: 340 } });
  assert.ok(hit.parts.some((p) => p.label === 'Reps on target pace'), JSON.stringify(hit.parts));
  assert.ok(slow.parts.some((p) => p.label === 'Reps slower than target'));
  assert.ok(hit.total > slow.total);
});
