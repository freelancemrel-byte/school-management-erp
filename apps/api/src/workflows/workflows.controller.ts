import {
  Body, Controller, Get, Param, Patch, Post, Query, Res, UploadedFile, UseInterceptors,
  BadRequestException, NotFoundException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { basename, extname, join } from 'path';
import { createReadStream, existsSync, mkdirSync } from 'fs';
import { open, rename, stat, unlink } from 'fs/promises';
import { randomBytes } from 'crypto';
import { Response } from 'express';
import { WorkflowsService } from './workflows.service';
import { CurrentUser, AuthUser, Permissions, Public } from '../common/decorators';
import { hasPermission } from '../common/guards/permissions.guard';
import { PrismaService } from '../prisma/prisma.service';
import { resolveWithinDir, safeDownloadName, sanitizePlainText, sniffFileType } from '../common/utils/security';

const UPLOAD_DIR = process.env.UPLOAD_DIR || join(process.cwd(), 'uploads');
// Claimed MIME is only a first filter; the real type is sniffed from magic
// bytes after upload and the stored extension is canonicalised from that.
const ALLOWED_MIME = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv',
]);
const BLOCKED_EXT = new Set(['.html','.htm','.svg','.js','.mjs','.php','.exe','.dll','.sh','.bat','.cmd','.ps1','.jar','.swf','.xhtml','.xml']);
const MAX_UPLOAD = Math.min(Math.max(Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024, 1024), 25 * 1024 * 1024);
const SAFE_DOWNLOAD_MIME = new Set([...ALLOWED_MIME]);

