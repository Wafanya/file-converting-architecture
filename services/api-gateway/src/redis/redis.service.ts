import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

export const JOB_CREATED_CHANNEL = 'job.created';

export interface JobCreatedEvent {
  event: 'job.created';
  jobId: string;
  inputPath: string;
  targetFormat: string;
  sourceFormat: string;
  originalFileName: string;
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

  async onModuleDestroy() {
    await this.client.quit();
  }
}
