// Web preview fallback (react-native-maps is native-only): the route as a plain line, no map tiles.
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { trimRouteEnds } from '../domain/gps';
import type { RoutePoint } from '../domain/types';
import { radius, useColors } from '../theme';

export function RouteMap({ route, hideEnds, height = 220, thumbnail }: { route?: RoutePoint[]; hideEnds: boolean; height?: number; thumbnail?: boolean }) {
  const c = useColors();
  const shown = useMemo(() => (route ? (hideEnds ? trimRouteEnds(route) : route) : []), [route, hideEnds]);
  if (thumbnail && shown.length < 2) return null;
  if (shown.length < 2) {
    return (
      <View style={{ height: 80, borderRadius: radius.md, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: c.textMuted }}>No route for this session.</Text>
      </View>
    );
  }
  const lats = shown.map((p) => p.lat);
  const lngs = shown.map((p) => p.lng);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const xs = lngs.map((l) => l * k);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...lats), Math.max(...lats)];
  const W = 300;
  const span = Math.max(x1 - x0, ((y1 - y0) * W) / height, 1e-6);
  const pad = 12;
  const px = (x: number) => pad + ((x - x0) / span) * (W - 2 * pad) + ((W - 2 * pad) - ((x1 - x0) / span) * (W - 2 * pad)) / 2;
  const py = (y: number) => height - pad - ((y - y0) / span) * (W - 2 * pad) - ((height - 2 * pad) - ((y1 - y0) / span) * (W - 2 * pad)) / 2;
  const pts = shown.map((p, i) => `${px(xs[i]).toFixed(1)},${py(p.lat).toFixed(1)}`).join(' ');
  return (
    <View style={{ height, backgroundColor: c.surfaceAlt, borderRadius: thumbnail ? 0 : radius.md, overflow: 'hidden' }}>
      <Svg width="100%" height={height} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="xMidYMid meet">
        <Polyline points={pts} fill="none" stroke={c.mapLine} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        {!thumbnail ? <Circle cx={px(xs[0])} cy={py(shown[0].lat)} r={5} fill={c.primary} /> : null}
      </Svg>
    </View>
  );
}
