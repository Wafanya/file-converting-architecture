import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
import { QueueCapacityService } from './queue-capacity.service';
import { isAllowedTarget } from './supported-formats';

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
    private readonly queueCapacity: QueueCapacityService,
  ) {}

  async createJob(
    file: Express.Multer.File,
    targetFormat: string,
    userId: string,
    metadataRaw?: string,
  ): Promise<ConversionJob> {
    await this.queueCapacity.assertCanEnqueue(userId, 1);
    return this.saveQueuedJob(file, targetFormat, userId, metadataRaw);
  }

  async createBatchJobs(
    files: Express.Multer.File[],
    targetFormat: string,
    userId: string,
    metadataRaw?: string,
  ): Promise<ConversionJob[]> {
    if (!files.length) {
      throw new BadRequestException('At least one file is required');
    }
    const maxBatch = Number(process.env.MAX_BATCH_UPLOAD_SIZE ?? 50);
    if (files.length > maxBatch) {
      throw new BadRequestException(
        `Maximum ${maxBatch} files per batch upload`,
      );
    }

    await this.queueCapacity.assertCanEnqueue(userId, files.length);

    const jobs: ConversionJob[] = [];
    for (const file of files) {
      jobs.push(await this.saveQueuedJob(file, targetFormat, userId, metadataRaw, false));
    }

    await this.redisService.publishQueueTick();
    return jobs;
  }

  private async saveQueuedJob(
    file: Express.Multer.File,
    targetFormat: string,
    userId: string,
    metadataRaw?: string,
    notifyScheduler = true,
  ): Promise<ConversionJob> {
    const normalizedTarget = targetFormat.trim().toLowerCase();
    if (!normalizedTarget) {
      throw new BadRequestException('targetFormat is required');
    }

    const metadata = this.parseMetadata(metadataRaw);

    const jobId = uuidv4();
    const sourceFormat = this.extractFormat(file.originalname);
    if (!isAllowedTarget(sourceFormat, normalizedTarget)) {
      throw new BadRequestException(
        `Conversion ${sourceFormat} → ${normalizedTarget} is not in supported formats. GET /conversions/formats/${sourceFormat}`,
      );
    }

    const jobDir = join(this.uploadsDir, jobId);
    await mkdir(jobDir, { recursive: true });

    const inputFileName = `input${extname(file.originalname) || `.${sourceFormat}`}`;
    const inputPath = join(jobDir, inputFileName);
    await writeFile(inputPath, file.buffer);

    const job = this.jobsRepository.create({
      id: jobId,
      userId,
      originalFileName: file.originalname,
      sourceFormat,
      targetFormat: normalizedTarget,
      status: 'queued',
      inputFilePath: inputPath,
      metadata,
    });

    const savedJob = await this.jobsRepository.save(job);

    await this.redisService.publishJobUpdated({
      event: 'job.updated',
      jobId: savedJob.id,
      status: 'queued',
    });

    if (notifyScheduler) {
      await this.redisService.publishQueueTick();
    }

    return savedJob;
  }

  async listJobs(userId: string): Promise<Record<string, unknown>[]> {
    const jobs = await this.jobsRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    return jobs.map((job) => ({
      jobId: job.id,
      userId: job.userId,
      sourceFormat: job.sourceFormat,
      targetFormat: job.targetFormat,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
    }));
  }

  async getJobDetail(jobId: string, userId: string) {
    const job = await this.findOwnedJobOrThrow(jobId, userId);
    return this.toDetailResponse(job);
  }

  async getJobStatus(jobId: string, userId: string) {
    const job = await this.findOwnedJobOrThrow(jobId, userId);
    const response: Record<string, unknown> = {
      jobId: job.id,
      userId: job.userId,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };

    if (job.status === 'queued') {
      const queueInfo = await this.getQueueInfo(job);
      Object.assign(response, queueInfo);
    }

    if (job.status === 'done') {
      response.downloadUrl = `${this.apiPublicUrl}/conversions/${job.id}/result`;
    }

    if (job.status === 'failed' && job.error) {
      response.error = job.error;
    }

    return response;
  }

  async cancelJob(jobId: string, userId: string) {
    const job = await this.findOwnedJobOrThrow(jobId, userId);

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
    await this.redisService.publishQueueTick();

    return {
      jobId,
      status: 'failed',
      message: 'Job cancelled',
    };
  }

  async getJobResult(jobId: string, userId: string) {
    const job = await this.findOwnedJobOrThrow(jobId, userId);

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

  async assertJobAccess(jobId: string, userId: string): Promise<void> {
    await this.findOwnedJobOrThrow(jobId, userId);
  }

  private async findOwnedJobOrThrow(
    jobId: string,
    userId: string,
  ): Promise<ConversionJob> {
    const job = await this.findJobOrThrow(jobId);
    if (job.userId !== userId) {
      throw new ForbiddenException('Access denied');
    }
    return job;
  }

  private async findJobOrThrow(jobId: string): Promise<ConversionJob> {
    const job = await this.jobsRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }
    return job;
  }

  private async getQueueInfo(job: ConversionJob) {
    const ahead = await this.jobsRepository
      .createQueryBuilder('j')
      .where('j.status = :status', { status: 'queued' })
      .andWhere('j.createdAt < :createdAt', { createdAt: job.createdAt })
      .getCount();

    const userQueued = await this.jobsRepository.count({
      where: { userId: job.userId, status: 'queued' },
    });

    const distinctUsers = await this.jobsRepository
      .createQueryBuilder('j')
      .select('COUNT(DISTINCT j.userId)', 'count')
      .where('j.status = :status', { status: 'queued' })
      .getRawOne<{ count: string }>();

    return {
      queuePosition: ahead + 1,
      jobsAhead: ahead,
      userQueuedJobs: userQueued,
      activeUsersInQueue: Number(distinctUsers?.count ?? 1),
      message: 'Job accepted and queued for fair processing',
    };
  }

  private toDetailResponse(job: ConversionJob) {
    const response: Record<string, unknown> = {
      jobId: job.id,
      userId: job.userId,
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
      const metadata = { ...(parsed as Record<string, unknown>) };
      delete metadata.userId;
      return Object.keys(metadata).length ? metadata : undefined;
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
