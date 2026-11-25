/**
 * Onboarding (< 3 minutes, no account wall): welcome → starting point →
 * (frequency) → goal → sources: where you record (skippable) → anything to know → first week → Home.
 */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Body, Button, Card, Chip, H1, H3, Option, OptionGroup, Row, Screen, Small } from '../components/ui';
import { formatShort, weekdayLong, weekdayShort } from '../domain/dates';
import { defaultProfile, type OnboardingAnswers } from '../domain/engine';
import { createPlan } from '../domain/plan';
import type { ExperienceLevel, GoalId, IssueId, PersonalBest, WeeklyFrequency } from '../domain/types';
import { PbEditor } from '../components/PbEditor';
import { DatePicker, startOptions } from '../components/DatePicker';
import { sessionSubtitle } from '../components/SessionCard';
import { pacesFor } from '../domain/pace';
import { goalsFor, pbsRequired } from '../goals';
import { health } from '../services/health';
import { requestNotificationPermission } from '../services/notifications';
import { today, useStore } from '../state/store';
import { space, useColors } from '../theme';

type Step = 'welcome' | 'level' | 'frequency' | 'goal' | 'pbs' | 'health' | 'issues' | 'start' | 'plan';

const LEVELS: { id: ExperienceLevel; label: string; description: string }[] = [
  { id: 'new', label: 'New to running', description: 'Starting from scratch — walk-run sessions to begin.' },
  { id: 'returning', label: 'Returning', description: 'I used to run and want to get back into it.' },
  { id: 'consistent', label: 'Already consistent', description: 'I run most weeks and want to keep it going.' },
  { id: 'experienced', label: 'Experienced', description: 'Running is a regular part of my life.' },
];

const ISSUES: { id: IssueId; label: string }[] = [
  { id: 'knee', label: 'Knees' },
  { id: 'shin', label: 'Shins' },
  { id: 'calf_achilles', label: 'Calves / Achilles' },
  { id: 'hip_back', label: 'Hips / lower back' },
  { id: 'fatigue', label: 'Low energy / tired' },
];

