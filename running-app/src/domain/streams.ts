/**
 * Run streams: the time series a synced run arrives with (Strava streams,
 * Apple Health / Health Connect routes + heart-rate samples, or a GPX/TCX file),
 * and the per-run analysis computed from them once at import time.
 *
 * Streams are stored as files (one per run, see services/streamStore.ts); the
 * small `RunAnalysis` summary lives in app state so trends never need to load
 * every stream.
 */
import { haversine } from './gps.ts';

/** Parallel arrays. t = seconds since start (elapsed), d = cumulative metres. */
export interface Stream {
  t: number[];
  d: number[];
  hr?: (number | null)[];
  alt?: (number | null)[];
  ll?: ([number, number] | null)[];
}

export interface Split {
  index: number;
  distanceM: number;
  durationSec: number;
  avgHr?: number;
  elevGainM?: number;
}

export type EffortKey = '400m' | '1k' | '1mi' | '5k' | '10k' | 'half' | 'marathon';
export const EFFORT_METERS: Record<EffortKey, number> = {
  '400m': 400,
  '1k': 1000,
  '1mi': 1609.344,
  '5k': 5000,
  '10k': 10000,
  half: 21097.5,
  marathon: 42195,
};
export const EFFORT_LABEL: Record<EffortKey, string> = { '400m': '400 m', '1k': '1 km', '1mi': '1 mile', '5k': '5K', '10k': '10K', half: 'Half', marathon: 'Marathon' };

export interface RunAnalysis {
  distanceM: number;
  movingSec: number;
  elapsedSec: number;
  avgPaceSecPerKm: number | null;
  splits: Split[];
  bestEfforts: Partial<Record<EffortKey, number>>;
  avgHr?: number;
  maxHr?: number;
  /** Seconds in each of 5 HR zones (needs an HR max). */
  hrZoneSec?: [number, number, number, number, number];
  /** Pace:HR decoupling, second half vs first (%, + = HR rose for the same pace). */
  decouplingPct?: number;
  /** Aerobic efficiency: metres per minute per heartbeat. Higher = fitter. */
  efficiency?: number;
  elevGainM?: number;
  elevLossM?: number;
  /** Training load (TRIMP if HR present, otherwise duration × estimated intensity). */
  load: number;
  loadFromHr: boolean;
}

export interface HrSettings {
  max: number;
  rest: number;
}

// ───────────── building streams ─────────────

export function fromPoints(
  points: { t: number; lat?: number; lng?: number; alt?: number | null; d?: number }[],
  hrSamples: { t: number; bpm: number }[] = [],
): Stream | null {
  const pts = [...points].filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  const t0 = pts[0].t;
  const t: number[] = [];
  const d: number[] = [];
  const alt: (number | null)[] = [];
  const ll: ([number, number] | null)[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.d != null) dist = p.d;
    else if (i > 0 && p.lat != null && p.lng != null && pts[i - 1].lat != null && pts[i - 1].lng != null) {
      const step = haversine({ lat: pts[i - 1].lat!, lng: pts[i - 1].lng! }, { lat: p.lat, lng: p.lng });
      const dt = (p.t - pts[i - 1].t) / 1000;
      if (dt > 0 && step / dt < 12) dist += step; // ignore GPS teleports
    }
    t.push(Math.round((p.t - t0) / 1000));
    d.push(dist);
    alt.push(p.alt ?? null);
    ll.push(p.lat != null && p.lng != null ? [p.lat, p.lng] : null);
  }
  const s: Stream = { t, d };
  if (alt.some((a) => a != null)) s.alt = alt;
  if (ll.some((x) => x)) s.ll = ll;
  if (hrSamples.length) s.hr = alignHr(t.map((x) => t0 + x * 1000), hrSamples);
  return s;
}

/** Heart rate at each stream timestamp (nearest sample within 15 s). */
function alignHr(times: number[], samples: { t: number; bpm: number }[]): (number | null)[] {
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  let j = 0;
  return times.map((tm) => {
    while (j < sorted.length - 1 && Math.abs(sorted[j + 1].t - tm) <= Math.abs(sorted[j].t - tm)) j++;
    const s = sorted[j];
    return s && Math.abs(s.t - tm) <= 15_000 && s.bpm > 30 && s.bpm < 240 ? Math.round(s.bpm) : null;
  });
}

