import { BadRequestException, ConflictException } from '@nestjs/common';
import { WorkflowsService } from './workflows.service';
import { PaymentAdapterFactory, ManualPaymentAdapter, RazorpayPaymentAdapter, StripePaymentAdapter } from '../payments/payment-adapters';
import { AuthUser } from '../common/decorators';

const accountant: AuthUser = {
  id: 'acc1', email: 'acc@school.local', firstName: 'A', lastName: 'A', role: 'ACCOUNTANT',
  permissions: ['fees.collect', 'fees.refund'], schoolId: 'school1', mustChangePassword: false,
};
const invoice = {
  id: 'inv1', schoolId: 'school1', studentId: 'child1', total: 7000, amountPaid: 7000,
  dueDate: new Date('2999-01-01'), status: 'PAID', deletedAt: null,
};

function deps() {
  const tx = {
    payment: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pay1', ...data })),
      findFirst: jest.fn(), update: jest.fn().mockResolvedValue({}),
    },
    invoice: { findFirst: jest.fn().mockResolvedValue(invoice), update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...invoice, ...data })) },
    refund: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'ref1', ...data })) },
    attendance: { upsert: jest.fn().mockResolvedValue({}) },
    mark: { upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve(create)) },
    bookIssue: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'issue1', ...data })) },
    bookCopy: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn() },
    transportAllocation: {
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve(create)),
    },
  };
  const prisma = {
    payment: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn() },
    invoice: { findFirst: jest.fn().mockResolvedValue({ ...invoice, amountPaid: 0, status: 'UNPAID' }), count: jest.fn().mockResolvedValue(3) },
    student: { findFirst: jest.fn().mockResolvedValue({ id: 'child1', schoolId: 'school1', classId: 'c1', sectionId: 's1' }), findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn() },
    employee: { findFirst: jest.fn().mockResolvedValue({ id: 'emp1', schoolId: 'school1' }) },
    feeStructure: { findFirst: jest.fn() },
    examination: { findFirst: jest.fn().mockResolvedValue({ id: 'exam1', schoolId: 'school1', classId: 'c1', deletedAt: null }) },
    subject: { findMany: jest.fn().mockResolvedValue([{ id: 'sub1' }]) },
    examSchedule: { findMany: jest.fn().mockResolvedValue([{ subjectId: 'sub1', maxMarks: 50 }]) },
    class: { findFirst: jest.fn().mockResolvedValue({ id: 'c1', schoolId: 'school1' }) },
    section: { findFirst: jest.fn().mockResolvedValue({ id: 's1', schoolId: 'school1', classId: 'c1' }) },
    bookCopy: { findFirst: jest.fn().mockResolvedValue({ id: 'copy1', schoolId: 'school1', status: 'AVAILABLE' }) },
    route: { findFirst: jest.fn().mockResolvedValue({ id: 'route1', schoolId: 'school1', vehicle: { capacity: 1, schoolId: 'school1' } }) },
    routeStop: { findFirst: jest.fn().mockResolvedValue({ id: 'stop1', schoolId: 'school1', routeId: 'route-other' }) },
    teacher: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn() },
    timetable: { findFirst: jest.fn().mockResolvedValue({ id: 'tt1', schoolId: 'school1' }) },
    timetableEntry: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    $transaction: jest.fn().mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const adapters = { forMethod: jest.fn().mockReturnValue({ charge: jest.fn().mockResolvedValue({ gateway: 'manual', gatewayPaymentId: 'r', status: 'SUCCESS' }) }) };
  const svc = new WorkflowsService(prisma as never, { notifyMany: jest.fn() } as never, adapters as never, { enqueue: jest.fn() } as never);
  return { svc, prisma, tx, adapters };
}

