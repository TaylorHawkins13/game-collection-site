/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allRuns, bestEfforts, compareWithSimilar, easyShare, hrSettings, insights, loadSummary, predictions, trendChange, weekly, type RunRecord } from '../analysis.ts';
import { addDays } from '../dates.ts';
import { createInitialState, importHistory } from '../engine.ts';
import { parseActivityFile } from '../fileImport.ts';
import { analyseStream, bestEffort, chartSeries, downsample, fromPoints, movingTime, splitsFromStream, zoneOf, type Stream } from '../streams.ts';
import type { ImportedRun } from '../types.ts';

const T0 = Date.UTC(2026, 10, 2, 7);
const M = 1 / 111_195; // degrees latitude per metre

/** Steady run at `speed` m/s for `sec` seconds, HR drifting from hr0 to hr1. */
function steady(sec: number, speed: number, hr0 = 140, hr1 = hr0): Stream {
  const t: number[] = [];
  const d: number[] = [];
  const hr: number[] = [];
  for (let s = 0; s <= sec; s++) {
    t.push(s);
    d.push(s * speed);
    hr.push(Math.round(hr0 + ((hr1 - hr0) * s) / sec));
  }
  return { t, d, hr };
}

test('moving time ignores stops; best effort finds the fastest window', () => {
  const s: Stream = { t: [0, 100, 200, 300, 400], d: [0, 300, 300, 600, 1000] };
  assert.deepEqual(movingTime(s), [0, 100, 100, 200, 300]);
  // 400 m in the last 100 s is the fastest 400 m.
  assert.equal(bestEffort(s, 400), 100);
  assert.equal(bestEffort(s, 2000), null);
});

test('splits cover the whole run with a partial last split', () => {
  const s = steady(1500, 3); // 4.5 km at 5:33/km
  const sp = splitsFromStream(s);
  assert.equal(sp.length, 5);
  assert.equal(sp[0].durationSec, 333);
  assert.equal(sp[4].distanceM, 500);
  assert.equal(sp[0].avgHr, 140);
});

test('analysis: pace, HR, zones, load, decoupling', () => {
  const hr = { max: 190, rest: 50 };
  const easy = analyseStream(steady(3600, 3, 135, 135), { hr });
  assert.equal(easy.distanceM, 10800);
  assert.equal(easy.avgPaceSecPerKm, 333);
  assert.equal(easy.avgHr, 135);
  assert.ok(easy.loadFromHr && easy.load > 0);
  assert.equal(easy.hrZoneSec![zoneOf(135, 190, 50)], 3600);
  assert.ok(Math.abs(easy.decouplingPct!) < 0.5);
  assert.ok(easy.bestEfforts['10k']! > 3300 && easy.bestEfforts['10k']! < 3340);
  const drifting = analyseStream(steady(3600, 3, 135, 165), { hr });
  assert.ok(drifting.decouplingPct! > 8, `${drifting.decouplingPct}`);
  assert.ok(drifting.load > easy.load);
  // No HR: estimated load, faster = harder.
  const noHr = (speed: number): Stream => ({ t: steady(1800, speed).t, d: steady(1800, speed).d });
  const slow = analyseStream(noHr(2.8), { easyPace: 360 });
  const fast = analyseStream(noHr(3.9), { easyPace: 360 });
  assert.ok(!slow.loadFromHr && fast.load > slow.load);
});

test('downsample keeps the end; chart series has pace and HR', () => {
  const s = steady(4000, 3);
  const small = downsample(s, 500);
  assert.equal(small.t.length, 500);
  assert.equal(small.d.at(-1), s.d.at(-1));
  const c = chartSeries(s, 60);
  assert.ok(c.pace.every((p) => p === 333 || p === null));
  assert.equal(c.hr[0], 140);
});

test('fromPoints builds distance from GPS and aligns HR', () => {
  const pts = Array.from({ length: 61 }, (_, i) => ({ t: T0 + i * 1000, lat: 51.5 + i * 3 * M, lng: -0.1 }));
  const s = fromPoints(pts, [{ t: T0, bpm: 120 }, { t: T0 + 30_000, bpm: 150 }])!;
  assert.ok(Math.abs(s.d.at(-1)! - 180) < 2);
  assert.equal(s.hr![0], 120);
  assert.equal(s.hr![40], 150);
  assert.equal(s.hr![60], null, 'no sample within 15 s');
});

