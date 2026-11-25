/**
 * Parse GPX and TCX activity files (what Garmin Connect, Coros, Suunto, Strava,
 * Polar and most watches export) into a stream. Plain string scanning, so it
 * runs anywhere without an XML library; tolerant of namespaces and missing fields.
 */
import { fromPoints, type Stream } from './streams.ts';

export interface ParsedActivity {
  format: 'gpx' | 'tcx';
  startedAt: number;
  title: string;
  sport: 'run' | 'strength' | 'other';
  stream: Stream;
}

const num = (s: string | undefined) => {
  const v = s != null ? parseFloat(s) : NaN;
  return Number.isFinite(v) ? v : undefined;
};
/** Inner text of the first <tag> (any namespace prefix). */
function tag(src: string, name: string): string | undefined {
  const m = src.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i'));
  return m?.[1].trim();
}
function blocks(src: string, name: string): string[] {
  return src.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${name}>)`, 'gi')) ?? [];
}
function attr(el: string, name: string): string | undefined {
  return el.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'))?.[1] ?? el.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i'))?.[1];
}
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function sportOf(raw: string | undefined): ParsedActivity['sport'] {
  const s = (raw ?? '').toLowerCase();
  if (!s || /run|jog|trail|treadmill/.test(s)) return 'run';
  if (/strength|weight|gym|yoga|pilates|core/.test(s)) return 'strength';
  return 'other';
}

export function parseGpx(xml: string): ParsedActivity | null {
  const pts = blocks(xml, 'trkpt').map((p) => {
    const time = tag(p, 'time');
    const hr = num(tag(p, 'hr')) ?? num(tag(p, 'heartrate'));
    return { t: time ? Date.parse(time) : NaN, lat: num(attr(p, 'lat')), lng: num(attr(p, 'lon')), alt: num(tag(p, 'ele')) ?? null, hr };
  });
  const valid = pts.filter((p) => Number.isFinite(p.t) && p.lat != null && p.lng != null);
  if (valid.length < 2) return null;
  const hr = valid.filter((p) => p.hr != null).map((p) => ({ t: p.t, bpm: p.hr! }));
  const stream = fromPoints(valid, hr);
  if (!stream) return null;
  const trk = blocks(xml, 'trk')[0] ?? xml;
  return {
    format: 'gpx',
    startedAt: valid[0].t,
    title: decode(tag(trk, 'name') ?? 'Imported run'),
    sport: sportOf(tag(trk, 'type')),
    stream,
  };
}

export function parseTcx(xml: string): ParsedActivity | null {
  const activity = blocks(xml, 'Activity')[0];
  if (!activity) return null;
  const tps = blocks(activity, 'Trackpoint').map((p) => {
    const time = tag(p, 'Time');
    const pos = tag(p, 'Position');
    const hrBlock = tag(p, 'HeartRateBpm');
    return {
      t: time ? Date.parse(time) : NaN,
      lat: pos ? num(tag(pos, 'LatitudeDegrees')) : undefined,
      lng: pos ? num(tag(pos, 'LongitudeDegrees')) : undefined,
      alt: num(tag(p, 'AltitudeMeters')) ?? null,
      d: num(tag(p, 'DistanceMeters')),
      hr: hrBlock ? num(tag(hrBlock, 'Value')) : undefined,
    };
  });
  const valid = tps.filter((p) => Number.isFinite(p.t) && (p.d != null || (p.lat != null && p.lng != null)));
  if (valid.length < 2) return null;
  // Use the watch's own distance when it's there (treadmill/footpod runs have no GPS).
  const withD = valid.every((p) => p.d != null);
  const stream = fromPoints(
    valid.map((p) => ({ t: p.t, lat: p.lat, lng: p.lng, alt: p.alt, ...(withD ? { d: p.d } : {}) })),
    valid.filter((p) => p.hr != null).map((p) => ({ t: p.t, bpm: p.hr! })),
  );
  if (!stream) return null;
  return {
    format: 'tcx',
    startedAt: valid[0].t,
    title: decode(tag(activity, 'Notes') ?? 'Imported run'),
    sport: sportOf(attr(activity, 'Sport')),
    stream,
  };
}

export function parseActivityFile(name: string, text: string): ParsedActivity | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.tcx') || /<TrainingCenterDatabase/i.test(text)) return parseTcx(text);
  if (lower.endsWith('.gpx') || /<gpx[\s>]/i.test(text)) return parseGpx(text);
  return null;
}
