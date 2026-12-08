import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Picker } from '@/components/Picker';
import { Card, ListRow, PRESSED, RoundBtn, Screen, Txt } from '@/components/ui';
import type { Lang } from '@/i18n/strings';
import { openPage } from '@/lib/pages';
import { useSupportLinks } from '@/lib/support';
import { useAuth } from '@/state/auth';
import { type ThemeMode, useSettings } from '@/state/settings';

const LANGS: { value: Lang; label: string }[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'kk', label: 'Қазақша' },
  { value: 'en', label: 'English' },
];

/**
 * Settings tab (gear): the glasses button for low-vision mode, the profile row, language and theme
 * (rows that open a picker), Telegram / WhatsApp support, About, Privacy and Terms.
 */
export default function SettingsScreen() {
  const { c, t, settings, update } = useSettings();
  const { user, profile } = useAuth();
  const router = useRouter();
  const support = useSupportLinks();
  const [pick, setPick] = useState<'lang' | 'theme' | null>(null);

  const name = (user ? profile.name || user.display_name || user.username : profile.name) || t('guest');
  const points = user ? user.points : profile.conf * 2;
  const role = user ? t(`role_${user.role}` as 'role_user') : t('role_user');
  const themes: { value: ThemeMode; label: string }[] = [
    { value: 'auto', label: t('th_auto') },
    { value: 'light', label: t('th_light') },
    { value: 'dark', label: t('th_dark') },
  ];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 20, paddingBottom: 28 }}>
        <View style={styles.head}>
          <Txt w="b" size={27} style={{ letterSpacing: -0.6, flex: 1 }} accessibilityRole="header">
            {t('nav_settings')}
          </Txt>
          <RoundBtn icon="glasses" label={t('s_lv')} toggle active={settings.lv} onPress={() => update({ lv: !settings.lv })} />
        </View>

        <Pressable
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel={`${t('nav_profile')}: ${name}`}
          style={({ pressed }) => [styles.prow, { backgroundColor: c.card, opacity: pressed ? PRESSED : 1 }]}
        >
          <Avatar name={name} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt w="b" size={17} numberOfLines={1}>
              {name}
            </Txt>
            <Txt w="b" size={12} color={c.mut} numberOfLines={1}>
              {role} · {t('pts', points)}
              {user ? '' : ` · ${t('guest_tag')}`}
            </Txt>
          </View>
          <Icon name="chev" size={20} color={c.faint} />
        </Pressable>

        <Card style={styles.list}>
          <ListRow icon="globe" label={t('s_lang')} value={LANGS.find((l) => l.value === settings.lang)?.label} onPress={() => setPick('lang')} />
          <ListRow icon="moon" label={t('s_theme')} value={themes.find((x) => x.value === settings.theme)?.label} onPress={() => setPick('theme')} last />
        </Card>

        {support.length ? (
          <Card style={styles.list}>
            {support.map((s, i) => (
              <ListRow key={s.key} icon={s.icon} label={t(s.label)} onPress={() => Linking.openURL(s.url)} last={i === support.length - 1} />
            ))}
          </Card>
        ) : null}

        <Card style={styles.list}>
          <ListRow icon="info" label={t('m_about')} onPress={() => router.push('/about')} />
          <ListRow icon="shield" label={t('m_privacy')} onPress={() => openPage('/privacy')} />
          <ListRow icon="doc" label={t('m_terms')} onPress={() => openPage('/terms')} last />
        </Card>

        <Txt w="sb" size={11} color={c.faint} style={{ textAlign: 'center', marginTop: 18 }} lh={1.5}>
          Tiimdi 0.26 · {t('map_credit')} © OpenStreetMap, OpenFreeMap
        </Txt>
      </ScrollView>

      <Picker<Lang> open={pick === 'lang'} title={t('s_lang')} options={LANGS} value={settings.lang} onPick={(lang) => update({ lang })} onClose={() => setPick(null)} />
      <Picker<ThemeMode> open={pick === 'theme'} title={t('s_theme')} options={themes} value={settings.theme} onPick={(theme) => update({ theme })} onClose={() => setPick(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  prow: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 24, padding: 14, marginTop: 8, marginBottom: 6 },
  list: { paddingHorizontal: 16, marginTop: 12 },
});
