import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/api/client';
import type { MenuItem, Review, ReviewsResponse } from '@/api/types';
import { CategoryTile, DealCard } from '@/components/DealCard';
import { Icon } from '@/components/Icon';
import { TermsText } from '@/components/TermsText';
import { Btn, Card, Empty, FONTS, Header, Screen, Txt, shadow } from '@/components/ui';
import type { Key } from '@/i18n/strings';
import { isOpenNow, shortDate } from '@/lib/format';
import { KEYS, getJSON, setJSON } from '@/lib/storage';
import { useAuth } from '@/state/auth';
import { useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

type Tab = 'deals' | 'menu' | 'rev' | 'info';
const MENU_ORDER = ['soup', 'main', 'snack', 'drink', 'dessert', 'bakery', 'other'];

/** Reviews hidden on this device after a report: named authors entirely, guest reviews one by one. */
const GUEST_NAMES = ['гость', 'қонақ', 'guest'];
type Blocked = { authors: string[]; ids: number[] };

function useBlocked() {
  const [blocked, setBlocked] = useState<Blocked>({ authors: [], ids: [] });
  useEffect(() => {
    getJSON<Blocked>(KEYS.blocked, { authors: [], ids: [] }).then(setBlocked);
  }, []);
  const save = (b: Blocked) => {
    setBlocked(b);
    setJSON(KEYS.blocked, b);
  };
  const isBlocked = (r: Review) =>
    blocked.ids.includes(r.id) || (!GUEST_NAMES.includes(r.author.toLowerCase()) && blocked.authors.includes(r.author));
  const block = (r: Review) => {
    if (r.author && !GUEST_NAMES.includes(r.author.toLowerCase())) save({ ...blocked, authors: [...new Set([...blocked.authors, r.author])].slice(-200) });
    else save({ ...blocked, ids: [...new Set([...blocked.ids, r.id])].slice(-500) });
  };
  const reset = () => save({ authors: [], ids: [] });
  return { isBlocked, block, reset };
}

export default function VenueScreen() {
  const params = useLocalSearchParams<{ id: string; tab?: string }>();
  const venueId = Number(params.id);
  const { c, dark, t } = useSettings();
  const deals = useDeals();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const info = deals.venueInfo(venueId);
  const list = deals.dealsOfVenue(venueId);
  const [tab, setTab] = useState<Tab>(params.tab === 'menu' || !list.length ? 'menu' : 'deals');
  const [menu, setMenu] = useState<MenuItem[] | null>(null);
  const [rev, setRev] = useState<ReviewsResponse | null>(null);

  const loadReviews = useCallback(async () => {
    const r = await api<ReviewsResponse>(`/venues/${venueId}/reviews`);
    setRev(r.data ?? { count: 0, avg: null, rating: null, items: [] });
  }, [venueId]);

  useEffect(() => {
    api<{ items: MenuItem[] }>(`/venues/${venueId}/menu`).then((r) => setMenu(r.data?.items ?? []));
    loadReviews();
  }, [venueId, loadReviews]);

  const rating = rev?.rating ?? info?.rating ?? null;
  const open = isOpenNow(info?.hours);

  const tabs: { k: Tab; label: Key; n?: number }[] = [
    { k: 'deals', label: 'p_deals', n: list.length },
    { k: 'menu', label: 'p_menu', n: menu?.length },
    { k: 'rev', label: 'p_rev', n: rev?.count },
    { k: 'info', label: 'p_contacts' },
  ];

  // the API has no single-venue endpoint: the screen needs the venue in a loaded list (deals, venues, saved)
  if (!info) {
    return (
      <Screen>
        <View style={{ padding: 16, paddingTop: 14 }}>
          <Header title="" back />
          <Empty text={t(deals.loading ? 'loading' : 'nothing')} />
        </View>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
        <View>
          <CategoryTile category={info.category} height={200} radius={28} />
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            accessibilityRole="button"
            accessibilityLabel={t('back')}
            style={[styles.back, { backgroundColor: dark ? 'rgba(27,38,34,0.92)' : '#ffffff' }, shadow(dark)]}
          >
            <Icon name="back" color={c.ink} />
          </Pressable>
        </View>

        <View style={{ paddingHorizontal: 2, paddingTop: 16 }}>
          <Txt w="xb" size={25} style={{ letterSpacing: -0.5 }} accessibilityRole="header">
            {info?.name ?? ''}
          </Txt>
          <View style={styles.tags}>
            <Tag text={`★ ${rating ?? '–'}`} color={dark ? '#f7c9a6' : '#8a3c17'} bg={c.accSoft} />
            {info?.category && ['canteen', 'fastfood', 'cafe', 'bakery', 'grocery', 'coffee'].includes(info.category) ? (
              <Tag text={t(info.category as 'cafe')} />
            ) : null}
            {open !== null ? <Tag text={t(open ? 'open_now' : 'closed_now')} color={open ? c.ok : c.red} /> : null}
            {info?.distance_m != null ? <Tag text={`${info.distance_m} ${t('away')}`} icon /> : null}
            {info?.verified ? (
              <Txt w="xb" size={12.5} color={c.ok} style={{ alignSelf: 'center' }}>
                ✓ {t('verified')}
              </Txt>
            ) : null}
          </View>
          {info?.address ? (
            <View style={styles.addr}>
              <Icon name="pin" size={16} color={c.mut} />
              <Txt w="sb" size={14} color={c.mut} style={{ flex: 1 }}>
                {info.address}
              </Txt>
            </View>
          ) : null}

          <View style={styles.prow}>
            {info?.phone ? (
              <Btn kind="pri" icon="phone" label={t('call')} style={styles.pbtn} onPress={() => Linking.openURL(`tel:${info.phone}`)} />
            ) : null}
            {info ? (
              <Btn
                kind={info.phone ? 'card' : 'pri'}
                icon="map"
                label={t('on_map')}
                style={styles.pbtn}
                onPress={() => {
                  deals.focusOn(info.lat, info.lon, 17);
                  router.navigate('/');
                }}
              />
            ) : null}
          </View>

          {/* scrolls sideways only when the tabs do not fit (long languages, low-vision mode) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.ptabs, { backgroundColor: c.soft2 }]}
            contentContainerStyle={styles.ptabsIn}
            accessibilityRole="tablist"
          >
            {tabs.map((x) => {
              const on = tab === x.k;
              return (
                <Pressable
                  key={x.k}
                  onPress={() => setTab(x.k)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={[styles.ptab, on && { backgroundColor: c.card }, on && shadow(dark)]}
                >
                  <Txt w="xb" size={13} color={on ? c.ink : c.mut} numberOfLines={1}>
                    {t(x.label)}
                  </Txt>
                  {x.n ? (
                    <View style={[styles.count, { backgroundColor: on ? c.accSoft : c.soft }]}>
                      <Txt w="xb" size={11} color={on ? (dark ? '#f7c9a6' : '#8a3c17') : c.mut}>
                        {x.n}
                      </Txt>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>

          {tab === 'deals' ? (
            list.length ? (
              <View style={{ gap: 14 }}>
                {list.map((d) => (
                  <DealCard key={d.id} deal={d} why inVenue />
                ))}
              </View>
            ) : (
              <Empty text={t('no_deals_here')} />
            )
          ) : null}
          {tab === 'menu' ? <MenuList menu={menu} /> : null}
          {tab === 'rev' ? <Reviews venueId={venueId} rev={rev} reload={loadReviews} /> : null}
          {tab === 'info' && info ? (
            <Card style={{ paddingHorizontal: 16 }}>
              <InfoRow label={t('addr')} value={info.address || t('no_addr')} />
              {info.hours ? (
                <InfoRow
                  label={t('hours')}
                  value={`${open === null ? '' : `${t(open ? 'open_now' : 'closed_now')} · `}${info.hours}`}
                  dot={open === null ? undefined : open ? c.ok : c.red}
                />
              ) : null}
              {info.phone ? <InfoRow label={t('phone')} value={info.phone} link={() => Linking.openURL(`tel:${info.phone}`)} /> : null}
            </Card>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Tag({ text, color, bg, icon }: { text: string; color?: string; bg?: string; icon?: boolean }) {
  const { c } = useSettings();
  return (
    <View style={[styles.tag, { backgroundColor: bg ?? c.card }]}>
      {icon ? <Icon name="pin" size={14} color={color ?? c.ink} /> : null}
      <Txt w="xb" size={12.5} color={color ?? c.ink}>
        {text}
      </Txt>
    </View>
  );
}

function InfoRow({ label, value, dot, link }: { label: string; value: string; dot?: string; link?: () => void }) {
  const { c } = useSettings();
  return (
    <View style={[styles.irow, { borderBottomColor: c.line }]}>
      <Txt w="b" size={14}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6 }}>
        {dot ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: dot }} /> : null}
        <Txt
          w="xb"
          size={14}
          color={link ? c.pri : c.ink}
          style={{ textAlign: 'right', flexShrink: 1 }}
          onPress={link}
          accessibilityRole={link ? 'link' : undefined}
        >
          {value}
        </Txt>
      </View>
    </View>
  );
}

function MenuList({ menu }: { menu: MenuItem[] | null }) {
  const { c, t } = useSettings();
  if (!menu) return <Empty text="…" />;
  if (!menu.length) return <Empty text={t('menu_empty')} />;
  return (
    <Card style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
      {MENU_ORDER.map((cat) => {
        const rows = menu.filter((i) => (MENU_ORDER.includes(i.category) ? i.category : 'other') === cat);
        if (!rows.length) return null;
        return (
          <View key={cat}>
            <Txt w="xb" size={11} color={c.mut} style={{ letterSpacing: 0.6, textTransform: 'uppercase', paddingTop: 14, paddingBottom: 2 }}>
              {t(`m_${cat}` as 'm_main')}
            </Txt>
            {rows.map((i, n) => (
              <View key={`${i.id ?? n}-${i.name}`} style={[styles.irow, { borderBottomColor: c.line }]}>
                <Txt w="b" size={14} style={{ flex: 1 }}>
                  {i.name}
                </Txt>
                <Txt w="xb" size={14}>
                  {i.price} ₸
                </Txt>
              </View>
            ))}
          </View>
        );
      })}
    </Card>
  );
}

function Reviews({ venueId, rev, reload }: { venueId: number; rev: ReviewsResponse | null; reload: () => Promise<void> }) {
  const { c, dark, t, fs, settings } = useSettings();
  const { profile } = useAuth();
  const toast = useToast();
  const { isBlocked, block, reset } = useBlocked();
  const [star, setStar] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const body = text.trim();
    if (!star || body.length < 3) return toast(t('rev_need'));
    setBusy(true);
    const r = await api<Review>(`/venues/${venueId}/reviews`, {
      method: 'POST',
      body: { author: (profile.name || t('guest')).slice(0, 30), rating: star, body },
    });
    setBusy(false);
    if (r.status === 0) return toast(t('net_err'));
    if (r.status === 400) return toast(t('rev_bad'));
    if (r.status === 429) return toast(t('rev_often'));
    if (!r.ok) return toast(r.error ?? t('fail'));
    setStar(0);
    setText('');
    toast(t(r.status === 200 ? 'rev_upd' : 'rev_ok'));
    reload();
  };

  const report = async (review: Review) => {
    const r = await api(`/reviews/${review.id}/report`, { method: 'POST' });
    if (!r.ok) return toast(r.status === 0 ? t('net_err') : t('fail'));
    block(review);
    toast(t('reported'), 3500);
  };

  const shown = rev ? rev.items.filter((x) => !isBlocked(x)) : [];
  const hidden = rev ? rev.items.length - shown.length : 0;

  return (
    <View>
      <Card style={{ padding: 14, gap: 10, marginBottom: 10 }}>
        <View>
          <Txt w="xb" size={15}>
            {t('rev_write')}
          </Txt>
          <Txt w="sb" size={12} color={c.mut} style={{ marginTop: 2 }}>
            {t('rev_once')}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="radiogroup">
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} onPress={() => setStar(n)} accessibilityRole="radio" accessibilityLabel={`${n}`} accessibilityState={{ checked: star === n }} hitSlop={4}>
              <Txt w="b" size={30} color={star >= n ? c.star : c.swOff}>
                ★
              </Txt>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('rev_ph')}
          placeholderTextColor={c.faint}
          multiline
          maxLength={500}
          accessibilityLabel={t('rev_write')}
          style={[styles.textarea, { backgroundColor: c.soft, color: c.ink, fontSize: fs(15) }]}
        />
        <Btn kind="pri" label={t('rev_send')} onPress={send} disabled={busy} />
      </Card>
      <View style={{ marginHorizontal: 4, marginBottom: 12 }}>
        <TermsText template="agree" />
      </View>
      {!rev ? (
        <Empty text="…" />
      ) : !shown.length ? (
        <Empty text={t('rev_empty')} />
      ) : (
        shown.map((r) => (
          <Card key={r.id} style={{ padding: 14, marginBottom: 10 }}>
            <View style={styles.rh}>
              <View style={[styles.rav, { backgroundColor: c.lav }]}>
                <Txt w="xb" size={15} color={c.pri}>
                  {r.author.charAt(0).toUpperCase()}
                </Txt>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt w="xb" size={14} numberOfLines={1}>
                  {r.author}
                </Txt>
                <Txt w="sb" size={12} color={c.mut}>
                  {shortDate(r.created_at, settings.lang)} ·{' '}
                  <Txt w="b" size={12} color={c.star}>
                    {'★'.repeat(r.rating)}
                    {'☆'.repeat(5 - r.rating)}
                  </Txt>
                </Txt>
              </View>
              <Btn small label={t('report')} onPress={() => report(r)} />
            </View>
            <Txt w="sb" size={14} lh={1.45}>
              {r.body}
            </Txt>
          </Card>
        ))
      )}
      {hidden ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <Txt w="sb" size={12} color={c.mut}>
            {t('hidden_n', hidden)}
          </Txt>
          <Btn small label={t('show_hidden')} onPress={reset} kind={dark ? 'card' : 'soft'} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  back: { position: 'absolute', left: 12, top: 12, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, marginBottom: 12 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  addr: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prow: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 6 },
  pbtn: { flex: 1, minHeight: 48, borderRadius: 18 },
  ptabs: { flexGrow: 0, borderRadius: 18, marginTop: 8, marginBottom: 14 },
  ptabsIn: { flexGrow: 1, gap: 4, padding: 4 },
  ptab: { flexGrow: 1, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 14, paddingVertical: 9, paddingHorizontal: 6 },
  count: { borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1 },
  irow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  textarea: { minHeight: 84, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONTS.sb, textAlignVertical: 'top' },
  rh: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  rav: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
