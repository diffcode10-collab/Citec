import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, construirXlsx, crearApp, crearUsuarioConToken, unico } from './util.js';

/**
 * Importación del Excel de asignados de Solgas (REQ-050). Todos los datos son ficticios: los
 * archivos se arman en memoria con la misma cabecera que exporta la plataforma de Solgas.
 */
const COLUMNAS = [
  'Instalación',
  'Razón social',
  'Servicio',
  'Clasificación',
  'Activo',
  'Alcance',
  'Cod. Acta',
  'Contacto',
  'Dirección',
  'Departamento',
  'Provincia',
  'Rubro',
  'Coordenadas',
  'Ingeniero',
  'Programación',
  'Inicio Ejec.',
  'Fin Ejec.',
  'Comentario',
  'Estado',
  'Fecha Límite',
  'Fecha de asignación',
  'Última Modificación',
] as const;

type Fila = Partial<Record<(typeof COLUMNAS)[number], string>>;

const aFila = (fila: Fila) => COLUMNAS.map((columna) => fila[columna] ?? '');

describe('Importación del Excel de asignados de Solgas (REQ-050)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let coordinacion: Awaited<ReturnType<typeof crearUsuarioConToken>>;
  /** Servicio de Solgas ficticio mapeado a una actividad de prueba. */
  let servicioMapeado: string;
  let actividadId: number;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad de prueba' },
    });
    actividadId = actividad.id;
    servicioMapeado = `Servicio de prueba ${unico('s')}`;
    await prisma.catalogoItem.create({
      data: {
        tipo: 'SERVICIO_SOLGAS',
        codigo: unico('SS').toUpperCase().replace(/-/g, '_').slice(0, 30),
        nombre: servicioMapeado,
        actividadId,
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  let secuencia = 0;
  /** Identificador y código de acta únicos con la forma de Solgas. */
  function acta(base: 'CTL' | 'CTN' | 'CTS' = 'CTN', identificador?: string) {
    const id = identificador ?? unico('I').toUpperCase().replace(/-/g, '');
    const digitos = String(10_000_000 + (secuencia++ % 89_999_999)).slice(-8);
    return `${id}MPVINT${base}${digitos}`;
  }

  function fila(datos: Fila = {}): Fila {
    return {
      Instalación: unico('N').replace(/-/g, '').slice(0, 20),
      'Razón social': 'Cliente Ficticio S.A.C.',
      Servicio: servicioMapeado,
      Clasificación: 'AFI',
      Activo: 'INSTALACION',
      Alcance: 'Alcance ficticio',
      'Cod. Acta': acta(),
      Contacto: 'Contacto Ficticio',
      Dirección: 'Av. Ficticia 123',
      Departamento: 'LIMA',
      Provincia: 'LIMA',
      Rubro: 'DC - RUBRO FICTICIO',
      Coordenadas: '-12.0, -77.0',
      Ingeniero: 'Ingeniero Ficticio',
      Comentario: 'Texto fijo que se ignora',
      Estado: 'PENDIENTE',
      'Fecha Límite': '—',
      'Fecha de asignación': '15/11/2026',
      'Última Modificación': '—',
      ...datos,
    };
  }

  async function importar(filas: Fila[], simular: boolean, auth = coordinacion.auth) {
    const archivo = await construirXlsx(COLUMNAS, filas.map(aFila));
    return request(app.getHttpServer())
      .post(`/api/importaciones/asignados?simular=${simular}`)
      .set(auth)
      .attach('archivo', archivo, 'asignados.xlsx');
  }

  it('la vista previa clasifica las filas sin escribir nada', async () => {
    const nueva = fila({ Alcance: `Alcance ${unico('a')}` });
    const standBy = fila({ Estado: 'STAND_BY' });
    const sinBase = fila({ 'Cod. Acta': unico('SINBASE').toUpperCase() });
    const sinMapear = fila({ Servicio: `Servicio nuevo ${unico('x')}` });
    const repetida = fila({ 'Cod. Acta': nueva['Cod. Acta'] });
    const invalida = fila({ 'Fecha de asignación': '31/02/2026' });

    const res = await importar([nueva, standBy, sinBase, sinMapear, repetida, invalida], true);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      simulado: true,
      cargado: false,
      lote: null,
      resumen: { filas: 6, nuevos: 1, actualizados: 0, omitidos: 1, conError: 4 },
    });
    expect(res.body.nuevos[0]).toMatchObject({
      fila: 2,
      codigoActa: nueva['Cod. Acta'],
      instalacionNueva: true,
      base: 'CTN',
      fechaLimite: null,
      fechaAsignacion: '2026-11-15',
    });
    expect(res.body.omitidos[0]).toMatchObject({ fila: 3, motivo: 'STAND_BY' });
    const errores = Object.fromEntries(
      res.body.errores.map((e: { fila: number; motivos: string[] }) => [e.fila, e.motivos[0]]),
    );
    expect(errores[4]).toMatch(/base reconocible/);
    expect(errores[5]).toMatch(/no está mapeado/);
    expect(errores[6]).toMatch(/repetido en el archivo \(fila 2\)/);
    expect(errores[7]).toMatch(/Fecha de asignación/);
    expect(res.body.catalogosNuevos).toEqual(
      expect.arrayContaining([
        { tipo: 'ALCANCE', nombre: nueva.Alcance },
        { tipo: 'SERVICIO_SOLGAS', nombre: sinMapear.Servicio },
      ]),
    );

    expect(await prisma.servicio.findUnique({ where: { codigoActa: nueva['Cod. Acta']! } })).toBe(
      null,
    );
    expect(
      await prisma.instalacion.findUnique({ where: { numero: nueva.Instalación! } }),
    ).toBeNull();
    expect(
      await prisma.catalogoItem.findFirst({ where: { tipo: 'ALCANCE', nombre: nueva.Alcance } }),
    ).toBeNull();
  });

  it('carga el lote: servicios pendientes sin ficha, instalación y catálogos nuevos', async () => {
    const rubro = `DC - RUBRO ${unico('r')}`;
    const clasificacion = `GASTO ${unico('c')}`;
    const nueva = fila({ Rubro: rubro, Clasificación: clasificacion });
    const sinMapear = fila({ Servicio: `Servicio sin mapear ${unico('x')}` });

    const res = await importar([nueva, sinMapear], false);
    expect(res.status).toBe(201);
    expect(res.body.cargado).toBe(true);
    expect(res.body.lote.codigo).toMatch(/^L-\d{8}-\d{2,}$/);
    expect(res.body.resumen).toMatchObject({ nuevos: 1, conError: 1 });

    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { codigoActa: nueva['Cod. Acta']! },
      include: {
        instalacion: { include: { rubro: true } },
        clasificacion: true,
        alcance: true,
        servicioSolgas: true,
        historial: true,
        _count: { select: { versiones: true } },
      },
    });
    expect(servicio).toMatchObject({
      estado: 'PENDIENTE',
      baseId: bases.CTN,
      baseConfirmada: false,
      revisarImportacion: false,
      loteId: res.body.lote.id,
      actividadId,
      ingenieroSolgas: 'Ingeniero Ficticio',
      fechaLimite: null,
      _count: { versiones: 0 },
    });
    expect(servicio.servicioSolgas?.nombre).toBe(servicioMapeado);
    expect(servicio.clasificacion?.nombre).toBe(clasificacion);
    expect(servicio.alcance?.nombre).toBe('Alcance ficticio');
    expect(servicio.instalacion).toMatchObject({
      numero: nueva.Instalación,
      razonSocial: 'Cliente Ficticio S.A.C.',
      baseId: bases.CTN,
      direccion: 'Av. Ficticia 123',
      provincia: 'LIMA',
      departamento: 'LIMA',
      contactoNombre: 'Contacto Ficticio',
    });
    expect(servicio.instalacion.rubro?.nombre).toBe(rubro);
    expect(servicio.historial[0]).toMatchObject({ tipo: 'CREACION' });
    expect(servicio.historial[0]!.comentario).toContain(res.body.lote.codigo);

    // El servicio sin mapear no se crea, pero su valor queda en el catálogo para mapearlo.
    const item = await prisma.catalogoItem.findFirstOrThrow({
      where: { tipo: 'SERVICIO_SOLGAS', nombre: sinMapear.Servicio },
    });
    expect(item.actividadId).toBeNull();
    expect(item.codigo).toMatch(/^SERVICIO_SIN_MAPEAR_/);
    expect(
      await prisma.servicio.findUnique({ where: { codigoActa: sinMapear['Cod. Acta']! } }),
    ).toBeNull();

    const lote = await request(app.getHttpServer())
      .get(`/api/importaciones/lotes/${res.body.lote.id}`)
      .set(coordinacion.auth)
      .expect(200);
    expect(lote.body).toMatchObject({ codigo: res.body.lote.codigo, nuevos: 1, conError: 1 });
    expect(lote.body.detalle.nuevos[0].servicioId).toBe(servicio.id);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'LoteImportacion', entidadId: String(res.body.lote.id) },
      }),
    ).toBe(1);

    // Mapeado desde Maestros → Catálogos, la fila entra en la siguiente importación.
    await request(app.getHttpServer())
      .patch(`/api/catalogos/items/${item.id}`)
      .set(coordinacion.auth)
      .send({ actividadId })
      .expect(200);
    const otra = await importar([sinMapear], false);
    expect(otra.body.resumen).toMatchObject({ nuevos: 1, conError: 0 });
  });

  it('reimportar el mismo archivo deja todo «sin cambios» y avisa que ya se importó', async () => {
    const filas = [fila(), fila({ Estado: 'STAND_BY' })];
    const archivo = await construirXlsx(COLUMNAS, filas.map(aFila));
    const enviar = (simular: boolean) =>
      request(app.getHttpServer())
        .post(`/api/importaciones/asignados?simular=${simular}`)
        .set(coordinacion.auth)
        .attach('archivo', archivo, 'asignados.xlsx')
        .expect(201);

    const primero = await enviar(false);
    expect(primero.body.resumen).toMatchObject({ nuevos: 1, omitidos: 1 });
    const segundo = await enviar(true);
    expect(segundo.body.yaImportado).toMatchObject({ codigo: primero.body.lote.codigo });
    expect(segundo.body.resumen).toMatchObject({ nuevos: 0, actualizados: 0, omitidos: 2 });
    expect(segundo.body.omitidos.map((o: { motivo: string }) => o.motivo).sort()).toEqual([
      'SIN_CAMBIOS',
      'STAND_BY',
    ]);
  });

  it('un cambio de Solgas actualiza sus datos, queda en el historial y marca para revisión', async () => {
    const original = fila({ 'Fecha Límite': '20/12/2026' });
    await importar([original], false).then((r) => expect(r.body.resumen.nuevos).toBe(1));
    const { id } = await prisma.servicio.findUniqueOrThrow({
      where: { codigoActa: original['Cod. Acta']! },
    });
    await prisma.servicio.update({ where: { id }, data: { estado: 'PROGRAMADO' } });

    const cambiada = {
      ...original,
      Ingeniero: 'Otro Ingeniero Ficticio',
      Clasificación: 'GASTO',
      'Fecha Límite': '31/12/2026',
      // Datos de la instalación: no se pisan.
      'Razón social': 'Otra Razón Social',
    };
    const res = await importar([cambiada], false);
    expect(res.body.resumen).toMatchObject({ actualizados: 1, nuevos: 0 });
    expect(res.body.actualizados[0].cambios).toEqual([
      { campo: 'clasificacion', antes: 'AFI', despues: 'GASTO' },
      { campo: 'ingenieroSolgas', antes: 'Ingeniero Ficticio', despues: 'Otro Ingeniero Ficticio' },
      { campo: 'fechaLimite', antes: '2026-12-20', despues: '2026-12-31' },
    ]);

    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { id },
      include: {
        historial: { where: { tipo: 'IMPORTACION' } },
        instalacion: true,
        clasificacion: true,
      },
    });
    expect(servicio).toMatchObject({
      estado: 'PROGRAMADO',
      revisarImportacion: true,
      ingenieroSolgas: 'Otro Ingeniero Ficticio',
    });
    expect(servicio.fechaLimite?.toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(servicio.clasificacion?.nombre).toBe('GASTO');
    expect(servicio.instalacion.razonSocial).toBe('Cliente Ficticio S.A.C.');
    expect(servicio.historial).toHaveLength(1);
    expect(servicio.historial[0]!.comentario).toBe(`Lote ${res.body.lote.codigo}`);
    expect(servicio.historial[0]!.despues).toEqual(res.body.actualizados[0].cambios);

    // La bolsa la muestra como «por revisar»; el analista la marca como revisada.
    const bolsa = await request(app.getHttpServer())
      .get('/api/servicios')
      .query({ revisarImportacion: true, q: original['Cod. Acta'] })
      .set(coordinacion.auth)
      .expect(200);
    expect(bolsa.body.datos).toHaveLength(1);
    expect(bolsa.body.datos[0]).toMatchObject({ revisarImportacion: true });

    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/revision-importacion`)
      .set(analista.auth)
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/servicios/${id}/revision-importacion`)
      .set(analista.auth)
      .expect(409);
    const revisado = await prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect(revisado.revisarImportacion).toBe(false);
  });

  it('una fecha límite vacía en el archivo no borra la que puso el analista', async () => {
    const original = fila();
    await importar([original], false);
    const { id } = await prisma.servicio.findUniqueOrThrow({
      where: { codigoActa: original['Cod. Acta']! },
    });
    await request(app.getHttpServer())
      .patch(`/api/servicios/${id}`)
      .set(coordinacion.auth)
      .send({ fechaLimite: '2027-01-15' })
      .expect(200);

    const res = await importar([original], false);
    expect(res.body.resumen).toMatchObject({ actualizados: 0, omitidos: 1 });
    expect(res.body.omitidos[0].motivo).toBe('SIN_CAMBIOS');
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect(servicio.fechaLimite?.toISOString().slice(0, 10)).toBe('2027-01-15');
    expect(servicio.revisarImportacion).toBe(false);
  });

  it('STAND_BY no se carga; cuando pasa a PENDIENTE entra como nuevo', async () => {
    const enEspera = fila({ Estado: 'STAND_BY' });
    const primero = await importar([enEspera], false);
    expect(primero.body.resumen).toMatchObject({ nuevos: 0, omitidos: 1 });
    expect(
      await prisma.servicio.findUnique({ where: { codigoActa: enEspera['Cod. Acta']! } }),
    ).toBeNull();

    const segundo = await importar([{ ...enEspera, Estado: 'PENDIENTE' }], false);
    expect(segundo.body.resumen).toMatchObject({ nuevos: 1 });
    expect(
      await prisma.servicio.findUnique({ where: { codigoActa: enEspera['Cod. Acta']! } }),
    ).not.toBeNull();
  });

  it('a un servicio anulado no se le hace nada', async () => {
    const original = fila();
    await importar([original], false);
    const { id } = await prisma.servicio.findUniqueOrThrow({
      where: { codigoActa: original['Cod. Acta']! },
    });
    await prisma.servicio.update({
      where: { id },
      data: { anuladoEn: new Date(), motivoAnulacion: 'Prueba' },
    });
    const res = await importar([{ ...original, Ingeniero: 'Otro' }], false);
    expect(res.body.omitidos[0]).toMatchObject({ motivo: 'ANULADO', servicioId: id });
    const servicio = await prisma.servicio.findUniqueOrThrow({ where: { id } });
    expect(servicio.ingenieroSolgas).toBe('Ingeniero Ficticio');
  });

  it('instalación existente: enlaza el tanque por la serie y solo completa datos vacíos', async () => {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('E').replace(/-/g, ''),
        razonSocial: 'Razón Social Registrada',
        baseId: bases.CTS,
        direccion: 'Dirección registrada',
      },
    });
    const serie = unico('T').toUpperCase().replace(/-/g, '');
    const tanque = await prisma.tanque.create({
      data: { instalacionId: instalacion.id, serie, capacidadGal: 500 },
    });
    const nueva = fila({
      Instalación: instalacion.numero,
      'Razón social': 'Otra Razón Social',
      'Cod. Acta': acta('CTL', `${serie}A_`),
    });
    const res = await importar([nueva], false);
    expect(res.body.nuevos[0]).toMatchObject({
      instalacionNueva: false,
      base: 'CTL',
      tanque: serie,
    });

    const servicio = await prisma.servicio.findUniqueOrThrow({
      where: { codigoActa: nueva['Cod. Acta']! },
      include: { instalacion: true },
    });
    expect(servicio).toMatchObject({ tanqueId: tanque.id, baseId: bases.CTL });
    expect(servicio.instalacion).toMatchObject({
      razonSocial: 'Razón Social Registrada',
      baseId: bases.CTS,
      direccion: 'Dirección registrada',
      provincia: 'LIMA',
      contactoNombre: 'Contacto Ficticio',
    });
  });

  it('separa el contacto que viene en una sola celda sin tocar lo registrado (REQ-130)', async () => {
    const celda = 'Ana Demo - 900000001 / ana@cliente.test';
    const registrada = async (contacto: object) =>
      (
        await prisma.instalacion.create({
          data: {
            numero: unico('E').replace(/-/g, ''),
            razonSocial: 'Cliente Ficticio',
            baseId: bases.CTN,
            ...contacto,
          },
        })
      ).numero;
    const nueva = fila({ Contacto: celda });
    const correoMalo = fila({ Contacto: 'Ana Demo 900000001 ana@@cliente.test' });
    const conContacto = fila({
      Contacto: celda,
      Instalación: await registrada({ contactoNombre: 'Luis Demo' }),
    });
    const conTelefono = fila({
      Contacto: celda,
      Instalación: await registrada({ contactoTelefono: '900 000 009' }),
    });
    const res = await importar([nueva, correoMalo, conContacto, conTelefono], false);
    expect(res.body.resumen).toMatchObject({ nuevos: 4, conError: 0 });
    const contacto = async (f: Fila) => {
      const i = await prisma.instalacion.findUniqueOrThrow({ where: { numero: f.Instalación! } });
      return [i.contactoNombre, i.contactoTelefono, i.contactoCorreo];
    };
    expect(await contacto(nueva)).toEqual(['Ana Demo', '900000001', 'ana@cliente.test']);
    // Un correo que no es válido no va a su campo: la celda queda completa para corregirla.
    expect(await contacto(correoMalo)).toEqual([correoMalo.Contacto, null, null]);
    // Ya tenía contacto: no se le agrega el teléfono de otra persona.
    expect(await contacto(conContacto)).toEqual(['Luis Demo', null, null]);
    // Ya tenía otro teléfono: se conserva y el del archivo no se pierde.
    expect(await contacto(conTelefono)).toEqual([
      'Ana Demo - 900000001',
      '900 000 009',
      'ana@cliente.test',
    ]);
  });

  it('confirmar la base: la ficha la confirma o la corrige', async () => {
    const a = fila();
    const b = fila();
    const res = await importar([a, b], false);
    const servicios = await prisma.servicio.findMany({
      where: { loteId: res.body.lote.id },
      orderBy: { id: 'asc' },
    });
    expect(servicios.every((s) => !s.baseConfirmada)).toBe(true);

    const bolsa = await request(app.getHttpServer())
      .get('/api/servicios')
      .query({ loteId: res.body.lote.id, baseSinConfirmar: true, sinFicha: true })
      .set(coordinacion.auth)
      .expect(200);
    expect(bolsa.body.total).toBe(2);
    expect(bolsa.body.datos[0].lote).toMatchObject({ codigo: res.body.lote.codigo });

    // Un analista de otra base no la puede confirmar.
    const ajeno = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicios[0]!.id}/confirmar-base`)
      .set(ajeno.auth)
      .send({})
      .expect(403);

    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicios[0]!.id}/confirmar-base`)
      .set(analista.auth)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicios[0]!.id}/confirmar-base`)
      .set(analista.auth)
      .send({})
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/servicios/${servicios[1]!.id}/confirmar-base`)
      .set(coordinacion.auth)
      .send({ baseId: bases.CTL })
      .expect(201);

    const [primero, segundo] = await Promise.all(
      servicios.map((s) => prisma.servicio.findUniqueOrThrow({ where: { id: s.id } })),
    );
    expect(primero).toMatchObject({ baseConfirmada: true, baseId: bases.CTN });
    expect(segundo).toMatchObject({ baseConfirmada: true, baseId: bases.CTL });
  });

  it('reconoce la hoja «Exportado» y los encabezados con codificación rota', async () => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet('Resumen').addRow(['otra hoja']);
    const hoja = libro.addWorksheet('Exportado');
    hoja.addRow(COLUMNAS.map((c) => c.replace('ó', 'Ã³').replace('í', 'Ã­')));
    const nueva = fila();
    hoja.addRow(aFila(nueva));
    const archivo = Buffer.from((await libro.xlsx.writeBuffer()) as unknown as ArrayBuffer);
    const res = await request(app.getHttpServer())
      .post('/api/importaciones/asignados?simular=true')
      .set(coordinacion.auth)
      .attach('archivo', archivo, 'asignados.xlsx')
      .expect(201);
    expect(res.body.resumen).toMatchObject({ filas: 1, nuevos: 1 });

    const sinColumna = await construirXlsx(['Instalación', 'Servicio'], [['1', 'x']]);
    const error = await request(app.getHttpServer())
      .post('/api/importaciones/asignados?simular=true')
      .set(coordinacion.auth)
      .attach('archivo', sinColumna, 'otro.xlsx')
      .expect(400);
    expect(error.body.message).toMatch(/faltan las columnas/);
  });

  it('permisos: importan Gerencia y Coordinación; los lotes los leen los roles globales', async () => {
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTN]);
    const administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
    const gerencia = await crearUsuarioConToken(app, prisma, 'GERENCIA');

    expect((await importar([fila()], true, analista.auth)).status).toBe(403);
    expect((await importar([fila()], true, administracion.auth)).status).toBe(403);
    expect((await importar([fila()], true, gerencia.auth)).status).toBe(201);

    await request(app.getHttpServer())
      .get('/api/importaciones/lotes')
      .set(analista.auth)
      .expect(403);
    const lotes = await request(app.getHttpServer())
      .get('/api/importaciones/lotes')
      .set(administracion.auth)
      .expect(200);
    expect(lotes.body.total).toBeGreaterThan(0);
  });
});
