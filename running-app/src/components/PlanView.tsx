/** Plan & settings: adjust the plan, pause for life, reminders, run options, health, data. */
import { router } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Switch, View } from 'react-native';
import { CustomWeekEditor } from './CustomWeekEditor';
import { DatePicker, startOptions } from './DatePicker';
import { PbEditor } from './PbEditor';
import { currentWeek, templateFromWeek } from '../domain/plan';
import { phaseFor, phaseLabel, upcomingRaces } from '../domain/races';
import { formatDistance } from '../domain/gps';
import { Body, Button, Card, Chip, Divider, H3, Option, OptionGroup, Row, Screen, SectionTitle, Small } from './ui';
import { goalLabel, goalsFor } from '../goals';
import { currentPaces, direction } from '../domain/fitness';
import { formatTime, paceLabel } from '../domain/pace';
import type { FitnessReason } from '../domain/types';

const REASON: Record<FitnessReason, string> = {
  pb: 'Set from your PBs',
  estimated: 'Estimated from your first runs',
  faster_run: 'Faster run / new PB',
  workouts_easy: 'Workouts felt easy',
  easy_trend: 'Easy runs getting quicker',
  workouts_hard: 'Workouts felt hard',
  easy_struggle: 'Easy runs felt hard',
  break: 'Time off running',
  history: 'Imported run history',
};
import { formatShort, weekdayName, weekdayShort } from '../domain/dates';
import { activePause, previewNextWeek } from '../domain/engine';
import type { ExperienceLevel, Pause, Profile } from '../domain/types';
import { confirmDialog } from '../services/dialog';
import { health } from '../services/health';
import { connectStrava, disconnectStrava, importFromStrava, stravaConfigured } from '../services/strava';
import { requestNotificationPermission, scheduleReminders } from '../services/notifications';
import { refreshRecovery } from '../services/sync';
import { deleteAllStreams } from '../services/streamStore';
import { importRuns, reanalyseAll } from '../services/autoImport';
import { hrSettings } from '../domain/analysis';
import { today as getToday, useStore } from '../state/store';
import { space, useColors } from '../theme';

const LEVEL_LABEL: Record<ExperienceLevel, string> = {
  new: 'New to running',
  returning: 'Returning',
  consistent: 'Already consistent',
  experienced: 'Experienced',
};

function Toggle({ label, help, value, onChange }: { label: string; help?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
      <View style={{ flex: 1 }}>
        <H3>{label}</H3>
        {help ? <Small>{help}</Small> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </Row>
  );
}

function Stepper({ label, value, min, max, onChange, format }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
      <H3>{label}</H3>
      <Row>
        <Button kind="secondary" title="−" onPress={() => onChange(Math.max(min, value - 1))} disabled={value <= min} />
        <Body style={{ minWidth: 56, textAlign: 'center' }}>{format ? format(value) : value}</Body>
        <Button kind="secondary" title="+" onPress={() => onChange(Math.min(max, value + 1))} disabled={value >= max} />
      </Row>
    </Row>
  );
}

const fmtTime = (h: number, m: number) => `${h}:${String(m).padStart(2, '0')}`;

