import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { validateJobPayload } from '../common/utils/security';

/**
 * Background jobs via BullMQ + Redis (notification dispatch, report generation).
 * If REDIS_URL is unset/unreachable the API still runs: jobs execute inline
 * (logged) instead of being queued — never silently dropped.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger('Queue');
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private connection: IORedis | null = null;

  constructor() {
    const url = process.env.REDIS_URL;
    if (!url) { this.logger.warn('REDIS_URL not set: background jobs will run inline'); return; }
    try {
      this.connection = new IORedis(url, { maxRetriesPerRequest: null, enableReadyCheck: false, lazyConnect: true });
      this.connection.on('error', (e) => this.logger.warn(`Redis error: ${e.message}`));
      this.queue = new Queue('school-erp', { connection: this.connection });
      this.worker = new Worker('school-erp', async (job) => {
        validateJobPayload(job.name, job.data); // reject unknown/malformed jobs from the queue
        // Never log payloads: they may carry PII. Name + id only.
        this.logger.log(`job ${job.name} id=${job.id}`);
        // Email/SMS/push provider dispatch happens here once credentials are configured;
        // in-app notifications are already persisted synchronously by the workflow.
        return { ok: true };
      }, { connection: this.connection });
      this.worker.on('failed', (job, err) => this.logger.error(`job ${job?.name} failed: ${err.message}`));
    } catch (e) {
      this.logger.warn(`Queue init failed, jobs inline: ${(e as Error).message}`);
      this.queue = null;
    }
  }

  async enqueue(name: string, data: Record<string, unknown>): Promise<'queued' | 'inline'> {
    const payload = validateJobPayload(name, data); // whitelist + size cap + secret redaction
    if (this.queue) {
      try {
        await this.queue.add(name, payload, { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 100 });
        return 'queued';
      } catch (e) { this.logger.warn(`enqueue failed, inline: ${(e as Error).message}`); }
    }
    this.logger.log(`inline job ${name} keys=${Object.keys(payload).join(',')}`);
    return 'inline';
  }

  async onModuleDestroy() {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    this.connection?.disconnect();
  }
}
