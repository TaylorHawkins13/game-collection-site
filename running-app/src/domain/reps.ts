/**
 * Per-rep timing for structured workouts (tempo / intervals / hills), from a
 * synced run's stream. Rep windows come from the workout structure in moving
 * time; distance inside each window is interpolated from the stream, so
 * stops, the warm-up and recoveries never leak into rep pace.
 */
import { movingTime, type Stream } from './streams.ts';
import type { WalkRunStructure } from './types.ts';

export interface RepStat {
  index: number; // 1-based
  durationSec: number;
  distanceM: number;
  paceSecPerKm: number | null;
}

/** [start, end] moving seconds of each hard rep. */
export function repWindows(w: WalkRunStructure): [number, number][] {
  const out: [number, number][] = [];
  let t = w.warmupMin * 60;
  for (let i = 0; i < w.repeats; i++) {
    out.push([t, t + w.runSec]);
    t += w.runSec + w.walkSec;
  }
  return out;
}

/** Cumulative distance at moving-time `x` (linear interpolation). */
function distanceAt(d: number[], mt: number[], x: number): number | null {
  if (x > mt[mt.length - 1]) return null;
  let i = 1;
  while (i < mt.length && mt[i] < x) i++;
  if (i >= mt.length) return d[d.length - 1];
  const span = mt[i] - mt[i - 1];
  const f = span > 0 ? (x - mt[i - 1]) / span : 0;
  return d[i - 1] + f * (d[i] - d[i - 1]);
}

export function repStatsFromStream(s: Stream, w: WalkRunStructure): RepStat[] {
  const mt = movingTime(s);
  const out: RepStat[] = [];
  repWindows(w).forEach(([a, b], i) => {
    const da = distanceAt(s.d, mt, a);
    const db = distanceAt(s.d, mt, b);
    if (da == null || db == null) return;
    const distanceM = db - da;
    out.push({ index: i + 1, durationSec: b - a, distanceM: Math.round(distanceM), paceSecPerKm: distanceM >= 50 ? Math.round((b - a) / (distanceM / 1000)) : null });
  });
  return out;
}

/** Duration-weighted average rep pace. */
export function averageRepPace(reps: RepStat[]): number | null {
  const ok = reps.filter((r) => r.paceSecPerKm && r.distanceM >= 50);
  if (!ok.length) return null;
  const dist = ok.reduce((s, r) => s + r.distanceM, 0);
  const time = ok.reduce((s, r) => s + r.durationSec, 0);
  return time / (dist / 1000);
}

export type RepVerdict = 'on_target' | 'quick' | 'slow';

/** Within 3% of target counts as on target. */
export function repVerdict(pace: number, target: number): RepVerdict {
  const rel = pace / target - 1;
  return rel < -0.03 ? 'quick' : rel > 0.03 ? 'slow' : 'on_target';
}
