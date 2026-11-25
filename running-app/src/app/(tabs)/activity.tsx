/**
 * Analysis: everything Steady learns from the runs you sync. Four views —
 * Overview (volume, load, insights), Fitness (trend, predictions, best efforts,
 * easy pace), Heart rate (zones, efficiency, drift) and Runs (the list → deep dive).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BarChart } from '../../components/BarChart';
import { LineChart } from '../../components/LineChart';
import { RouteMap } from '../../components/RouteMap';
import { Body, Button, Card, Chip, H1, H3, Row, Screen, SectionTitle, Small, Stat, StatRow } from '../../components/ui';
import { ZoneBar } from '../../components/ZoneBar';
import {
  allRuns,
  bestEfforts,
  easyPaceTrend,
  easyShare,
  efficiencyTrend,
  fitnessSeries,
  hrSettings,
  insights,
  loadSummary,
  predictions,
  trendChange,
  weekly,
  weeklyZones,
  SOURCE_LABEL,
  type LoadStatus,
  type RunRecord,
} from '../../domain/analysis';
import { addDays, formatShort, weekdayShort } from '../../domain/dates';
import { currentFiveK } from '../../domain/fitness';
import { formatDistance, formatDuration, METERS_PER_UNIT } from '../../domain/gps';
import { formatTime, paceLabel } from '../../domain/pace';
import { EFFORT_LABEL } from '../../domain/streams';
import type { Units } from '../../domain/types';
import { today as getToday, useStore } from '../../state/store';
import { space, useColors } from '../../theme';

type View_ = 'overview' | 'fitness' | 'hr' | 'runs';
const VIEWS: { id: View_; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'hr', label: 'Heart rate' },
  { id: 'runs', label: 'Runs' },
];

export default function AnalysisTab() {
  const app = useStore((s) => s.app);
  const [view, setView] = useState<View_>('overview');
  const today = getToday();
  const runs = useMemo(() => allRuns(app), [app]);
  const units = app.profile?.units ?? 'km';

  return (
    <Screen>
      <H1>Analysis</H1>
      <Row>
        {VIEWS.map((v) => (
          <Chip key={v.id} label={v.label} selected={view === v.id} onPress={() => setView(v.id)} />
        ))}
      </Row>
      {runs.length === 0 && view !== 'runs' ? (
        <Card>
          <H3>Sync a few runs to see your analysis</H3>
          <Small>Record runs in whatever you already use (watch, Strava, phone app). Steady pulls them in and analyses load, pace, fitness and heart rate.</Small>
          <Button title="Sync runs" onPress={() => router.push('/sync')} />
        </Card>
      ) : view === 'overview' ? (
        <Overview runs={runs} units={units} today={today} />
      ) : view === 'fitness' ? (
        <Fitness runs={runs} units={units} today={today} />
      ) : view === 'hr' ? (
        <HeartRate runs={runs} today={today} />
      ) : (
        <Runs runs={runs} units={units} />
      )}
    </Screen>
  );
}

const STATUS_COLOR = (c: ReturnType<typeof useColors>): Record<LoadStatus, string> => ({
  low: c.rest,
  steady: c.primary,
  building: c.accent,
  spike: c.danger,
  not_enough: c.textMuted,
});
const STATUS_LABEL: Record<LoadStatus, string> = { low: 'Light', steady: 'Sweet spot', building: 'Building fast', spike: 'Spike', not_enough: 'Learning' };

function Overview({ runs, units, today }: { runs: RunRecord[]; units: Units; today: string }) {
  const c = useColors();
  const app = useStore((s) => s.app);
  const [metric, setMetric] = useState<'distance' | 'time' | 'load'>('distance');
  const weeks = useMemo(() => weekly(runs, today, 12), [runs, today]);
  const load = useMemo(() => loadSummary(runs, today), [runs, today]);
  const tips = useMemo(() => insights(app, today), [app, today]);
  const thisWeek = weeks[weeks.length - 1];
  const avg = weeks.slice(-5, -1);
  const avgDist = avg.reduce((s, w) => s + w.distanceM, 0) / Math.max(1, avg.length);
  const consistentWeeks = weeks.filter((w) => w.runs >= 2).length;
  const bars = weeks.map((w, i) => ({
    label: i === weeks.length - 1 ? 'Now' : (weeks.length - 1 - i) % 4 === 0 ? formatShort(w.start) : '',
    value: metric === 'distance' ? w.distanceM / METERS_PER_UNIT[units] : metric === 'time' ? w.movingSec / 60 : w.load,
  }));
  const fmt = (v: number) => (metric === 'distance' ? `${v.toFixed(1)} ${units}` : metric === 'time' ? `${Math.round(v)} min` : `${Math.round(v)}`);

  return (
    <>
      {tips.length ? (
        <Card style={{ borderLeftColor: c.primary, borderLeftWidth: 4 }}>
          <H3>What stands out</H3>
          {tips.map((t, i) => (
            <Body key={i}>• {t}</Body>
          ))}
        </Card>
      ) : null}
      <Card>
        <H3>This week</H3>
        <StatRow>
          <Stat label="Distance" value={formatDistance(thisWeek.distanceM, units)} />
          <Stat label="Time" value={formatDuration(thisWeek.movingSec)} />
          <Stat label="Runs" value={String(thisWeek.runs)} />
        </StatRow>
        {avgDist > 0 ? <Small>Your 4-week average is {formatDistance(avgDist, units)} a week.</Small> : null}
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>Last 12 weeks</H3>
          <Row>
            <Chip label={units} selected={metric === 'distance'} onPress={() => setMetric('distance')} />
            <Chip label="Time" selected={metric === 'time'} onPress={() => setMetric('time')} />
            <Chip label="Load" selected={metric === 'load'} onPress={() => setMetric('load')} />
          </Row>
        </Row>
        <BarChart bars={bars} format={fmt} />
        <Small>
          {consistentWeeks} of 12 weeks with 2+ runs. Longest run this week: {thisWeek.longestSec ? formatDuration(thisWeek.longestSec) : '–'}.
        </Small>
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>Training load</H3>
          <View style={{ backgroundColor: STATUS_COLOR(c)[load.status], borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
            <Small style={{ color: '#fff', fontWeight: '700' }}>{STATUS_LABEL[load.status]}</Small>
          </View>
        </Row>
        {load.ratio != null ? (
          <>
            <LoadGauge ratio={load.ratio} />
            <StatRow>
              <Stat label="Last 7 days" value={String(Math.round(load.acute))} />
              <Stat label="Usual week" value={String(Math.round(load.chronic))} />
              <Stat label="Ratio" value={load.ratio.toFixed(2)} />
            </StatRow>
          </>
        ) : null}
        <Small>{load.text}</Small>
        <Small>Load = how hard × how long. With heart rate it uses TRIMP; without, it estimates from pace.</Small>
      </Card>
    </>
  );
}

/** Acute:chronic ratio on a 0.4–2.0 scale with the 0.8–1.3 sweet spot shaded. */
function LoadGauge({ ratio }: { ratio: number }) {
  const c = useColors();
  const pos = (r: number) => `${((Math.max(0.4, Math.min(2, r)) - 0.4) / 1.6) * 100}%` as const;
  return (
    <View style={{ height: 22, justifyContent: 'center', marginVertical: space.sm }} accessible accessibilityLabel={`Load ratio ${ratio.toFixed(2)}; sweet spot 0.8 to 1.3`}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.surfaceAlt }} />
      <View style={{ position: 'absolute', left: pos(0.8), width: `${(0.5 / 1.6) * 100}%`, height: 8, backgroundColor: c.primarySoft }} />
      <View style={{ position: 'absolute', left: pos(1.5), right: 0, height: 8, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: c.danger, opacity: 0.25 }} />
      <View style={{ position: 'absolute', left: pos(ratio), marginLeft: -2, width: 4, height: 22, borderRadius: 2, backgroundColor: c.text }} />
    </View>
  );
}

