import {
  BadRequestException,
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
  ) {}

  async createJob(
    file: Express.Multer.File,
    targetFormat: string,
  ): Promise<ConversionJob> {
    const normalizedTarget = targetFormat.trim().toLowerCase();
    if (!normalizedTarget) {
      throw new BadRequestException('targetFormat is required');
    }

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

  async getJobStatus(jobId: string) {
    const job = await this.jobsRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }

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

  async getJobResult(jobId: string) {
    const job = await this.jobsRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }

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

  private extractFormat(filename: string): string {
    const extension = extname(filename).replace('.', '').toLowerCase();
    return extension || 'bin';
  }
}
