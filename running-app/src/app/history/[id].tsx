/**
 * Per-run deep dive: map, pace / heart-rate / elevation charts from the stored
 * stream, splits, HR zones and drift, best efforts inside the run, how it
 * compares with your similar runs, reps, and XP. Works for counted activities
 * and for history-only runs.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { LineChart } from '../../components/LineChart';
import { RepsTable } from '../../components/RepsTable';
import { RouteMap } from '../../components/RouteMap';
import { Body, Button, Card, Divider, H1, H3, Row, Screen, Small, Stat, StatRow } from '../../components/ui';
import { ZoneBar } from '../../components/ZoneBar';
import { allRuns, compareWithSimilar, hrSettings, isAllTimeBest, SOURCE_LABEL } from '../../domain/analysis';
import { formatShort, weekdayLong } from '../../domain/dates';
import { findSession } from '../../domain/engine';
import { formatDistance, formatDuration, METERS_PER_UNIT } from '../../domain/gps';
import { formatTime, paceLabel } from '../../domain/pace';
import { routineById } from '../../domain/strength';
import { analyseStream, chartSeries, EFFORT_LABEL, type EffortKey, routeFromStream, splitsFromStream, zoneOf } from '../../domain/streams';
import type { Units } from '../../domain/types';
import { loadStream } from '../../services/streamStore';
import { today as getToday, useStore } from '../../state/store';
import { useColors } from '../../theme';

const FEEL: Record<string, string> = { easy: 'Easy', just_right: 'Just right', hard: 'Hard' };
const SORE: Record<string, string> = { none: 'None', mild: 'Mild', noticeable: 'Noticeable' };

export default function RunDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useStore((s) => s.app);
  const c = useColors();
  const today = getToday();
  const runs = useMemo(() => allRuns(app), [app]);
  const run = runs.find((r) => r.id === id);
  const activity = app.activities.find((a) => a.id === (run?.activityId ?? id));
  const stream = useMemo(() => loadStream(run?.streamId), [run?.streamId]);
  const hr = useMemo(() => hrSettings(app, today), [app, today]);
  // Zones and load use today's HR settings, so recompute from the stream when we have it.
  const analysis = useMemo(() => (stream && hr ? analyseStream(stream, { hr }) : run?.analysis), [stream, hr, run?.analysis]);
  const series = useMemo(() => (stream ? chartSeries(stream, Math.max(15, Math.round((stream.t.at(-1) ?? 0) / 120))) : null), [stream]);
  const units: Units = app.profile?.units ?? 'km';
  const splits = useMemo(
    () => (stream ? splitsFromStream(stream, METERS_PER_UNIT[units]) : units === 'km' ? analysis?.splits : undefined),
    [stream, units, analysis],
  );
  const cmp = useMemo(() => (run ? compareWithSimilar(runs, run) : null), [runs, run]);

  if (!app.profile) return <Screen><Body>Not found.</Body></Screen>;
  if (!run && activity) return <StrengthDetail id={activity.id} />;
  if (!run) return <Screen><Body>Not found.</Body></Screen>;

  const pace = run.distanceM && run.distanceM > 200 ? run.durationSec / (run.distanceM / 1000) : null;
  const route = activity?.route?.length ? activity.route : stream ? routeFromStream(stream) : [];
  const target = activity?.plannedSessionId ? findSession(app, activity.plannedSessionId)?.session.targetPaceSecPerKm : undefined;
  const efforts = Object.entries(analysis?.bestEfforts ?? {}) as [EffortKey, number][];
  const paceFmt = (v: number) => paceLabel(v, units);
  const total = series?.x.at(-1) ?? run.durationSec;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: `${weekdayLong(run.date)}, ${formatShort(run.date)}` }} />
      <H1>{run.title}</H1>
      <Small>
        {run.source ? `${SOURCE_LABEL[run.source] ?? run.source} · ` : ''}
        {activity ? `${activity.plannedSessionId ? 'Planned session' : 'Extra run'} · +${activity.xpEarned} XP` : 'History (before your plan)'}
      </Small>
      {route.length > 1 ? <RouteMap route={route} hideEnds={app.profile.hideRouteEnds} height={240} /> : null}

      <Card>
        <StatRow>
          <Stat label="Distance" value={formatDistance(run.distanceM, units)} />
          <Stat label="Pace" value={pace ? `${paceLabel(pace, units)}/${units}` : '–'} />
          <Stat label="Moving time" value={formatDuration(run.durationSec)} />
        </StatRow>
        <StatRow>
          <Stat label="Avg HR" value={run.avgHr ? String(run.avgHr) : '–'} />
          <Stat label="Max HR" value={run.maxHr ? String(run.maxHr) : '–'} />
          <Stat label="Elevation" value={analysis?.elevGainM != null ? `${analysis.elevGainM} m` : '–'} />
        </StatRow>
        {analysis ? (
          <Small>
            Load {analysis.load}
            {analysis.loadFromHr ? ' (from heart rate)' : ' (estimated from pace)'}
            {analysis.elapsedSec > analysis.movingSec + 60 ? ` · ${formatDuration(analysis.elapsedSec - analysis.movingSec)} stopped` : ''}
          </Small>
        ) : null}
      </Card>

      {cmp && cmp.count >= 2 ? (
        <Card style={{ borderLeftColor: c.primary, borderLeftWidth: 4 }}>
          <H3>Compared with your similar runs</H3>
          <Small>
            {cmp.count} runs of about this distance in the last 6 months.
          </Small>
          {cmp.paceDeltaSec != null ? (
            <Body>
              • {Math.abs(cmp.paceDeltaSec) < 3 ? 'About your usual pace' : `${paceLabel(Math.abs(cmp.paceDeltaSec), units)} per ${units} ${cmp.paceDeltaSec < 0 ? 'faster' : 'slower'} than usual`}
              {cmp.rankByPace ? ` (#${cmp.rankByPace} of ${cmp.count + 1})` : ''}
            </Body>
          ) : null}
          {cmp.hrDelta != null ? <Body>• Heart rate {Math.abs(cmp.hrDelta) < 2 ? 'about the same' : `${Math.abs(cmp.hrDelta)} bpm ${cmp.hrDelta > 0 ? 'higher' : 'lower'}`}</Body> : null}
          {cmp.efficiencyDeltaPct != null && Math.abs(cmp.efficiencyDeltaPct) >= 2 ? (
            <Body>• Efficiency {cmp.efficiencyDeltaPct > 0 ? 'up' : 'down'} {Math.abs(cmp.efficiencyDeltaPct)}%{cmp.efficiencyDeltaPct > 0 ? ' — more speed per heartbeat' : ''}</Body>
          ) : null}
        </Card>
      ) : null}

      {series ? (
        <>
          <Card>
            <H3>Pace</H3>
            <LineChart values={series.pace} invert format={paceFmt} xLabels={['0:00', formatDuration(total)]} label="Pace" />
          </Card>
          {series.hr.some((v) => v != null) ? (
            <Card>
              <H3>Heart rate</H3>
              <LineChart values={series.hr} color={c.danger} minSpan={10} xLabels={['0:00', formatDuration(total)]} label="Heart rate" />
            </Card>
          ) : null}
          {series.alt.some((v) => v != null) ? (
            <Card>
              <H3>Elevation</H3>
              <LineChart values={series.alt} color={c.rest} format={(v) => `${Math.round(v)} m`} minSpan={20} xLabels={['0:00', formatDuration(total)]} label="Elevation" />
            </Card>
          ) : null}
        </>
      ) : !run.streamId ? (
        <Small>No detailed data for this run (only the summary was available from its source).</Small>
      ) : null}

      {analysis?.hrZoneSec ? (
        <Card>
          <H3>Heart-rate zones</H3>
          <ZoneBar zones={analysis.hrZoneSec} />
          {analysis.decouplingPct != null ? (
            <Small>
              Drift (pace vs heart rate, 2nd half vs 1st): {analysis.decouplingPct.toFixed(1)}%.{' '}
              {analysis.decouplingPct < 5 ? 'Steady — this pace is well within your endurance.' : analysis.decouplingPct < 10 ? 'Some drift — normal on long or warm runs.' : 'Big drift: the pace was a stretch for this duration, or heat / fuelling.'}
            </Small>
          ) : null}
          {hr && run.avgHr ? <Small>Average was {['recovery', 'easy', 'steady', 'threshold', 'max'][zoneOf(run.avgHr, hr.max, hr.rest)]} effort.</Small> : null}
        </Card>
      ) : null}

      {activity?.reps?.length ? (
        <Card>
          <RepsTable a={activity} units={units} target={target} />
        </Card>
      ) : null}

      {splits?.length ? (
        <Card>
          <H3>Splits</H3>
          <Row style={{ justifyContent: 'space-between' }}>
            <Small style={{ width: 44 }}>{units === 'km' ? 'Km' : 'Mile'}</Small>
            <Small style={{ flex: 1 }}>Pace</Small>
            <Small style={{ width: 50, textAlign: 'right' }}>HR</Small>
            <Small style={{ width: 50, textAlign: 'right' }}>Elev</Small>
          </Row>
          <Divider />
          {(() => {
            const paces = splits.map((s) => (s.durationSec / s.distanceM) * 1000);
            const fastest = Math.min(...paces);
            const slowest = Math.max(...paces);
            return splits.map((s, i) => {
              const p = paces[i];
              const w = slowest > fastest ? 0.35 + 0.65 * ((slowest - p) / (slowest - fastest)) : 1;
              return (
                <Row key={s.index} style={{ justifyContent: 'space-between', flexWrap: 'nowrap', paddingVertical: 2 }}>
                  <Small muted={false} style={{ width: 44 }}>
                    {s.distanceM < METERS_PER_UNIT[units] - 1 ? (s.distanceM / METERS_PER_UNIT[units]).toFixed(2) : String(s.index)}
                  </Small>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ height: 8, borderRadius: 4, backgroundColor: c.primary, opacity: p === fastest ? 1 : 0.55, width: `${w * 60}%` }} />
                    <Small muted={false}>{paceLabel(p, units)}</Small>
                  </View>
                  <Small style={{ width: 50, textAlign: 'right' }}>{s.avgHr ?? '–'}</Small>
                  <Small style={{ width: 50, textAlign: 'right' }}>{s.elevGainM != null ? `+${s.elevGainM}` : '–'}</Small>
                </Row>
              );
            });
          })()}
        </Card>
      ) : null}

      {efforts.length ? (
        <Card>
          <H3>Best efforts in this run</H3>
          {efforts.map(([k, sec]) => (
            <Row key={k} style={{ justifyContent: 'space-between' }}>
              <Body style={{ width: 80 }}>{EFFORT_LABEL[k]}</Body>
              <Body style={{ fontVariant: ['tabular-nums'] }}>{formatTime(sec)}</Body>
              <Small style={{ width: 90, textAlign: 'right', color: c.primary, fontWeight: '700' }}>{isAllTimeBest(runs, run, k) ? '★ Best ever' : ''}</Small>
            </Row>
          ))}
        </Card>
      ) : null}

      {activity ? <ActivityExtras id={activity.id} /> : null}
    </Screen>
  );
}

function ActivityExtras({ id }: { id: string }) {
  const a = useStore((s) => s.app.activities.find((x) => x.id === id));
  if (!a) return null;
  return (
    <>
      {a.xpParts?.length ? (
        <Card>
          <H3>XP · {a.xpEarned}</H3>
          {a.xpParts.map((p, i) => (
            <Row key={i} style={{ justifyContent: 'space-between' }}>
              <Small muted={false}>{p.label}</Small>
              <Small muted={false}>
                {p.amount > 0 && i > 0 ? '+' : ''}
                {p.amount}
              </Small>
            </Row>
          ))}
        </Card>
      ) : null}
      <Card>
        <H3>Check-in</H3>
        {a.feel ? (
          <Row>
            <Body>Felt: {FEEL[a.feel]}</Body>
            <Body>· Soreness: {SORE[a.soreness ?? 'none']}</Body>
          </Row>
        ) : (
          <>
            <Small>No check-in logged. How it felt helps the plan adapt.</Small>
            <Button kind="secondary" title="Log how it felt" onPress={() => router.push(`/summary/${a.id}`)} />
          </>
        )}
      </Card>
      <Button kind="secondary" title="Share with friends" onPress={() => router.push(`/share/${a.id}`)} />
    </>
  );
}

function StrengthDetail({ id }: { id: string }) {
  const a = useStore((s) => s.app.activities.find((x) => x.id === id))!;
  const routine = routineById(a.routineId);
  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: `${weekdayLong(a.date)}, ${formatShort(a.date)}` }} />
      <H1>{a.title}</H1>
      <Small>
        {a.plannedSessionId ? 'Planned session' : 'Extra session'} · +{a.xpEarned} XP · {formatDuration(a.durationSec)}
      </Small>
      {routine ? (
        <Card>
          <H3>{routine.title}</H3>
          {routine.exercises.map((e) => (
            <Small key={e.name}>• {e.name} — {e.dose}</Small>
          ))}
        </Card>
      ) : null}
      <ActivityExtras id={a.id} />
    </Screen>
  );
}
