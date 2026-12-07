import { getLocales } from 'expo-localization';
import * as SystemUI from 'expo-system-ui';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { type Dict, type Key, type Lang, STRINGS } from '@/i18n/strings';
import { KEYS, getJSON, setJSON } from '@/lib/storage';
import { type Palette, palette } from '@/theme/colors';

export type ThemeMode = 'auto' | 'light' | 'dark';

export interface Settings {
  lang: Lang;
  /** auto follows the phone's light/dark setting */
  theme: ThemeMode;
  /** low-vision mode: larger text and higher contrast */
  lv: boolean;
}

type Args<K extends Key> = Dict[K] extends (...a: infer A) => string ? A : [];

interface SettingsValue {
  ready: boolean;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  /** translated string */
  t: <K extends Key>(key: K, ...args: Args<K>) => string;
  /** translated string by a key held in a variable (no arguments) */
  tk: (key: Key) => string;
  /** the dictionary of the current language (for lists such as the assistant's quick questions) */
  dict: Dict;
  c: Palette;
  dark: boolean;
  /** font size scaled for low-vision mode */
  fs: (size: number) => number;
}

function defaultLang(): Lang {
  const code = getLocales()[0]?.languageCode ?? 'ru';
  return code === 'kk' ? 'kk' : code === 'en' ? 'en' : 'ru';
}

const Ctx = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>({ lang: defaultLang(), theme: 'auto', lv: false });
  const [ready, setReady] = useState(false);
  const scheme = useColorScheme();

  useEffect(() => {
    getJSON<Partial<Settings>>(KEYS.settings, {}).then((saved) => {
      setSettings((s) => ({ ...s, ...saved }));
      setReady(true);
    });
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      setJSON(KEYS.settings, next);
      return next;
    });
  }, []);

  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && scheme === 'dark');
  const c = useMemo(() => palette(dark, settings.lv), [dark, settings.lv]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(c.bg).catch(() => {});
  }, [c.bg]);

  const value = useMemo<SettingsValue>(() => {
    const dict = STRINGS[settings.lang];
    const t = <K extends Key>(key: K, ...args: Args<K>): string => {
      const v = dict[key] ?? STRINGS.ru[key];
      if (typeof v === 'function') return (v as (...a: unknown[]) => string)(...args);
      return typeof v === 'string' ? v : String(key);
    };
    const scale = settings.lv ? 1.18 : 1;
    const tk = (key: Key) => t(key as never);
    return { ready, settings, update, t, tk, dict, c, dark, fs: (n: number) => Math.round(n * scale) };
  }, [ready, settings, update, c, dark]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettings(): SettingsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSettings outside SettingsProvider');
  return v;
}
