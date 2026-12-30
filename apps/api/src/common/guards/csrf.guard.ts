import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

type CsrfRequest = {
  method: string;
  headers: Record<string, string | undefined>;
  cookies?: Record<string, string>;
  authSource?: 'bearer' | 'cookie' | null;
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function allowedOrigins(): string[] {
  return (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',').map((o) => o.trim()).filter((o) => o && o !== '*');
}

/**
 * CSRF posture for cookie auth (SameSite=Lax cookies): a mutating request that
 * relies on cookies (no Bearer header) must carry an Origin/Referer that is
 * either same-origin (Host match, e.g. behind the nginx proxy) or in the CORS
 * allowlist. Browsers always send Origin on cross-site POSTs, so a forged
 * request is rejected; Bearer/mobile/e2e clients are unaffected. Requests with
 * no Origin and no Referer (non-browser cookie clients) are allowed — a
 * browser-driven CSRF cannot suppress both headers.
 */
export function isCsrfSafe(req: CsrfRequest, origins: string[] = allowedOrigins()): boolean {
  if (SAFE_METHODS.has(req.method)) return true;
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  const hasAuthCookie = !!(req.cookies?.access_token || req.cookies?.refresh_token);
  if (!hasAuthCookie && req.authSource !== 'cookie') return true;
  const originHeader = req.headers.origin;
  const referer = req.headers.referer ?? req.headers.referrer;
  let origin: string | null = null;
  try {
    if (originHeader) origin = new URL(originHeader).origin;
    else if (referer) origin = new URL(referer).origin;
  } catch {
    return false; // malformed Origin/Referer on a cookie-auth mutation
  }
  if (!origin) return true;
  if (origins.includes(origin)) return true;
  const host = req.headers.host;
  if (host) {
    try { if (new URL(origin).host === host) return true; } catch { /* fall through */ }
  }
  return false;
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest() as CsrfRequest;
    if (!isCsrfSafe(req)) throw new ForbiddenException('CSRF check failed: origin not allowed');
    return true;
  }
}
