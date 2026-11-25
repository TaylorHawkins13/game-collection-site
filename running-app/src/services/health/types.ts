import type { Stream } from '../../domain/streams';
import type { Activity, DateKey, ImportedRun, RecoverySnapshot } from '../../domain/types';

export interface HealthService {
  /** 'Apple Health', 'Health Connect', or null if unsupported on this device. */
  name: string | null;
  isAvailable(): Promise<boolean>;
  connect(): Promise<boolean>;
  readRecovery(today: DateKey): Promise<RecoverySnapshot | null>;
  /** Save a strength session ticked off in Steady (runs come *from* the health app, so they're never written back). */
  writeWorkout(activity: Activity): Promise<boolean>;
  /** Running and strength workouts since `sinceMs`. */
  importRuns(sinceMs: number): Promise<ImportedRun[]>;
  /** Full time series for one imported run: route (if shared) and heart rate. */
  runStream(run: ImportedRun): Promise<Stream | null>;
}


/** Last night's window: 6pm yesterday → noon today (local). */
export function sleepWindow(today: DateKey): { start: Date; end: Date } {
  const [y, m, d] = today.split('-').map(Number);
  return { start: new Date(y, m - 1, d - 1, 18), end: new Date(y, m - 1, d, 12) };
}