describe('payments hardening', () => {
  it('rejects negative/zero/NaN amounts and bogus methods', async () => {
    const { svc } = deps();
    for (const amount of [0, -100, NaN, Infinity]) {
      await expect(svc.createPayment(accountant, { invoiceId: 'inv1', amount })).rejects.toThrow(BadRequestException);
    }
    await expect(svc.createPayment(accountant, { invoiceId: 'inv1', amount: 10, method: 'BITCOIN' })).rejects.toThrow(/method/);
  });
  it('idempotency key reuse with different amount is a conflict', async () => {
    const { svc, prisma } = deps();
    prisma.payment.findUnique.mockResolvedValue({ id: 'p1', schoolId: 'school1', invoiceId: 'inv1', amount: 100, invoice });
    await expect(svc.createPayment(accountant, { invoiceId: 'inv1', amount: 200, idempotencyKey: 'key-12345' }))
      .rejects.toBeInstanceOf(ConflictException);
  });
  it('ONLINE/CARD without gateway never falls through to manual success', () => {
    const factory = new PaymentAdapterFactory(new ManualPaymentAdapter(), new RazorpayPaymentAdapter(), new StripePaymentAdapter());
    expect(() => factory.forMethod('ONLINE')).toThrow(/gateway/);
    expect(() => factory.forMethod('CARD')).toThrow(/gateway/);
    expect(() => factory.forMethod('ONLINE', 'evilpay')).toThrow(/Unknown/);
    expect(factory.forMethod('CASH').name).toBe('manual');
  });
  it('cancelled invoice cannot be paid', async () => {
    const { svc, prisma } = deps();
    prisma.invoice.findFirst.mockResolvedValue({ ...invoice, amountPaid: 0, status: 'CANCELLED' });
    await expect(svc.createPayment(accountant, { invoiceId: 'inv1', amount: 10 })).rejects.toThrow(/CANCELLED/);
  });
});

describe('refunds hardening', () => {
  const paid = { id: 'pay1', schoolId: 'school1', invoiceId: 'inv1', amount: 1000, status: 'SUCCESS', invoice, refunds: [] as unknown[] };
  it('refund only on paid/settled payments', async () => {
    const { svc, prisma } = deps();
    prisma.payment.findFirst.mockResolvedValue({ ...paid, status: 'FAILED' });
    await expect(svc.refundPayment(accountant, 'pay1', { amount: 10 })).rejects.toThrow(/cannot be refunded/);
    prisma.payment.findFirst.mockResolvedValue({ ...paid, status: 'PENDING' });
    await expect(svc.refundPayment(accountant, 'pay1', { amount: 10 })).rejects.toThrow(/cannot be refunded/);
  });
  it('over-refund blocked counting prior refunds; negative rejected', async () => {
    const { svc, prisma } = deps();
    prisma.payment.findFirst.mockResolvedValue({ ...paid, refunds: [{ amount: 800, status: 'COMPLETED', deletedAt: null }] });
    await expect(svc.refundPayment(accountant, 'pay1', { amount: 300 })).rejects.toThrow(/exceeds refundable/);
    await expect(svc.refundPayment(accountant, 'pay1', { amount: -5 })).rejects.toThrow(BadRequestException);
  });
  it('partial refund updates invoice to PARTIALLY_PAID and payment PARTIALLY_REFUNDED', async () => {
    const { svc, prisma, tx } = deps();
    prisma.payment.findFirst.mockResolvedValue(paid);
    tx.payment.findFirst.mockResolvedValue(paid);
    await svc.refundPayment(accountant, 'pay1', { amount: 400, reason: '<script>x</script>duplicate' });
    expect(tx.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amountPaid: 6600, status: 'PARTIALLY_PAID' }),
    }));
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'PARTIALLY_REFUNDED' },
    }));
    expect(tx.refund.create.mock.calls[0][0].data.reason).not.toContain('<');
  });
});

describe('invoice generation hardening', () => {
  function setup(open: unknown = null) {
    const d = deps();
    d.prisma.feeStructure.findFirst.mockResolvedValue({
      id: 'fs1', schoolId: 'school1', items: [{ name: 'Tuition', amount: 5000 }, { name: 'Transport', amount: 2000 }],
    });
    (d.prisma.invoice as Record<string, unknown>).create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'inv-new', ...data }));
    d.prisma.invoice.findFirst.mockResolvedValue(open);
    return d;
  }
  it('server-side totals; negative/huge discount and tax rejected', async () => {
    const { svc } = setup();
    await expect(svc.generateInvoice(accountant, { studentId: 'child1', feeStructureId: 'fs1', discount: -100 })).rejects.toThrow();
    await expect(svc.generateInvoice(accountant, { studentId: 'child1', feeStructureId: 'fs1', discount: 99999 })).rejects.toThrow(/discount/);
    await expect(svc.generateInvoice(accountant, { studentId: 'child1', feeStructureId: 'fs1', tax: 99999 })).rejects.toThrow(/tax/);
    const inv = await svc.generateInvoice(accountant, { studentId: 'child1', feeStructureId: 'fs1', discount: 700, tax: 0 }) as unknown as { total: number; subtotal: number };
    expect(inv.subtotal).toBe(7000);
    expect(inv.total).toBe(6300);
  });
  it('duplicate open invoice for same student+structure is a conflict', async () => {
    const { svc } = setup({ id: 'inv-old', invoiceNumber: 'INV-1' });
    await expect(svc.generateInvoice(accountant, { studentId: 'child1', feeStructureId: 'fs1' }))
      .rejects.toBeInstanceOf(ConflictException);
  });
});

