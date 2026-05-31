import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { join } from 'path';
import { Repository, QueryDeepPartialEntity } from 'typeorm';
import { ConversionJob } from '../jobs/conversion-job.entity';
import { RedisService } from '../redis/redis.service';
import { CloudConvertService } from './cloudconvert.service';

@Injectable()
export class ConversionProcessor {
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
  ) {
    if (this.cloudConvertService.isMockMode()) {
      this.logger.warn(
        'CloudConvert MOCK mode enabled — conversions are faked, no API credits used',
      );
    }
  }

  async processClaimedJob(jobId: string): Promise<void> {
    if (this.processing.has(jobId)) return;
    this.processing.add(jobId);

    try {
      const job = await this.jobsRepository.findOne({ where: { id: jobId } });
      if (!job || job.status !== 'in_progress') return;

      const inputPath =
        job.inputFilePath ??
        join(this.uploadsDir, job.id, `input.${job.sourceFormat}`);

      const outputPath = join(
        this.uploadsDir,
        job.id,
        `result.${job.targetFormat}`,
      );

      const current = await this.jobsRepository.findOne({ where: { id: job.id } });
      if (!current || current.status !== 'in_progress') {
        this.logger.log(`Job ${job.id} skipped (cancelled or changed)`);
        return;
      }

      const cloudConvertJobId = await this.cloudConvertService.convertFile(
        inputPath,
        job.targetFormat,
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
      await this.updateJob(jobId, {
        status: 'failed',
        error: message,
      });
      await this.redisService.publishJobUpdated({
        event: 'job.updated',
        jobId,
        status: 'failed',
        error: message,
      });
      this.logger.error(`Job ${jobId} failed: ${message}`);
    } finally {
      this.processing.delete(jobId);
    }
  }

  private async updateJob(
    jobId: string,
    patch: QueryDeepPartialEntity<ConversionJob>,
  ): Promise<void> {
    await this.jobsRepository.update(jobId, patch);
  }
}
