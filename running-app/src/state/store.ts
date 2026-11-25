/**
 * App store: wraps the pure engine with persistence (AsyncStorage, local-first
 * — no account needed) and exposes actions to screens.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { toDateKey } from '../domain/dates';
import * as E from '../domain/engine';
import type { AppState, DateKey, EngineEvent, Feel, ImportedRun, Pause, Profile, Race, RaceDistance, RecoverySnapshot, RoutePoint, Soreness } from '../domain/types';
import type { RunAnalysis, Stream } from '../domain/streams';
import { loadStream } from '../services/streamStore';

export const today = (): DateKey => toDateKey(new Date());

interface Store {
  app: AppState;
  hydrated: boolean;
  /** Events produced by the most recent session/feedback, keyed by activity id (in-memory only). */
  sessionEvents: Record<string, EngineEvent[]>;
  /** Events from the latest tick (season reset, decay, new week), shown once on Home. */
  tickEvents: EngineEvent[];

  tick: () => void;
  onboard: (a: E.OnboardingAnswers, overrides?: Partial<Profile>) => void;
  completeSession: (input: E.SessionInput) => string;
  submitFeedback: (activityId: string, feel: Feel, soreness: Soreness) => string | null;
  claimRestDay: () => EngineEvent[];
  moveSession: (id: string, to: DateKey) => void;
  dropSession: (id: string) => void;
  skipSession: (id: string) => void;
  swapForMobility: (id: string) => void;
  pausePlan: (days: number, reason: Pause['reason']) => void;
  endPause: () => void;
  updateProfile: (patch: Partial<Profile>) => void;
  setHealthConnected: (connected: boolean) => EngineEvent[];
  setRecovery: (r: RecoverySnapshot) => void;
  markHealthSynced: (activityId: string) => void;
  patchActivity: (activityId: string, patch: { avgHr?: number; maxHr?: number; hrSource?: 'strap' | 'health'; stravaId?: string }) => void;
  importHistory: (runs: ImportedRun[], streams?: Record<string, Stream>) => { added: number; text: string };
  attachAnalysis: (importedRunId: string, analysis: RunAnalysis | null, streamId?: string, route?: RoutePoint[]) => void;
  countImportedRun: (importedRunId: string, sessionId: string | null) => void;
  dismissMatch: (importedRunId: string) => void;
  dismissNotice: (id: string) => void;
  savePersonalBest: (pb: { distance: RaceDistance; timeSec: number }) => void;
  saveRace: (race: Race) => void;
  setPlanStart: (date: DateKey) => void;
  removeRace: (id: string) => void;
  clearTickEvents: () => void;
  resetAll: () => void;
}

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      app: E.createInitialState(today()),
      hydrated: false,
      sessionEvents: {},
      tickEvents: [],

      tick: () => {
        const r = E.tick(get().app, today());
        set((s) => ({ app: r.state, tickEvents: [...s.tickEvents, ...r.events.filter((e) => e.type !== 'xp')] }));
      },
      onboard: (a, overrides) => set({ app: E.onboard(get().app, a, today(), overrides) }),
      completeSession: (input) => {
        const r = E.completeSession(get().app, input, today());
        set((s) => ({ app: r.state, sessionEvents: { ...s.sessionEvents, [r.activity.id]: r.events } }));
        return r.activity.id;
      },
      submitFeedback: (activityId, feel, soreness) => {
        const r = E.submitFeedback(get().app, activityId, feel, soreness, today());
        set((s) => ({
          app: r.state,
          sessionEvents: { ...s.sessionEvents, [activityId]: [...(s.sessionEvents[activityId] ?? []), ...r.events] },
        }));
        return r.note;
      },
      claimRestDay: () => {
        const r = E.claimRestDay(get().app, today());
        set({ app: r.state });
        return r.events;
      },
      moveSession: (id, to) => set({ app: E.moveSession(get().app, id, to, today()) }),
      dropSession: (id) => set({ app: E.dropSession(get().app, id) }),
      skipSession: (id) => set({ app: E.skipSession(get().app, id) }),
      swapForMobility: (id) => set({ app: E.swapForMobility(get().app, id) }),
      pausePlan: (days, reason) => set({ app: E.pausePlan(get().app, today(), days, reason) }),
      endPause: () => set({ app: E.endPause(get().app, today()) }),
      updateProfile: (patch) => set({ app: E.updateProfile(get().app, patch, today()) }),
      setHealthConnected: (connected) => {
        const r = E.setHealthConnected(get().app, connected, today());
        set({ app: r.state });
        return r.events;
      },
      setRecovery: (r) => set({ app: E.setRecovery(get().app, r) }),
      markHealthSynced: (id) => set({ app: E.markHealthSynced(get().app, id) }),
      patchActivity: (id, patch) =>
        set((s) => ({ app: { ...s.app, activities: s.app.activities.map((a) => (a.id === id ? { ...a, ...patch } : a)) } })),
      dismissNotice: (id) => set({ app: E.dismissNotice(get().app, id) }),
      countImportedRun: (id, sessionId) => {
        const run = (get().app.importedRuns ?? []).find((x) => x.id === id);
        const r = E.countImportedRun(get().app, id, sessionId, today(), loadStream(run?.streamId) ?? undefined);
        set((st) => ({ app: r.state, sessionEvents: r.activityId ? { ...st.sessionEvents, [r.activityId]: r.events } : st.sessionEvents }));
      },
      dismissMatch: (id) => set({ app: E.dismissMatch(get().app, id) }),
      importHistory: (runs, streams = {}) => {
        const r = E.importHistory(get().app, runs, today(), streams);
        set({ app: r.state });
        const ev = r.events.find((e) => e.type === 'history_imported');
        return { added: r.added, text: ev && ev.type === 'history_imported' ? ev.text : '' };
      },
      attachAnalysis: (id, analysis, streamId, route) => set({ app: E.attachAnalysis(get().app, id, analysis, streamId, route) }),
      savePersonalBest: (pb) => set({ app: E.savePersonalBest(get().app, pb, today()).state }),
      saveRace: (race) => set({ app: E.saveRace(get().app, race, today()) }),
      setPlanStart: (date) => set({ app: E.setPlanStart(get().app, date, today()) }),
      removeRace: (id) => set({ app: E.removeRace(get().app, id, today()) }),
      clearTickEvents: () => set({ tickEvents: [] }),
      resetAll: () => set({ app: E.createInitialState(today()), sessionEvents: {}, tickEvents: [] }),
    }),
    {
      name: 'steady-app-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ app: s.app }),
      onRehydrateStorage: () => () => {
        useStore.setState({ hydrated: true });
        useStore.getState().tick();
      },
    },
  ),
);

export const useApp = () => useStore((s) => s.app);
