import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FilterSheet } from '@/components/FilterSheet';
import { Icon } from '@/components/Icon';
import { DealMap } from '@/components/map/DealMap';
import { type PinProps, buildPins } from '@/components/map/layers';
import { PinCard, type PinTarget } from '@/components/map/PinCard';
import type { DealMapHandle } from '@/components/map/types';
import { FONTS, RoundBtn, Txt, shadow } from '@/components/ui';
import { ALMATY_CENTER } from '@/lib/format';
import { useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

/**
 * Map tab: only the search field, the filter button, plain pins and two round buttons over the map.
 * A pin tap shows a small card at the bottom; a tap on the card opens the venue.
 */
export default function MapScreen() {
  const { c, dark, t, fs } = useSettings();
  const deals = useDeals();
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const map = useRef<DealMapHandle>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [picked, setPicked] = useState<{ venueId: number; dealId: number } | null>(null);

  // the first start asks for the location once; later starts use it if it was allowed
  useEffect(() => {
    deals.locate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (deals.focus) map.current?.flyTo(deals.focus.lat, deals.focus.lon, deals.focus.zoom);
  }, [deals.focus]);

  // what the tapped pin stands for; the card disappears when its pin is no longer on the map
  const target = useMemo((): PinTarget | null => {
    if (!picked) return null;
    if (picked.dealId) {
      const deal = deals.result.deals.find((d) => d.id === picked.dealId);
      return deal ? { deal } : null;
    }
    const hit = deals.result.menuVenues.find((m) => m.venue.id === picked.venueId);
    if (hit) return hit;
    const venue = deals.quiet.find((v) => v.id === picked.venueId);
    return venue && !deals.result.active ? { venue, dishHits: [] } : null;
  }, [picked, deals.result, deals.quiet]);

  const pins = useMemo(
    () => buildPins(deals.result.deals, deals.result.menuVenues, deals.quiet, deals.result.active, target ? picked?.venueId ?? null : null),
    [deals.result, deals.quiet, target, picked],
  );

  const onPin = (p: PinProps) => setPicked({ venueId: p.venueId, dealId: p.dealId });

  const openPicked = () => {
    if (!picked) return;
    router.push({ pathname: '/venue/[id]', params: { id: String(picked.venueId), tab: picked.dealId ? 'deals' : 'menu' } });
  };

  // a tap on the map first closes the pin card, the next one moves the search point
  const onMapPress = (lat: number, lon: number) => {
    if (target) setPicked(null);
    else deals.setPoint(lat, lon);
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
        onPinPress={onPin}
        onMapPress={onMapPress}
        insets={{ top: insets.top + 70, bottom: target ? 90 : 0 }}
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

      <View style={[styles.fabs, target && { bottom: 100 }]} pointerEvents="box-none">
        <RoundBtn icon="sparkle" label={t('assistant')} primary onPress={() => router.push('/assistant')} />
        <RoundBtn icon="locate" label={t('locate')} onPress={locate} />
      </View>

      {target ? <PinCard target={target} onOpen={openPicked} /> : null}

      <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 14, right: 14, gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: { flex: 1, height: 50, borderRadius: 25, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // outlineWidth: no browser focus ring in the web preview (the caret shows the focus, as in the web app)
  input: { flex: 1, minWidth: 0, fontWeight: FONTS.sb, paddingVertical: 0, height: '100%', outlineWidth: 0 },
  hint: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  fabs: { position: 'absolute', right: 14, bottom: 18, gap: 10, alignItems: 'flex-end' },
});
