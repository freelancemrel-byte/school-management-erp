import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { assertSafeUrl, sanitizePlainText } from '../common/utils/security';

export interface NotificationMessage { userId: string; schoolId?: string | null; title: string; body: string; type?: string; link?: string }
export interface NotificationAdapter { readonly channel: string; send(msg: NotificationMessage): Promise<void> }

/** Real in-app notifications persisted to DB. */
@Injectable()
export class InAppNotificationAdapter implements NotificationAdapter {
  readonly channel = 'IN_APP';
  constructor(private readonly prisma: PrismaService) {}
  async send(msg: NotificationMessage): Promise<void> {
    await this.prisma.notification.create({
      data: { userId: msg.userId, schoolId: msg.schoolId ?? null, title: sanitizePlainText(msg.title).slice(0, 300), body: sanitizePlainText(msg.body).slice(0, 5000), type: msg.type ?? 'INFO', channel: 'IN_APP', link: msg.link && (assertSafeUrl('link', msg.link), msg.link) || null },
    });
  }
}

/** Console/noop email adapter — replace with SMTP/SES implementation. */
@Injectable()
export class ConsoleEmailAdapter implements NotificationAdapter {
  readonly channel = 'EMAIL';
  private readonly logger = new Logger('EmailAdapter(noop)');
  async send(msg: NotificationMessage): Promise<void> {
    this.logger.log(`[noop email] to user=${msg.userId} (configure SMTP_HOST to enable real email)`);
  }
}

/** Console/noop SMS adapter — replace with Twilio/MSG91 implementation. */
@Injectable()
export class ConsoleSmsAdapter implements NotificationAdapter {
  readonly channel = 'SMS';
  private readonly logger = new Logger('SmsAdapter(noop)');
  async send(msg: NotificationMessage): Promise<void> {
    this.logger.log(`[noop sms] to user=${msg.userId} (configure SMS_PROVIDER_KEY to enable real SMS)`);
  }
}

/** Console/noop push adapter — tokens stored in PushToken; wire FCM/APNs here. */
@Injectable()
export class ConsolePushAdapter implements NotificationAdapter {
  readonly channel = 'PUSH';
  private readonly logger = new Logger('PushAdapter(noop)');
  constructor(private readonly prisma: PrismaService) {}
  async send(msg: NotificationMessage): Promise<void> {
    const tokens = await this.prisma.pushToken.count({ where: { userId: msg.userId, isActive: true } }).catch(() => 0);
    this.logger.log(`[noop push] to user=${msg.userId} devices=${tokens} (configure PUSH_PROVIDER_KEY / FCM to enable)`);
  }
}

@Injectable()
export class NotificationService {
  constructor(
    private readonly inApp: InAppNotificationAdapter,
    private readonly email: ConsoleEmailAdapter,
    private readonly sms: ConsoleSmsAdapter,
    private readonly push: ConsolePushAdapter,
  ) {}
  async notify(msg: NotificationMessage): Promise<void> {
    await this.inApp.send(msg);
    // Fire-and-forget secondary channels (noop by default).
    void this.push.send(msg).catch(() => undefined);
  }
  async notifyMany(userIds: string[], msg: Omit<NotificationMessage, 'userId'>): Promise<number> {
    let count = 0;
    for (const userId of [...new Set(userIds)]) { await this.notify({ ...msg, userId }); count++; }
    return count;
  }
}
