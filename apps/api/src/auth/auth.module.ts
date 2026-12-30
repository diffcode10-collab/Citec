import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { AccesosService } from './accesos.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { PermisosController } from './permisos.controller.js';
import { PermisosService } from './permisos.service.js';
import { RecuperacionService } from './recuperacion.service.js';

@Global()
@Module({
  imports: [
    NotificacionesModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
    }),
  ],
  controllers: [AuthController, PermisosController],
  providers: [
    AuthService,
    AccesosService,
    RecuperacionService,
    PermisosService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [JwtModule, PermisosService, AuthService, AccesosService],
})
export class AuthModule {}
