import { Controller, Param, Sse } from '@nestjs/common';
import { Observable, filter, map } from 'rxjs';
import { JobUpdatedEvent } from '../common/events';
import { RedisService } from '../redis/redis.service';

@Controller('conversions')
export class EventsController {
  constructor(private readonly redisService: RedisService) {}

  @Sse(':jobId/events')
  streamEvents(@Param('jobId') jobId: string): Observable<MessageEvent> {
    return this.redisService.jobUpdated$.pipe(
      filter((event) => event.jobId === jobId),
      map((event) => this.toMessageEvent(event)),
    );
  }

  private toMessageEvent(event: JobUpdatedEvent): MessageEvent {
    if (event.status === 'done') {
      return {
        type: 'completed',
        data: {
          jobId: event.jobId,
          status: 'done',
          downloadUrl: event.downloadUrl,
        },
      } as MessageEvent;
    }

    if (event.status === 'failed') {
      return {
        type: 'failed',
        data: {
          jobId: event.jobId,
          status: 'failed',
          error: event.error ?? 'Conversion failed',
        },
      } as MessageEvent;
    }

    return {
      type: 'status',
      data: {
        jobId: event.jobId,
        status: event.status,
      },
    } as MessageEvent;
  }
}
