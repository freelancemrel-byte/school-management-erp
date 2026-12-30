import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/decorators';
import { hasPermission } from '../common/guards/permissions.guard';
import { computeResults, findTimetableConflict, hasCapacity, invoiceStatus, invoiceTotals, libraryFine, round2, toCsv } from '../common/utils/domain';
import { NotificationService } from '../notifications/notification-adapters';
import { PaymentAdapterFactory } from '../payments/payment-adapters';
import { QueueService } from '../queue/queue.service';
import { assertNoDangerousKeys, assertSafeUrl, finiteNumber, moneyAmount, sanitizePlainText, validDate } from '../common/utils/security';

const MAX_BULK = 1000;
const PAYMENT_METHODS = new Set(['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE', 'ONLINE', 'OTHER']);
const clean = (v: unknown, max = 5000): string | null =>
  v === null || v === undefined ? null : sanitizePlainText(String(v)).slice(0, max);

const dec = (v: unknown) => Number(v ?? 0);

@Injectable()
export class WorkflowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly paymentAdapters: PaymentAdapterFactory,
    private readonly queue: QueueService,
  ) {}

  private schoolId(user: AuthUser, bodySchoolId?: string): string {
    const id = user.role === 'SUPER_ADMIN' ? (bodySchoolId || user.schoolId) : user.schoolId;
    if (!id) throw new BadRequestException('schoolId is required');
    return id;
  }

  /** Referenced row must exist in this school (cross-tenant ID injection). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async inSchool(delegate: any, id: unknown, schoolId: string, label: string) {
    if (typeof id !== 'string' || !id) throw new BadRequestException(`${label} is required`);
    const row = await delegate.findFirst({ where: { id, schoolId, deletedAt: null } });
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }

  /** Teacher may only act on classes they are assigned to (via ClassSubject). */
  async assertTeacherClass(user: AuthUser, classId?: string | null) {
    if (user.role !== 'TEACHER' || !classId) return;
    const teacher = await this.prisma.teacher.findUnique({ where: { userId: user.id } });
    if (!teacher) throw new ForbiddenException('No teacher profile linked to this user');
    const assigned = await this.prisma.classSubject.findFirst({ where: { teacherId: teacher.id, classId, deletedAt: null } });
    const section = await this.prisma.section.findFirst({ where: { classId, classTeacherId: teacher.id, deletedAt: null } });
    if (!assigned && !section) throw new ForbiddenException('Teacher is not assigned to this class');
  }

  // ---- Admissions ----
  async approveAdmission(user: AuthUser, id: string) {
    const admission = await this.prisma.admission.findFirst({ where: { id, deletedAt: null } });
    if (!admission) throw new NotFoundException('Admission not found');
    if (user.role !== 'SUPER_ADMIN' && admission.schoolId !== user.schoolId) throw new NotFoundException('Admission not found');
    if (admission.status === 'ENROLLED' && admission.studentId) {
      return { admission, studentId: admission.studentId, alreadyEnrolled: true };
    }
    if (admission.status === 'REJECTED') throw new ConflictException('Rejected admission cannot be approved');
    if (admission.classId) await this.inSchool(this.prisma.class, admission.classId, admission.schoolId, 'Class');
    if (admission.sectionId) {
      const section = await this.inSchool(this.prisma.section, admission.sectionId, admission.schoolId, 'Section');
      if (admission.classId && section.classId !== admission.classId) throw new BadRequestException('Section does not belong to class');
    }
    const count = await this.prisma.student.count({ where: { schoolId: admission.schoolId } });
    const admissionNumber = `ADM-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const result = await this.prisma.$transaction(async (tx) => {
      const student = await tx.student.create({
        data: {
          schoolId: admission.schoolId, classId: admission.classId, sectionId: admission.sectionId,
          admissionNumber, firstName: admission.firstName, lastName: admission.lastName,
          gender: admission.gender, dateOfBirth: admission.dateOfBirth,
          admissionDate: new Date(), status: 'ACTIVE',
        },
      });
      let enrollment = null;
      if (admission.classId) {
        enrollment = await tx.enrollment.create({
          data: {
            schoolId: admission.schoolId, studentId: student.id, classId: admission.classId,
            sectionId: admission.sectionId, academicYearId: admission.academicYearId, status: 'ENROLLED',
          },
        });
      }
      let parent = null;
      if (admission.parentName) {
        const [firstName, ...rest] = admission.parentName.split(' ');
        parent = await tx.parent.create({
          data: { schoolId: admission.schoolId, firstName, lastName: rest.join(' ') || '-', email: admission.parentEmail, phone: admission.parentPhone, relation: 'Guardian' },
        });
        await tx.parentStudent.create({ data: { schoolId: admission.schoolId, parentId: parent.id, studentId: student.id, relation: 'Guardian', isPrimary: true } });
      }
      const updated = await tx.admission.update({
        where: { id }, data: { status: 'ENROLLED', studentId: student.id, reviewedById: user.id },
      });
      return { admission: updated, student, enrollment, parent };
    });
    return result;
  }

  async rejectAdmission(user: AuthUser, id: string, reason?: string) {
    const admission = await this.prisma.admission.findFirst({ where: { id, deletedAt: null } });
    if (!admission) throw new NotFoundException('Admission not found');
    if (user.role !== 'SUPER_ADMIN' && admission.schoolId !== user.schoolId) throw new NotFoundException('Admission not found');
    return this.prisma.admission.update({ where: { id }, data: { status: 'REJECTED', rejectionReason: clean(reason), reviewedById: user.id } });
  }

  // ---- Attendance ----
  async bulkAttendance(user: AuthUser, body: { date: string; classId?: string; sectionId?: string; records: { studentId: string; status: string; remarks?: string }[] }) {
    if (!body?.date || !Array.isArray(body.records) || !body.records.length) throw new BadRequestException('date and records[] are required');
    if (body.records.length > MAX_BULK) throw new BadRequestException(`records[] exceeds ${MAX_BULK}`);
    assertNoDangerousKeys(body);
    await this.assertTeacherClass(user, body.classId);
    const schoolId = this.schoolId(user);
    const date = validDate('date', body.date);
    if (body.classId) await this.inSchool(this.prisma.class, body.classId, schoolId, 'Class');
    if (body.sectionId) {
      const section = await this.inSchool(this.prisma.section, body.sectionId, schoolId, 'Section');
      if (body.classId && section.classId !== body.classId) throw new BadRequestException('Section does not belong to class');
    }
    const valid = ['PRESENT', 'ABSENT', 'LATE', 'LEAVE', 'HALF_DAY'];
    const seen = new Set<string>();
    for (const r of body.records) {
      if (!r || typeof r.studentId !== 'string' || !valid.includes(r.status)) throw new BadRequestException('Each record needs studentId and a valid status');
      if (seen.has(r.studentId)) throw new BadRequestException(`Duplicate attendance record for student ${r.studentId}`);
      seen.add(r.studentId);
    }
    // Pre-validate ALL students (same school, and same class/section when
    // given) before writing anything: no partial bulk, no cross-tenant IDs.
    const students = await this.prisma.student.findMany({
      where: { id: { in: [...seen] }, schoolId, deletedAt: null },
    });
    if (students.length !== seen.size) throw new BadRequestException('One or more students not found in this school');
    const byId = new Map(students.map((st) => [st.id, st]));
    for (const r of body.records) {
      const st = byId.get(r.studentId)!;
      if (body.classId && st.classId && st.classId !== body.classId) throw new BadRequestException(`Student ${r.studentId} is not in this class`);
      if (body.sectionId && st.sectionId && st.sectionId !== body.sectionId) throw new BadRequestException(`Student ${r.studentId} is not in this section`);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const r of body.records) {
        const student = byId.get(r.studentId)!;
        await tx.attendance.upsert({
          where: { studentId_date: { studentId: r.studentId, date } },
          create: { schoolId, studentId: r.studentId, classId: body.classId ?? student.classId, sectionId: body.sectionId ?? student.sectionId, date, status: r.status as never, remarks: clean(r.remarks, 500), markedById: user.id },
          update: { status: r.status as never, remarks: clean(r.remarks, 500), classId: body.classId ?? student.classId, sectionId: body.sectionId ?? student.sectionId, markedById: user.id, deletedAt: null },
        });
      }
    });
    return { success: true, saved: body.records.length, date: body.date };
  }

  async attendanceSummary(user: AuthUser, date?: string) {
    const schoolId = user.role === 'SUPER_ADMIN' ? undefined : user.schoolId ?? '__no_school__';
    const d = date ? validDate('date', date) : new Date();
    const rows = await this.prisma.attendance.groupBy({
      by: ['status'], where: { ...(schoolId ? { schoolId } : {}), date: d, deletedAt: null }, _count: { _all: true },
    });
    const summary: Record<string, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0, HALF_DAY: 0 };
    let total = 0;
    for (const r of rows) { summary[r.status] = r._count._all; total += r._count._all; }
    return { date: d.toISOString().slice(0, 10), total, ...summary, presentPercentage: total ? round2(((summary.PRESENT + summary.LATE) / total) * 100) : 0 };
  }

  // ---- Leave ----
  async decideLeave(user: AuthUser, id: string, approve: boolean, reason?: string) {
    const leave = await this.prisma.leaveRequest.findFirst({ where: { id, deletedAt: null } });
    if (!leave) throw new NotFoundException('Leave request not found');
    if (user.role !== 'SUPER_ADMIN' && leave.schoolId !== user.schoolId) throw new NotFoundException('Leave request not found');
    if (leave.userId === user.id && user.role !== 'SUPER_ADMIN') throw new ForbiddenException('You cannot decide your own leave request');
    return this.prisma.leaveRequest.update({
      where: { id },
      data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: user.id, rejectionReason: approve ? null : clean(reason) },
    });
  }

  // ---- Exams / marks / results ----
  async bulkMarks(user: AuthUser, examinationId: string, records: { studentId: string; subjectId: string; marksObtained: number; maxMarks?: number; isAbsent?: boolean; remarks?: string }[]) {
    if (!Array.isArray(records) || !records.length) throw new BadRequestException('records[] is required');
    if (records.length > MAX_BULK) throw new BadRequestException(`records[] exceeds ${MAX_BULK}`);
    assertNoDangerousKeys(records);
    const exam = await this.prisma.examination.findFirst({ where: { id: examinationId, deletedAt: null } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (user.role !== 'SUPER_ADMIN' && exam.schoolId !== user.schoolId) throw new NotFoundException('Examination not found');
    await this.assertTeacherClass(user, exam.classId);
    const seen = new Set<string>();
    for (const r of records) {
      if (!r || typeof r.studentId !== 'string' || typeof r.subjectId !== 'string') throw new BadRequestException('Each record needs studentId and subjectId');
      const key = `${r.studentId}:${r.subjectId}`;
      if (seen.has(key)) throw new BadRequestException(`Duplicate marks record for student ${r.studentId}`);
      seen.add(key);
      finiteNumber('marksObtained', r.marksObtained); // NaN must not slip past range checks
    }
    // Cross-tenant guard: every student and subject must be in the exam's school.
    const [students, subjects, schedules] = await Promise.all([
      this.prisma.student.findMany({ where: { id: { in: [...new Set(records.map((r) => r.studentId))] }, schoolId: exam.schoolId, deletedAt: null }, select: { id: true, classId: true } }),
      this.prisma.subject.findMany({ where: { id: { in: [...new Set(records.map((r) => r.subjectId))] }, schoolId: exam.schoolId, deletedAt: null }, select: { id: true } }),
      this.prisma.examSchedule.findMany({ where: { examinationId, deletedAt: null } }),
    ]);
    if (students.length !== new Set(records.map((r) => r.studentId)).size) throw new BadRequestException('One or more students not found in this school');
    if (subjects.length !== new Set(records.map((r) => r.subjectId)).size) throw new BadRequestException('One or more subjects not found in this school');
    if (exam.classId && students.some((st) => st.classId && st.classId !== exam.classId)) {
      throw new BadRequestException('One or more students are not in the examination class');
    }
    const scheduleBySubject = new Map(schedules.map((sc) => [sc.subjectId, sc]));
    const prepared = records.map((r) => {
      const schedule = scheduleBySubject.get(r.subjectId);
      // Schedule maxMarks is authoritative; a client-supplied maxMarks can
      // never inflate it. Without a schedule, bound it to a sane range.
      const maxMarks = schedule ? dec(schedule.maxMarks) : finiteNumber('maxMarks', r.maxMarks ?? 100);
      if (!(maxMarks > 0) || maxMarks > 1000) throw new BadRequestException('maxMarks out of range');
      const marksObtained = r.isAbsent ? 0 : finiteNumber('marksObtained', r.marksObtained);
      if (marksObtained < 0 || marksObtained > maxMarks) throw new BadRequestException(`marksObtained out of range for student ${r.studentId}`);
      return { ...r, marksObtained: round2(marksObtained), maxMarks };
    });
    await this.prisma.$transaction(async (tx) => {
      for (const r of prepared) {
        await tx.mark.upsert({
          where: { examinationId_studentId_subjectId: { examinationId, studentId: r.studentId, subjectId: r.subjectId } },
          create: { schoolId: exam.schoolId, examinationId, studentId: r.studentId, subjectId: r.subjectId, marksObtained: r.marksObtained, maxMarks: r.maxMarks, isAbsent: !!r.isAbsent, remarks: clean(r.remarks, 500) },
          update: { marksObtained: r.marksObtained, maxMarks: r.maxMarks, isAbsent: !!r.isAbsent, remarks: clean(r.remarks, 500), deletedAt: null },
        });
      }
    });
    return { success: true, saved: prepared.length };
  }

  async computeResults(user: AuthUser, examinationId: string) {
    const exam = await this.prisma.examination.findFirst({ where: { id: examinationId, deletedAt: null } });
    if (!exam) throw new NotFoundException('Examination not found');
    if (user.role !== 'SUPER_ADMIN' && exam.schoolId !== user.schoolId) throw new NotFoundException('Examination not found');
    await this.assertTeacherClass(user, exam.classId);
    const marks = await this.prisma.mark.findMany({ where: { examinationId, deletedAt: null } });
    if (!marks.length) throw new BadRequestException('No marks recorded for this examination');
    const computed = computeResults(marks.map((m) => ({ studentId: m.studentId, marksObtained: dec(m.marksObtained), maxMarks: dec(m.maxMarks) })));
    const results = [];
    for (const r of computed) {
      results.push(await this.prisma.result.upsert({
        where: { examinationId_studentId: { examinationId, studentId: r.studentId } },
        create: { schoolId: exam.schoolId, examinationId, studentId: r.studentId, totalMarks: r.totalMarks, maxTotalMarks: r.maxTotalMarks, percentage: r.percentage, grade: r.grade, rank: r.rank, status: r.status },
        update: { totalMarks: r.totalMarks, maxTotalMarks: r.maxTotalMarks, percentage: r.percentage, grade: r.grade, rank: r.rank, status: r.status, deletedAt: null },
      }));
    }
    await this.prisma.examination.update({ where: { id: examinationId }, data: { status: 'RESULTS_PUBLISHED' } }).catch(() => undefined);
    return { success: true, count: results.length, results };
  }

  async reportCard(user: AuthUser, studentId: string, examinationId?: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, deletedAt: null, ...(user.role !== 'SUPER_ADMIN' ? { schoolId: user.schoolId ?? '__no_school__' } : {}) },
      include: { class: true, section: true, school: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    // IDOR: student/parent may only see own/linked report cards.
    if (user.role === 'STUDENT' && student.userId !== user.id) throw new ForbiddenException('Not your report card');
    if (user.role === 'PARENT') {
      const parent = await this.prisma.parent.findUnique({ where: { userId: user.id } });
      const link = parent ? await this.prisma.parentStudent.findFirst({ where: { parentId: parent.id, studentId } }) : null;
      if (!link) throw new ForbiddenException('Not your child');
    }
    // Staff reach this route via me.read too; report cards require results.read.
    if (user.role !== 'STUDENT' && user.role !== 'PARENT' && !hasPermission(user, ['results.read'])) {
      throw new ForbiddenException('Missing permission: results.read');
    }
    const examWhere = examinationId ? { examinationId } : {};
    const [marks, results] = await Promise.all([
      this.prisma.mark.findMany({ where: { studentId, deletedAt: null, ...examWhere }, include: { subject: true, examination: true } }),
      this.prisma.result.findMany({ where: { studentId, deletedAt: null, ...examWhere }, include: { examination: true } }),
    ]);
    return { student, marks, results, result: results[0] ?? null };
  }

  // ---- Fees / invoices / payments ----
  async generateInvoice(user: AuthUser, body: { studentId: string; feeStructureId: string; dueDate?: string; discount?: number; tax?: number; allowDuplicate?: boolean }) {
    assertNoDangerousKeys(body ?? {});
    const schoolId = this.schoolId(user);
    // Client totals/subtotal are ignored entirely; only discount/tax inputs
    // are accepted and they are range-checked against server-side items.
    const discount = body?.discount === undefined ? 0 : moneyAmount('discount', body.discount, { allowZero: true });
    const tax = body?.tax === undefined ? 0 : moneyAmount('tax', body.tax, { allowZero: true });
    const [student, structure] = await Promise.all([
      this.prisma.student.findFirst({ where: { id: body.studentId, schoolId, deletedAt: null } }),
      this.prisma.feeStructure.findFirst({ where: { id: body.feeStructureId, schoolId, deletedAt: null }, include: { items: { where: { deletedAt: null } } } }),
    ]);
    if (!student) throw new NotFoundException('Student not found');
    if (!structure) throw new NotFoundException('Fee structure not found');
    if (!structure.items.length) throw new BadRequestException('Fee structure has no items');
    if (structure.items.some((i) => !(dec(i.amount) >= 0) || !Number.isFinite(dec(i.amount)))) {
      throw new BadRequestException('Fee structure contains an invalid item amount');
    }
    const items = structure.items.map((i) => ({ name: i.name, quantity: 1, unitAmount: dec(i.amount), amount: dec(i.amount) }));
    const totals = invoiceTotals(items, discount, tax);
    if (discount > totals.subtotal) throw new BadRequestException('discount must not exceed subtotal');
    if (tax > totals.subtotal) throw new BadRequestException('tax must not exceed subtotal');
    // Duplicate-generation guard: an open invoice for the same student +
    // fee structure means regeneration would double-bill. Explicit opt-in
    // (allowDuplicate) is required for a legitimate second invoice.
    if (!body.allowDuplicate) {
      const open = await this.prisma.invoice.findFirst({
        where: { schoolId, studentId: body.studentId, feeStructureId: body.feeStructureId, deletedAt: null, status: { in: ['UNPAID', 'PARTIALLY_PAID', 'OVERDUE', 'DRAFT'] } },
        select: { id: true, invoiceNumber: true },
      });
      if (open) throw new ConflictException(`Open invoice ${open.invoiceNumber} already exists for this student and fee structure`);
    }
    const count = await this.prisma.invoice.count({ where: { schoolId } });
    const invoiceNumber = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}-${randomBytes(2).toString('hex').toUpperCase()}`;
    return this.prisma.invoice.create({
      data: {
        schoolId, studentId: body.studentId, feeStructureId: body.feeStructureId, invoiceNumber,
        dueDate: body.dueDate ? validDate('dueDate', body.dueDate) : null,
        subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total,
        status: invoiceStatus(totals.total, 0) as never,
        items: { create: items.map((i) => ({ schoolId, name: i.name, quantity: i.quantity, unitAmount: i.unitAmount, amount: i.amount })) },
      },
      include: { items: true, student: true },
    });
  }

  /**
   * Idempotent payment: same idempotencyKey returns the original payment
   * without double-charging / double-crediting the invoice. Invoice status
   * and amountPaid are updated in the same transaction.
   */
  async createPayment(user: AuthUser, body: { invoiceId: string; amount: number; method?: string; idempotencyKey?: string; reference?: string; gateway?: string }) {
    assertNoDangerousKeys(body ?? {});
    if (!body?.invoiceId || typeof body.invoiceId !== 'string') throw new BadRequestException('invoiceId is required');
    const amount = moneyAmount('amount', body.amount); // >0, finite, 2dp, bounded
    const method = String(body.method || 'CASH').toUpperCase();
    if (!PAYMENT_METHODS.has(method)) throw new BadRequestException(`Invalid payment method: ${method}`);
    if (body.idempotencyKey !== undefined && (typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 128)) {
      throw new BadRequestException('idempotencyKey must be 8-128 characters');
    }
    if (body.idempotencyKey) {
      const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: { invoice: true } });
      if (existing) {
        if (user.role !== 'SUPER_ADMIN' && existing.schoolId !== user.schoolId) throw new NotFoundException('Payment not found');
        await this.assertCanPayInvoice(user, existing.invoice.studentId);
        // Key reuse with different parameters is a client bug / attack, not a replay.
        if (existing.invoiceId !== body.invoiceId || round2(dec(existing.amount)) !== amount) {
          throw new ConflictException('idempotencyKey already used with different payment parameters');
        }
        return { ...existing, idempotentReplay: true };
      }
    }
    const invoice = await this.prisma.invoice.findFirst({ where: { id: body.invoiceId, deletedAt: null } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    if (user.role !== 'SUPER_ADMIN' && invoice.schoolId !== user.schoolId) throw new NotFoundException('Invoice not found');
    if (['CANCELLED', 'REFUNDED'].includes(invoice.status)) throw new BadRequestException(`Invoice is ${invoice.status} and cannot be paid`);
    await this.assertCanPayInvoice(user, invoice.studentId);
    const outstanding = round2(dec(invoice.total) - dec(invoice.amountPaid));
    if (amount > outstanding + 0.001) throw new BadRequestException(`Amount exceeds outstanding balance ${outstanding}`);
    const adapter = this.paymentAdapters.forMethod(method, body.gateway);
    const charge = await adapter.charge({ amount, currency: 'INR', reference: body.reference || body.idempotencyKey || `pay-${Date.now()}` });
    try {
      // Serializable + re-read inside the tx: concurrent payments cannot
      // both pass the outstanding check and over-credit the invoice.
      return await this.prisma.$transaction(async (tx) => {
        const fresh = await tx.invoice.findFirst({ where: { id: invoice.id, deletedAt: null } });
        if (!fresh || ['CANCELLED', 'REFUNDED'].includes(fresh.status)) throw new BadRequestException('Invoice is no longer payable');
        if (amount > round2(dec(fresh.total) - dec(fresh.amountPaid)) + 0.001) {
          throw new BadRequestException('Amount exceeds outstanding balance');
        }
        const payment = await tx.payment.create({
          data: {
            schoolId: fresh.schoolId, invoiceId: fresh.id, studentId: fresh.studentId,
            amount, method: method as never, status: 'SUCCESS',
            reference: clean(body.reference, 200), idempotencyKey: body.idempotencyKey ?? null,
            gateway: charge.gateway, gatewayPaymentId: charge.gatewayPaymentId,
          },
        });
        const amountPaid = round2(dec(fresh.amountPaid) + amount);
        const updatedInvoice = await tx.invoice.update({
          where: { id: fresh.id },
          data: { amountPaid, status: invoiceStatus(dec(fresh.total), amountPaid, fresh.dueDate) as never },
        });
        return { ...payment, invoice: updatedInvoice, idempotentReplay: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (e) {
      // Concurrent duplicate idempotencyKey: unique constraint -> return original.
      if ((e as { code?: string })?.code === 'P2002' && body.idempotencyKey) {
        const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include: { invoice: true } });
        if (existing && existing.invoiceId === body.invoiceId && round2(dec(existing.amount)) === amount) {
          if (user.role !== 'SUPER_ADMIN' && existing.schoolId !== user.schoolId) throw new NotFoundException('Payment not found');
          await this.assertCanPayInvoice(user, existing.invoice.studentId);
          return { ...existing, idempotentReplay: true };
        }
        if (existing) throw new ConflictException('idempotencyKey already used with different payment parameters');
      }
      throw e;
    }
  }

  /** Parent/student may only pay invoices of linked children / themselves. */
  private async assertCanPayInvoice(user: AuthUser, studentId: string) {
    if (user.role === 'PARENT') {
      const parent = await this.prisma.parent.findUnique({ where: { userId: user.id } });
      const link = parent ? await this.prisma.parentStudent.findFirst({ where: { parentId: parent.id, studentId } }) : null;
      if (!link) throw new ForbiddenException('Invoice does not belong to your child');
    }
    if (user.role === 'STUDENT') {
      const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
      if (!student || student.id !== studentId) throw new ForbiddenException('Invoice does not belong to you');
    }
  }

  async refundPayment(user: AuthUser, paymentId: string, body: { amount: number; reason?: string }) {
    assertNoDangerousKeys(body ?? {});
    const amount = moneyAmount('amount', body?.amount);
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, deletedAt: null }, include: { invoice: true, refunds: { where: { deletedAt: null } } } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (user.role !== 'SUPER_ADMIN' && payment.schoolId !== user.schoolId) throw new NotFoundException('Payment not found');
    // Only settled money can be refunded.
    if (!['SUCCESS', 'PARTIALLY_REFUNDED'].includes(payment.status)) {
      throw new BadRequestException(`Payment with status ${payment.status} cannot be refunded`);
    }
    const alreadyRefunded = round2(payment.refunds.filter((r) => r.status === 'COMPLETED').reduce((sum, r) => sum + dec(r.amount), 0));
    if (amount > round2(dec(payment.amount) - alreadyRefunded) + 0.001) throw new BadRequestException('Refund exceeds refundable amount');
    return this.prisma.$transaction(async (tx) => {
      // Re-read inside a serializable tx so concurrent refunds cannot over-refund.
      const fresh = await tx.payment.findFirst({ where: { id: paymentId, deletedAt: null }, include: { invoice: true, refunds: { where: { deletedAt: null } } } });
      if (!fresh || !['SUCCESS', 'PARTIALLY_REFUNDED'].includes(fresh.status)) throw new BadRequestException('Payment cannot be refunded');
      const refundedSoFar = round2(fresh.refunds.filter((r) => r.status === 'COMPLETED').reduce((sum, r) => sum + dec(r.amount), 0));
      if (amount > round2(dec(fresh.amount) - refundedSoFar) + 0.001) throw new BadRequestException('Refund exceeds refundable amount');
      const refund = await tx.refund.create({
        data: { schoolId: fresh.schoolId, paymentId, invoiceId: fresh.invoiceId, amount, reason: clean(body.reason, 500), status: 'COMPLETED' },
      });
      const amountPaid = round2(Math.max(0, dec(fresh.invoice.amountPaid) - amount));
      await tx.invoice.update({
        where: { id: fresh.invoiceId },
        data: { amountPaid, status: invoiceStatus(dec(fresh.invoice.total), amountPaid, fresh.invoice.dueDate) as never },
      });
      const totalRefunded = round2(refundedSoFar + amount);
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: totalRefunded >= dec(fresh.amount) - 0.001 ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
      });
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---- Timetable ----
  async checkTimetableConflict(user: AuthUser, body: Record<string, unknown>) {
    assertNoDangerousKeys(body ?? {});
    const dayOfWeek = finiteNumber('dayOfWeek', body.dayOfWeek);
    const period = finiteNumber('period', body.period);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) throw new BadRequestException('dayOfWeek must be 0-6');
    if (!Number.isInteger(period) || period < 1 || period > 30) throw new BadRequestException('period must be 1-30');
    const schoolId = this.schoolId(user, body.schoolId as string);
    const existing = await this.prisma.timetableEntry.findMany({
      where: { schoolId, dayOfWeek: Number(body.dayOfWeek), period: Number(body.period), deletedAt: null },
    });
    const conflict = findTimetableConflict(
      {
        id: body.id as string, teacherId: body.teacherId as string, classId: body.classId as string,
        sectionId: body.sectionId as string, roomNumber: body.roomNumber as string,
        dayOfWeek: Number(body.dayOfWeek), period: Number(body.period),
      },
      existing,
    );
    return { conflict: !!conflict, conflictingEntry: conflict };
  }

  async createTimetableEntry(user: AuthUser, body: Record<string, unknown>) {
    const { conflict, conflictingEntry } = await this.checkTimetableConflict(user, body);
    if (conflict) throw new ConflictException({ message: 'Timetable conflict: teacher, class/section or room already booked for this period', conflictingEntry });
    const schoolId = this.schoolId(user, body.schoolId as string);
    if (!body.timetableId) throw new BadRequestException('timetableId is required');
    // Every referenced ID must belong to this school.
    await this.inSchool(this.prisma.timetable, body.timetableId, schoolId, 'Timetable');
    if (body.classId) await this.inSchool(this.prisma.class, body.classId, schoolId, 'Class');
    if (body.sectionId) {
      const section = await this.inSchool(this.prisma.section, body.sectionId, schoolId, 'Section');
      if (body.classId && section.classId !== body.classId) throw new BadRequestException('Section does not belong to class');
    }
    if (body.subjectId) await this.inSchool(this.prisma.subject, body.subjectId, schoolId, 'Subject');
    if (body.teacherId) await this.inSchool(this.prisma.teacher, body.teacherId, schoolId, 'Teacher');
    for (const f of ['startTime', 'endTime']) {
      if (body[f] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body[f]))) throw new BadRequestException(`${f} must be HH:MM`);
    }
    return this.prisma.timetableEntry.create({
      data: {
        schoolId, timetableId: String(body.timetableId),
        classId: (body.classId as string) ?? null, sectionId: (body.sectionId as string) ?? null,
        subjectId: (body.subjectId as string) ?? null, teacherId: (body.teacherId as string) ?? null,
        dayOfWeek: Number(body.dayOfWeek), period: Number(body.period),
        startTime: String(body.startTime ?? ''), endTime: String(body.endTime ?? ''),
        roomNumber: clean(body.roomNumber, 50),
      },
      include: { teacher: true },
    });
  }

  // ---- Assignments ----
  async submitAssignment(user: AuthUser, assignmentId: string, body: { studentId: string; content?: string; attachmentUrl?: string }) {
    const assignment = await this.prisma.assignment.findFirst({ where: { id: assignmentId, deletedAt: null } });
    if (!assignment) throw new NotFoundException('Assignment not found');
    if (user.role !== 'SUPER_ADMIN' && assignment.schoolId !== user.schoolId) throw new NotFoundException('Assignment not found');
    let studentId = body?.studentId;
    if (user.role === 'STUDENT') {
      const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
      if (!student) throw new ForbiddenException('No student profile linked to this user');
      studentId = student.id; // ignore client-supplied id (IDOR)
    } else if (user.role === 'PARENT') {
      const parent = await this.prisma.parent.findUnique({ where: { userId: user.id } });
      const link = parent && studentId
        ? await this.prisma.parentStudent.findFirst({ where: { parentId: parent.id, studentId } })
        : null;
      if (!link) throw new ForbiddenException('Student is not linked to your account');
    } else if (!['TEACHER', 'SUPER_ADMIN', 'PRINCIPAL', 'VICE_PRINCIPAL', 'SCHOOL_ADMIN'].includes(user.role)) {
      throw new ForbiddenException('Your role cannot submit assignments');
    }
    if (!studentId) throw new BadRequestException('studentId is required');
    await this.inSchool(this.prisma.student, studentId, assignment.schoolId, 'Student');
    if (body.attachmentUrl) assertSafeUrl('attachmentUrl', body.attachmentUrl);
    const late = assignment.dueDate ? new Date() > assignment.dueDate : false;
    return this.prisma.submission.upsert({
      where: { assignmentId_studentId: { assignmentId, studentId } },
      create: { schoolId: assignment.schoolId, assignmentId, studentId, content: clean(body.content), attachmentUrl: body.attachmentUrl ?? null, status: late ? 'LATE' : 'SUBMITTED' },
      update: { content: clean(body.content), attachmentUrl: body.attachmentUrl ?? null, status: late ? 'LATE' : 'SUBMITTED', submittedAt: new Date(), deletedAt: null },
    });
  }

  async gradeSubmission(user: AuthUser, submissionId: string, body: { marks: number; feedback?: string }) {
    const submission = await this.prisma.submission.findFirst({ where: { id: submissionId, deletedAt: null }, include: { assignment: true } });
    if (!submission) throw new NotFoundException('Submission not found');
    if (user.role !== 'SUPER_ADMIN' && submission.schoolId !== user.schoolId) throw new NotFoundException('Submission not found');
    await this.assertTeacherClass(user, submission.assignment.classId);
    const marks = finiteNumber('marks', body?.marks);
    if (marks < 0 || marks > dec(submission.assignment.maxMarks)) throw new BadRequestException('marks out of range');
    return this.prisma.submission.update({
      where: { id: submissionId },
      data: { marks: round2(marks), feedback: clean(body.feedback), status: 'GRADED', gradedAt: new Date() },
    });
  }

  // ---- Library ----
  async issueBook(user: AuthUser, body: { bookCopyId: string; studentId?: string; employeeId?: string; dueDate: string }) {
    assertNoDangerousKeys(body ?? {});
    if (!body?.bookCopyId || !body?.dueDate) throw new BadRequestException('bookCopyId and dueDate are required');
    if (!body.studentId && !body.employeeId) throw new BadRequestException('studentId or employeeId is required');
    if (body.studentId && body.employeeId) throw new BadRequestException('Provide only one of studentId / employeeId');
    const dueDate = validDate('dueDate', body.dueDate);
    if (dueDate.getTime() < Date.now() - 86400000) throw new BadRequestException('dueDate must not be in the past');
    const copy = await this.prisma.bookCopy.findFirst({ where: { id: body.bookCopyId, deletedAt: null } });
    if (!copy) throw new NotFoundException('Book copy not found');
    if (user.role !== 'SUPER_ADMIN' && copy.schoolId !== user.schoolId) throw new NotFoundException('Book copy not found');
    if (body.studentId) await this.inSchool(this.prisma.student, body.studentId, copy.schoolId, 'Student');
    if (body.employeeId) await this.inSchool(this.prisma.employee, body.employeeId, copy.schoolId, 'Employee');
    return this.prisma.$transaction(async (tx) => {
      // Atomic claim: only one concurrent issue can flip AVAILABLE -> ISSUED,
      // and an existing open issue blocks re-issue even if status was tampered.
      const open = await tx.bookIssue.findFirst({ where: { bookCopyId: copy.id, status: { in: ['ISSUED', 'OVERDUE'] }, deletedAt: null } });
      if (open) throw new ConflictException('Book copy is already issued');
      const claimed = await tx.bookCopy.updateMany({
        where: { id: copy.id, status: 'AVAILABLE', deletedAt: null }, data: { status: 'ISSUED' },
      });
      if (!claimed.count) throw new ConflictException(`Book copy is not available (status: ${copy.status})`);
      return tx.bookIssue.create({
        data: { schoolId: copy.schoolId, bookCopyId: copy.id, studentId: body.studentId ?? null, employeeId: body.employeeId ?? null, dueDate, status: 'ISSUED', fineAmount: 0 },
        include: { bookCopy: { include: { book: true } }, student: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async returnBook(user: AuthUser, issueId: string) {
    const issue = await this.prisma.bookIssue.findFirst({ where: { id: issueId, deletedAt: null } });
    if (!issue) throw new NotFoundException('Book issue not found');
    if (user.role !== 'SUPER_ADMIN' && issue.schoolId !== user.schoolId) throw new NotFoundException('Book issue not found');
    if (issue.status === 'RETURNED') throw new ConflictException('Book already returned');
    const returnedAt = new Date();
    const fine = libraryFine(issue.dueDate, returnedAt, Number(process.env.LIBRARY_FINE_PER_DAY || 5));
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.bookIssue.updateMany({
        where: { id: issueId, status: { not: 'RETURNED' }, deletedAt: null },
        data: { status: 'RETURNED', returnedAt, fineAmount: Math.max(0, fine) },
      });
      if (!claimed.count) throw new ConflictException('Book already returned');
      await tx.bookCopy.update({ where: { id: issue.bookCopyId }, data: { status: 'AVAILABLE' } });
      return tx.bookIssue.findUnique({ where: { id: issueId }, include: { bookCopy: { include: { book: true } }, student: true } });
    });
  }

  // ---- Transport ----
  async allocateTransport(user: AuthUser, body: { studentId: string; routeId: string; routeStopId?: string; startDate?: string }) {
    assertNoDangerousKeys(body ?? {});
    const schoolId = this.schoolId(user);
    const route = await this.prisma.route.findFirst({ where: { id: body.routeId, schoolId, deletedAt: null }, include: { vehicle: true } });
    if (!route) throw new NotFoundException('Route not found');
    await this.inSchool(this.prisma.student, body.studentId, schoolId, 'Student');
    if (body.routeStopId) {
      const stop = await this.inSchool(this.prisma.routeStop, body.routeStopId, schoolId, 'Route stop');
      if (stop.routeId !== route.id) throw new BadRequestException('Route stop does not belong to this route');
    }
    if (route.vehicle && route.vehicle.schoolId !== schoolId) throw new BadRequestException('Route vehicle belongs to another school');
    const capacity = Math.max(0, route.vehicle?.capacity ?? 40);
    const startDate = body.startDate ? validDate('startDate', body.startDate) : null;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.transportAllocation.findUnique({ where: { studentId_routeId: { studentId: body.studentId, routeId: body.routeId } } });
      const alreadyActive = !!existing && existing.status === 'ACTIVE' && !existing.deletedAt;
      if (!alreadyActive) {
        const active = await tx.transportAllocation.count({ where: { routeId: route.id, status: 'ACTIVE', deletedAt: null } });
        if (!hasCapacity(capacity, active)) throw new ConflictException(`Route vehicle capacity (${capacity}) reached`);
      }
      return tx.transportAllocation.upsert({
        where: { studentId_routeId: { studentId: body.studentId, routeId: body.routeId } },
        create: { schoolId, studentId: body.studentId, routeId: body.routeId, routeStopId: body.routeStopId ?? null, startDate, status: 'ACTIVE' },
        update: { routeStopId: body.routeStopId ?? null, status: 'ACTIVE', deletedAt: null },
        include: { student: true, route: true, routeStop: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---- Announcements ----
  async publishAnnouncement(user: AuthUser, id: string) {
    const announcement = await this.prisma.announcement.findFirst({ where: { id, deletedAt: null } });
    if (!announcement) throw new NotFoundException('Announcement not found');
    if (user.role !== 'SUPER_ADMIN' && announcement.schoolId !== user.schoolId) throw new NotFoundException('Announcement not found');
    const updated = await this.prisma.announcement.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    // Audience: ALL = every active user in school; otherwise role name or CLASS:<id> parents/students.
    let userIds: string[] = [];
    if (announcement.audience === 'ALL') {
      const users = await this.prisma.user.findMany({ where: { schoolId: announcement.schoolId, status: 'ACTIVE', deletedAt: null }, select: { id: true } });
      userIds = users.map((u) => u.id);
    } else if (announcement.classId) {
      const students = await this.prisma.student.findMany({ where: { classId: announcement.classId, schoolId: announcement.schoolId, deletedAt: null }, select: { userId: true, parents: { select: { parent: { select: { userId: true } } } } } });
      userIds = students.flatMap((s) => [s.userId, ...s.parents.map((p) => p.parent.userId)]).filter(Boolean) as string[];
    } else {
      const users = await this.prisma.user.findMany({
        where: { schoolId: announcement.schoolId, status: 'ACTIVE', deletedAt: null, role: { name: announcement.audience } },
        select: { id: true },
      });
      userIds = users.map((u) => u.id);
    }
    const notified = await this.notifications.notifyMany(userIds, {
      schoolId: announcement.schoolId, title: sanitizePlainText(announcement.title), body: sanitizePlainText(announcement.body), type: 'ANNOUNCEMENT', link: `/announcements/${id}`,
    });
    const dispatch = await this.queue.enqueue('announcement.dispatch', { announcementId: id, recipients: userIds.length });
    return { announcement: updated, notificationsCreated: notified, dispatch };
  }

  // ---- Certificates ----
  async issueCertificate(user: AuthUser, body: { studentId: string; type: string; templateId?: string; title?: string }) {
    const schoolId = this.schoolId(user);
    const student = await this.prisma.student.findFirst({ where: { id: body.studentId, schoolId, deletedAt: null } });
    if (!student) throw new NotFoundException('Student not found');
    let template = null;
    if (body.templateId) {
      template = await this.prisma.certificateTemplate.findFirst({ where: { id: body.templateId, schoolId, deletedAt: null } });
      if (!template) throw new NotFoundException('Certificate template not found');
    }
    const certificateNumber = `CERT-${new Date().getFullYear()}-${randomBytes(8).toString('hex').toUpperCase()}`;
    const type = clean(body.type, 100);
    if (!type) throw new BadRequestException('type is required');
    const bodyText = sanitizePlainText(template
      ? template.bodyTemplate.replace(/\{\{studentName\}\}/g, `${student.firstName} ${student.lastName}`).replace(/\{\{type\}\}/g, type)
      : `This is to certify that ${student.firstName} ${student.lastName} has been issued a ${type} certificate.`);
    return this.prisma.certificate.create({
      data: {
        schoolId, studentId: body.studentId, templateId: body.templateId ?? null, type,
        certificateNumber, title: clean(body.title, 200) ?? template?.name ?? type, body: bodyText, issuedById: user.id, status: 'ISSUED',
      },
      include: { student: true, template: true },
    });
  }

  async verifyCertificate(number: string) {
    // Public endpoint: return only minimal validity fields, never student PII.
    const cert = await this.prisma.certificate.findUnique({
      where: { certificateNumber: number },
      select: { certificateNumber: true, type: true, status: true, issuedAt: true, deletedAt: true },
    });
    if (!cert || cert.deletedAt) return { valid: false, certificateNumber: number };
    return {
      valid: cert.status === 'ISSUED', certificateNumber: cert.certificateNumber,
      type: cert.type, issuedAt: cert.issuedAt, status: cert.status,
    };
  }

  // ---- Payroll ----
  async generatePayroll(user: AuthUser, body: { month: number; year: number }) {
    const schoolId = this.schoolId(user);
    const month = Number(body.month); const year = Number(body.year);
    if (!Number.isInteger(month) || !Number.isInteger(year) || !(month >= 1 && month <= 12) || year < 2000 || year > 2100) throw new BadRequestException('Valid month and year are required');
    const [employees, teachers] = await Promise.all([
      this.prisma.employee.findMany({ where: { schoolId, deletedAt: null, status: 'ACTIVE' } }),
      this.prisma.teacher.findMany({ where: { schoolId, deletedAt: null, status: 'ACTIVE' } }),
    ]);
    const people = [
      ...employees.map((e) => ({ employeeId: e.id, teacherId: null as string | null, name: `${e.firstName} ${e.lastName}`, salary: Math.max(0, dec(e.salary) || 0) })),
      ...teachers.map((t) => ({ employeeId: null as string | null, teacherId: t.id, name: `${t.firstName} ${t.lastName}`, salary: Math.max(0, dec(t.salary) || 0) })),
    ];
    const payslips = people.map((p) => {
      const basic = round2(p.salary * 0.6);
      const allowances = round2(p.salary - basic);
      const deductions = round2(p.salary * 0.1); // PF/tax placeholder: 10%
      return { ...p, basicSalary: basic, allowances, deductions, grossPay: round2(p.salary), netPay: round2(p.salary - deductions) };
    });
    const totals = {
      totalGross: round2(payslips.reduce((s, p) => s + p.grossPay, 0)),
      totalDeductions: round2(payslips.reduce((s, p) => s + p.deductions, 0)),
      totalNet: round2(payslips.reduce((s, p) => s + p.netPay, 0)),
    };
    return this.prisma.$transaction(async (tx) => {
      const payroll = await tx.payroll.upsert({
        where: { schoolId_month_year: { schoolId, month, year } },
        create: { schoolId, month, year, status: 'GENERATED', generatedAt: new Date(), ...totals },
        update: { status: 'GENERATED', generatedAt: new Date(), ...totals, deletedAt: null },
      });
      await tx.payslip.deleteMany({ where: { payrollId: payroll.id } });
      for (const p of payslips) {
        await tx.payslip.create({
          data: {
            schoolId, payrollId: payroll.id, employeeId: p.employeeId, teacherId: p.teacherId,
            employeeName: p.name, basicSalary: p.basicSalary, allowances: p.allowances,
            deductions: p.deductions, grossPay: p.grossPay, netPay: p.netPay, status: 'GENERATED',
          },
        });
      }
      return tx.payroll.findUnique({ where: { id: payroll.id }, include: { payslips: true } });
    });
  }

  // ---- Dashboard & reports ----
  async dashboardStats(user: AuthUser) {
    const where = user.role === 'SUPER_ADMIN' ? {} : { schoolId: user.schoolId ?? '__no_school__' };
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const [students, teachers, employees, classes, parents, books, vehicles, pendingAdmissions, pendingLeave, invoices, payments, expenses, attendanceToday, announcements] = await Promise.all([
      this.prisma.student.count({ where: { ...where, deletedAt: null } }),
      this.prisma.teacher.count({ where: { ...where, deletedAt: null } }),
      this.prisma.employee.count({ where: { ...where, deletedAt: null } }),
      this.prisma.class.count({ where: { ...where, deletedAt: null } }),
      this.prisma.parent.count({ where: { ...where, deletedAt: null } }),
      this.prisma.book.count({ where: { ...where, deletedAt: null } }),
      this.prisma.vehicle.count({ where: { ...where, deletedAt: null } }),
      this.prisma.admission.count({ where: { ...where, deletedAt: null, status: { in: ['APPLIED', 'UNDER_REVIEW'] } } }),
      this.prisma.leaveRequest.count({ where: { ...where, deletedAt: null, status: 'PENDING' } }),
      this.prisma.invoice.aggregate({ where: { ...where, deletedAt: null }, _sum: { total: true, amountPaid: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { ...where, deletedAt: null, status: 'SUCCESS' }, _sum: { amount: true }, _count: true }),
      this.prisma.expense.aggregate({ where: { ...where, deletedAt: null }, _sum: { amount: true } }),
      this.prisma.attendance.groupBy({ by: ['status'], where: { ...where, date: today, deletedAt: null }, _count: { _all: true } }),
      this.prisma.announcement.count({ where: { ...where, deletedAt: null, status: 'PUBLISHED' } }),
    ]);
    const totalFees = dec(invoices._sum.total); const collected = dec(invoices._sum.amountPaid);
    // Parent/student dashboards must not expose school-wide finances.
    const hideFinance = user.role === 'PARENT' || user.role === 'STUDENT';
    return {
      students, teachers, employees, classes, parents, books, vehicles,
      pendingAdmissions: hideFinance ? 0 : pendingAdmissions,
      pendingLeaveRequests: hideFinance ? 0 : pendingLeave, publishedAnnouncements: announcements,
      fees: hideFinance
        ? { totalInvoiced: 0, collected: 0, outstanding: 0, invoiceCount: 0, paymentCount: 0, paymentsTotal: 0 }
        : { totalInvoiced: round2(totalFees), collected: round2(collected), outstanding: round2(totalFees - collected), invoiceCount: invoices._count, paymentCount: payments._count, paymentsTotal: round2(dec(payments._sum.amount)) },
      expensesTotal: hideFinance ? 0 : round2(dec(expenses._sum.amount)),
      attendanceToday: Object.fromEntries(attendanceToday.map((a) => [a.status, a._count._all])),
    };
  }

  async report(user: AuthUser, type: string, format = 'json'): Promise<{ contentType: string; body: string | unknown }> {
    const where = user.role === 'SUPER_ADMIN' ? {} : { schoolId: user.schoolId ?? '__no_school__' };
    let rows: Record<string, unknown>[] = [];
    switch (type) {
      case 'students': {
        const data = await this.prisma.student.findMany({ where: { ...where, deletedAt: null }, include: { class: true, section: true }, take: 5000 });
        rows = data.map((s) => ({ admissionNumber: s.admissionNumber, name: `${s.firstName} ${s.lastName}`, class: s.class?.name ?? '', section: s.section?.name ?? '', rollNumber: s.rollNumber ?? '', status: s.status, email: s.email ?? '', phone: s.phone ?? '' }));
        break;
      }
      case 'attendance': {
        const data = await this.prisma.attendance.findMany({ where: { ...where, deletedAt: null }, include: { student: true }, take: 5000, orderBy: { date: 'desc' } });
        rows = data.map((a) => ({ date: a.date.toISOString().slice(0, 10), student: `${a.student.firstName} ${a.student.lastName}`, status: a.status, remarks: a.remarks ?? '' }));
        break;
      }
      case 'fees': {
        const data = await this.prisma.invoice.findMany({ where: { ...where, deletedAt: null }, include: { student: true }, take: 5000 });
        rows = data.map((i) => ({ invoiceNumber: i.invoiceNumber, student: `${i.student.firstName} ${i.student.lastName}`, total: dec(i.total), amountPaid: dec(i.amountPaid), outstanding: round2(dec(i.total) - dec(i.amountPaid)), status: i.status, dueDate: i.dueDate?.toISOString().slice(0, 10) ?? '' }));
        break;
      }
      case 'expenses': {
        const data = await this.prisma.expense.findMany({ where: { ...where, deletedAt: null }, take: 5000, orderBy: { date: 'desc' } });
        rows = data.map((e) => ({ date: e.date.toISOString().slice(0, 10), category: e.category, title: e.title, amount: dec(e.amount), vendor: e.vendor ?? '', status: e.status }));
        break;
      }
      case 'payroll': {
        const data = await this.prisma.payslip.findMany({ where: { ...where, deletedAt: null }, include: { payroll: true }, take: 5000 });
        rows = data.map((p) => ({ month: p.payroll.month, year: p.payroll.year, employee: p.employeeName ?? '', grossPay: dec(p.grossPay), deductions: dec(p.deductions), netPay: dec(p.netPay), status: p.status }));
        break;
      }
      case 'transport': {
        const data = await this.prisma.transportAllocation.findMany({ where: { ...where, deletedAt: null }, include: { student: true, route: true, routeStop: true }, take: 5000 });
        rows = data.map((t) => ({ student: `${t.student.firstName} ${t.student.lastName}`, route: t.route.name, stop: t.routeStop?.name ?? '', status: t.status }));
        break;
      }
      case 'staff': {
        const [teachers, employees] = await Promise.all([
          this.prisma.teacher.findMany({ where: { ...where, deletedAt: null }, include: { department: true } }),
          this.prisma.employee.findMany({ where: { ...where, deletedAt: null }, include: { department: true } }),
        ]);
        rows = [
          ...teachers.map((t) => ({ type: 'TEACHER', code: t.employeeCode ?? '', name: `${t.firstName} ${t.lastName}`, department: t.department?.name ?? '', designation: t.specialization ?? '', salary: Math.max(0, dec(t.salary) || 0), status: t.status })),
          ...employees.map((e) => ({ type: 'EMPLOYEE', code: e.employeeCode ?? '', name: `${e.firstName} ${e.lastName}`, department: e.department?.name ?? '', designation: e.designation ?? '', salary: Math.max(0, dec(e.salary) || 0), status: e.status })),
        ];
        break;
      }
      case 'examinations': {
        const data = await this.prisma.result.findMany({ where: { ...where, deletedAt: null }, include: { student: true, examination: true }, take: 5000 });
        rows = data.map((r) => ({ examination: r.examination.name, student: `${r.student.firstName} ${r.student.lastName}`, totalMarks: dec(r.totalMarks), percentage: dec(r.percentage), grade: r.grade ?? '', rank: r.rank ?? '', status: r.status }));
        break;
      }
      case 'library': {
        const data = await this.prisma.bookIssue.findMany({ where: { ...where, deletedAt: null }, include: { bookCopy: { include: { book: true } }, student: true }, take: 5000 });
        rows = data.map((b) => ({ book: b.bookCopy.book.title, barcode: b.bookCopy.barcode, student: b.student ? `${b.student.firstName} ${b.student.lastName}` : '', issuedAt: b.issuedAt.toISOString().slice(0, 10), dueDate: b.dueDate.toISOString().slice(0, 10), returnedAt: b.returnedAt?.toISOString().slice(0, 10) ?? '', status: b.status, fineAmount: dec(b.fineAmount) }));
        break;
      }
      default:
        throw new NotFoundException(`Unknown report type: ${type}. Valid: students, attendance, fees, expenses, payroll, transport, staff, examinations, library`);
    }
    if (format === 'csv') return { contentType: 'text/csv', body: toCsv(rows) };
    return { contentType: 'application/json', body: { type, count: rows.length, data: rows } };
  }
}
