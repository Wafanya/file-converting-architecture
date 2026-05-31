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
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtOrAnonymousGuard } from '../auth/jwt-or-anonymous.guard';
import { ConversionsService } from './conversions.service';
import { CreateConversionDto } from './dto/create-conversion.dto';

@Controller('conversions')
@UseGuards(JwtOrAnonymousGuard)
export class ConversionsController {
  private readonly notificationBase =
    process.env.NOTIFICATION_SERVICE_URL?.replace(/\/health$/, '') ??
    'http://notification-service:3002';

  constructor(private readonly conversionsService: ConversionsService) {}

  @Get()
  listJobs(@CurrentUser() user: AuthUser) {
    return this.conversionsService.listJobs(user.userId);
  }

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async createConversion(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateConversionDto,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) {
      throw new BadRequestException('file is required');
    }

    const job = await this.conversionsService.createJob(
      file,
      dto.targetFormat,
      user.userId,
      dto.metadata,
    );

    const status = await this.conversionsService.getJobStatus(job.id, user.userId);
    return {
      jobId: job.id,
      status: job.status,
      userId: job.userId,
      ...('queuePosition' in status ? { queuePosition: status.queuePosition, message: status.message } : {}),
    };
  }

  /** Upload up to 50 files at once — all accepted into fair queue, no per-file 429. */
  @Post('batch')
  @UseInterceptors(FilesInterceptor('files', 50))
  async createBatch(
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: CreateConversionDto,
    @CurrentUser() user: AuthUser,
  ) {
    const jobs = await this.conversionsService.createBatchJobs(
      files,
      dto.targetFormat,
      user.userId,
      dto.metadata,
    );

    return {
      userId: user.userId,
      accepted: jobs.length,
      message: `${jobs.length} file(s) accepted and queued for fair processing`,
      jobs: jobs.map((j) => ({ jobId: j.id, status: j.status })),
    };
  }

  @Get(':jobId/status')
  getStatus(@Param('jobId') jobId: string, @CurrentUser() user: AuthUser) {
    return this.conversionsService.getJobStatus(jobId, user.userId);
  }

  @Get(':jobId/result')
  getResult(@Param('jobId') jobId: string, @CurrentUser() user: AuthUser) {
    return this.conversionsService.getJobResult(jobId, user.userId);
  }

  @Get(':jobId/events')
  async proxyEvents(
    @Param('jobId') jobId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    await this.conversionsService.assertJobAccess(jobId, user.userId);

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
  cancelJob(@Param('jobId') jobId: string, @CurrentUser() user: AuthUser) {
    return this.conversionsService.cancelJob(jobId, user.userId);
  }

  @Delete(':jobId')
  deleteJob(@Param('jobId') jobId: string, @CurrentUser() user: AuthUser) {
    return this.conversionsService.cancelJob(jobId, user.userId);
  }

  @Get(':jobId')
  getJob(@Param('jobId') jobId: string, @CurrentUser() user: AuthUser) {
    return this.conversionsService.getJobDetail(jobId, user.userId);
  }
}
