import Constants from 'expo-constants';
import { ScrollView, View } from 'react-native';

import { API_URL } from '@/api/client';
import { Card, Header, ListRow, Screen, Txt } from '@/components/ui';
import { openPage } from '@/lib/pages';
import { useSettings } from '@/state/settings';

/** About: how the selection is made, legal pages, version and map credits. */
export default function AboutScreen() {
  const { c, t } = useSettings();
  const steps = [t('about_1'), t('about_2'), t('about_3'), t('about_4')];
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 14, paddingBottom: 40 }}>
        <Header title={t('m_about')} back />
        <Txt w="b" size={16} lh={1.45} style={{ marginHorizontal: 4 }}>
          {t('about_lead')}
        </Txt>
        <Card style={{ padding: 16, marginTop: 16, gap: 12 }}>
          <Txt w="xb" size={15} accessibilityRole="header">
            {t('about_how')}
          </Txt>
          {steps.map((s, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.lav, alignItems: 'center', justifyContent: 'center' }}>
                <Txt w="xb" size={13} color={c.pri}>
                  {i + 1}
                </Txt>
              </View>
              <Txt w="sb" size={14} lh={1.45} style={{ flex: 1 }}>
                {s}
              </Txt>
            </View>
          ))}
        </Card>
        <Card style={{ paddingHorizontal: 16, marginTop: 14 }}>
          <ListRow label={t('m_privacy')} onPress={() => openPage('/privacy')} />
          <ListRow label={t('m_terms')} onPress={() => openPage('/terms')} />
          <ListRow label={t('version')} right={<Txt w="b" size={14} color={c.mut}>{Constants.expoConfig?.version ?? ''}</Txt>} />
          <ListRow
            label={t('server')}
            last
            right={
              <Txt w="b" size={12} color={c.mut} numberOfLines={1} style={{ maxWidth: 200 }}>
                {API_URL.replace(/^https?:\/\//, '')}
              </Txt>
            }
          />
        </Card>
        <Txt w="sb" size={12} color={c.faint} style={{ textAlign: 'center', marginTop: 16 }}>
          {t('map_credit')} © OpenStreetMap, OpenFreeMap
        </Txt>
      </ScrollView>
    </Screen>
  );
}
