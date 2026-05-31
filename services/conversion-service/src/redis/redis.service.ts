import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import {
  JOB_QUEUE_TICK_CHANNEL,
  JOB_UPDATED_CHANNEL,
  JobUpdatedEvent,
} from '../common/events';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private queueTickHandler?: () => void;

  constructor() {
    const url = process.env.REDIS_URL ?? 'redis://localhost:6379';
    this.publisher = new Redis(url);
    this.subscriber = new Redis(url);
  }

  onModuleInit() {
    void this.subscriber.subscribe(JOB_QUEUE_TICK_CHANNEL);
    this.subscriber.on('message', (channel) => {
      if (channel !== JOB_QUEUE_TICK_CHANNEL) return;
      this.queueTickHandler?.();
    });
  }

  onQueueTick(handler: () => void) {
    this.queueTickHandler = handler;
  }

  async publishJobUpdated(payload: JobUpdatedEvent): Promise<void> {
    await this.publisher.publish(JOB_UPDATED_CHANNEL, JSON.stringify(payload));
  }

  async onModuleDestroy() {
    await this.subscriber.quit();
    await this.publisher.quit();
  }
}
