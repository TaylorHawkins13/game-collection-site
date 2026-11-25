import { Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useColors } from '../theme';

/**
 * Small line chart for trends and per-run streams. Gaps (null) break the line.
 * `invert` puts low values at the top (pace: faster = higher).
 */
export function LineChart({
  values,
  height = 110,
  color,
  invert,
  format = (v) => String(Math.round(v)),
  xLabels,
  dots,
  label,
  minSpan = 0,
}: {
  values: (number | null)[];
  height?: number;
  color?: string;
  invert?: boolean;
  format?: (v: number) => string;
  xLabels?: [string, string];
  dots?: boolean;
  label?: string;
  /** Smallest y range to show (e.g. 20 m for elevation, so a flat run looks flat). */
  minSpan?: number;
}) {
  const c = useColors();
  const col = color ?? c.primary;
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (nums.length < 2) {
    return <Text style={{ color: c.textMuted, fontSize: 13, paddingVertical: 8 }}>Not enough data yet.</Text>;
  }
  // Trim outliers (GPS glitches) to the 3rd–97th percentile for scaling.
  const sorted = [...nums].sort((a, b) => a - b);
  let lo = sorted[Math.floor(sorted.length * 0.03)];
  let hi = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.97) - 1)];
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const span = hi - lo || 1;
  const W = 300;
  const pad = 4;
  const x = (i: number) => (values.length === 1 ? W / 2 : (i / (values.length - 1)) * W);
  const y = (v: number) => {
    const f = Math.max(0, Math.min(1, (v - lo) / span));
    return pad + (invert ? f : 1 - f) * (height - 2 * pad);
  };
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  const top = invert ? lo : hi;
  const bottom = invert ? hi : lo;
  return (
    <View accessible accessibilityLabel={`${label ?? 'Chart'}: from ${format(nums[0])} to ${format(nums[nums.length - 1])}, range ${format(lo)} to ${format(hi)}`}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1 }}>
          <Svg width="100%" height={height} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none">
            <Line x1={0} x2={W} y1={pad} y2={pad} stroke={c.border} strokeWidth={1} />
            <Line x1={0} x2={W} y1={height - pad} y2={height - pad} stroke={c.border} strokeWidth={1} />
            <Path d={d} stroke={col} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {dots ? values.map((v, i) => (v == null ? null : <Circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={col} />)) : null}
          </Svg>
        </View>
        <View style={{ justifyContent: 'space-between', marginLeft: 6, minWidth: 40 }}>
          <Text style={{ color: c.textMuted, fontSize: 11 }}>{format(top)}</Text>
          <Text style={{ color: c.textMuted, fontSize: 11 }}>{format(bottom)}</Text>
        </View>
      </View>
      {xLabels ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginRight: 46 }}>
          <Text style={{ color: c.textMuted, fontSize: 11 }}>{xLabels[0]}</Text>
          <Text style={{ color: c.textMuted, fontSize: 11 }}>{xLabels[1]}</Text>
        </View>
      ) : null}
    </View>
  );
}
