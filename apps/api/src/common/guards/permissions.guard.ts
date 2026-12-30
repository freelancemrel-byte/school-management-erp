import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY, AuthUser } from '../decorators';

export function hasPermission(user: Pick<AuthUser, 'permissions' | 'role'>, required: string[]): boolean {
  if (!required.length) return true;
  if (user.role === 'SUPER_ADMIN' || user.permissions.includes('*')) return true;
  return required.some((p) => user.permissions.includes(p));
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()]) ?? [];
    // Dynamic resource routes set required permissions on the request in the controller;
    // static routes use @Permissions metadata.
    const req = ctx.switchToHttp().getRequest();
    const dynamic: string[] | undefined = req.requiredPermissions;
    const needed = dynamic ?? required;
    if (!needed.length) return true;
    const user = req.user as AuthUser | undefined;
    if (!user) throw new ForbiddenException('Forbidden');
    if (!hasPermission(user, needed)) throw new ForbiddenException(`Missing permission: ${needed.join(' or ')}`);
    return true;
  }
}
