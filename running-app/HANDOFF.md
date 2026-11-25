# Steady: handoff notes

For whoever picks this up next (another AI assistant or a developer). No secrets are in this file.

## What it is
**Steady** is an iOS + Android **training-analysis** app built with Expo SDK 58, React Native and Expo Router. It does not record runs: people record with their own watch/app, and Steady syncs each run (with its stream: route, pace, HR, altitude) from Apple Health / Health Connect, Strava or GPX/TCX files, then analyses it (load, trends, fitness, HR zones, per-run deep dive). It keeps the adaptive training plan, seasonal ranks (Bronze → Grandmaster) / XP / badges, races & PBs, and Friends. The full feature list and how each piece works is in `README.md` in this folder.

- **Repo:** `taylorhawkins13/game-collection-site`
- **Branch:** `claude/mobile-running-consistency-app-9yzj3w`
- **Folder:** `running-app/` (the rest of the repo is a separate Next.js site, "Shelf Life". Don't touch it.)

## Run / check
```bash
cd running-app
npm install
npm test                    # 102 unit tests (node --test, src/domain/__tests__)
npx tsc --noEmit            # typecheck
npx expo run:ios --device   # real iPhone (needs Xcode on a Mac); dev build required, not Expo Go
```
Browser preview build: `STEADY_WEB_PREVIEW=1 npx expo export --platform web`.

## Code map
- `src/domain/`: pure TypeScript business logic, all unit-tested. The engine is `engine.ts`: `(state, input, today) → { state, events }`. Ranks: `ranks.ts`. XP: `xp.ts`. Plans: `plan.ts`. Adaptation: `adaptation.ts`. Races: `races.ts`. Fitness: `fitness.ts`. Reps (from streams): `reps.ts`. Watch-run matching: `matching.ts`. Streams & per-run analysis: `streams.ts`. Trends (load ratio, fitness, efficiency, zones, comparisons, insights): `analysis.ts`. GPX/TCX parsing: `fileImport.ts`.
- `src/services/`: Health (`health/index.{ios,android}.ts`: workouts, routes, HR), Strava (`strava.ts`: activities + streams, read-only), sync pipeline (`autoImport.ts`: fetch → stream → analyse → count; background task), stream files (`streamStore.ts`), Friends (`social.ts`).
- `src/app/`: screens (Expo Router). Tabs: Today · Feed · ● Sync (opens `/sync`) · Analysis · Profile. Run deep dive: `history/[id].tsx`.
- `supabase/`: `steady-social.sql` (Friends schema + row-level security), `rls-tests.sql`, and `functions/strava-token` (edge function).

## Backend status (Supabase project `kjbguadmsmygiupzbhhy`, in its own Supabase account)
- **Done:** Friends schema applied. RLS verified. Security advisor clean, apart from the intentional `find_by_friend_code` function. The `strava-token` edge function is deployed. The app has the project URL and publishable key built in (`src/services/social.ts`).
- **To do (manual, in the Supabase dashboard of the new account):**
  1. **Authentication → Emails → SMTP Settings → Enable custom SMTP**, using Resend:
     - host `smtp.resend.com`, port `465`, username `resend`
     - password = the Resend send-only key for shelflife.site (the owner has it; it isn't stored here)
     - sender `steady@shelflife.site`, name `Steady`
  2. **Authentication → Emails → Templates:** add `Your Steady code: {{ .Token }}` to **Magic Link** and **Confirm signup**. The app signs in with the 6-digit code, not the link.
  3. If testing hits rate limits: **Authentication → Rate Limits**.
- **Strava (optional):**
  1. Create an API app at strava.com/settings/api with callback domain `steady`.
  2. Add `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` as secrets on the `strava-token` function.
  3. Set `EXPO_PUBLIC_STRAVA_CLIENT_ID` in `running-app/.env` (gitignored), then rebuild.

## Not yet verified on a real device
The Apple Health / Health Connect permission flows and route reads, Strava OAuth and stream fetching, the document picker, notifications, Friends sign-in end to end, and how often background sync actually runs on iOS. All logic is unit-tested and the iOS and Android bundles build, but none of the above has run on a phone.

## Conventions / gotchas
- Install native packages with `npx expo install` (SDK-matched versions). Never hand-edit `ios/` or `android/`; configure via `app.json` / `app.config.js`.
- **Zustand v5:** never return a new object or array from a store selector (`useStore(s => compute(s))`). It causes an infinite re-render. Select stable values and use `useMemo`.
- Streams live in files, not in the persisted state; state keeps only the `RunAnalysis` summary and a `streamId`. Strava stream fetches are rate-limited (100 / 15 min), so syncs cap at 40 and back-fill older runs gradually.
- Don't commit `.env`. The Supabase publishable key in code is intentional; it's designed to be public.
- Commit and push only to the branch above. The owner reviews before merging to `main`.
