import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversionJob } from '../jobs/conversion-job.entity';
import { RedisService } from '../redis/redis.service';
import { ConversionProcessor } from './conversion.processor';

/** Round-robin scheduler: picks oldest queued job per user in fair rotation. */
@Injectable()
export class FairQueueScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FairQueueScheduler.name);
  private lastUserIndex = -1;
  private tickTimer?: NodeJS.Timeout;
  private ticking = false;

  private readonly intervalMs = Number(process.env.FAIR_QUEUE_INTERVAL_MS ?? 500);
  private readonly maxGlobal = Number(process.env.MAX_CONCURRENT_CONVERSIONS ?? 5);
  private readonly maxPerUser = Number(
    process.env.MAX_JOBS_PER_USER_CONCURRENT ?? 2,
  );

  constructor(
    @InjectRepository(ConversionJob)
    private readonly jobsRepository: Repository<ConversionJob>,
    private readonly redisService: RedisService,
    private readonly processor: ConversionProcessor,
  ) {}

  onModuleInit() {
    this.redisService.onQueueTick(() => void this.tick());
    this.tickTimer = setInterval(() => void this.tick(), this.intervalMs);
    void this.tick();
    this.logger.log(
      `Fair queue started (global=${this.maxGlobal}, perUser=${this.maxPerUser}, interval=${this.intervalMs}ms)`,
    );
  }

  onModuleDestroy() {
    if (this.tickTimer) clearInterval(this.tickTimer);
  }

  private async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.dispatchJobs();
    } catch (error) {
      this.logger.error('Fair queue tick failed', error);
    } finally {
      this.ticking = false;
    }
  }

  private async dispatchJobs() {
    const inProgress = await this.jobsRepository.count({
      where: { status: 'in_progress' },
    });
    let slots = this.maxGlobal - inProgress;
    if (slots <= 0) return;

    const users = await this.getUsersWithQueuedJobs();
    if (!users.length) return;

    let round = 0;
    const maxRounds = users.length * 4;

    while (slots > 0 && round < maxRounds) {
      const userIndex = (this.lastUserIndex + 1 + round) % users.length;
      const userId = users[userIndex].userId;

      const userInProgress = await this.jobsRepository.count({
        where: { userId, status: 'in_progress' },
      });
      if (userInProgress >= this.maxPerUser) {
        round++;
        continue;
      }

      const job = await this.jobsRepository.findOne({
        where: { userId, status: 'queued' },
        order: { createdAt: 'ASC' },
      });
      if (!job) {
        round++;
        continue;
      }

      const claimed = await this.jobsRepository.update(
        { id: job.id, status: 'queued' },
        { status: 'in_progress' },
      );
      if (!claimed.affected) {
        round++;
        continue;
      }

      this.lastUserIndex = userIndex;
      slots--;
      round++;

      await this.redisService.publishJobUpdated({
        event: 'job.updated',
        jobId: job.id,
        status: 'in_progress',
      });

      void this.processor
        .processClaimedJob(job.id)
        .finally(() => void this.tick());
    }
  }

  private async getUsersWithQueuedJobs(): Promise<{ userId: string }[]> {
    return this.jobsRepository
      .createQueryBuilder('j')
      .select('j.userId', 'userId')
      .addSelect('MIN(j.createdAt)', 'firstQueued')
      .where('j.status = :status', { status: 'queued' })
      .groupBy('j.userId')
      .orderBy('MIN(j.createdAt)', 'ASC')
      .getRawMany<{ userId: string }>();
  }
}
