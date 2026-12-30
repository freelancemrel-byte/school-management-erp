import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ResourcesService, coerceValue } from './resources.service';
import { AuthUser } from '../common/decorators';

const teacher: AuthUser = {
  id: 't-user', email: 'teacher@school.local', firstName: 'Tara', lastName: 'T',
  role: 'TEACHER', permissions: ['students.read'], schoolId: 'school1', mustChangePassword: false,
};

describe('ResourcesService RBAC + registry', () => {
  const svc = new ResourcesService({} as never);
  it('denies create without permission', () => {
    expect(() => svc.assertPermission(teacher, 'students', 'create')).toThrow(ForbiddenException);
  });
  it('allows read with permission', () => {
    expect(() => svc.assertPermission(teacher, 'students', 'read')).not.toThrow();
  });
  it('unknown resource is 404', () => {
    expect(() => svc.assertPermission(teacher, 'not-a-resource', 'read')).toThrow(NotFoundException);
  });
});

describe('coerceValue', () => {
  it('coerces numeric, boolean and date query params', () => {
    expect(coerceValue('capacity', '40')).toBe(40);
    expect(coerceValue('isActive', 'true')).toBe(true);
    expect(coerceValue('dueDate', '2026-12-01')).toBeInstanceOf(Date);
    expect(coerceValue('name', 'Class 5')).toBe('Class 5');
    expect(coerceValue('name', '')).toBeUndefined();
  });
});

describe('ResourcesService mass-assignment / IDOR hardening', () => {
  const schoolAdmin: AuthUser = {
    id: 'sa1', email: 'sa@school.local', firstName: 'S', lastName: 'A',
    role: 'SCHOOL_ADMIN', permissions: ['users.create', 'users.update', 'roles.update', 'leave-requests.update'],
    schoolId: 'school1', mustChangePassword: false,
  };
  const parent: AuthUser = {
    id: 'par1', email: 'p@school.local', firstName: 'P', lastName: 'P',
    role: 'PARENT', permissions: ['invoices.read', 'notifications.read'],
    schoolId: 'school1', mustChangePassword: false,
  };

  it('school admin cannot create a SUPER_ADMIN user (privilege escalation)', async () => {
    const prisma = { role: { findFirst: jest.fn().mockResolvedValue({ id: 'r-super', name: 'SUPER_ADMIN' }) } };
    const svc = new ResourcesService(prisma as never);
    await expect(svc.create(schoolAdmin, 'users', {
      email: 'evil@school.local', firstName: 'E', lastName: 'V', roleId: 'r-super', password: 'Password@123',
    })).rejects.toThrow(/SUPER_ADMIN/);
  });

  it('created users always mustChangePassword, client schoolId ignored, temp password generated', async () => {
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'u9', ...data }));
    const prisma = {
      role: { findFirst: jest.fn().mockResolvedValue({ id: 'r-teacher', name: 'TEACHER' }) },
      user: { create },
    };
    const svc = new ResourcesService(prisma as never);
    const out = await svc.create(schoolAdmin, 'users', {
      email: 'New@School.local', firstName: 'N', lastName: 'U', roleId: 'r-teacher',
      schoolId: 'other-school', mustChangePassword: false, passwordHash: 'injected', tokenVersion: 99,
    }) as Record<string, unknown>;
    const data = create.mock.calls[0][0].data;
    expect(data.schoolId).toBe('school1');
    expect(data.mustChangePassword).toBe(true);
    expect(data.passwordHash).not.toBe('injected');
    expect(data.tokenVersion).toBeUndefined();
    expect(data.email).toBe('new@school.local');
    expect(typeof out.temporaryPassword).toBe('string');
    expect(out.passwordHash).toBeUndefined();
  });

  it('non-super-admin cannot mutate roles', async () => {
    const svc = new ResourcesService({} as never);
    await expect(svc.update(schoolAdmin, 'roles', 'r1', { name: 'SUPER_ADMIN' })).rejects.toThrow(/SUPER_ADMIN/);
  });

  it('parent generic invoice list is scoped to linked children only', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      parent: { findUnique: jest.fn().mockResolvedValue({ id: 'parent1' }) },
      parentStudent: { findMany: jest.fn().mockResolvedValue([{ studentId: 'child1' }]) },
      student: { findMany: jest.fn().mockResolvedValue([{ classId: 'c1' }]) },
      invoice: { findMany, count: jest.fn().mockResolvedValue(0) },
    };
    const svc = new ResourcesService(prisma as never);
    await svc.list(parent, 'invoices', { studentId: 'someone-elses-child' });
    const where = findMany.mock.calls[0][0].where;
    expect(where.schoolId).toBe('school1');
    expect(where.AND).toEqual([{ studentId: { in: ['child1'] } }]);
  });

  it('notification list filter cannot overwrite own-user scoping', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { notification: { findMany, count: jest.fn().mockResolvedValue(0) } };
    const svc = new ResourcesService(prisma as never);
    await svc.list(parent, 'notifications', { userId: 'victim' });
    const where = findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([{ userId: 'par1' }]);
  });

  it('teacher cannot approve own leave via generic update', async () => {
    const teacherWithLeave: AuthUser = { ...teacher, permissions: ['leave-requests.update', 'leave.approve'] };
    const prisma = {
      leaveRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'lv1', schoolId: 'school1', userId: 't-user', status: 'PENDING' }),
        update: jest.fn(),
      },
    };
    const svc = new ResourcesService(prisma as never);
    await expect(svc.update(teacherWithLeave, 'leave-requests', 'lv1', { status: 'APPROVED' }))
      .rejects.toThrow(/own leave/);
  });
});
