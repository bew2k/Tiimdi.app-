import { useRouter } from 'expo-router';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { Deal, MenuItem, ScorePart } from '@/api/types';
import { track } from '@/lib/events';
import { timeLeft } from '@/lib/format';
import { useAuth } from '@/state/auth';
import { useDeals } from '@/state/deals';
import { useSaved } from '@/state/saved';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';
import { CATEGORY_TINT, mix } from '@/theme/colors';

import { Icon, type IconName } from './Icon';
import { Btn, Txt, shadow } from './ui';

/** Category tile: a soft tint with a line icon (the showcase has no venue photos). */
export function CategoryTile({ category, dealType, height = 112, radius = 0 }: { category: string; dealType?: string; height?: number; radius?: number }) {
  const { c, dark } = useSettings();
  const [bg, fg] = CATEGORY_TINT[category] ?? ['#ece6dc', '#5c6862'];
  const icon: IconName = dealType === 'surprise_box' ? 'box' : ((CATEGORY_TINT[category] ? category : 'cafe') as IconName);
  const size = height >= 180 ? 84 : 58;
  return (
    <View style={[styles.tile, { height, borderRadius: radius, backgroundColor: dark ? mix(c.card, bg, 0.16) : bg }]}>
      <Icon name={icon} size={size} color={dark ? bg : fg} stroke={height >= 180 ? 1.3 : 1.4} />
    </View>
  );
}

function TypeBadge({ deal }: { deal: Deal }) {
  const { c, dark, t } = useSettings();
  if (deal.deal_type !== 'surprise_box' && deal.deal_type !== 'happy_hour') return null;
  const box = deal.deal_type === 'surprise_box';
  const left = timeLeft(deal.ends_at, t('h_short'), t('min_short'));
  const bg = box ? c.accSoft : dark ? '#3a311d' : '#f6ead0';
  const fg = box ? (dark ? '#f7c9a6' : '#8a3c17') : dark ? '#f0d48a' : '#7a5a12';
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Txt w="xb" size={12} color={fg}>
        {t(box ? 'dt_box' : 'dt_hh')}
        {left ? ` · ${t('left_time')} ${left}` : ''}
      </Txt>
    </View>
  );
}

const WHY_MAX: Record<ScorePart, number> = { discount: 35, cheap: 25, close: 25, popular: 15 };