function Fitness({ runs, units, today }: { runs: RunRecord[]; units: Units; today: string }) {
  const app = useStore((s) => s.app);
  const [range, setRange] = useState<'all' | '90'>('all');
  const hr = useMemo(() => hrSettings(app, today), [app, today]);
  const five = currentFiveK(app);
  const series = useMemo(() => fitnessSeries(app), [app]);
  const preds = predictions(five);
  const efforts = useMemo(() => bestEfforts(runs, range === '90' ? addDays(today, -90) : undefined), [runs, range, today]);
  const easy = useMemo(() => easyPaceTrend(runs, hr, today, 12), [runs, hr, today]);
  const easyChange = trendChange(easy);
  const pace = (s: number) => `${paceLabel(s, units)}/${units}`;

  return (
    <>
      <Card>
        <H3>Race predictions</H3>
        {preds.length ? (
          <>
            <StatRow>
              {preds.map((p) => (
                <Stat key={p.distance} label={p.label === 'Half marathon' ? 'Half' : p.label} value={formatTime(p.sec)} />
              ))}
            </StatRow>
            <Small>From your current fitness, which updates as you sync runs and log PBs. Assumes training for the distance.</Small>
          </>
        ) : (
          <Small>Add a PB or sync a few harder runs and Steady will predict your race times.</Small>
        )}
      </Card>
      {series.length >= 2 ? (
        <Card>
          <H3>Fitness trend (5K equivalent)</H3>
          <LineChart values={series.map((s) => s.fiveKSec)} invert dots format={formatTime} xLabels={[formatShort(series[0].date), formatShort(series[series.length - 1].date)]} label="5K equivalent" />
          <Small>Higher = faster.</Small>
        </Card>
      ) : null}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>Best efforts</H3>
          <Row>
            <Chip label="All time" selected={range === 'all'} onPress={() => setRange('all')} />
            <Chip label="90 days" selected={range === '90'} onPress={() => setRange('90')} />
          </Row>
        </Row>
        {efforts.length ? (
          efforts.map((e) => (
            <Pressable key={e.key} onPress={() => router.push(`/history/${e.runId}`)} accessibilityRole="button">
              <Row style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                <Body style={{ width: 70, fontWeight: '600' }}>{EFFORT_LABEL[e.key]}</Body>
                <Body style={{ fontVariant: ['tabular-nums'] }}>{formatTime(e.sec)}</Body>
                <Small>
                  {formatShort(e.date)} ›
                </Small>
              </Row>
            </Pressable>
          ))
        ) : (
          <Small>Best efforts come from synced runs with GPS or distance data.</Small>
        )}
        <Small>The fastest stretch of each distance inside any run — not just whole races.</Small>
      </Card>
      <Card>
        <H3>Easy-run pace</H3>
        <LineChart values={easy.map((p) => p.value)} invert dots format={pace} xLabels={['12 wk ago', 'Now']} label="Easy pace" />
        <Small>
          {easyChange == null
            ? `Weekly median pace of your easy runs${hr ? ' (heart rate in Z1–Z2)' : ''}.`
            : easyChange < -1
              ? `${Math.abs(easyChange)}% quicker at the same easy effort — that’s aerobic fitness.`
              : easyChange > 1
                ? `${easyChange}% slower lately. Heat, hills, tiredness or simply running easier all show up here.`
                : 'Holding steady.'}
        </Small>
      </Card>
    </>
  );
}

