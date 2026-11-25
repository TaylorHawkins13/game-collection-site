/**
 * Per-run time-series streams, one small JSON file each (downsampled to ≤1500
 * points). Kept out of the persisted app state so it stays fast; the state only
 * holds the `RunAnalysis` summary and a `streamId`.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { downsample, type Stream } from '../domain/streams';

const web = Platform.OS === 'web';
const KEY = (id: string) => `steady-stream-${id}`;

function dir(): Directory {
  const d = new Directory(Paths.document, 'streams');
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export function saveStream(id: string, s: Stream): string {
  const json = JSON.stringify(downsample(s, 1500));
  try {
    if (web) globalThis.localStorage?.setItem(KEY(id), json);
    else new File(dir(), `${id}.json`).writeSync(json);
  } catch {
    // Storage full / unavailable: the summary is still kept, only the charts are lost.
  }
  return id;
}

export function loadStream(id: string | undefined): Stream | null {
  if (!id) return null;
  try {
    const raw = web ? globalThis.localStorage?.getItem(KEY(id)) : (() => {
      const f = new File(dir(), `${id}.json`);
      return f.exists ? f.textSync() : null;
    })();
    return raw ? (JSON.parse(raw) as Stream) : null;
  } catch {
    return null;
  }
}

export function deleteAllStreams() {
  try {
    if (web) {
      for (const k of Object.keys(globalThis.localStorage ?? {})) if (k.startsWith('steady-stream-')) globalThis.localStorage.removeItem(k);
    } else {
      const d = new Directory(Paths.document, 'streams');
      if (d.exists) d.delete();
    }
  } catch {
    // ignore
  }
}