@ApiTags('workflows')
@ApiBearerAuth()
@Controller()
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService, private readonly prisma: PrismaService) {}

  @Permissions('admissions.approve')
  @Post('admissions/:id/approve')
  approveAdmission(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.workflows.approveAdmission(user, id); }

  @Permissions('admissions.approve')
  @Post('admissions/:id/reject')
  rejectAdmission(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.workflows.rejectAdmission(user, id, body?.reason);
  }

  @Permissions('attendance.mark', 'attendance.create')
  @Post('attendance/bulk')
  bulkAttendance(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.bulkAttendance(user, body); }

  @Permissions('attendance.read')
  @Get('attendance/summary')
  attendanceSummary(@CurrentUser() user: AuthUser, @Query('date') date?: string) { return this.workflows.attendanceSummary(user, date); }

  @Permissions('leave.approve')
  @Post('leave-requests/:id/approve')
  approveLeave(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.workflows.decideLeave(user, id, true); }

  @Permissions('leave.approve')
  @Post('leave-requests/:id/reject')
  rejectLeave(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.workflows.decideLeave(user, id, false, body?.reason);
  }

  @Permissions('marks.enter', 'marks.create')
  @Post('examinations/:id/marks/bulk')
  bulkMarks(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { records: never[] }) {
    return this.workflows.bulkMarks(user, id, body?.records ?? []);
  }

  @Permissions('results.compute', 'results.create')
  @Post('examinations/:id/compute-results')
  computeResults(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.workflows.computeResults(user, id); }

  @Permissions('results.read', 'me.read')
  @Get('students/:id/report-card')
  reportCard(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('examinationId') examinationId?: string) {
    return this.workflows.reportCard(user, id, examinationId);
  }

  @Permissions('invoices.create')
  @Post('invoices/generate')
  generateInvoice(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.generateInvoice(user, body); }

  @Permissions('fees.collect', 'payments.create')
  @Post('payments')
  createPayment(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.createPayment(user, body); }

  @Permissions('fees.refund', 'refunds.create')
  @Post('payments/:id/refund')
  refund(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { amount: number; reason?: string }) {
    return this.workflows.refundPayment(user, id, body);
  }

  @Permissions('timetable-entries.read')
  @Post('timetable-entries/check-conflict')
  checkConflict(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.workflows.checkTimetableConflict(user, body ?? {});
  }

  @Permissions('timetable-entries.create')
  @Post('timetable-entries')
  createTimetableEntry(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    return this.workflows.createTimetableEntry(user, body ?? {});
  }

  @Permissions('submissions.create', 'me.read')
  @Post('assignments/:id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: never) {
    return this.workflows.submitAssignment(user, id, body);
  }

  @Permissions('submissions.update')
  @Post('submissions/:id/grade')
  grade(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: { marks: number; feedback?: string }) {
    return this.workflows.gradeSubmission(user, id, body);
  }

  @Permissions('library.issue', 'book-issues.create')
  @Post('book-issues/issue')
  issueBook(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.issueBook(user, body); }

  @Permissions('library.return', 'book-issues.update')
  @Post('book-issues/:id/return')
  returnBook(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.workflows.returnBook(user, id); }

  @Permissions('transport.allocate', 'transport-allocations.create')
  @Post('transport-allocations')
  allocateTransport(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.allocateTransport(user, body); }

  @Permissions('announcements.publish', 'announcements.update')
  @Post('announcements/:id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.workflows.publishAnnouncement(user, id); }

  @Permissions('certificates.issue', 'certificates.create')
  @Post('certificates/issue')
  issueCertificate(@CurrentUser() user: AuthUser, @Body() body: never) { return this.workflows.issueCertificate(user, body); }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('certificates/verify/:number')
  verifyCertificate(@Param('number') number: string) { return this.workflows.verifyCertificate(number); }

  @Permissions('payroll.generate', 'payrolls.create')
  @Post('payrolls/generate')
  generatePayroll(@CurrentUser() user: AuthUser, @Body() body: { month: number; year: number }) {
    return this.workflows.generatePayroll(user, body);
  }

  @Permissions('dashboard.read')
  @Get('dashboard/stats')
  dashboard(@CurrentUser() user: AuthUser) { return this.workflows.dashboardStats(user); }

  @Permissions('reports.read')
  @Get('reports/:type')
  async report(
    @CurrentUser() user: AuthUser, @Param('type') type: string,
    @Query('format') format: string | undefined, @Res() res: Response,
  ) {
    const result = await this.workflows.report(user, type, format === 'csv' ? 'csv' : 'json');
    if (result.contentType === 'text/csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(`${type}-report.csv`)}"`);
      return res.send(result.body as string);
    }
    return res.json(result.body);
  }

  @Permissions('notifications.update', 'me.read')
  @Patch('notifications/:id/read')
  async markNotificationRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    // Owner-only: another user's notification is indistinguishable from missing.
    const result = await this.prisma.notification.updateMany({
      where: { id, userId: user.id, deletedAt: null },
      data: { isRead: true, readAt: new Date() },
    });
    if (!result.count) throw new BadRequestException('Notification not found');
    return this.prisma.notification.findUnique({ where: { id } });
  }

  @Permissions('documents.upload', 'documents.create')
  @ApiConsumes('multipart/form-data')
  @Post('documents/upload')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: (_req, _file, cb) => { mkdirSync(UPLOAD_DIR, { recursive: true }); cb(null, UPLOAD_DIR); },
      // Random name, NO client-controlled extension (temp suffix only; the
      // final extension comes from sniffed content below).
      filename: (_req, _file, cb) => cb(null, `${randomBytes(16).toString('hex')}.upload`),
    }),
    limits: { fileSize: MAX_UPLOAD, files: 1, fields: 10, fieldSize: 4096 },
    fileFilter: (_req, file, cb) => {
      const ext = extname(file.originalname).toLowerCase();
      if (BLOCKED_EXT.has(ext)) return cb(new BadRequestException(`File type not allowed: ${ext}`), false);
      if (!ALLOWED_MIME.has(file.mimetype)) return cb(new BadRequestException(`File type not allowed: ${file.mimetype}`), false);
      cb(null, true);
    },
  }))
  async upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { ownerType?: string; ownerId?: string; category?: string },
  ) {
    if (!file) throw new BadRequestException('file is required (multipart field "file")');
    const discard = async () => { await unlink(file.path).catch(() => undefined); };
    try {
      if (!file.size || file.size > MAX_UPLOAD) throw new BadRequestException('File is empty or too large');
      // Magic-byte sniffing: an HTML/SVG/executable renamed to .png with a
      // forged image/png Content-Type is rejected and deleted here.
      const fh = await open(file.path, 'r');
      const head = Buffer.alloc(8192);
      const { bytesRead } = await fh.read(head, 0, head.length, 0);
      await fh.close();
      const sniffed = sniffFileType(head.subarray(0, bytesRead), extname(file.originalname));
      if (!sniffed) throw new BadRequestException('File content does not match an allowed type');
      const storedName = `${randomBytes(16).toString('hex')}${sniffed.ext}`;
      const storedPath = resolveWithinDir(UPLOAD_DIR, storedName);
      await rename(file.path, storedPath);
      // Storage adapter seam: local disk today; swap storageKey/url for S3 presigned flow.
      try {
        const doc = await this.prisma.document.create({
          data: {
            schoolId: user.schoolId,
            ownerType: body?.ownerType ? sanitizePlainText(String(body.ownerType)).slice(0, 50) : null,
            ownerId: body?.ownerId ? String(body.ownerId).slice(0, 100) : null,
            uploadedById: user.id, fileName: storedName,
            originalName: safeDownloadName(file.originalname, storedName),
            mimeType: sniffed.mime, sizeBytes: file.size, storageKey: storedName,
            url: null, // downloads only via GET /documents/:id/download
            category: body?.category ? sanitizePlainText(String(body.category)).slice(0, 100) : null,
          },
        });
        const { storageKey: _sk, ...rest } = doc;
        return { ...rest, url: `/api/v1/documents/${doc.id}/download` };
      } catch (e) {
        await unlink(storedPath).catch(() => undefined);
        throw e;
      }
    } catch (e) {
      await discard();
      throw e;
    }
  }

  /**
   * Authenticated download: school-scoped, traversal-proof, always served as
   * an attachment with nosniff and a whitelisted content type — uploaded
   * content can never execute/render inline in the API origin.
   */
  @Permissions('documents.read', 'me.read')
  @Get('documents/:id/download')
  async download(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const doc = await this.prisma.document.findFirst({ where: { id, deletedAt: null } });
    if (!doc || (user.role !== 'SUPER_ADMIN' && doc.schoolId !== user.schoolId)) {
      throw new NotFoundException('Document not found');
    }
    if (!hasPermission(user, ['documents.read']) && doc.uploadedById !== user.id) {
      // Parent/student may fetch documents owned by themselves / linked child.
      let allowed = false;
      if (doc.ownerType === 'STUDENT' && doc.ownerId) {
        if (user.role === 'STUDENT') {
          const st = await this.prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } });
          allowed = st?.id === doc.ownerId;
        } else if (user.role === 'PARENT') {
          const parent = await this.prisma.parent.findUnique({ where: { userId: user.id }, select: { id: true } });
          allowed = !!parent && !!(await this.prisma.parentStudent.findFirst({
            where: { parentId: parent.id, studentId: doc.ownerId },
          }));
        }
      }
      if (!allowed) throw new NotFoundException('Document not found');
    }
    // storageKey may be a legacy absolute path: basename-only resolution
    // inside UPLOAD_DIR makes ../ traversal impossible.
    const filePath = resolveWithinDir(UPLOAD_DIR, basename(String(doc.storageKey || doc.fileName || '')));
    if (!existsSync(filePath) || !(await stat(filePath)).isFile()) {
      throw new BadRequestException('Document file not found');
    }
    const mime = SAFE_DOWNLOAD_MIME.has(doc.mimeType ?? '') ? doc.mimeType! : 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(doc.originalName || doc.fileName)}"`);
    return createReadStream(filePath).pipe(res);
  }
}
