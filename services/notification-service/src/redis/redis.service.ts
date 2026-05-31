import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { Subject } from 'rxjs';
import { JOB_UPDATED_CHANNEL, JobUpdatedEvent } from '../common/events';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly subscriber: Redis;
  readonly jobUpdated$ = new Subject<JobUpdatedEvent>();

  constructor() {
    this.subscriber = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  }

  onModuleInit() {
    void this.subscriber.subscribe(JOB_UPDATED_CHANNEL);
    this.subscriber.on('message', (channel, message) => {
      if (channel !== JOB_UPDATED_CHANNEL) return;
      try {
        const event = JSON.parse(message) as JobUpdatedEvent;
        this.jobUpdated$.next(event);
      } catch (error) {
        this.logger.error('Failed to parse job.updated event', error);
      }
    });
    this.logger.log('Listening for job.updated events');
  }

  async onModuleDestroy() {
    this.jobUpdated$.complete();
    await this.subscriber.quit();
  }
}
