import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversionJob } from '../jobs/conversion-job.entity';
import { CloudConvertService } from './cloudconvert.service';
import { ConversionProcessor } from './conversion.processor';

@Module({
  imports: [TypeOrmModule.forFeature([ConversionJob])],
  providers: [CloudConvertService, ConversionProcessor],
})
export class ConversionModule {}
