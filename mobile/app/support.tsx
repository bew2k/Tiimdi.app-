import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { api } from '@/api/client';
import type { SupportTopic } from '@/api/types';
import { Btn, Card, Chip, Field, Header, Screen, Txt } from '@/components/ui';
import type { Key } from '@/i18n/strings';
import { useSettings } from '@/state/settings';
import { useToast } from '@/state/toast';

const TOPICS: [SupportTopic, Key][] = [
  ['general', 'sup_t_general'],
  ['wrong_price', 'sup_t_price'],
  ['business', 'sup_t_biz'],
  ['bug', 'sup_t_bug'],
];

/** Message to the moderators (POST /support). */
export default function SupportScreen() {
  const params = useLocalSearchParams<{ topic?: string }>();
  const { c, t } = useSettings();
  const router = useRouter();
  const toast = useToast();
  const [topic, setTopic] = useState<SupportTopic>(TOPICS.some(([k]) => k === params.topic) ? (params.topic as SupportTopic) : 'general');
  const [contact, setContact] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const message = msg.trim();
    if (message.length < 3) return setErr(t('sup_need'));
    setBusy(true);
    const r = await api('/support', { method: 'POST', body: { topic, message, contact: contact.trim() || null } });
    setBusy(false);
    if (r.status === 0) return setErr(t('net_err'));
    if (r.status === 429) return setErr(t('too_many'));
    if (r.status === 400) return setErr(t('sup_bad'));
    if (!r.ok) return setErr(t('fail'));
    toast(t('sup_ok'), 3500);
    if (router.canGoBack()) router.back();
    else router.replace('/settings');
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Header title={t('support')} back />
          <Txt w="sb" size={14} color={c.mut} lh={1.45} style={{ marginHorizontal: 4, marginBottom: 14 }}>
            {t('sup_sub')}
          </Txt>
          <Card style={{ padding: 16, gap: 14 }}>
            <View style={{ gap: 8 }}>
              <Txt w="b" size={12} color={c.mut}>
                {t('sup_topic')}
              </Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {TOPICS.map(([k, label]) => (
                  <Chip key={k} soft label={t(label)} on={topic === k} onPress={() => setTopic(k)} />
                ))}
              </View>
            </View>
            <Field label={t('sup_contact')} value={contact} onChangeText={setContact} maxLength={120} autoCapitalize="none" autoComplete="email" />
            <Field
              label={t('sup_msg')}
              value={msg}
              onChangeText={(v) => {
                setMsg(v);
                setErr('');
              }}
              multiline
              maxLength={600}
            />
            <Txt w="sb" size={11} color={c.faint} style={{ textAlign: 'right', marginTop: -8 }}>
              {msg.length} / 600
            </Txt>
            {err ? (
              <Txt w="b" size={13} color={c.red} accessibilityLiveRegion="polite">
                {err}
              </Txt>
            ) : null}
            <Btn kind="pri" icon="send" label={t('send')} onPress={send} disabled={busy} />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
