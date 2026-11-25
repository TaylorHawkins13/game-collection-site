/**
 * Sync: where runs come in. Status of each source, "Sync now", and GPX / TCX
 * file import for anything else (Garmin Connect, Coros, Suunto, Polar exports).
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Body, Button, Card, Divider, H3, Row, Screen, Small } from '../components/ui';
import { toDateKey } from '../domain/dates';
import { parseActivityFile } from '../domain/fileImport';
import type { Stream } from '../domain/streams';
import type { ImportedRun } from '../domain/types';
import { backfillAnalysis, importRuns, runAutoImport } from '../services/autoImport';
import { health } from '../services/health';
import { stravaConfigured } from '../services/strava';
import { refreshRecovery } from '../services/sync';
import { useStore } from '../state/store';
import { space, useColors } from '../theme';

function ago(ms?: number): string {
  if (!ms) return 'never';
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

async function readText(a: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web' && a.file) return a.file.text();
  return new File(a.uri).text();
}

export default function SyncScreen() {
  const c = useColors();
  const app = useStore((s) => s.app);
  const setHealthConnected = useStore((s) => s.setHealthConnected);
  const [busy, setBusy] = useState<'sync' | 'file' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const healthOn = app.health.connected && !!health.name;
  const stravaOn = !!app.profile?.strava && stravaConfigured();
  const analysed = (app.importedRuns ?? []).filter((r) => r.analysis).length;
  const pending = (app.importedRuns ?? []).filter((r) => (r.kind ?? 'run') === 'run' && !r.analysis && !r.analysisTried && r.source !== 'file').length;

  const syncNow = async () => {
    setBusy('sync');
    setMsg(null);
    const before = (useStore.getState().app.importedRuns ?? []).length;
    try {
      const counted = await runAutoImport();
      const added = (useStore.getState().app.importedRuns ?? []).length - before;
      setMsg(
        added === 0
          ? 'You’re up to date. Watch apps can take a few minutes to reach your health app or Strava.'
          : `${added} new activit${added === 1 ? 'y' : 'ies'} synced and analysed${counted.length ? `, ${counted.length} counted toward your plan` : ''}.`,
      );
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const more = async () => {
    setBusy('sync');
    const n = await backfillAnalysis(25).catch(() => 0);
    setBusy(null);
    setMsg(n ? `Analysed ${n} more past runs.` : 'Nothing more to analyse right now (Strava limits how fast we can fetch — try again in 15 minutes).');
  };

  const pickFiles = async () => {
    setMsg(null);
    const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: Platform.OS === 'ios' ? ['public.xml', 'public.data', 'public.item'] : '*/*' });
    if (res.canceled) return;
    setBusy('file');
    const runs: ImportedRun[] = [];
    const streams: Record<string, Stream> = {};
    const failed: string[] = [];
    let skipped = 0;
    for (const a of res.assets) {
      try {
        const parsed = parseActivityFile(a.name, await readText(a));
        if (!parsed) {
          failed.push(a.name);
          continue;
        }
        if (parsed.sport !== 'run') {
          skipped++;
          continue;
        }
        const id = `file-${parsed.startedAt}`;
        const dur = parsed.stream.t[parsed.stream.t.length - 1];
        runs.push({
          id,
          source: 'file',
          externalId: `${parsed.startedAt}`,
          date: toDateKey(parsed.startedAt),
          startedAt: parsed.startedAt,
          durationSec: dur,
          distanceM: Math.round(parsed.stream.d[parsed.stream.d.length - 1]),
          title: parsed.title,
          treadmill: !parsed.stream.ll,
        });
        streams[id] = parsed.stream;
      } catch {
        failed.push(a.name);
      }
    }
    const r = runs.length ? await importRuns(runs, streams, runs.length) : { added: 0 };
    setBusy(null);
    const parts = [
      r.added ? `Imported ${r.added} run${r.added === 1 ? '' : 's'}.` : runs.length ? 'Those runs were already here.' : '',
      skipped ? `${skipped} non-running file${skipped === 1 ? '' : 's'} skipped.` : '',
      failed.length ? `Couldn’t read ${failed.join(', ')} — only GPX and TCX work (export FIT files as GPX/TCX).` : '',
    ];
    setMsg(parts.filter(Boolean).join(' ') || 'Nothing imported.');
  };

  return (
    <Screen edges={['bottom']}>
      <Small>Record with whatever you like. Steady pulls your runs in, analyses them and ticks off your plan.</Small>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H3>Last synced</H3>
          <Body>{ago(app.lastAutoImport)}</Body>
        </Row>
        <Button big title={busy === 'sync' ? 'Syncing…' : 'Sync now'} onPress={() => void syncNow()} disabled={!!busy || (!healthOn && !stravaOn)} />
        {!healthOn && !stravaOn ? <Small>Connect a source below first, or import a file.</Small> : null}
        {msg ? <Small muted={false}>{msg}</Small> : null}
        <Small>
          {analysed} run{analysed === 1 ? '' : 's'} analysed.
          {pending ? ` ${pending} older run${pending === 1 ? '' : 's'} still to fetch detail for — a few are done each sync.` : ''}
        </Small>
        {pending ? <Button kind="ghost" title="Analyse more now" onPress={() => void more()} disabled={!!busy} /> : null}
      </Card>

      <Card style={{ gap: space.md }}>
        <H3>Sources</H3>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <Body style={{ fontWeight: '600' }}>{health.name ?? 'Health app'}</Body>
            <Small>
              {!health.name
                ? 'Not available on this device.'
                : healthOn
                  ? 'Connected · Apple Watch, Garmin, Coros, Polar, Nike Run Club and most apps write here.'
                  : 'Most watches and running apps write here.'}
            </Small>
          </View>
          {health.name && !healthOn ? (
            <Button
              kind="secondary"
              title="Connect"
              onPress={async () => {
                const ok = await health.connect().catch(() => false);
                if (ok) {
                  setHealthConnected(true);
                  void refreshRecovery();
                }
              }}
            />
          ) : healthOn ? (
            <Small style={{ color: c.primary, fontWeight: '700' }}>✓</Small>
          ) : null}
        </Row>
        <Divider />
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <Body style={{ fontWeight: '600' }}>Strava</Body>
            <Small>{!stravaConfigured() ? 'Not set up in this build yet.' : stravaOn ? `Connected as ${app.profile!.strava!.athlete} · full detail incl. map and HR.` : 'Anything that uploads to Strava (Garmin, Coros, Suunto, Wahoo…).'}</Small>
          </View>
          {stravaConfigured() && !stravaOn ? <Button kind="secondary" title="Connect" onPress={() => router.navigate({ pathname: '/profile', params: { view: 'plan' } })} /> : stravaOn ? <Small style={{ color: c.primary, fontWeight: '700' }}>✓</Small> : null}
        </Row>
      </Card>

      <Card style={{ gap: space.sm }}>
        <H3>Import files</H3>
        <Small>GPX or TCX files from any watch or app. In Garmin Connect: open an activity → ⚙ → Export to GPX/TCX. You can pick several at once.</Small>
        <Button kind="secondary" title={busy === 'file' ? 'Importing…' : 'Choose files'} onPress={() => void pickFiles()} disabled={!!busy} />
      </Card>

      {analysed > 0 ? <Button kind="ghost" title="See your analysis ›" onPress={() => router.navigate('/activity')} /> : null}
    </Screen>
  );
}
