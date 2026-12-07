import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, View } from 'react-native';

import { DealCard } from '@/components/DealCard';
import { Btn, Empty, Screen, Txt } from '@/components/ui';
import { useSaved } from '@/state/saved';
import { useSettings } from '@/state/settings';

/** Saved tab: deals kept on the device (and on the server when signed in). Ended deals turn grey and go away after 3 days. */
export default function SavedScreen() {
  const { c, t } = useSettings();
  const saved = useSaved();
  const ended = saved.list.filter((d) => d.ended).length;

  useFocusEffect(
    useCallback(() => {
      saved.check();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  return (
    <Screen>
      <FlatList
        data={saved.list}
        keyExtractor={(d) => String(d.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 20, gap: 14 }}
        ListHeaderComponent={
          <View>
            <Txt w="xb" size={27} style={{ letterSpacing: -0.6 }} accessibilityRole="header">
              {t('saved_title')}
            </Txt>
            <Txt w="sb" size={14} color={c.mut} style={{ marginTop: 4, marginBottom: ended ? 14 : 2 }}>
              {t('saved_sub')}
            </Txt>
            {ended ? <Btn label={`${t('remove_ended')} (${ended})`} onPress={saved.clearEnded} style={{ alignSelf: 'flex-start' }} /> : null}
          </View>
        }
        ListEmptyComponent={<Empty big="♡" text={t('saved_empty')} />}
        ListFooterComponent={
          saved.list.length ? (
            <Txt w="sb" size={12} color={c.mut} style={{ marginHorizontal: 4 }}>
              {t('saved_hint')}
            </Txt>
          ) : undefined
        }
        renderItem={({ item }) => <DealCard deal={item} ended={!!item.ended} />}
      />
    </Screen>
  );
}
