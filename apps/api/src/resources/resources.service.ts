import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { basename, join } from 'path';
import { unlink } from 'fs/promises';
import { PrismaService } from '../prisma/prisma.service';
import { RESOURCE_REGISTRY, ResourceDef } from './resource.registry';
import { AuthUser } from '../common/decorators';
import { hasPermission } from '../common/guards/permissions.guard';
import { invoiceStatus, invoiceTotals, parsePagination, paged, round2 } from '../common/utils/domain';
import { hashPassword, isAcceptablePassword } from '../common/utils/password';
import { assertNoDangerousKeys, assertSafeUrl, isScalar, resolveWithinDir, sanitizePlainText } from '../common/utils/security';

const NUMERIC = new Set(['level','capacity','periodsPerWeek','dayOfWeek','period','maxMarks','passingMarks','marksObtained','totalMarks','maxTotalMarks','percentage','rank','amount','subtotal','discount','tax','total','amountPaid','month','year','basicSalary','allowances','deductions','grossPay','netPay','quantity','unitAmount','price','totalCopies','fineAmount','distanceKm','monthlyFee','purchasePrice','reorderLevel','unitPrice','sizeBytes','sequence','minPercentage','maxPercentage','gradePoint','salary','totalGross','totalDeductions','totalNet','marks']);
const BOOLEAN = new Set(['isActive','isCurrent','isPrimary','isOptional','isRead','isAbsent','isSystem','mustChangePassword']);
const DATE_FIELDS = new Set(['startDate','endDate','dateOfBirth','joiningDate','admissionDate','enrolledAt','date','checkIn','checkOut','dueDate','issueDate','paidAt','generatedAt','submittedAt','gradedAt','publishedAt','expiresAt','issuedAt','returnedAt','licenseExpiry','insuranceExpiry','purchaseDate','appliedAt','followUpDate','checkInAt','checkOutAt','startAt','endAt','readAt']);
/** Numeric fields that may never be negative (money, marks, counts...). */
const NON_NEGATIVE = new Set([...NUMERIC].filter((f) => f !== 'level'));
const INTEGER = new Set(['level','capacity','periodsPerWeek','dayOfWeek','period','rank','month','year','quantity','totalCopies','sizeBytes','sequence','reorderLevel']);
const URL_FIELDS = new Set(['logoUrl','website','avatarUrl','photoUrl','attachmentUrl','url','link']);
const MAX_STRING = 20000;

/**
 * Fields the client may never set through generic CRUD because a workflow
 * owns them (payment/refund/issue/certificate/document/audit integrity).
 * They are stripped, not trusted — e.g. PATCH payments/:id {amount:1,
 * status:'SUCCESS'} cannot rewrite a settled payment.
 */
const SERVER_OWNED: Record<string, string[]> = {
  payments: ['amount','status','invoiceId','studentId','idempotencyKey','gateway','gatewayPaymentId','paidAt'],
  refunds: ['amount','status','paymentId','invoiceId'],
  'book-issues': ['status','fineAmount','returnedAt','bookCopyId','studentId','employeeId','issuedAt'],
  certificates: ['certificateNumber','issuedById','studentId'],
  documents: ['fileName','mimeType','sizeBytes','storageKey','url','uploadedById'],
  results: ['totalMarks','maxTotalMarks','percentage','grade','rank','status','studentId','examinationId'],
  payrolls: ['totalGross','totalDeductions','totalNet','generatedAt'],
  'transport-allocations': ['studentId','routeId','status'],
  invoices: ['amountPaid'], // only the payments workflow credits an invoice
  announcements: ['createdById'],
  events: ['createdById'],
  'stock-movements': ['createdById'],
  // Approval/actor fields are set by the deciding workflow, never the client.
  'leave-requests': ['approvedById', 'rejectionReason'],
  admissions: ['reviewedById'],
  expenses: ['approvedById'],
  attendance: ['markedById'],
  // Privilege fields on users are handled explicitly in create/update below;
  // passwordHash/tokenVersion/lockout counters are never client-writable
  // (they are not in the registry field list, and sanitize() only copies
  // registry fields).
};
/** Generic creation would bypass the owning workflow entirely. */
const WORKFLOW_ONLY_CREATE: Record<string, string> = {
  payments: 'Use POST /payments to record a payment',
  refunds: 'Use POST /payments/:id/refund to refund a payment',
  'book-issues': 'Use POST /book-issues/issue to issue a book',
  certificates: 'Use POST /certificates/issue to issue a certificate',
  documents: 'Use POST /documents/upload to upload a document',
  results: 'Use POST /examinations/:id/compute-results',
  payrolls: 'Use POST /payrolls/generate',
  'audit-logs': 'Audit logs are system-generated and read-only',
};

