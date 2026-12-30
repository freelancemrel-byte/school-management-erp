import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/decorators';

/**
 * Parent/student scoped ("me") queries.
 * IDOR protection: the set of accessible studentIds is derived from the
 * authenticated user (Student.userId / Parent.userId -> ParentStudent links),
 * never trusted from the client. An optional ?studentId= is validated
 * against that set; anything outside it returns 403.
 */
@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  async accessibleStudentIds(user: AuthUser): Promise<string[]> {
    if (user.role === 'STUDENT') {
      const student = await this.prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
      return student ? [student.id] : [];
    }
    if (user.role === 'PARENT') {
      const parent = await this.prisma.parent.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!parent) return [];
      const links = await this.prisma.parentStudent.findMany({ where: { parentId: parent.id }, select: { studentId: true } });
      return links.map((l) => l.studentId);
    }
    // Staff roles using /me/*: only themselves if linked as student/parent, else none.
    const [student, parent] = await Promise.all([
      this.prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } }),
      this.prisma.parent.findUnique({ where: { userId: user.id }, select: { id: true } }),
    ]);
    const ids: string[] = [];
    if (student) ids.push(student.id);
    if (parent) {
      const links = await this.prisma.parentStudent.findMany({ where: { parentId: parent.id }, select: { studentId: true } });
      ids.push(...links.map((l) => l.studentId));
    }
    return [...new Set(ids)];
  }

  /** Resolve requested studentId (or all accessible) with IDOR validation. */
  async resolveStudentIds(user: AuthUser, requested?: string): Promise<string[]> {
    const accessible = await this.accessibleStudentIds(user);
    if (requested) {
      if (!accessible.includes(requested)) throw new ForbiddenException('Student is not linked to your account');
      return [requested];
    }
    return accessible;
  }

  async children(user: AuthUser) {
    const ids = await this.accessibleStudentIds(user);
    if (!ids.length) return { data: [] };
    const data = await this.prisma.student.findMany({
      where: { id: { in: ids }, deletedAt: null },
      include: { class: true, section: true, parents: { include: { parent: true } } },
    });
    return { data };
  }

  private async studentsOrEmpty(user: AuthUser, studentId?: string) {
    const ids = await this.resolveStudentIds(user, studentId);
    const students = ids.length
      ? await this.prisma.student.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, classId: true, sectionId: true } })
      : [];
    return { ids, students };
  }

  async attendance(user: AuthUser, studentId?: string) {
    const { ids } = await this.studentsOrEmpty(user, studentId);
    if (!ids.length) return { data: [] };
    const data = await this.prisma.attendance.findMany({
      where: { studentId: { in: ids }, deletedAt: null },
      include: { student: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { date: 'desc' }, take: 200,
    });
    return { data };
  }

  async timetable(user: AuthUser, studentId?: string) {
    const { students } = await this.studentsOrEmpty(user, studentId);
    const classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as string[];
    if (!classIds.length) return { data: [] };
    const data = await this.prisma.timetable.findMany({
      where: { classId: { in: classIds }, deletedAt: null, isActive: true },
      include: {
        class: true, section: true,
        entries: { where: { deletedAt: null }, include: { teacher: true }, orderBy: [{ dayOfWeek: 'asc' }, { period: 'asc' }] },
      },
    });
    // Enrich entries with subject names for mobile/web display.
    const subjectIds = [...new Set(data.flatMap((t) => t.entries.map((e) => e.subjectId).filter(Boolean)))] as string[];
    const subjects = subjectIds.length ? await this.prisma.subject.findMany({ where: { id: { in: subjectIds } } }) : [];
    const byId = new Map(subjects.map((s) => [s.id, s]));
    return {
      data: data.map((t) => ({
        ...t,
        entries: t.entries.map((e) => ({ ...e, subject: e.subjectId ? byId.get(e.subjectId) ?? null : null })),
      })),
    };
  }

  async homework(user: AuthUser, studentId?: string) {
    const { students } = await this.studentsOrEmpty(user, studentId);
    const classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as string[];
    if (!classIds.length) return { data: [] };
    const data = await this.prisma.homework.findMany({
      where: { classId: { in: classIds }, deletedAt: null },
      include: { class: true, subject: true },
      orderBy: { dueDate: 'asc' }, take: 100,
    });
    return { data };
  }

  async assignments(user: AuthUser, studentId?: string) {
    const { ids, students } = await this.studentsOrEmpty(user, studentId);
    const classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as string[];
    if (!classIds.length) return { data: [] };
    const data = await this.prisma.assignment.findMany({
      where: { classId: { in: classIds }, deletedAt: null },
      include: {
        class: true, subject: true,
        submissions: { where: { studentId: { in: ids }, deletedAt: null } },
      },
      orderBy: { dueDate: 'asc' }, take: 100,
    });
    return { data };
  }

  async announcements(user: AuthUser, studentId?: string) {
    const { students } = await this.studentsOrEmpty(user, studentId);
    const classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as string[];
    const data = await this.prisma.announcement.findMany({
      where: {
        deletedAt: null, status: 'PUBLISHED',
        ...(user.schoolId ? { schoolId: user.schoolId } : {}),
        OR: [
          { audience: 'ALL' },
          { audience: user.role },
          ...(classIds.length ? [{ classId: { in: classIds } }] : []),
        ],
      },
      orderBy: { publishedAt: 'desc' }, take: 100,
    });
    return { data };
  }

  async results(user: AuthUser, studentId?: string) {
    const { ids } = await this.studentsOrEmpty(user, studentId);
    if (!ids.length) return { data: [] };
    const [results, marks] = await Promise.all([
      this.prisma.result.findMany({
        where: { studentId: { in: ids }, deletedAt: null },
        include: { examination: true, student: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.mark.findMany({
        where: { studentId: { in: ids }, deletedAt: null },
        include: { subject: true, examination: true },
      }),
    ]);
    return { data: results, marks };
  }

  async fees(user: AuthUser, studentId?: string) {
    const { ids } = await this.studentsOrEmpty(user, studentId);
    if (!ids.length) return { data: [] };
    const data = await this.prisma.invoice.findMany({
      where: { studentId: { in: ids }, deletedAt: null },
      include: {
        items: true, payments: { where: { deletedAt: null }, orderBy: { paidAt: 'desc' } },
        student: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { issueDate: 'desc' },
    });
    return { data };
  }

  async notifications(user: AuthUser) {
    const data = await this.prisma.notification.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return { data, unreadCount: data.filter((n) => !n.isRead).length };
  }

  async leaveRequests(user: AuthUser, studentId?: string) {
    const { ids } = await this.studentsOrEmpty(user, studentId);
    const data = await this.prisma.leaveRequest.findMany({
      where: {
        deletedAt: null,
        OR: [
          { userId: user.id },
          ...(ids.length ? [{ studentId: { in: ids } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return { data };
  }

  async createLeaveRequest(
    user: AuthUser,
    body: { studentId?: string; fromDate?: string; toDate?: string; startDate?: string; endDate?: string; reason?: string; type?: string },
  ) {
    const startRaw = body?.fromDate || body?.startDate;
    const endRaw = body?.toDate || body?.endDate;
    if (!startRaw || !endRaw || !body?.reason) {
      throw new BadRequestException('fromDate, toDate and reason are required');
    }
    const startDate = new Date(startRaw); const endDate = new Date(endRaw);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
      throw new BadRequestException('Invalid leave date range');
    }
    let studentId: string | null = null;
    if (body.studentId || user.role === 'PARENT' || user.role === 'STUDENT') {
      const ids = await this.resolveStudentIds(user, body.studentId);
      studentId = ids[0] ?? null;
      if (body.studentId && !studentId) throw new ForbiddenException('Student is not linked to your account');
    }
    if (!user.schoolId) throw new BadRequestException('User is not linked to a school');
    return this.prisma.leaveRequest.create({
      data: {
        schoolId: user.schoolId, userId: user.id, studentId,
        type: body.type || 'CASUAL', startDate, endDate, reason: body.reason, status: 'PENDING',
      },
    });
  }

  async savePushToken(user: AuthUser, body: { token?: string; platform?: string; deviceId?: string }) {
    if (!body?.token || typeof body.token !== 'string' || body.token.length < 8) {
      throw new BadRequestException('A valid push token is required');
    }
    const record = await this.prisma.pushToken.upsert({
      where: { token: body.token },
      create: { userId: user.id, token: body.token, platform: body.platform || 'unknown', deviceId: body.deviceId ?? null },
      update: { userId: user.id, platform: body.platform || 'unknown', deviceId: body.deviceId ?? null, isActive: true, lastSeenAt: new Date() },
    });
    return { success: true, id: record.id, platform: record.platform };
  }

  async profile(user: AuthUser) {
    const [student, parent, teacher, employee] = await Promise.all([
      this.prisma.student.findUnique({ where: { userId: user.id }, include: { class: true, section: true } }),
      this.prisma.parent.findUnique({ where: { userId: user.id }, include: { students: { include: { student: { include: { class: true, section: true } } } } } }),
      this.prisma.teacher.findUnique({ where: { userId: user.id }, include: { department: true } }),
      this.prisma.employee.findUnique({ where: { userId: user.id }, include: { department: true } }),
    ]);
    if (!student && !parent && !teacher && !employee && !['SUPER_ADMIN'].includes(user.role)) {
      // Still return the auth user; profile linkage is optional for staff.
      return { user, student: null, parent: null, teacher: null, employee: null };
    }
    return { user, student, parent, teacher, employee };
  }
}
