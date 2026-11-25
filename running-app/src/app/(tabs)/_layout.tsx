import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { Pressable, View, type ColorValue } from 'react-native';
import { useStore } from '../../state/store';
import { useColors } from '../../theme';

/** Centre button: runs are recorded in the runner's own app, so this opens Sync. */
function SyncButton() {
  const c = useColors();
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Pressable
        onPress={() => router.push('/sync')}
        accessibilityRole="button"
        accessibilityLabel="Sync runs"
        style={({ pressed }) => ({
          marginTop: -18,
          width: 60,
          height: 60,
          borderRadius: 30,
          backgroundColor: c.primary,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 4,
          borderColor: c.surface,
          opacity: pressed ? 0.85 : 1,
          shadowColor: '#000',
          shadowOpacity: 0.18,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 2 },
          elevation: 4,
        })}
      >
        <Ionicons name="sync" size={26} color={c.primaryText} />
      </Pressable>
    </View>
  );
}

export default function TabsLayout() {
  const c = useColors();
  const profile = useStore((s) => s.app.profile);
  if (!profile) return <Redirect href="/onboarding" />;
  const icon =
    (name: keyof typeof Ionicons.glyphMap) =>
    ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.text,
        tabBarInactiveTintColor: c.textMuted,
        tabBarLabelStyle: { fontWeight: '600' },
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="feed" options={{ title: 'Feed', tabBarIcon: icon('people-outline') }} />
      <Tabs.Screen name="sync-slot" options={{ title: 'Sync', tabBarButton: () => <SyncButton /> }} />
      <Tabs.Screen name="activity" options={{ title: 'Analysis', tabBarIcon: icon('analytics-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
