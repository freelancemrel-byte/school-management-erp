import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY, AuthUser } from '../decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { jwtSecret } from '../utils/secret';
import { PASSWORD_CHANGE_REQUIRED } from '../../auth/auth.service';

/** The only authenticated routes a mustChangePassword account may use. */
export function isPasswordChangeExempt(method: string, url: string): boolean {
  const path = String(url ?? '').split('?')[0].replace(/\/+$/, '');
  const m = path.match(/\/api\/v1\/auth\/(change-password|me|logout)$/);
  if (!m) return false;
  return m[1] === 'me' ? method === 'GET' : method === 'POST';
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;
    const { token, source } = this.extract(req);
    if (!token) throw new UnauthorizedException('Missing access token');
    let payload: { sub: string; type?: string; tv?: number };
    try {
      payload = await this.jwt.verifyAsync(token, { secret: jwtSecret() });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (payload.type !== 'access') throw new UnauthorizedException('Invalid token type');
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null, status: 'ACTIVE' },
      include: { role: { include: { rolePermissions: { include: { permission: true } } } } },
    });
    if (!user) throw new UnauthorizedException('User not found or inactive');
    // tokenVersion: password/role/status changes invalidate old access tokens.
    // Tokens minted before this claim existed carry no tv and count as 0.
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException('Session revoked. Please log in again');
    }
    const authUser: AuthUser = {
      id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName,
      role: user.role.name, schoolId: user.schoolId, mustChangePassword: user.mustChangePassword,
      permissions: user.role.name === 'SUPER_ADMIN' ? ['*'] : user.role.rolePermissions.map((rp) => rp.permission.name),
    };
    req.user = authUser;
    req.authSource = source;
    if (user.mustChangePassword && !isPasswordChangeExempt(req.method, req.originalUrl ?? req.url)) {
      throw new ForbiddenException(PASSWORD_CHANGE_REQUIRED);
    }
    return true;
  }

  private extract(req: { headers: Record<string, string | undefined>; cookies?: Record<string, string> }): { token: string | null; source: 'bearer' | 'cookie' | null } {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return { token: auth.slice(7), source: 'bearer' };
    const cookie = req.cookies?.access_token;
    return cookie ? { token: cookie, source: 'cookie' } : { token: null, source: null };
  }
}
