/**
 * Trend analysis across every synced run: training load, volume and
 * consistency, pace & fitness, heart rate, best efforts and like-for-like
 * comparisons. Works on the small per-run `RunAnalysis` summaries, so it never
 * needs to load the full streams.
 */
import { addDays, diffDays, weekStartMonday } from './dates.ts';
import { predictTime, RACE_LABEL } from './pace.ts';
import { EFFORT_LABEL, EFFORT_METERS, type EffortKey, type HrSettings, type RunAnalysis, zoneOf } from './streams.ts';
import type { AppState, DateKey, Feel, RaceDistance } from './types.ts';

export const SOURCE_LABEL: Record<string, string> = { apple_health: 'Apple Health', health_connect: 'Health Connect', strava: 'Strava', file: 'File import' };

export interface RunRecord {
  id: string;
  date: DateKey;
  startedAt: number;
  title: string;
  durationSec: number;
  distanceM?: number;
  avgHr?: number;
  maxHr?: number;
  feel?: Feel;
  analysis?: RunAnalysis;
  /** Activity id when the run counted in Steady; history-only runs have none. */
  activityId?: string;
  streamId?: string;
  source?: string;
}

/** Every run we know about: counted activities plus history imported before the plan. */
export function allRuns(state: AppState): RunRecord[] {
  const counted: RunRecord[] = state.activities
    .filter((a) => a.kind === 'run')
    .map((a) => ({
      id: a.id,
      date: a.date,
      startedAt: a.startedAt,
      title: a.title,
      durationSec: a.analysis?.movingSec ?? a.durationSec,
      distanceM: a.analysis?.distanceM ?? a.distanceM,
      avgHr: a.analysis?.avgHr ?? a.avgHr,
      maxHr: a.analysis?.maxHr ?? a.maxHr,
      feel: a.feel,
      analysis: a.analysis,
      activityId: a.id,
      streamId: a.streamId,
      source: a.importedFrom,
    }));
  const history: RunRecord[] = (state.importedRuns ?? [])
    .filter((r) => (r.kind ?? 'run') === 'run' && !r.countedActivityId)
    .map((r) => ({
      id: r.id,
      date: r.date,
      startedAt: r.startedAt,
      title: r.title,
      durationSec: r.analysis?.movingSec ?? r.durationSec,
      distanceM: r.analysis?.distanceM ?? r.distanceM,
      avgHr: r.analysis?.avgHr ?? r.avgHr,
      maxHr: r.analysis?.maxHr,
      analysis: r.analysis,
      streamId: r.streamId,
      source: r.source,
    }));
  return [...counted, ...history].sort((a, b) => b.startedAt - a.startedAt);
}

