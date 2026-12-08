import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Key } from '@/i18n/strings';
import { useSettings } from '@/state/settings';

import { Icon, type IconName } from './Icon';
import { PRESSED } from './ui';

const TABS: Record<string, { icon: IconName; label: Key }> = {
  index: { icon: 'pin', label: 'nav_map' },
  nearby: { icon: 'list', label: 'nav_feed' },
  saved: { icon: 'heart', label: 'nav_saved' },
  settings: { icon: 'gear', label: 'nav_settings' },
};

/** A floating white bar with icons only (no text, also not on the active tab); the active tab gets an accent-tinted pill. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { c, tk, dark } = useSettings();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: c.bg, paddingBottom: Math.max(insets.bottom, 10), paddingTop: 6, paddingHorizontal: 14 }}>
      <View
        accessibilityRole="tablist"
        style={[styles.bar, { backgroundColor: c.card, boxShadow: dark ? '0 6px 20px rgba(0,0,0,0.45)' : '0 6px 20px rgba(16,24,40,0.10)' }]}
      >
        {state.routes.map((route, index) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === index;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={tk(tab.label)}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={({ pressed }) => [styles.item, focused && { backgroundColor: c.lav }, pressed && { opacity: PRESSED }]}
            >
              <Icon name={tab.icon} size={24} color={focused ? c.pri : c.mut} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 4, padding: 6, borderRadius: 24 },
  item: { flex: 1, minHeight: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
