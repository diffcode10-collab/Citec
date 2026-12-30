import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_FALLOS_POR_CONEXION, MAX_INTENTOS } from '../src/auth/auth.service.js';
import {
  MAX_RECUPERACIONES_POR_CONEXION,
  RecuperacionService,
} from '../src/auth/recuperacion.service.js';
import {
  TRANSPORTE_CORREO,
  type MensajeCorreo,
  type TransporteCorreo,
} from '../src/notificaciones/transporte-correo.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, CLAVE_PRUEBA, crearApp, crearUsuarioConToken, unico } from './util.js';

const CLAVE_NUEVA = 'otra-clave-segura-456';

describe('Mejoras de acceso (REQ-128)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let enviados: MensajeCorreo[];
  let configurado: boolean;
  let falla: boolean;
  const http = () => request(app.getHttpServer());
  const entrar = (usuario: string, clave: string) =>
    http().post('/api/auth/login').send({ usuario, clave });
  const pedir = async (usuario: string) => {
    const respuesta = await http().post('/api/auth/recuperar').send({ usuario });
    await app.get(RecuperacionService).terminarPendientes();
    return respuesta;
  };
  const claveDelCorreo = () => /Contraseña temporal: (\S+)/.exec(enviados.at(-1)!.texto)![1]!;
  const conCorreo = async (
    rol: Parameters<typeof crearUsuarioConToken>[2] = 'ANALISTA',
    correo: string | null = `${unico('correo')}@ejemplo.test`,
  ) => {
    const usuario = await crearUsuarioConToken(app, prisma, rol);
    await prisma.usuario.update({ where: { id: usuario.id }, data: { correo } });
    return { ...usuario, correo };
  };
  const resultados = async (usuarioId: number) =>
    (await prisma.registroAcceso.findMany({ where: { usuarioId }, orderBy: { id: 'asc' } })).map(
      (r) => r.resultado,
    );

  // Una app por prueba: el límite por conexión vive en memoria.
  beforeEach(async () => {
    ({ app, prisma } = await crearApp());
    enviados = [];
    configurado = true;
    falla = false;
    const transporte = app.get<TransporteCorreo>(TRANSPORTE_CORREO);
    vi.spyOn(transporte, 'estaConfigurado').mockImplementation(async () => configurado);
    vi.spyOn(transporte, 'enviar').mockImplementation(async (mensaje) => {
      if (falla) throw new Error('servidor caído');
      enviados.push(mensaje);
    });
  });
  afterEach(async () => {
    await app.close();
  });
  beforeAll(() => vi.useRealTimers());
  afterAll(() => vi.restoreAllMocks());

  describe('contraseña temporal por correo', () => {
    it('la envía al correo registrado, sirve una vez y obliga a cambiarla', async () => {
      const u = await conCorreo();
      expect((await pedir(u.usuario)).status).toBe(202);
      expect(enviados).toHaveLength(1);
      expect(enviados[0]!.para).toEqual([u.correo]);
      const temporal = claveDelCorreo();

      const login = await entrar(u.usuario, ` ${temporal} `).expect(200);
      expect(login.body.usuario.debeCambiarClave).toBe(true);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      // La sesión anterior quedó cerrada y la clave anterior ya no vale.
      await http().get('/api/auth/yo').set(u.auth).expect(401);
      await entrar(u.usuario, CLAVE_PRUEBA).expect(401);

      await http().get('/api/tablero').set(auth).expect(403);
      await http()
        .post('/api/auth/cambiar-clave')
        .set(auth)
        .send({ claveActual: temporal, claveNueva: CLAVE_NUEVA })
        .expect(204);
      await http().get('/api/auth/sesiones').set(auth).expect(200);
      await entrar(u.usuario, temporal).expect(401);
      await entrar(u.usuario, CLAVE_NUEVA).expect(200);
    });

    it('no guarda la contraseña temporal en ningún registro', async () => {
      const u = await conCorreo();
      const antes = await prisma.notificacion.count();
      await pedir(u.usuario);
      const temporal = claveDelCorreo();
      expect(await prisma.notificacion.count()).toBe(antes);
      const fila = await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
      expect(fila.claveTemporalHash).toMatch(/^\$argon2/);
      const bitacora = await prisma.bitacora.findMany({
        where: { entidad: 'Usuario', entidadId: String(u.id) },
      });
      expect(bitacora.map((b) => b.accion)).toContain('RECUPERACION');
      expect(JSON.stringify(bitacora.map((b) => [b.antes, b.despues, b.motivo]))).not.toContain(
        temporal,
      );
    });

    it('la clave actual sigue valiendo hasta usar la temporal, y al usarla la anula', async () => {
      const u = await conCorreo();
      await pedir(u.usuario);
      const temporal = claveDelCorreo();
      await entrar(u.usuario, CLAVE_PRUEBA).expect(200);
      await entrar(u.usuario, temporal).expect(401);
    });

    it('vence', async () => {
      const u = await conCorreo();
      await pedir(u.usuario);
      await prisma.usuario.update({
        where: { id: u.id },
        data: { claveTemporalExpira: new Date(Date.now() - 1000) },
      });
      await entrar(u.usuario, claveDelCorreo()).expect(401);
    });

    it('desbloquea la cuenta de quien la recibe', async () => {
      const u = await conCorreo();
      for (let i = 0; i < MAX_INTENTOS; i++) await entrar(u.usuario, 'mala').expect(401);
      await entrar(u.usuario, CLAVE_PRUEBA).expect(401);
      await pedir(u.usuario);
      await entrar(u.usuario, claveDelCorreo()).expect(200);
    });

    it('acepta el correo, sin distinguir mayúsculas ni tratar «_» como comodín', async () => {
      const marca = unico('x').replaceAll('-', '');
      const u = await conCorreo('ANALISTA', `a_b.${marca}@ejemplo.test`);
      await conCorreo('ANALISTA', `aXb.${marca}@ejemplo.test`);
      await pedir(`A_B.${marca}@Ejemplo.test`);
      expect(enviados.map((m) => m.para)).toEqual([[u.correo]]);
    });

    it('responde igual si la cuenta no existe, está inactiva o no tiene correo', async () => {
      const sinCorreo = await conCorreo('ANALISTA', null);
      const inactivo = await conCorreo();
      await prisma.usuario.update({ where: { id: inactivo.id }, data: { activo: false } });
      for (const usuario of ['no.existe', sinCorreo.usuario, inactivo.usuario]) {
        const respuesta = await pedir(usuario);
        expect([respuesta.status, respuesta.body]).toEqual([202, { ok: true }]);
      }
      expect(enviados).toHaveLength(0);
      expect(await resultados(sinCorreo.id)).toContain('RECUPERACION_SIN_CORREO');
    });

    it('dos pedidos seguidos envían un solo correo', async () => {
      const u = await conCorreo();
      await Promise.all([pedir(u.usuario), pedir(u.usuario)]);
      await pedir(u.usuario);
      expect(enviados).toHaveLength(1);
    });

    it('si el correo falla, anula la temporal, lo registra y permite pedirla de nuevo', async () => {
      const u = await conCorreo();
      falla = true;
      await pedir(u.usuario);
      const fila = await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
      expect(fila.claveTemporalHash).toBeNull();
      expect(await resultados(u.id)).toContain('RECUPERACION_FALLIDA');
      falla = false;
      await pedir(u.usuario);
      expect(enviados).toHaveLength(1);
    });

    it('sin correo configurado lo dice claramente', async () => {
      configurado = false;
      const respuesta = await pedir('cualquiera');
      expect(respuesta.status).toBe(503);
      expect(respuesta.body.message).toContain('todavía no está activa');
    });

    it('limita los pedidos por conexión', async () => {
      for (let i = 0; i < MAX_RECUPERACIONES_POR_CONEXION; i++) await pedir('no.existe');
      expect((await pedir('no.existe')).status).toBe(429);
    });

    it('también sirve al líder de campo en la app', async () => {
      const u = await conCorreo();
      await prisma.usuario.update({ where: { id: u.id }, data: { rol: 'CAMPO' } });
      await pedir(u.usuario);
      const clave = claveDelCorreo();
      // Por la web no se gasta: la temporal sigue sirviendo en la app.
      await entrar(u.usuario, clave).expect(403);
      const login = await http()
        .post('/api/campo/login')
        .send({ usuario: u.usuario, clave })
        .expect(200);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      await http().get('/api/campo/servicios').set(auth).expect(403);
      await http()
        .post('/api/campo/cambiar-clave')
        .set(auth)
        .send({
          claveActual: clave,
          claveNueva: CLAVE_NUEVA,
          refreshToken: login.body.refreshToken,
        })
        .expect(204);
      await http()
        .post('/api/campo/renovar')
        .send({ refreshToken: login.body.refreshToken })
        .expect(200);
    });
  });

  describe('intentos', () => {
    it('corta a una conexión que prueba muchos usuarios, sin contar los ingresos correctos', async () => {
      const u = await conCorreo();
      for (let i = 0; i < 3; i++) await entrar(u.usuario, CLAVE_PRUEBA).expect(200);
      const estados = await Promise.all(
        Array.from({ length: MAX_FALLOS_POR_CONEXION + 5 }, (_, i) =>
          entrar(`nadie.${i}`, 'mala').then((r) => r.status),
        ),
      );
      expect(estados.filter((e) => e === 401)).toHaveLength(MAX_FALLOS_POR_CONEXION);
      expect(estados.filter((e) => e === 429)).toHaveLength(5);
      await entrar(u.usuario, CLAVE_PRUEBA).expect(429);
    });

    it('usuario inexistente, clave incorrecta y cuenta bloqueada reciben la misma respuesta', async () => {
      const u = await conCorreo();
      const inexistente = await entrar('no.existe', 'mala');
      const incorrecta = await entrar(u.usuario, 'mala');
      await prisma.usuario.update({
        where: { id: u.id },
        data: { bloqueadoHasta: new Date(Date.now() + 60_000) },
      });
      const bloqueada = await entrar(u.usuario, CLAVE_PRUEBA);
      expect(inexistente.status).toBe(401);
      expect(incorrecta.body).toEqual(inexistente.body);
      expect(bloqueada.body).toEqual(inexistente.body);
      expect(await resultados(u.id)).toEqual(['INGRESO', 'CLAVE_INCORRECTA', 'CUENTA_BLOQUEADA']);
    });

    it('cuenta los fallos aunque lleguen a la vez', async () => {
      const u = await conCorreo();
      await Promise.all(Array.from({ length: MAX_INTENTOS }, () => entrar(u.usuario, 'mala')));
      const fila = await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
      expect(fila.bloqueadoHasta).not.toBeNull();
    });
  });

  describe('cambios que rigen de inmediato', () => {
    it('inactivar corta el acceso ya abierto', async () => {
      const u = await conCorreo();
      const jefe = await crearUsuarioConToken(app, prisma, 'COORDINACION');
      await http()
        .post(`/api/usuarios/${u.id}/inactivar`)
        .set(jefe.auth)
        .send({ motivo: 'Prueba' })
        .expect(201);
      await http().get('/api/auth/yo').set(u.auth).expect(401);
    });

    it('el rol y las bases nuevas rigen con el mismo token', async () => {
      const bases = await asegurarBases(prisma);
      const u = await conCorreo('COORDINACION');
      const jefe = await crearUsuarioConToken(app, prisma, 'GERENCIA');
      await http().get('/api/usuarios').set(u.auth).expect(200);
      await http()
        .patch(`/api/usuarios/${u.id}`)
        .set(jefe.auth)
        .send({ rol: 'ANALISTA', baseIds: [bases.CTL] })
        .expect(200);
      await http().get('/api/usuarios').set(u.auth).expect(403);
      const yo = await http().get('/api/auth/yo').set(u.auth).expect(200);
      expect(yo.body).toMatchObject({ rol: 'ANALISTA', bases: ['CTL'] });
    });

    it('el servidor exige cambiar la contraseña temporal', async () => {
      const u = await conCorreo();
      await prisma.usuario.update({ where: { id: u.id }, data: { debeCambiarClave: true } });
      const negada = await http().get('/api/tablero').set(u.auth).expect(403);
      expect(negada.body.message).toContain('Cambia tu contraseña temporal');
      await http().get('/api/auth/yo').set(u.auth).expect(200);
      await http().get('/api/permisos-modulos/mios').set(u.auth).expect(200);
    });
  });

  describe('sesiones', () => {
    it('dos pestañas a la vez, o una respuesta perdida al recargar, no cierran la sesión', async () => {
      const u = await conCorreo();
      const login = await entrar(u.usuario, CLAVE_PRUEBA).expect(200);
      const cookie = login.headers['set-cookie'] as unknown as string[];
      const renovar = () => http().post('/api/auth/refresh').set('Cookie', cookie);
      const [a, b] = await Promise.all([renovar(), renovar()]);
      expect([a.status, b.status]).toEqual([200, 200]);
      // Las dos dejan la misma cookie: da igual cuál llegue última o si una se pierde.
      const valor = (r: typeof a) => /citec_rt=([^;]+)/.exec(String(r.headers['set-cookie']))![1];
      expect(valor(a)).toBe(valor(b));
      expect(valor(a)).not.toBe(/citec_rt=([^;]+)/.exec(String(cookie))![1]);
      for (const r of [a, b]) {
        await http()
          .get('/api/auth/yo')
          .set({ Authorization: `Bearer ${r.body.accessToken}` })
          .expect(200);
      }
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', b.headers['set-cookie'] as unknown as string[])
        .expect(200);
    });

    it('cada quien ve sus sesiones y cierra las otras', async () => {
      const u = await conCorreo();
      const otra = await entrar(u.usuario, CLAVE_PRUEBA).expect(200);
      const ajeno = await conCorreo();
      const lista = await http().get('/api/auth/sesiones').set(u.auth).expect(200);
      expect(lista.body).toHaveLength(2);
      expect(lista.body.filter((s: { actual: boolean }) => s.actual)).toHaveLength(1);
      expect(JSON.stringify(lista.body)).not.toContain('Hash');

      const id = lista.body.find((s: { actual: boolean }) => !s.actual).id;
      await http().post(`/api/auth/sesiones/${id}/cerrar`).set(ajeno.auth).expect(404);
      await http().post(`/api/auth/sesiones/${id}/cerrar`).set(u.auth).expect(204);
      await http()
        .get('/api/auth/yo')
        .set({ Authorization: `Bearer ${otra.body.accessToken}` })
        .expect(401);

      await entrar(u.usuario, CLAVE_PRUEBA).expect(200);
      const cerradas = await http().post('/api/auth/sesiones/cerrar-otras').set(u.auth).expect(200);
      expect(cerradas.body).toEqual({ cerradas: 1 });
      await http().get('/api/auth/yo').set(u.auth).expect(200);
    });

    it('Coordinación ve el historial y cierra las sesiones de un usuario; Analista no', async () => {
      const u = await conCorreo();
      const jefe = await crearUsuarioConToken(app, prisma, 'COORDINACION');
      await entrar(u.usuario, 'mala').expect(401);
      await http().get(`/api/usuarios/${u.id}/accesos`).set(u.auth).expect(403);
      const accesos = await http().get(`/api/usuarios/${u.id}/accesos`).set(jefe.auth).expect(200);
      expect(accesos.body.sesiones).toHaveLength(1);
      expect(accesos.body.registros.map((r: { resultado: string }) => r.resultado)).toEqual([
        'CLAVE_INCORRECTA',
        'INGRESO',
      ]);
      await http().post(`/api/usuarios/${u.id}/cerrar-sesiones`).set(jefe.auth).expect(201);
      await http().get('/api/auth/yo').set(u.auth).expect(401);
    });
  });
});
