import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DocumentosModule } from '../src/documentos/documentos.module.js';
import { ReportesModule } from '../src/reportes/reportes.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hoyEnLima } from '../src/tipo-cambio/tipo-cambio.module.js';
import { asegurarBases, crearUsuarioConToken, unico } from './util.js';

/** Igual que `crearApp()` de util.ts, más los módulos de documentos y reportes. */
async function crearAppReportes() {
  const modulo = await Test.createTestingModule({
    imports: [AppModule, DocumentosModule, ReportesModule],
  }).compile();
  const app = modulo.createNestApplication();
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

type Fila = Record<string, ExcelJS.CellValue>;

/** Lee una hoja del .xlsx como cabecera + filas indexadas por el título de la columna. */
async function leerTabla(cuerpo: Buffer, hojaIndice = 0) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(cuerpo as unknown as ExcelJS.Buffer);
  const hoja = libro.worksheets[hojaIndice]!;
  const cabecera = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(String);
  const filas: Fila[] = [];
  for (let r = 2; r <= hoja.rowCount; r++) {
    const fila: Fila = {};
    cabecera.forEach((titulo, i) => {
      fila[titulo] = hoja.getRow(r).getCell(i + 1).value;
    });
    filas.push(fila);
  }
  return { hoja, cabecera, filas };
}

