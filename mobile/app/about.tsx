import Constants from 'expo-constants';
import { ScrollView } from 'react-native';

import { API_URL } from '@/api/client';
import { Card, Header, ListRow, Screen, Txt } from '@/components/ui';
import { openPage } from '@/lib/pages';
import { useSettings } from '@/state/settings';

/** About: what the app does and how the list is sorted (in plain words, as in the web app), legal pages, version. */
export default function AboutScreen() {
  const { c, t } = useSettings();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 14, paddingBottom: 40 }}>
        <Header title={t('m_about')} back />
        <Card style={{ padding: 16, gap: 10 }}>
          <Txt w="b" size={16} lh={1.45}>
            {t('about_lead')}
          </Txt>
          <Txt w="m" size={14} color={c.mut} lh={1.45}>
            {t('about_sort')}
          </Txt>
        </Card>
        <Card style={{ paddingHorizontal: 16, marginTop: 14 }}>
          <ListRow icon="shield" label={t('m_privacy')} onPress={() => openPage('/privacy')} />
          <ListRow icon="doc" label={t('m_terms')} onPress={() => openPage('/terms')} />
          <ListRow label={t('version')} value={Constants.expoConfig?.version ?? ''} />
          <ListRow label={t('server')} value={API_URL.replace(/^https?:\/\//, '')} last />
        </Card>
        <Txt w="sb" size={12} color={c.faint} style={{ textAlign: 'center', marginTop: 16 }}>
          {t('map_credit')} © OpenStreetMap, OpenFreeMap
        </Txt>
      </ScrollView>
    </Screen>
  );
}
