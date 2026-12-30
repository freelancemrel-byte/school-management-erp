import * as bcrypt from 'bcryptjs';

/**
 * Password hashing: bcryptjs (pure JS, no native build). Chosen over argon2
 * because argon2's native module frequently fails to build in slim/Alpine
 * Docker images and CI sandboxes. Cost 12. Swap here if argon2 is available.
 */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false; // malformed stored hash must never 500 / leak
  }
}

/**
 * Precomputed bcrypt(cost 12) hash of a random throwaway value. Login compares
 * against this when the account does not exist so unknown-email and
 * wrong-password take the same time (no user-enumeration timing oracle).
 */
export const DUMMY_PASSWORD_HASH = '$2b$12$4pny0zYRY1zs109GNJHmE.xeBggW7nKaLkO1XhoBRyNt327M36BJq';

/** bcrypt silently truncates past 72 bytes; reject instead of weakening. */
export function isAcceptablePassword(plain: unknown): plain is string {
  return typeof plain === 'string' && plain.length >= 8 && Buffer.byteLength(plain, 'utf8') <= 72;
}
