import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, initDeviceId, setToken as setApiToken, setUnauthorizedHandler } from '@/api/client';
import type { AuthResponse, User } from '@/api/types';
import type { Key } from '@/i18n/strings';
import { KEYS, getJSON, secure, setJSON } from '@/lib/storage';

/** Name and status kept on the device (the API has no "edit profile" endpoint; the web app does the same). */
export interface LocalProfile {
  name: string;
  status: string;
  /** price confirmations made without an account */
  conf: number;
}

const EMPTY_PROFILE: LocalProfile = { name: '', status: '', conf: 0 };

/** An error to show: a translation key, or the server's own message. */
export type AuthError = { key: Key } | { text: string } | null;

interface AuthValue {
  ready: boolean;
  user: User | null;
  profile: LocalProfile;
  saveProfile: (p: Partial<LocalProfile>) => void;
  login: (login: string, password: string) => Promise<AuthError>;
  register: (body: { username: string; password: string; email?: string; display_name?: string }) => Promise<AuthError>;
  logout: () => void;
  deleteAccount: (password: string) => Promise<AuthError>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

function errorOf(status: number, detail: string | null): AuthError {
  if (status === 0) return { key: 'net_err' };
  if (status === 429) return { key: 'too_many' };
  if (status === 422) return { key: 'bad_input' };
  return detail ? { text: detail } : { key: 'fail' };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setTokenState] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<LocalProfile>(EMPTY_PROFILE);

  const applyToken = useCallback(async (value: string | null) => {
    setApiToken(value);
    setTokenState(value);
    await secure.set(KEYS.token, value);
    if (!value) setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    const r = await api<User>('/auth/me');
    if (r.ok && r.data) setUser(r.data);
    else if (r.status === 401) setUser(null);
  }, []);

  useEffect(() => {
    // an expired or revoked token signs the person out quietly
    setUnauthorizedHandler(() => {
      applyToken(null);
    });
    (async () => {
      await initDeviceId();
      setProfile({ ...EMPTY_PROFILE, ...(await getJSON<Partial<LocalProfile>>(KEYS.profile, {})) });
      const saved = await secure.get(KEYS.token);
      if (saved) {
        setApiToken(saved);
        setTokenState(saved);
        await refresh();
      }
      setReady(true);
    })();
    return () => setUnauthorizedHandler(null);
  }, [applyToken, refresh]);

  const saveProfile = useCallback((p: Partial<LocalProfile>) => {
    setProfile((old) => {
      const next = { ...old, ...p };
      setJSON(KEYS.profile, next);
      return next;
    });
  }, []);

  const finishLogin = useCallback(
    async (data: AuthResponse) => {
      await applyToken(data.access_token);
      setUser(data.user);
      saveProfile({ name: data.user.display_name || data.user.username });
      await refresh();
    },
    [applyToken, refresh, saveProfile],
  );

  const login = useCallback(
    async (loginValue: string, password: string): Promise<AuthError> => {
      const r = await api<AuthResponse>('/auth/login', { method: 'POST', body: { login: loginValue.trim(), password } });
      if (r.ok && r.data) {
        await finishLogin(r.data);
        return null;
      }
      if (r.status === 401) return { key: 'bad_login' };
      return errorOf(r.status, r.error);
    },
    [finishLogin],
  );

  const register = useCallback(
    async (body: { username: string; password: string; email?: string; display_name?: string }): Promise<AuthError> => {
      const r = await api<AuthResponse>('/auth/register', {
        method: 'POST',
        body: {
          username: body.username.trim(),
          password: body.password,
          email: body.email?.trim() || null,
          display_name: body.display_name?.trim() || null,
        },
      });
      if (r.ok && r.data) {
        await finishLogin(r.data);
        return null;
      }
      if (r.status === 409) return { key: 'taken' };
      if (r.status === 422) return { key: 'reg_hint' };
      return errorOf(r.status, r.error);
    },
    [finishLogin],
  );

  const logout = useCallback(() => {
    applyToken(null);
  }, [applyToken]);

  const deleteAccount = useCallback(
    async (password: string): Promise<AuthError> => {
      const r = await api<{ deleted: boolean }>('/auth/me', { method: 'DELETE', body: { password } });
      if (r.ok) {
        await applyToken(null);
        setProfile(EMPTY_PROFILE);
        await setJSON(KEYS.profile, EMPTY_PROFILE);
        return null;
      }
      if (r.status === 403 && r.error === 'Неверный пароль') return { key: 'bad_pass' };
      return errorOf(r.status, r.error);
    },
    [applyToken],
  );

  const value = useMemo<AuthValue>(
    () => ({ ready, user: token ? user : null, profile, saveProfile, login, register, logout, deleteAccount, refresh }),
    [ready, token, user, profile, saveProfile, login, register, logout, deleteAccount, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

/** Text of an AuthError in the current language. */
export function errorText(e: AuthError, t: (k: Key) => string): string {
  if (!e) return '';
  return 'key' in e ? t(e.key) : e.text;
}