export default function Onboarding() {
  const c = useColors();
  const onboard = useStore((s) => s.onboard);
  const setHealthConnected = useStore((s) => s.setHealthConnected);
  const [step, setStep] = useState<Step>('welcome');
  const [level, setLevel] = useState<ExperienceLevel | null>(null);
  const [frequency, setFrequency] = useState<WeeklyFrequency | null>(null);
  const [goal, setGoal] = useState<GoalId>('habit');
  const [includeQuality, setIncludeQuality] = useState(false);
  const [issues, setIssues] = useState<IssueId[]>([]);
  const [pbs, setPbs] = useState<PersonalBest[]>([]);
  const [goalTimeSec, setGoalTimeSec] = useState<number | undefined>(undefined);
  const [startDate, setStartDate] = useState(today());
  const [customStart, setCustomStart] = useState(false);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthDone, setHealthDone] = useState<boolean | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ 'Just run': true });

  const answers: OnboardingAnswers | null = level ? { level, frequency, goal, issues, includeQuality, pbs, goalTimeSec, startDate } : null;
  const preview = useMemo(() => (answers ? createPlan(defaultProfile(answers, today()), startDate).weeks[0] : null), [level, frequency, goal, issues, includeQuality, pbs, startDate]);

  const needsFrequency = level === 'new' || level === 'returning';
  const askPbs = level !== 'new' || goal.endsWith('_faster');
  const mustPbs = pbsRequired(level, goal);
  const order: Step[] = ['welcome', 'level', ...(needsFrequency ? (['frequency'] as Step[]) : []), 'goal', ...(askPbs ? (['pbs'] as Step[]) : []), 'health', 'issues', 'start', 'plan'];
  const next = () => setStep(order[Math.min(order.length - 1, order.indexOf(step) + 1)]);
  const back = () => setStep(order[Math.max(0, order.indexOf(step) - 1)]);
  const progress = order.indexOf(step) / (order.length - 1);

  const finish = async () => {
    if (!answers) return;
    onboard(answers);
    if (healthDone) setHealthConnected(true);
    void requestNotificationPermission().catch(() => undefined);
    router.replace('/');
  };

  const connectHealth = async () => {
    setHealthBusy(true);
    const ok = await health.connect().catch(() => false);
    setHealthBusy(false);
    setHealthDone(ok);
    if (ok) next();
  };

  const toggleGroup = (g: string) => setOpenGroups((cur) => ({ ...cur, [g]: !cur[g] }));

  const footer = (primary: string, onPress: () => void, disabled = false, secondary?: { title: string; onPress: () => void }) => (
    <View style={{ gap: space.sm, marginTop: space.md }}>
      <Button title={primary} onPress={onPress} disabled={disabled} big />
      {secondary ? <Button title={secondary.title} onPress={secondary.onPress} kind="ghost" /> : null}
      {step !== 'welcome' ? <Button title="Back" onPress={back} kind="ghost" /> : null}
    </View>
  );

  return (
    <Screen edges={['top', 'bottom']}>
      {step !== 'welcome' ? (
        <View style={{ height: 4, backgroundColor: c.surfaceAlt, borderRadius: 2 }}>
          <View style={{ height: 4, width: `${progress * 100}%`, backgroundColor: c.primary, borderRadius: 2 }} />
        </View>
      ) : null}

      {step === 'welcome' && (
        <View style={{ gap: space.lg, paddingTop: space.xxl * 2 }}>
          <H1>Run steady.</H1>
          <Body muted>
            Keep recording runs with your watch or favourite app. Steady syncs them, analyses your training and keeps you consistent with a plan that adapts.
          </Body>
          <Card>
            <Body>• Training load, fitness, pace and heart-rate trends from every run</Body>
            <Body>• A calm plan that reacts to what you actually ran</Body>
            <Body>• Climb seasonal ranks by being consistent</Body>
          </Card>
          {footer("Let's start", next)}
          <Small style={{ textAlign: 'center' }}>No account needed. Your data stays on your phone.</Small>
        </View>
      )}

      {step === 'level' && (
        <View style={{ gap: space.md }}>
          <H1>Where are you starting from?</H1>
          <Body muted>This just sets how gentle your first weeks are. It isn’t a rank, and you can change it anytime.</Body>
          <OptionGroup>
            {LEVELS.map((l) => (
              <Option key={l.id} label={l.label} description={l.description} selected={level === l.id} onPress={() => setLevel(l.id)} />
            ))}
          </OptionGroup>
          {footer('Continue', next, !level)}
        </View>
      )}

      {step === 'frequency' && (
        <View style={{ gap: space.md }}>
          <H1>How often do you run right now?</H1>
          <Body muted>Roughly, in a typical week lately. Zero is a perfectly good answer.</Body>
          <OptionGroup>
            {([0, 1, 2, 3] as WeeklyFrequency[]).map((f) => (
              <Option key={f} label={f === 3 ? '3 or more times' : f === 0 ? 'Not at the moment' : `${f} time${f > 1 ? 's' : ''} a week`} selected={frequency === f} onPress={() => setFrequency(f)} />
            ))}
          </OptionGroup>
          {footer('Continue', next, frequency === null, { title: 'Skip', onPress: () => { setFrequency(0); next(); } })}
        </View>
      )}

      {step === 'goal' && (
        <View style={{ gap: space.lg }}>
          <H1>Any goal?</H1>
          <Body muted>Optional — your plan stays easy either way.</Body>
          {(['Just run', 'Distance goals', 'Get faster'] as const).map((group) => {
            const opts = goalsFor(level).filter((g) => g.group === group);
            if (!opts.length) return null;
            const open = openGroups[group] ?? false;
            return (
              <View key={group} style={{ gap: 0 }}>
                <Pressable
                  onPress={() => toggleGroup(group)}
                  style={{ minHeight: 52, backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <Body style={{ color: c.primaryText, fontWeight: '700', letterSpacing: 0.4 }}>{group.toUpperCase()}</Body>
                  <Body style={{ color: c.primaryText, fontSize: 18 }}>{open ? '−' : '+'}</Body>
                </Pressable>
                {open ? (
                  <View style={{ borderWidth: 1, borderTopWidth: 0, borderColor: c.border, borderRadius: 0, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, overflow: 'hidden', marginTop: -2 }}>
                    {opts.map((g) => (
                      <Option key={g.id} label={g.label} description={g.description} selected={goal === g.id} onPress={() => setGoal(g.id)} />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
          {level === 'experienced' || level === 'consistent' ? (
            <Card>
              <H3>Include one light quality session?</H3>
              <Small>Easy run with a few short, relaxed strides. Otherwise everything stays easy.</Small>
              <Row>
                <Chip label="All easy" selected={!includeQuality} onPress={() => setIncludeQuality(false)} />
                <Chip label="Add strides" selected={includeQuality} onPress={() => setIncludeQuality(true)} />
              </Row>
            </Card>
          ) : null}
          {footer('Continue', next)}
        </View>
      )}

      {step === 'pbs' && level && (
        <View style={{ gap: space.md }}>
          <H1>Your best times</H1>
          <Body muted>
            {mustPbs
              ? 'Add at least one personal best. Your plan uses it to set your easy pace and the targets for any faster sessions.'
              : 'Got any race or timed-run bests? They help set your easy pace. Skip if you don’t have one.'}
          </Body>
          <PbEditor pbs={pbs} onChange={setPbs} level={level} goal={goal} goalTimeSec={goalTimeSec} onGoalTime={setGoalTimeSec} units="km" />
          {footer(
            'Continue',
            next,
            mustPbs && pbs.length === 0,
            mustPbs ? undefined : { title: 'I don’t have any times', onPress: () => { setPbs([]); next(); } },
          )}
          {mustPbs && pbs.length === 0 ? <Small style={{ textAlign: 'center' }}>Not sure? A recent parkrun or a timed 5K on your watch works fine.</Small> : null}
        </View>
      )}

      {step === 'health' && (
        <View style={{ gap: space.md }}>
          <H1>Where do you record your runs?</H1>
          <Body muted>
            Steady doesn’t record runs itself — keep using your watch or app. Apple Watch, Garmin, Coros, Polar, Nike Run Club and most others write to {health.name ?? 'your health app'}, so that’s the easiest way in.
          </Body>
          <Card>
            <Small>
              We read: running workouts with their route and heart rate, resting heart rate and sleep. We write only strength sessions you tick off here. Nothing leaves your phone.
            </Small>
            <Small>Use Strava, or have GPX / TCX files? You can add those from the Sync button any time.</Small>
          </Card>
          {healthDone === false ? (
            <Small style={{ color: c.danger }}>
              Couldn’t connect{Platform.OS === 'android' ? ' — Health Connect may need installing or updating' : ''}. You can try again later in Settings.
            </Small>
          ) : null}
          {health.name
            ? footer(healthBusy ? 'Connecting…' : `Connect ${health.name}`, connectHealth, healthBusy, { title: 'I’ll add a source later', onPress: next })
            : footer('Continue', next)}
        </View>
      )}

      {step === 'issues' && (
        <View style={{ gap: space.md }}>
          <H1>Anything we should know?</H1>
          <Body muted>Optional. Pick anything that’s been bothering you and we’ll keep things more conservative and add helpful strength work.</Body>
          <Row>
            {ISSUES.map((i) => (
              <Chip
                key={i.id}
                label={i.label}
                selected={issues.includes(i.id)}
                onPress={() => setIssues((cur) => (cur.includes(i.id) ? cur.filter((x) => x !== i.id) : [...cur, i.id]))}
              />
            ))}
          </Row>
          <Small>Steady isn’t medical advice. If something hurts sharply or doesn’t improve, please see a professional.</Small>
          {footer(issues.length ? 'Continue' : 'Nothing to add', next)}
        </View>
      )}

      {step === 'start' && (
        <View style={{ gap: space.md }}>
          <H1>When do you want to start?</H1>
          <Body muted>Week 1 begins on this day. Until then you can still go for runs — they count as extras.</Body>
          <OptionGroup>
            {startOptions(today()).map((o) => (
              <Option key={o.label} label={`${o.label} · ${weekdayShort(o.date)} ${formatShort(o.date)}`} description={o.note} selected={!customStart && startDate === o.date} onPress={() => { setCustomStart(false); setStartDate(o.date); }} />
            ))}
            <Option label="Pick a date" selected={customStart} onPress={() => setCustomStart(true)} />
          </OptionGroup>
          {customStart ? (
            <Card>
              <DatePicker value={startDate} onChange={setStartDate} min={today()} />
            </Card>
          ) : null}
          {footer('Continue', next)}
        </View>
      )}

      {step === 'plan' && preview && (
        <View style={{ gap: space.md }}>
          <H1>Your first week</H1>
          {startDate > today() ? <Small muted={false} style={{ fontWeight: '700' }}>Starts {weekdayLong(startDate)} {formatShort(startDate)}</Small> : null}
          <Body muted>{preview.summary}</Body>
          {preview.sessions.map((s) => (
            <Card key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 54 }}>
                <H3>{weekdayShort(s.date)}</H3>
                <Small>{formatShort(s.date)}</Small>
              </View>
              <View style={{ flex: 1 }}>
                <H3>{s.title}</H3>
                <Small>
                  {sessionSubtitle(s, answers ? defaultProfile(answers, today()) : null, pacesFor(pbs, level ?? 'new'))}
                  {s.optional ? ' · optional' : ''}
                </Small>
              </View>
            </Card>
          ))}
          <Small>Everything else is a rest day. Rest is part of the plan.</Small>
          {footer('Looks good — let’s go', finish)}
        </View>
      )}
    </Screen>
  );
}
