import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { verifyPassword, hashPassword, DUMMY_PASSWORD_HASH, isAcceptablePassword } from '../common/utils/password';
import { jwtSecret } from '../common/utils/secret';
import { AuthUser } from '../common/decorators';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;
export const PASSWORD_CHANGE_REQUIRED = 'Password change required before accessing other resources';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type UserWithRole = {
  id: string; email: string; firstName: string; lastName: string; schoolId: string | null;
  mustChangePassword: boolean; passwordHash: string; status: string; tokenVersion?: number;
  failedLoginAttempts: number; lockedUntil: Date | null;
  role: { name: string; rolePermissions: { permission: { name: string } }[] };
};

export function toAuthUser(user: UserWithRole): AuthUser {
  return {
    id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName,
    role: user.role.name, schoolId: user.schoolId, mustChangePassword: user.mustChangePassword,
    permissions: user.role.name === 'SUPER_ADMIN' ? ['*'] : user.role.rolePermissions.map((rp) => rp.permission.name),
  };
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  private userInclude = { role: { include: { rolePermissions: { include: { permission: true } } } } } as const;

  async login(email: string, password: string, meta: { userAgent?: string; ipAddress?: string } = {}) {
    const user = await this.prisma.user.findFirst({
      where: { email: String(email ?? '').toLowerCase().trim(), deletedAt: null },
      include: this.userInclude,
    }) as UserWithRole | null;
    // Always run a bcrypt compare (dummy hash for unknown accounts) and return
    // one generic error: no enumeration via message or timing.
    const ok = await verifyPassword(String(password ?? ''), user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !ok) {
      if (user && !ok) {
        const locked = !!user.lockedUntil && user.lockedUntil > new Date();
        if (!locked) {
          // Do not extend an active lockout on further failures (lockout DoS).
          const attempts = user.failedLoginAttempts + 1;
          await this.prisma.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: attempts,
              lockedUntil: attempts >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCKOUT_MINUTES * 60000) : null,
            },
          });
        }
      }
      throw new UnauthorizedException('Invalid email or password');
    }
    // Credential proven above; only now may account-state be revealed.
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Invalid email or password');
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(`Account locked. Try again after ${user.lockedUntil.toISOString()}`);
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const tokens = await this.issueTokens(user, meta);
    return { user: toAuthUser(user), ...tokens };
  }

  async issueTokens(user: { id: string; email: string; tokenVersion?: number }, meta: { userAgent?: string; ipAddress?: string } = {}) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, email: user.email, type: 'access', tv: user.tokenVersion ?? 0 },
      { secret: jwtSecret(), expiresIn: (process.env.JWT_ACCESS_TTL || '15m') as never },
    );
    const refreshToken = randomBytes(48).toString('hex');
    const days = parseInt(process.env.JWT_REFRESH_TTL_DAYS || '7', 10);
    const record = await this.prisma.refreshToken.create({
      data: {
        userId: user.id, tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + days * 86400000),
        userAgent: meta.userAgent ?? null, ipAddress: meta.ipAddress ?? null,
      },
    });
    return { accessToken, refreshToken, refreshTokenId: record.id };
  }

  /** Rotate: atomically claim (revoke) presented token, issue a fresh pair. Reuse revokes all. */
  async refresh(refreshToken: string, meta: { userAgent?: string; ipAddress?: string } = {}) {
    if (!refreshToken) throw new UnauthorizedException('Missing refresh token');
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { user: { include: this.userInclude } },
    });
    if (!record) throw new UnauthorizedException('Invalid refresh token');
    if (record.revokedAt) {
      await this.prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Refresh token reuse detected; all sessions revoked');
    }
    if (record.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');
    const user = record.user as unknown as UserWithRole & { deletedAt?: Date | null };
    if (user.status !== 'ACTIVE' || user.deletedAt) throw new UnauthorizedException('Invalid refresh token');
    // Forced-change accounts may only change password / me / logout (guard
    // enforces the rest); refresh must not mint fresh usable sessions.
    if (user.mustChangePassword) throw new ForbiddenException(PASSWORD_CHANGE_REQUIRED);
    // Atomic claim: a concurrent second use sees count=0 and is treated as reuse.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!claimed.count) {
      await this.prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Refresh token reuse detected; all sessions revoked');
    }
    const tokens = await this.issueTokens(user, meta);
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { replacedById: tokens.refreshTokenId },
    }).catch(() => undefined);
    return { user: toAuthUser(user), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  }

  async logout(refreshToken?: string, userId?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null, ...(userId ? { userId } : {}) },
        data: { revokedAt: new Date() },
      });
    } else if (userId) {
      // Authenticated logout without a presented token revokes all own sessions
      // rather than silently leaving them alive.
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { success: true };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, include: this.userInclude }) as UserWithRole | null;
    if (!user) throw new UnauthorizedException('User not found');
    return toAuthUser(user);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (!isAcceptablePassword(newPassword)) {
      throw new BadRequestException('New password must be 8-72 characters');
    }
    if (currentPassword === newPassword) throw new BadRequestException('New password must differ from current password');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw new UnauthorizedException('User not found');
    if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new UnauthorizedException('Current password is incorrect');
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await hashPassword(newPassword), mustChangePassword: false,
        failedLoginAttempts: 0, lockedUntil: null,
        // Invalidate every outstanding access token, not just refresh tokens.
        tokenVersion: { increment: 1 },
      },
    });
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { success: true, message: 'Password changed. Please log in again.' };
  }
}
