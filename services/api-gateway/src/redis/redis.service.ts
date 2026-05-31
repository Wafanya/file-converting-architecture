import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

export const JOB_CREATED_CHANNEL = 'job.created';
export const JOB_UPDATED_CHANNEL = 'job.updated';
export const JOB_QUEUE_TICK_CHANNEL = 'job.queue.tick';

export interface JobCreatedEvent {
  event: 'job.created';
  jobId: string;
  inputPath: string;
  targetFormat: string;
  sourceFormat: string;
  originalFileName: string;
}

export interface JobUpdatedEvent {
  event: 'job.updated';
  jobId: string;
  status: 'queued' | 'in_progress' | 'done' | 'failed';
  downloadUrl?: string;
  error?: string;
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  }

  async publishJobCreated(payload: JobCreatedEvent): Promise<void> {
    await this.client.publish(JOB_CREATED_CHANNEL, JSON.stringify(payload));
  }

  async publishJobUpdated(payload: JobUpdatedEvent): Promise<void> {
    await this.client.publish(JOB_UPDATED_CHANNEL, JSON.stringify(payload));
  }

  async publishQueueTick(): Promise<void> {
    await this.client.publish(JOB_QUEUE_TICK_CHANNEL, '{}');
  }

  async onModuleDestroy() {
    await this.client.quit();
  }
}
