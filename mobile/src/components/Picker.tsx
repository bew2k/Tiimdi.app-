import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { useSettings } from '@/state/settings';

import { Icon } from './Icon';
import { PRESSED, Txt } from './ui';

/** A small dialog with a list of options (language, theme); the current one is tinted and has a check mark. */
export function Picker<T extends string>({
  open,
  title,
  options,
  value,
  onPick,
  onClose,
}: {
  open: boolean;
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
  onClose: () => void;
}) {
  const { c } = useSettings();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={title} />
      <View style={styles.center} pointerEvents="box-none">
        <View style={[styles.dialog, { backgroundColor: c.card }]} accessibilityRole="radiogroup">
          <Txt w="b" size={21} style={{ marginBottom: 12, letterSpacing: -0.3 }} accessibilityRole="header">
            {title}
          </Txt>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable
                key={o.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={o.label}
                onPress={() => {
                  onClose();
                  if (!on) onPick(o.value);
                }}
                style={({ pressed }) => [styles.opt, { backgroundColor: on ? c.lav : c.soft }, pressed && { opacity: PRESSED }]}
              >
                <Txt w="b" size={16} color={on ? c.pri : c.ink} style={{ flex: 1 }}>
                  {o.label}
                </Txt>
                {on ? <Icon name="check" size={20} color={c.pri} stroke={2.4} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,17,21,0.45)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  dialog: { width: '100%', maxWidth: 400, borderRadius: 28, padding: 22, gap: 4, boxShadow: '0 30px 70px rgba(16,24,40,0.22)' },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 52 },
});