function HeartRate({ runs, today }: { runs: RunRecord[]; today: string }) {
  const app = useStore((s) => s.app);
  const hr = useMemo(() => hrSettings(app, today), [app, today]);
  const zones = useMemo(() => weeklyZones(runs, today, 4), [runs, today]);
  const total = zones.reduce<number[]>((acc, w) => acc.map((v, i) => v + w.zones[i]), [0, 0, 0, 0, 0]);
  const share = easyShare(runs, today);
  const eff = useMemo(() => efficiencyTrend(runs, today, 12), [runs, today]);
  const effChange = trendChange(eff);
  const longRuns = runs.filter((r) => r.analysis?.decouplingPct != null && r.durationSec >= 50 * 60).slice(0, 5);

  if (!hr) {
    return (
      <Card>
        <H3>No heart-rate data yet</H3>
        <Small>Sync runs recorded with a watch or chest strap, or set your max heart rate in Profile → Plan & settings.</Small>
      </Card>
    );
  }
  return (
    <>
      <Card>
        <H3>Time in zones · last 4 weeks</H3>
        <ZoneBar zones={total} />
        {share != null ? (
          <Small>
            {share}% easy (Z1–Z2). {share >= 75 ? 'Nicely polarised — most of your running is easy.' : 'Most coaches aim for about 80% easy.'}
          </Small>
        ) : null}
        <Small>
          Zones from max HR {hr.max}
          {app.profile?.hrMax ? '' : ' (highest seen in recent runs)'} · resting {hr.rest}. Change in Profile → Plan & settings.
        </Small>
      </Card>
      <Card>
        <H3>Aerobic efficiency</H3>
        <LineChart values={eff.map((p) => p.value)} dots format={(v) => v.toFixed(2)} xLabels={['12 wk ago', 'Now']} label="Efficiency" />
        <Small>
          Metres per minute per heartbeat. Rising means you cover more ground for the same effort.
          {effChange != null && Math.abs(effChange) >= 2 ? ` ${effChange > 0 ? 'Up' : 'Down'} ${Math.abs(effChange)}% over 12 weeks.` : ''}
        </Small>
      </Card>
      {longRuns.length ? (
        <Card>
          <H3>Heart-rate drift on longer runs</H3>
          {longRuns.map((r) => (
            <Pressable key={r.id} onPress={() => router.push(`/history/${r.id}`)} accessibilityRole="button">
              <Row style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                <Body style={{ flex: 1 }} >
                  {formatShort(r.date)} · {formatDuration(r.durationSec)}
                </Body>
                <Body style={{ fontWeight: '700' }}>{r.analysis!.decouplingPct!.toFixed(1)}%</Body>
              </Row>
            </Pressable>
          ))}
          <Small>Under 5% on a steady run means good endurance at that pace. Higher = the pace was a stretch, or heat / fuelling.</Small>
        </Card>
      ) : null}
    </>
  );
}

