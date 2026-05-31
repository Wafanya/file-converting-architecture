import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createReadStream, existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { join, extname } from 'path';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { RedisService } from '../redis/redis.service';
import { ConversionJob } from './entities/conversion-job.entity';
import { RateLimiterService } from './rate-limiter.service';

@Injectable()
export class ConversionsService {
  private readonly uploadsDir =
    process.env.UPLOADS_DIR ?? join(process.cwd(), 'uploads');
  private readonly apiPublicUrl =
    process.env.API_PUBLIC_URL ?? 'http://localhost:3000';

  constructor(
    @InjectRepository(ConversionJob)
    private readonly jobsRepository: Repository<ConversionJob>,
    private readonly redisService: RedisService,
    private readonly rateLimiter: RateLimiterService,
  ) {}

  async createJob(
    file: Express.Multer.File,
    targetFormat: string,
    metadataRaw?: string,
  ): Promise<ConversionJob> {
    await this.rateLimiter.assertWithinLimits();

    const normalizedTarget = targetFormat.trim().toLowerCase();
    if (!normalizedTarget) {
      throw new BadRequestException('targetFormat is required');
    }

    const metadata = this.parseMetadata(metadataRaw);

    const jobId = uuidv4();
    const sourceFormat = this.extractFormat(file.originalname);
    const jobDir = join(this.uploadsDir, jobId);
    await mkdir(jobDir, { recursive: true });

    const inputFileName = `input${extname(file.originalname) || `.${sourceFormat}`}`;
    const inputPath = join(jobDir, inputFileName);
    await writeFile(inputPath, file.buffer);

    const job = this.jobsRepository.create({
      id: jobId,
      originalFileName: file.originalname,
      sourceFormat,
      targetFormat: normalizedTarget,
      status: 'pending',
      inputFilePath: inputPath,
      metadata,
    });

    const savedJob = await this.jobsRepository.save(job);

    await this.redisService.publishJobCreated({
      event: 'job.created',
      jobId: savedJob.id,
      inputPath,
      targetFormat: normalizedTarget,
      sourceFormat,
      originalFileName: file.originalname,
    });

    return savedJob;
  }

  async listJobs(): Promise<Record<string, unknown>[]> {
    const jobs = await this.jobsRepository.find({
      order: { createdAt: 'DESC' },
      take: 100,
    });
    return jobs.map((job) => ({
      jobId: job.id,
      sourceFormat: job.sourceFormat,
      targetFormat: job.targetFormat,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
    }));
  }

  async getJobDetail(jobId: string) {
    const job = await this.findJobOrThrow(jobId);
    return this.toDetailResponse(job);
  }

  async getJobStatus(jobId: string) {
    const job = await this.findJobOrThrow(jobId);

    const response: Record<string, unknown> = {
      jobId: job.id,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };

    if (job.status === 'done') {
      response.downloadUrl = `${this.apiPublicUrl}/conversions/${job.id}/result`;
    }

    if (job.status === 'failed' && job.error) {
      response.error = job.error;
    }

    return response;
  }

  async cancelJob(jobId: string) {
    const job = await this.findJobOrThrow(jobId);

    if (job.status === 'done') {
      throw new BadRequestException('Cannot cancel a completed job');
    }

    if (job.status === 'failed') {
      throw new BadRequestException('Job is already failed or cancelled');
    }

    if (job.status === 'in_progress') {
      throw new ConflictException(
        'Job is already being converted. CloudConvert jobs cannot be cancelled once started.',
      );
    }

    await this.jobsRepository.update(jobId, {
      status: 'failed',
      error: 'Job cancelled by user',
    });

    await this.redisService.publishJobUpdated({
      event: 'job.updated',
      jobId,
      status: 'failed',
      error: 'Job cancelled by user',
    });

    return {
      jobId,
      status: 'failed',
      message: 'Job cancelled',
    };
  }

  async getJobResult(jobId: string) {
    const job = await this.findJobOrThrow(jobId);

    if (job.status !== 'done') {
      return {
        jobId: job.id,
        status: job.status,
        message: 'File is not ready yet',
      };
    }

    const resultPath = join(
      this.uploadsDir,
      job.id,
      `result.${job.targetFormat}`,
    );
    if (!existsSync(resultPath)) {
      throw new NotFoundException(`Result file for job ${jobId} not found`);
    }

    const stream = createReadStream(resultPath);
    return new StreamableFile(stream, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="result.${job.targetFormat}"`,
    });
  }

  private async findJobOrThrow(jobId: string): Promise<ConversionJob> {
    const job = await this.jobsRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
    return job;
  }

  private toDetailResponse(job: ConversionJob) {
    const response: Record<string, unknown> = {
      jobId: job.id,
      originalFileName: job.originalFileName,
      sourceFormat: job.sourceFormat,
      targetFormat: job.targetFormat,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };

    if (job.cloudConvertJobId) {
      response.cloudConvertJobId = job.cloudConvertJobId;
    }
    if (job.metadata) {
      response.metadata = job.metadata;
    }
    if (job.status === 'done') {
      response.downloadUrl = `${this.apiPublicUrl}/conversions/${job.id}/result`;
    }
    if (job.status === 'failed' && job.error) {
      response.error = job.error;
    }

    return response;
  }

  private parseMetadata(raw?: string): Record<string, unknown> | undefined {
    if (!raw?.trim()) return undefined;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new BadRequestException('metadata must be a JSON object');
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('metadata must be valid JSON');
    }
  }

  private extractFormat(filename: string): string {
    const extension = extname(filename).replace('.', '').toLowerCase();
    return extension || 'bin';
  }
}
