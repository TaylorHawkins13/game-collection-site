/**
 * Planned session. Runs are recorded in the runner's own app (watch, Strava,
 * phone app) and arrive by sync; this screen explains the session and its
 * targets. Strength / mobility sessions keep a simple checklist, since they're
 * often not recorded anywhere.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { sessionSubtitle } from '../../components/SessionCard';
import { Body, Button, Card, Chip, H1, H2, H3, Row, Screen, Small } from '../../components/ui';
import { toDateKey } from '../../domain/dates';
import { findSession } from '../../domain/engine';
import { currentPaces } from '../../domain/fitness';
import { formatDuration } from '../../domain/gps';
import { paceLabel } from '../../domain/pace';
import { routineById } from '../../domain/strength';
import type { PlannedSession, WalkRunStructure } from '../../domain/types';
import { runAutoImport } from '../../services/autoImport';
import { cancelTodayNudge } from '../../services/notifications';
import { syncActivityToHealth } from '../../services/sync';
import { useStore } from '../../state/store';
import { space, useColors } from '../../theme';

function close() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

const sec = (s: number) => (s < 60 ? `${s} sec` : s % 60 ? `${Math.floor(s / 60)}½ min` : `${s / 60} min`);

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useStore((s) => s.app);
  const session = id ? findSession(app, id)?.session ?? null : null;
  if (!session) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Body>That session isn’t in your plan any more.</Body>
        <Button title="Back" onPress={close} />
      </Screen>
    );
  }
  return session.kind === 'strength' ? <StrengthSession session={session} /> : <RunSession session={session} />;
}

function Structure({ w, kind, target, units }: { w: WalkRunStructure; kind: 'walkrun' | 'tempo' | 'intervals' | 'hills'; target?: number; units: 'km' | 'mi' }) {
  const hard = kind === 'walkrun' ? 'run' : kind === 'tempo' ? 'comfortably hard' : kind === 'hills' ? 'strong uphill' : 'at about 5K effort';
  const easy = kind === 'walkrun' ? 'walk' : kind === 'hills' ? 'jog back down' : 'easy jog';
  return (
    <Card>
      <H3>How it goes</H3>
      <Body>
        • {w.warmupMin} min {kind === 'walkrun' ? 'walk' : 'easy jog'} to warm up
      </Body>
      <Body>
        • {w.repeats} × {sec(w.runSec)} {hard}
        {target ? ` (~${paceLabel(target, units)}/${units})` : ''}, {sec(w.walkSec)} {easy} between
      </Body>
      <Body>• {w.cooldownMin} min easy to cool down</Body>
      <Small>Set it up as an interval workout on your watch if it supports that, or just follow the times.</Small>
    </Card>
  );
}

function RunSession({ session }: { session: PlannedSession }) {
  const c = useColors();
  const app = useStore((s) => s.app);
  const p = app.profile!;
  const units = p.units;
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const done = session.status === 'completed';

  const sync = async () => {
    setSyncing(true);
    setMsg(null);
    const counted = await runAutoImport().catch(() => []);
    setSyncing(false);
    const s = findSession(useStore.getState().app, session.id)?.session;
    if (s?.status === 'completed' && s.activityId) router.replace(`/summary/${s.activityId}`);
    else setMsg(counted.length ? 'Synced — that run was counted elsewhere in your plan.' : 'No new run found yet. Watch apps can take a few minutes to sync to your health app or Strava.');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Small>{session.runType === 'race' ? 'Race' : 'Planned run'}</Small>
        <Button kind="ghost" title="Close" onPress={close} />
      </Row>
      <H1>{session.title}</H1>
      <Body muted>{sessionSubtitle(session, p, currentPaces(app))}</Body>
      {session.walkRun ? <Structure w={session.walkRun} kind="walkrun" units={units} /> : null}
      {session.workout ? (
        <Structure w={session.workout} kind={session.runType === 'tempo' ? 'tempo' : session.runType === 'hills' ? 'hills' : 'intervals'} target={session.targetPaceSecPerKm} units={units} />
      ) : null}
      {session.note ? <Small style={{ fontStyle: 'italic' }}>{session.note}</Small> : null}

      <Card style={{ borderLeftColor: c.primary, borderLeftWidth: 4 }}>
        <H3>{done ? 'Done ✓' : 'Record it in your usual app'}</H3>
        <Small>
          {done
            ? 'This session is ticked off. Open it for the full analysis.'
            : 'Use your watch, Strava or any running app. When the run reaches your health app or Strava, Steady matches it to this session, awards XP and analyses it.'}
        </Small>
        {done && session.activityId ? (
          <Button title="See the analysis" onPress={() => router.replace(`/history/${session.activityId}`)} />
        ) : (
          <Button big title={syncing ? 'Syncing…' : 'I’ve done it — sync now'} onPress={() => void sync()} disabled={syncing} />
        )}
        {msg ? <Small muted={false}>{msg}</Small> : null}
      </Card>
      <Small style={{ textAlign: 'center' }}>Not connected yet? Add a source in Profile → Plan & settings → Sources.</Small>
    </Screen>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function StrengthSession({ session }: { session: PlannedSession }) {
  const c = useColors();
  const completeSession = useStore((s) => s.completeSession);
  const routine = routineById(session.routineId);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [done, setDone] = useState<number[]>([]);
  const now = useNow(startedAt !== null);
  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;
  const finished = session.status === 'completed';

  const save = () => {
    const end = Date.now();
    const activityId = completeSession({
      plannedSessionId: session.id,
      kind: 'strength',
      title: session.title,
      startedAt: startedAt ?? end - session.durationMin * 60_000,
      endedAt: end,
      durationSec: startedAt ? (end - startedAt) / 1000 : session.durationMin * 60,
      routineId: session.routineId,
    });
    void cancelTodayNudge(toDateKey());
    void syncActivityToHealth(activityId);
    router.replace(`/summary/${activityId}`);
  };
  const toggle = (i: number) => setDone((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]));

  return (
    <Screen edges={['top', 'bottom']}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Small>{session.replacedFrom ? 'Swapped in for a run' : session.optional ? 'Optional session' : 'Planned session'}</Small>
        <Button kind="ghost" title="Close" onPress={close} />
      </Row>
      <H1>{session.title}</H1>
      <Body muted>{sessionSubtitle(session, useStore.getState().app.profile, currentPaces(useStore.getState().app))}</Body>
      {startedAt ? <H2>{formatDuration(elapsed)}</H2> : null}
      {routine?.exercises.map((e, i) => {
        const checked = done.includes(i);
        return (
          <Card key={e.name} onPress={startedAt ? () => toggle(i) : undefined} style={checked ? { backgroundColor: c.primarySoft } : undefined}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <View style={{ flex: 1 }}>
                <H3>{e.name}</H3>
                <Small>
                  {e.dose} · {e.cue}
                </Small>
              </View>
              {startedAt ? <Chip label={checked ? '✓' : ' '} selected={checked} onPress={() => toggle(i)} /> : null}
            </Row>
          </Card>
        );
      })}
      {finished ? (
        <Small style={{ textAlign: 'center' }}>Already done ✓</Small>
      ) : startedAt ? (
        <Button big title={done.length === (routine?.exercises.length ?? 0) ? 'Finish session' : 'Finish (that’s enough today)'} onPress={save} />
      ) : (
        <View style={{ gap: space.sm }}>
          <Button big title="Start" onPress={() => setStartedAt(Date.now())} />
          <Button kind="ghost" title="I did it already — mark as done" onPress={save} />
        </View>
      )}
      <Small style={{ textAlign: 'center' }}>Recorded it on your watch instead? It’ll count automatically when it syncs.</Small>
    </Screen>
  );
}
