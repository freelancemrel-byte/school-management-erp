import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../decorators';

/** Writes an AuditLog row for mutating requests (best-effort, never blocks response). */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest();
    const started = Date.now();
    return next.handle().pipe(
      tap({
        next: () => {
          this.logger.log(JSON.stringify({ method: req.method, path: String(req.url).split('?')[0], userId: req.user?.id ?? null, ms: Date.now() - started }));
          if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && req.user) {
            const user = req.user as AuthUser;
            const parts = String(req.url).split('?')[0].split('/').filter(Boolean);
            // /api/v1/<resource>/<id?>/...
            const resource = parts[2] ?? 'unknown';
            const resourceId = parts[3] && !['bulk','generate','issue','publish','approve','reject'].includes(parts[3]) ? parts[3] : null;
            void this.prisma.auditLog.create({
              data: {
                schoolId: user.schoolId, userId: user.id, action: req.method, resource,
                resourceId, method: req.method, path: String(req.url).split('?')[0],
                ipAddress: req.ip ?? null,
              },
            }).catch(() => undefined);
          }
        },
      }),
    );
  }
}
