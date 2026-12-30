import { ForbiddenException } from '@nestjs/common';
import { MeService } from './me.service';
import { AuthUser } from '../common/decorators';

const parentUser: AuthUser = {
  id: 'parent-user', email: 'parent@school.local', firstName: 'Rajesh', lastName: 'Sharma',
  role: 'PARENT', permissions: ['me.read'], schoolId: 'school1', mustChangePassword: true,
};
const studentUser: AuthUser = { ...parentUser, id: 'student-user', role: 'STUDENT', email: 'student@school.local' };

function mockPrisma() {
  return {
    parent: { findUnique: jest.fn().mockResolvedValue({ id: 'parent1' }) },
    student: {
      findUnique: jest.fn().mockResolvedValue({ id: 'child1' }),
      findMany: jest.fn().mockResolvedValue([{ id: 'child1', classId: 'c5', sectionId: 'sA' }, { id: 'child2', classId: 'c5', sectionId: 'sB' }]),
    },
    parentStudent: {
      findMany: jest.fn().mockResolvedValue([{ studentId: 'child1' }, { studentId: 'child2' }]),
    },
    invoice: { findMany: jest.fn().mockResolvedValue([]) },
    attendance: { findMany: jest.fn().mockResolvedValue([]) },
    leaveRequest: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'lr1', ...data })) },
    pushToken: { upsert: jest.fn().mockResolvedValue({ id: 'pt1', platform: 'android' }) },
  };
}

describe('MeService parent IDOR protection', () => {
  it('resolves only linked children for a parent', async () => {
    const svc = new MeService(mockPrisma() as never);
    await expect(svc.accessibleStudentIds(parentUser)).resolves.toEqual(['child1', 'child2']);
  });

  it('accepts ?studentId= for a linked child', async () => {
    const svc = new MeService(mockPrisma() as never);
    await expect(svc.resolveStudentIds(parentUser, 'child2')).resolves.toEqual(['child2']);
  });

  it('rejects ?studentId= for another family\'s child (IDOR)', async () => {
    const svc = new MeService(mockPrisma() as never);
    await expect(svc.resolveStudentIds(parentUser, 'someone-elses-child')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('fees query is scoped to linked children only', async () => {
    const prisma = mockPrisma();
    const svc = new MeService(prisma as never);
    await svc.fees(parentUser);
    expect(prisma.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ studentId: { in: ['child1', 'child2'] } }),
    }));
  });

  it('student can only access themselves', async () => {
    const svc = new MeService(mockPrisma() as never);
    await expect(svc.resolveStudentIds(studentUser)).resolves.toEqual(['child1']);
    await expect(svc.resolveStudentIds(studentUser, 'child2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates leave request for linked child with fromDate/toDate body', async () => {
    const prisma = mockPrisma();
    const svc = new MeService(prisma as never);
    const result = await svc.createLeaveRequest(parentUser, {
      studentId: 'child1', fromDate: '2026-12-01', toDate: '2026-12-03', reason: 'Family function',
    }) as { studentId: string; status: string };
    expect(result.studentId).toBe('child1');
    expect(result.status).toBe('PENDING');
  });

  it('rejects leave request for unlinked child', async () => {
    const svc = new MeService(mockPrisma() as never);
    await expect(svc.createLeaveRequest(parentUser, {
      studentId: 'other-child', fromDate: '2026-12-01', toDate: '2026-12-03', reason: 'x',
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('stores push token via upsert', async () => {
    const prisma = mockPrisma();
    const svc = new MeService(prisma as never);
    await expect(svc.savePushToken(parentUser, { token: 'ExponentPushToken[abc12345]', platform: 'android' }))
      .resolves.toMatchObject({ success: true, platform: 'android' });
    expect(prisma.pushToken.upsert).toHaveBeenCalled();
  });
});
