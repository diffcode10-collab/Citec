import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { armarActa, seleccionActa } from '../src/documentos/acta-liquidacion.js';
import {
  ETIQUETAS_TOTALES_ACTA,
  htmlActaLiquidacion,
} from '../src/documentos/plantillas/acta-liquidacion.html.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

const XSS = '<script>alert("x")</script>';
/** Fecha de asignación de los servicios: la versión congela el tipo de cambio de ese día. */
const ASIGNACION = new Date('2026-10-15T00:00:00.000Z');

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

// Cada prueba arma una valorización completa (v1 → v2 FINAL) y algunas renderizan el PDF.
describe('Acta de liquidación y control de Solgas (REQ-068)', { timeout: 120_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Usuario;
  let motivoDiferencia: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, grupo, nombre, tipo, valor] of [
      ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
      ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
      ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
      ['TOLERANCIA', 'calculo', 'Tolerancia', 'PORCENTAJE', '10'],
      ['HORAS_VALORIZACION', 'alertas', 'Horas para valorizar', 'NUMERO', '12'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo, nombre, tipo, valor },
      });
    }
    // La misma venta (3.8) que usan las demás pruebas: la base de pruebas es compartida y otra
    // prueba puede tomar este día como tipo de cambio vigente.
    await prisma.tipoCambio.upsert({
      where: { fecha: ASIGNACION },
      update: { compra: 3.7, venta: 3.8 },
      create: { fecha: ASIGNACION, compra: 3.7, venta: 3.8, fuente: 'MANUAL' },
    });
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    motivoDiferencia = await crearItemCatalogo(prisma, 'MOTIVO_DIFERENCIA', 'Mayor alcance');
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    http().post(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const patch = (ruta: string, usuario: Usuario, cuerpo: object = {}) =>
    http().patch(`/api${ruta}`).set(usuario.auth).send(cuerpo);
  const get = (ruta: string, usuario: Usuario) => http().get(`/api${ruta}`).set(usuario.auth);

  /** Servicio ficticio con condición nocturna (+20 %), tanque, cuadrilla y clasificación AFI. */
  async function crearServicio(baseId = bases.CTL) {
    const condicion = await prisma.condicionHoraria.create({
      data: { codigo: unico('NOC').toUpperCase(), nombre: 'Nocturno', recargoPorcentaje: 20 },
    });
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: `Cliente ficticio ${XSS}`,
        baseId,
        direccion: 'Av. Ficticia 123',
        distrito: 'Distrito Demo',
        zonaMovilizacion: 'Zona demo 2',
      },
    });
    const tanque = await prisma.tanque.create({
      data: { instalacionId: instalacion.id, serie: unico('TQ'), capacidadGal: 500 },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const cuadrilla = await prisma.cuadrilla.create({
      data: { codigo: unico('CU').toUpperCase(), nombre: 'Cuadrilla demo', baseId },
    });
    const clasificacionId = await crearItemCatalogo(prisma, 'CLASIFICACION', 'AFI');
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        tanqueId: tanque.id,
        condicionHorariaId: condicion.id,
        cuadrillaId: cuadrilla.id,
        clasificacionId,
        codigoActa: unico('ACTA').toUpperCase(),
        fechaAsignacion: ASIGNACION,
        fechaProgramada: new Date('2026-10-20T00:00:00.000Z'),
      },
    });
    return { servicioId: servicio.id, codigoActa: servicio.codigoActa, tanque };
  }

  async function crearPartida(monto: number) {
    return prisma.partida.create({
      data: {
        codigo: unico('PT').toUpperCase(),
        descripcion: `Partida demo ${monto}`,
        unidad: 'UND',
        tarifas: {
          create: { monto, moneda: 'USD', vigenteDesde: new Date('2025-01-01T00:00:00.000Z') },
        },
      },
    });
  }

  /**
   * Servicio con valorización FINAL (v2):
   *   v1 PRELIMINAR: partida 2 × 10 = 20 · suministro 100 × 1.3 = 130 · movilización 40 × 1.3 = 52
   *                  · mano de obra 2 × 65 = 130 (+20 % = 26) · andamio no cobrable = 0 → 358
   *   v2 (ajustes): suministro 10 × 1.3 = 13 · grúa 200 × 1.3 = 260 · partida 15 no realizada → 631
   *   En soles (3.8): 2,397.80
   */
  async function crearServicioFinal(baseId = bases.CTL) {
    const datos = await crearServicio(baseId);
    const partida = await crearPartida(10);
    const partidaNoRealizada = await crearPartida(15);
    const v1 = await post(`/servicios/${datos.servicioId}/valorizacion`, coordinacion).expect(201);
    const v1Id = v1.body.id as number;
    for (const linea of [
      {
        seccion: 'ACTIVIDAD_SECUNDARIA',
        descripcion: `Partida ${XSS}`,
        cantidad: 2,
        partidaId: partida.id,
      },
      { seccion: 'SUMINISTRO', descripcion: 'Válvula demo', cantidad: 1, costoUnitario: 100 },
      { seccion: 'FACILIDAD', descripcion: 'Movilización demo', cantidad: 1, costoUnitario: 40 },
      {
        seccion: 'MANO_OBRA',
        descripcion: 'Técnico demo',
        unidad: 'H-H',
        cantidad: 2,
        costoUnitario: 50,
      },
      {
        seccion: 'OTRO',
        descripcion: 'Andamio no cobrable',
        cantidad: 1,
        costoUnitario: 10,
        cobrable: false,
      },
    ]) {
      await post(`/valorizaciones/${v1Id}/lineas`, coordinacion, linea).expect(201);
    }
    await post(`/valorizaciones/${v1Id}/cerrar`, coordinacion).expect(201);
    const v2 = await post(
      `/servicios/${datos.servicioId}/valorizacion/nueva-version`,
      coordinacion,
    ).expect(201);
    const v2Id = v2.body.id as number;
    for (const linea of [
      { seccion: 'SUMINISTRO', descripcion: 'Empaquetadura extra', cantidad: 1, costoUnitario: 10 },
      { seccion: 'GRUA', descripcion: 'Grúa 10 t demo', cantidad: 1, costoUnitario: 200 },
    ]) {
      await post(`/valorizaciones/${v2Id}/lineas`, coordinacion, linea).expect(201);
    }
    const noRealizada = await post(`/valorizaciones/${v2Id}/lineas`, coordinacion, {
      seccion: 'ACTIVIDAD_SECUNDARIA',
      descripcion: 'Partida no realizada',
      cantidad: 1,
      partidaId: partidaNoRealizada.id,
    }).expect(201);
    const lineaNoRealizada = (
      noRealizada.body.lineas as { id: number; descripcion: string }[]
    ).find((l) => l.descripcion === 'Partida no realizada')!;
    await post(`/valorizaciones/${v2Id}/lineas/${lineaNoRealizada.id}/realizada`, coordinacion, {
      realizada: false,
    }).expect(201);
    await post(`/valorizaciones/${v2Id}/enviar-validacion`, coordinacion).expect(201);
    const final = await post(`/valorizaciones/${v2Id}/validar`, coordinacion, {
      motivoId: motivoDiferencia,
      comentario: 'Ajustes de la ejecución (ficticio)',
    }).expect(201);
    expect(final.body.estado).toBe('FINAL');
    expect(final.body.ingresoUsd).toBe('631');
    return { ...datos, v1Id, v2Id };
  }

  async function leerActa(servicioId: number) {
    const registro = await prisma.servicio.findUniqueOrThrow({
      where: { id: servicioId },
      select: seleccionActa,
    });
    const tipos = await prisma.catalogoItem.findMany({
      where: { tipo: 'TIPO_DOCUMENTO', activo: true },
      select: { id: true, codigo: true, nombre: true },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
    return armarActa(registro, tipos, new Date('2026-12-17T00:00:00.000Z'));
  }

  it('sin valorización FINAL no hay acta ni datos de Solgas (409) y no tiene estado', async () => {
    const { servicioId } = await crearServicio();
    const control = await get(`/servicios/${servicioId}/control-solgas`, coordinacion).expect(200);
    expect(control.body).toMatchObject({ valorizado: false, estado: null, control: null });
    expect(control.body.versionFinal).toBeNull();

    const pdf = await get(`/servicios/${servicioId}/acta-liquidacion/pdf`, coordinacion).expect(
      409,
    );
    expect(pdf.body.message).toContain('Sin valorización FINAL');
    const guardar = await patch(`/servicios/${servicioId}/control-solgas`, coordinacion, {
      numeroAfiGasto: 'AFI-0001',
    }).expect(409);
    expect(guardar.body.message).toContain('Sin valorización FINAL');
    expect(await prisma.controlSolgas.count({ where: { servicioId } })).toBe(0);
  });

  it('arma el acta con la última FINAL: bloques, totales en USD y soles, sustentos y firmas', async () => {
    const { servicioId, codigoActa, tanque, v2Id } = await crearServicioFinal();
    const informe = await crearItemCatalogo(
      prisma,
      'TIPO_DOCUMENTO',
      `Informe técnico ${unico('d')}`,
    );
    const memoria = await crearItemCatalogo(prisma, 'TIPO_DOCUMENTO', `Memoria demo ${unico('d')}`);
    const archivo = {
      servicioId,
      nombreOriginal: 'sustento.pdf',
      ruta: `ficticio/${unico('a')}.pdf`,
      mime: 'application/pdf',
      tamanoBytes: 10,
    };
    await prisma.archivo.create({ data: { ...archivo, tipoDocumentoId: informe } });
    // Un archivo anulado no cuenta como sustento.
    await prisma.archivo.create({
      data: { ...archivo, tipoDocumentoId: memoria, anuladoEn: new Date(), motivoAnulacion: 'x' },
    });

    const acta = await leerActa(servicioId);
    expect(acta.versionId).toBe(v2Id);
    expect(acta.numeroVersion).toBe(2);
    const subtotales = Object.fromEntries(
      acta.bloques.map((b) => [b.grupo, b.subtotalUsd.toNumber()]),
    );
    expect(subtotales).toEqual({
      SERVICIOS: 20,
      MATERIALES: 130,
      MATERIALES_ADICIONALES: 13,
      MOVILIZACION: 52,
      ADICIONALES: 416,
    });
    // La suma de los bloques es el total sin IGV congelado en la versión.
    const suma = acta.bloques.reduce((t, b) => t + b.subtotalUsd.toNumber(), 0);
    expect(suma).toBe(631);
    expect(acta.totalSinIgvUsd.toNumber()).toBe(631);
    expect(acta.tipoCambio.toNumber()).toBe(3.8);
    expect(acta.totalSinIgvPen.toNumber()).toBe(2397.8);
    const adicionales = acta.bloques.find((b) => b.grupo === 'ADICIONALES')!;
    expect(adicionales.lineas.map((l) => l.descripcion)).toEqual([
      'Técnico demo',
      'Grúa 10 t demo',
      'Trabajos fuera del horario – recargo 20.00 %',
    ]);
    // Ni lo no cobrable ni lo no realizado entran al acta.
    const descripciones = acta.bloques.flatMap((b) => b.lineas.map((l) => l.descripcion));
    expect(descripciones).not.toContain('Andamio no cobrable');
    expect(descripciones).not.toContain('Partida no realizada');
    expect(acta.cabecera).toMatchObject({
      codigoActa,
      clienteFacturar: 'SOLGAS S.A.',
      fechaEjecucion: '20/10/2026',
      zonaMovilizacion: 'Zona demo 2',
    });
    expect(acta.cabecera.tanques).toEqual([expect.objectContaining({ serie: tanque.serie })]);
    const nombreDe = async (id: number) =>
      (await prisma.catalogoItem.findUniqueOrThrow({ where: { id } })).nombre;
    const nombreInforme = await nombreDe(informe);
    const nombreMemoria = await nombreDe(memoria);
    // Todos los tipos activos del catálogo, marcados si tienen un archivo vigente.
    expect(acta.documentos).toContainEqual(
      expect.objectContaining({ nombre: nombreInforme, adjunto: true }),
    );
    expect(acta.documentos).toContainEqual(
      expect.objectContaining({ nombre: nombreMemoria, adjunto: false }),
    );
    expect(acta.documentos.filter((d) => d.adjunto)).toHaveLength(1);

    const html = htmlActaLiquidacion(acta);
    for (const texto of [
      'ACTA DE LIQUIDACIÓN',
      'SOLGAS S.A.',
      'CITEC SERVICES PERU S.A.C.',
      '1. SERVICIOS (TARIFA DEL CONTRATO)',
      '2. MATERIALES FACTURABLES',
      '3. MATERIALES ADICIONALES',
      '4. MOVILIZACIÓN',
      '5. ADICIONALES',
      ETIQUETAS_TOTALES_ACTA.sinIgvUsd,
      ETIQUETAS_TOTALES_ACTA.tipoCambio,
      ETIQUETAS_TOTALES_ACTA.sinIgvPen,
      ETIQUETAS_TOTALES_ACTA.liquidado,
      '631.00',
      '3.8000',
      '2,397.80',
      'Por registrar',
      'DOCUMENTOS DE SUSTENTO',
      'Responsable',
      'DNI',
      'Cargo',
      'N.° de AFI / gasto',
      'Solped',
      'Orden de compra',
      'Hoja de entrada (HES)',
      'Zona demo 2',
      `serie ${tanque.serie}`,
      'Cuadrilla demo',
    ]) {
      expect(html).toContain(texto);
    }
    expect(html).toContain(
      `data-adjunto="si"><span class="casilla">X</span>${nombreInforme}</div>`,
    );
    expect(html).toContain(`data-adjunto="no"><span class="casilla"></span>${nombreMemoria}</div>`);
    // INF/ACTA: los informes y actas adjuntos.
    expect(acta.cabecera.informeActa).toEqual([nombreInforme]);
    // Texto escapado y sin la OT (REQ-051).
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toMatch(/\bOT\b/);
  });

  it('descarga el PDF del acta y lo niega al SOMA y a otra base (403)', async () => {
    const { servicioId, codigoActa } = await crearServicioFinal(bases.CTS);
    const pdf = await get(`/servicios/${servicioId}/acta-liquidacion/pdf`, coordinacion)
      .responseType('blob')
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toContain(
      `acta-liquidacion-${codigoActa}.pdf`.replace(/[^a-z0-9_.-]+/gi, '-'),
    );
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTS]);
    await get(`/servicios/${servicioId}/acta-liquidacion/pdf`, soma).expect(403);
    await get(`/servicios/${servicioId}/control-solgas`, soma).expect(403);
    const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    await get(`/servicios/${servicioId}/acta-liquidacion/pdf`, analistaLima).expect(403);
    await patch(`/servicios/${servicioId}/control-solgas`, analistaLima, {
      solped: 'SP-1',
    }).expect(403);
  });

  it('registra los datos de Solgas con bitácora; corregir exige motivo', async () => {
    const { servicioId } = await crearServicioFinal();
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const almacen = await crearUsuarioConToken(app, prisma, 'ALMACEN', [bases.CTL]);
    const ruta = `/servicios/${servicioId}/control-solgas`;

    const inicial = await get(ruta, analista).expect(200);
    expect(inicial.body).toMatchObject({
      valorizado: true,
      estado: 'POR_ENVIAR',
      control: null,
      clasificacion: { nombre: 'AFI' },
    });
    expect(inicial.body.versionFinal.numero).toBe(2);

    // Roles: solo los que trabajan la valorización escriben; el almacén solo lee.
    await patch(ruta, almacen, { solped: 'SP-1' }).expect(403);
    // Validaciones.
    await patch(ruta, analista, {}).expect(400);
    await patch(ruta, analista, { fechaEnvio: '2099-01-01' }).expect(400);
    await patch(ruta, analista, { fechaEnvio: '2026-02-30' }).expect(400);
    await patch(ruta, analista, { hes: 'H'.repeat(41) }).expect(400);
    await patch(ruta, analista, { solped: 'SP\n1' }).expect(400);

    const enviado = await patch(ruta, analista, {
      fechaEnvio: '2026-12-10',
      numeroAfiGasto: ' AFI-2026-001 ',
      tipoTrabajo: 'Mantenimiento preventivo',
      solped: '',
    }).expect(200);
    expect(enviado.body.estado).toBe('ENVIADO');
    expect(enviado.body.control).toMatchObject({
      fechaEnvio: '2026-12-10',
      numeroAfiGasto: 'AFI-2026-001',
      tipoTrabajo: 'Mantenimiento preventivo',
      solped: null,
      ordenCompra: null,
      hes: null,
    });

    const conOc = await patch(ruta, analista, { solped: 'SP-77', ordenCompra: 'OC-4500' }).expect(
      200,
    );
    expect(conOc.body.estado).toBe('CON_ORDEN_COMPRA');

    // Corregir un dato registrado exige motivo; completar uno vacío, no.
    const sinMotivo = await patch(ruta, analista, { ordenCompra: 'OC-4501' }).expect(400);
    expect(sinMotivo.body.message).toContain('Orden de compra');
    await patch(ruta, analista, { ordenCompra: null }).expect(400);
    await patch(ruta, analista, {
      ordenCompra: 'OC-4501',
      hes: 'HES-9',
      motivo: 'Número mal digitado',
    }).expect(200);
    const final = await get(ruta, coordinacion).expect(200);
    expect(final.body.estado).toBe('CON_HES');
    expect(final.body.control.ordenCompra).toBe('OC-4501');

    // Repetir los mismos datos no cambia nada ni deja otra entrada en la bitácora.
    await patch(ruta, analista, { hes: 'HES-9' }).expect(200);

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'Servicio', entidadId: String(servicioId), accion: 'CONTROL_SOLGAS' },
      orderBy: { id: 'asc' },
    });
    expect(bitacora).toHaveLength(3);
    expect(bitacora[0]!.antes).toEqual({
      fechaEnvio: null,
      numeroAfiGasto: null,
      tipoTrabajo: null,
    });
    expect(bitacora[0]!.despues).toEqual({
      fechaEnvio: '2026-12-10',
      numeroAfiGasto: 'AFI-2026-001',
      tipoTrabajo: 'Mantenimiento preventivo',
    });
    expect(bitacora[2]!.antes).toEqual({ ordenCompra: 'OC-4500', hes: null });
    expect(bitacora[2]!.despues).toEqual({ ordenCompra: 'OC-4501', hes: 'HES-9' });
    expect(bitacora[2]!.motivo).toBe('Número mal digitado');
    expect(bitacora[2]!.usuarioId).toBe(analista.id);

    // El acta imprime los datos registrados y la fecha de envío como fecha de emisión.
    const acta = await leerActa(servicioId);
    expect(acta.solgas).toMatchObject({
      clasificacion: 'AFI',
      numeroAfiGasto: 'AFI-2026-001',
      solped: 'SP-77',
      ordenCompra: 'OC-4501',
      hes: 'HES-9',
    });
    expect(acta.fechaEmision.toISOString().slice(0, 10)).toBe('2026-12-10');

    // Un servicio anulado ya no se edita.
    await prisma.servicio.update({
      where: { id: servicioId },
      data: { anuladoEn: new Date(), motivoAnulacion: 'Prueba' },
    });
    await patch(ruta, coordinacion, { tipoTrabajo: 'Otro', motivo: 'x' }).expect(409);
  });

  describe('estado de liquidación en la bolsa y el panel', () => {
    /** Servicios armados directo en la base: el filtro solo mira el monto final y los datos. */
    async function crearEscenario() {
      const prefijo = unico('LIQ').toUpperCase();
      const usuarioLote = await prisma.usuario.findUniqueOrThrow({
        where: { id: coordinacion.id },
      });
      const lote = await prisma.loteImportacion.create({
        data: {
          codigo: unico('L').slice(0, 20),
          archivoNombre: 'asignados-ficticio.xlsx',
          archivoSha256: unico('sha').padEnd(64, '0').slice(0, 64),
          usuarioId: usuarioLote.id,
          filas: 0,
          nuevos: 0,
          actualizados: 0,
          omitidos: 0,
          conError: 0,
          detalle: {},
        },
      });
      const base = await crearServicio(bases.CTN);
      const plantilla = await prisma.servicio.findUniqueOrThrow({ where: { id: base.servicioId } });
      const crear = async (
        sufijo: string,
        datos: { montoFinal?: number; estado?: 'CANCELADO'; anulado?: boolean },
        control?: { fechaEnvio?: Date; ordenCompra?: string; hes?: string; solped?: string },
      ) => {
        const servicio = await prisma.servicio.create({
          data: {
            instalacionId: plantilla.instalacionId,
            baseId: plantilla.baseId,
            actividadId: plantilla.actividadId,
            codigoActa: `${prefijo}-${sufijo}`,
            fechaAsignacion: ASIGNACION,
            loteId: lote.id,
            montoFinal: datos.montoFinal,
            estado: datos.estado,
            anuladoEn: datos.anulado ? new Date() : null,
          },
        });
        if (control) {
          await prisma.controlSolgas.create({ data: { servicioId: servicio.id, ...control } });
        }
        return servicio.codigoActa;
      };
      const envio = new Date('2026-12-01T00:00:00.000Z');
      const codigos = {
        sinFinal: await crear('SINFINAL', {}),
        porEnviar: await crear('PORENVIAR', { montoFinal: 100.5 }),
        porEnviarConSolped: await crear('SOLPED', { montoFinal: 200.25 }, { solped: 'SP-1' }),
        enviado: await crear('ENVIADO', { montoFinal: 300 }, { fechaEnvio: envio }),
        conOc: await crear('OC', { montoFinal: 400 }, { fechaEnvio: envio, ordenCompra: 'OC-1' }),
        conHes: await crear(
          'HES',
          { montoFinal: 500 },
          { fechaEnvio: envio, ordenCompra: 'OC-2', hes: 'HES-2' },
        ),
        cancelado: await crear('CANCELADO', { montoFinal: 1000, estado: 'CANCELADO' }),
        anulado: await crear('ANULADO', { montoFinal: 1000, anulado: true }),
      };
      return { prefijo, lote, codigos };
    }

    it('filtra la bolsa por estado de liquidación (la etapa más avanzada)', async () => {
      const { prefijo, codigos } = await crearEscenario();
      const listar = async (liquidacion: string) => {
        const respuesta = await http()
          .get('/api/servicios')
          .query({ q: prefijo, liquidacion, porPagina: 50 })
          .set(coordinacion.auth)
          .expect(200);
        return (respuesta.body.datos as { codigoActa: string }[]).map((s) => s.codigoActa).sort();
      };
      // Un cancelado o anulado no tiene acta por enviar.
      expect(await listar('POR_ENVIAR')).toEqual(
        [codigos.porEnviar, codigos.porEnviarConSolped].sort(),
      );
      expect(await listar('ENVIADO')).toEqual([codigos.enviado]);
      expect(await listar('CON_ORDEN_COMPRA')).toEqual([codigos.conOc]);
      expect(await listar('CON_HES')).toEqual([codigos.conHes]);
      await http()
        .get('/api/servicios')
        .query({ liquidacion: 'PAGADO' })
        .set(coordinacion.auth)
        .expect(400);
      // SOMA no ve los datos de Solgas: tampoco filtra por ellos.
      const soma = await crearUsuarioConToken(app, prisma, 'SOMA', [bases.CTS]);
      await http()
        .get('/api/servicios')
        .query({ liquidacion: 'CON_HES' })
        .set(soma.auth)
        .expect(403);
      await http().get('/api/servicios').query({ q: prefijo }).set(soma.auth).expect(200);
    });

    it('el panel muestra las actas por enviar y el monto por liquidar', async () => {
      const { lote } = await crearEscenario();
      const panel = await http()
        .get('/api/tablero')
        .query({ loteId: lote.id })
        .set(coordinacion.auth)
        .expect(200);
      // Por enviar: 100.50 + 200.25 (sin cancelados ni anulados; el mes no aplica).
      expect(panel.body.liquidacion).toEqual({ actasPorEnviar: 2, montoPorLiquidarUsd: '300.75' });
      const otroMes = await http()
        .get('/api/tablero')
        .query({ loteId: lote.id, mes: '2025-01' })
        .set(coordinacion.auth)
        .expect(200);
      expect(otroMes.body.liquidacion.actasPorEnviar).toBe(2);
      // Un analista de otra base no ve esos servicios.
      const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
      const ajeno = await http()
        .get('/api/tablero')
        .query({ loteId: lote.id })
        .set(analistaSur.auth)
        .expect(200);
      expect(ajeno.body.liquidacion).toEqual({ actasPorEnviar: 0, montoPorLiquidarUsd: '0.00' });
    });
  });
});
