import { ConflictException, ForbiddenException } from '@nestjs/common';
import { WorkflowsService } from './workflows.service';
import { AuthUser } from '../common/decorators';

const accountant: AuthUser = {
  id: 'acc1', email: 'accountant@school.local', firstName: 'Arun', lastName: 'A',
  role: 'ACCOUNTANT', permissions: ['fees.collect'], schoolId: 'school1', mustChangePassword: false,
};
const parent: AuthUser = { ...accountant, id: 'par1', role: 'PARENT', permissions: ['me.read', 'fees.collect'] };

const invoice = {
  id: 'inv1', schoolId: 'school1', studentId: 'child1', total: 7000, amountPaid: 0,
  dueDate: new Date('2999-01-01'), status: 'UNPAID', deletedAt: null,
};

function mockDeps() {
  const tx = {
    payment: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pay1', ...data })) },
    invoice: { findFirst: jest.fn().mockResolvedValue(invoice), update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...invoice, ...data })) },
    refund: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'ref1', ...data })) },
    bookIssue: {
      create: jest.fn(), update: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn().mockImplementation(() => Promise.resolve({ id: 'issue1', status: 'RETURNED', fineAmount: 15 })),
    },
    bookCopy: { update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    payment: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    invoice: { findFirst: jest.fn().mockResolvedValue(invoice) },
    parent: { findUnique: jest.fn().mockResolvedValue({ id: 'parent1' }) },
    parentStudent: { findFirst: jest.fn().mockResolvedValue({ id: 'link1' }) },
    student: { findUnique: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 'child1', schoolId: 'school1' }) },
    employee: { findFirst: jest.fn().mockResolvedValue({ id: 'emp1', schoolId: 'school1' }) },
    timetableEntry: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'te1', ...data })) },
    bookCopy: { findFirst: jest.fn() },
    bookIssue: { findFirst: jest.fn() },
    $transaction: jest.fn().mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const notifications = { notifyMany: jest.fn().mockResolvedValue(0) };
  const adapters = {
    forMethod: jest.fn().mockReturnValue({
      name: 'manual',
      charge: jest.fn().mockResolvedValue({ gateway: 'manual', gatewayPaymentId: 'ref', status: 'SUCCESS' }),
    }),
  };
  return { prisma, tx, notifications, adapters };
}

function makeService(deps = mockDeps()) {
  return { svc: new WorkflowsService(deps.prisma as never, deps.notifications as never, deps.adapters as never, { enqueue: async () => 'inline' } as never), ...deps };
}

