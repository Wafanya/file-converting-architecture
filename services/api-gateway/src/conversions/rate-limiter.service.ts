import {
  HttpException,
  HttpStatus,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Repository } from 'typeorm';
import { ConversionJob } from '../conversions/entities/conversion-job.entity';

@Injectable()
export class RateLimiterService implements OnModuleDestroy {
  private readonly redis: Redis;
  private readonly maxConcurrent = Number(
    process.env.MAX_CONCURRENT_CONVERSIONS ?? 30,
  );
  private readonly maxPerMinute = Number(
    process.env.MAX_CONVERSIONS_PER_MINUTE ?? 30,
  );

  constructor(
    @InjectRepository(ConversionJob)
    private readonly jobsRepository: Repository<ConversionJob>,
  ) {
    this.redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  }

  async assertWithinLimits(): Promise<void> {
    await this.assertConcurrentLimit();
    await this.assertMinuteLimit();
  }

  private async assertConcurrentLimit(): Promise<void> {
    const active = await this.jobsRepository.count({
      where: { status: 'in_progress' },
    });
    if (active >= this.maxConcurrent) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Rate limit exceeded. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async assertMinuteLimit(): Promise<void> {
    const minuteKey = `ratelimit:conversions:${Math.floor(Date.now() / 60000)}`;
    const count = await this.redis.incr(minuteKey);
    if (count === 1) {
      await this.redis.expire(minuteKey, 120);
    }
    if (count > this.maxPerMinute) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'Rate limit exceeded. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
