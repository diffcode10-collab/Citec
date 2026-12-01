import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Detrás de Caddy: la IP real del cliente viene en X-Forwarded-For (un solo proxy).
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.enableShutdownHooks();

  const puerto = Number(app.get(ConfigService).get('API_PORT') ?? 3310);
  await app.listen(puerto);
  new Logger('Inicio').log(`API de CITEC en http://localhost:${puerto}/api`);
}

void bootstrap();
