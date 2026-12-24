import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;
export const DIAS_SESION = 7;
/** La app de campo trabaja días sin señal: su sesión dura más y no rota (REQ-101). */
export const DIAS_SESION_CAMPO = 30;

/** Por dónde entra el usuario: el sistema web o la app de campo. */
export type Canal = 'web' | 'campo';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const incluirBases = { bases: { include: { base: true } } } as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly bitacora: BitacoraService,
  ) {}

  async iniciarSesion(usuario: string, clave: string, agente?: string, canal: Canal = 'web') {
    const registro = await this.prisma.usuario.findUnique({
      where: { usuario: usuario.trim().toLowerCase() },
      include: incluirBases,
    });

    // Mismo mensaje si el usuario no existe o la clave es incorrecta.
    const invalido = new UnauthorizedException('Usuario o contraseña incorrectos');
    if (!registro || !registro.activo) throw invalido;

    if (registro.bloqueadoHasta && registro.bloqueadoHasta > new Date()) {
      throw new ForbiddenException(
        `Cuenta bloqueada por intentos fallidos. Intenta de nuevo en ${MINUTOS_BLOQUEO} minutos`,
      );
    }

    if (!(await argon2.verify(registro.claveHash, clave))) {
      const intentos = registro.intentosFallidos + 1;
      const bloquear = intentos >= MAX_INTENTOS;
      await this.prisma.usuario.update({
        where: { id: registro.id },
        data: {
          intentosFallidos: bloquear ? 0 : intentos,
          bloqueadoHasta: bloquear ? new Date(Date.now() + MINUTOS_BLOQUEO * 60_000) : null,
        },
      });
      if (bloquear) {
        await this.bitacora.registrar({
          entidad: 'Usuario',
          entidadId: registro.id,
          accion: 'BLOQUEO',
          motivo: `${MAX_INTENTOS} intentos fallidos`,
        });
      }
      throw invalido;
    }

    // Después de validar la clave, para no revelar qué usuarios existen.
    this.exigirCanal(registro.rol, canal);

    await this.prisma.usuario.update({
      where: { id: registro.id },
      data: { intentosFallidos: 0, bloqueadoHasta: null, ultimoAcceso: new Date() },
    });

    const sesion = this.aSesion(registro);
    return {
      accessToken: await this.firmar(sesion),
      refreshToken: await this.crearSesion(
        registro.id,
        agente,
        canal === 'campo' ? DIAS_SESION_CAMPO : DIAS_SESION,
      ),
      usuario: this.aRespuesta(sesion, registro.debeCambiarClave),
    };
  }

  /** Rota el refresh token: el anterior queda revocado. */
  async renovar(refreshToken: string | undefined, agente?: string) {
    if (!refreshToken) throw new UnauthorizedException('Sesión no válida');

    const sesionBd = await this.prisma.sesion.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { usuario: { include: incluirBases } },
    });
    if (
      !sesionBd ||
      sesionBd.revocadaEn ||
      sesionBd.expiraEn < new Date() ||
      !sesionBd.usuario.activo ||
      sesionBd.usuario.rol === 'CAMPO'
    ) {
      throw new UnauthorizedException('Sesión no válida');
    }

    await this.prisma.sesion.update({
      where: { id: sesionBd.id },
      data: { revocadaEn: new Date() },
    });

    const sesion = this.aSesion(sesionBd.usuario);
    return {
      accessToken: await this.firmar(sesion),
      refreshToken: await this.crearSesion(sesionBd.usuarioId, agente),
      usuario: this.aRespuesta(sesion, sesionBd.usuario.debeCambiarClave),
    };
  }

  /**
   * Renueva la sesión de la app de campo (REQ-101). A diferencia de la web, el token de refresco
   * **no rota**: si la respuesta se pierde por falta de señal, el teléfono sigue teniendo un token
   * válido. Cada renovación corre el vencimiento otros `DIAS_SESION_CAMPO` días.
   */
  async renovarCampo(refreshToken: string) {
    const sesionBd = await this.prisma.sesion.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { usuario: { include: incluirBases } },
    });
    if (
      !sesionBd ||
      sesionBd.revocadaEn ||
      sesionBd.expiraEn < new Date() ||
      !sesionBd.usuario.activo ||
      sesionBd.usuario.rol !== 'CAMPO'
    ) {
      throw new UnauthorizedException('Sesión no válida');
    }
    await this.prisma.sesion.update({
      where: { id: sesionBd.id },
      data: { expiraEn: new Date(Date.now() + DIAS_SESION_CAMPO * 86_400_000) },
    });
    const sesion = this.aSesion(sesionBd.usuario);
    return {
      accessToken: await this.firmar(sesion),
      usuario: this.aRespuesta(sesion, sesionBd.usuario.debeCambiarClave),
    };
  }

  private exigirCanal(rol: UsuarioSesion['rol'], canal: Canal) {
    if (canal === 'web' && rol === 'CAMPO') {
      throw new ForbiddenException(
        'Tu usuario es de la app de campo: ingresa desde la aplicación del teléfono',
      );
    }
    if (canal === 'campo' && rol !== 'CAMPO') {
      throw new ForbiddenException('La app de campo es solo para los líderes de cuadrilla');
    }
  }

  async cerrarSesion(refreshToken: string | undefined) {
    if (!refreshToken) return;
    await this.prisma.sesion.updateMany({
      where: { tokenHash: hashToken(refreshToken), revocadaEn: null },
      data: { revocadaEn: new Date() },
    });
  }

  /**
   * Cambia la clave y cierra las demás sesiones del usuario. Si se indica el refresh token
   * de la sesión actual, esa se conserva para que quien cambia la clave siga trabajando.
   */
  async cambiarClave(
    usuarioId: number,
    claveActual: string,
    claveNueva: string,
    refreshTokenActual?: string,
  ) {
    const registro = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    if (!(await argon2.verify(registro.claveHash, claveActual))) {
      // 400 y no 401: el cliente reintenta con refresh ante un 401 y cerraría la sesión.
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    if (await argon2.verify(registro.claveHash, claveNueva)) {
      throw new BadRequestException('La contraseña nueva debe ser distinta de la actual');
    }
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { claveHash: await argon2.hash(claveNueva), debeCambiarClave: false },
    });
    // Cambiar la clave cierra las demás sesiones (no la actual).
    await this.prisma.sesion.updateMany({
      where: {
        usuarioId,
        revocadaEn: null,
        ...(refreshTokenActual ? { NOT: { tokenHash: hashToken(refreshTokenActual) } } : {}),
      },
      data: { revocadaEn: new Date() },
    });
    await this.bitacora.registrar({
      entidad: 'Usuario',
      entidadId: usuarioId,
      accion: 'CAMBIO_CLAVE',
      usuarioId,
    });
  }

  private firmar(sesion: UsuarioSesion) {
    const { id, ...resto } = sesion;
    return this.jwt.signAsync({ sub: id, ...resto });
  }

  private async crearSesion(usuarioId: number, agente?: string, dias = DIAS_SESION) {
    const token = randomBytes(48).toString('base64url');
    await this.prisma.sesion.create({
      data: {
        usuarioId,
        tokenHash: hashToken(token),
        expiraEn: new Date(Date.now() + dias * 86_400_000),
        agente: agente?.slice(0, 300),
      },
    });
    return token;
  }

  private aSesion(registro: {
    id: number;
    usuario: string;
    nombre: string;
    rol: UsuarioSesion['rol'];
    personaId: number | null;
    bases: { base: { id: number; codigo: string } }[];
  }): UsuarioSesion {
    return {
      id: registro.id,
      usuario: registro.usuario,
      nombre: registro.nombre,
      rol: registro.rol,
      baseIds: registro.bases.map((b) => b.base.id),
      bases: registro.bases.map((b) => b.base.codigo),
      ...(registro.personaId !== null && { personaId: registro.personaId }),
    };
  }

  private aRespuesta(sesion: UsuarioSesion, debeCambiarClave: boolean) {
    return { ...sesion, debeCambiarClave };
  }
}
