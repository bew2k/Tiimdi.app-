import { Pressable, StyleSheet, View } from 'react-native';

import type { Deal, MenuItem, Venue } from '@/api/types';
import { CategoryTile } from '@/components/DealCard';
import { Icon } from '@/components/Icon';
import { PRESSED, Txt, shadow } from '@/components/ui';
import { isOpenNow } from '@/lib/format';
import { useSettings } from '@/state/settings';

/** What a tapped pin stands for: its best deal, or a venue (with the dishes that matched the search). */
export type PinTarget = { deal: Deal } | { venue: Venue; dishHits: MenuItem[] };

/**
 * The small card under the map after a pin tap (as in the web app): category tile, name, venue or category,
 * distance, open or closed, and on the right the price and discount. A tap opens the venue.
 */
export function PinCard({ target, onOpen }: { target: PinTarget; onOpen: () => void }) {
  const { c, dark, t } = useSettings();
  const deal = 'deal' in target ? target.deal : null;
  const venue = 'venue' in target ? target.venue : null;
  const hits = 'dishHits' in target ? target.dishHits : [];
  const category = deal?.category ?? venue?.category ?? '';
  const venueName = deal?.venue_name ?? venue?.name ?? '';
  const title = deal ? deal.title || deal.venue_name : hits.length ? hits.slice(0, 2).map((m) => m.name).join(' · ') : venueName;
  const distance = deal ? deal.distance_m : venue ? Math.round(venue.distance_m) : undefined;
  const open = isOpenNow(deal ? deal.venue_hours : venue?.hours);
  const sub = [
    title !== venueName ? venueName : t(category as 'cafe'),
    distance != null ? `${distance} ${t('m')}` : '',
    open === null ? '' : t(open ? 'open_now' : 'closed_now'),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${sub}${deal ? `, ${deal.price} ₸` : ''}`}
      style={({ pressed }) => [styles.card, { backgroundColor: c.card, opacity: pressed ? PRESSED : 1 }, shadow(dark, true)]}
    >
      <CategoryTile category={category} dealType={deal?.deal_type} height={52} width={52} radius={14} />
      <View style={styles.mid}>
        <Txt w="b" size={16} numberOfLines={1}>
          {title}
        </Txt>
        <Txt w="m" size={13} color={c.mut} numberOfLines={1}>
          {sub}
        </Txt>
      </View>
      {deal ? (
        <View style={styles.right}>
          <Txt w="b" size={17}>
            {deal.price} ₸
          </Txt>
          {deal.discount_pct ? (
            <Txt w="b" size={13} color={c.accText}>
              −{deal.discount_pct}%
            </Txt>
          ) : null}
        </View>
      ) : (
        <Icon name="chev" size={20} color={c.faint} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 12 },
  mid: { flex: 1, minWidth: 0, gap: 2 },
  right: { alignItems: 'flex-end', gap: 2 },
});