/** FK field -> Prisma delegate, for cross-tenant reference checks. */
const FK_DELEGATE: Record<string, string> = {
  schoolId: 'school', academicYearId: 'academicYear', termId: 'term', roleId: 'role',
  userId: 'user', classId: 'class', sectionId: 'section', studentId: 'student',
  parentId: 'parent', teacherId: 'teacher', employeeId: 'employee', departmentId: 'department',
  subjectId: 'subject', timetableId: 'timetable', examinationId: 'examination',
  feeStructureId: 'feeStructure', invoiceId: 'invoice', paymentId: 'payment',
  assignmentId: 'assignment', bookId: 'book', bookCopyId: 'bookCopy', vehicleId: 'vehicle',
  driverId: 'driver', routeId: 'route', routeStopId: 'routeStop', supplierId: 'supplier',
  inventoryItemId: 'inventoryItem', templateId: 'certificateTemplate', payrollId: 'payroll',
  enquiryId: 'enquiry', headEmployeeId: 'employee', classTeacherId: 'teacher',
  createdById: 'user', approvedById: 'user', uploadedById: 'user', markedById: 'user',
  reviewedById: 'user', issuedById: 'user', assignedToId: 'user',
};

export function coerceValue(field: string, value: unknown): unknown {
  if (value === '' || value === undefined) return undefined;
  if (value === null) return null;
  // Operator injection guard: nested objects/arrays (e.g. ?status[not]=x or
  // {firstName:{contains:'a'}}) must never reach Prisma's where/data.
  if (!isScalar(value)) throw new BadRequestException(`Invalid value for ${field}`);
  if (BOOLEAN.has(field)) {
    if (typeof value === 'boolean') return value;
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new BadRequestException(`${field} must be a boolean`);
  }
  if (NUMERIC.has(field)) {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) throw new BadRequestException(`${field} must be a finite number`);
    if (NON_NEGATIVE.has(field) && n < 0) throw new BadRequestException(`${field} must not be negative`);
    if (n > 100_000_000) throw new BadRequestException(`${field} is unreasonably large`);
    if (INTEGER.has(field) && !Number.isInteger(n)) throw new BadRequestException(`${field} must be an integer`);
    return n;
  }
  if (DATE_FIELDS.has(field)) {
    const d = new Date(String(value));
    if (Number.isNaN(d.getTime())) throw new BadRequestException(`${field} must be a valid date`);
    return d;
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING) throw new BadRequestException(`${field} is too long`);
    if (URL_FIELDS.has(field)) assertSafeUrl(field, value);
    // Plain-text policy (see security.ts): strip markup on save so stored
    // names/announcements/certificates can never become stored XSS.
    return sanitizePlainText(value);
  }
  return value;
}

@Injectable()
export class ResourcesService {
  constructor(private readonly prisma: PrismaService) {}