const paceOf = (r: RunRecord) => (r.distanceM && r.distanceM >= 500 && r.durationSec > 0 ? r.durationSec / (r.distanceM / 1000) : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** HR max from settings, else the highest believable max seen in the last 6 months. */
export function hrSettings(state: AppState, today: DateKey): HrSettings | null {
  const p = state.profile;
  const since = addDays(today, -183);
  const seen = allRuns(state)
    .filter((r) => r.date >= since && r.maxHr && r.maxHr <= 220)
    .map((r) => r.maxHr!);
  const max = p?.hrMax ?? (seen.length ? Math.max(...seen) : null);
  if (!max) return null;
  const rest = p?.hrRest ?? state.health.recovery?.restingHr ?? 60;
  return { max, rest: Math.min(rest, max - 40) };
}

// ───────────── volume, consistency & load ─────────────

export interface WeekPoint {
  start: DateKey;
  distanceM: number;
  movingSec: number;
  runs: number;
  load: number;
  longestSec: number;
}

export function weekly(runs: RunRecord[], today: DateKey, weeks = 12): WeekPoint[] {
  const thisWeek = weekStartMonday(today);
  const out: WeekPoint[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const end = addDays(start, 6);
    const rs = runs.filter((r) => r.date >= start && r.date <= end);
    out.push({
      start,
      distanceM: rs.reduce((s, r) => s + (r.distanceM ?? 0), 0),
      movingSec: rs.reduce((s, r) => s + r.durationSec, 0),
      runs: rs.length,
      load: rs.reduce((s, r) => s + loadOf(r), 0),
      longestSec: Math.max(0, ...rs.map((r) => r.durationSec)),
    });
  }
  return out;
}

/** Load for a run, with a duration-based fallback when it has no analysis. */
export function loadOf(r: RunRecord): number {
  return r.analysis?.load ?? Math.round((r.durationSec / 60) * 0.6);
}

export type LoadStatus = 'low' | 'steady' | 'building' | 'spike' | 'not_enough';

export interface LoadSummary {
  acute: number; // last 7 days
  chronic: number; // weekly average over the last 28 days
  ratio: number | null;
  status: LoadStatus;
  text: string;
}

/** Acute:chronic workload ratio. 0.8–1.3 is the usual "sweet spot"; above 1.5 is a spike. */
export function loadSummary(runs: RunRecord[], today: DateKey): LoadSummary {
  const sum = (from: DateKey) => runs.filter((r) => r.date > from && r.date <= today).reduce((s, r) => s + loadOf(r), 0);
  const acute = sum(addDays(today, -7));
  const chronic = sum(addDays(today, -28)) / 4;
  const enough = runs.some((r) => diffDays(r.date, today) >= 21);
  if (!enough || chronic < 5) {
    return { acute, chronic, ratio: null, status: 'not_enough', text: 'Keep syncing runs — load trends need about 3 weeks of history.' };
  }
  const ratio = Math.round((acute / chronic) * 100) / 100;
  if (ratio > 1.5) return { acute, chronic, ratio, status: 'spike', text: 'This week is much bigger than you’re used to. A big jump like this is when injuries tend to happen — consider an easier few days.' };
  if (ratio > 1.3) return { acute, chronic, ratio, status: 'building', text: 'You’re building quickly. Fine for a week or two — keep easy days easy.' };
  if (ratio >= 0.8) return { acute, chronic, ratio, status: 'steady', text: 'Your load is in the sweet spot: enough to improve, not so much it risks injury.' };
  return { acute, chronic, ratio, status: 'low', text: 'A lighter week than usual — great for recovery; fitness fades slowly if it lasts.' };
}

// ───────────── pace & fitness ─────────────

export function fitnessSeries(state: AppState): { date: DateKey; fiveKSec: number }[] {
  return (state.fitness?.log ?? []).map((l) => ({ date: l.date, fiveKSec: l.fiveKSec }));
}

export function predictions(fiveKSec: number | null): { label: string; distance: RaceDistance; sec: number }[] {
  if (!fiveKSec) return [];
  return (['5k', '10k', 'half', 'marathon'] as RaceDistance[]).map((d) => ({ label: RACE_LABEL[d], distance: d, sec: Math.round(predictTime(fiveKSec, d)) }));
}

export interface Effort {
  key: EffortKey;
  sec: number;
  date: DateKey;
  runId: string;
  title: string;
}

/** Fastest effort for each distance (from any part of any run). */
export function bestEfforts(runs: RunRecord[], since?: DateKey): Effort[] {
  const out: Effort[] = [];
  for (const key of Object.keys(EFFORT_METERS) as EffortKey[]) {
    let best: Effort | null = null;
    for (const r of runs) {
      if (since && r.date < since) continue;
      const sec = r.analysis?.bestEfforts?.[key];
      if (sec && (!best || sec < best.sec)) best = { key, sec, date: r.date, runId: r.id, title: r.title };
    }
    if (best) out.push(best);
  }
  return out;
}

/** Was this run's effort at `key` the best ever (at the time)? */
export function isAllTimeBest(runs: RunRecord[], run: RunRecord, key: EffortKey): boolean {
  const sec = run.analysis?.bestEfforts?.[key];
  if (!sec) return false;
  return !runs.some((r) => r.id !== run.id && r.startedAt < run.startedAt && (r.analysis?.bestEfforts?.[key] ?? Infinity) <= sec);
}

/** Runs that count as "easy": mostly Z1–Z2 by HR, or logged Easy/Just right. */
export function isEasy(r: RunRecord, hr: HrSettings | null): boolean {
  if (hr && r.avgHr) return zoneOf(r.avgHr, hr.max, hr.rest) <= 1;
  return r.feel === 'easy' || r.feel === 'just_right';
}

export interface TrendPoint {
  start: DateKey;
  value: number | null;
}

/** Weekly median pace of easy runs — falling = getting fitter at the same effort. */
export function easyPaceTrend(runs: RunRecord[], hr: HrSettings | null, today: DateKey, weeks = 12): TrendPoint[] {
  return weekly([], today, weeks).map((w) => {
    const end = addDays(w.start, 6);
    const ps = runs.filter((r) => r.date >= w.start && r.date <= end && isEasy(r, hr)).map(paceOf).filter((p): p is number => p != null);
    return { start: w.start, value: median(ps) };
  });
}

/** Weekly median aerobic efficiency (metres/min per heartbeat) — rising = aerobic fitness improving. */
export function efficiencyTrend(runs: RunRecord[], today: DateKey, weeks = 12): TrendPoint[] {
  return weekly([], today, weeks).map((w) => {
    const end = addDays(w.start, 6);
    const es = runs.filter((r) => r.date >= w.start && r.date <= end && r.analysis?.efficiency).map((r) => r.analysis!.efficiency!);
    return { start: w.start, value: median(es) };
  });
}

/** % change between the average of the first and last third of a trend (null if too sparse). */
export function trendChange(points: TrendPoint[]): number | null {
  const vals = points.map((p) => p.value);
  const third = Math.max(2, Math.floor(vals.length / 3));
  const first = vals.slice(0, third).filter((v): v is number => v != null);
  const last = vals.slice(-third).filter((v): v is number => v != null);
  if (first.length < 1 || last.length < 1) return null;
  const a = first.reduce((s, v) => s + v, 0) / first.length;
  const b = last.reduce((s, v) => s + v, 0) / last.length;
  return Math.round((b / a - 1) * 1000) / 10;
}

// ───────────── heart rate ─────────────

export function weeklyZones(runs: RunRecord[], today: DateKey, weeks = 8): { start: DateKey; zones: [number, number, number, number, number] }[] {
  return weekly([], today, weeks).map((w) => {
    const end = addDays(w.start, 6);
    const z: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const r of runs) {
      if (r.date < w.start || r.date > end || !r.analysis?.hrZoneSec) continue;
      r.analysis.hrZoneSec.forEach((s, i) => (z[i] += s));
    }
    return { start: w.start, zones: z };
  });
}

