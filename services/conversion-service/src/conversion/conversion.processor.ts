import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { join } from 'path';
import { Repository, QueryDeepPartialEntity } from 'typeorm';
import { JobCreatedEvent } from '../common/events';
import { ConversionJob } from '../jobs/conversion-job.entity';
import { RedisService } from '../redis/redis.service';
import { CloudConvertService } from './cloudconvert.service';

@Injectable()
export class ConversionProcessor implements OnModuleInit {
  private readonly logger = new Logger(ConversionProcessor.name);
  private readonly uploadsDir =
    process.env.UPLOADS_DIR ?? join(process.cwd(), 'uploads');
  private readonly apiPublicUrl =
    process.env.API_PUBLIC_URL ?? 'http://localhost:3000';
  private readonly processing = new Set<string>();

  constructor(
    @InjectRepository(ConversionJob)
    private readonly jobsRepository: Repository<ConversionJob>,
    private readonly redisService: RedisService,
    private readonly cloudConvertService: CloudConvertService,
  ) {}

  onModuleInit() {
    this.redisService.onJobCreated((event) => this.handleJobCreated(event));
    this.logger.log('Listening for job.created events');
    if (this.cloudConvertService.isMockMode()) {
      this.logger.warn(
        'CloudConvert MOCK mode enabled — conversions are faked, no API credits used',
      );
    }
  }

  private async handleJobCreated(event: JobCreatedEvent) {
    if (this.processing.has(event.jobId)) {
      return;
    }
    this.processing.add(event.jobId);

    try {
      await this.processJob(event);
    } finally {
      this.processing.delete(event.jobId);
    }
  }

  private async processJob(event: JobCreatedEvent) {
    const job = await this.jobsRepository.findOne({ where: { id: event.jobId } });
    if (!job || job.status !== 'pending') {
      return;
    }

    const claimed = await this.jobsRepository.update(
      { id: job.id, status: 'pending' },
      { status: 'in_progress' },
    );
    if (!claimed.affected) {
      return;
    }

    const fresh = await this.jobsRepository.findOne({ where: { id: job.id } });
    if (!fresh || fresh.status !== 'in_progress') {
      return;
    }

    await this.redisService.publishJobUpdated({
      event: 'job.updated',
      jobId: job.id,
      status: 'in_progress',
    });

    try {
      const outputPath = join(
        this.uploadsDir,
        job.id,
        `result.${event.targetFormat}`,
      );

      const current = await this.jobsRepository.findOne({ where: { id: job.id } });
      if (!current || current.status !== 'in_progress') {
        this.logger.log(`Job ${job.id} skipped (cancelled or changed)`);
        return;
      }

      const cloudConvertJobId = await this.cloudConvertService.convertFile(
        event.inputPath,
        event.targetFormat,
        outputPath,
      );

      const downloadUrl = `${this.apiPublicUrl}/conversions/${job.id}/result`;
      await this.updateJob(job.id, {
        status: 'done',
        cloudConvertJobId,
        resultFileUrl: downloadUrl,
        error: undefined,
      });
      await this.redisService.publishJobUpdated({
        event: 'job.updated',
        jobId: job.id,
        status: 'done',
        downloadUrl,
      });
      this.logger.log(`Job ${job.id} completed`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'CloudConvert conversion failed';
      await this.updateJob(job.id, {
        status: 'failed',
        error: message,
      });
      await this.redisService.publishJobUpdated({
        event: 'job.updated',
        jobId: job.id,
        status: 'failed',
        error: message,
      });
      this.logger.error(`Job ${job.id} failed: ${message}`);
    }
  }

  private async updateJob(
    jobId: string,
    patch: QueryDeepPartialEntity<ConversionJob>,
  ): Promise<void> {
    await this.jobsRepository.update(jobId, patch);
  }
}
