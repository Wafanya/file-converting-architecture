import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversionsController } from './conversions.controller';
import { ConversionsService } from './conversions.service';
import { ConversionJob } from './entities/conversion-job.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ConversionJob])],
  controllers: [ConversionsController],
  providers: [ConversionsService],
})
export class ConversionsModule {}
