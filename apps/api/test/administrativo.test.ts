import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearItemCatalogo, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

/** REQ-097: control administrativo por servicio. Datos ficticios. */
describe('Módulo Administrativo (REQ-097)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let administracion: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    for (const [clave, nombre, valor] of [
      ['IGV', 'IGV', '18'],
      ['DETRACCION', 'Detracción', '12'],
    ] as const) {
      await prisma.parametro.upsert({
        where: { clave },
        update: { valor },
        create: { clave, grupo: 'calculo', nombre, tipo: 'PORCENTAJE', valor },
      });
    }
    administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const listar = (usuario: Usuario, query: object) =>
    http().get('/api/administrativo').query(query).set(usuario.auth);
  const guardar = (usuario: Usuario, servicioId: number, cuerpo: object) =>
    http().patch(`/api/administrativo/${servicioId}`).set(usuario.auth).send(cuerpo);

  /** Servicio ejecutado y valorizado en USD 1000, con límite el 20/11 y culminado el 18/11. */
  async function crearServicio(extra: object = {}) {
    const instalacion = await prisma.instalacion.create({
      data: {
        numero: unico('INS'),
        razonSocial: 'Cliente ficticio',
        baseId: bases.CTL,
        contactoNombre: 'Contacto Demo',
        contactoTelefono: '999000111',
        contactoCorreo: 'contacto@ejemplo.test',
      },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    return prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId: bases.CTL,
        actividadId: actividad.id,
        codigoActa: unico('ACTAADM').toUpperCase(),
        estado: 'EJECUTADO',
        fechaAsignacion: new Date('2026-11-10T00:00:00.000Z'),
        fechaLimite: new Date('2026-11-20T00:00:00.000Z'),
        inicioReal: new Date('2026-11-18T14:00:00.000Z'),
        culminadoEn: new Date('2026-11-18T22:00:00.000Z'),
        ingenieroSolgas: 'Ingeniero Demo',
        montoFinal: '1000',
        ...extra,
      },
      include: { instalacion: true },
    });
  }

  it('solo entran los roles con permiso del módulo', async () => {
    const supervisor = await crearUsuarioConToken(app, prisma, 'SUPERVISOR');
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const servicio = await crearServicio();

    await listar(supervisor, {}).expect(403);
    await listar(analista, {}).expect(403);
    await guardar(analista, servicio.id, { ot: 'OT-1' }).expect(403);
    await http().get('/api/administrativo/exportar.xlsx').set(supervisor.auth).expect(403);
    await listar(administracion, { q: servicio.codigoActa }).expect(200);
  });

  it('llena solo lo que el sistema ya sabe y calcula IGV y detracción', async () => {
    const servicio = await crearServicio();
    await prisma.controlSolgas.create({
      data: {
        servicioId: servicio.id,
        fechaEnvio: new Date('2026-11-19T00:00:00.000Z'),
        solped: 'SP-1',
      },
    });

    const lista = await listar(administracion, { q: servicio.codigoActa }).expect(200);
    expect(lista.body.total).toBe(1);
    expect(lista.body.datos[0]).toMatchObject({
      servicioId: servicio.id,
      instalacion: servicio.instalacion.numero,
      codigoActa: servicio.codigoActa,
      cliente: 'Cliente ficticio',
      tipoTrabajo: 'Mantenimiento demo',
      correo: 'contacto@ejemplo.test',
      contacto: 'Contacto Demo - 999000111',
      estadoServicio: 'EJECUTADO',
      fechaAsignacion: '2026-11-10',
      fechaLimite: '2026-11-20',
      vencido: false,
      fechaInicio: '2026-11-18',
      fechaCulminacion: '2026-11-18',
      fechaEntregaActa: '2026-11-19',
      ingeniero: 'Ingeniero Demo',
      montoSinIgv: '1000.00',
      montoConIgv: '1180.00',
      detraccionSugerida: '142.00',
      detraccion: '142.00',
      totalSinDetraccion: '1038.00',
      statusOrdenCompra: 'SOLICITADO',
      statusHes: 'NO',
      estadoFacturacion: 'PENDIENTE',
      estadoPago: 'PENDIENTE',
      ot: null,
      statusActa: null,
    });
  });

  it('un servicio sin valorizar no tiene montos y uno culminado tarde está vencido', async () => {
    const sinMonto = await crearServicio({
      montoFinal: null,
      culminadoEn: new Date('2026-11-22T15:00:00.000Z'),
    });
    const registro = await http()
      .get(`/api/administrativo/${sinMonto.id}`)
      .set(administracion.auth)
      .expect(200);
    expect(registro.body).toMatchObject({
      montoSinIgv: null,
      montoConIgv: null,
      detraccionSugerida: null,
      totalSinDetraccion: null,
      vencido: true,
    });
  });

  it('guarda los datos manuales, deduce los estados y lo deja en la bitácora', async () => {
    const servicio = await crearServicio();
    const firmado = await crearItemCatalogo(prisma, 'STATUS_ACTA', 'Firmado demo');
    const aprobado = await crearItemCatalogo(prisma, 'ESTADO_MANTTONE', 'Aprobado demo');

    const guardado = await guardar(administracion, servicio.id, {
      ot: 'OT-2026-01',
      statusActaId: firmado,
      estadoManttoneId: aprobado,
      statusInforme: 'ELABORADO',
      fechaFirmaActa: '2026-11-25',
      detraccionEstado: 'PAGADO',
      detraccionMonto: '140',
      numeroFactura: 'E001-72',
      fechaFacturacion: '2026-11-26',
      fechaVencimiento: '2027-01-25',
      pagoReal: '1040.00',
      fechaPago: '2026-12-10',
      ordenTelebanking: 'TB-1',
      observaciones: 'Factura enviada',
    }).expect(200);
    expect(guardado.body).toMatchObject({
      ot: 'OT-2026-01',
      statusActa: { id: firmado, nombre: 'Firmado demo' },
      estadoManttone: { id: aprobado, nombre: 'Aprobado demo' },
      statusInforme: 'ELABORADO',
      fechaFirmaActa: '2026-11-25',
      detraccionMonto: '140.00',
      detraccion: '140.00',
      detraccionSugerida: '142.00',
      totalSinDetraccion: '1040.00',
      estadoFacturacion: 'FACTURADO',
      estadoPago: 'PAGADO',
      fechaVencimiento: '2027-01-25',
      pagoReal: '1040.00',
    });

    // «No aplica»: la detracción deja de restarse. El vacío borra un dato.
    const sinDetraccion = await guardar(administracion, servicio.id, {
      detraccionEstado: 'NO_APLICA',
      ot: '',
    }).expect(200);
    expect(sinDetraccion.body).toMatchObject({
      detraccion: '0.00',
      totalSinDetraccion: '1180.00',
      ot: null,
    });

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'Servicio', entidadId: String(servicio.id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual([
      'CONTROL_ADMINISTRATIVO',
      'CONTROL_ADMINISTRATIVO',
    ]);
    expect(bitacora[1]!.antes).toEqual({ detraccionEstado: 'PAGADO', ot: 'OT-2026-01' });
    expect(bitacora[1]!.despues).toEqual({ detraccionEstado: 'NO_APLICA', ot: null });
    expect(bitacora[0]!.usuarioId).toBe(administracion.id);

    // Repetir lo mismo no cambia nada ni suma bitácora.
    await guardar(administracion, servicio.id, { detraccionEstado: 'NO_APLICA' }).expect(200);
    expect(
      await prisma.bitacora.count({
        where: { entidad: 'Servicio', entidadId: String(servicio.id) },
      }),
    ).toBe(2);
  });

  it('rechaza valores de otro catálogo, fechas futuras y montos mal escritos', async () => {
    const servicio = await crearServicio();
    const deOtraLista = await crearItemCatalogo(prisma, 'ESTADO_MANTTONE', 'Aprobado demo');

    await guardar(administracion, servicio.id, { statusActaId: deOtraLista }).expect(400);
    await guardar(administracion, servicio.id, { fechaPago: '2099-01-01' }).expect(400);
    await guardar(administracion, servicio.id, { pagoReal: '-5' }).expect(400);
    await guardar(administracion, servicio.id, { pagoReal: '10.123' }).expect(400);
    await guardar(administracion, servicio.id, { statusInforme: 'OTRO' }).expect(400);
    await guardar(administracion, servicio.id, {}).expect(400);
    await guardar(administracion, 999_999_999, { ot: 'X' }).expect(404);
    expect(
      await prisma.controlAdministrativo.findUnique({ where: { servicioId: servicio.id } }),
    ).toBeNull();
  });

  it('filtra por facturación, pago, estado y mes de culminación', async () => {
    const servicio = await crearServicio();
    const q = servicio.codigoActa;
    const total = async (query: object) =>
      (await listar(administracion, { q, ...query }).expect(200)).body.total as number;

    expect(await total({ facturacion: 'PENDIENTE', pago: 'PENDIENTE' })).toBe(1);
    expect(await total({ facturacion: 'FACTURADO' })).toBe(0);
    expect(await total({ estado: 'EJECUTADO', mes: '2026-11', baseId: bases.CTL })).toBe(1);
    expect(await total({ estado: 'ASIGNADO' })).toBe(0);
    expect(await total({ mes: '2026-12' })).toBe(0);
    expect(await total({ baseId: bases.CTS })).toBe(0);

    await guardar(administracion, servicio.id, { numeroFactura: 'E001-99' }).expect(200);
    expect(await total({ facturacion: 'FACTURADO', pago: 'PENDIENTE' })).toBe(1);
    // También se busca por número de factura.
    expect((await listar(administracion, { q: 'E001-99' }).expect(200)).body.total).toBe(
      await prisma.controlAdministrativo.count({ where: { numeroFactura: 'E001-99' } }),
    );

    // Un servicio anulado no aparece.
    await prisma.servicio.update({
      where: { id: servicio.id },
      data: { anuladoEn: new Date(), motivoAnulacion: 'Prueba' },
    });
    expect(await total({})).toBe(0);
  });

  it('descarga el Excel con las columnas del control', async () => {
    const servicio = await crearServicio();
    await guardar(administracion, servicio.id, { numeroFactura: 'E001-55' }).expect(200);

    const respuesta = await http()
      .get('/api/administrativo/exportar.xlsx')
      .query({ q: servicio.codigoActa })
      .set(administracion.auth)
      .responseType('blob')
      .expect(200);
    expect(respuesta.headers['content-disposition']).toContain('control-administrativo');

    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(respuesta.body as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0]!;
    const cabecera = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(String);
    expect(cabecera).toHaveLength(47);
    expect(cabecera.slice(0, 4)).toEqual([
      'N.° de instalación',
      'OT',
      'Codificación acta',
      'Nombre cliente',
    ]);
    expect(hoja.rowCount).toBe(2);
    const fila = Object.fromEntries(
      cabecera.map((titulo, i) => [titulo, hoja.getRow(2).getCell(i + 1).value]),
    );
    expect(fila['Codificación acta']).toBe(servicio.codigoActa);
    expect(fila['Monto USD sin IGV']).toBe(1000);
    expect(fila['Monto USD inc. IGV']).toBe(1180);
    expect(fila['Monto detracción']).toBe(142);
    expect(fila['Estado de facturación']).toBe('Facturado');
    expect(fila['Estado del servicio']).toBe('Ejecutado');
    expect(fila['Mes culm.']).toBe('Noviembre');
    expect(fila['Vencidos']).toBe(0);
  });
});
