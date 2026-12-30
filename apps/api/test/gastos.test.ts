import { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearApp, crearUsuarioConToken, unico } from './util.js';

type Usuario = Awaited<ReturnType<typeof crearUsuarioConToken>>;

/**
 * REQ-098: rendición de gastos. Datos ficticios. La base de pruebas se comparte: cada prueba
 * busca sus propios gastos (por responsable o por acta) y nunca cuenta el total global.
 */
describe('Módulo Gastos (REQ-098)', { timeout: 60_000 }, () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bases: Record<'CTN' | 'CTL' | 'CTS', number>;
  let administracion: Usuario;

  beforeAll(async () => {
    ({ app, prisma } = await crearApp());
    bases = await asegurarBases(prisma);
    administracion = await crearUsuarioConToken(app, prisma, 'ADMINISTRACION');
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const listar = (usuario: Usuario, query: object) =>
    http().get('/api/gastos').query(query).set(usuario.auth);
  const guardar = (usuario: Usuario, id: number, cuerpo: object) =>
    http().patch(`/api/gastos/${id}`).set(usuario.auth).send(cuerpo);
  const crear = (usuario: Usuario, cuerpo: object) =>
    http().post('/api/gastos').set(usuario.auth).send(cuerpo);

  async function crearPersona(baseId = bases.CTL) {
    return prisma.persona.create({
      data: { nombres: 'Tecnico', apellidos: unico('Demo'), baseId },
    });
  }

  /** Servicio con un día (05/12/2026) y un gasto de alimentación de 2 × S/ 25.50 = S/ 51.00. */
  async function crearGastoDeServicio(baseId = bases.CTL) {
    const persona = await crearPersona(baseId);
    const instalacion = await prisma.instalacion.create({
      data: { numero: unico('INS'), razonSocial: 'Cliente ficticio', baseId },
    });
    const actividad = await prisma.actividadPrincipal.create({
      data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
    });
    const servicio = await prisma.servicio.create({
      data: {
        instalacionId: instalacion.id,
        baseId,
        actividadId: actividad.id,
        codigoActa: unico('ACTAGAS').toUpperCase(),
        fechaAsignacion: new Date('2026-12-01T00:00:00.000Z'),
      },
    });
    const dia = await prisma.servicioDia.create({
      data: { servicioId: servicio.id, numero: 1, fecha: new Date('2026-12-05T00:00:00.000Z') },
    });
    const gasto = await prisma.gastoDia.create({
      data: {
        servicioDiaId: dia.id,
        tipo: 'OTRO',
        seccion: 'OTRO',
        personaId: persona.id,
        descripcion: 'Alimentación',
        unidad: 'UND',
        cantidad: '2',
        costoUnitario: '25.5',
        moneda: 'PEN',
      },
    });
    return { servicio, instalacion, dia, gasto, persona };
  }

  it('solo entran los roles con permiso del módulo', async () => {
    const supervisor = await crearUsuarioConToken(app, prisma, 'SUPERVISOR', [bases.CTL]);
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);

    await listar(supervisor, {}).expect(403);
    await http().get('/api/gastos/exportar.xlsx').set(supervisor.auth).expect(403);
    await crear(supervisor, {}).expect(403);
    await listar(analista, { desde: '2026-12-05', hasta: '2026-12-05' }).expect(200);
  });

  it('el gasto registrado en un servicio aparece solo, con sus datos', async () => {
    const { servicio, instalacion, persona, gasto } = await crearGastoDeServicio();

    const lista = await listar(administracion, { responsableId: persona.id }).expect(200);
    expect(lista.body.total).toBe(1);
    expect(lista.body.datos[0]).toMatchObject({
      deServicio: true,
      fecha: '2026-12-05',
      servicio: {
        id: servicio.id,
        codigoActa: servicio.codigoActa,
        instalacion: instalacion.numero,
      },
      tipo: 'Otro',
      concepto: 'Alimentación',
      cantidad: '2 UND',
      moneda: 'PEN',
      montoEstimado: '51.00',
      responsable: { id: persona.id },
      montoDepositado: null,
      montoReal: null,
      estado: 'SIN_SUSTENTO',
      aFavorDe: null,
    });
    expect(lista.body.totales).toEqual([
      {
        moneda: 'PEN',
        cantidad: 1,
        estimado: '51.00',
        depositado: '0.00',
        gastado: '0.00',
        porRendir: '0.00',
        aFavorDelTrabajador: '0.00',
        aFavorDeCitec: '0.00',
      },
    ]);

    // Consultar otra vez no duplica la rendición.
    await listar(administracion, { responsableId: persona.id }).expect(200);
    expect(await prisma.rendicionGasto.count({ where: { gastoDiaId: gasto.id } })).toBe(1);

    // También se encuentra por código de acta.
    const porActa = await listar(administracion, { q: servicio.codigoActa }).expect(200);
    expect(porActa.body.total).toBe(1);
  });

  it('calcula la diferencia y a favor de quién, y la salda', async () => {
    const { persona, servicio } = await crearGastoDeServicio();
    const id = (await listar(administracion, { responsableId: persona.id }).expect(200)).body
      .datos[0].id as number;

    // Adelanto de 60: aún no rinde.
    const depositado = await guardar(administracion, id, {
      modalidad: 'ADELANTO',
      montoDepositado: '60',
      fechaDeposito: '2026-12-04',
      nombreAbonado: 'Tecnico Demo',
    }).expect(200);
    expect(depositado.body).toMatchObject({ estado: 'SIN_SUSTENTO', montoDepositado: '60.00' });
    let lista = await listar(administracion, { responsableId: persona.id }).expect(200);
    expect(lista.body.totales[0]).toMatchObject({ depositado: '60.00', porRendir: '60.00' });

    // Gastó 48.50: sobran 11.50, a favor de CITEC.
    const rendido = await guardar(administracion, id, { montoReal: '48.5' }).expect(200);
    expect(rendido.body).toMatchObject({
      montoReal: '48.50',
      diferencia: '11.50',
      saldo: '11.50',
      aFavorDe: 'CITEC',
      estado: 'POR_SALDAR',
    });
    lista = await listar(administracion, { responsableId: persona.id }).expect(200);
    expect(lista.body.totales[0]).toMatchObject({
      gastado: '48.50',
      porRendir: '0.00',
      aFavorDeCitec: '11.50',
      aFavorDelTrabajador: '0.00',
    });

    // Corrige: gastó 75, faltan 15, a favor del trabajador.
    const corregido = await guardar(administracion, id, { montoReal: '75' }).expect(200);
    expect(corregido.body).toMatchObject({
      diferencia: '-15.00',
      saldo: '15.00',
      aFavorDe: 'TRABAJADOR',
    });
    expect(
      (await listar(administracion, { responsableId: persona.id, estado: 'POR_SALDAR' })).body
        .total,
    ).toBe(1);
    expect(
      (await listar(administracion, { responsableId: persona.id, estado: 'SALDADO' })).body.total,
    ).toBe(0);

    const saldado = await guardar(administracion, id, { saldadoEn: '2026-12-10' }).expect(200);
    expect(saldado.body).toMatchObject({ estado: 'SALDADO', saldadoEn: '2026-12-10' });
    lista = await listar(administracion, { responsableId: persona.id }).expect(200);
    expect(lista.body.totales[0]).toMatchObject({
      aFavorDelTrabajador: '0.00',
      aFavorDeCitec: '0.00',
    });

    // La valorización no cambia: el gasto del servicio conserva su monto registrado.
    const gasto = await prisma.gastoDia.findFirstOrThrow({
      where: { dia: { servicioId: servicio.id } },
    });
    expect(gasto.costoUnitario.toFixed(2)).toBe('25.50');

    const bitacora = await prisma.bitacora.findMany({
      where: { entidad: 'RendicionGasto', entidadId: String(id) },
      orderBy: { id: 'asc' },
    });
    expect(bitacora.map((b) => b.accion)).toEqual(['EDITAR', 'EDITAR', 'EDITAR', 'EDITAR']);
    expect(bitacora[2]!.antes).toEqual({ montoReal: '48.50' });
    expect(bitacora[2]!.despues).toEqual({ montoReal: '75.00' });
  });

  it('valida lo que se guarda', async () => {
    const { persona } = await crearGastoDeServicio();
    const id = (await listar(administracion, { responsableId: persona.id }).expect(200)).body
      .datos[0].id as number;

    // No hay saldo sin monto real.
    await guardar(administracion, id, { saldadoEn: '2026-12-10' }).expect(400);
    await guardar(administracion, id, { montoReal: '-1' }).expect(400);
    await guardar(administracion, id, { montoDepositado: '10.555' }).expect(400);
    await guardar(administracion, id, { fechaDeposito: '2099-01-01' }).expect(400);
    await guardar(administracion, id, { modalidad: 'OTRA' }).expect(400);
    await guardar(administracion, id, { responsableId: 999_999_999 }).expect(400);
    await guardar(administracion, id, {}).expect(400);
    // El concepto de un gasto de servicio se corrige en el servicio.
    await guardar(administracion, id, { concepto: 'Otro concepto' }).expect(409);
    await guardar(administracion, 999_999_999, { montoReal: '1' }).expect(404);
  });

  it('el gasto anulado en el servicio deja de aparecer', async () => {
    const { persona, gasto } = await crearGastoDeServicio();
    expect((await listar(administracion, { responsableId: persona.id })).body.total).toBe(1);

    await prisma.gastoDia.update({
      where: { id: gasto.id },
      data: { anuladoEn: new Date(), motivoAnulacion: 'Prueba' },
    });
    expect((await listar(administracion, { responsableId: persona.id })).body.total).toBe(0);
  });

  it('registra, corrige y elimina un gasto sin servicio', async () => {
    const persona = await crearPersona();
    const creado = await crear(administracion, {
      fecha: '2026-12-10',
      baseId: bases.CTL,
      responsableId: persona.id,
      concepto: 'Peaje',
      detalle: 'Traslado de materiales',
      montoEstimado: '18.4',
      modalidad: 'REEMBOLSO',
    }).expect(201);
    expect(creado.body).toMatchObject({
      deServicio: false,
      servicio: null,
      tipo: 'Sin servicio',
      concepto: 'Peaje',
      detalle: 'Traslado de materiales',
      montoEstimado: '18.40',
      moneda: 'PEN',
      modalidad: 'REEMBOLSO',
      estado: 'SIN_SUSTENTO',
    });
    const id = creado.body.id as number;

    // Reembolso: el trabajador puso 18.40 y nadie le depositó: todo queda a su favor.
    const rendido = await guardar(administracion, id, {
      montoReal: '18.4',
      montoEstimado: '20',
    }).expect(200);
    expect(rendido.body).toMatchObject({
      montoEstimado: '20.00',
      saldo: '18.40',
      aFavorDe: 'TRABAJADOR',
      estado: 'POR_SALDAR',
    });

    const sinServicio = await listar(administracion, {
      responsableId: persona.id,
      origen: 'sin-servicio',
    }).expect(200);
    expect(sinServicio.body.total).toBe(1);
    expect(
      (await listar(administracion, { responsableId: persona.id, origen: 'servicio' })).body.total,
    ).toBe(0);

    await crear(administracion, { fecha: '2026-12-10', baseId: bases.CTL }).expect(400);
    await crear(administracion, {
      fecha: '2099-01-01',
      baseId: bases.CTL,
      responsableId: persona.id,
      concepto: 'Peaje',
      montoEstimado: '5',
    }).expect(400);
    await guardar(administracion, id, { responsableId: null }).expect(400);

    await http().post(`/api/gastos/${id}/eliminar`).set(administracion.auth).send({}).expect(400);
    await http()
      .post(`/api/gastos/${id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo: 'Registrado por error' })
      .expect(201);
    expect((await listar(administracion, { responsableId: persona.id })).body.total).toBe(0);
    await guardar(administracion, id, { montoReal: '1' }).expect(409);
    const fila = await prisma.rendicionGasto.findUniqueOrThrow({ where: { id } });
    expect(fila.anuladoEn).not.toBeNull();
  });

  it('elimina un gasto del registro diario: sale del módulo y queda anulado en el servicio', async () => {
    const { persona, gasto, servicio } = await crearGastoDeServicio();
    const id = (await listar(administracion, { responsableId: persona.id })).body.datos[0]
      .id as number;
    await http()
      .post(`/api/gastos/${id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo: 'Registrado dos veces' })
      .expect(201);
    expect((await listar(administracion, { responsableId: persona.id })).body.total).toBe(0);
    expect(await prisma.gastoDia.findUniqueOrThrow({ where: { id: gasto.id } })).toMatchObject({
      motivoAnulacion: 'Registrado dos veces',
      anuladoEn: expect.any(Date),
    });
    const registro = await prisma.bitacora.findFirstOrThrow({
      where: { entidad: 'RendicionGasto', entidadId: String(id), accion: 'ELIMINAR' },
    });
    expect(registro).toMatchObject({
      motivo: 'Registrado dos veces',
      usuarioId: administracion.id,
    });
    expect(registro.antes).toMatchObject({
      concepto: 'Alimentación',
      montoEstimado: '51.00',
      servicio: servicio.codigoActa,
    });
    // Ya no está: no se elimina dos veces.
    await http()
      .post(`/api/gastos/${id}/eliminar`)
      .set(administracion.auth)
      .send({ motivo: 'Otra vez' })
      .expect(409);
  });

  it('asocia un gasto del módulo a un servicio, y lo suelta', async () => {
    const { servicio, instalacion, persona } = await crearGastoDeServicio(bases.CTN);
    await prisma.servicio.update({ where: { id: servicio.id }, data: { estado: 'EJECUTADO' } });
    const buscar = (usuario: Usuario, q: string) =>
      http().get('/api/gastos/servicios').query({ q }).set(usuario.auth);

    const encontrados = await buscar(administracion, `${instalacion.numero} ficticio`).expect(200);
    expect(encontrados.body).toEqual([
      expect.objectContaining({ id: servicio.id, codigoActa: servicio.codigoActa }),
    ]);
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    expect((await buscar(analistaSur, instalacion.numero).expect(200)).body).toEqual([]);

    const nuevo = {
      fecha: '2026-12-10',
      responsableId: persona.id,
      concepto: 'Hospedaje',
      montoEstimado: '90',
    };
    // Sin base ni servicio no se sabe de quién es.
    await crear(administracion, nuevo).expect(400);
    await crear(analistaSur, { ...nuevo, servicioId: servicio.id }).expect(403);
    const creado = await crear(administracion, { ...nuevo, servicioId: servicio.id }).expect(201);
    expect(creado.body).toMatchObject({
      deServicio: false,
      tipo: 'De un servicio',
      base: { id: bases.CTN },
      servicio: { id: servicio.id, dia: null },
    });
    const porActa = await listar(administracion, { q: servicio.codigoActa, origen: 'servicio' });
    expect(porActa.body.total).toBe(2);

    const suelto = await guardar(administracion, creado.body.id, { servicioId: null }).expect(200);
    expect(suelto.body).toMatchObject({ servicio: null, base: { id: bases.CTN } });
    const otraVez = await guardar(administracion, creado.body.id, { servicioId: servicio.id });
    expect(otraVez.body.servicio.codigoActa).toBe(servicio.codigoActa);

    await prisma.servicio.update({ where: { id: servicio.id }, data: { anuladoEn: new Date() } });
    await crear(administracion, { ...nuevo, servicioId: servicio.id }).expect(409);
  });

  it('anticipa gastos antes de ejecutar y los convierte en el gasto del día (REQ-140)', async () => {
    const { servicio, dia, persona } = await crearGastoDeServicio();
    const analista = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
    const ruta = `/api/servicios/${servicio.id}`;
    const prever = (cuerpo: object) =>
      http().post(`${ruta}/gastos-previstos`).set(analista.auth).send(cuerpo);
    const asociados = async () =>
      (await http().get(`${ruta}/gastos-asociados`).set(analista.auth).expect(200)).body;
    const datos = {
      tipo: 'MOVILIZACION',
      fecha: '2099-01-10',
      concepto: 'Movilidad',
      montoEstimado: '100',
    };

    // Fecha futura y sin responsable; el tipo sí es obligatorio.
    await prever({ ...datos, tipo: undefined }).expect(400);
    const previsto = (await prever(datos).expect(201)).body;
    const sobrante = (await prever({ ...datos, concepto: 'Hospedaje' }).expect(201)).body;
    expect(previsto).toMatchObject({
      previsto: true,
      tipo: 'Movilización',
      montoEstimado: '100.00',
      responsable: null,
      servicio: { id: servicio.id },
    });
    // También se registra desde el módulo.
    await crear(administracion, { ...datos, previsto: true }).expect(400);
    await crear(administracion, { ...datos, previsto: true, servicioId: servicio.id }).expect(201);
    expect(await asociados()).toHaveLength(3);
    const lista = await listar(administracion, { q: servicio.codigoActa, origen: 'previsto' });
    expect(lista.body.total).toBe(3);

    await http()
      .post(`${ruta}/gastos-previstos/${sobrante.id}/eliminar`)
      .set(analista.auth)
      .send({ motivo: 'No se necesita' })
      .expect(201);
    expect(await asociados()).toHaveLength(2);

    // Se le deposita antes de salir.
    await guardar(administracion, previsto.id, {
      montoDepositado: '100',
      responsableId: persona.id,
    }).expect(200);

    // Con el servicio iniciado ya no se prevé: se registra en su día, trayendo el previsto.
    await prisma.servicio.update({
      where: { id: servicio.id },
      data: { estado: 'PROGRAMADO', inicioReal: new Date() },
    });
    await prisma.servicioDia.update({ where: { id: dia.id }, data: { estado: 'EN_CURSO' } });
    await prever(datos).expect(409);
    const registrar = (cuerpo: object) =>
      http().post(`${ruta}/dias/${dia.id}/gastos`).set(analista.auth).send(cuerpo);
    const real = {
      tipo: 'MOVILIZACION',
      descripcion: 'Movilidad',
      cantidad: '1',
      costoUnitario: '85',
      moneda: 'PEN',
      previstoId: previsto.id,
    };
    await registrar({ ...real, moneda: 'USD' }).expect(400);
    await registrar(real).expect(201);
    // El previsto ya se usó.
    await registrar(real).expect(409);

    const convertido = await http()
      .get(`/api/gastos/${previsto.id}`)
      .set(administracion.auth)
      .expect(200);
    expect(convertido.body).toMatchObject({
      deServicio: true,
      previsto: false,
      montoEstimado: '85.00',
      montoPrevisto: '100.00',
      montoDepositado: '100.00',
      fecha: '2026-12-05',
      servicio: { id: servicio.id, dia: 1 },
    });
    const todos = await listar(administracion, { q: servicio.codigoActa }).expect(200);
    // El de alimentación, la movilidad ya convertida (una sola vez) y el previsto que queda.
    expect(todos.body.total).toBe(3);
  });

  it('el analista solo ve y edita los gastos de sus bases', async () => {
    const analistaSur = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTS]);
    const { persona } = await crearGastoDeServicio(bases.CTL);
    const id = (await listar(administracion, { responsableId: persona.id })).body.datos[0]
      .id as number;

    expect((await listar(analistaSur, { responsableId: persona.id }).expect(200)).body.total).toBe(
      0,
    );
    await guardar(analistaSur, id, { montoReal: '10' }).expect(403);
    await crear(analistaSur, {
      fecha: '2026-12-10',
      baseId: bases.CTL,
      responsableId: persona.id,
      concepto: 'Peaje',
      montoEstimado: '5',
    }).expect(403);
  });

  it('filtra por rango de fechas', async () => {
    const { persona } = await crearGastoDeServicio();
    const total = async (query: object) =>
      (await listar(administracion, { responsableId: persona.id, ...query }).expect(200)).body
        .total as number;

    expect(await total({ desde: '2026-12-05', hasta: '2026-12-05' })).toBe(1);
    expect(await total({ desde: '2026-12-06' })).toBe(0);
    expect(await total({ hasta: '2026-12-04' })).toBe(0);
    expect(await total({ baseId: bases.CTS })).toBe(0);
    await listar(administracion, { desde: '2026-12-10', hasta: '2026-12-01' }).expect(400);
  });

  it('adjunta y descarga los comprobantes', async () => {
    const { persona } = await crearGastoDeServicio();
    const id = (await listar(administracion, { responsableId: persona.id })).body.datos[0]
      .id as number;
    const PDF = Buffer.from('%PDF-1.4\n% documento ficticio de prueba\n%%EOF\n');
    const subir = (tipo: string, nombre: string) =>
      http()
        .post(`/api/gastos/${id}/comprobantes/${tipo}`)
        .set(administracion.auth)
        .attach('archivo', PDF, { filename: nombre, contentType: 'application/pdf' });

    await http().get(`/api/gastos/${id}/comprobantes/abono`).set(administracion.auth).expect(404);
    const conAbono = await subir('abono', 'deposito.pdf').expect(201);
    expect(conAbono.body.abono.nombreOriginal).toBe('deposito.pdf');
    expect(conAbono.body.sustento).toBeNull();

    const descarga = await http()
      .get(`/api/gastos/${id}/comprobantes/abono`)
      .set(administracion.auth)
      .responseType('blob')
      .expect(200);
    expect(Buffer.from(descarga.body).equals(PDF)).toBe(true);

    // Reemplazar anula el archivo anterior; no se borra.
    const reemplazo = await subir('abono', 'deposito-corregido.pdf').expect(201);
    expect(reemplazo.body.abono.nombreOriginal).toBe('deposito-corregido.pdf');
    const anterior = await prisma.archivo.findUniqueOrThrow({
      where: { id: conAbono.body.abono.id },
    });
    expect(anterior.anuladoEn).not.toBeNull();

    await subir('sustento', 'boleta.pdf').expect(201);
    await subir('otro', 'x.pdf').expect(400);
    await http()
      .post(`/api/gastos/${id}/comprobantes/saldo`)
      .set(administracion.auth)
      .attach('archivo', Buffer.from('texto'), { filename: 'nota.txt', contentType: 'text/plain' })
      .expect(400);
  });

  it('descarga el Excel de los gastos del filtro', async () => {
    const { persona, servicio } = await crearGastoDeServicio();
    const id = (await listar(administracion, { responsableId: persona.id })).body.datos[0]
      .id as number;
    await guardar(administracion, id, { montoDepositado: '60', montoReal: '48.5' }).expect(200);

    const respuesta = await http()
      .get('/api/gastos/exportar.xlsx')
      .query({ responsableId: persona.id })
      .set(administracion.auth)
      .responseType('blob')
      .expect(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(respuesta.body as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0]!;
    const cabecera = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(String);
    expect(hoja.rowCount).toBe(2);
    const fila = Object.fromEntries(
      cabecera.map((titulo, i) => [titulo, hoja.getRow(2).getCell(i + 1).value]),
    );
    expect(fila['Código de acta']).toBe(servicio.codigoActa);
    expect(fila['Descripción del requerimiento']).toBe('Alimentación');
    expect(fila['Monto estimado']).toBe(51);
    expect(fila['Monto depositado']).toBe(60);
    expect(fila['Monto gastado']).toBe(48.5);
    expect(fila['Diferencia']).toBe(11.5);
    expect(fila['A favor de']).toBe('CITEC');
    expect(fila['Estado']).toBe('Por saldar');
    expect(fila['Pagado']).toBe('Sí');
  });
});
