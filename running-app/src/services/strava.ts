/**
 * Strava: connect, import activities and their streams (pace, HR, altitude, GPS). Off unless the build has
 * EXPO_PUBLIC_STRAVA_CLIENT_ID and EXPO_PUBLIC_STRAVA_TOKEN_URL (the strava-token
 * edge function). Tokens are kept in the device's secure store.
 */
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { toDateKey } from '../domain/dates';
import { fromPoints, type Stream } from '../domain/streams';
import type { ImportedRun } from '../domain/types';

const CLIENT_ID = process.env.EXPO_PUBLIC_STRAVA_CLIENT_ID;
const TOKEN_URL = process.env.EXPO_PUBLIC_STRAVA_TOKEN_URL || 'https://kjbguadmsmygiupzbhhy.supabase.co/functions/v1/strava-token';
const REDIRECT = 'steady://strava';
const KEY = 'steady.strava.tokens';
const API = 'https://www.strava.com/api/v3';

export const stravaConfigured = () => !!CLIENT_ID && !!TOKEN_URL && Platform.OS !== 'web';

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
}

async function save(t: Tokens) {
  await SecureStore.setItemAsync(KEY, JSON.stringify(t));
}
async function load(): Promise<Tokens | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  return raw ? (JSON.parse(raw) as Tokens) : null;
}

async function exchange(body: Record<string, string>): Promise<Tokens & { athlete?: { firstname?: string } }> {
  const r = await fetch(TOKEN_URL!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error(data?.error ?? 'Strava connection failed.');
  return data;
}

/** Opens Strava's authorisation page (the Strava app if installed). Returns the athlete's first name. */
export async function connectStrava(): Promise<string> {
  if (!stravaConfigured()) throw new Error('Strava isn’t set up in this build yet.');
  const url =
    `https://www.strava.com/oauth/mobile/authorize?client_id=${encodeURIComponent(CLIENT_ID!)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&approval_prompt=auto&scope=${encodeURIComponent('read,activity:read_all')}`;
  const res = await WebBrowser.openAuthSessionAsync(url, REDIRECT);
  if (res.type !== 'success') throw new Error('Strava connection was cancelled.');
  const params = new URL(res.url).searchParams;
  if (params.get('error')) throw new Error('Strava access was declined.');
  const code = params.get('code');
  const scope = params.get('scope') ?? '';
  if (!code) throw new Error('Strava didn’t return a code.');
  if (!scope.includes('activity:read')) throw new Error('Please allow Steady to read your activities, then try again.');
  const t = await exchange({ code });
  await save(t);
  return t.athlete?.firstname ?? 'Strava athlete';
}

async function accessToken(): Promise<string> {
  const t = await load();
  if (!t) throw new Error('Connect Strava first.');
  if (t.expires_at * 1000 - Date.now() > 60_000) return t.access_token;
  const fresh = await exchange({ refresh_token: t.refresh_token });
  await save(fresh);
  return fresh.access_token;
}

export async function disconnectStrava(): Promise<void> {
  try {
    const token = await accessToken();
    await fetch('https://www.strava.com/oauth/deauthorize', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    // already disconnected / offline — still forget locally
  }
  await SecureStore.deleteItemAsync(KEY);
}

/** Runs from Strava since `sinceMs` (paged, up to 600). */
export async function importFromStrava(sinceMs: number): Promise<ImportedRun[]> {
  const token = await accessToken();
  const out: ImportedRun[] = [];
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(`${API}/athlete/activities?after=${Math.floor(sinceMs / 1000)}&per_page=200&page=${page}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error('Couldn’t read your Strava activities.');
    const list = (await r.json()) as {
      id: number;
      name: string;
      sport_type?: string;
      type?: string;
      start_date: string;
      moving_time: number;
      distance: number;
      average_heartrate?: number;
      trainer?: boolean;
      external_id?: string | null;
    }[];
    for (const x of list) {
      const t = x.sport_type ?? x.type ?? '';
      const isRun = ['Run', 'TrailRun', 'VirtualRun'].includes(t);
      const isStrength = ['WeightTraining', 'Workout', 'Crossfit', 'Yoga', 'Pilates'].includes(t);
      if (!isRun && !isStrength) continue;
      const startedAt = Date.parse(x.start_date);
      out.push({
        id: `sv-${x.id}`,
        source: 'strava',
        kind: isRun ? 'run' : 'strength',
        externalId: String(x.id),
        date: toDateKey(startedAt),
        startedAt,
        durationSec: x.moving_time,
        distanceM: isRun && x.distance ? Math.round(x.distance) : undefined,
        avgHr: x.average_heartrate ? Math.round(x.average_heartrate) : undefined,
        treadmill: !!x.trainer || t === 'VirtualRun',
        title: x.name,
      });
    }
    if (list.length < 200) break;
  }
  return out;
}

/** Full stream for one Strava activity. Costs one API request (Strava allows 100 per 15 min). */
export async function stravaStream(activityId: string): Promise<Stream | null> {
  const token = await accessToken();
  const r = await fetch(`${API}/activities/${activityId}/streams?keys=time,distance,heartrate,altitude,latlng&key_by_type=true`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 429) throw new Error('rate_limited');
  if (!r.ok) return null;
  const data = (await r.json()) as Record<string, { data: unknown[] } | undefined>;
  const time = data.time?.data as number[] | undefined;
  const dist = data.distance?.data as number[] | undefined;
  if (!time?.length || !dist?.length) return null;
  const hr = data.heartrate?.data as number[] | undefined;
  const alt = data.altitude?.data as number[] | undefined;
  const ll = data.latlng?.data as [number, number][] | undefined;
  return fromPoints(
    time.map((t, i) => ({ t: t * 1000, d: dist[i], alt: alt?.[i] ?? null, lat: ll?.[i]?.[0], lng: ll?.[i]?.[1] })),
    hr ? time.map((t, i) => ({ t: t * 1000, bpm: hr[i] })) : [],
  );
}
