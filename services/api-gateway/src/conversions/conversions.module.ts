import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ConversionsController } from './conversions.controller';
import { FormatsController } from './formats.controller';
import { ConversionsService } from './conversions.service';
import { ConversionJob } from './entities/conversion-job.entity';
import { QueueCapacityService } from './queue-capacity.service';

@Module({
  imports: [TypeOrmModule.forFeature([ConversionJob]), AuthModule],
  controllers: [FormatsController, ConversionsController],
  providers: [ConversionsService, QueueCapacityService],
})
export class ConversionsModule {}
