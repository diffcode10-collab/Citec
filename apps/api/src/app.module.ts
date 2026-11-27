import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [
    // El .env vive en la raíz del monorepo; en producción se usan variables del contenedor.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
