import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import type { MenuItem, Venue } from '@/api/types';
import { CategoryTile, DealCard } from '@/components/DealCard';
import { Icon } from '@/components/Icon';
import { Btn, Empty, Screen, Txt, shadow } from '@/components/ui';
import { useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';

type Row = { kind: 'deal'; index: number } | { kind: 'menu'; venue: Venue; dishHits: MenuItem[] };

/** Nearby tab: ranked deal cards and the "what to get for your budget" tip. */
export default function NearbyScreen() {
  const { c, dark, t } = useSettings();
  const deals = useDeals();
  const [adviceOpen, setAdviceOpen] = useState(false);
  const r = deals.result;
  const rows: Row[] = [...r.deals.map((_, index) => ({ kind: 'deal' as const, index })), ...r.menuVenues.map((m) => ({ kind: 'menu' as const, ...m }))];
  const n = deals.items.length;
  const sub = !deals.loaded ? t('feed_sub') : n ? `${t('n_deals', n)} · ${t(deals.ranker === 'ml' ? 'by_ml' : 'by_value')}` : t('no_deals');

  return (
    <Screen>
      <FlatList
        data={rows}
        keyExtractor={(row) => (row.kind === 'deal' ? `d${r.deals[row.index].id}` : `v${row.venue.id}`)}
        contentContainerStyle={{ padding: 16, paddingTop: 20, gap: 14 }}
        refreshControl={<RefreshControl refreshing={deals.loading && deals.loaded} onRefresh={deals.load} tintColor={c.mut} colors={[c.pri]} />}
        ListHeaderComponent={
          <View>
            <Txt w="xb" size={27} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
              {t('feed_title')}
            </Txt>
            <Txt w="sb" size={14} color={c.mut} style={{ marginTop: 4, marginBottom: 16 }}>
              {sub}
            </Txt>
            {deals.advice ? (
              <Pressable
                onPress={() => setAdviceOpen((v) => !v)}
                style={[styles.advice, { backgroundColor: c.card }, shadow(dark)]}
                accessibilityRole="button"
              >
                <View style={[styles.bot, { backgroundColor: c.accSoft }]}>
                  <Icon name="sparkle" size={16} color={dark ? '#f7c9a6' : '#8a3c17'} fill={dark ? '#f7c9a6' : '#8a3c17'} stroke={1} />
                </View>
                <Txt w="sb" size={13} color={c.mut} numberOfLines={adviceOpen ? undefined : 3} style={{ flex: 1 }} lh={1.4}>
                  <Txt w="xb" size={13}>
                    {t(deals.advice.ai ? 'advice_ai' : 'advice')}:{' '}
                  </Txt>
                  {deals.advice.text}
                </Txt>
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          deals.failed ? (
            <View style={{ alignItems: 'center' }}>
              <Empty text={t('net_err')} />
              <Btn label={t('retry')} onPress={deals.load} />
            </View>
          ) : deals.loaded ? (
            <Empty text={r.active ? t('nothing') : t('empty_area')} />
          ) : (
            <Empty text={t('loading')} />
          )
        }
        renderItem={({ item: row }) =>
          row.kind === 'deal' ? (
            <DealCard deal={r.deals[row.index]} dishHits={r.deals[row.index].dishHits} top={row.index === 0} position={row.index} />
          ) : (
            <MenuVenueCard venue={row.venue} dishHits={row.dishHits} />
          )
        }
      />
    </Screen>
  );
}

/** A venue without a matching deal but with a matching dish in its menu (search results). */
function MenuVenueCard({ venue, dishHits }: { venue: Venue; dishHits: MenuItem[] }) {
  const { c, dark, t } = useSettings();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/venue/[id]', params: { id: String(venue.id), tab: 'menu' } })}
      style={[styles.card, { backgroundColor: c.card }, shadow(dark)]}
      accessibilityRole="button"
    >
      <CategoryTile category={venue.category} />
      <View style={{ padding: 16, paddingTop: 12 }}>
        <Txt w="xb" size={24}>
          {dishHits[0]?.price} ₸
        </Txt>
        <Txt w="xb" size={16} style={{ marginTop: 8 }}>
          {dishHits.slice(0, 2).map((m) => m.name).join(' · ')}
        </Txt>
        <Txt w="sb" size={13} color={c.mut}>
          {venue.name} · {Math.round(venue.distance_m)} {t('m')} · ★ {venue.rating ?? '–'}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  advice: { borderRadius: 22, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 2 },
  bot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 24, overflow: 'hidden' },
});
