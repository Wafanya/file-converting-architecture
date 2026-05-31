import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppModule } from './app.module';

function resolvePublicDir(): string {
  const candidates = [
    join(__dirname, '..', 'public'),
    join(__dirname, 'public'),
    join(process.cwd(), 'public'),
  ];
  return candidates.find((dir) => existsSync(dir)) ?? candidates[0];
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors();
  app.useStaticAssets(resolvePublicDir());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`api-gateway listening on port ${port}`);
  console.log(`demo UI: http://localhost:${port}/demo`);
}

bootstrap();
