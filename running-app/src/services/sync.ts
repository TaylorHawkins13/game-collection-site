/** Small health-app syncs: strength sessions ticked off in Steady, and recovery (resting HR, sleep). */
import { useStore, today } from '../state/store';
import { health } from './health';

/** Save a strength session to the health app (runs come from there, so they're never written back). */
export async function syncActivityToHealth(activityId: string): Promise<void> {
  const { app } = useStore.getState();
  if (!app.health.connected) return;
  const a = app.activities.find((x) => x.id === activityId);
  if (!a || a.healthSynced || a.kind !== 'strength' || a.importedFrom) return;
  try {
    if (await health.writeWorkout(a)) useStore.getState().markHealthSynced(a.id);
  } catch {
    // Offline or permission revoked: retried next launch.
  }
}

export async function refreshRecovery(): Promise<void> {
  const { app } = useStore.getState();
  if (!app.health.connected) return;
  const r = await health.readRecovery(today()).catch(() => null);
  if (r) useStore.getState().setRecovery(r);
}

/** Retry strength sessions that didn't reach the health app. */
export async function retryPendingSyncs(): Promise<void> {
  const { app } = useStore.getState();
  for (const a of app.activities.slice(0, 20)) {
    if (!a.healthSynced && a.kind === 'strength') await syncActivityToHealth(a.id);
  }
}
