import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { BitacoraService } from '../bitacora/bitacora.service.js';
import { UsuarioSesion } from '../comun/sesion.js';
import { ResultadoAcceso } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccesosService, type Origen } from './accesos.service.js';
import { LimiteIntentos } from './limite-intentos.js';

export const MAX_INTENTOS = 5;
export const MINUTOS_BLOQUEO = 15;
/** Fallos de ingreso por conexión cada 15 minutos: holgado para una oficina que comparte salida. */
export const MAX_FALLOS_POR_CONEXION = 30;
export const DIAS_SESION = 7;
/** La app de campo trabaja días sin señal: su sesión dura más y no rota (REQ-101). */
export const DIAS_SESION_CAMPO = 30;

/** Por dónde entra el usuario: el sistema web o la app de campo. */
export type Canal = 'web' | 'campo';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const nuevoToken = () => randomBytes(48).toString('base64url');

const MENSAJE_INVALIDO = `Usuario o contraseña incorrectos. Tras ${MAX_INTENTOS} intentos fallidos, el ingreso se pausa ${MINUTOS_BLOQUEO} minutos`;

/** Se compara cuando el usuario no existe, para que responder tarde lo mismo. */
const HASH_SENUELO = argon2.hash(randomBytes(16).toString('hex'));

interface RegistroUsuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: UsuarioSesion['rol'];
  personaId: number | null;
  bases: { base: { id: number; codigo: string } }[];
}

const incluirBases = { bases: { include: { base: true } } } as const;