/** Keep the stream compact for storage: at most `max` points, always keeping the last. */
export function downsample(s: Stream, max = 1500): Stream {
  const n = s.t.length;
  if (n <= max) return s;
  const step = n / max;
  const idx: number[] = [];
  for (let i = 0; i < max - 1; i++) idx.push(Math.floor(i * step));
  idx.push(n - 1);
  const pick = <T,>(a?: T[]) => (a ? idx.map((i) => a[i]) : undefined);
  return { t: pick(s.t)!, d: pick(s.d)!, hr: pick(s.hr), alt: pick(s.alt), ll: pick(s.ll) };
}

// ───────────── analysis ─────────────

/** Cumulative moving time (s) at each point: stopped stretches (< 0.6 m/s) don't count. */
export function movingTime(s: Stream): number[] {
  const out = [0];
  for (let i = 1; i < s.t.length; i++) {
    const dt = s.t[i] - s.t[i - 1];
    const dd = s.d[i] - s.d[i - 1];
    const moving = dt > 0 && dd / dt >= 0.6 && dt < 120;
    out.push(out[i - 1] + (moving ? dt : 0));
  }
  return out;
}

/** Interpolated moving time at cumulative distance `m`. */
function timeAtDistance(d: number[], mt: number[], m: number): number | null {
  if (m > d[d.length - 1]) return null;
  let lo = 0;
  let hi = d.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (d[mid] < m) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return mt[0];
  const span = d[lo] - d[lo - 1];
  const f = span > 0 ? (m - d[lo - 1]) / span : 0;
  return mt[lo - 1] + f * (mt[lo] - mt[lo - 1]);
}

/** Fastest moving time to cover `meters` anywhere in the run (two-pointer sweep). */
export function bestEffort(s: Stream, meters: number, mt = movingTime(s)): number | null {
  const total = s.d[s.d.length - 1];
  if (total < meters) return null;
  let best = Infinity;
  for (let i = 0; i < s.d.length; i++) {
    const end = timeAtDistance(s.d, mt, s.d[i] + meters);
    if (end == null) break;
    best = Math.min(best, end - mt[i]);
  }
  return Number.isFinite(best) ? Math.round(best) : null;
}

/** Cumulative climb at each point, with the same 2 m hysteresis as the run total. */
function cumulativeGain(alt: (number | null)[]): number[] {
  const out: number[] = [];
  let gain = 0;
  let ref: number | null = null;
  for (const a of alt) {
    if (a != null) {
      if (ref == null) ref = a;
      else if (a - ref >= 2) {
        gain += a - ref;
        ref = a;
      } else if (ref - a >= 2) ref = a;
    }
    out.push(gain);
  }
  return out;
}

export function splitsFromStream(s: Stream, unitM = 1000, mt = movingTime(s)): Split[] {
  const total = s.d[s.d.length - 1];
  const climb = s.alt ? cumulativeGain(s.alt) : null;
  const out: Split[] = [];
  let prevT = 0;
  let prevIdx = 0;
  for (let k = 1; k * unitM <= total + 1e-6 || (k - 1) * unitM < total; k++) {
    const target = Math.min(k * unitM, total);
    const tm = timeAtDistance(s.d, mt, target) ?? mt[mt.length - 1];
    let endIdx = prevIdx;
    while (endIdx < s.d.length - 1 && s.d[endIdx] < target) endIdx++;
    const hrs = s.hr ? s.hr.slice(prevIdx, endIdx + 1).filter((x): x is number => x != null) : [];
    const gain = climb ? climb[endIdx] - climb[prevIdx] : 0;
    const distanceM = target - (k - 1) * unitM;
    if (distanceM < 50) break;
    out.push({
      index: k,
      distanceM: Math.round(distanceM),
      durationSec: Math.round(tm - prevT),
      ...(hrs.length ? { avgHr: Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) } : {}),
      ...(s.alt ? { elevGainM: Math.round(gain) } : {}),
    });
    prevT = tm;
    prevIdx = endIdx;
    if (target >= total) break;
  }
  return out;
}

