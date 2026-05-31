import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ConversionsService } from './conversions.service';
import { CreateConversionDto } from './dto/create-conversion.dto';

@Controller('conversions')
export class ConversionsController {
  private readonly notificationBase =
    process.env.NOTIFICATION_SERVICE_URL?.replace(/\/health$/, '') ??
    'http://notification-service:3002';

  constructor(private readonly conversionsService: ConversionsService) {}

  @Get()
  listJobs() {
    return this.conversionsService.listJobs();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async createConversion(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateConversionDto,
  ) {
    if (!file) {
      throw new BadRequestException('file is required');
    }

    const job = await this.conversionsService.createJob(
      file,
      dto.targetFormat,
      dto.metadata,
    );

    return {
      jobId: job.id,
      status: job.status,
    };
  }

  @Get(':jobId/status')
  getStatus(@Param('jobId') jobId: string) {
    return this.conversionsService.getJobStatus(jobId);
  }

  @Get(':jobId/result')
  getResult(@Param('jobId') jobId: string) {
    return this.conversionsService.getJobResult(jobId);
  }

  /** SSE proxy — homework examples use localhost:3000 */
  @Get(':jobId/events')
  async proxyEvents(@Param('jobId') jobId: string, @Res() res: Response) {
    const upstreamUrl = `${this.notificationBase}/conversions/${jobId}/events`;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { Accept: 'text/event-stream' },
      });

      if (!upstream.ok || !upstream.body) {
        res.write(`event: failed\ndata: ${JSON.stringify({ jobId, error: 'SSE upstream unavailable' })}\n\n`);
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(decoder.decode(value, { stream: true }));
      }
    } catch {
      res.write(`event: failed\ndata: ${JSON.stringify({ jobId, error: 'SSE connection failed' })}\n\n`);
    } finally {
      res.end();
    }
  }

  @Post(':jobId/cancel')
  cancelJob(@Param('jobId') jobId: string) {
    return this.conversionsService.cancelJob(jobId);
  }

  @Delete(':jobId')
  deleteJob(@Param('jobId') jobId: string) {
    return this.conversionsService.cancelJob(jobId);
  }

  @Get(':jobId')
  getJob(@Param('jobId') jobId: string) {
    return this.conversionsService.getJobDetail(jobId);
  }
}
