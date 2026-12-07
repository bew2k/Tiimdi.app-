import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Key } from '@/i18n/strings';
import { useSettings } from '@/state/settings';

import { Icon, type IconName } from './Icon';
import { Txt } from './ui';

const TABS: Record<string, { icon: IconName; label: Key }> = {
  index: { icon: 'pin', label: 'nav_map' },
  nearby: { icon: 'list', label: 'nav_feed' },
  saved: { icon: 'heart', label: 'nav_saved' },
  settings: { icon: 'gear', label: 'nav_settings' },
};

/** A floating white pill with icons; the active tab is a pine pill that also shows its name. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { c, tk, dark } = useSettings();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: c.bg, paddingBottom: Math.max(insets.bottom, 10), paddingTop: 6, paddingHorizontal: 14 }}>
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          { backgroundColor: c.card, boxShadow: dark ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px rgba(60,45,25,0.10)' },
        ]}
      >
        {state.routes.map((route, index) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === index;
          const label = tk(tab.label);
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={[styles.item, focused ? [styles.active, { backgroundColor: c.pri }] : styles.idle]}
            >
              <Icon name={tab.icon} size={23} color={focused ? c.onPri : c.mut} />
              {focused ? (
                <Txt w="xb" size={14} color={c.onPri} numberOfLines={1}>
                  {label}
                </Txt>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 4, padding: 6, borderRadius: 26 },
  item: { minHeight: 52, borderRadius: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  idle: { flex: 1, paddingHorizontal: 10 },
  active: { flexGrow: 0, flexShrink: 0, paddingLeft: 18, paddingRight: 20 },
});
