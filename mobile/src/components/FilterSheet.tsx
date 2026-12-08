import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SortKey } from '@/api/types';
import { DEFAULT_FILTERS, useDeals } from '@/state/deals';
import { useSettings } from '@/state/settings';

import { Btn, Chip, Field, Txt } from './ui';

const CATS = ['canteen', 'fastfood', 'cafe', 'coffee', 'bakery', 'grocery'] as const;
const SORTS: SortKey[] = ['best', 'ml', 'price', 'distance', 'discount'];
const RADII = [300, 500, 800, 1000, 2000, 5000];

const num = (s: string) => {
  const n = parseInt(s.replace(/\D+/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};

/** Filters: categories, deal type, max price, radius, budget, sort (everything except search lives here). */
export function FilterSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c, t } = useSettings();
  const { filters, setFilters, resetFilters } = useDeals();
  const insets = useSafeAreaInsets();
  const [budget, setBudget] = useState(String(filters.budget));
  const [maxPrice, setMaxPrice] = useState(filters.maxPrice ? String(filters.maxPrice) : '');

  useEffect(() => {
    if (open) {
      setBudget(String(filters.budget));
      setMaxPrice(filters.maxPrice ? String(filters.maxPrice) : '');
    }
  }, [open, filters.budget, filters.maxPrice]);

  const commitNumbers = () => {
    const b = num(budget);
    const mp = num(maxPrice);
    setFilters({ budget: b && b >= 100 && b <= 100000 ? b : DEFAULT_FILTERS.budget, maxPrice: mp || null });
  };

  const close = () => {
    commitNumbers();
    onClose();
  };

  const kindOn = (id: string) => (id === 'cheap' ? filters.maxPrice === 1000 : filters.dealType === id);
  const toggleKind = (id: string) => {
    if (id === 'cheap') {
      const next = filters.maxPrice === 1000 ? null : 1000;
      setFilters({ maxPrice: next });
      setMaxPrice(next ? String(next) : '');
    } else setFilters({ dealType: filters.dealType === id ? '' : id });
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t('done')} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap} pointerEvents="box-none">
        <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: insets.bottom + 16 }]}>
          <View style={[styles.grip, { backgroundColor: c.soft2 }]} />
          <ScrollView contentContainerStyle={{ gap: 12, padding: 18, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
            <Txt w="xb" size={20}>
              {t('filters')}
            </Txt>
            <Txt w="xb" size={13} color={c.mut}>
              {t('f_cats')}
            </Txt>
            <View style={styles.chips}>
              <Chip
                soft
                label={t('c_all')}
                on={!filters.category && !filters.dealType && !filters.maxPrice}
                onPress={() => {
                  setFilters({ category: '', dealType: '', maxPrice: null });
                  setMaxPrice('');
                }}
              />
              {CATS.map((k) => (
                <Chip key={k} soft label={t(k)} on={filters.category === k} onPress={() => setFilters({ category: filters.category === k ? '' : k })} />
              ))}
            </View>
            <Txt w="xb" size={13} color={c.mut}>
              {t('f_kind')}
            </Txt>
            <View style={styles.chips}>
              <Chip soft label={t('c_cheap')} on={kindOn('cheap')} onPress={() => toggleKind('cheap')} />
              <Chip soft label={t('c_box')} on={kindOn('surprise_box')} onPress={() => toggleKind('surprise_box')} />
              <Chip soft label={t('c_hh')} on={kindOn('happy_hour')} onPress={() => toggleKind('happy_hour')} />
            </View>
            <Txt w="xb" size={13} color={c.mut}>
              {t('radius')}
            </Txt>
            <View style={styles.chips}>
              {RADII.map((r) => (
                <Chip key={r} soft label={r >= 1000 ? `${r / 1000} ${t('km')}` : `${r} ${t('m')}`} on={filters.radius === r} onPress={() => setFilters({ radius: r })} />
              ))}
            </View>
            <Txt w="xb" size={13} color={c.mut}>
              {t('sort')}
            </Txt>
            <View style={styles.chips}>
              {SORTS.map((s) => (
                <Chip key={s} soft label={t(`s_${s}` as 's_best')} on={filters.sort === s} onPress={() => setFilters({ sort: s })} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Field label={t('budget')} value={budget} onChangeText={setBudget} onEndEditing={commitNumbers} keyboardType="number-pad" maxLength={6} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={t('maxprice')} value={maxPrice} onChangeText={setMaxPrice} onEndEditing={commitNumbers} keyboardType="number-pad" maxLength={6} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <Btn
                label={t('reset')}
                style={{ flex: 1.4 }}
                onPress={() => {
                  resetFilters();
                  setBudget(String(DEFAULT_FILTERS.budget));
                  setMaxPrice('');
                }}
              />
              <Btn kind="pri" label={t('done')} style={{ flex: 1 }} onPress={close} />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,17,21,0.45)' },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '88%' },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, marginTop: 10, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
