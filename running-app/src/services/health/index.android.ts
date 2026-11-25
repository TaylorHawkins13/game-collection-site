/** Health Connect via react-native-health-connect. Reads exercise sessions (+ route and HR), resting HR, sleep; writes strength sessions. */
import {
  aggregateRecord,
  ExerciseType,
  getSdkStatus,
  initialize,
  insertRecords,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';
import { restingHrBaseline } from '../../domain/recovery';
import { toDateKey } from '../../domain/dates';
import type { Activity, ImportedRun } from '../../domain/types';
import { fromPoints, linearStream } from '../../domain/streams';
import { sleepWindow, type HealthService } from './types';

let ready = false;
async function ensureInit(): Promise<boolean> {
  if (ready) return true;
  try {
    if ((await getSdkStatus()) !== SdkAvailabilityStatus.SDK_AVAILABLE) return false;
    ready = await initialize();
  } catch {
    ready = false;
  }
  return ready;
}

const between = (start: Date, end: Date) => ({ operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() });

export const health: HealthService = {
  name: 'Health Connect',
  isAvailable: ensureInit,
  connect: async () => {
    if (!(await ensureInit())) return false;
    try {
      const granted = await requestPermission([
        { accessType: 'read', recordType: 'HeartRate' },
        { accessType: 'read', recordType: 'RestingHeartRate' },
        { accessType: 'read', recordType: 'SleepSession' },
        { accessType: 'read', recordType: 'ExerciseSession' },
        { accessType: 'read', recordType: 'Distance' },
        { accessType: 'write', recordType: 'ExerciseSession' },
      ]);
      return granted.length > 0;
    } catch {
      return false;
    }
  },
  readRecovery: async (today) => {
    if (!(await ensureInit())) return null;
    try {
      const { start, end } = sleepWindow(today);
      const sleep = await readRecords('SleepSession', { timeRangeFilter: between(start, end) });
      const ms = sleep.records.reduce((sum, r) => sum + (Date.parse(r.endTime) - Date.parse(r.startTime)), 0);
      const rhr = await readRecords('RestingHeartRate', {
        timeRangeFilter: between(new Date(Date.now() - 10 * 86_400_000), new Date()),
        ascendingOrder: true,
      });
      const values = rhr.records.map((r) => r.beatsPerMinute);
      return {
        date: today,
        sleepHours: ms > 0 ? ms / 3_600_000 : undefined,
        restingHr: values.length ? Math.round(values[values.length - 1]) : undefined,
        restingHrBaseline: restingHrBaseline(values),
      };
    } catch {
      return null;
    }
  },
  importRuns: async (sinceMs) => {
    if (!(await ensureInit())) return [];
    try {
      const res = await readRecords('ExerciseSession', { timeRangeFilter: { operator: 'after', startTime: new Date(sinceMs).toISOString() } });
      const STRENGTH: number[] = [ExerciseType.STRENGTH_TRAINING, ExerciseType.WEIGHTLIFTING, ExerciseType.CALISTHENICS, ExerciseType.YOGA, ExerciseType.PILATES, ExerciseType.STRETCHING];
      const isRun = (t: number) => t === ExerciseType.RUNNING || t === ExerciseType.RUNNING_TREADMILL;
      const runs = res.records.filter((r) => isRun(r.exerciseType) || STRENGTH.includes(r.exerciseType));
      const out: ImportedRun[] = [];
      for (const r of runs.slice(0, 300)) {
        const startedAt = Date.parse(r.startTime);
        let distanceM: number | undefined;
        if (!isRun(r.exerciseType)) {
          out.push({ id: `hc-${r.metadata?.id ?? startedAt}`, source: 'health_connect', externalId: r.metadata?.id ?? r.startTime, kind: 'strength', date: toDateKey(startedAt), startedAt, durationSec: Math.round((Date.parse(r.endTime) - startedAt) / 1000), title: r.title || 'Strength session' });
          continue;
        }
        try {
          const agg = await aggregateRecord({ recordType: 'Distance', timeRangeFilter: between(new Date(r.startTime), new Date(r.endTime)) });
          distanceM = agg.DISTANCE?.inMeters ? Math.round(agg.DISTANCE.inMeters) : undefined;
        } catch {
          distanceM = undefined;
        }
        out.push({
          id: `hc-${r.metadata?.id ?? startedAt}`,
          source: 'health_connect',
          externalId: r.metadata?.id ?? r.startTime,
          date: toDateKey(startedAt),
          startedAt,
          durationSec: Math.round((Date.parse(r.endTime) - startedAt) / 1000),
          distanceM,
          treadmill: r.exerciseType === ExerciseType.RUNNING_TREADMILL,
          title: r.title || 'Run',
        });
      }
      return out;
    } catch {
      return [];
    }
  },
  runStream: async (run) => {
    if (!(await ensureInit())) return null;
    try {
      const end = new Date(run.startedAt + run.durationSec * 1000 + 60_000);
      const hr = await readRecords('HeartRate', { timeRangeFilter: between(new Date(run.startedAt - 30_000), end) });
      const hrSamples = hr.records.flatMap((r) => r.samples.map((x) => ({ t: Date.parse(x.time), bpm: x.beatsPerMinute })));
      if (!run.treadmill && run.externalId) {
        // The route comes with the session when the user has allowed route access (it's never prompted for in bulk).
        const ses = await readRecords('ExerciseSession', { timeRangeFilter: between(new Date(run.startedAt - 1000), end) });
        const rec = ses.records.find((r) => r.metadata?.id === run.externalId);
        const route = rec?.exerciseRoute?.route ?? [];
        if (route.length > 10) {
          return fromPoints(
            route.map((l) => ({ t: Date.parse(l.time), lat: l.latitude, lng: l.longitude, alt: (l.altitude as unknown as { inMeters?: number } | undefined)?.inMeters ?? null })),
            hrSamples,
          );
        }
      }
      return run.distanceM ? linearStream(run.startedAt, run.durationSec, run.distanceM, hrSamples) : null;
    } catch {
      return null;
    }
  },
  writeWorkout: async (a: Activity) => {
    if (!(await ensureInit()) || a.kind !== 'strength') return false;
    try {
      await insertRecords([
        { recordType: 'ExerciseSession', startTime: new Date(a.startedAt).toISOString(), endTime: new Date(a.endedAt).toISOString(), exerciseType: ExerciseType.STRENGTH_TRAINING, title: a.title },
      ]);
      return true;
    } catch {
      return false;
    }
  },
};
