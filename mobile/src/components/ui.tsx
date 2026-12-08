import { useRouter } from 'expo-router';
import { forwardRef, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettings } from '@/state/settings';

import { Icon, type IconName } from './Icon';

/** Weights of the system font (San Francisco on iOS, Roboto on Android), as in the web app. */
export const FONTS = {
  m: '500',
  sb: '600',
  b: '700',
  xb: '700',
  k: '800',
} as const;
export type Weight = keyof typeof FONTS;

export const shadow = (dark: boolean, strong = false): ViewStyle => ({
  boxShadow: dark
    ? strong
      ? '0 4px 16px rgba(0,0,0,0.45)'
      : '0 1px 4px rgba(0,0,0,0.40)'
    : strong
      ? '0 4px 16px rgba(16,24,40,0.08)'
      : '0 1px 4px rgba(16,24,40,0.08)',
});

/** Press feedback: a pressed button fades a little and never changes size, so its text does not jump. */
export const PRESSED = 0.7;

type TxtProps = TextProps & { w?: Weight; size?: number; color?: string; lh?: number };

export function Txt({ w = 'sb', size = 14, color, lh, style, ...rest }: TxtProps) {
  const { c, fs } = useSettings();
  const s: TextStyle = { fontWeight: FONTS[w], fontSize: fs(size), color: color ?? c.ink, ...(lh ? { lineHeight: fs(size) * lh } : null) };
  return <Text {...rest} style={[s, style]} />;
}

type BtnKind = 'pri' | 'soft' | 'card' | 'danger' | 'ghost';

export function Btn({
  label,
  icon,
  kind = 'soft',
  onPress,
  disabled,
  small,
  style,
  accessibilityLabel,
  color,
}: {
  label?: string;
  icon?: IconName;
  kind?: BtnKind;
  onPress?: () => void;
  disabled?: boolean;
  small?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
  color?: string;
}) {
  const { c } = useSettings();
  const bg = color ?? (kind === 'pri' ? c.pri : kind === 'card' ? c.card : kind === 'soft' ? c.soft : 'transparent');
  const fg = color ? '#ffffff' : kind === 'pri' ? c.onPri : kind === 'danger' ? c.red : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.55 : pressed ? PRESSED : 1 },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
      {label ? (
        <Txt w="xb" size={small ? 12 : 14} color={fg} numberOfLines={1}>
          {label}
        </Txt>
      ) : null}
    </Pressable>
  );
}

export function Chip({ label, on, onPress, soft }: { label: string; on: boolean; onPress: () => void; soft?: boolean }) {
  const { c, dark } = useSettings();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: on ? c.pri : soft ? c.soft : c.card, opacity: pressed ? PRESSED : 1 },
        !soft && !on ? shadow(dark) : null,
      ]}
    >
      <Txt w="b" size={13} color={on ? c.onPri : c.ink}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Segmented control (language, theme, login / sign-up). */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  grow,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  grow?: boolean;
}) {
  const { c, dark } = useSettings();
  return (
    <View style={[styles.seg, { backgroundColor: c.soft }, grow && { alignSelf: 'stretch' }]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={[styles.segBtn, grow && { flex: 1 }, on && { backgroundColor: c.card }, on && shadow(dark)]}
          >
            <Txt w="xb" size={12.5} color={on ? c.ink : c.mut} style={{ textAlign: 'center' }}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { c } = useSettings();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={[styles.sw, { backgroundColor: value ? c.pri : c.swOff }]}
    >
      <View style={[styles.swKnob, { left: value ? 23 : 3 }]} />
    </Pressable>
  );
}

export function Card({ style, ...rest }: ViewProps) {
  const { c } = useSettings();
  return <View {...rest} style={[{ backgroundColor: c.card, borderRadius: 22 }, style]} />;
}

/** A row in a white list: settings items, profile actions. `value` shows the current choice (language, theme). */
export function ListRow({
  label,
  onPress,
  danger,
  right,
  last,
  sub,
  icon,
  value,
}: {
  label: string;
  onPress?: () => void;
  danger?: boolean;
  right?: ReactNode;
  last?: boolean;
  sub?: string;
  icon?: IconName;
  value?: string;
}) {
  const { c } = useSettings();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={value ? `${label}: ${value}` : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: 1, borderBottomColor: c.line },
        pressed && { opacity: PRESSED },
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={c.mut} stroke={1.9} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt w="b" size={15} color={danger ? c.red : c.ink}>
          {label}
        </Txt>
        {sub ? (
          <Txt w="sb" size={12} color={c.mut} style={{ marginTop: 2 }}>
            {sub}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt w="sb" size={14} color={c.mut} numberOfLines={1}>
          {value}
        </Txt>
      ) : null}
      {right ?? (onPress && !danger ? <Icon name="chev" size={20} color={c.faint} /> : null)}
    </Pressable>
  );
}