/** Share of HR time spent easy (Z1–Z2) over the last 4 weeks. Most coaches aim for ~80%. */
export function easyShare(runs: RunRecord[], today: DateKey): number | null {
  const since = addDays(today, -28);
  let easy = 0;
  let total = 0;
  for (const r of runs) {
    if (r.date < since || !r.analysis?.hrZoneSec) continue;
    const z = r.analysis.hrZoneSec;
    easy += z[0] + z[1];
    total += z.reduce((a, b) => a + b, 0);
  }
  return total > 600 ? Math.round((easy / total) * 100) : null;
}

// ───────────── comparisons ─────────────

export interface Comparison {
  count: number;
  paceDeltaSec: number | null; // + = slower than usual
  hrDelta: number | null; // + = higher HR than usual
  efficiencyDeltaPct: number | null;
  rankByPace: number | null; // 1 = fastest of the set
}

/** Compare with your similar runs (distance within ±15%, last 6 months). */
export function compareWithSimilar(runs: RunRecord[], run: RunRecord): Comparison {
  const d = run.distanceM ?? 0;
  const since = addDays(run.date, -183);
  const similar = runs.filter((r) => r.id !== run.id && r.date >= since && r.distanceM && d > 0 && Math.abs(r.distanceM / d - 1) <= 0.15);
  const pace = paceOf(run);
  const paces = similar.map(paceOf).filter((p): p is number => p != null);
  const hrs = similar.map((r) => r.avgHr).filter((h): h is number => !!h);
  const effs = similar.map((r) => r.analysis?.efficiency).filter((e): e is number => !!e);
  const mp = median(paces);
  const mh = median(hrs);
  const me = median(effs);
  return {
    count: similar.length,
    paceDeltaSec: pace && mp ? Math.round(pace - mp) : null,
    hrDelta: run.avgHr && mh ? Math.round(run.avgHr - mh) : null,
    efficiencyDeltaPct: run.analysis?.efficiency && me ? Math.round((run.analysis.efficiency / me - 1) * 1000) / 10 : null,
    rankByPace: pace && paces.length ? [...paces, pace].sort((a, b) => a - b).indexOf(pace) + 1 : null,
  };
}

// ───────────── plain-language insights ─────────────

export function insights(state: AppState, today: DateKey): string[] {
  const runs = allRuns(state);
  const hr = hrSettings(state, today);
  const out: string[] = [];
  const load = loadSummary(runs, today);
  if (load.status === 'spike' || load.status === 'building') out.push(load.text);
  const eff = trendChange(efficiencyTrend(runs, today, 12));
  if (eff != null && Math.abs(eff) >= 3) out.push(eff > 0 ? `Your aerobic efficiency is up ${eff}% over 12 weeks — you’re covering more ground per heartbeat.` : `Aerobic efficiency is down ${Math.abs(eff)}% lately. Sleep, stress, heat or a break can all do this.`);
  const easyP = trendChange(easyPaceTrend(runs, hr, today, 12));
  if (easyP != null && easyP <= -3) out.push(`Your easy pace has quickened by ${Math.abs(easyP)}% at the same effort.`);
  const share = easyShare(runs, today);
  if (share != null && share < 65) out.push(`Only ${share}% of your running time lately was easy (Z1–Z2). Slowing your easy runs down usually helps you get faster.`);
  const longDrift = runs.filter((r) => diffDays(r.date, today) <= 28 && r.durationSec >= 60 * 60 && r.analysis?.decouplingPct != null);
  const highDrift = longDrift.filter((r) => r.analysis!.decouplingPct! > 8);
  if (longDrift.length >= 2 && highDrift.length >= Math.ceil(longDrift.length / 2)) out.push('Your heart rate drifts up a lot late in long runs — more steady long runs (and fuelling) will build endurance.');
  const recent = bestEfforts(runs, addDays(today, -14)).reverse(); // longest distance first
  const allTime = bestEfforts(runs);
  for (const e of recent) {
    const at = allTime.find((x) => x.key === e.key);
    if (at && at.runId === e.runId && runs.length > 3) {
      out.push(`New best ${EFFORT_LABEL[e.key]} effort in the last two weeks — nice!`);
      break;
    }
  }
  return out.slice(0, 4);
}