/**
 * 5 zones by heart-rate reserve (Karvonen): Z1 <60%, Z2 60–70, Z3 70–80, Z4 80–90, Z5 ≥90.
 * Reserve accounts for resting HR, so easy running lands in Z2 for most people.
 */
export function zoneOf(bpm: number, max: number, rest = 0): 0 | 1 | 2 | 3 | 4 {
  const f = (bpm - rest) / Math.max(1, max - rest);
  return f < 0.6 ? 0 : f < 0.7 ? 1 : f < 0.8 ? 2 : f < 0.9 ? 3 : 4;
}
export const ZONE_LABELS = ['Z1 Recovery', 'Z2 Easy', 'Z3 Steady', 'Z4 Threshold', 'Z5 Max'] as const;

/** Elevation gain/loss with a 2 m hysteresis so GPS noise doesn't add up. */
function elevation(alt: (number | null)[]): { gain: number; loss: number } {
  let gain = 0;
  let loss = 0;
  let ref: number | null = null;
  for (const a of alt) {
    if (a == null) continue;
    if (ref == null) ref = a;
    else if (a - ref >= 2) {
      gain += a - ref;
      ref = a;
    } else if (ref - a >= 2) {
      loss += ref - a;
      ref = a;
    }
  }
  return { gain: Math.round(gain), loss: Math.round(loss) };
}

/**
 * Per-run analysis. `easyPace` (sec/km) lets runs without HR get an estimated
 * load (faster than easy = harder).
 */
export function analyseStream(s: Stream, opts: { hr?: HrSettings; easyPace?: number | null } = {}): RunAnalysis {
  const mt = movingTime(s);
  const distanceM = Math.round(s.d[s.d.length - 1]);
  const movingSec = Math.round(mt[mt.length - 1]);
  const elapsedSec = s.t[s.t.length - 1];
  const avgPace = distanceM >= 200 && movingSec > 0 ? movingSec / (distanceM / 1000) : null;
  const bestEfforts: Partial<Record<EffortKey, number>> = {};
  for (const k of Object.keys(EFFORT_METERS) as EffortKey[]) {
    const b = bestEffort(s, EFFORT_METERS[k], mt);
    if (b) bestEfforts[k] = b;
  }
  const a: RunAnalysis = {
    distanceM,
    movingSec,
    elapsedSec,
    avgPaceSecPerKm: avgPace ? Math.round(avgPace) : null,
    splits: splitsFromStream(s, 1000, mt),
    bestEfforts,
    load: 0,
    loadFromHr: false,
  };
  if (s.alt) {
    const e = elevation(s.alt);
    a.elevGainM = e.gain;
    a.elevLossM = e.loss;
  }
  const hrIdx = (s.hr ?? []).map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0);
  if (s.hr && hrIdx.length >= 10) {
    // Time-weighted HR over moving time.
    let wsum = 0;
    let tsum = 0;
    let max = 0;
    const zones: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let trimp = 0;
    for (let i = 1; i < s.t.length; i++) {
      const bpm = s.hr[i];
      const dt = mt[i] - mt[i - 1];
      if (bpm == null || dt <= 0) continue;
      wsum += bpm * dt;
      tsum += dt;
      max = Math.max(max, bpm);
      if (opts.hr) {
        zones[zoneOf(bpm, opts.hr.max, opts.hr.rest)] += dt;
        // Banister TRIMP (male-neutral constant 1.92 kept simple).
        const hrr = Math.max(0, Math.min(1, (bpm - opts.hr.rest) / (opts.hr.max - opts.hr.rest)));
        trimp += (dt / 60) * hrr * 0.64 * Math.exp(1.92 * hrr);
      }
    }
    if (tsum > 0) {
      a.avgHr = Math.round(wsum / tsum);
      a.maxHr = max;
      if (opts.hr) {
        a.hrZoneSec = zones.map(Math.round) as [number, number, number, number, number];
        a.load = Math.round(trimp);
        a.loadFromHr = true;
      }
      if (avgPace) a.efficiency = Math.round(((distanceM / (movingSec / 60)) / a.avgHr) * 1000) / 1000;
      a.decouplingPct = decoupling(s, mt);
    }
  }
  if (!a.loadFromHr) {
    // Without HR: minutes × intensity², intensity from pace vs easy pace (1.0 at easy).
    const intensity = avgPace && opts.easyPace ? Math.max(0.6, Math.min(1.6, opts.easyPace / avgPace)) * 0.7 : 0.7;
    a.load = Math.round((movingSec / 60) * intensity * intensity * 1.2);
  }
  return a;
}

