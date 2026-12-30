import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { HealthController } from './health/health.controller';
import { WorkflowsController } from './workflows/workflows.controller';
import { WorkflowsService } from './workflows/workflows.service';
import { MeController } from './me/me.controller';
import { MeService } from './me/me.service';
import { ResourcesController } from './resources/resources.controller';
import { ResourcesService } from './resources/resources.service';
import { QueueService } from './queue/queue.service';
import {
  ConsoleEmailAdapter, ConsolePushAdapter, ConsoleSmsAdapter,
  InAppNotificationAdapter, NotificationService,
} from './notifications/notification-adapters';
import {
  ManualPaymentAdapter, PaymentAdapterFactory, RazorpayPaymentAdapter, StripePaymentAdapter,
} from './payments/payment-adapters';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    PrismaModule,
    AuthModule,
  ],
  // Order matters: specific controllers first, generic :resource CRUD last.
  controllers: [HealthController, WorkflowsController, MeController, ResourcesController],
  providers: [
    QueueService,
    WorkflowsService,
    MeService,
    ResourcesService,
    InAppNotificationAdapter,
    ConsoleEmailAdapter,
    ConsoleSmsAdapter,
    ConsolePushAdapter,
    NotificationService,
    ManualPaymentAdapter,
    RazorpayPaymentAdapter,
    StripePaymentAdapter,
    PaymentAdapterFactory,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
