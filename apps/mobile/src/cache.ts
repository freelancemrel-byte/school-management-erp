import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Offline cache in AsyncStorage (UNENCRYPTED on device). Therefore ONLY
 * low-sensitivity, non-personal payloads may be cached: timetable and
 * homework. Fees, results, attendance, notifications, leave and home
 * summaries are student PII/financial data and must never be written
 * here — they are fetched live and kept in memory only. Tokens live in
 * SecureStore, never here. The allowlist below enforces this even if a
 * screen passes a cacheKey by mistake, and purges legacy entries
 * written by older builds.
 */
const ALLOWED_PREFIXES = ['timetable.', 'homework.', 'announcements.'];
function cacheAllowed(key: string): boolean {
  return ALLOWED_PREFIXES.some((p) => key.startsWith(p));
}
export interface Cached<T> { data: T; savedAt: string; }

const PREFIX = 'greenwood.cache.';

export async function cacheSet<T>(key: string, data: T): Promise<void> {
  if (!cacheAllowed(key)) return; // sensitive payload: memory only
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ data, savedAt: new Date().toISOString() }));
  } catch { /* cache is best-effort */ }
}

export async function cacheGet<T>(key: string): Promise<Cached<T> | null> {
  if (!cacheAllowed(key)) {
    try { await AsyncStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
    return null;
  }
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch { return null; }
}

export async function cacheClearAll(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX)));
  } catch { /* ignore */ }
}

/** Delete any cached entries outside the allowlist (legacy PII caches). */
export async function cachePurgeDisallowed(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const stale = keys.filter(
      (k) => k.startsWith(PREFIX) && !cacheAllowed(k.slice(PREFIX.length)),
    );
    if (stale.length) await AsyncStorage.multiRemove(stale);
  } catch { /* best-effort */ }
}