  private def(resource: string): ResourceDef {
    const d = RESOURCE_REGISTRY[resource];
    if (!d) throw new NotFoundException(`Unknown resource: ${resource}`);
    return d;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private delegate(resource: string): any {
    return (this.prisma as unknown as Record<string, unknown>)[this.def(resource).delegate];
  }
  assertPermission(user: AuthUser, resource: string, action: string) {
    this.def(resource);
    if (!hasPermission(user, [`${resource}.${action}`])) {
      throw new ForbiddenException(`Missing permission: ${resource}.${action}`);
    }
  }
  private scopeWhere(user: AuthUser, d: ResourceDef): Record<string, unknown> {
    const where: Record<string, unknown> = {};
    if (d.softDelete) where.deletedAt = null;
    if (d.schoolScoped && user.role !== 'SUPER_ADMIN') {
      // Fail closed: a non-super-admin without a school sees nothing, not
      // every school's rows.
      where.schoolId = user.schoolId ?? '__no_school__';
    }
    return where;
  }

  /** Roles that may manage other users' notifications / system resources. */
  private static readonly ADMIN_ROLES = new Set(['SUPER_ADMIN', 'PRINCIPAL', 'VICE_PRINCIPAL', 'SCHOOL_ADMIN']);

  private async linkedStudents(user: AuthUser): Promise<{ ids: string[]; classIds: string[] }> {
    let ids: string[] = [];
    if (user.role === 'STUDENT') {
      const s = await this.prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
      ids = s ? [s.id] : [];
    } else if (user.role === 'PARENT') {
      const p = await this.prisma.parent.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (p) {
        const links = await this.prisma.parentStudent.findMany({ where: { parentId: p.id }, select: { studentId: true } });
        ids = links.map((l) => l.studentId);
      }
    }
    if (!ids.length) return { ids, classIds: [] };
    const students = await this.prisma.student.findMany({
      where: { id: { in: ids }, deletedAt: null }, select: { classId: true },
    });
    return { ids, classIds: [...new Set(students.map((s) => s.classId).filter(Boolean))] as string[] };
  }

  /**
   * Row-level IDOR scoping beyond school tenancy. Parent/student accounts may
   * only reach rows belonging to themselves / their linked children, even
   * where the permission matrix grants a generic read (results, invoices,
   * payments, leave-requests, homework, announcements, ...). Non-admin staff
   * may only reach their own notifications.
   */
  private async ownScopeWhere(user: AuthUser, resource: string, d: ResourceDef): Promise<Record<string, unknown> | null> {
    if (resource === 'notifications' && !ResourcesService.ADMIN_ROLES.has(user.role)) {
      return { userId: user.id };
    }
    if (user.role !== 'PARENT' && user.role !== 'STUDENT') return null;
    const { ids, classIds } = await this.linkedStudents(user);
    if (resource === 'leave-requests') {
      return { OR: [{ userId: user.id }, { studentId: { in: ids } }] };
    }
    if (resource === 'announcements') {
      return {
        status: 'PUBLISHED',
        OR: [{ audience: 'ALL' }, { audience: user.role }, ...(classIds.length ? [{ classId: { in: classIds } }] : [])],
      };
    }
    if (['homework', 'assignments', 'timetables', 'timetable-entries'].includes(resource)) {
      return { classId: { in: classIds } };
    }
    if (d.fields.includes('studentId')) return { studentId: { in: ids } };
    return null;
  }

  /** System resources: only SUPER_ADMIN may mutate, whatever the matrix says. */
  private assertSystemMutation(user: AuthUser, resource: string) {
    if (['roles', 'permissions', 'schools'].includes(resource) && user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException(`Only SUPER_ADMIN may modify ${resource}`);
    }
  }
  private sanitize(resource: string, d: ResourceDef, body: Record<string, unknown>): Record<string, unknown> {
    assertNoDangerousKeys(body);
    const owned = new Set(SERVER_OWNED[resource] ?? []);
    const out: Record<string, unknown> = {};
    for (const field of d.fields) {
      if (owned.has(field)) continue;
      if (field in body) {
        const v = coerceValue(field, body[field]);
        if (v !== undefined) out[field] = v;
      }
    }
    this.validateConsistency(resource, out);
    return out;
  }

  /** Cross-field money/marks rules; totals are recomputed server-side. */
  private validateConsistency(resource: string, data: Record<string, unknown>) {
    const STATUS_ENUMS: Record<string, string[]> = {
      invoices: ['DRAFT','UNPAID','PARTIALLY_PAID','PAID','OVERDUE','CANCELLED','REFUNDED'],
      payments: ['PENDING','SUCCESS','FAILED','REFUNDED','PARTIALLY_REFUNDED'],
      attendance: ['PRESENT','ABSENT','LATE','LEAVE','HALF_DAY'],
      'staff-attendance': ['PRESENT','ABSENT','LATE','LEAVE','HALF_DAY'],
      announcements: ['DRAFT','PUBLISHED','ARCHIVED'],
      'book-issues': ['ISSUED','RETURNED','OVERDUE','LOST'],
      submissions: ['SUBMITTED','GRADED','LATE'],
      certificates: ['ISSUED','REVOKED'],
      payrolls: ['DRAFT','GENERATED','PAID'],
      'leave-requests': ['PENDING','APPROVED','REJECTED','CANCELLED'],
      admissions: ['ENQUIRY','APPLIED','UNDER_REVIEW','APPROVED','REJECTED','ENROLLED','WAITLISTED'],
    };
    if (data.status !== undefined && STATUS_ENUMS[resource] && !STATUS_ENUMS[resource].includes(String(data.status))) {
      throw new BadRequestException(`Invalid status for ${resource}: ${String(data.status)}`);
    }
    const num = (f: string) => { const n = data[f] === undefined || data[f] === null ? NaN : Number(data[f]); return Number.isFinite(n) ? n : undefined; }; // handles Prisma Decimal
    if (num('marksObtained') !== undefined && num('maxMarks') !== undefined && num('marksObtained')! > num('maxMarks')!) {
      throw new BadRequestException('marksObtained must not exceed maxMarks');
    }
    if (num('maxMarks') !== undefined && num('maxMarks')! <= 0) throw new BadRequestException('maxMarks must be positive');
    if (num('passingMarks') !== undefined && num('maxMarks') !== undefined && num('passingMarks')! > num('maxMarks')!) {
      throw new BadRequestException('passingMarks must not exceed maxMarks');
    }
    for (const f of ['percentage', 'minPercentage', 'maxPercentage']) {
      if (num(f) !== undefined && num(f)! > 100) throw new BadRequestException(`${f} must be between 0 and 100`);
    }
    if (num('dayOfWeek') !== undefined && (num('dayOfWeek')! < 0 || num('dayOfWeek')! > 6)) throw new BadRequestException('dayOfWeek must be 0-6');
    if (num('period') !== undefined && (num('period')! < 1 || num('period')! > 30)) throw new BadRequestException('period must be 1-30');
    if (num('month') !== undefined && (num('month')! < 1 || num('month')! > 12)) throw new BadRequestException('month must be 1-12');
    if (num('year') !== undefined && (num('year')! < 2000 || num('year')! > 2100)) throw new BadRequestException('year is out of range');
    if (resource === 'invoices') {
      // Client totals are never trusted: recompute from subtotal/discount/tax.
      if (num('subtotal') !== undefined || num('discount') !== undefined || num('tax') !== undefined || num('total') !== undefined) {
        const subtotal = num('subtotal') ?? num('total') ?? 0;
        if ((num('discount') ?? 0) > subtotal) throw new BadRequestException('discount must not exceed subtotal');
        const totals = invoiceTotals([{ amount: subtotal }], num('discount') ?? 0, num('tax') ?? 0);
        data.subtotal = totals.subtotal; data.discount = totals.discount;
        data.tax = totals.tax; data.total = totals.total;
      }
      if (num('amountPaid') !== undefined && num('total') !== undefined && num('amountPaid')! > num('total')! + 0.001) {
        throw new BadRequestException('amountPaid must not exceed total');
      }
      if (num('total') !== undefined && data.status !== 'CANCELLED' && data.status !== 'DRAFT') {
        data.status = invoiceStatus(num('total')!, num('amountPaid') ?? 0, (data.dueDate as Date) ?? null);
      }
    }
    if (resource === 'invoice-items' && num('unitAmount') !== undefined) {
      data.amount = round2((num('quantity') ?? 1) * num('unitAmount')!); // recomputed, not client-supplied
    }
    if (resource === 'payslips' && num('grossPay') !== undefined) {
      if ((num('deductions') ?? 0) > num('grossPay')!) throw new BadRequestException('deductions must not exceed grossPay');
      data.netPay = round2(num('grossPay')! - (num('deductions') ?? 0));
    }
  }

  /**
   * Every referenced ID (studentId/classId/...) must exist and belong to the
   * same school as the record being written — no cross-tenant ID injection.
   */
  private async validateReferences(data: Record<string, unknown>, schoolId: unknown, actor?: AuthUser) {
    for (const [field, value] of Object.entries(data)) {
      const delegateName = FK_DELEGATE[field];
      if (!delegateName || value === null || value === undefined || field === 'schoolId') continue;
      if (typeof value !== 'string' || !value) throw new BadRequestException(`${field} must be an id string`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const delegate = (this.prisma as unknown as Record<string, any>)[delegateName];
      if (!delegate?.findFirst) continue;
      const row = await delegate.findFirst({ where: { id: value } }).catch(() => null);
      if (!row || row.deletedAt) throw new BadRequestException(`Related record not found: ${field}`);
      if (schoolId && row.schoolId && row.schoolId !== schoolId) {
        throw new BadRequestException(`Related record belongs to another school: ${field}`);
      }
      // Linking a student/parent/teacher profile to a SUPER_ADMIN account
      // (schoolId=null, so the check above passes) is never legitimate for
      // non-super-admins.
      if (delegateName === 'user' && actor && actor.role !== 'SUPER_ADMIN' && row.roleId) {
        const role = await this.prisma.role.findFirst({ where: { id: row.roleId } }).catch(() => null);
        if (role?.name === 'SUPER_ADMIN') throw new ForbiddenException('Cannot link a profile to a SUPER_ADMIN user');
      }
    }
  }

  private stripSensitive(resource: string, row: unknown): unknown {
    if (row && typeof row === 'object') {
      if (resource === 'users') {
        const { passwordHash: _pw, tokenVersion: _tv, failedLoginAttempts: _fla, lockedUntil: _lu, ...rest } = row as Record<string, unknown>;
        return rest;
      }
      if (resource === 'documents') {
        // Never leak the on-disk path; downloads go through the authorized
        // download endpoint, not a public static URL.
        const { storageKey: _sk, ...rest } = row as Record<string, unknown>;
        return { ...rest, url: `/api/v1/documents/${String(rest.id)}/download` };
      }
    }
    return row;
  }

  async list(user: AuthUser, resource: string, query: Record<string, unknown>) {
    this.assertPermission(user, resource, 'read');
    const d = this.def(resource);
    assertNoDangerousKeys(query ?? {});
    const { page, pageSize, skip, take, sortBy, sortDir } = parsePagination(query ?? {});
    const where: Record<string, unknown> = {};
    for (const field of d.fields) {
      if (query[field] !== undefined && field !== 'schoolId') {
        // coerceValue rejects nested operator objects ({not:...} etc.).
        const v = coerceValue(field, query[field]);
        if (v !== undefined) where[field] = v;
      }
    }
    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 200) : '';
    if (search && d.searchFields.length) {
      where.OR = d.searchFields.map((field) => ({ [field]: { contains: search, mode: 'insensitive' } }));
    }
    // Tenancy + own-row scoping applied LAST so client filters (e.g.
    // ?userId=<victim> on notifications, ?studentId=<other child>) can never
    // overwrite them.
    Object.assign(where, this.scopeWhere(user, d));
    if (query.schoolId && user.role === 'SUPER_ADMIN' && d.schoolScoped) {
      if (typeof query.schoolId !== 'string') throw new BadRequestException('Invalid schoolId');
      where.schoolId = query.schoolId;
    }
    const own = await this.ownScopeWhere(user, resource, d);
    if (own) where.AND = [own];
    // Sort field whitelist: only real columns of this resource.
    const orderField = [...d.fields, 'createdAt', 'updatedAt', 'id'].includes(sortBy) ? sortBy : 'createdAt';
    const delegate = this.delegate(resource);
    const [rows, total] = await Promise.all([
      delegate.findMany({ where, skip, take, orderBy: { [orderField]: sortDir }, ...(d.include ? { include: d.include } : {}) }),
      delegate.count({ where }),
    ]);
    return paged((rows as unknown[]).map((r) => this.stripSensitive(resource, r)), total, page, pageSize);
  }

  /** Fetch one row under tenancy + own-row scoping (404, never 403-leak). */
  private async fetchScoped(user: AuthUser, resource: string, id: string) {
    const d = this.def(resource);
    const own = await this.ownScopeWhere(user, resource, d);
    const row = await this.delegate(resource).findFirst({
      where: { id, ...this.scopeWhere(user, d), ...(own ? { AND: [own] } : {}) },
      ...(d.include ? { include: d.include } : {}),
    });
    if (!row) throw new NotFoundException(`${resource} record not found`);
    return row;
  }

  async get(user: AuthUser, resource: string, id: string) {
    this.assertPermission(user, resource, 'read');
    return this.stripSensitive(resource, await this.fetchScoped(user, resource, id));
  }

  async create(user: AuthUser, resource: string, body: Record<string, unknown>) {
    this.assertPermission(user, resource, 'create');
    this.assertSystemMutation(user, resource);
    const d = this.def(resource);
    if (WORKFLOW_ONLY_CREATE[resource]) throw new BadRequestException(WORKFLOW_ONLY_CREATE[resource]);
    const data = this.sanitize(resource, d, body ?? {});
    if (d.schoolScoped && user.role !== 'SUPER_ADMIN') {
      if (!user.schoolId) throw new ForbiddenException('User is not linked to a school');
      data.schoolId = user.schoolId; // client schoolId is never trusted
    } else if (d.schoolScoped && !data.schoolId) {
      if (user.schoolId) data.schoolId = user.schoolId;
      else { const school = await this.prisma.school.findFirst({ orderBy: { createdAt: 'asc' } }); if (school) data.schoolId = school.id; }
    }
    if (resource === 'roles') data.isSystem = false; // only seed creates system roles
    let temporaryPassword: string | undefined;
    if (resource === 'users') {
      await this.assertAssignableRole(user, data.roleId);
      // New accounts always start with a forced password change; the client
      // cannot opt out via mustChangePassword=false.
      data.mustChangePassword = true;
      if (data.status !== undefined && !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(String(data.status))) {
        throw new BadRequestException('Invalid user status');
      }
      if (typeof body?.password === 'string' && body.password) {
        if (!isAcceptablePassword(body.password)) throw new BadRequestException('Password must be 8-72 characters');
        data.passwordHash = await hashPassword(body.password);
      } else {
        // No known default password: generate one and return it once.
        temporaryPassword = randomBytes(12).toString('base64url') + 'A1!';
        data.passwordHash = await hashPassword(temporaryPassword);
      }
      if (typeof data.email === 'string') data.email = data.email.toLowerCase().trim();
    }
    if (resource === 'leave-requests') {
      data.status = 'PENDING'; // approval only via the decide workflow
      if (user.role === 'PARENT' || user.role === 'STUDENT') {
        data.userId = user.id;
        const { ids } = await this.linkedStudents(user);
        if (data.studentId && !ids.includes(String(data.studentId))) {
          throw new ForbiddenException('Student is not linked to your account');
        }
        if (!data.studentId) data.studentId = ids[0] ?? null;
      }
    }
    if (resource === 'submissions' && user.role === 'STUDENT') {
      const { ids } = await this.linkedStudents(user);
      if (!ids.length) throw new ForbiddenException('No student profile linked to this user');
      data.studentId = ids[0]; // ignore client-supplied studentId
      delete data.marks; delete data.feedback; delete data.gradedAt;
      data.status = 'SUBMITTED';
    }
    if (resource === 'notifications' && !ResourcesService.ADMIN_ROLES.has(user.role)) {
      data.userId = user.id; // non-admins cannot notify/phish other users
    }
    if (resource === 'attendance') data.markedById = user.id;
    await this.validateReferences(data, data.schoolId ?? user.schoolId, user);
    if (resource === 'announcements' || resource === 'events' || resource === 'stock-movements') data.createdById = user.id;
    if (resource === 'invoices' && !data.invoiceNumber) {
      data.invoiceNumber = `INV-${new Date().getFullYear()}-${randomBytes(5).toString('hex').toUpperCase()}`;
    }
    try {
      const row = await this.delegate(resource).create({ data, ...(d.include ? { include: d.include } : {}) });
      const out = this.stripSensitive(resource, row) as Record<string, unknown>;
      if (temporaryPassword) out.temporaryPassword = temporaryPassword;
      return out;
    } catch (e) { throw this.mapError(e); }
  }

  /** Only a SUPER_ADMIN may grant the SUPER_ADMIN role (privilege escalation). */
  private async assertAssignableRole(user: AuthUser, roleId: unknown) {
    if (typeof roleId !== 'string' || !roleId) throw new BadRequestException('roleId is required');
    const role = await this.prisma.role.findFirst({ where: { id: roleId, deletedAt: null } });
    if (!role) throw new BadRequestException('Related record not found: roleId');
    if (role.name === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only SUPER_ADMIN may assign the SUPER_ADMIN role');
    }
  }

  async update(user: AuthUser, resource: string, id: string, body: Record<string, unknown>) {
    this.assertPermission(user, resource, 'update');
    this.assertSystemMutation(user, resource);
    const d = this.def(resource);
    if (resource === 'audit-logs') throw new BadRequestException(WORKFLOW_ONLY_CREATE['audit-logs']);
    const existing = await this.fetchScoped(user, resource, id) as Record<string, unknown>;
    const data = this.sanitize(resource, d, body ?? {});
    delete data.schoolId; // tenant cannot be moved via PATCH
    if (resource === 'roles') {
      delete data.isSystem;
      // Renaming a system role (e.g. to SUPER_ADMIN) is privilege escalation.
      if (existing.isSystem && data.name !== undefined && data.name !== existing.name) {
        throw new ForbiddenException('System roles cannot be renamed');
      }
    }
    if (resource === 'leave-requests' && data.status !== undefined && data.status !== existing.status
        && ['APPROVED', 'REJECTED'].includes(String(data.status))) {
      if (!hasPermission(user, ['leave.approve'])) throw new ForbiddenException('Missing permission: leave.approve');
      if (existing.userId === user.id && user.role !== 'SUPER_ADMIN') {
        throw new ForbiddenException('You cannot decide your own leave request');
      }
      data.approvedById = user.id;
    }
    if (resource === 'admissions' && data.status !== undefined && data.status !== existing.status
        && ['APPROVED', 'REJECTED', 'ENROLLED'].includes(String(data.status))
        && !hasPermission(user, ['admissions.approve'])) {
      throw new ForbiddenException('Missing permission: admissions.approve');
    }
    if (resource === 'announcements' && data.status === 'PUBLISHED' && existing.status !== 'PUBLISHED'
        && !hasPermission(user, ['announcements.publish'])) {
      throw new ForbiddenException('Missing permission: announcements.publish');
    }
    if (resource === 'submissions' && user.role === 'STUDENT') {
      delete data.studentId; delete data.marks; delete data.feedback; delete data.gradedAt;
    }
    let revokeUserSessions = false;
    if (resource === 'users') {
      const targetRole = (existing.role as { name?: string } | undefined)?.name;
      if (targetRole === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only SUPER_ADMIN may modify a SUPER_ADMIN user');
      }
      if (data.roleId !== undefined && data.roleId !== existing.roleId) {
        if (id === user.id) throw new ForbiddenException('You cannot change your own role');
        await this.assertAssignableRole(user, data.roleId);
        revokeUserSessions = true;
      }
      if (data.status !== undefined && data.status !== existing.status) {
        if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(String(data.status))) {
          throw new BadRequestException('Invalid user status');
        }
        if (id === user.id) throw new ForbiddenException('You cannot change your own status');
        revokeUserSessions = true;
      }
      // mustChangePassword may only be forced ON by an admin, never cleared
      // on someone else's behalf (that would defeat the forced change).
      if (data.mustChangePassword === false) delete data.mustChangePassword;
      if (data.mustChangePassword === true) revokeUserSessions = true;
      if (typeof data.email === 'string') data.email = data.email.toLowerCase().trim();
    }
    // Validate consistency against merged state (e.g. amountPaid vs total).
    if (resource === 'invoices') {
      const merged = { ...existing, ...data };
      this.validateConsistency(resource, merged as Record<string, unknown>);
      for (const f of ['subtotal', 'discount', 'tax', 'total', 'status']) {
        if (merged[f] !== undefined) data[f] = merged[f];
      }
      if (Number.isFinite(Number(data.amountPaid)) && Number.isFinite(Number(data.total)) && Number(data.amountPaid) > Number(data.total) + 0.001) {
        throw new BadRequestException('amountPaid must not exceed total');
      }
    }
    await this.validateReferences(data, existing.schoolId ?? user.schoolId, user);
    if (resource === 'users' && typeof body?.password === 'string' && body.password) {
      if (!isAcceptablePassword(body.password)) throw new BadRequestException('Password must be 8-72 characters');
      data.passwordHash = await hashPassword(body.password);
      data.mustChangePassword = true; // admin-set passwords must be changed
      revokeUserSessions = true;
    }
    if (resource === 'users' && revokeUserSessions) {
      data.tokenVersion = { increment: 1 };
    }
    try {
      const row = await this.delegate(resource).update({ where: { id }, data, ...(d.include ? { include: d.include } : {}) });
      if (resource === 'users' && revokeUserSessions) {
        await this.prisma.refreshToken.updateMany({
          where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() },
        }).catch(() => undefined);
      }
      return this.stripSensitive(resource, row);
    } catch (e) { throw this.mapError(e); }
  }

  async remove(user: AuthUser, resource: string, id: string) {
    this.assertPermission(user, resource, 'delete');
    this.assertSystemMutation(user, resource);
    const d = this.def(resource);
    if (resource === 'audit-logs') throw new BadRequestException(WORKFLOW_ONLY_CREATE['audit-logs']);
    const existing = await this.fetchScoped(user, resource, id) as Record<string, unknown>;
    if (resource === 'users') {
      if (id === user.id) throw new ForbiddenException('You cannot delete your own account');
      const targetRole = (existing.role as { name?: string } | undefined)?.name;
      if (targetRole === 'SUPER_ADMIN' && user.role !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only SUPER_ADMIN may delete a SUPER_ADMIN user');
      }
    }
    if (resource === 'roles' && existing.isSystem) {
      throw new ForbiddenException('System roles cannot be deleted');
    }
    if (d.softDelete) await this.delegate(resource).update({ where: { id }, data: { deletedAt: new Date() } });
    else await this.delegate(resource).delete({ where: { id } });
    if (resource === 'users') {
      await this.prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() },
      }).catch(() => undefined);
    }
    return { success: true, id };
  }

  private mapError(e: unknown): unknown {
    const code = (e as { code?: string })?.code;
    if (code === 'P2002') return new BadRequestException('A record with these unique fields already exists');
    if (code === 'P2003') return new BadRequestException('Related record not found');
    if ((e as { name?: string })?.name === 'PrismaClientValidationError') return new BadRequestException('Invalid or missing fields for this record');
    return e;
  }
}