describe('Reportes en Excel (REQ-034)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

  beforeAll(async () => {
    ({ app, prisma } = await crearAppReportes());
    bases = await asegurarBases(prisma);
    await prisma.parametro.upsert({
      where: { clave: 'HORAS_VALORIZACION' },
      update: { valor: '12' },
      create: {
        clave: 'HORAS_VALORIZACION',
        grupo: 'alertas',
        nombre: 'Horas',
        tipo: 'NUMERO',
        valor: '12',
      },
    });
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const descargar = (ruta: string, auth: Record<string, string>, query: object = {}) =>
    request(app.getHttpServer()).get(`/api${ruta}`).query(query).set(auth).responseType('blob');

  /** `etiqueta` encabeza el código de acta (único por corrida): `ACTA<etiqueta>-…`. */
  async function crearServicio(baseId: number, etiqueta: string, extra: object = {}) {
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Actividad demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico(`ACTA${etiqueta}`).toUpperCase(),
        fechaAsignacion: new Date('2026-10-15T00:00:00.000Z'),
        fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
        montoPreliminar: '1234.5',
        ...extra,
      },
    });
    return { servicio, numero: instalacion.numero };
  }

  it('lista los reportes disponibles', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const lista = await request(app.getHttpServer())
      .get('/api/reportes')
      .set(coordinacion.auth)
      .expect(200);
    expect(lista.body.map((r: { codigo: string }) => r.codigo)).toEqual([
      'servicios',
      'servicios-pendientes',
      'valorizaciones',
      'diferencias',
      'cumplimiento-12h',
    ]);
  });

  it('servicios.xlsx: columnas, montos numéricos, filtro por fecha y base del usuario', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const lima = await crearServicio(bases.CTL, '62000001');

    const respuesta = await descargar('/reportes/servicios.xlsx', coordinacion.auth, {
      baseId: bases.CTL,
      desde: '2026-10-15',
      hasta: '2026-10-15',
    }).expect(200);
    expect(respuesta.headers['content-type']).toContain('spreadsheetml');
    const { hoja, cabecera, filas } = await leerTabla(respuesta.body as Buffer);
    expect(cabecera).toEqual(
      expect.arrayContaining([
        'Código de acta',
        'N.° instalación',
        'Base',
        'Estado',
        'Monto preliminar USD',
      ]),
    );
    expect(hoja.autoFilter).toBeTruthy();
    const fila = filas.find((f) => f['N.° instalación'] === lima.numero);
    expect(fila).toBeDefined();
    expect(fila!['Código de acta']).toBe(lima.servicio.codigoActa);
    expect(cabecera).not.toContain('OT');
    expect(fila!['Monto preliminar USD']).toBe(1234.5);
    expect(filas.every((f) => f['Base'] === 'CTL')).toBe(true);
    const columnaMonto = cabecera.indexOf('Monto preliminar USD') + 1;
    expect(hoja.getColumn(columnaMonto).numFmt).toBe('#,##0.00');

    // Fuera del rango de fechas no aparece.
    const fuera = await descargar('/reportes/servicios.xlsx', coordinacion.auth, {
      desde: '2026-10-16',
    }).expect(200);
    expect(
      (await leerTabla(fuera.body as Buffer)).filas.some(
        (f) => f['N.° instalación'] === lima.numero,
      ),
    ).toBe(false);

    // El analista del Sur no ve Lima (sin filtro) y no puede pedir la base de Lima.
    const sur = await descargar('/reportes/servicios.xlsx', analistaSur.auth).expect(200);
    const filasSur = (await leerTabla(sur.body as Buffer)).filas;
    expect(filasSur.some((f) => f['N.° instalación'] === lima.numero)).toBe(false);
    expect(filasSur.every((f) => f['Base'] === 'CTS')).toBe(true);
    await request(app.getHttpServer())
      .get('/api/reportes/servicios.xlsx')
      .query({ baseId: bases.CTL })
      .set(analistaSur.auth)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/reportes/servicios.xlsx')
      .query({ desde: '2026-10-20', hasta: '2026-10-01' })
      .set(coordinacion.auth)
      .expect(400);
  });

  it('servicios.xlsx: un servicio sin fecha límite dice «Sin fecha límite» (REQ-054)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const sinFecha = await crearServicio(bases.CTL, '62000054', { fechaLimite: null });

    const respuesta = await descargar('/reportes/servicios.xlsx', coordinacion.auth, {
      baseId: bases.CTL,
      desde: '2026-10-15',
      hasta: '2026-10-15',
    }).expect(200);
    const { filas } = await leerTabla(respuesta.body as Buffer);
    const fila = filas.find((f) => f['N.° instalación'] === sinFecha.numero);
    expect(fila?.['Fecha límite']).toBe('Sin fecha límite');
  });

  it('servicios-pendientes.xlsx: solo lo que falta ejecutar, con su situación y los días al límite (REQ-095)', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const hoyDia = new Date(`${hoyEnLima()}T00:00:00.000Z`);
    const dia = (desplazamiento: number) =>
      new Date(hoyDia.getTime() + desplazamiento * 86_400_000);
    const vencido = await crearServicio(bases.CTL, '95000001', { fechaLimite: dia(-3) });
    const enPlazo = await crearServicio(bases.CTL, '95000002', {
      fechaLimite: dia(5),
      estado: 'PROGRAMADO',
    });
    const sinFecha = await crearServicio(bases.CTL, '95000003', { fechaLimite: null });
    const ejecutado = await crearServicio(bases.CTL, '95000004', { estado: 'EJECUTADO' });
    const anulado = await crearServicio(bases.CTL, '95000005', { anuladoEn: new Date() });

    const respuesta = await descargar('/reportes/servicios-pendientes.xlsx', coordinacion.auth, {
      baseId: bases.CTL,
    }).expect(200);
    expect(respuesta.headers['content-disposition']).toContain('reporte-servicios-pendientes');
    const { filas } = await leerTabla(respuesta.body as Buffer);
    const de = (numero: string) => filas.find((f) => f['N.° instalación'] === numero);

    expect(de(vencido.numero)).toMatchObject({ Situación: 'Vencido', 'Días para el límite': -3 });
    expect(de(enPlazo.numero)).toMatchObject({
      Estado: 'PROGRAMADO',
      Situación: 'En plazo',
      'Días para el límite': 5,
      Homologación: 'No requiere',
    });
    expect(de(sinFecha.numero)).toMatchObject({
      'Fecha límite': 'Sin fecha límite',
      Situación: 'Sin fecha límite',
    });
    expect(de(ejecutado.numero)).toBeUndefined();
    expect(de(anulado.numero)).toBeUndefined();
    // Del más urgente al menos urgente; sin fecha límite, al final.
    const posicion = (numero: string) => filas.findIndex((f) => f['N.° instalación'] === numero);
    expect(posicion(vencido.numero)).toBeLessThan(posicion(enPlazo.numero));
    expect(posicion(enPlazo.numero)).toBeLessThan(posicion(sinFecha.numero));
  });

  it('valorizaciones.xlsx y diferencias.xlsx: filas esperadas y base del usuario', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const lima = await crearServicio(bases.CTL, '62000002');
    await prisma.versionValorizacion.create({
      data: {
        servicioId: lima.servicio.id,
        numero: 1,
        estado: 'PRELIMINAR',
        numeroCotizacion: unico('COT'),
        tipoCambio: '3.8',
        fechaTipoCambio: new Date('2026-01-01T00:00:00.000Z'),
        factorRentabilidad: '1.3',
        ingresoUsd: '100',
        costoUsd: '70',
        margenUsd: '30',
        igvUsd: '18',
        totalUsd: '118',
      },
    });
    const motivo = await prisma.catalogoItem.create({
      data: { tipo: 'MOTIVO_DIFERENCIA', codigo: unico('MD'), nombre: 'Ajuste de cantidades' },
    });
    await prisma.diferencia.create({
      data: {
        servicioId: lima.servicio.id,
        tipo: 'D1',
        montoUsd: '12.5',
        motivoId: motivo.id,
        comentario: 'Comentario ficticio',
      },
    });
    const hoy = hoyEnLima();

    const valorizaciones = await descargar('/reportes/valorizaciones.xlsx', coordinacion.auth, {
      desde: hoy,
      hasta: hoy,
    }).expect(200);
    const tablaV = await leerTabla(valorizaciones.body as Buffer);
    expect(tablaV.cabecera).toEqual(
      expect.arrayContaining(['N.° cotización', 'Ingreso USD (sin IGV)', 'Total con IGV USD']),
    );
    const filaV = tablaV.filas.find((f) => f['N.° instalación'] === lima.numero);
    expect(filaV?.['Total con IGV USD']).toBe(118);
    expect(filaV?.['Margen USD']).toBe(30);
    expect(filaV?.['Estado']).toBe('PRELIMINAR');

    const diferencias = await descargar('/reportes/diferencias.xlsx', coordinacion.auth, {
      baseId: bases.CTL,
    }).expect(200);
    const tablaD = await leerTabla(diferencias.body as Buffer);
    expect(tablaD.cabecera).toEqual([
      'Código de acta',
      'N.° instalación',
      'Razón social',
      'Base',
      'Tipo',
      'Monto USD',
      'Motivo',
      'Comentario',
      'Registrada en',
    ]);
    const filaD = tablaD.filas.find((f) => f['N.° instalación'] === lima.numero);
    expect(filaD?.['Monto USD']).toBe(12.5);
    expect(filaD?.['Tipo']).toBe('Δ1 final − preliminar');
    expect(filaD?.['Motivo']).toBe('Ajuste de cantidades');

    for (const ruta of ['/reportes/valorizaciones.xlsx', '/reportes/diferencias.xlsx']) {
      const sur = await descargar(ruta, analistaSur.auth).expect(200);
      expect(
        (await leerTabla(sur.body as Buffer)).filas.some(
          (f) => f['N.° instalación'] === lima.numero,
        ),
      ).toBe(false);
    }
  });

  it('cumplimiento-12h.xlsx: por analista, dentro y fuera de plazo y % de cumplimiento', async () => {
    const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const culminado = new Date('2026-11-10T15:00:00.000Z'); // 10:00 en Lima
    const horas = (h: number) => new Date(culminado.getTime() + h * 60 * 60 * 1000);
    const base = { culminadoEn: culminado, culminadoPorId: analista.id };
    // Dentro (5 h), dentro (11 h), fuera (20 h), sin valorizar y vencido.
    await crearServicio(bases.CTL, '62000010', { ...base, valorizadoEn: horas(5) });
    await crearServicio(bases.CTL, '62000011', { ...base, valorizadoEn: horas(11) });
    await crearServicio(bases.CTL, '62000012', {
      ...base,
      valorizadoEn: horas(20),
      fueraDePlazo: true,
    });
    await crearServicio(bases.CTL, '62000013', { ...base });
    // Culminado otro día: fuera del filtro.
    await crearServicio(bases.CTL, '62000014', {
      culminadoEn: new Date('2026-11-12T15:00:00.000Z'),
      culminadoPorId: analista.id,
      valorizadoEn: new Date('2026-11-12T16:00:00.000Z'),
    });

    const respuesta = await descargar('/reportes/cumplimiento-12h.xlsx', coordinacion.auth, {
      baseId: bases.CTL,
      desde: '2026-11-10',
      hasta: '2026-11-10',
    }).expect(200);
    const resumen = await leerTabla(respuesta.body as Buffer, 0);
    expect(resumen.cabecera).toEqual([
      'Analista',
      'Usuario',
      'Servicios culminados',
      'Valorizados dentro de 12 h',
      'Fuera de plazo',
      'Pendientes en plazo',
      '% de cumplimiento',
    ]);
    const fila = resumen.filas.find((f) => f['Usuario'] === analista.usuario);
    expect(fila).toBeDefined();
    expect(fila!['Servicios culminados']).toBe(4);
    expect(fila!['Valorizados dentro de 12 h']).toBe(2);
    expect(fila!['Fuera de plazo']).toBe(2);
    expect(fila!['Pendientes en plazo']).toBe(0);
    expect(fila!['% de cumplimiento']).toBe(50);

    const detalle = await leerTabla(respuesta.body as Buffer, 1);
    const actas = detalle.filas
      .filter((f) => f['Analista'] === `Prueba ANALISTA`)
      .map((f) => String(f['Código de acta']).split('-')[0]);
    expect(actas).toEqual(
      expect.arrayContaining(['ACTA62000010', 'ACTA62000011', 'ACTA62000012', 'ACTA62000013']),
    );
    expect(actas).not.toContain('ACTA62000014');

    // El analista del Sur no ve los servicios de Lima.
    const sur = await descargar('/reportes/cumplimiento-12h.xlsx', analistaSur.auth).expect(200);
    expect(
      (await leerTabla(sur.body as Buffer)).filas.some((f) => f['Usuario'] === analista.usuario),
    ).toBe(false);
  });
});