export function PlanView({ header }: { header: ReactNode }) {
  const c = useColors();
  const app = useStore((s) => s.app);
  const s = useStore.getState();
  const p = app.profile!;
  const today = getToday();
  const pause = activePause(app, today);
  const preview = previewNextWeek(app, today);
  const [pauseReason, setPauseReason] = useState<Pause['reason']>('busy');
  const [healthMsg, setHealthMsg] = useState<string | null>(null);
  const [showGoals, setShowGoals] = useState(false);
  const [editStart, setEditStart] = useState(false);
  const [newStart, setNewStart] = useState(today);
  const [importing, setImporting] = useState<'health' | 'strava' | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const runImport = async (from: 'health' | 'strava') => {
    setImporting(from);
    setImportMsg(null);
    try {
      const since = Date.now() - 183 * 86_400_000;
      if (from === 'health' && !app.health.connected) {
        const ok = await health.connect().catch(() => false);
        if (!ok) throw new Error(`Allow ${health.name} access first.`);
        s.setHealthConnected(true);
      }
      const runs = from === 'health' ? await health.importRuns(since) : await importFromStrava(since);
      // Summaries for everything; detailed analysis for the newest now, the rest a few at a time on later syncs.
      setImportMsg((await importRuns(runs)).text);
    } catch (e) {
      setImportMsg((e as Error).message);
    } finally {
      setImporting(null);
    }
  };
  const fitnessPaces = currentPaces(app);
  const autoHr = hrSettings({ ...app, profile: { ...p, hrMax: undefined, hrRest: undefined } }, today);
  const reanalyseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updateHr = (patch: Partial<Profile>) => {
    s.updateProfile(patch);
    if (reanalyseTimer.current) clearTimeout(reanalyseTimer.current);
    reanalyseTimer.current = setTimeout(reanalyseAll, 800);
  };

  const update = (patch: Partial<Profile>) => {
    s.updateProfile(patch);
    void scheduleReminders(useStore.getState().app, today).catch(() => undefined);
  };

  const shiftTime = (key: 'morningReminder' | 'afternoonNudge', deltaMin: number) => {
    const r = p[key];
    const total = (r.hour * 60 + r.minute + deltaMin + 24 * 60) % (24 * 60);
    update({ [key]: { ...r, hour: Math.floor(total / 60), minute: total % 60 } });
  };

  const maxRuns = p.level === 'new' ? 4 : 5;
  const toggleDay = (d: number) => {
    const cur = p.preferredDays;
    const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].slice(-p.runsPerWeek);
    update({ preferredDays: next.sort() });
  };

  return (
    <Screen>
      {header}

      <SectionTitle>Races</SectionTitle>
      {upcomingRaces(app.races, today).map((r) => (
        <Card key={r.id} onPress={() => router.push(`/race/${r.id}`)}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <View style={{ flex: 1 }}>
              <H3>{r.name}</H3>
              <Small>
                {weekdayShort(r.date)} {formatShort(r.date)} · {formatDistance(r.distanceM, p.units)} · {r.terrain.replace('_', '-')}
              </Small>
              <Small muted={false}>
                {r.pbAttempt ? 'PB attempt' : 'For fun / training'}
                {r.pbAttempt ? ` · ${phaseLabel(phaseFor(r, today))}` : ''}
              </Small>
            </View>
            <Small style={{ color: c.primary, fontWeight: '700' }}>Edit</Small>
          </Row>
        </Card>
      ))}
      {(app.races ?? []).filter((r) => r.result).slice(-3).reverse().map((r) => (
        <Card key={r.id}>
          <Small>
            ✓ {r.name} · {formatShort(r.date)} · finished in {formatTime(r.result!.timeSec)}
          </Small>
        </Card>
      ))}
      <Button kind="secondary" title="+ Add a race" onPress={() => router.push('/race/new')} />

      <SectionTitle>Plan start</SectionTitle>
      <Card>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <H3>
              {app.plan && app.plan.startDate > today ? 'Starts' : 'Started'} {app.plan ? `${weekdayShort(app.plan.startDate)} ${formatShort(app.plan.startDate)}` : ''}
            </H3>
            <Small>Pick a new date to start (or restart) your plan. History, XP and rank always stay.</Small>
          </View>
          <Button kind="ghost" title={editStart ? 'Close' : 'Change'} onPress={() => { setEditStart(!editStart); setNewStart(today); }} />
        </Row>
        {editStart ? (
          <>
            <Row>
              {startOptions(today).map((o) => (
                <Chip key={o.label} label={o.label} selected={newStart === o.date} onPress={() => setNewStart(o.date)} />
              ))}
            </Row>
            <DatePicker value={newStart} onChange={setNewStart} min={today} />
            <Button
              title={newStart === today ? 'Start today' : `Start on ${weekdayShort(newStart)} ${formatShort(newStart)}`}
              onPress={() =>
                confirmDialog(
                  'Change your plan start?',
                  'Upcoming sessions are rebuilt from that date. Completed sessions, XP, badges and rank stay as they are.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Change', onPress: () => { s.setPlanStart(newStart); setEditStart(false); } },
                  ],
                )
              }
            />
          </>
        ) : null}
      </Card>

      <SectionTitle>Plan type</SectionTitle>
      <OptionGroup>
        <Option
          label="Steady builds it for me"
          description="Adapts to your check-ins, fitness and races. Recommended."
          selected={p.planMode !== 'custom'}
          onPress={() => update({ planMode: 'adaptive' })}
        />
        <Option
          label="I’ll plan it myself"
          description="Set your own weekly sessions. Ranks, XP and races still work."
          selected={p.planMode === 'custom'}
          onPress={() => {
            const wk = app.plan ? currentWeek(app.plan, today) : undefined;
            update({ planMode: 'custom', customWeek: p.customWeek?.length ? p.customWeek : wk ? templateFromWeek(wk) : [] });
          }}
        />
      </OptionGroup>
      {p.planMode === 'custom' ? <CustomWeekEditor week={p.customWeek ?? []} onChange={(customWeek) => update({ customWeek })} /> : null}

      <SectionTitle>Goal & best times</SectionTitle>
      <Card>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <Small>Training for</Small>
            <H3>{goalLabel(p.goal)}</H3>
          </View>
          <Button kind="ghost" title={showGoals ? 'Done' : 'Change'} onPress={() => setShowGoals(!showGoals)} />
        </Row>
      </Card>
      {showGoals ? (
        <OptionGroup>
          {goalsFor(p.level).map((g) => (
            <Option key={g.id} label={g.label} description={g.description} selected={p.goal === g.id} onPress={() => update({ goal: g.id })} />
          ))}
        </OptionGroup>
      ) : null}
      {p.level !== 'new' ? (
        <Card>
          <H3>Current fitness</H3>
          {fitnessPaces ? (
            <>
              <Small muted={false}>
                5K estimate {formatTime(fitnessPaces.fiveKSec)} · easy {paceLabel(fitnessPaces.easy[0], p.units)}–{paceLabel(fitnessPaces.easy[1], p.units)}/{p.units} · tempo ~
                {paceLabel(fitnessPaces.tempo, p.units)} · intervals ~{paceLabel(fitnessPaces.interval, p.units)}
              </Small>
              <Small>Updates automatically as your runs show you getting fitter (or need an easier patch).</Small>
              {(app.fitness?.log ?? []).slice(-4).reverse().map((l, i) => (
                <Small key={i} muted={false}>
                  {direction(l.reason) === 'up' ? '↑' : direction(l.reason) === 'down' ? '↓' : '•'} {formatShort(l.date)} · {REASON[l.reason]} → {formatTime(l.fiveKSec)}
                </Small>
              ))}
            </>
          ) : (
            <Small>Add a PB below, or sync a few runs and Steady will estimate it for you.</Small>
          )}
        </Card>
      ) : null}
      <PbEditor
        pbs={p.pbs ?? []}
        onChange={(pbs) => update({ pbs })}
        level={p.level}
        goal={p.goal}
        goalTimeSec={p.goalTimeSec}
        onGoalTime={(goalTimeSec) => update({ goalTimeSec })}
        units={p.units}
        showPaces={false}
      />


      {p.planMode !== 'custom' ? (
        <>
      <SectionTitle>Plan</SectionTitle>
      <Card style={{ gap: space.md }}>
        <View style={{ gap: space.sm }}>
          <H3>Starting point</H3>
          <Small>Sets plan intensity and guidance. Not a rank.</Small>
          <Row>
            {(Object.keys(LEVEL_LABEL) as ExperienceLevel[]).map((l) => (
              <Chip
                key={l}
                label={LEVEL_LABEL[l]}
                selected={p.level === l}
                onPress={() =>
                  l !== p.level &&
                  confirmDialog('Change starting point?', 'The rest of this week will be rebuilt to match. Completed sessions stay.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Change', onPress: () => update({ level: l, frequency: l === 'new' || l === 'returning' ? p.frequency ?? 0 : null }) },
                  ])
                }
              />
            ))}
          </Row>
        </View>
        <Divider />
        <Stepper label="Runs per week" value={p.runsPerWeek} min={2} max={maxRuns} onChange={(v) => update({ runsPerWeek: v, preferredDays: p.preferredDays.slice(0, v) })} />
        <Stepper label="Strength / mobility" value={p.strengthPerWeek} min={0} max={2} onChange={(v) => update({ strengthPerWeek: v })} format={(v) => (v ? `${v}/wk` : 'Off')} />
        <View style={{ gap: space.sm }}>
          <H3>Run days</H3>
          <Small>{p.preferredDays.length >= p.runsPerWeek ? 'Your chosen days.' : `Pick ${p.runsPerWeek} days, or leave as-is for automatic spacing.`}</Small>
          <Row>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <Chip key={d} label={weekdayName(d)} selected={p.preferredDays.includes(d)} onPress={() => toggleDay(d)} />
            ))}
          </Row>
          {p.preferredDays.length ? <Button kind="ghost" title="Use automatic days" onPress={() => update({ preferredDays: [] })} /> : null}
        </View>
        {p.level === 'consistent' || p.level === 'experienced' ? (
          <Toggle label="Light quality (strides)" help="One easy run per week ends with a few relaxed strides." value={p.includeQuality} onChange={(v) => update({ includeQuality: v })} />
        ) : null}
        <Small>Changes apply from today; finished sessions are never touched.</Small>
      </Card>

        </>
      ) : null}

      {preview ? (
        <Card>
          <H3>Next week (preview)</H3>
          <Small>Adjusts automatically based on how this week goes.</Small>
          {preview.sessions.map((x) => (
            <Small key={x.id} muted={false}>
              {weekdayShort(x.date)} {formatShort(x.date)} · {x.title}
              {x.optional ? ' (optional)' : ''}
            </Small>
          ))}
        </Card>
      ) : null}

      <SectionTitle>Life happens</SectionTitle>
      <Card>
        {pause ? (
          <>
            <H3>Paused until {formatShort(pause.end)}</H3>
            <Button kind="secondary" title="Resume now" onPress={s.endPause} />
          </>
        ) : (
          <>
            <Body muted>Sick, injured, travelling, or just swamped? Pause the plan. Missed sessions and rank decay are frozen, and you’ll restart gently.</Body>
            <Row>
              {(['sick', 'injury', 'travel', 'busy'] as Pause['reason'][]).map((r) => (
                <Chip key={r} label={r[0].toUpperCase() + r.slice(1)} selected={pauseReason === r} onPress={() => setPauseReason(r)} />
              ))}
            </Row>
            <Row>
              {[3, 7, 14].map((d) => (
                <Button key={d} kind="secondary" title={d === 7 ? '1 week' : d === 14 ? '2 weeks' : `${d} days`} onPress={() => s.pausePlan(d, pauseReason)} />
              ))}
            </Row>
          </>
        )}
      </Card>

      <SectionTitle>Reminders</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Toggle
          label="Morning reminder"
          help="Only on days with a session."
          value={p.morningReminder.enabled}
          onChange={async (v) => {
            if (v) await requestNotificationPermission();
            update({ morningReminder: { ...p.morningReminder, enabled: v } });
          }}
        />
        {p.morningReminder.enabled ? (
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button kind="secondary" title="−15m" onPress={() => shiftTime('morningReminder', -15)} />
            <Body>{fmtTime(p.morningReminder.hour, p.morningReminder.minute)}</Body>
            <Button kind="secondary" title="+15m" onPress={() => shiftTime('morningReminder', 15)} />
          </Row>
        ) : null}
        <Toggle
          label="Gentle afternoon nudge"
          help="One optional nudge if the session isn’t done yet."
          value={p.afternoonNudge.enabled}
          onChange={async (v) => {
            if (v) await requestNotificationPermission();
            update({ afternoonNudge: { ...p.afternoonNudge, enabled: v } });
          }}
        />
        {p.afternoonNudge.enabled ? (
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button kind="secondary" title="−15m" onPress={() => shiftTime('afternoonNudge', -15)} />
            <Body>{fmtTime(p.afternoonNudge.hour, p.afternoonNudge.minute)}</Body>
            <Button kind="secondary" title="+15m" onPress={() => shiftTime('afternoonNudge', 15)} />
          </Row>
        ) : null}
      </Card>

      <SectionTitle>Runs</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>Units</H3>
          <Row>
            <Chip label="km" selected={p.units === 'km'} onPress={() => update({ units: 'km' })} />
            <Chip label="miles" selected={p.units === 'mi'} onPress={() => update({ units: 'mi' })} />
          </Row>
        </Row>
        <Toggle label="Hide route start & end" help="Trims ~200 m from each end on maps and anything you share." value={p.hideRouteEnds} onChange={(v) => update({ hideRouteEnds: v })} />
      </Card>

      <SectionTitle>Sources</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Small>Record runs in whatever you like — Garmin, Apple Watch, Coros, Strava, Nike Run Club… Steady syncs them from your health app or Strava, ticks off your plan, awards XP and analyses them.</Small>
        <Divider />
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <H3>Import a file</H3>
            <Small>GPX or TCX from any app or watch (e.g. Garmin Connect → Export).</Small>
          </View>
          <Button kind="ghost" title="Import" onPress={() => router.push('/sync')} />
        </Row>
        <Divider />
        <View style={{ gap: space.sm }}>
          <H3>Strava</H3>
          {!stravaConfigured() ? (
            <Small>Strava isn’t set up in this build yet.</Small>
          ) : p.strava ? (
            <>
              <Small>Connected as {p.strava.athlete}.</Small>
              <Small>New runs are pulled in with their full detail (pace, heart rate, elevation, map) for analysis.</Small>
              <Button kind="ghost" title="Disconnect Strava" onPress={() => void disconnectStrava().then(() => update({ strava: undefined }))} />
            </>
          ) : (
            <Button
              kind="secondary"
              title="Connect Strava"
              onPress={() =>
                void connectStrava()
                  .then((athlete) => update({ strava: { athlete } }))
                  .catch((e: Error) => setImportMsg(e.message))
              }
            />
          )}
        </View>
        <Divider />
        <View style={{ gap: space.sm }}>
          <H3>Import past runs</H3>
          <Small>
            Pull in the last 6 months so your trends, best efforts and fitness start from real history. Runs from before your plan started don’t earn XP.
            {(app.importedRuns ?? []).length ? ` ${(app.importedRuns ?? []).length} imported so far.` : ''}
          </Small>
          <Row>
            {health.name ? (
              <Button
                kind="secondary"
                title={importing === 'health' ? 'Importing…' : `From ${health.name}`}
                disabled={!!importing}
                onPress={() => void runImport('health')}
              />
            ) : null}
            {stravaConfigured() && p.strava ? (
              <Button kind="secondary" title={importing === 'strava' ? 'Importing…' : 'From Strava'} disabled={!!importing} onPress={() => void runImport('strava')} />
            ) : null}
          </Row>
          {!health.name && !(stravaConfigured() && p.strava) ? <Small>Connect a health app or Strava to import.</Small> : null}
          {importMsg ? <Small muted={false}>{importMsg}</Small> : null}
        </View>
      </Card>

      <SectionTitle>Heart rate</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Small>Zones, training load and drift are worked out from your max and resting heart rate. Steady estimates them from your runs, or set your own (e.g. from a lab or field test).</Small>
        {p.hrMax ? (
          <>
            <Stepper label="Max HR" value={p.hrMax} min={140} max={225} onChange={(v) => updateHr({ hrMax: v })} />
            <Button kind="ghost" title="Estimate from my runs instead" onPress={() => updateHr({ hrMax: undefined })} />
          </>
        ) : (
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <View style={{ flex: 1 }}>
              <H3>Max HR · {autoHr ? `${autoHr.max} (estimated)` : 'not known yet'}</H3>
              <Small>Highest seen in your last 6 months of runs.</Small>
            </View>
            <Button kind="ghost" title="Set" onPress={() => updateHr({ hrMax: autoHr?.max ?? 190 })} />
          </Row>
        )}
        {p.hrRest ? (
          <>
            <Stepper label="Resting HR" value={p.hrRest} min={30} max={100} onChange={(v) => updateHr({ hrRest: v })} />
            <Button kind="ghost" title="Use my health app’s resting HR" onPress={() => updateHr({ hrRest: undefined })} />
          </>
        ) : (
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <View style={{ flex: 1 }}>
              <H3>Resting HR · {app.health.recovery?.restingHr ?? 60}</H3>
              <Small>{app.health.recovery?.restingHr ? 'From your health app.' : 'A typical default until your health app provides one.'}</Small>
            </View>
            <Button kind="ghost" title="Set" onPress={() => updateHr({ hrRest: app.health.recovery?.restingHr ?? 60 })} />
          </Row>
        )}
      </Card>

      <SectionTitle>Health</SectionTitle>
      <Card>
        {health.name ? (
          <>
            <H3>{health.name}</H3>
            <Small>{app.health.connected ? 'Connected. Runs from your watch sync from here; sleep and resting HR inform plan notes.' : 'Not connected.'}</Small>
            {app.health.connected ? (
              <Button kind="ghost" title="Disconnect in Steady" onPress={() => s.setHealthConnected(false)} />
            ) : (
              <Button
                kind="secondary"
                title={`Connect ${health.name}`}
                onPress={async () => {
                  const ok = await health.connect().catch(() => false);
                  if (ok) {
                    s.setHealthConnected(true);
                    void refreshRecovery();
                  }
                  setHealthMsg(ok ? null : 'Couldn’t connect. Check permissions in your health app settings.');
                }}
              />
            )}
            {healthMsg ? <Small style={{ color: c.danger }}>{healthMsg}</Small> : null}
          </>
        ) : (
          <Small>Health sync isn’t available on this device.</Small>
        )}
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <Small>Your plan, runs and history are stored on this device. No account needed — Friends and Strava are optional and only get what you send them.</Small>
        <Button
          kind="ghost"
          title="Reset all data"
          onPress={() =>
            confirmDialog('Reset everything?', 'This deletes your plan, history, ranks and badges on this device.', [
              { text: 'Cancel', style: 'cancel', web: true },
              {
                text: 'Reset',
                style: 'destructive',
                onPress: () => {
                  s.resetAll();
                  deleteAllStreams();
                  router.replace('/onboarding');
                },
              },
            ])
          }
        />
      </Card>
      <Small style={{ textAlign: 'center' }}>Steady offers general fitness guidance, not medical advice.</Small>
    </Screen>
  );
}
