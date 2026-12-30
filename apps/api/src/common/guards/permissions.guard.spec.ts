import { ForbiddenException } from '@nestjs/common';
import { PermissionsGuard, hasPermission } from './permissions.guard';

function ctx(user: unknown) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

describe('hasPermission', () => {
  it('super admin / wildcard passes everything', () => {
    expect(hasPermission({ role: 'SUPER_ADMIN', permissions: [] }, ['students.delete'])).toBe(true);
    expect(hasPermission({ role: 'PRINCIPAL', permissions: ['*'] }, ['anything'])).toBe(true);
  });
  it('allows when any required permission matches', () => {
    expect(hasPermission({ role: 'ACCOUNTANT', permissions: ['fees.collect'] }, ['fees.collect', 'payments.create'])).toBe(true);
  });
  it('denies when permission missing', () => {
    expect(hasPermission({ role: 'TEACHER', permissions: ['students.read'] }, ['students.delete'])).toBe(false);
  });
  it('empty requirement passes', () => {
    expect(hasPermission({ role: 'PARENT', permissions: [] }, [])).toBe(true);
  });
});

describe('PermissionsGuard', () => {
  it('denies user lacking required permission (RBAC)', () => {
    const reflector = { getAllAndOverride: jest.fn()
      .mockReturnValueOnce(false) // not public
      .mockReturnValueOnce(['students.delete']) };
    const guard = new PermissionsGuard(reflector as never);
    expect(() => guard.canActivate(ctx({ role: 'TEACHER', permissions: ['students.read'] })))
      .toThrow(ForbiddenException);
  });
  it('allows user with required permission', () => {
    const reflector = { getAllAndOverride: jest.fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(['students.read']) };
    const guard = new PermissionsGuard(reflector as never);
    expect(guard.canActivate(ctx({ role: 'TEACHER', permissions: ['students.read'] }))).toBe(true);
  });
  it('allows public routes without user', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(true) };
    const guard = new PermissionsGuard(reflector as never);
    expect(guard.canActivate(ctx(undefined))).toBe(true);
  });
});
