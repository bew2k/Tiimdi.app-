import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/api/client';
import type { AskResponse } from '@/api/types';
import { Icon } from '@/components/Icon';
import { Btn, FONTS, Header, Screen, Txt, shadow } from '@/components/ui';
import { useSupportLinks } from '@/lib/support';
import { useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';

/** One tappable result under a bot message: a deal, a dish from a menu, or a combo. */
interface Hit {
  key: string;
  title: string;
  sub: string;
  price: number;
  venueId: number;
  tab: 'deals' | 'menu';
  lat?: number;
  lon?: number;
}

interface Msg {
  id: number;
  me: boolean;
  text: string;
  hits?: Hit[];
  support?: boolean;
}

function hitsOf(r: AskResponse, t: (k: 'combo' | 'm') => string): Hit[] {
  const out: Hit[] = [];
  (r.deals ?? []).forEach((d) =>
    out.push({
      key: `d${d.id}`,
      title: d.title,
      sub: `${d.venue_name} · ${d.distance_m ?? '?'} ${t('m')}`,
      price: d.price,
      venueId: d.venue_id,
      tab: 'deals',
      lat: d.lat,
      lon: d.lon,
    }),
  );
  (r.dishes ?? []).forEach((m) =>
    out.push({
      key: `m${m.item_id}`,
      title: m.dish_name,
      sub: `${m.venue_name} · ${m.distance_m} ${t('m')}`,
      price: m.price,
      venueId: m.venue_id,
      tab: 'menu',
      lat: m.lat,
      lon: m.lon,
    }),
  );
  const cb = r.combo;
  if (cb?.main) {
    const a = cb.addon;
    out.push({
      key: 'combo',
      title: `${t('combo')}: ${cb.main.name}${a ? ` + ${a.name}` : ''}`,
      sub: `${cb.main.venue_name}${a && !a.same_venue ? ` + ${a.venue_name}` : ''}`,
      price: cb.total_price,
      venueId: cb.main.venue_id,
      tab: cb.main.kind === 'deal' ? 'deals' : 'menu',
    });
  }
  return out;
}

/** Chat with the assistant (POST /ai/ask): it explains the ready-made selection and never changes prices. */
export default function AssistantScreen() {
  const { c, dark, t, fs, dict } = useSettings();
  const deals = useDeals();
  const router = useRouter();
  // when the assistant cannot help, it offers the Telegram / WhatsApp support links (if the operator set them)
  const support = useSupportLinks();
  const insets = useSafeAreaInsets();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<FlatList<Msg>>(null);
  const nextId = useRef(1);

  const push = (m: Omit<Msg, 'id'>) => setMsgs((old) => [...old, { ...m, id: nextId.current++ }]);

  const ask = async (q: string) => {
    const query = q.trim().slice(0, 300);
    if (!query || busy) return;
    setText('');
    push({ me: true, text: query });
    setBusy(true);
    const r = await api<AskResponse>('/ai/ask', {
      method: 'POST',
      body: { query, lat: deals.me.lat, lon: deals.me.lon, radius: deals.filters.radius, budget: deals.filters.budget },
      timeoutMs: 30000,
    });
    setBusy(false);
    if (!r.ok || !r.data) return push({ me: false, text: t(r.status === 0 ? 'net_err' : 'ai_err') });
    push({ me: false, text: r.data.reply, hits: hitsOf(r.data, t), support: r.data.show_support_form });
  };

  const openHit = (h: Hit) => {
    if (deals.venueInfo(h.venueId)) {
      router.push({ pathname: '/venue/[id]', params: { id: String(h.venueId), tab: h.tab } });
    } else if (h.lat != null && h.lon != null) {
      deals.focusOn(h.lat, h.lon, 17);
      router.navigate('/');
    }
  };

  const data: Msg[] = [{ id: 0, me: false, text: t('ai_hello') }, ...msgs];

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
          <Header title={t('assistant')} back />
        </View>
        <FlatList
          ref={list}
          data={data}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 10 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item: m }) => (
            <View
              style={[
                styles.msg,
                m.me
                  ? { alignSelf: 'flex-end', backgroundColor: c.pri, borderBottomRightRadius: 6 }
                  : [{ alignSelf: 'flex-start', backgroundColor: c.card, borderBottomLeftRadius: 6 }, shadow(dark)],
              ]}
              accessibilityLabel={`${m.me ? t('you') : t('assistant')}: ${m.text}`}
            >
              <Txt w="sb" size={14.5} lh={1.42} color={m.me ? c.onPri : c.ink}>
                {m.text}
              </Txt>
              {m.hits?.length ? (
                <View style={{ gap: 6, marginTop: 10 }}>
                  {m.hits.map((h) => (
                    <Pressable
                      key={h.key}
                      onPress={() => openHit(h)}
                      accessibilityRole="button"
                      accessibilityHint={t('open_venue')}
                      style={({ pressed }) => [styles.hit, { backgroundColor: c.soft, opacity: pressed ? 0.7 : 1 }]}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt w="xb" size={13.5} numberOfLines={2}>
                          {h.title}
                        </Txt>
                        <Txt w="sb" size={12} color={c.mut} numberOfLines={1}>
                          {h.sub}
                        </Txt>
                      </View>
                      <Txt w="b" size={14} color={c.ink}>
                        {h.price} ₸
                      </Txt>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {m.support
                ? support.map((l) => (
                    <Btn key={l.key} kind="pri" small icon={l.icon} label={t(l.label)} onPress={() => Linking.openURL(l.url)} style={{ marginTop: 8 }} />
                  ))
                : null}
            </View>
          )}
          ListFooterComponent={
            busy ? (
              <View style={[styles.msg, styles.wait, { backgroundColor: c.card, marginTop: 10 }]} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={c.mut} />
                <Txt w="sb" size={13} color={c.mut}>
                  {t('ai_wait')}
                </Txt>
              </View>
            ) : undefined
          }
        />
        {msgs.length === 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
            {dict.qchips.map(([label, q]) => (
              <Pressable
                key={label}
                onPress={() => ask(q)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.chip, { backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }, shadow(dark)]}
              >
                <Txt w="b" size={13}>
                  {label}
                </Txt>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('ai_ph')}
            placeholderTextColor={c.faint}
            maxLength={300}
            returnKeyType="send"
            onSubmitEditing={() => ask(text)}
            accessibilityLabel={t('ai_ph')}
            style={[styles.input, { backgroundColor: c.card, color: c.ink, fontSize: fs(15) }, shadow(dark)]}
          />
          <Pressable
            onPress={() => ask(text)}
            disabled={busy || !text.trim()}
            accessibilityRole="button"
            accessibilityLabel={t('send')}
            style={[styles.send, { backgroundColor: c.pri, opacity: busy || !text.trim() ? 0.5 : 1 }]}
          >
            <Icon name="send" size={20} color={c.onPri} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  msg: { maxWidth: '88%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 11 },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  chip: { height: 38, paddingHorizontal: 14, borderRadius: 19, justifyContent: 'center' },
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  input: { flex: 1, height: 50, borderRadius: 25, paddingHorizontal: 18, fontWeight: FONTS.sb },
  send: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
});
