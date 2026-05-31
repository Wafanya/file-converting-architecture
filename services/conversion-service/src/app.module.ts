import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversionModule } from './conversion/conversion.module';
import { HealthModule } from './health/health.module';
import { ConversionJob } from './jobs/conversion-job.entity';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [ConversionJob],
      synchronize: true,
    }),
    RedisModule,
    HealthModule,
    ConversionModule,
  ],
})
export class AppModule {}
