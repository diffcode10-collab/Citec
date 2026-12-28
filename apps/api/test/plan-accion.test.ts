import { INestApplication } from '@nestjs/common';
import { sumarDias } from '@citec/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EstadoServicio } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

const ACCION_TOMADA = 'Se coordinó la nueva fecha con el cliente';
const fecha = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

// Varias reprogramaciones por prueba (cada una con su transacción): más plazo.
describe('Plan de acción y escalamiento de reprogramaciones (REQ-064)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let analista: Usuario;
  let gerencia: Usuario;
  /** Motivo con plan: plazo de 3 días. */
  let motivo: number;
  let motivoCancelacion: number;
  const hoy = hoyEnLima();
  // Dominio único por ejecución: la base de pruebas acumula usuarios de corridas anteriores.
  const dominio = `${unico('pa').toLowerCase()}.test`;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['CAPACIDAD_CUADRILLA_DIA', 'programacion', 'Capacidad', 'NUMERO', '2'],
      ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio', 'TEXTO', '07:00'],
      ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin', 'TEXTO', '18:00'],
      ['HORAS_VALORIZACION', 'plazos', 'Horas para valorizar', 'NUMERO', '12'],
      // La migración los crea; aquí se fijan los valores por defecto por si otra prueba los cambió.
      ['ESCALAR_SUPERVISOR_DESDE', 'programacion', 'Supervisor', 'NUMERO', '2'],
      ['ESCALAR_GERENCIA_DESDE', 'programacion', 'Gerencia', 'NUMERO', '3'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');
    for (const [usuario, nombre] of [
      [analista, 'analista'],
      [gerencia, 'gerencia'],
    ] as const) {
      await prisma.usuario.update({
        where: { id: usuario.id },
        data: { correo: `${nombre}@${dominio}` },
      });
    }

    const creado = await post('/catalogos/MOTIVO_REPROGRAMACION', {
      codigo: unico('CLI').toUpperCase().slice(0, 30),
      nombre: 'Cliente no disponible (ficticio)',
      accion: {
        categoria: 'CLIENTE_FINAL',
        responsable: 'Coordinador CITEC',
        accionSugerida: 'Coordinar una nueva fecha con el cliente',
        plazoDias: 3,
      },
    }).expect(201);
    motivo = creado.body.id;
    motivoCancelacion = await crearItemCatalogo(prisma, 'MOTIVO_CANCELACION', 'Cancelación');
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  function post(ruta: string, cuerpo: object, usuario: Usuario = coordinacion) {
    return http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  }
  const get = (ruta: string, usuario: Usuario = coordinacion) =>
    http().get(`/api${ruta}`).set(usuario.auth);

  /** Base nueva por prueba: la BD de pruebas persiste y el plan cuenta por base. */
  async function crearBase() {
    const codigo = `P${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
      .toUpperCase()
      .slice(0, 10);
    return (await prisma.base.create({ data: { codigo, nombre: 'Base ficticia' } })).id;
  }

  /**
   * Servicio asignado hace 10 días, con fecha límite en 20 días (o la indicada) y su PRELIMINAR
   * (regla R1). Con `estado` y `fechaProgramada` se crea ya en ese estado, sin días.
   */
  async function crearServicio(
    baseId: number,
    opciones: {
      fechaLimite?: string | null;
      estado?: EstadoServicio;
      fechaProgramada?: string;
      anulado?: boolean;
    } = {},
  ) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio S.A.C.', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad ficticia' },
    });
    const limite = opciones.fechaLimite === undefined ? sumarDias(hoy, 20) : opciones.fechaLimite;
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: fecha(sumarDias(hoy, -10)),
        fechaLimite: limite ? fecha(limite) : null,
        estado: opciones.estado ?? 'PENDIENTE',
        fechaProgramada: opciones.fechaProgramada ? fecha(opciones.fechaProgramada) : null,
        anuladoEn: opciones.anulado ? new Date() : null,
        motivoAnulacion: opciones.anulado ? 'Duplicado (prueba)' : null,
      },
    });
    await prisma.versionValorizacion.create({
      data: {
        servicioId: servicio.id,
        numero: 1,
        estado: 'PRELIMINAR',
        tipoCambio: 3.8,
        fechaTipoCambio: fecha('2026-01-01'),
        factorRentabilidad: 1.3,
        cerradoEn: new Date(),
      },
    });
    return servicio.id;
  }

  /** Programa un día del servicio con una cuadrilla nueva de su base. */
  async function programar(servicioId: number, baseId: number, dia: string) {
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), baseId },
    });
    await post(`/servicios/${servicioId}/programar`, {
      cuadrillaId: cuadrilla.id,
      inicioTentativo: `${dia}T08:00`,
      finTentativo: `${dia}T12:00`,
      diasRequeridos: 1,
      dias: [{ fecha: dia, horaInicio: '08:00', horaFin: '12:00' }],
    }).expect(201);
  }

  const reprogramar = (servicioId: number, dia: string, extra: object = {}) =>
    post(`/servicios/${servicioId}/reprogramar`, {
      fechaProgramada: dia,
      motivoId: motivo,
      accionTomada: ACCION_TOMADA,
      ...extra,
    });

  // ───────────── Plan del motivo en Catálogos ─────────────

  it('configura el plan de acción del motivo en Catálogos, con bitácora y validación', async () => {
    const lista = await get('/catalogos/MOTIVO_REPROGRAMACION').expect(200);
    const item = lista.body.find((i: { id: number }) => i.id === motivo);
    expect(item.accion).toEqual({
      categoria: 'CLIENTE_FINAL',
      responsable: 'Coordinador CITEC',
      accionSugerida: 'Coordinar una nueva fecha con el cliente',
      plazoDias: 3,
    });

    // Otro motivo, sin plan, y luego se le agrega con su edición.
    const otro = await post('/catalogos/MOTIVO_REPROGRAMACION', {
      codigo: unico('ALM').toUpperCase().slice(0, 30),
      nombre: 'Falta de material (ficticio)',
    }).expect(201);
    expect(otro.body.accion).toBeNull();
    const editado = await http()
      .patch(`/api/catalogos/items/${otro.body.id}`)
      .set(coordinacion.auth)
      .send({
        accion: {
          categoria: 'CITEC_INTERNO',
          responsable: 'Almacén CITEC',
          accionSugerida: 'Reponer el material y reprogramar',
          plazoDias: 5,
        },
      })
      .expect(200);
    expect(editado.body.accion).toMatchObject({ categoria: 'CITEC_INTERNO', plazoDias: 5 });
    await http()
      .patch(`/api/catalogos/items/${otro.body.id}`)
      .set(coordinacion.auth)
      .send({
        accion: { ...editado.body.accion, plazoDias: 7 },
      })
      .expect(200);
    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'CatalogoItem', entidadId: String(otro.body.id), accion: 'EDITAR' },
      orderBy: { id: 'asc' },
    });
    expect(bitacora).toHaveLength(2);
    expect(bitacora[0]!.antes).toMatchObject({ accion: null });
    expect(bitacora[1]!.antes).toMatchObject({ accion: { plazoDias: 5 } });
    expect(bitacora[1]!.despues).toMatchObject({ accion: { plazoDias: 7 } });

    // Plazo fuera de rango, categoría desconocida o datos incompletos: 400.
    const base = {
      categoria: 'SOLGAS',
      responsable: 'Ejecutivo comercial Solgas',
      accionSugerida: 'Pedir la confirmación de la fecha',
      plazoDias: 2,
    };
    for (const accion of [
      { ...base, plazoDias: 0 },
      { ...base, plazoDias: 31 },
      { ...base, plazoDias: 2.5 },
      { ...base, categoria: 'PROVEEDOR' },
      { ...base, responsable: '' },
      { categoria: 'SOLGAS' },
    ]) {
      await http()
        .patch(`/api/catalogos/items/${otro.body.id}`)
        .set(coordinacion.auth)
        .send({ accion })
        .expect(400);
    }
    // El plan solo va en los motivos de reprogramación.
    const ajeno = await http()
      .patch(`/api/catalogos/items/${motivoCancelacion}`)
      .set(coordinacion.auth)
      .send({ accion: base })
      .expect(400);
    expect(ajeno.body.message).toMatch(/motivos de reprogramación/);
    // Solo administran los catálogos Gerencia y Coordinación.
    await post(
      '/catalogos/MOTIVO_REPROGRAMACION',
      { codigo: unico('X').toUpperCase().slice(0, 30), nombre: 'Otro', accion: base },
      analista,
    ).expect(403);
  });

  // ───────────── Reprogramar con la acción tomada ─────────────

  it('al reprogramar exige la acción tomada y la deja en el historial', async () => {
    const servicioId = await crearServicio(bases.CTN);
    await programar(servicioId, bases.CTN, sumarDias(hoy, 1));

    const sinAccion = await post(`/servicios/${servicioId}/reprogramar`, {
      fechaProgramada: sumarDias(hoy, 2),
      motivoId: motivo,
    }).expect(400);
    expect(JSON.stringify(sinAccion.body)).toMatch(/acción tomada/);
    await reprogramar(servicioId, sumarDias(hoy, 2), { accionTomada: ' ' }).expect(400);

    const respuesta = await reprogramar(servicioId, sumarDias(hoy, 2)).expect(201);
    expect(respuesta.body.reprogramaciones).toBe(1);
    expect(respuesta.body.escalamiento).toBeNull();

    // También al reprogramar un día del plan.
    const [dia] = (await get(`/servicios/${servicioId}/dias`).expect(200)).body.filter(
      (d: { estado: string }) => d.estado === 'PROGRAMADO',
    );
    await post(`/servicios/${servicioId}/dias/${dia.id}/reprogramar`, {
      fecha: sumarDias(hoy, 4),
      motivoId: motivo,
    }).expect(400);

    const detalle = await get(`/servicios/${servicioId}`).expect(200);
    const [ultima] = detalle.body.historial.filter(
      (h: { tipo: string }) => h.tipo === 'REPROGRAMACION',
    );
    expect(ultima.motivo.id).toBe(motivo);
    expect(ultima.despues).toMatchObject({ accionTomada: ACCION_TOMADA, reprogramaciones: 1 });
    expect(ultima.antes).toMatchObject({ fechaProgramada: sumarDias(hoy, 1) });
  });

  // ───────────── Escalamiento ─────────────

  it('escala con la 2.ª y la 3.ª reprogramación y avisa a Coordinación y luego a Gerencia', async () => {
    const servicioId = await crearServicio(bases.CTN);
    await programar(servicioId, bases.CTN, sumarDias(hoy, 1));
    await reprogramar(servicioId, sumarDias(hoy, 2)).expect(201);
    expect(
      await prisma.notificacion.count({
        where: { clave: { startsWith: `ESCALAMIENTO:${servicioId}:` } },
      }),
    ).toBe(0);

    // 2.ª: supervisor de Solgas (avisa a la base y a Coordinación, no a Gerencia).
    const segunda = await reprogramar(servicioId, sumarDias(hoy, 3)).expect(201);
    expect(segunda.body.escalamiento).toBe('SUPERVISOR_SOLGAS');
    expect(segunda.body.advertencias).toContain(
      'Reprogramación N.º 2: se escala al supervisor de Solgas (se avisa por correo)',
    );
    const aviso = await prisma.notificacion.findUniqueOrThrow({
      where: { clave: `ESCALAMIENTO:${servicioId}:SUPERVISOR_SOLGAS` },
    });
    expect(aviso).toMatchObject({ tipo: 'ESCALAMIENTO', entidad: 'Servicio' });
    expect(aviso.asunto).toMatch(/^Escalar al supervisor de Solgas: acta /);
    expect(aviso.cuerpo).toContain(ACCION_TOMADA);
    expect(aviso.cuerpo).toContain('Cliente final · responsable: Coordinador CITEC');
    expect(aviso.destinatarios).toContain(`analista@${dominio}`);
    expect(aviso.destinatarios).not.toContain(`gerencia@${dominio}`);

    // 3.ª: Gerencia (también le llega a Gerencia).
    const tercera = await reprogramar(servicioId, sumarDias(hoy, 4)).expect(201);
    expect(tercera.body.escalamiento).toBe('GERENCIA');
    const avisoGerencia = await prisma.notificacion.findUniqueOrThrow({
      where: { clave: `ESCALAMIENTO:${servicioId}:GERENCIA` },
    });
    expect(avisoGerencia.asunto).toMatch(/^Escalar a Gerencia: acta .*\(3 reprogramaciones\)$/);
    expect(avisoGerencia.destinatarios).toContain(`gerencia@${dominio}`);
    expect(avisoGerencia.destinatarios).toContain(`analista@${dominio}`);

    // 4.ª: sigue en Gerencia, sin un aviso nuevo.
    const cuarta = await reprogramar(servicioId, sumarDias(hoy, 5)).expect(201);
    expect(cuarta.body.escalamiento).toBe('GERENCIA');
    expect(cuarta.body.advertencias.join(' ')).not.toMatch(/se escala/);
    expect(
      await prisma.notificacion.count({
        where: { clave: { startsWith: `ESCALAMIENTO:${servicioId}:` } },
      }),
    ).toBe(2);
    const historial = await prisma.historialServicio.findMany({
      where: { servicioId, tipo: 'REPROGRAMACION' },
      orderBy: { id: 'asc' },
    });
    expect(historial.map((h) => (h.despues as { escalamiento?: string }).escalamiento)).toEqual([
      undefined,
      'SUPERVISOR_SOLGAS',
      'GERENCIA',
      'GERENCIA',
    ]);
    expect(historial[1]!.comentario).toContain('se escala al supervisor de Solgas');

    // La ficha usa los umbrales vigentes (parámetros).
    expect((await get(`/servicios/${servicioId}`).expect(200)).body.escalamiento).toBe('GERENCIA');
    await http()
      .patch('/api/parametros/ESCALAR_GERENCIA_DESDE')
      .set(coordinacion.auth)
      .send({ valor: '5', motivo: 'Prueba del umbral' })
      .expect(200);
    try {
      expect((await get(`/servicios/${servicioId}`).expect(200)).body.escalamiento).toBe(
        'SUPERVISOR_SOLGAS',
      );
    } finally {
      await prisma.parametro.update({
        where: { clave: 'ESCALAR_GERENCIA_DESDE' },
        data: { valor: '3' },
      });
    }
  });

  // ───────────── Plan de acción ─────────────

  it('lista lo que requiere acción con su plan, totales y causas, filtrado por base', async () => {
    const baseId = await crearBase();
    const vencido = await crearServicio(baseId, { fechaLimite: sumarDias(hoy, -1) });
    const programacionVencida = await crearServicio(baseId, {
      estado: 'PROGRAMADO',
      fechaProgramada: sumarDias(hoy, -2),
    });
    const reprogramado = await crearServicio(baseId);
    await programar(reprogramado, baseId, sumarDias(hoy, 1));
    await reprogramar(reprogramado, sumarDias(hoy, 3)).expect(201);
    // Se mueve de nuevo: el plazo (3 días) corre desde el día movido y la nueva fecha lo pasa.
    await reprogramar(reprogramado, sumarDias(hoy, 9), {
      accionTomada: 'El cliente confirmó por teléfono',
    }).expect(201);
    // No requieren acción: al día, ejecutado (aunque venció) y anulado.
    await crearServicio(baseId, { estado: 'PROGRAMADO', fechaProgramada: sumarDias(hoy, 2) });
    await crearServicio(baseId, { estado: 'EJECUTADO', fechaLimite: sumarDias(hoy, -5) });
    await crearServicio(baseId, { fechaLimite: sumarDias(hoy, -5), anulado: true });

    const plan = await get(`/programacion/plan-accion?baseId=${baseId}`).expect(200);
    expect(plan.body.fecha).toBe(hoy);
    expect(plan.body.umbrales).toEqual({ supervisor: 2, gerencia: 3 });
    // Primero lo escalado; luego por fecha límite.
    expect(plan.body.servicios.map((s: { id: number }) => s.id)).toEqual([
      reprogramado,
      vencido,
      programacionVencida,
    ]);
    expect(plan.body.totales).toEqual({
      requierenAccion: 3,
      reprogramadosAbiertos: 1,
      sinMotivo: 2,
      conEscalamiento: 1,
      vencidos: 1,
      programacionVencida: 1,
      fueraDePlazo: 1,
      totalReprogramaciones: 2,
    });
    expect(plan.body.porCausa).toEqual([
      {
        motivoId: motivo,
        nombre: 'Cliente no disponible (ficticio)',
        categoria: 'CLIENTE_FINAL',
        cantidad: 2,
      },
    ]);

    const [fila, filaVencido, filaProgramacion] = plan.body.servicios;
    expect(fila).toMatchObject({
      estado: 'REPROGRAMADO',
      reprogramaciones: 2,
      situaciones: ['REPROGRAMADO'],
      escalamiento: 'SUPERVISOR_SOLGAS',
      motivo: { id: motivo, nombre: 'Cliente no disponible (ficticio)' },
      categoria: 'CLIENTE_FINAL',
      responsable: 'Coordinador CITEC',
      accionSugerida: 'Coordinar una nueva fecha con el cliente',
      plazoDias: 3,
      fechaMaxima: sumarDias(hoy, 6),
      fueraDePlazo: true,
      ultimaReprogramacion: {
        fecha: hoy,
        fechaMovida: sumarDias(hoy, 3),
        accionTomada: 'El cliente confirmó por teléfono',
      },
      base: { id: baseId },
    });
    expect(fila.instalacion.razonSocial).toBe('Cliente ficticio S.A.C.');
    expect(fila.cuadrilla).not.toBeNull();
    expect(filaVencido).toMatchObject({
      situaciones: ['VENCIDO'],
      motivo: null,
      escalamiento: null,
      fechaMaxima: null,
      accionSugerida: 'Programar el servicio o coordinar una nueva fecha límite con Solgas',
    });
    expect(filaProgramacion).toMatchObject({
      situaciones: ['PROGRAMACION_VENCIDA'],
      accionSugerida: 'Reprogramar con el motivo y la acción tomada',
    });
    // Sin montos: el plan no expone valorizaciones.
    expect(JSON.stringify(plan.body)).not.toMatch(/montoTotal|tarifa|precio/i);
  });

  it('respeta las bases del usuario; el SOMA también lo consulta', async () => {
    const baseId = await crearBase();
    const vencido = await crearServicio(baseId, { fechaLimite: sumarDias(hoy, -3) });
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    await get(`/programacion/plan-accion?baseId=${baseId}`, ajeno).expect(403);
    const propio = await get('/programacion/plan-accion', ajeno).expect(200);
    expect(propio.body.servicios.map((s: { id: number }) => s.id)).not.toContain(vencido);
    expect(
      propio.body.servicios.every((s: { base: { id: number } }) => s.base.id === bases.CTS),
    ).toBe(true);

    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [baseId]);
    const delSoma = await get('/programacion/plan-accion', soma).expect(200);
    expect(delSoma.body.servicios.map((s: { id: number }) => s.id)).toEqual([vencido]);
    await get('/programacion/plan-accion?baseId=abc').expect(400);
  });

  it('marca el riesgo de reprogramación de la instalación en la bolsa y la ficha (REQ-114)', async () => {
    const baseId = await crearBase();
    const abierto = await crearServicio(baseId);
    const { instalacionId, actividadId } = await prisma.servicio.findUniqueOrThrow({
      where: { id: abierto },
    });
    const otro = (datos: { estado?: EstadoServicio; anuladoEn?: Date } = {}) =>
      prisma.servicio.create({
        data: {
          instalacionId,
          actividadId,
          baseId,
          codigoActa: unico('ACTA').toUpperCase(),
          fechaAsignacion: fecha(sumarDias(hoy, -40)),
          ...datos,
        },
      });
    const reprogramar = (servicioId: number, motivoId: number | null) =>
      prisma.historialServicio.create({ data: { servicioId, tipo: 'REPROGRAMACION', motivoId } });
    const riesgos = async () => {
      const { body } = await get(`/servicios?baseId=${baseId}`).expect(200);
      return new Map(body.datos.map((s: { id: number; riesgo: unknown }) => [s.id, s.riesgo]));
    };
    const ejecutado = await otro({ estado: 'EJECUTADO' });
    const anulado = await otro({ anuladoEn: new Date() });
    // Una sola reprogramación, y la de un servicio anulado no cuenta.
    await reprogramar(ejecutado.id, motivo);
    await reprogramar(anulado.id, motivo);
    expect((await riesgos()).get(abierto)).toBeNull();

    // La segunda, con el mismo motivo: riesgo en el abierto, no en el ya ejecutado.
    await reprogramar(abierto, motivo);
    const conRiesgo = await riesgos();
    const esperado = {
      reprogramaciones: 2,
      causas: [
        'La instalación tiene 2 reprogramaciones',
        'Motivo repetido 2 veces: Cliente no disponible (ficticio)',
      ],
    };
    expect(conRiesgo.get(abierto)).toEqual(esperado);
    expect(conRiesgo.get(ejecutado.id)).toBeNull();
    expect((await get(`/servicios/${abierto}`).expect(200)).body.riesgo).toEqual(esperado);
    expect((await get(`/servicios/${ejecutado.id}`).expect(200)).body.riesgo).toBeNull();

    // El umbral sale de Parámetros: en 0 no marca.
    const umbral = (valor: string) =>
      prisma.parametro.update({
        where: { clave: 'RIESGO_REPROGRAMACIONES_DESDE' },
        data: { valor },
      });
    await umbral('0');
    try {
      expect((await riesgos()).get(abierto)).toBeNull();
    } finally {
      await umbral('2');
    }
  });
});
