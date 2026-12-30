import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard, isPasswordChangeExempt } from './jwt-auth.guard';

function makeGuard(user: Record<string, unknown>, payload: Record<string, unknown>) {
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
  const jwt = { verifyAsync: jest.fn().mockResolvedValue(payload) };
  const prisma = { user: { findFirst: jest.fn().mockResolvedValue(user) } };
  return new JwtAuthGuard(reflector as never, jwt as never, prisma as never);
}
function ctx(method: string, url: string) {
  const req: Record<string, unknown> = {
    method, url, originalUrl: url,
    headers: { authorization: 'Bearer token' }, cookies: {},
  };
  return {
    req,
    context: {
      getHandler: () => ({}), getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => req }),
    } as never,
  };
}
const baseUser = {
  id: 'u1', email: 'a@school.local', firstName: 'A', lastName: 'B', schoolId: 's1',
  mustChangePassword: false, tokenVersion: 2,
  role: { name: 'TEACHER', rolePermissions: [{ permission: { name: 'me.read' } }] },
};

describe('JwtAuthGuard', () => {
  it('accepts a valid access token with matching tokenVersion', async () => {
    const guard = makeGuard(baseUser, { sub: 'u1', type: 'access', tv: 2 });
    const { context, req } = ctx('GET', '/api/v1/students');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect((req.user as { role: string }).role).toBe('TEACHER');
  });
  it('rejects tokens minted before a password change (stale tokenVersion)', async () => {
    const guard = makeGuard(baseUser, { sub: 'u1', type: 'access', tv: 1 });
    await expect(guard.canActivate(ctx('GET', '/api/v1/students').context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('rejects non-access token types', async () => {
    const guard = makeGuard(baseUser, { sub: 'u1', type: 'refresh', tv: 2 });
    await expect(guard.canActivate(ctx('GET', '/api/v1/students').context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('blocks mustChangePassword users from normal APIs', async () => {
    const guard = makeGuard({ ...baseUser, mustChangePassword: true }, { sub: 'u1', type: 'access', tv: 2 });
    await expect(guard.canActivate(ctx('GET', '/api/v1/students').context)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(ctx('POST', '/api/v1/payments').context)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('allows mustChangePassword users only change-password/me/logout', async () => {
    const guard = makeGuard({ ...baseUser, mustChangePassword: true }, { sub: 'u1', type: 'access', tv: 2 });
    await expect(guard.canActivate(ctx('POST', '/api/v1/auth/change-password').context)).resolves.toBe(true);
    await expect(guard.canActivate(ctx('GET', '/api/v1/auth/me').context)).resolves.toBe(true);
    await expect(guard.canActivate(ctx('POST', '/api/v1/auth/logout').context)).resolves.toBe(true);
  });
  it('exempt-path matcher is method+path exact', () => {
    expect(isPasswordChangeExempt('GET', '/api/v1/auth/change-password')).toBe(false);
    expect(isPasswordChangeExempt('POST', '/api/v1/auth/me')).toBe(false);
    expect(isPasswordChangeExempt('POST', '/api/v1/users/auth/change-password')).toBe(false);
    expect(isPasswordChangeExempt('POST', '/api/v1/auth/change-password?x=1')).toBe(true);
  });
});
