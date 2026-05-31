import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversionJob } from '../jobs/conversion-job.entity';
import { CloudConvertService } from './cloudconvert.service';
import { ConversionProcessor } from './conversion.processor';
import { FairQueueScheduler } from './fair-queue.scheduler';

@Module({
  imports: [TypeOrmModule.forFeature([ConversionJob])],
  providers: [CloudConvertService, ConversionProcessor, FairQueueScheduler],
})
export class ConversionModule {}