describe('bulk attendance/marks cross-tenant + range guards', () => {
  it('attendance: duplicates and cross-school students rejected, nothing written', async () => {
    const { svc, prisma, tx } = deps();
    await expect(svc.bulkAttendance(accountant, {
      date: '2026-12-30', classId: 'c1',
      records: [{ studentId: 'child1', status: 'PRESENT' }, { studentId: 'child1', status: 'ABSENT' }],
    })).rejects.toThrow(/Duplicate/);
    prisma.student.findMany.mockResolvedValue([]); // student from another school -> not found in scope
    await expect(svc.bulkAttendance(accountant, {
      date: '2026-12-30', records: [{ studentId: 'other-school-kid', status: 'PRESENT' }],
    })).rejects.toThrow(/not found in this school/);
    expect(tx.attendance.upsert).not.toHaveBeenCalled();
  });
  it('marks: schedule maxMarks is authoritative, NaN and cross-school rejected', async () => {
    const { svc, prisma, tx } = deps();
    prisma.student.findMany.mockResolvedValue([{ id: 'child1', classId: 'c1' }]);
    // Client tries to inflate maxMarks 50 -> 1000 to pass 900 marks.
    await expect(svc.bulkMarks(accountant, 'exam1', [{ studentId: 'child1', subjectId: 'sub1', marksObtained: 900, maxMarks: 1000 }]))
      .rejects.toThrow(/out of range/);
    await expect(svc.bulkMarks(accountant, 'exam1', [{ studentId: 'child1', subjectId: 'sub1', marksObtained: NaN }]))
      .rejects.toThrow(BadRequestException);
    prisma.student.findMany.mockResolvedValue([]);
    await expect(svc.bulkMarks(accountant, 'exam1', [{ studentId: 'other', subjectId: 'sub1', marksObtained: 10 }]))
      .rejects.toThrow(/not found in this school/);
    expect(tx.mark.upsert).not.toHaveBeenCalled();
  });
});

describe('library / transport / timetable referenced-ID scoping', () => {
  it('issueBook rejects borrower from another school and past due date', async () => {
    const { svc, prisma } = deps();
    prisma.student.findFirst.mockResolvedValue(null);
    await expect(svc.issueBook(accountant, { bookCopyId: 'copy1', studentId: 'other-kid', dueDate: '2027-02-01' }))
      .rejects.toThrow(/Student not found/);
    prisma.student.findFirst.mockResolvedValue({ id: 'child1', schoolId: 'school1' });
    await expect(svc.issueBook(accountant, { bookCopyId: 'copy1', studentId: 'child1', dueDate: '2020-01-01' }))
      .rejects.toThrow(/past/);
  });
  it('double issue blocked by open-issue check inside transaction', async () => {
    const { svc, tx } = deps();
    tx.bookIssue.findFirst.mockResolvedValue({ id: 'open1', status: 'ISSUED' });
    await expect(svc.issueBook(accountant, { bookCopyId: 'copy1', studentId: 'child1', dueDate: '2027-02-01' }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.bookIssue.create).not.toHaveBeenCalled();
  });
  it('transport stop from another route rejected', async () => {
    const { svc } = deps();
    await expect(svc.allocateTransport(accountant, { studentId: 'child1', routeId: 'route1', routeStopId: 'stop1' }))
      .rejects.toThrow(/does not belong to this route/);
  });
  it('timetable entry with teacher from another school rejected; bad slot rejected', async () => {
    const { svc } = deps();
    await expect(svc.createTimetableEntry(accountant, {
      timetableId: 'tt1', teacherId: 'teacher-other', classId: 'c1', dayOfWeek: 1, period: 1, startTime: '09:00', endTime: '09:45',
    })).rejects.toThrow(/Teacher not found/);
    await expect(svc.checkTimetableConflict(accountant, { dayOfWeek: 99, period: 1 })).rejects.toThrow(/dayOfWeek/);
  });
});