@Injectable()
export class AuthService {
  private readonly limite = new LimiteIntentos(MAX_FALLOS_POR_CONEXION, MINUTOS_BLOQUEO);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly bitacora: BitacoraService,
    private readonly accesos: AccesosService,
    private readonly config: ConfigService,
  ) {}

  async iniciarSesion(usuario: string, clave: string, origen: Origen = {}, canal: Canal = 'web') {
    this.limite.tomar(origen.ip);
    const registro = await this.prisma.usuario.findUnique({
      where: { usuario: usuario.trim().toLowerCase() },
      include: incluirBases,
    });

    // Mismo mensaje y mismo trabajo si el usuario no existe, está inactivo o bloqueado, o si la
    // clave es incorrecta: la respuesta no revela qué cuentas existen (REQ-128).
    const invalido = new UnauthorizedException(MENSAJE_INVALIDO);
    if (!registro) {
      await argon2.verify(await HASH_SENUELO, clave);
      throw invalido;
    }

    // La temporal llegó al correo del titular: entra aunque la cuenta esté bloqueada.
    if (registro.activo && (await this.esClaveTemporal(registro, clave))) {
      await this.exigirCanal(registro, canal, origen);
      await this.usarClaveTemporal(registro.id, registro.claveTemporalHash!, invalido);
      await this.accesos.registrar(registro.id, ResultadoAcceso.INGRESO_TEMPORAL, origen);
      return this.abrirSesion(registro, true, origen, canal);
    }

    const correcta = await argon2.verify(registro.claveHash, clave);
    if (!registro.activo) {
      await this.accesos.registrar(registro.id, ResultadoAcceso.USUARIO_INACTIVO, origen);
      throw invalido;
    }
    if (registro.bloqueadoHasta && registro.bloqueadoHasta > new Date()) {
      // Ni con la clave correcta se avisa: diría cuál es a quien la está adivinando.
      await this.accesos.registrar(registro.id, ResultadoAcceso.CUENTA_BLOQUEADA, origen);
      throw invalido;
    }
    if (!correcta) {
      await this.contarFallo(registro.id, origen);
      throw invalido;
    }

    // Después de validar la clave, para no revelar qué usuarios existen.
    await this.exigirCanal(registro, canal, origen);
    await this.prisma.usuario.update({
      where: { id: registro.id },
      data: {
        intentosFallidos: 0,
        bloqueadoHasta: null,
        ultimoAcceso: new Date(),
        claveTemporalHash: null,
        claveTemporalExpira: null,
      },
    });
    await this.accesos.registrar(registro.id, ResultadoAcceso.INGRESO, origen);
    return this.abrirSesion(registro, registro.debeCambiarClave, origen, canal);
  }

  private async abrirSesion(
    registro: RegistroUsuario,
    debeCambiarClave: boolean,
    origen: Origen,
    canal: Canal,
  ) {
    const { id, token } = await this.crearSesion(
      registro.id,
      origen,
      canal === 'campo' ? DIAS_SESION_CAMPO : DIAS_SESION,
    );
    this.limite.devolver(origen.ip);
    return {
      accessToken: await this.firmar(registro.id, id),
      refreshToken: token,
      usuario: this.aRespuesta(this.aSesion(registro), debeCambiarClave),
    };
  }

  /** Suma el fallo en la base de datos, para que intentos simultáneos no se pierdan. */
  private async contarFallo(usuarioId: number, origen: Origen) {
    const { intentosFallidos } = await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: { intentosFallidos: { increment: 1 } },
      select: { intentosFallidos: true },
    });
    await this.accesos.registrar(usuarioId, ResultadoAcceso.CLAVE_INCORRECTA, origen);
    if (intentosFallidos < MAX_INTENTOS) return;
    await this.prisma.usuario.update({
      where: { id: usuarioId },
      data: {
        intentosFallidos: 0,
        bloqueadoHasta: new Date(Date.now() + MINUTOS_BLOQUEO * 60_000),
      },
    });
    await this.bitacora.registrar({
      entidad: 'Usuario',
      entidadId: usuarioId,
      accion: 'BLOQUEO',
      motivo: `${MAX_INTENTOS} intentos fallidos`,
    });
  }

  private async esClaveTemporal(
    registro: { claveTemporalHash: string | null; claveTemporalExpira: Date | null },
    clave: string,
  ) {
    const { claveTemporalHash: hash, claveTemporalExpira: expira } = registro;
    if (!hash || !expira || expira < new Date()) return false;
    return argon2.verify(hash, clave.trim());
  }

  /** La temporal pasa a ser la clave (de un solo uso: hay que cambiarla) y cierra las sesiones. */
  private async usarClaveTemporal(usuarioId: number, hash: string, invalido: Error) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, claveTemporalHash: hash },
        data: {
          claveHash: hash,
          debeCambiarClave: true,
          claveTemporalHash: null,
          claveTemporalExpira: null,
          intentosFallidos: 0,
          bloqueadoHasta: null,
          ultimoAcceso: new Date(),
        },
      });
      if (count === 0) throw invalido;
      await tx.sesion.updateMany({
        where: { usuarioId, revocadaEn: null },
        data: { revocadaEn: new Date() },
      });
      await this.bitacora.registrar(
        {
          entidad: 'Usuario',
          entidadId: usuarioId,
          accion: 'CLAVE_TEMPORAL',
          motivo: 'Ingresó con la contraseña temporal enviada a su correo',
          usuarioId,
        },
        tx,
      );
    });
  }

  /** Usuario de una sesión vigente, tal como está ahora en la base de datos (REQ-128). */
  async sesionVigente(sesionId: string) {
    const sesion = await this.prisma.sesion.findUnique({
      where: { id: sesionId },
      include: { usuario: { include: incluirBases } },
    });
    if (!sesion || sesion.revocadaEn || sesion.expiraEn < new Date() || !sesion.usuario.activo) {
      return null;
    }
    return {
      usuario: { ...this.aSesion(sesion.usuario), sesionId } satisfies UsuarioSesion,
      debeCambiarClave: sesion.usuario.debeCambiarClave,
    };
  }

  /**
   * Rota el refresh token de la sesión web. El anterior vale hasta que se use el nuevo, y
   * entrega ese mismo token nuevo: así siguen dentro dos pestañas que renuevan a la vez y quien
   * recarga la página antes de recibir la respuesta (REQ-128).
   */
  async renovar(refreshToken: string | undefined, origen: Origen = {}) {
    if (!refreshToken) throw new UnauthorizedException('Sesión no válida');
    const hash = hashToken(refreshToken);
    const ahora = new Date();

    const nuevo = this.siguienteToken(refreshToken);
    const { count } = await this.prisma.sesion.updateMany({
      where: {
        tokenHash: hash,
        revocadaEn: null,
        expiraEn: { gt: ahora },
        usuario: { activo: true, rol: { not: 'CAMPO' } },
      },
      data: {
        tokenHash: hashToken(nuevo),
        tokenAnteriorHash: hash,
        expiraEn: new Date(ahora.getTime() + DIAS_SESION * 86_400_000),
        ultimoUsoEn: ahora,
        ip: origen.ip?.slice(0, 45),
        agente: origen.agente?.slice(0, 300),
      },
    });
    const sesionBd = await this.prisma.sesion.findFirst({
      where:
        count > 0
          ? { tokenHash: hashToken(nuevo) }
          : {
              tokenAnteriorHash: hash,
              revocadaEn: null,
              expiraEn: { gt: ahora },
              usuario: { activo: true, rol: { not: 'CAMPO' } },
            },
      include: { usuario: { include: incluirBases } },
    });
    if (!sesionBd) throw new UnauthorizedException('Sesión no válida');
    return {
      accessToken: await this.firmar(sesionBd.usuarioId, sesionBd.id),
      refreshToken: nuevo,
      usuario: this.aRespuesta(this.aSesion(sesionBd.usuario), sesionBd.usuario.debeCambiarClave),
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
      data: {
        expiraEn: new Date(Date.now() + DIAS_SESION_CAMPO * 86_400_000),
        ultimoUsoEn: new Date(),
      },
    });
    return {
      accessToken: await this.firmar(sesionBd.usuarioId, sesionBd.id),
      usuario: this.aRespuesta(this.aSesion(sesionBd.usuario), sesionBd.usuario.debeCambiarClave),
    };
  }

  private async exigirCanal(
    { id, rol }: { id: number; rol: UsuarioSesion['rol'] },
    canal: Canal,
    origen: Origen,
  ) {
    if ((canal === 'campo') !== (rol === 'CAMPO')) {
      await this.accesos.registrar(id, ResultadoAcceso.CANAL_INCORRECTO, origen);
    }
    if (canal === 'web' && rol === 'CAMPO') {
      throw new ForbiddenException(
        'Tu usuario es de la app de campo: ingresa desde la aplicación del teléfono',
      );
    }
    if (canal === 'campo' && rol !== 'CAMPO') {
      throw new ForbiddenException('La app de campo es solo para los técnicos de cuadrilla');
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
   * Cambia la clave y cierra las demás sesiones del usuario. Se conserva la sesión desde la que
   * se cambia, para que siga trabajando.
   */
  async cambiarClave(
    { id: usuarioId, sesionId }: UsuarioSesion,
    claveActual: string,
    claveNueva: string,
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
      data: {
        claveHash: await argon2.hash(claveNueva),
        debeCambiarClave: false,
        claveTemporalHash: null,
        claveTemporalExpira: null,
      },
    });
    // Cambiar la clave cierra las demás sesiones (no la actual).
    await this.prisma.sesion.updateMany({
      where: {
        usuarioId,
        revocadaEn: null,
        ...(sesionId && { id: { not: sesionId } }),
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

  /** Se deriva del anterior con el secreto del servidor: repetir la renovación da el mismo. */
  private siguienteToken(anterior: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update(`refresh:${anterior}`)
      .digest('base64url');
  }

  /** El token solo identifica la sesión: rol, bases y estado se leen en cada petición. */
  private firmar(usuarioId: number, sesionId: string) {
    return this.jwt.signAsync({ sub: usuarioId, sid: sesionId });
  }

  private async crearSesion(usuarioId: number, origen: Origen, dias: number) {
    const token = nuevoToken();
    const { id } = await this.prisma.sesion.create({
      data: {
        usuarioId,
        tokenHash: hashToken(token),
        expiraEn: new Date(Date.now() + dias * 86_400_000),
        agente: origen.agente?.slice(0, 300),
        ip: origen.ip?.slice(0, 45),
      },
      select: { id: true },
    });
    return { id, token };
  }

  private aSesion(registro: RegistroUsuario): UsuarioSesion {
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
