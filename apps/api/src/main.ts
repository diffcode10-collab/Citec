import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();

  const puerto = Number(app.get(ConfigService).get('API_PORT') ?? 3310);
  await app.listen(puerto);
  new Logger('Inicio').log(`API de CITEC en http://localhost:${puerto}/api`);
}

void bootstrap();
