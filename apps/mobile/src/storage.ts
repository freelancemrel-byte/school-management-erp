import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Token storage: expo-secure-store on iOS/Android (Keychain/Keystore),
 * in-memory fallback on web or if the native module is unavailable.
 * The token is never written to AsyncStorage.
 */
const TOKEN_KEY = 'greenwood.accessToken';
const USER_KEY = 'greenwood.user';
const CHILD_KEY = 'greenwood.selectedChildId';
const BIOMETRIC_KEY = 'greenwood.biometricUnlock';

let memory: Record<string, string> = {};

async function secureAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try { return await SecureStore.isAvailableAsync(); } catch { return false; }
}

export async function secureGet(key: string): Promise<string | null> {
  if (await secureAvailable()) {
    try { return await SecureStore.getItemAsync(key); } catch { /* fall through */ }
  }
  return memory[key] ?? null;
}

export async function secureSet(key: string, value: string): Promise<void> {
  memory[key] = value;
  if (await secureAvailable()) {
    try {
      await SecureStore.setItemAsync(key, value, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } catch { /* memory copy kept */ }
  }
}

export async function secureDelete(key: string): Promise<void> {
  delete memory[key];
  if (await secureAvailable()) {
    try { await SecureStore.deleteItemAsync(key); } catch { /* ignore */ }
  }
}

export const tokenStore = {
  get: () => secureGet(TOKEN_KEY),
  set: (t: string) => secureSet(TOKEN_KEY, t),
  clear: () => secureDelete(TOKEN_KEY),
};
export const userStore = {
  get: () => secureGet(USER_KEY),
  set: (json: string) => secureSet(USER_KEY, json),
  clear: () => secureDelete(USER_KEY),
};
export const childStore = {
  get: () => secureGet(CHILD_KEY),
  set: (id: string) => secureSet(CHILD_KEY, id),
  clear: () => secureDelete(CHILD_KEY),
};
export const biometricStore = {
  get: async () => (await secureGet(BIOMETRIC_KEY)) === '1',
  set: (on: boolean) => secureSet(BIOMETRIC_KEY, on ? '1' : '0'),
};
