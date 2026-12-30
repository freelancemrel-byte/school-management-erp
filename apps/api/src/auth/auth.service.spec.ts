import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService, hashToken } from './auth.service';

function mockPrisma(user: Record<string, unknown> | null) {
  return {
    user: {
      findFirst: jest.fn().mockResolvedValue(user),
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue(user),
    },
    refreshToken: {
      create: jest.fn().mockResolvedValue({ id: 'rt1' }),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
}
const mockJwt = { signAsync: jest.fn().mockResolvedValue('access-token') };

async function makeUser(password = 'ChangeMe@123', overrides: Record<string, unknown> = {}) {
  return {
    id: 'u1', email: 'admin@school.local', firstName: 'Super', lastName: 'Admin',
    schoolId: 'school1', mustChangePassword: true, status: 'ACTIVE',
    failedLoginAttempts: 0, lockedUntil: null,
    passwordHash: await bcrypt.hash(password, 4),
    role: { name: 'SUPER_ADMIN', rolePermissions: [] },
    ...overrides,
  };
}

describe('AuthService.login', () => {
  it('rejects unknown email', async () => {
    const svc = new AuthService(mockPrisma(null) as never, mockJwt as never);
    await expect(svc.login('nope@school.local', 'x')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects wrong password and increments lockout counter', async () => {
    const user = await makeUser();
    const prisma = mockPrisma(user);
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.login(user.email, 'WrongPass@1')).rejects.toThrow('Invalid email or password');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ failedLoginAttempts: 1 }),
    }));
  });

  it('locks account after 5 failed attempts', async () => {
    const user = await makeUser('ChangeMe@123', { failedLoginAttempts: 4 });
    const prisma = mockPrisma(user);
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.login(user.email, 'bad')).rejects.toBeInstanceOf(UnauthorizedException);
    const call = prisma.user.update.mock.calls[0][0];
    expect(call.data.failedLoginAttempts).toBe(5);
    expect(call.data.lockedUntil).toBeInstanceOf(Date);
  });

  it('rejects login while locked even with correct password', async () => {
    const user = await makeUser('ChangeMe@123', { lockedUntil: new Date(Date.now() + 600000) });
    const svc = new AuthService(mockPrisma(user) as never, mockJwt as never);
    await expect(svc.login(user.email, 'ChangeMe@123')).rejects.toThrow(/locked/);
  });

  it('logs in with correct password, returns user + tokens, resets counter', async () => {
    const user = await makeUser();
    const prisma = mockPrisma(user);
    const svc = new AuthService(prisma as never, mockJwt as never);
    const result = await svc.login(user.email, 'ChangeMe@123');
    expect(result.accessToken).toBe('access-token');
    expect(result.refreshToken).toHaveLength(96);
    expect(result.user).toMatchObject({ email: user.email, role: 'SUPER_ADMIN', permissions: ['*'], mustChangePassword: true });
    // refresh token stored hashed, never raw
    const stored = prisma.refreshToken.create.mock.calls[0][0].data;
    expect(stored.tokenHash).toBe(hashToken(result.refreshToken));
    expect(stored.tokenHash).not.toBe(result.refreshToken);
  });
});

describe('AuthService.refresh rotation', () => {
  it('revokes all sessions on refresh-token reuse', async () => {
    const user = await makeUser();
    const prisma = mockPrisma(user);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-old', userId: 'u1', revokedAt: new Date(), expiresAt: new Date(Date.now() + 100000), user,
    });
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.refresh('stolen-token')).rejects.toThrow(/reuse/);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', revokedAt: null },
    }));
  });

  it('rejects expired refresh token', async () => {
    const user = await makeUser();
    const prisma = mockPrisma(user);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1', userId: 'u1', revokedAt: null, expiresAt: new Date(Date.now() - 1000), user,
    });
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.refresh('tok')).rejects.toThrow(/expired/);
  });
});

describe('AuthService enumeration / lockout / forced-change hardening', () => {
  it('inactive account with correct password gets the generic error', async () => {
    const user = await makeUser('ChangeMe@123', { status: 'INACTIVE' });
    const svc = new AuthService(mockPrisma(user) as never, mockJwt as never);
    await expect(svc.login(user.email, 'ChangeMe@123')).rejects.toThrow('Invalid email or password');
  });

  it('wrong password while locked does not extend the lockout', async () => {
    const user = await makeUser('ChangeMe@123', { lockedUntil: new Date(Date.now() + 600000), failedLoginAttempts: 5 });
    const prisma = mockPrisma(user);
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.login(user.email, 'bad-password')).rejects.toThrow('Invalid email or password');
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('refresh is blocked while mustChangePassword is set', async () => {
    const user = await makeUser(); // mustChangePassword: true
    const prisma = mockPrisma(user);
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1', userId: 'u1', revokedAt: null, expiresAt: new Date(Date.now() + 100000), user,
    });
    const svc = new AuthService(prisma as never, mockJwt as never);
    await expect(svc.refresh('tok')).rejects.toThrow(/Password change required/);
  });

  it('changePassword increments tokenVersion and revokes refresh tokens', async () => {
    const user = await makeUser();
    const prisma = mockPrisma(user);
    const svc = new AuthService(prisma as never, mockJwt as never);
    await svc.changePassword('u1', 'ChangeMe@123', 'NewPassword@123');
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data.tokenVersion).toEqual({ increment: 1 });
    expect(data.mustChangePassword).toBe(false);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', revokedAt: null },
    }));
  });

  it('logout without a token revokes all own sessions', async () => {
    const prisma = mockPrisma(null);
    const svc = new AuthService(prisma as never, mockJwt as never);
    await svc.logout(undefined, 'u1');
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', revokedAt: null },
    }));
  });
});
