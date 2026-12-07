import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { KEYS, getJSON, setJSON } from '@/lib/storage';

/**
 * API address, first match wins:
 * 1. EXPO_PUBLIC_API_URL (from .env.local, or the build profile in eas.json);
 * 2. in development: the computer that serves the JavaScript bundle (`npx expo start`), port 8000,
 *    so a phone on the same Wi-Fi reaches the local Docker stack without any setup;
 * 3. http://localhost:8000 (web preview, emulators with port forwarding).
 */
function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (Platform.OS !== 'web') {
    const host = Constants.expoConfig?.hostUri?.split(':')[0];
    if (host) return `http://${host}:8000`;
  }
  return 'http://localhost:8000';
}

export const API_URL = resolveApiUrl();

let token: string | null = null;
let deviceId = '';
let onUnauthorized: (() => void) | null = null;

export function setToken(value: string | null) {
  token = value;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

/** A random per-install id sent as X-Device-Id: the server uses it for "one review per device" and guest upvotes. */
export async function initDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  let id = await getJSON<string>(KEYS.device, '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(id)) {
    id = Crypto.randomUUID();
    await setJSON(KEYS.device, id);
  }
  deviceId = id;
  return id;
}

export interface ApiResult<T> {
  ok: boolean;
  /** HTTP status; 0 means the server could not be reached */
  status: number;
  data: T | null;
  /** `detail` from FastAPI when it is a plain message */
  error: string | null;
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function buildQuery(q: Query): string {
  const parts = Object.entries(q)
    .filter(([, v]) => v !== '' && v != null && v !== false)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v === true ? 1 : v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export async function api<T>(
  path: string,
  opts: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; query?: Query; timeoutMs?: number } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (deviceId) headers['X-Device-Id'] = deviceId;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetch(API_URL + path + buildQuery(opts.query ?? {}), {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (res.status === 401 && token && onUnauthorized) onUnauthorized();
    const detail = json && typeof json === 'object' && 'detail' in json ? (json as { detail: unknown }).detail : null;
    return {
      ok: res.ok,
      status: res.status,
      data: res.ok ? (json as T) : null,
      error: typeof detail === 'string' ? detail : null,
    };
  } catch {
    return { ok: false, status: 0, data: null, error: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Full URL of a server page (privacy policy, terms). */
export const pageUrl = (path: string) => API_URL + path;