export const Field = forwardRef<TextInputInstance, TextInputProps & { label: string }>(function Field({ label, style, ...rest }, ref) {
  const { c, fs } = useSettings();
  return (
    <View style={{ gap: 5 }}>
      <Txt w="b" size={12} color={c.mut}>
        {label}
      </Txt>
      <TextInput
        ref={ref}
        placeholderTextColor={c.faint}
        accessibilityLabel={label}
        {...rest}
        style={[
          styles.input,
          { backgroundColor: c.soft, color: c.ink, fontSize: fs(15) },
          rest.multiline && { minHeight: 96, textAlignVertical: 'top' },
          style,
        ]}
      />
    </View>
  );
});

/** Page title with an optional round back button (profile, support, about). */
export function Header({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const { c, dark, t } = useSettings();
  const router = useRouter();
  return (
    <View style={styles.header}>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={[styles.round, { backgroundColor: c.card }, shadow(dark)]}
        >
          <Icon name="back" color={c.ink} />
        </Pressable>
      ) : null}
      <Txt w="xb" size={back ? 24 : 27} style={{ flex: 1, letterSpacing: -0.5 }} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Txt>
      {right}
    </View>
  );
}

/** Screen container with the page background and the safe-area top inset. */
export function Screen({ children, style, top = true }: { children: ReactNode; style?: ViewStyle; top?: boolean }) {
  const { c } = useSettings();
  const insets = useSafeAreaInsets();
  return <View style={[{ flex: 1, backgroundColor: c.bg, paddingTop: top ? insets.top : 0 }, style]}>{children}</View>;
}

export function Empty({ text, big }: { text: string; big?: string }) {
  const { c } = useSettings();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 44, paddingHorizontal: 20 }}>
      {big ? (
        <Txt w="xb" size={34} color={c.faint} style={{ marginBottom: 8 }}>
          {big}
        </Txt>
      ) : null}
      <Txt w="b" size={14} color={c.mut} style={{ textAlign: 'center' }} lh={1.4}>
        {text}
      </Txt>
    </View>
  );
}

export function Section({ title }: { title: string }) {
  const { c } = useSettings();
  return (
    <Txt w="xb" size={13} color={c.mut} style={{ marginTop: 22, marginBottom: 10, marginHorizontal: 4 }}>
      {title}
    </Txt>
  );
}

/** Round icon button (filters, locate, assistant). */
export function RoundBtn({
  icon,
  onPress,
  label,
  primary,
  active,
  dot,
  toggle,
  size = 50,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  primary?: boolean;
  active?: boolean;
  dot?: boolean;
  /** an on / off button (low-vision mode): screen readers hear it as a switch */
  toggle?: boolean;
  size?: number;
}) {
  const { c, dark } = useSettings();
  const bg = primary || active ? c.pri : c.card;
  const fg = primary || active ? c.onPri : c.ink;
  return (
    <Pressable
      accessibilityRole={toggle ? 'switch' : 'button'}
      accessibilityState={toggle ? { checked: !!active } : undefined}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.round,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, opacity: pressed ? PRESSED : 1 },
        shadow(dark, true),
      ]}
    >
      <Icon name={icon} size={21} color={fg} stroke={2.1} />
      {dot ? <View style={[styles.dot, { backgroundColor: primary || active ? c.onPri : c.pri, borderColor: bg }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSmall: { minHeight: 34, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  chip: { height: 38, paddingHorizontal: 14, borderRadius: 19, justifyContent: 'center' },
  seg: { flexDirection: 'row', gap: 4, borderRadius: 14, padding: 3 },
  segBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 11, minHeight: 34, justifyContent: 'center' },
  sw: { width: 50, height: 30, borderRadius: 15 },
  swKnob: {
    position: 'absolute',
    top: 3,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 15, minHeight: 52 },
  input: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontWeight: FONTS.sb },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 9, right: 9, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
});
