import { randomBytes } from 'crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'fs';
import { join } from 'path';
let cached: string | null = null;

const PLACEHOLDER = /change[-_ ]?me|placeholder|example|your[-_]|dev[-_]|default|insecure|school[-_]?erp/i;

export function isStrongSecret(v: string | undefined): v is string {
  return !!v && v.length >= 32 && !PLACEHOLDER.test(v);
}

/**
 * JWT secret. Production fails closed: a missing/weak/placeholder
 * JWT_ACCESS_SECRET is a startup error, never a silently generated file
 * (which would differ per replica and mask a misconfiguration).
 * Local dev only: generate+persist beside the app (.jwt-secret, gitignored).
 */
export function jwtSecret(): string {
  if (cached) return cached;
  const env = process.env.JWT_ACCESS_SECRET;
  if (isStrongSecret(env)) { cached = env; return cached; }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET must be set to a strong 32+ character secret in production');
  }
  const file = join(process.cwd(), '.jwt-secret');
  try {
    if (existsSync(file)) { const v = readFileSync(file, 'utf8').trim(); if (v.length >= 32) { cached = v; return cached; } }
    const v = randomBytes(48).toString('hex');
    writeFileSync(file, v, { mode: 0o600 }); try { chmodSync(file, 0o600); } catch { /* best effort */ }
    console.warn('[security] JWT_ACCESS_SECRET not set/weak: generated and persisted to .jwt-secret. Set a strong JWT_ACCESS_SECRET before public deployment.');
    cached = v; return cached;
  } catch { cached = randomBytes(48).toString('hex'); return cached; }
}
