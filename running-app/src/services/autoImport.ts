/**
 * Sync: pulls runs recorded in whatever the runner uses (Garmin, Apple Watch,
 * Coros, Strava, phone apps) via Apple Health / Health Connect and Strava,
 * fetches each run's stream (route, pace, heart rate, altitude), analyses it,
 * then counts it against the plan. Runs on app open/foreground, from the Sync
 * screen, and periodically in the background via expo-background-task.
 */
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { hrSettings } from '../domain/analysis';
import { currentPaces } from '../domain/fitness';
import { analyseStream, routeFromStream, type HrSettings, type Stream } from '../domain/streams';
import type { ImportedRun } from '../domain/types';
import { today, useStore } from '../state/store';
import { health } from './health';
import { importFromStrava, stravaConfigured, stravaStream } from './strava';
import { loadStream, saveStream } from './streamStore';

export const AUTO_IMPORT_TASK = 'steady-auto-import';
let running = false;

/** Strava allows 100 requests / 15 min; leave headroom for the list calls. */
const STREAMS_PER_SYNC = 40;

async function fetchStream(run: ImportedRun, stravaOk: { v: boolean }): Promise<Stream | null> {
  if (run.source === 'strava') {
    if (!stravaOk.v) return null;
    try {
      return await stravaStream(run.externalId);
    } catch (e) {
      if (e instanceof Error && e.message === 'rate_limited') stravaOk.v = false;
      return null;
    }
  }
  if (run.source === 'apple_health' || run.source === 'health_connect') return health.runStream(run).catch(() => null);
  return null;
}

/** HR settings for analysing a batch: settings/observed max, or the batch's own max if that's higher. */
function batchHr(streams: Stream[]): HrSettings | null {
  const base = hrSettings(useStore.getState().app, today());
  const p = useStore.getState().app.profile;
  if (p?.hrMax) return base;
  const seen = Math.max(0, ...streams.flatMap((s) => (s.hr ?? []).filter((v): v is number => v != null && v <= 220)));
  const max = Math.max(base?.max ?? 0, seen);
  if (!max) return null;
  return { max, rest: Math.min(base?.rest ?? p?.hrRest ?? 60, max - 40) };
}

function analyse(stream: Stream, hr: HrSettings | null) {
  const easy = currentPaces(useStore.getState().app)?.easy;
  return analyseStream(stream, { hr: hr ?? undefined, easyPace: easy ? (easy[0] + easy[1]) / 2 : null });
}

/**
 * Fetch streams for new runs (newest first, capped per sync), analyse them and
 * attach the result. Runs whose source has no detail keep just their summary.
 */
export async function enrichRuns(runs: ImportedRun[], given: Record<string, Stream> = {}, limit = STREAMS_PER_SYNC): Promise<{ runs: ImportedRun[]; streams: Record<string, Stream> }> {
  const known = new Set((useStore.getState().app.importedRuns ?? []).map((r) => `${r.source}:${r.externalId}`));
  const todo = runs
    .filter((r) => (r.kind ?? 'run') === 'run' && !r.analysis && !known.has(`${r.source}:${r.externalId}`))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit);
  const streams: Record<string, Stream> = {};
  const stravaOk = { v: true };
  for (const r of todo) {
    const s = given[r.id] ?? (await fetchStream(r, stravaOk));
    if (s && s.t.length > 1) streams[r.id] = s;
  }
  const hr = batchHr(Object.values(streams));
  const out = runs.map((r) => {
    const s = streams[r.id];
    if (!s) return todo.includes(r) ? { ...r, analysisTried: true } : r;
    const analysis = analyse(s, hr);
    saveStream(r.id, s);
    return { ...r, analysis, streamId: r.id, avgHr: r.avgHr ?? analysis.avgHr };
  });
  return { runs: out, streams };
}

