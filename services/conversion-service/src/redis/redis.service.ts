import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import {
  JOB_CREATED_CHANNEL,
  JOB_UPDATED_CHANNEL,
  JobCreatedEvent,
  JobUpdatedEvent,
} from '../common/events';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private jobCreatedHandler?: (event: JobCreatedEvent) => Promise<void>;

  constructor() {
    const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
    this.publisher = new Redis(url);
    this.subscriber = new Redis(url);
  }

  onModuleInit() {
    void this.subscriber.subscribe(JOB_CREATED_CHANNEL);
    this.subscriber.on('message', (channel, message) => {
      if (channel !== JOB_CREATED_CHANNEL) return;
      try {
        const event = JSON.parse(message) as JobCreatedEvent;
        void this.jobCreatedHandler?.(event);
      } catch (error) {
        this.logger.error('Failed to parse job.created event', error);
      }
    });
  }

  onJobCreated(handler: (event: JobCreatedEvent) => Promise<void>) {
    this.jobCreatedHandler = handler;
  }

  async publishJobUpdated(payload: JobUpdatedEvent): Promise<void> {
    await this.publisher.publish(JOB_UPDATED_CHANNEL, JSON.stringify(payload));
  }

  async onModuleDestroy() {
    await this.subscriber.quit();
    await this.publisher.quit();
  }
}
