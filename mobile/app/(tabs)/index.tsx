import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FilterSheet } from '@/components/FilterSheet';
import { Icon } from '@/components/Icon';
import { DealMap } from '@/components/map/DealMap';
import { type PinProps, buildPins } from '@/components/map/layers';
import type { DealMapHandle } from '@/components/map/types';
import { FONTS, RoundBtn, Txt, shadow } from '@/components/ui';
import { ALMATY_CENTER } from '@/lib/format';
import { useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

/** Map tab: only the search field, the filter button and two round buttons over the map. */
export default function MapScreen() {
  const { c, dark, t, fs, settings } = useSettings();
  const deals = useDeals();
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const map = useRef<DealMapHandle>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // the first start asks for the location once; later starts use it if it was allowed
  useEffect(() => {
    deals.locate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (deals.focus) map.current?.flyTo(deals.focus.lat, deals.focus.lon, deals.focus.zoom);
  }, [deals.focus]);

  const pins = useMemo(
    () => buildPins(deals.result.deals, deals.result.menuVenues, deals.quiet, deals.result.active),
    [deals.result, deals.quiet],
  );

  const onPin = (p: PinProps) => {
    router.push({ pathname: '/venue/[id]', params: { id: String(p.venueId), tab: p.dealId ? 'deals' : 'menu' } });
  };

  const locate = async () => {
    const r = await deals.locate(true);
    if (r === 'found') toast(t('geo_found'));
    else if (r === 'outside') {
      toast(t('geo_out'), 3500);
      deals.setPoint(ALMATY_CENTER.lat, ALMATY_CENTER.lon);
      deals.focusOn(ALMATY_CENTER.lat, ALMATY_CENTER.lon, 14.2);
    } else if (r === 'denied') {
      if (Platform.OS === 'web') toast(t('geo_denied'), 4000);
      else
        Alert.alert(t('locate'), t('geo_denied'), [
          { text: t('cancel'), style: 'cancel' },
          { text: t('open_settings'), onPress: () => Linking.openSettings() },
        ]);
    } else if (r === 'error') toast(t('fail'));
  };

  const r = deals.result;
  let hint = '';
  if (deals.failed) hint = t('net_err');
  else if (r.hint.length) hint = `${t('looking')}: ${r.hint.join(', ')}`;
  else if (deals.loaded && r.active && !r.deals.length && !r.menuVenues.length) hint = t('nothing');
  else if (deals.loaded && !deals.items.length && !deals.venues.length) hint = t('empty_area');

  return (
    <View style={{ flex: 1, backgroundColor: c.soft2 }}>
      <DealMap
        ref={map}
        center={deals.me}
        radius={deals.filters.radius}
        pins={pins}
        dark={dark}
        lowVision={settings.lv}
        onPinPress={onPin}
        onMapPress={(lat, lon) => deals.setPoint(lat, lon)}
        insets={{ top: insets.top + 70, bottom: 0 }}
      />

      <View style={[styles.top, { top: insets.top + 14 }]} pointerEvents="box-none">
        <View style={styles.bar}>
          <View style={[styles.search, { backgroundColor: c.card }, shadow(dark, true)]}>
            <Icon name="search" size={18} color={c.mut} stroke={2.2} />
            <TextInput
              value={deals.query}
              onChangeText={deals.setQuery}
              placeholder={t('search_ph')}
              placeholderTextColor={c.faint}
              accessibilityLabel={t('search')}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              style={[styles.input, { color: c.ink, fontSize: fs(15) }]}
            />
            {deals.query ? (
              <Pressable onPress={() => deals.setQuery('')} accessibilityLabel={t('reset')} hitSlop={8}>
                <Icon name="close" size={18} color={c.mut} />
              </Pressable>
            ) : deals.loading && !deals.loaded ? (
              <ActivityIndicator size="small" color={c.mut} />
            ) : null}
          </View>
          <RoundBtn icon="tune" label={t('filters')} onPress={() => setFiltersOpen(true)} active={filtersOpen} dot={deals.filtersActive} />
        </View>
        {hint ? (
          <Pressable
            onPress={deals.failed ? deals.load : undefined}
            style={[styles.hint, { backgroundColor: c.card }, shadow(dark)]}
            accessibilityRole={deals.failed ? 'button' : 'text'}
          >
            <Txt w="b" size={12} color={c.ink}>
              {hint}
              {deals.failed ? ` · ${t('retry')}` : ''}
            </Txt>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.fabs} pointerEvents="box-none">
        <RoundBtn icon="sparkle" label={t('assistant')} primary onPress={() => router.push('/assistant')} />
        <RoundBtn icon="locate" label={t('locate')} onPress={locate} />
      </View>

      <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 14, right: 14, gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, height: 50, borderRadius: 25, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, fontFamily: FONTS.sb, paddingVertical: 0, height: '100%' },
  hint: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  fabs: { position: 'absolute', right: 14, bottom: 18, gap: 10, alignItems: 'flex-end' },
});
