import { tokenStore } from './storage';
import type { LoginResponse, Page, User } from './types';

export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/**
 * Cleartext guard: bearer tokens + student PII must never travel over
 * plain HTTP outside local development. In production builds
 * (!__DEV__) a non-local http:// API URL is refused at request time.
 * Local hosts (localhost / emulator loopback) stay allowed for dev.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2', '::1']);
export function insecureApiUrl(url: string = API_URL): boolean {
  try {
    const u = new URL(url);
    return u.protocol !== 'https:' && !LOCAL_HOSTS.has(u.hostname);
  } catch {
    return true; // unparseable URL: fail closed
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Called on any 401 so the auth context can end the session. */
let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: (() => void) | null): void {
  onSessionExpired = fn;
}

let cachedToken: string | null = null;
export function setCachedToken(token: string | null): void { cachedToken = token; }

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean; // default true
  /** Do not fire the session-expired handler (used by login/refresh probes). */
  silent401?: boolean;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  if (!__DEV__ && insecureApiUrl()) {
    throw new ApiError(
      0,
      'Insecure server configuration: the app was built with a non-HTTPS API URL. ' +
        'Rebuild with EXPO_PUBLIC_API_URL=https://<your-domain>/api/v1.',
    );
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false) {
    const token = cachedToken ?? (await tokenStore.get());
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      `Cannot reach the school server at ${API_URL}. Check the API is running and EXPO_PUBLIC_API_URL points to it (Android emulator: http://10.0.2.2:4000/api/v1).`,
    );
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) { try { json = JSON.parse(text); } catch { json = null; } }

  if (!res.ok) {
    const msg =
      (json as { message?: string | string[] } | null)?.message;
    const message = Array.isArray(msg) ? msg.join(', ') : msg ?? `Request failed (${res.status})`;
    if (res.status === 401 && !opts.silent401) onSessionExpired?.();
    throw new ApiError(res.status, message);
  }
  return json as T;
}

/** Normalise a list response that may be a Page envelope or a bare array. */
export function asList<T>(payload: Page<T> | T[] | { data?: T[] } | null | undefined): T[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.data) ? payload.data : [];
}

export const api = {
  login: (email: string, password: string) =>
    apiRequest<LoginResponse>('/auth/login', {
      method: 'POST', body: { email, password }, auth: false, silent401: true,
    }),
  me: () => apiRequest<User>('/auth/me', { silent401: true }),
  logout: () => apiRequest<unknown>('/auth/logout', { method: 'POST', silent401: true }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<unknown>('/auth/change-password', {
      method: 'POST', body: { currentPassword, newPassword },
    }),
  /** Best-effort push-token registration; guarded by callers (endpoint may not exist yet). */
  registerPushToken: (token: string, platform: string) =>
    apiRequest<unknown>('/me/push-token', {
      method: 'POST', body: { token, platform }, silent401: true,
    }),
};

export function studentQuery(studentId: string | null): string {
  return studentId ? `?studentId=${encodeURIComponent(studentId)}` : '';
}
