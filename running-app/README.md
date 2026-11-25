# Steady — training analysis and a plan that keeps you consistent

An iOS + Android app (Expo / React Native). **Steady doesn't record runs.** Keep using your watch or favourite app (Garmin, Apple Watch, Coros, Polar, Strava, Nike Run Club…); Steady syncs each run with its full detail and analyses your training: load, volume and consistency, pace and fitness, heart rate, and a per-run deep dive. It keeps the adaptive plan, seasonal ranks / XP and badges, races & PBs, and the friends feed, built around **long-term consistency** rather than pace or competition.

## Run it

Health, Maps and the background sync use native code, so this needs a **development build** (it won't run in Expo Go).

```bash
cd running-app
npm install
npm test             # 102 unit tests for the plan/rank/XP/analysis logic
npm run typecheck

# Local native builds (needs Xcode / Android Studio):
npx expo run:ios
GOOGLE_MAPS_ANDROID_API_KEY=your-key npx expo run:android

# iPhone with a free Apple ID (no HealthKit entitlement, Health hidden in the app):
npm run ios:device:nohealth

# Or build in the cloud, no Xcode needed:
npx eas-cli@latest build --profile development --platform ios   # or android
```

Before shipping, change `ios.bundleIdentifier` / `android.package` in `app.json` (currently `com.taylorhawkins13.steady`) and replace the template icons in `assets/`. The Android route map needs a Google Maps API key, passed in through the `GOOGLE_MAPS_ANDROID_API_KEY` env var (`app.config.js`) so it's never committed. iOS uses Apple Maps and needs no key.

## Friends (live)

Friends runs on Steady's own Supabase project (`kjbguadmsmygiupzbhhy`, eu-west-1). The schema in `supabase/steady-social.sql` is applied (migrations `steady_social` and `steady_social_hardening`), and Supabase's security advisor shows only the intentional friend-code lookup. The project URL and publishable key are built into `services/social.ts` as defaults; publishable keys are meant to ship in apps, and row-level security protects the data. `.env` can override them. Friends is off in the browser preview, which has no outside network.

One manual step in the Supabase dashboard: **Authentication → Email Templates**. Put `{{ .Token }}` in both **Magic Link** and **Confirm signup**, so sign-in emails contain the 6-digit code the app asks for.

`supabase/rls-tests.sql` checks the access rules (21 cases). It runs against plain Postgres with a tiny auth stand-in; the header explains how.

## Switching on Strava

1. Create an API app at strava.com/settings/api. Set **Authorization Callback Domain** to `steady`.
2. The token function `strava-token` is already deployed to Steady's Supabase project. Add its secrets in the dashboard (**Edge Functions → strava-token → Secrets**, or `supabase secrets set STRAVA_CLIENT_ID=… STRAVA_CLIENT_SECRET=…`).
3. Add `EXPO_PUBLIC_STRAVA_CLIENT_ID=…` to `.env` (the token URL is built in), then rebuild.

New Strava API apps start in a limited mode (only your own account can connect) until Strava approves them for more athletes.

## How it works

| Area | Where | Notes |
|---|---|---|
| Domain logic (pure TS, tested) | `src/domain/` | No React Native imports. `engine.ts` is the state machine: every action is `(state, input, today) → { state, events }`. |
| Sync | `services/autoImport.ts`, `app/sync.tsx`, the centre tab button | Pulls runs and strength sessions from Apple Health / Health Connect and Strava on app open, from **Sync now**, and in the background (`expo-background-task`). For each new run it fetches the **stream** (Strava: `/activities/{id}/streams` for time, distance, HR, altitude, latlng; Apple Health: workout route + HR samples; Health Connect: exercise route + HR records), analyses it, stores the stream, then counts the run against the plan. Strava allows 100 requests / 15 min, so 40 streams are fetched per sync (newest first) and older history is back-filled 15 at a time (or "Analyse more now"). Runs without a route (treadmill, or a source that doesn't share GPS) get HR analysis with distance spread over time. Files: **GPX and TCX** import (`domain/fileImport.ts`, `expo-document-picker`) for Garmin Connect / Coros / Suunto / Polar exports; namespaced HR extensions and TCX watch distance (footpods) are handled. FIT isn't parsed yet. |
| Streams | `domain/streams.ts`, `services/streamStore.ts` | A stream is parallel arrays (`t`, `d`, `hr`, `alt`, `ll`), downsampled to ≤1500 points and saved as one JSON file per run (`Paths.document/streams`; `localStorage` on web), so app state only holds a small `RunAnalysis`: distance, moving time (stops under 0.6 m/s excluded), splits (with HR and climb), best efforts for 400 m–marathon found anywhere in the run, avg/max HR, time in 5 zones, aerobic decoupling (pace:HR, 2nd half vs 1st), efficiency (m/min per beat), elevation gain/loss (2 m hysteresis), and load. |
| Analysis | `domain/analysis.ts`, `app/(tabs)/activity.tsx`, `app/history/[id].tsx` | **Overview:** plain-language insights, this week vs your 4-week average, 12-week distance/time/load bars, and training load: acute (7 days) vs chronic (28-day weekly average) ratio on a gauge, 0.8–1.3 sweet spot, >1.5 flagged as a spike. **Fitness:** race predictions from the 5K-equivalent, fitness trend, best efforts (all time / 90 days), weekly median easy-run pace. **Heart rate:** time in zones over 4 weeks and % easy (aim ~80%), aerobic efficiency trend, drift on longer runs. **Runs:** every run (counted and pre-plan history) → deep dive: map, pace / HR / elevation charts from the stream, comparison with similar-length runs (pace, HR, efficiency, rank), zones and drift, splits (km or mi) with HR and climb, best efforts with "★ Best ever", reps, XP, check-in. |
| Heart-rate settings | `analysis.ts#hrSettings`, Profile → Plan & settings → Heart rate | Zones use heart-rate reserve (Karvonen: Z1 <60%, Z2 60–70, Z3 70–80, Z4 80–90, Z5 ≥90). Max HR defaults to the highest believable value seen in 6 months of runs, resting HR to the health app's (else 60); both can be set by hand, which re-analyses every stored stream. Load is Banister TRIMP from HR, or minutes × intensity² from pace vs your easy pace when there's no HR. |
| Seasonal ranks | `ranks.ts`, `season.ts` | Bronze I → Grandmaster (19 divisions). XP per tier 300 / 450 / 700 / 1000 / 1400 / 1900 / 2500. From Gold up, promotion needs 4-week plan completion of 70–90% plus active weeks; XP earned while gated is banked, not lost. Seasons are calendar quarters, with a soft reset of about one major rank (2 tiers if completion was ≥85%, Bronze I if inactive). |
| Gentle decay | `ranks.ts#applyDecay` | Gold+ only. Weekly check: under 50% completion over 14 days loses 10% of a tier (20% if under 25%). It never drops more than one major rank below where you started the season, never takes you out of Gold, and never runs in the final 14 days or while the plan is paused. |
| XP | `xp.ts` | **Planned runs:** base from the *planned* length (under 15 min 30 · 15–29 40 · 30–44 50 · 45–59 60 · 60–89 75 · 90–119 90 · 2–3 h 110 · 3–4 h 130 · 4–6 h 155 · 6–8 h 180 · 8–12 h 210 · 12 h+ 240 — beginners through ultras), then weighted 70% on the target (reaching ≥95% of the length +10%, short sessions down to −30%, going over adds nothing; easy/long runs in your easy range +10%, rushing them earns no pace bonus and slower is never penalised; races at target pace +15%, missing it down to −10%; workouts judged on average rep pace vs target, +15% / down to −10%) and 30% on your last 8 weeks (length ±15%, pace), plus +10 for doing the session. Floor 80% of base (50% if cut short). **Unplanned runs:** half the base by actual length, adjusted against your averages, up to 3 a day. No pace effect for walk-runs, distance-less treadmill runs or New runners. The summary and activity detail show the breakdown. Strength 30 (extra 15), weekly target +100, weekly challenge +75, check-in +10, logged rest day +10. |
| Plans | `plan.ts`, `strength.ts` | One progression ladder: 10 walk-run steps, then continuous easy runs of 20–60 min. Week 1 starts **today**, so the first week is never half-empty. Starting step comes from level + frequency (New: 3× walk-run, 17–23 min; Returning: 20–25 min; Consistent: 25–35 min; Experienced: 4 runs, optional strides). 1–2 optional 8–15 min strength/mobility routines per week, chosen to suit reported issues. Every 4th continuous-running week is a planned recovery week. |
| Goals & PBs | `pace.ts`, `goals.ts`, `components/PbEditor.tsx` | 12 goals in three groups (Just run / Distance / Get faster: 5K, 10K, half, marathon, faster 5K/10K/half…). PBs (5K/10K/half/marathon plus how recent) are required for consistent/experienced runners and "get faster" goals, and optional for returning runners. Each PB becomes a 5K equivalent via Riegel (older results adjusted slower), which sets easy-pace ranges (shown on every run), tempo and interval target paces, and a suggested goal time. "Get faster" goals add one tempo or interval session a week from week 2, never in ease or recovery weeks. A recent half or marathon PB starts seasoned runners one step higher. |
| Fitness tracking | `fitness.ts` | A live 5K-equivalent estimate, starting from PBs and moving with real runs. **Up:** a ≥3 km run faster than the estimate (max 5% per jump); two workouts in a row logged Easy (−1.5%); four comfortable easy runs naturally quicker than the easy range (−1.5%). **Down:** two workouts in a row logged Hard (+2%); three easy runs all Hard and slower than the range (+2%); 14+ days without running (+2% per extra week, max 10%, once per break). Trend moves wait 10 days. Each change retargets upcoming workouts, adds a plain-language note, and a slip blocks that week's step-up. Runs at a race distance that beat a PB offer "Save as my PB". Runners without PBs (except New) get an estimate after 3 comfortable easy runs. Profile → Plan & settings shows the estimate and its history. |
| Races | `races.ts`, `raceCatalog.ts`, `app/race/[id].tsx` | Add races from ~30 popular ones (searchable; usual month only, since dates change yearly) or your own (name, any distance, road/trail/track/cross-country). Each is a **PB attempt** or **for fun / training**. PB attempts drive periodisation by weeks out: base → build (4–12 wks) → peak (≤4 wks) → taper (≤10K 7 days, half 10, marathon 14; −25% volume, one rep fewer) → race week. In build/peak, seasoned runners get race-specific workouts at race pace (from a goal time or the fitness estimate): intervals for 5K/10K, tempo for half/marathon, hills for trail. Long runs grow toward the race (10K 70 / half 100 / marathon 160 min targets, scaled down for newer runners, max +60% over the normal long run). Every race goes in the plan on race day, with rest the day before (PB) or a very short run (fun), short easy runs 2–3 days before, and recovery after (5K 2 days … marathon 14; trail ×1.3; short fun races halved), the first third as rest. Finishing records the result, can offer a PB, and earns the Race Day badge. |
| Your own plan | `plan.ts#customSessions`, `components/CustomWeekEditor.tsx` | "I'll plan it myself" mode: a weekly template you build day by day (easy, long, tempo, intervals, hills, strides, walk-run, strength, mobility; length; counts or optional), starting as a copy of your current week. Steady keeps score, uses your paces for workout targets, slots races in, and still swaps a run for mobility after noticeable soreness; it doesn't auto-progress or ease the plan otherwise. |
| Share with friends | `domain/share.ts`, `components/ShareCard.tsx`, `app/share/[id].tsx` | From the run summary or any activity: a share card (session, time, optional distance/pace/route/rank/streak) captured as a 1080×1350 PNG (`react-native-view-shot`) and sent through the phone's share sheet (`expo-sharing`), or plain text. Leads with consistency, not speed; pace off by default for newer runners; routes use the privacy trim. Nothing is posted anywhere and no account is needed. |
| Friends (opt-in) | `supabase/steady-social.sql`, `services/social.ts`, `domain/social.ts`, `app/friends.tsx` | Optional email-code sign-in, friend codes (no searchable directory), friend requests, "Post to my friends in Steady" from the share screen, a friends' feed with 👏🔥💪 cheers (no comments or leaderboards), delete your posts, unfriend. Posts carry only what you toggled; routes are a shape normalised into a 100×60 box, never coordinates. Row-level security: only you and accepted friends can see anything. Switched off unless the Supabase env vars are set (see below). |
| Strava | `services/strava.ts`, `supabase/functions/strava-token` | Connect (OAuth, read-only scope `read,activity:read_all`; tokens in the secure store), sync activities with their streams, import past runs, disconnect. Nothing is uploaded. The client secret stays server-side in a small edge function. |
| Import history | `domain/history.ts` | Last 6 months of runs from Apple Health, Health Connect or Strava. De-duplicated across sources, shown in Analysis (trends, best efforts, Runs list), and used to set the fitness estimate (median of the 3 best recent 5K-equivalents, adjusted ÷1.18 because training runs aren't race efforts) plus a starting-point hint. Never earns XP, badges or plan completion. |
| Every activity counts | `domain/matching.ts`, `services/autoImport.ts` | Runs and strength/mobility sessions recorded anywhere (Garmin, Apple Watch, any app writing to Apple Health / Health Connect, Strava, or a GPX/TCX file) are matched to an open planned session of the same kind on the same day (closest length) with normal XP, otherwise counted as an extra session. No questions asked. Unplanned sessions earn 15 XP, up to 3 a day. Anything since the plan started counts; older history feeds analysis and fitness only. Runs are never written back to Health/Strava (strength sessions ticked off in Steady are saved to the health app). Background checks show a "synced ✓ +XP" notification. Planned sessions show their structure and targets with "Record it in your usual app" and an "I've done it — sync now" button. |
| Per-rep timing | `domain/reps.ts`, `components/RepsTable.tsx` | When a synced run counts for a tempo/interval/hill session, each rep is timed from its stream in moving time (stops, warm-up and recoveries excluded, edges interpolated): a reps table on the summary and run detail (✓ within 3% of target), and workout XP from average rep pace. |
| Plan start date | `plan.ts#createPlan/upcomingPlanStart`, `engine.ts#setPlanStart`, `components/DatePicker.tsx` | Onboarding asks when to start (today, tomorrow, next Monday, 1 January in Nov/Dec, or any date). Before then Today shows a countdown and week-1 preview ("Start today instead"); runs still count as extras and nothing is "missed". Change it later in Profile → Plan & settings → Plan start: before the plan begins it's rebuilt; after, the rest of the current block is cleared and a new block starts on the date, keeping history, XP and rank. |
| Ultras | `races.ts`, `raceCatalog.ts`, `plan.ts` | 50K / 50 mi / 100K / 100 mi (and any custom distance); Comrades, Two Oceans, Western States, Leadville, UTMB, Lavaredo, Javelina, Badwater in the catalog; an "ultra (50K+)" goal for seasoned runners with base runs up to 90 min. Ultra builds start 16 weeks out, long runs grow to 3½ h (50K) / 4½ h (50 mi–100K) / 5 h (100 mi) (up to +100% over the normal long run) with a back-to-back medium-long the day before, steady tempo or hills (trail), a 14–21-day taper and 18–35 days' recovery. Finish-time estimates use a marathon→ultra exponent of 1.15, +15% on trail. Long fun races (half and up) also build long runs, without workouts or taper. |
| Adaptation | `adaptation.ts` | **Noticeable soreness**: the next run within 2 days becomes mobility, and the rest of the week eases. **Two "Hard" in the last three check-ins**: the rest of the week eases and next week eases. **Easy / Just right with ≥75% completion**: next week goes up one step (every other week if you reported issues). **Missed sessions**: reschedule, shorten the week, or let it go, with no penalty; a long gap eases the plan back down. |
| Life happens | `engine.ts#pausePlan` | Pause for 3, 7 or 14 days (sick, injury, travel, busy). Paused days are left out of every metric and decay is frozen. Resuming starts gently. |
| Badges | `badges.ts` | First Session, Week 1 Complete, 3-Session Week, Easy Effort, Recovery Aware, Health Connected, 7-Day Streak (the streak is plan-honoured days, so rest days count), Strength Starter, Comeback, Four Steady Weeks, Gold Standard, Season Finisher. None are for speed or distance. |
| Health | `services/health/index.{ios,android}.ts` | Apple Health (`react-native-health`) and Health Connect (`react-native-health-connect`). Reads running and strength workouts, workout routes (`WorkoutRoute` / `READ_EXERCISE_ROUTES`), heart rate, resting HR and sleep; writes only strength sessions ticked off in Steady. Short sleep or a raised resting HR shows a gentle "consider an easier session" note; it never forces a change. Calories are not estimated. |
| Notifications | `services/notifications.ts` | Plan-aware: one notification per session day for the next 7 days, so the text names the real session and rest days stay quiet. Optional single afternoon nudge, cancelled once the session is done. |
| Storage | `state/store.ts`, `services/streamStore.ts` | Local-first (AsyncStorage for state, one file per run stream), no account wall. |

### Screens (`src/app/`, Expo Router)

- **Onboarding**: welcome → starting point → frequency (New/Returning only) → optional goal → where you record (health app connect; Strava / files later from Sync) → optional issues → first week → Home.
- **Today**: rank and tier, today's session or rest-day card, missed-session options, recovery note, week strip, XP bar (with gate explanation), weekly challenge.
- **Planned session**: the structure and targets to set up on your watch, "I've done it — sync now"; strength sessions keep a checklist and "mark as done".
- **Sync** (centre tab button): last synced, Sync now, source status, analyse-more back-fill, GPX/TCX import.
- **Summary** (after a synced run counts): XP, promotions, badges, rank bar, the 5-second feel/soreness check-in (which drives adaptation), stats, map, splits, "Full analysis".
- **Tabs**: Today · Feed · ● Sync · Analysis · Profile.
- **Feed**: friends' shared runs with cheers (opt-in; shows a "not switched on" note until Friends is connected).
- **Profile → Progress**: rank, season and days left, peak rank, consistency calendar, season stats, how ranks work, badge grid, season finishes, lifetime totals. No leaderboard.
- **Analysis**: Overview · Fitness · Heart rate · Runs (see *Analysis* above).
- **Profile → Plan & settings**: races, plan type (adaptive or your own), goal & best times, current fitness, starting point, runs per week, strength count, run days, strides, next-week preview, pause plan, reminder times, units, route privacy, sources (Strava, files, history import), heart-rate max/resting, health connection, reset.

## What has and hasn't been verified

Verified in the build environment:
- 102 unit tests pass (`npm test`), covering ranks, gates, decay floors, soft reset, seasons, plan generation for each starting level, adaptation, stream analysis (moving time, best efforts, splits, zones, load, decoupling), GPX/TCX parsing, load ratio / trends / comparisons, per-rep timing from streams, and multi-week engine simulations.
- `tsc` is clean, and Metro bundles for iOS and Android each pull in the right Health module.
- A headless-browser walkthrough of the web build with 10 weeks of seeded runs: Analysis (all four views), a run deep dive, the Sync screen, and a real GPX import (parsed, analysed, counted with XP, charted; a `.fit` file is rejected with a clear message), with zero console errors.

**Not yet verified on a physical device.** HealthKit / Health Connect permission flows and route reads (Health Connect may only return routes of other apps after a per-session consent), Strava OAuth and stream fetching against the live API, the document picker, background sync timing, and notification delivery all need testing on real phones.

## Possible next steps


- FIT file import (binary; what Garmin/Coros export by default).
- Instant watch-run recognition with the app closed: Strava webhooks → Supabase function → push notification (needs the Supabase project), or HealthKit background delivery (needs a native AppDelegate hook + entitlement).
- Garmin Connect IQ / Garmin Health API integration (requires Garmin developer approval).
- Move activity history to SQLite once histories get large (map routes are stored inline, thinned to 300 points).
- Optional account and cloud backup.
- Real app icon and splash; localisation.