/** Fill in analysis for runs synced before (e.g. history imported in bulk), a few per sync. */
export async function backfillAnalysis(limit = 15): Promise<number> {
  const app = useStore.getState().app;
  const todo = (app.importedRuns ?? [])
    .filter((r) => (r.kind ?? 'run') === 'run' && !r.analysis && !r.analysisTried && r.source !== 'file')
    .slice(0, limit); // importedRuns is newest first
  if (!todo.length) return 0;
  const stravaOk = { v: true };
  const got: [ImportedRun, Stream | null][] = [];
  for (const r of todo) got.push([r, await fetchStream(r, stravaOk)]);
  const hr = batchHr(got.map(([, s]) => s).filter((s): s is Stream => !!s));
  let n = 0;
  for (const [r, s] of got) {
    if (!s) {
      if (r.source !== 'strava' || stravaOk.v) useStore.getState().attachAnalysis(r.id, null);
      continue;
    }
    saveStream(r.id, s);
    useStore.getState().attachAnalysis(r.id, analyse(s, hr), r.id, r.treadmill ? undefined : routeFromStream(s));
    n++;
  }
  return n;
}

/** Re-run the analysis on every stored stream (after HR max / resting HR change). */
export function reanalyseAll(): void {
  const app = useStore.getState().app;
  const runs = (app.importedRuns ?? []).filter((r) => r.streamId);
  const streams = runs.map((r) => [r, loadStream(r.streamId)] as const);
  const hr = batchHr(streams.map(([, s]) => s).filter((s): s is Stream => !!s));
  for (const [r, s] of streams) if (s) useStore.getState().attachAnalysis(r.id, analyse(s, hr), r.streamId);
}

/** Import already-fetched runs (file import, history import) through the same pipeline. */
export async function importRuns(runs: ImportedRun[], given: Record<string, Stream> = {}, limit = STREAMS_PER_SYNC) {
  const e = await enrichRuns(runs, given, limit);
  return useStore.getState().importHistory(e.runs, e.streams);
}

/** Returns ids of activities that were counted automatically. */
export async function runAutoImport(opts: { background?: boolean } = {}): Promise<string[]> {
  if (running) return [];
  const { app } = useStore.getState();
  if (!app.profile || !app.plan) return [];
  const healthOn = app.health.connected && !!health.name;
  const stravaOn = !!app.profile.strava && stravaConfigured();
  if (!healthOn && !stravaOn) return [];
  running = true;
  try {
    // Look back a little before the last check (watch apps can sync late), at most 7 days.
    const since = Math.max(Date.now() - 7 * 86_400_000, (app.lastAutoImport ?? 0) - 6 * 3_600_000);
    const batches = await Promise.all([
      healthOn ? health.importRuns(since).catch(() => [] as ImportedRun[]) : Promise.resolve([] as ImportedRun[]),
      stravaOn ? importFromStrava(since).catch(() => [] as ImportedRun[]) : Promise.resolve([] as ImportedRun[]),
    ]);
    const before = new Set(useStore.getState().app.activities.map((a) => a.id));
    await importRuns(batches.flat());
    useStore.setState((st) => ({ app: { ...st.app, lastAutoImport: Date.now() } }));
    if (!opts.background) await backfillAnalysis().catch(() => 0);
    const counted = useStore.getState().app.activities.filter((a) => !before.has(a.id) && a.importedFrom).map((a) => a.id);
    if (opts.background) {
      for (const id of counted) {
        const a = useStore.getState().app.activities.find((x) => x.id === id);
        await Notifications.scheduleNotificationAsync({
          content: { title: `${a?.kind === 'strength' ? 'Workout' : 'Run'} synced ✓ +${a?.xpEarned ?? 0} XP`, body: `${a?.title ?? 'Your session'} is analysed. Tap to see it and check in.`, data: { url: `/summary/${id}` } },
          trigger: null,
        }).catch(() => undefined);
      }
    }
    return counted;
  } finally {
    running = false;
  }
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(AUTO_IMPORT_TASK)) {
  TaskManager.defineTask(AUTO_IMPORT_TASK, async () => {
    try {
      // Make sure persisted state is loaded when the OS launches us headless.
      if (!useStore.getState().hydrated) await useStore.persist.rehydrate();
      await runAutoImport({ background: true });
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerAutoImport(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(AUTO_IMPORT_TASK))) {
      await BackgroundTask.registerTaskAsync(AUTO_IMPORT_TASK, { minimumInterval: 60 });
    }
  } catch {
    // Background work disabled (Low Power Mode, Background App Refresh off): foreground checks still run.
  }
}