test('GPX with namespaced HR extensions', () => {
  const pts = Array.from({ length: 30 }, (_, i) => `<trkpt lat="${51.5 + i * 30 * M}" lon="-0.1"><ele>${10 + i}</ele><time>${new Date(T0 + i * 10_000).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + i}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`).join('');
  const gpx = `<?xml version="1.0"?><gpx version="1.1"><trk><name>Morning &amp; easy</name><type>running</type><trkseg>${pts}</trkseg></trk></gpx>`;
  const a = parseActivityFile('run.gpx', gpx)!;
  assert.equal(a.format, 'gpx');
  assert.equal(a.title, 'Morning & easy');
  assert.equal(a.sport, 'run');
  assert.equal(a.startedAt, T0);
  assert.ok(Math.abs(a.stream.d.at(-1)! - 870) < 3);
  assert.equal(a.stream.hr![5], 145);
});

test('TCX uses the watch distance (treadmill, no GPS)', () => {
  const tps = Array.from({ length: 20 }, (_, i) => `<Trackpoint><Time>${new Date(T0 + i * 60_000).toISOString()}</Time><DistanceMeters>${i * 180}</DistanceMeters><HeartRateBpm><Value>${150}</Value></HeartRateBpm></Trackpoint>`).join('');
  const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>x</Id><Lap><Track>${tps}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  const a = parseActivityFile('run.tcx', tcx)!;
  assert.equal(a.format, 'tcx');
  assert.equal(a.stream.d.at(-1), 3420);
  assert.equal(a.stream.ll, undefined);
  assert.equal(parseActivityFile('x.fit', 'garbage'), null);
});

// ───────── trends ─────────

const today = '2026-11-25';
function run(daysAgo: number, km: number, paceSec: number, extra: Partial<RunRecord> = {}): RunRecord {
  const date = addDays(today, -daysAgo);
  const durationSec = km * paceSec;
  return { id: `r${daysAgo}-${km}`, date, startedAt: Date.parse(date) + 7 * 3600_000, title: 'Run', durationSec, distanceM: km * 1000, ...extra };
}

test('load: steady block is in the sweet spot, a big jump is a spike', () => {
  const base = [0, 2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 27].map((d) => run(d, 8, 330));
  assert.equal(loadSummary(base, today).status, 'steady');
  const spike = [...base, ...[0, 1, 2, 3, 5, 6].map((d) => run(d, 16, 330, { id: `x${d}` }))];
  assert.equal(loadSummary(spike, today).status, 'spike');
  assert.equal(loadSummary([run(1, 5, 330)], today).status, 'not_enough');
});

test('weekly buckets and best efforts', () => {
  const runs = [run(0, 5, 300, { analysis: { bestEfforts: { '5k': 1500 } } as never }), run(30, 5, 300, { analysis: { bestEfforts: { '5k': 1450 } } as never })];
  const w = weekly(runs, today, 12);
  assert.equal(w.length, 12);
  assert.equal(w.at(-1)!.runs, 1);
  assert.equal(bestEfforts(runs).find((e) => e.key === '5k')!.sec, 1450);
  assert.equal(bestEfforts(runs, addDays(today, -7)).find((e) => e.key === '5k')!.sec, 1500);
});

test('trend change, predictions, similar runs', () => {
  assert.equal(trendChange([{ start: 'a', value: 100 }, { start: 'b', value: 100 }, { start: 'c', value: null }, { start: 'd', value: 110 }, { start: 'e', value: 110 }, { start: 'f', value: 110 }]), 10);
  const p = predictions(1500);
  assert.equal(p.length, 4);
  assert.ok(p[1].sec > 3000 && p[1].sec < 3200);
  const runs = [run(3, 10, 330, { avgHr: 150 }), run(10, 10.5, 340, { avgHr: 152 }), run(20, 9.6, 320, { avgHr: 148 }), run(5, 5, 300)];
  const c = compareWithSimilar(runs, run(0, 10, 310, { avgHr: 149 }));
  assert.equal(c.count, 3);
  assert.equal(c.rankByPace, 1);
  assert.ok(c.paceDeltaSec! < 0);
});

test('easy share from zone time', () => {
  const z = (e: number, h: number) => ({ analysis: { hrZoneSec: [0, e, 0, h, 0] } as never });
  assert.equal(easyShare([run(1, 5, 330, z(1800, 200)), run(3, 5, 330, z(1000, 1000))], today), 70);
  assert.equal(easyShare([run(40, 5, 330, z(1800, 200))], today), null);
});

test('allRuns merges counted activities and history; HR settings fall back to observed max', () => {
  let s = createInitialState(today);
  const incoming: ImportedRun[] = [
    { id: 'h1', source: 'file', externalId: 'f1', date: addDays(today, -10), startedAt: T0, durationSec: 1800, distanceM: 5000, title: 'Old run', analysis: { maxHr: 186, movingSec: 1790, distanceM: 5010 } as never },
  ];
  s = importHistory(s, incoming, today).state;
  const runs = allRuns(s);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].durationSec, 1790);
  assert.deepEqual(hrSettings(s, today), { max: 186, rest: 60 });
  assert.ok(Array.isArray(insights(s, today)));
});