function Runs({ runs, units }: { runs: RunRecord[]; units: Units }) {
  const c = useColors();
  const app = useStore((s) => s.app);
  const [kind, setKind] = useState<'run' | 'strength'>('run');
  const [limit, setLimit] = useState(30);
  const strength = useMemo(() => app.activities.filter((a) => a.kind === 'strength').sort((a, b) => b.startedAt - a.startedAt), [app.activities]);
  return (
    <>
      <Row>
        <Chip label={`Runs (${runs.length})`} selected={kind === 'run'} onPress={() => setKind('run')} />
        <Chip label={`Strength (${strength.length})`} selected={kind === 'strength'} onPress={() => setKind('strength')} />
        <View style={{ flex: 1 }} />
        <Button kind="ghost" title="Sync" onPress={() => router.push('/sync')} />
      </Row>
      {kind === 'run' && runs.length === 0 ? <Body muted>No runs yet. Sync from your watch, Strava or a file.</Body> : null}
      {kind === 'strength' && strength.length === 0 ? <Body muted>No strength sessions yet.</Body> : null}
      {kind === 'run'
        ? runs.slice(0, limit).map((r) => {
            const a = r.activityId ? app.activities.find((x) => x.id === r.activityId) : undefined;
            const pace = r.distanceM && r.distanceM > 200 ? r.durationSec / (r.distanceM / 1000) : null;
            return (
              <Pressable key={r.id} onPress={() => router.push(`/history/${r.id}`)} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                <View style={{ backgroundColor: c.surface, marginHorizontal: -space.lg }}>
                  <View style={{ padding: space.lg, gap: space.sm }}>
                    <Row style={{ flexWrap: 'nowrap' }}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="walk-outline" size={18} color={c.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Small>
                          {weekdayShort(r.date)} {formatShort(r.date)}
                          {r.source ? ` · ${SOURCE_LABEL[r.source] ?? r.source}` : ''}
                          {a ? (a.plannedSessionId ? ' · planned' : ' · extra') : ' · history'}
                        </Small>
                      </View>
                      {a ? <Small style={{ color: c.primary, fontWeight: '700' }}>+{a.xpEarned} XP</Small> : null}
                    </Row>
                    <H3 style={{ fontSize: 18 }}>{r.title}</H3>
                    <StatRow>
                      <Stat label="Distance" value={formatDistance(r.distanceM, units)} />
                      {pace ? <Stat label={`Pace /${units}`} value={paceLabel(pace, units)} /> : null}
                      <Stat label="Time" value={formatDuration(r.durationSec)} />
                      {r.avgHr ? <Stat label="Avg HR" value={String(r.avgHr)} /> : null}
                    </StatRow>
                  </View>
                  {a?.route?.length ? <RouteMap route={a.route} hideEnds={app.profile?.hideRouteEnds ?? true} height={140} thumbnail /> : null}
                </View>
              </Pressable>
            );
          })
        : strength.map((a) => (
            <Card key={a.id} onPress={() => router.push(`/history/${a.id}`)}>
              <Small>
                {weekdayShort(a.date)} {formatShort(a.date)} · +{a.xpEarned} XP
              </Small>
              <H3>{a.title}</H3>
              <Small>{formatDuration(a.durationSec)}</Small>
            </Card>
          ))}
      {kind === 'run' && runs.length > limit ? <Button kind="ghost" title={`Show more (${runs.length - limit})`} onPress={() => setLimit((l) => l + 50)} /> : null}
      <SectionTitle> </SectionTitle>
    </>
  );
}
