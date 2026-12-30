/**
 * URL guards for user-entered data (school website / logoUrl, announcement
 * links, post-login redirect targets). React escapes text children, but it
 * does NOT stop a `javascript:` / `data:text/html` href or a protocol-
 * relative open redirect, so anything user-controlled that lands in an
 * href/src or a router navigation must pass through here first.
 */

/** http(s) or same-origin relative URL, else null. */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const v = value.trim();
  if (v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\')) return v;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Image src: http(s), same-origin relative, or raster data: URI only
 *  (data:image/svg+xml is rejected — SVG can carry script). */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const v = value.trim();
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v)) return v;
  return safeHttpUrl(v);
}

/**
 * Post-login redirect target: internal absolute paths only.
 * Rejects protocol-relative (//evil.com), backslash tricks (/\\evil.com),
 * absolute URLs, javascript: etc. Returns fallback when unsafe/absent.
 */
export function safeInternalPath(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return fallback;
  if (/[\s\\]/.test(v) || /%5c/i.test(v) || /^\/+%2f/i.test(v)) return fallback;
  return v;
}
