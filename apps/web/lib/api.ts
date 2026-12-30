export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

// Auth is httpOnly-cookie only (the API sets access_token/refresh_token
// cookies on login). The access token is deliberately NOT kept in
// localStorage/sessionStorage: any XSS would otherwise be able to
// exfiltrate a bearer token. Requests rely on `credentials: 'include'`.
const LEGACY_TOKEN_KEY = 'school_erp_access_token';
let legacyPurged = false;
function purgeLegacyToken() {
  if (legacyPurged) return; legacyPurged = true;
  if (typeof window === 'undefined') return;
  try { window.localStorage.removeItem(LEGACY_TOKEN_KEY); } catch { /* ignore */ }
}
const TIMEOUT_MS = 15000;

export interface AuthUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  role: string;
  permissions?: string[];
  schoolId?: string | null;
  mustChangePassword?: boolean;
  [key: string]: unknown;
}

export interface ListResponse<T = Record<string, unknown>> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}


function readableMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object') {
    const m = (payload as Record<string, unknown>).message;
    if (Array.isArray(m)) return m.join('; ');
    if (typeof m === 'string' && m) return m;
    const e = (payload as Record<string, unknown>).error;
    if (typeof e === 'string' && e) return e;
  }
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return 'The requested record was not found.';
  if (status === 409) return 'Conflict: this change clashes with existing data.';
  return `Request failed (${status}). Please try again.`;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeoutMs?: number;
}

export async function request<T>(path: string, opts: RequestOptions = {}, isRetry = false): Promise<T> {
  purgeLegacyToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'The server took too long to respond (timed out after 15 seconds). Check that the API is running, then retry.',
        0,
      );
    }
    throw new ApiError(
      `Could not reach the API at ${API_URL}. Check that the backend is running, then retry.`,
      0,
    );
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try { payload = JSON.parse(text); } catch { payload = text; }
  }
  if (res.status === 401 && !isRetry && !path.startsWith('/auth/')) {
    // Access cookie expired (15 min): rotate via the httpOnly refresh
    // cookie once, then replay the original request.
    try {
      await request('/auth/refresh', { method: 'POST', body: {} }, true);
      return request<T>(path, opts, true);
    } catch { /* fall through to the original 401 */ }
  }
  if (!res.ok) throw new ApiError(readableMessage(payload, res.status), res.status);
  return payload as T;
}

export function buildQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

type Row = Record<string, unknown>;

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),

  list: (resource: string, params: Record<string, string | number | undefined> = {}) =>
    request<ListResponse>(`/${resource}${buildQuery({ page: 1, pageSize: 20, sortBy: 'createdAt', sortDir: 'desc', ...params })}`),
  getOne: (resource: string, id: string) => request<Row>(`/${resource}/${encodeURIComponent(id)}`),
  create: (resource: string, body: Row) => request<Row>(`/${resource}`, { method: 'POST', body }),
  update: (resource: string, id: string, body: Row) =>
    request<Row>(`/${resource}/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  remove: (resource: string, id: string) =>
    request<Row>(`/${resource}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  async login(email: string, password: string): Promise<AuthUser> {
    purgeLegacyToken();
    // Response also contains tokens for non-browser clients; the web app
    // ignores them and uses the httpOnly cookies set by the API.
    const res = await request<{ user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    return res.user;
  },
  async logout(): Promise<void> {
    try { await request('/auth/logout', { method: 'POST', body: {} }); } catch { /* best effort */ }
    purgeLegacyToken();
  },
  me: () => request<AuthUser | { user: AuthUser }>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),

  /** Download a file (e.g. CSV report); auth via httpOnly cookie. */
  async download(path: string, filename: string, isRetry = false): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(`${API_URL}${path}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      if (res.status === 401 && !isRetry) {
        await request('/auth/refresh', { method: 'POST', body: {} }, true).catch(() => null);
        return api.download(path, filename, true);
      }
      if (!res.ok) {
        let payload: unknown = null;
        try { payload = await res.json(); } catch { /* ignore */ }
        throw new ApiError(readableMessage(payload, res.status), res.status);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('Download failed. Check that the API is running, then retry.', 0);
    } finally {
      clearTimeout(timer);
    }
  },
};

export function normalizeUser(payload: AuthUser | { user: AuthUser }): AuthUser {
  return (payload as { user: AuthUser }).user ?? (payload as AuthUser);
}
