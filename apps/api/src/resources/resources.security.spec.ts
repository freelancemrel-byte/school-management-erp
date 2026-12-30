import { BadRequestException } from '@nestjs/common';
import { ResourcesService, coerceValue } from './resources.service';
import { AuthUser } from '../common/decorators';

const admin: AuthUser = {
  id: 'admin1', email: 'a@school.local', firstName: 'A', lastName: 'A', role: 'SCHOOL_ADMIN',
  schoolId: 'school1', mustChangePassword: false,
  permissions: ['students.read','students.create','announcements.create','payments.create','payments.update','payments.read',
    'invoices.create','invoices.read','marks.create','documents.create','audit-logs.create','audit-logs.update','audit-logs.read'],
};

function mockPrisma() {
  const delegate = () => ({
    findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0),
    findFirst: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'new1', ...data })),
    update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'x1', ...data })),
  });
  return {
    student: delegate(), announcement: delegate(), payment: delegate(), invoice: delegate(),
    mark: delegate(), document: delegate(), auditLog: delegate(), class: delegate(),
    school: { findFirst: jest.fn().mockResolvedValue({ id: 'school1' }) },
  };
}

describe('generic CRUD injection guards', () => {
  it('coerceValue rejects nested operator objects and negative money', () => {
    expect(() => coerceValue('status', { not: 'X' })).toThrow(BadRequestException);
    expect(() => coerceValue('firstName', { contains: 'a' })).toThrow(BadRequestException);
    expect(() => coerceValue('amount', -100)).toThrow(/negative/);
    expect(() => coerceValue('amount', 'NaN')).toThrow();
    expect(() => coerceValue('dueDate', 'not-a-date')).toThrow();
    expect(() => coerceValue('attachmentUrl', 'javascript:alert(1)')).toThrow();
    expect(coerceValue('title', '<script>alert(1)</script>Hi')).toBe('Hi');
  });

  it('list rejects operator injection in query and whitelists sort field', async () => {
    const prisma = mockPrisma();
    const svc = new ResourcesService(prisma as never);
    await expect(svc.list(admin, 'students', { status: { not: 'ACTIVE' } })).rejects.toThrow(BadRequestException);
    await expect(svc.list(admin, 'students', JSON.parse('{"__proto__":{}}'))).rejects.toThrow(BadRequestException);
    await svc.list(admin, 'students', { sortBy: 'passwordHash', sortDir: 'asc; DROP' });
    expect(prisma.student.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' }, where: expect.objectContaining({ schoolId: 'school1' }) }),
    );
  });

  it('create strips stored-XSS markup from announcements', async () => {
    const prisma = mockPrisma();
    const svc = new ResourcesService(prisma as never);
    const row = await svc.create(admin, 'announcements', {
      title: '<img src=x onerror=alert(1)>Notice', body: '<script>alert(1)</script>Exam tomorrow',
    }) as { title: string; body: string };
    expect(row.title).toBe('Notice');
    expect(row.body).toBe('Exam tomorrow');
  });

  it('create rejects cross-school referenced IDs', async () => {
    const prisma = mockPrisma();
    prisma.student.findFirst.mockResolvedValue({ id: 'stu-other', schoolId: 'school2', deletedAt: null });
    const svc = new ResourcesService(prisma as never);
    await expect(svc.create(admin, 'marks', {
      studentId: 'stu-other', marksObtained: 10, maxMarks: 100,
    })).rejects.toThrow(/another school/);
  });

  it('marks range validated in generic CRUD', async () => {
    const prisma = mockPrisma();
    prisma.student.findFirst.mockResolvedValue({ id: 'stu1', schoolId: 'school1', deletedAt: null });
    const svc = new ResourcesService(prisma as never);
    await expect(svc.create(admin, 'marks', { studentId: 'stu1', marksObtained: 150, maxMarks: 100 }))
      .rejects.toThrow(/must not exceed maxMarks/);
  });

  it('generic payment/refund/document/audit creation is workflow-only', async () => {
    const svc = new ResourcesService(mockPrisma() as never);
    await expect(svc.create(admin, 'payments', { amount: 1, status: 'SUCCESS' })).rejects.toThrow(/POST \/payments/);
    await expect(svc.create(admin, 'documents', { url: 'javascript:alert(1)', storageKey: '../../etc/passwd' }))
      .rejects.toThrow(/upload/);
    await expect(svc.create(admin, 'audit-logs', { action: 'FORGED' })).rejects.toThrow(/read-only/);
  });

  it('PATCH payment cannot rewrite amount/status (server-owned fields stripped)', async () => {
    const prisma = mockPrisma();
    prisma.payment.findFirst.mockResolvedValue({ id: 'pay1', schoolId: 'school1', amount: 7000, status: 'SUCCESS', deletedAt: null });
    const svc = new ResourcesService(prisma as never);
    await svc.update(admin, 'payments', 'pay1', { amount: 1, status: 'REFUNDED', notes: 'ok' });
    const data = prisma.payment.update.mock.calls[0][0].data;
    expect(data.amount).toBeUndefined();
    expect(data.status).toBeUndefined();
    expect(data.notes).toBe('ok');
  });

  it('invoice totals recomputed server-side; discount abuse rejected', async () => {
    const prisma = mockPrisma();
    prisma.student.findFirst.mockResolvedValue({ id: 'stu1', schoolId: 'school1', deletedAt: null });
    const svc = new ResourcesService(prisma as never);
    const row = await svc.create(admin, 'invoices', {
      studentId: 'stu1', subtotal: 1000, discount: 100, tax: 50, total: 1, amountPaid: 0, status: 'PAID',
    }) as { total: number; status: string };
    expect(row.total).toBe(950); // client total=1 ignored
    expect(row.status).toBe('UNPAID'); // client status=PAID ignored
    await expect(svc.create(admin, 'invoices', { studentId: 'stu1', subtotal: 100, discount: 500 }))
      .rejects.toThrow(/discount must not exceed/);
    const forged = await svc.create(admin, 'invoices', { studentId: 'stu1', subtotal: 100, amountPaid: 999 }) as { amountPaid?: number };
    expect(forged.amountPaid).toBeUndefined(); // amountPaid is workflow-owned, stripped
  });
});