/** Aerobic decoupling: (speed/HR first half ÷ second half − 1) × 100. Under ~5% on easy runs = good endurance. */
function decoupling(s: Stream, mt: number[]): number | undefined {
  const total = mt[mt.length - 1];
  if (total < 20 * 60 || !s.hr) return undefined;
  const half = (from: number, to: number) => {
    let dist = 0;
    let hrSum = 0;
    let time = 0;
    for (let i = 1; i < s.t.length; i++) {
      if (mt[i] <= from || mt[i] > to) continue;
      const dt = mt[i] - mt[i - 1];
      const bpm = s.hr![i];
      if (dt <= 0 || bpm == null) continue;
      dist += s.d[i] - s.d[i - 1];
      hrSum += bpm * dt;
      time += dt;
    }
    return time > 0 && hrSum > 0 ? dist / time / (hrSum / time) : null;
  };
  const a = half(0, total / 2);
  const b = half(total / 2, total);
  if (!a || !b) return undefined;
  return Math.round((a / b - 1) * 1000) / 10;
}

/** Series for charts: one point per ~`every` seconds of moving time. */
export function chartSeries(s: Stream, every = 30): { x: number[]; pace: (number | null)[]; hr: (number | null)[]; alt: (number | null)[] } {
  const mt = movingTime(s);
  const x: number[] = [];
  const pace: (number | null)[] = [];
  const hr: (number | null)[] = [];
  const alt: (number | null)[] = [];
  let lastI = 0;
  for (let i = 1; i < s.t.length; i++) {
    if (mt[i] - mt[lastI] < every && i !== s.t.length - 1) continue;
    const dd = s.d[i] - s.d[lastI];
    const dt = mt[i] - mt[lastI];
    x.push(Math.round(mt[i]));
    pace.push(dd > 10 && dt > 0 ? Math.round(dt / (dd / 1000)) : null);
    const hs = s.hr ? s.hr.slice(lastI, i + 1).filter((v): v is number => v != null) : [];
    hr.push(hs.length ? Math.round(hs.reduce((p, q) => p + q, 0) / hs.length) : null);
    alt.push(s.alt?.[i] ?? null);
    lastI = i;
  }
  return { x, pace: smooth(pace), hr, alt };
}

/** Centred 5-point moving average (GPS pace is jumpy); gaps stay gaps. */
function smooth(v: (number | null)[]): (number | null)[] {
  return v.map((x, i) => {
    if (x == null) return null;
    const w = v.slice(Math.max(0, i - 2), i + 3).filter((y): y is number => y != null);
    return Math.round(w.reduce((a, b) => a + b, 0) / w.length);
  });
}

export function routeFromStream(s: Stream): { lat: number; lng: number; t: number }[] {
  return (s.ll ?? []).map((p, i) => (p ? { lat: p[0], lng: p[1], t: s.t[i] * 1000 } : null)).filter((p): p is { lat: number; lng: number; t: number } => !!p);
}

/**
 * A stream for a run with no route (treadmill, or the source didn't share GPS):
 * distance spread evenly over time, HR from samples. Good enough for zones,
 * load and drift; pace detail is flat.
 */
export function linearStream(startMs: number, durationSec: number, distanceM: number, hrSamples: { t: number; bpm: number }[]): Stream | null {
  if (durationSec < 60 || !hrSamples.length) return null;
  const step = Math.max(5, Math.round(durationSec / 1000));
  const pts: { t: number; d: number }[] = [];
  for (let s = 0; s <= durationSec; s += step) pts.push({ t: startMs + s * 1000, d: (distanceM * s) / durationSec });
  if (pts[pts.length - 1].t < startMs + durationSec * 1000) pts.push({ t: startMs + durationSec * 1000, d: distanceM });
  return fromPoints(pts, hrSamples);
}
