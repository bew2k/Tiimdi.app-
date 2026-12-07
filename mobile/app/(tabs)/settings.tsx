import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Card, ListRow, Screen, Section, Seg, Switch, Txt } from '@/components/ui';
import type { Lang } from '@/i18n/strings';
import { openPage } from '@/lib/pages';
import { useAuth } from '@/state/auth';
import { type ThemeMode, useSettings } from '@/state/settings';

/** Settings tab (gear): profile row, language, theme, low-vision mode, help and legal pages. */
export default function SettingsScreen() {
  const { c, t, settings, update } = useSettings();
  const { user, profile } = useAuth();
  const router = useRouter();
  // Telegram / WhatsApp support contacts set by the operator on the server (GET /app-config); hidden until set
  const [contacts, setContacts] = useState<{ telegram: string; whatsapp: string }>({ telegram: '', whatsapp: '' });
  useEffect(() => {
    api<{ support?: { telegram?: string; whatsapp?: string } }>('/app-config').then((r) =>
      setContacts({ telegram: r.data?.support?.telegram ?? '', whatsapp: r.data?.support?.whatsapp ?? '' }),
    );
  }, []);
  const name = (user ? profile.name || user.display_name || user.username : profile.name) || t('guest');
  const points = user ? user.points : profile.conf * 2;
  const role = user ? t(`role_${user.role}` as 'role_user') : t('role_user');

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 20, paddingBottom: 28 }}>
        <Txt w="xb" size={27} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
          {t('nav_settings')}
        </Txt>

        <Pressable
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel={`${t('nav_profile')}: ${name}`}
          style={({ pressed }) => [styles.prow, { backgroundColor: c.card, opacity: pressed ? 0.8 : 1 }]}
        >
          <Avatar name={name} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt w="xb" size={17} numberOfLines={1}>
              {name}
            </Txt>
            <Txt w="b" size={12} color={c.mut} numberOfLines={1}>
              {role} · {t('pts', points)}
              {user ? '' : ` · ${t('guest_tag')}`}
            </Txt>
          </View>
          <Icon name="chev" size={20} color={c.faint} />
        </Pressable>

        <Section title={t('s_general')} />
        <Card style={{ paddingHorizontal: 16 }}>
          <View style={[styles.row, { borderBottomColor: c.line, borderBottomWidth: 1 }]}>
            <Txt w="xb" size={14}>
              {t('s_lang')}
            </Txt>
            <Seg<Lang>
              value={settings.lang}
              onChange={(lang) => update({ lang })}
              options={[
                { value: 'ru', label: 'Рус' },
                { value: 'kk', label: 'Қаз' },
                { value: 'en', label: 'Eng' },
              ]}
            />
          </View>
          <View style={styles.row}>
            <Txt w="xb" size={14}>
              {t('s_theme')}
            </Txt>
            <Seg<ThemeMode>
              value={settings.theme}
              onChange={(theme) => update({ theme })}
              options={[
                { value: 'auto', label: t('th_auto') },
                { value: 'light', label: t('th_light') },
                { value: 'dark', label: t('th_dark') },
              ]}
            />
          </View>
        </Card>

        <Section title={t('s_access')} />
        <Card style={{ paddingHorizontal: 16 }}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt w="xb" size={14}>
                {t('s_lv')}
              </Txt>
              <Txt w="sb" size={12} color={c.mut} style={{ marginTop: 2 }}>
                {t('s_lv_sub')}
              </Txt>
            </View>
            <Switch value={settings.lv} onChange={(lv) => update({ lv })} label={t('s_lv')} />
          </View>
        </Card>

        <Section title={t('s_help')} />
        <Card style={{ paddingHorizontal: 16 }}>
          <ListRow label={t('m_support')} onPress={() => router.push('/support')} />
          {contacts.telegram ? <ListRow label={t('m_tg')} onPress={() => Linking.openURL(`https://t.me/${contacts.telegram}`)} /> : null}
          {contacts.whatsapp ? <ListRow label={t('m_wa')} onPress={() => Linking.openURL(`https://wa.me/${contacts.whatsapp}`)} /> : null}
          <ListRow label={t('m_about')} onPress={() => router.push('/about')} />
          <ListRow label={t('m_privacy')} onPress={() => openPage('/privacy')} />
          <ListRow label={t('m_terms')} onPress={() => openPage('/terms')} last />
        </Card>

        <Txt w="sb" size={11} color={c.faint} style={{ textAlign: 'center', marginTop: 18 }} lh={1.5}>
          Tiimdi 0.25 · {t('map_credit')} © OpenStreetMap, OpenFreeMap
        </Txt>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  prow: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 24, padding: 14, marginTop: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 12, minHeight: 56 },
});
