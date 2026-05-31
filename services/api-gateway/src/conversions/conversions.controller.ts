import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConversionsService } from './conversions.service';
import { CreateConversionDto } from './dto/create-conversion.dto';

@Controller('conversions')
export class ConversionsController {
  constructor(private readonly conversionsService: ConversionsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async createConversion(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateConversionDto,
  ) {
    if (!file) {
      throw new BadRequestException('file is required');
    }

    const job = await this.conversionsService.createJob(file, dto.targetFormat);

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
}
