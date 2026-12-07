import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** JSON values in AsyncStorage (settings, saved deals, local profile). */
export async function getJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export async function setJSON(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or unavailable: the app keeps working with in-memory state
  }
}

/**
 * Secrets (the JWT) go to the iOS Keychain / Android Keystore through SecureStore.
 * SecureStore does not exist on the web preview, which falls back to AsyncStorage (localStorage).
 */
export const secure = {
  async get(key: string): Promise<string | null> {
    try {
      return Platform.OS === 'web' ? await AsyncStorage.getItem(key) : await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string | null): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        if (value) await AsyncStorage.setItem(key, value);
        else await AsyncStorage.removeItem(key);
      } else if (value) {
        await SecureStore.setItemAsync(key, value);
      } else {
        await SecureStore.deleteItemAsync(key);
      }
    } catch {
      // ignore: the user will simply have to sign in again
    }
  },
};

export const KEYS = {
  device: 'tiimdi_device',
  token: 'tiimdi_token',
  settings: 'tiimdi_settings',
  saved: 'tiimdi_saved',
  profile: 'tiimdi_profile',
  blocked: 'tiimdi_blocked',
  geoAsked: 'tiimdi_geo_asked',
} as const;
