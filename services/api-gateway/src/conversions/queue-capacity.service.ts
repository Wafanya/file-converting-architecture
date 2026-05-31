import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversionJob } from '../conversions/entities/conversion-job.entity';

/** Accepts uploads into queue — rejects only abusive queue depth, not batch size. */
@Injectable()
export class QueueCapacityService {
  private readonly maxQueuedPerUser = Number(
    process.env.MAX_QUEUED_JOBS_PER_USER ?? 100,
  );
  private readonly maxQueuedTotal = Number(
    process.env.MAX_QUEUED_JOBS_TOTAL ?? 500,
  );

  constructor(
    @InjectRepository(ConversionJob)
    private readonly jobsRepository: Repository<ConversionJob>,
  ) {}

  async assertCanEnqueue(userId: string, incomingCount = 1): Promise<void> {
    const userQueued = await this.jobsRepository.count({
      where: { userId, status: 'queued' },
    });
    if (userQueued + incomingCount > this.maxQueuedPerUser) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Queue limit per user exceeded (max ${this.maxQueuedPerUser} queued jobs). Wait for current jobs to finish.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const totalQueued = await this.jobsRepository.count({
      where: { status: 'queued' },
    });
    if (totalQueued + incomingCount > this.maxQueuedTotal) {
      throw new HttpException(
        {
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          message: 'System queue is full. Please try again later.',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