/** "Why it is on top": points per formula criterion, and the ML explanation when the model ranked it. */
export function WhyBox({ deal }: { deal: Deal }) {
  const { c, t } = useSettings();
  const { mlLabels } = useDeals();
  if (!deal.score_parts) return null;
  return (
    <View style={[styles.why, { backgroundColor: c.soft }]}>
      <View style={styles.whyHead}>
        <Txt w="xb" size={14}>
          {t('why_title')}
        </Txt>
        <View style={[styles.score, { backgroundColor: c.pri }]}>
          <Txt w="xb" size={12} color={c.onPri}>
            {deal.score} / 100
          </Txt>
        </View>
      </View>
      {(Object.keys(WHY_MAX) as ScorePart[]).map((k) => {
        const v = deal.score_parts?.[k] ?? 0;
        return (
          <View key={k} style={styles.whyRow}>
            <Txt w="b" size={12.5} color={c.mut} style={{ width: 92 }}>
              {t(`w_${k}` as 'w_cheap')}
            </Txt>
            <View style={[styles.bar, { backgroundColor: c.card }]}>
              <View style={{ width: `${Math.min(100, Math.round((100 * v) / WHY_MAX[k]))}%`, height: '100%', backgroundColor: c.acc, borderRadius: 4 }} />
            </View>
            <Txt w="xb" size={12.5} style={{ minWidth: 52, textAlign: 'right' }} numberOfLines={1}>
              {v}
              <Txt w="sb" size={11} color={c.mut}>
                {' '}/ {WHY_MAX[k]}
              </Txt>
            </Txt>
          </View>
        );
      })}
      {deal.ml_why && deal.ml_why.length && deal.ml_score != null ? (
        <View style={[styles.ml, { borderTopColor: c.line }]}>
          <Txt w="sb" size={12.5} color={c.mut}>
            {t('why_ml', deal.ml_score)}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
            {deal.ml_why.map(([k]) => (
              <View key={k} style={[styles.mlTag, { backgroundColor: c.card }]}>
                <Txt w="xb" size={12}>
                  {mlLabels[k] || k}
                </Txt>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

interface CardProps {
  deal: Deal;
  dishHits?: MenuItem[];
  top?: boolean;
  ended?: boolean;
  why?: boolean;
  position?: number;
  /** don't open the venue on tap (the card is already on the venue screen) */
  inVenue?: boolean;
}

export const DealCard = memo(function DealCard({ deal, dishHits, top, ended, why, position, inVenue }: CardProps) {
  const { c, dark, t } = useSettings();
  const saved = useSaved();
  const { user, refresh, profile, saveProfile } = useAuth();
  const { load } = useDeals();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const isSaved = saved.isSaved(deal.id);

  const open = () => {
    if (inVenue) return;
    track('click', deal, position ?? null);
    router.push({ pathname: '/venue/[id]', params: { id: String(deal.venue_id) } });
  };

  const upvote = async () => {
    setBusy(true);
    const r = await api<{ upvotes: number }>(`/deals/${deal.id}/upvote`, { method: 'POST' });
    setBusy(false);
    if (r.status === 0) return toast(t('net_err'));
    if (r.status === 409) return toast(t('already'));
    if (!r.ok) return toast(t('fail'));
    toast(t('voted'));
    if (user) refresh();
    else saveProfile({ conf: profile.conf + 1 });
    load();
  };

  const toggleSave = () => toast(t(saved.toggle(deal) ? 'saved_ok' : 'unsaved'));

  // The card is a plain container: the tappable main area, the heart and the action buttons are siblings,
  // so no button sits inside another one (screen readers and the web preview need that).
  return (
    <View style={[styles.card, { backgroundColor: c.card }, shadow(dark)]}>
      <Pressable
        onPress={open}
        disabled={inVenue}
        accessibilityRole={inVenue ? undefined : 'button'}
        accessibilityLabel={`${deal.title}, ${deal.price} ₸, ${deal.venue_name}`}
      >
        <View style={ended ? { opacity: 0.6 } : null}>
          <CategoryTile category={deal.category} dealType={deal.deal_type} />
        </View>
        {ended ? (
          <View style={styles.ribbon}>
            <Txt w="xb" size={13} color="#ffffff">
              {t('ended')}
            </Txt>
          </View>
        ) : null}
        {deal.discount_pct ? (
          <View style={[styles.off, { backgroundColor: c.acc }]}>
            <Txt w="xb" size={13} color="#1e2b27">
              −{deal.discount_pct}%
            </Txt>
          </View>
        ) : null}
        {top ? (
          <View style={[styles.crown, { backgroundColor: dark ? c.acc : c.brand }]}>
            <Txt w="xb" size={11} color={dark ? '#1e2b27' : '#ffffff'}>
              {t('top_pick')}
            </Txt>
          </View>
        ) : null}
        <View style={styles.info}>
          <TypeBadge deal={deal} />
          <View style={[styles.priceRow, ended && { opacity: 0.55 }]}>
            <Txt w="xb" size={24} style={{ letterSpacing: -0.5 }}>
              {deal.price} ₸
            </Txt>
            {deal.old_price ? (
              <Txt w="b" size={14} color={c.faint} style={{ textDecorationLine: 'line-through', marginLeft: 8 }}>
                {deal.old_price}
              </Txt>
            ) : null}
          </View>
          <Txt w="xb" size={16} style={[{ marginTop: 8, marginBottom: 2 }, ended && { opacity: 0.55 }]} lh={1.25}>
            {deal.title || deal.venue_name}
          </Txt>
          <Txt w="sb" size={13} color={c.mut}>
            {deal.venue_name} · {deal.distance_m != null ? `${deal.distance_m} ${t('m')}` : '–'} · ★ {deal.rating ?? '–'}
          </Txt>
          {dishHits && dishHits.length ? (
            <View style={[styles.dish, { backgroundColor: c.lav }]}>
              <Txt w="b" size={12} color={c.pri} lh={1.3}>
                {t('in_menu')}: {dishHits.slice(0, 2).map((m) => `${m.name} · ${m.price} ₸`).join(', ')}
              </Txt>
            </View>
          ) : null}
          {ended ? (
            <View style={[styles.endnote, { backgroundColor: c.soft }]}>
              <Txt w="sb" size={12} color={c.mut} lh={1.35}>
                {t('ended_note')}
              </Txt>
            </View>
          ) : null}
        </View>
      </Pressable>
      <View style={styles.foot}>
        {why && !ended ? <WhyBox deal={deal} /> : null}
        <View style={styles.acts}>
          {ended ? (
            <Btn small label={t('remove')} onPress={() => saved.remove(deal.id)} />
          ) : (
            <Btn small icon="check" label={`${t('confirm_price')} · ${deal.upvotes}`} onPress={upvote} disabled={busy} />
          )}
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('save')}
        accessibilityState={{ selected: isSaved }}
        onPress={toggleSave}
        hitSlop={6}
        style={[styles.heart, { backgroundColor: dark ? 'rgba(27,38,34,0.92)' : 'rgba(255,255,255,0.94)' }, shadow(dark)]}
      >
        <Icon name="heart" size={20} color={isSaved ? '#e0824a' : c.ink} fill={isSaved ? '#e0824a' : 'none'} stroke={2.1} />
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 24, overflow: 'hidden' },
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  off: { position: 'absolute', left: 12, top: 12, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  heart: { position: 'absolute', right: 12, top: 12, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  crown: { position: 'absolute', left: 12, top: 80, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  ribbon: { position: 'absolute', left: 0, right: 0, top: 44, alignItems: 'center', paddingVertical: 7, backgroundColor: 'rgba(30,43,39,0.78)' },
  info: { paddingHorizontal: 16, paddingTop: 12 },
  foot: { paddingHorizontal: 16, paddingBottom: 16 },
  badge: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3, marginBottom: 6 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline' },
  dish: { marginTop: 6, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5 },
  endnote: { marginTop: 8, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  acts: { flexDirection: 'row', gap: 8, marginTop: 12 },
  why: { marginTop: 12, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  whyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  score: { borderRadius: 9, paddingHorizontal: 9, paddingVertical: 3 },
  whyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  bar: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  ml: { marginTop: 8, paddingTop: 8, borderTopWidth: 1 },
  mlTag: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
});
