import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { ConversionsModule } from './conversions/conversions.module';
import { DemoModule } from './demo/demo.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';
import { ConversionJob } from './conversions/entities/conversion-job.entity';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [ConversionJob],
      synchronize: true,
    }),
    RedisModule,
    AuthModule,
    HealthModule,
    ConversionsModule,
    DemoModule,
  ],
})
export class AppModule {}
