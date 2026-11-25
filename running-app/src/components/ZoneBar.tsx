import { Text, View } from 'react-native';
import { ZONE_LABELS } from '../domain/streams';
import { formatDuration } from '../domain/gps';
import { useColors } from '../theme';

export const ZONE_COLORS = ['#8DA3B8', '#2F7D62', '#E8C33D', '#E8873D', '#C4553F'];

/** Time in the 5 heart-rate zones as one stacked bar plus a legend. */
export function ZoneBar({ zones, legend = true }: { zones: number[]; legend?: boolean }) {
  const c = useColors();
  const total = zones.reduce((a, b) => a + b, 0);
  if (total <= 0) return <Text style={{ color: c.textMuted, fontSize: 13 }}>No heart-rate data.</Text>;
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{ flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', backgroundColor: c.surfaceAlt }}
        accessible
        accessibilityLabel={zones.map((z, i) => `${ZONE_LABELS[i]} ${Math.round((z / total) * 100)}%`).join(', ')}
      >
        {zones.map((z, i) => (z > 0 ? <View key={i} style={{ flex: z, backgroundColor: ZONE_COLORS[i] }} /> : null))}
      </View>
      {legend
        ? zones.map((z, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: ZONE_COLORS[i] }} />
              <Text style={{ color: c.text, fontSize: 13, flex: 1 }}>{ZONE_LABELS[i]}</Text>
              <Text style={{ color: c.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
                {formatDuration(z)} · {Math.round((z / total) * 100)}%
              </Text>
            </View>
          ))
        : null}
    </View>
  );
}