describe('payment idempotency', () => {
  it('returns existing payment for same idempotencyKey without re-charging', async () => {
    const deps = mockDeps();
    const existing = { id: 'pay-existing', schoolId: 'school1', invoiceId: 'inv1', amount: 7000, idempotencyKey: 'key-0001', invoice };
    deps.prisma.payment.findUnique.mockResolvedValue(existing);
    const { svc } = makeService(deps);
    const result = await svc.createPayment(accountant, { invoiceId: 'inv1', amount: 7000, method: 'CASH', idempotencyKey: 'key-0001' }) as { id: string; idempotentReplay: boolean };
    expect(result.id).toBe('pay-existing');
    expect(result.idempotentReplay).toBe(true);
    expect(deps.prisma.$transaction).not.toHaveBeenCalled();
    expect(deps.adapters.forMethod).not.toHaveBeenCalled();
  });

  it('creates payment and marks invoice PAID in transaction', async () => {
    const { svc, tx } = makeService();
    const result = await svc.createPayment(accountant, { invoiceId: 'inv1', amount: 7000, method: 'CASH', idempotencyKey: 'key-0002' }) as unknown as { invoice: { status: string; amountPaid: number } };
    expect(tx.payment.create).toHaveBeenCalled();
    expect(result.invoice.status).toBe('PAID');
    expect(result.invoice.amountPaid).toBe(7000);
  });

  it('partial payment marks invoice PARTIALLY_PAID', async () => {
    const { svc } = makeService();
    const result = await svc.createPayment(accountant, { invoiceId: 'inv1', amount: 3000, method: 'UPI', idempotencyKey: 'key-0003' }) as { invoice: { status: string } };
    expect(result.invoice.status).toBe('PARTIALLY_PAID');
  });

  it('rejects overpayment beyond outstanding balance', async () => {
    const { svc } = makeService();
    await expect(svc.createPayment(accountant, { invoiceId: 'inv1', amount: 99999, idempotencyKey: 'key-000k' }))
      .rejects.toThrow(/outstanding/);
  });

  it('parent cannot pay invoice of unlinked child (IDOR)', async () => {
    const deps = mockDeps();
    deps.prisma.parentStudent.findFirst.mockResolvedValue(null);
    const { svc } = makeService(deps);
    await expect(svc.createPayment(parent, { invoiceId: 'inv1', amount: 100, idempotencyKey: 'key-0004' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('timetable conflict workflow', () => {
  it('create returns 409 Conflict on teacher clash', async () => {
    const deps = mockDeps();
    deps.prisma.timetableEntry.findMany.mockResolvedValue([
      { id: 'e1', teacherId: 't1', classId: 'c1', sectionId: 'sA', roomNumber: '101', dayOfWeek: 1, period: 1 },
    ]);
    const { svc } = makeService(deps);
    await expect(svc.createTimetableEntry(accountant, {
      timetableId: 'tt1', teacherId: 't1', classId: 'c2', sectionId: 'sB', dayOfWeek: 1, period: 1, startTime: '09:00', endTime: '09:45',
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('check-conflict reports conflict flag', async () => {
    const deps = mockDeps();
    deps.prisma.timetableEntry.findMany.mockResolvedValue([
      { id: 'e1', teacherId: 't1', classId: 'c1', sectionId: 'sA', roomNumber: '101', dayOfWeek: 2, period: 3 },
    ]);
    const { svc } = makeService(deps);
    const result = await svc.checkTimetableConflict(accountant, { teacherId: 't1', dayOfWeek: 2, period: 3 });
    expect(result.conflict).toBe(true);
  });
});

describe('library issue/return', () => {
  it('rejects issuing an unavailable copy', async () => {
    const deps = mockDeps();
    deps.prisma.bookCopy.findFirst.mockResolvedValue({ id: 'copy1', schoolId: 'school1', status: 'ISSUED' });
    const { svc } = makeService(deps);
    await expect(svc.issueBook(accountant, { bookCopyId: 'copy1', studentId: 'child1', dueDate: '2027-01-15' }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('return calculates fine for overdue book', async () => {
    const deps = mockDeps();
    const due = new Date(Date.now() - 3 * 86400000);
    deps.prisma.bookIssue.findFirst.mockResolvedValue({
      id: 'issue1', schoolId: 'school1', bookCopyId: 'copy1', dueDate: due, status: 'ISSUED',
    });
    deps.tx.bookIssue.update.mockImplementation(({ data }) => Promise.resolve({ id: 'issue1', ...data }));
    const { svc } = makeService(deps);
    const result = await svc.returnBook(accountant, 'issue1') as unknown as { fineAmount: number; status: string };
    expect(result.status).toBe('RETURNED');
    expect(result.fineAmount).toBeGreaterThanOrEqual(15); // 3 days x ₹5
  });
});

describe('authorization hardening', () => {
  it('public certificate verify returns no student PII', async () => {
    const deps = mockDeps();
    (deps.prisma as Record<string, unknown>).certificate = {
      findUnique: jest.fn().mockResolvedValue({
        certificateNumber: 'CERT-2026-ABC', type: 'BONAFIDE', status: 'ISSUED',
        issuedAt: new Date(), deletedAt: null,
      }),
    };
    const { svc } = makeService(deps);
    const out = await svc.verifyCertificate('CERT-2026-ABC') as Record<string, unknown>;
    expect(out.valid).toBe(true);
    expect(out.studentName).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual(['certificateNumber', 'issuedAt', 'status', 'type', 'valid']);
  });

  it('staff without results.read cannot read a report card via me.read', async () => {
    const deps = mockDeps();
    deps.prisma.student.findFirst.mockResolvedValue({
      id: 'child1', schoolId: 'school1', userId: 'someone-else', class: null, section: null, school: null,
    });
    const { svc } = makeService(deps);
    const librarian: AuthUser = { ...accountant, id: 'lib1', role: 'LIBRARIAN', permissions: ['me.read', 'dashboard.read'] };
    await expect(svc.reportCard(librarian, 'child1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('cannot decide own leave request', async () => {
    const deps = mockDeps();
    (deps.prisma as Record<string, unknown>).leaveRequest = {
      findFirst: jest.fn().mockResolvedValue({ id: 'lv1', schoolId: 'school1', userId: 'acc1', status: 'PENDING' }),
      update: jest.fn(),
    };
    const { svc } = makeService(deps);
    await expect(svc.decideLeave(accountant, 'lv1', true)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('parent idempotent replay of another child payment is blocked', async () => {
    const deps = mockDeps();
    deps.prisma.payment.findUnique.mockResolvedValue({
      id: 'pay-x', schoolId: 'school1', invoiceId: 'inv1', amount: 100, invoice,
    });
    deps.prisma.parentStudent.findFirst.mockResolvedValue(null); // not linked
    const { svc } = makeService(deps);
    await expect(svc.createPayment(parent, { invoiceId: 'inv1', amount: 100, idempotencyKey: 'replay-key-1' }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
