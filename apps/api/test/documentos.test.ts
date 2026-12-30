import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DocumentosModule } from '../src/documentos/documentos.module.js';
import { DocumentosService } from '../src/documentos/documentos.service.js';
import { htmlDiaria, htmlSemanal } from '../src/documentos/plantillas/programacion.html.js';
import { htmlPrevalorizacion } from '../src/documentos/plantillas/prevalorizacion.html.js';
import { ETIQUETAS_TOTALES } from '../src/documentos/prevalorizacion.excel.js';
import { ReportesModule } from '../src/reportes/reportes.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { asegurarBases, crearUsuarioConToken, unico } from './util.js';

const XSS = '<script>alert("x")</script>';

/** Igual que `crearApp()` de util.ts, más los módulos de documentos y reportes. */
async function crearAppDocumentos() {
  const modulo = await Test.createTestingModule({
    imports: [AppModule, DocumentosModule, ReportesModule],
  }).compile();
  const app = modulo.createNestApplication();
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

/** Lee un .xlsx y devuelve la primera hoja. */
async function leerHoja(cuerpo: Buffer, indice = 0) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(cuerpo as unknown as ExcelJS.Buffer);
  return libro.worksheets[indice]!;
}

/** Valor de la columna H (Total USD) en la fila cuya columna A empieza con la etiqueta. */
function totalExcel(hoja: ExcelJS.Worksheet, etiqueta: string): number | undefined {
  let valor: number | undefined;
  hoja.eachRow((fila) => {
    const texto = fila.getCell(1).value;
    if (valor === undefined && typeof texto === 'string' && texto.startsWith(etiqueta)) {
      valor = fila.getCell(7).value as number;
    }
  });
  return valor;
}

// Cada prueba abre sesiones (argon2), arma versiones línea por línea y renderiza PDF: más que el límite global.
describe(
  'Documentos: prevalorización (REQ-021) y formatos de programación (REQ-041)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let bases: Record<'CTN' | 'CTL' | 'CTS', number>;

    beforeAll(async () => {
      ({ app, prisma } = await crearAppDocumentos());
      bases = await asegurarBases(prisma);
      for (const [clave, grupo, nombre, tipo, valor] of [
        ['FACTOR_RENTABILIDAD', 'calculo', 'Factor', 'NUMERO', '1.3'],
        ['IGV', 'calculo', 'IGV', 'PORCENTAJE', '18'],
        ['FORMATO_COTIZACION', 'cotizacion', 'Formato', 'TEXTO', 'CTC-{BASE}-{AAAA}-{NNN}'],
      ] as const) {
        await prisma.parametro.upsert({
          where: { clave },
          update: { valor },
          create: { clave, grupo, nombre, tipo, valor },
        });
      }
      // La versión congela el tipo de cambio vigente a la fecha de asignación del servicio
      // (2026-11-01). Se registra en esa fecha exacta: otras pruebas comparten la base y pueden
      // registrar tipos de cambio posteriores a una fecha más antigua.
      const fechaAsignacion = new Date('2026-11-01T00:00:00.000Z');
      await prisma.tipoCambio.upsert({
        where: { fecha: fechaAsignacion },
        update: { compra: 3.7, venta: 3.8 },
        create: { fecha: fechaAsignacion, compra: 3.7, venta: 3.8, fuente: 'MANUAL' },
      });
    }, 60_000);

    afterAll(async () => {
      await app.close();
    });

    /** Servicio ficticio con condición horaria (+20 %), tanque y cuadrilla con líder. */
    async function crearServicio(baseId: number) {
      const condicion = await prisma.condicionHoraria.create({
        data: { codigo: unico('NOCHE').toUpperCase(), nombre: 'Nocturno', recargoPorcentaje: 20 },
      });
      const instalacion = await prisma.instalacion.create({
        data: {
          numero: unico('INS'),
          razonSocial: `Cliente ficticio ${XSS}`,
          baseId,
          direccion: 'Av. Ficticia 123',
          distrito: 'Distrito Demo',
          provincia: 'Provincia Demo',
          departamento: 'Departamento Demo',
          ubigeo: '150101',
          contactoNombre: 'Contacto Demo',
          contactoTelefono: '999000111',
        },
      });
      const tanque = await prisma.tanque.create({
        data: { instalacionId: instalacion.id, serie: unico('TQ'), capacidadGal: 1000 },
      });
      const actividad = await prisma.actividadPrincipal.create({
        data: { codigo: unico('ACT').toUpperCase(), nombre: 'Mantenimiento demo' },
      });
      const lider = await prisma.persona.create({
        data: { nombres: 'Líder', apellidos: 'Ficticio', baseId },
      });
      const ayudante = await prisma.persona.create({
        data: { nombres: 'Ayudante', apellidos: 'Ficticio', baseId },
      });
      const cuadrilla = await prisma.cuadrilla.create({
        data: {
          codigo: unico('CU').toUpperCase(),
          baseId,
          liderId: lider.id,
          integrantes: { create: [{ personaId: lider.id }, { personaId: ayudante.id }] },
        },
      });
      const servicio = await prisma.servicio.create({
        data: {
          instalacionId: instalacion.id,
          baseId,
          actividadId: actividad.id,
          tanqueId: tanque.id,
          condicionHorariaId: condicion.id,
          codigoActa: unico('ACTA').toUpperCase(),
          ingenieroSolgas: 'Ingeniero Demo',
          fechaAsignacion: new Date('2026-11-01T00:00:00.000Z'),
          fechaLimite: new Date('2026-12-31T00:00:00.000Z'),
          cuadrillaId: cuadrilla.id,
          indicaciones: `Llevar EPP ${XSS}`,
          requiereHomologacion: true,
          estadoHomologacion: 'PENDIENTE_HOMOLOGACION',
        },
      });
      return {
        servicioId: servicio.id,
        cuadrillaId: cuadrilla.id,
        instalacion,
        codigoActa: servicio.codigoActa,
      };
    }

    /**
     * Versión con una línea por sección:
     *   A.1 suministro 100 × 1.3 = 130 · B.1 mano de obra 2 × 65 = 130 (+20 % = 26)
     *   B.2 partida 2 × 10 = 20 · B.3 facilidad 52, grúa 260 y otro no cobrable 0
     *   Total sin IGV 618 · IGV 111.24 · Total 729.24 · en soles (3.8) 2,771.11
     */
    async function crearVersion(baseId = bases.CTL) {
      const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
      const datos = await crearServicio(baseId);
      const partida = await prisma.partida.create({
        data: {
          codigo: unico('PT').toUpperCase(),
          descripcion: 'Partida contractual demo',
          unidad: 'UND',
          tarifas: {
            create: {
              monto: 10,
              moneda: 'USD',
              vigenteDesde: new Date('2026-01-01T00:00:00.000Z'),
            },
          },
        },
      });
      const version = await request(app.getHttpServer())
        .post(`/api/servicios/${datos.servicioId}/valorizacion`)
        .set(coordinacion.auth)
        .send({})
        .expect(201);
      const versionId = version.body.id as number;
      const lineas = [
        { seccion: 'SUMINISTRO', descripcion: `Material ${XSS}`, cantidad: 1, costoUnitario: 100 },
        {
          seccion: 'MANO_OBRA',
          descripcion: 'Técnico',
          unidad: 'H-H',
          cantidad: 2,
          costoUnitario: 50,
        },
        { seccion: 'FACILIDAD', descripcion: 'Transporte', cantidad: 1, costoUnitario: 40 },
        {
          seccion: 'ACTIVIDAD_SECUNDARIA',
          descripcion: 'Partida',
          cantidad: 2,
          partidaId: partida.id,
        },
        {
          seccion: 'GRUA',
          descripcion: 'Grúa 10 t',
          cantidad: 1,
          costoUnitario: 200,
          montoPropuesto: 300,
        },
        {
          seccion: 'OTRO',
          descripcion: 'Andamio',
          cantidad: 1,
          costoUnitario: 10,
          cobrable: false,
        },
      ];
      for (const linea of lineas) {
        await request(app.getHttpServer())
          .post(`/api/valorizaciones/${versionId}/lineas`)
          .set(coordinacion.auth)
          .send(linea)
          .expect(201);
      }
      return { ...datos, versionId, coordinacion };
    }

    it('arma el HTML de la ficha con secciones, totales guardados y texto escapado', async () => {
      const { versionId, coordinacion, codigoActa } = await crearVersion(bases.CTL);
      const guardada = await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}`)
        .set(coordinacion.auth)
        .expect(200);

      const usuario = {
        id: coordinacion.id,
        usuario: coordinacion.usuario,
        nombre: 'Coordinación',
        rol: 'COORDINACION' as const,
        baseIds: [],
        bases: [],
      };
      const ficha = await app.get(DocumentosService).ficha(versionId, usuario);
      // Los totales del documento son los guardados en la versión (los mismos de la pantalla).
      expect(ficha.totalSinIgvUsd.toNumber()).toBe(Number(guardada.body.ingresoUsd));
      expect(ficha.igvUsd.toNumber()).toBe(Number(guardada.body.igvUsd));
      expect(ficha.totalConIgvUsd.toNumber()).toBe(Number(guardada.body.totalUsd));
      expect(ficha.totalSinIgvUsd.toNumber()).toBe(618);
      expect(ficha.totalSuministrosUsd.toNumber()).toBe(130);
      expect(ficha.totalServicioUsd.toNumber()).toBe(488);

      const html = htmlPrevalorizacion(ficha);
      for (const texto of [
        'A. SUMINISTROS',
        'A.1. COMPRA DE SUMINISTROS',
        'B. SERVICIO',
        'B.1. MANO DE OBRA',
        'B.2. ACTIVIDADES',
        'B.3. FACILIDADES Y OTRAS ACTIVIDADES',
        'TRABAJOS FUERA DEL HORARIO – recargo 20.00 %',
        'TOTAL SUMINISTROS',
        'TOTAL SERVICIO',
        'TOTAL FINAL EN DÓLARES (SIN IGV)',
        '618.00',
        '111.24',
        '729.24',
        '2,771.11',
        'Los precios no incluyen IGV',
        'Elaborado por',
        'Revisado por',
        'Ingeniero Demo',
        'Líder Ficticio',
      ]) {
        expect(html).toContain(texto);
      }
      // REQ-135: el transporte y la grúa se ven en B.3, con su monto; sus bloques ya no existen.
      expect(html).not.toMatch(/MANIOBRAS|SECUNDARIA|B\.4|B\.5/i);
      expect(ficha.secciones.map((s) => [s.codigo, s.subtotalUsd.toNumber()])).toEqual([
        ['A.1', 130],
        ['B.1', 156],
        ['B.2', 20],
        ['B.3', 312],
      ]);
      // REQ-134: Solgas no ve costos ni el monto propuesto (100, 50, 40, 200 y 300 en las líneas).
      expect(html).not.toMatch(/costo/i);
      for (const costo of ['100.00', '50.00', '40.00', '200.00', '300.00']) {
        expect(html).not.toContain(`>${costo}<`);
      }
      // REQ-078: en borrador sigue siendo la ficha; sin el texto del factor ni conformidad.
      expect(html).toContain('<h1>FICHA DE CONTROL OPERATIVO</h1>');
      expect(html).not.toContain('factor');
      expect(html).not.toContain('Conformidad');
      expect(html).not.toContain('Firma electrónica');
      expect(html).not.toMatch(/<script/i);
      expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
      // REQ-051: el servicio se identifica por el código de acta; la OT ya no aparece.
      expect(html).toContain(`Acta ${codigoActa}`);
      expect(html).not.toMatch(/\bOT\b/);
      expect(html).toContain('class="marca-agua">BORRADOR');
      // REQ-090: el ubigeo es distrito, provincia y departamento; ya no se marca «(no cobrable)».
      expect(ficha.cabecera.ubigeo).toBe('Distrito Demo, Provincia Demo, Departamento Demo');
      expect(html).toContain('Distrito Demo, Provincia Demo, Departamento Demo');
      expect(html).toContain('Andamio');
      expect(html).not.toContain('no cobrable');
      expect(html).toContain('<span class="cargo">Ingeniero del cliente</span>');

      // REQ-090: las firmas se editan antes del cierre; vacías, vuelven al valor por defecto.
      const porDefecto = await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}/firmas`)
        .set(coordinacion.auth)
        .expect(200);
      expect(porDefecto.body.revisado).toEqual({
        nombre: 'Ingeniero Demo',
        cargo: 'Ingeniero del cliente',
      });
      expect(porDefecto.body.elaborado.cargo).toBe('Coordinación');
      const firmas = await request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/firmas`)
        .set(coordinacion.auth)
        .send({
          elaboradoNombre: 'Elabora Ficticio',
          elaboradoCargo: 'Jefe de operaciones',
          revisadoNombre: 'Revisa Ficticio',
          revisadoCargo: '',
        })
        .expect(201);
      expect(firmas.body).toEqual({
        elaborado: { nombre: 'Elabora Ficticio', cargo: 'Jefe de operaciones' },
        revisado: { nombre: 'Revisa Ficticio', cargo: 'Ingeniero del cliente' },
      });
      const firmado = htmlPrevalorizacion(
        await app.get(DocumentosService).ficha(versionId, usuario),
      );
      expect(firmado).toContain('Elabora Ficticio');
      expect(firmado).toContain('<span class="cargo">Jefe de operaciones</span>');
      expect(firmado).toContain('Revisa Ficticio');
      await request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/firmas`)
        .set(coordinacion.auth)
        .send({ elaboradoCargo: null })
        .expect(201);

      // Cerrada (PRELIMINAR): sin marca de agua y con número de cotización.
      await request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/cerrar`)
        .set(coordinacion.auth)
        .send({})
        .expect(201);
      const cerrada = htmlPrevalorizacion(
        await app.get(DocumentosService).ficha(versionId, usuario),
      );
      expect(cerrada).not.toContain('class="marca-agua"');
      // REQ-078: desde el cierre preliminar es una cotización, con firma electrónica y cargo.
      expect(cerrada).toContain('<h1>COTIZACIÓN</h1>');
      // REQ-138: sin texto bajo el título.
      expect(cerrada).not.toContain('Prevalorización del servicio');
      expect(cerrada).toContain('<span class="cargo">Coordinación</span>');
      expect(cerrada).toContain('Firma electrónica');
      expect(cerrada).not.toContain('Conformidad');
      expect(cerrada).toMatch(/CTC-CTL-\d{4}-\d{3}/);
      // Cerrada, las firmas ya no se cambian.
      await request(app.getHttpServer())
        .post(`/api/valorizaciones/${versionId}/firmas`)
        .set(coordinacion.auth)
        .send({ elaboradoNombre: 'Otro Ficticio' })
        .expect(409);
    });

    it('genera el PDF y el Excel de la prevalorización con los totales de la versión', async () => {
      const { versionId, coordinacion } = await crearVersion(bases.CTL);

      const pdf = await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}/pdf`)
        .set(coordinacion.auth)
        .responseType('blob')
        .expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['content-disposition']).toContain('.pdf');
      expect(pdf.headers['content-disposition']).toContain('filename="prevalorizacion-');
      expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

      const excel = await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}/excel`)
        .set(coordinacion.auth)
        .responseType('blob')
        .expect(200);
      expect(excel.headers['content-type']).toContain('spreadsheetml');
      const hoja = await leerHoja(excel.body as Buffer);
      expect(String(hoja.getCell('A1').value)).toContain('BORRADOR');
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.suministros)).toBe(130);
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.servicio)).toBe(488);
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.sinIgv)).toBe(618);
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.igv)).toBe(111.24);
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.conIgv)).toBe(729.24);
      expect(totalExcel(hoja, ETIQUETAS_TOTALES.soles)).toBe(2771.11);
      expect(totalExcel(hoja, 'SUBTOTAL B.1')).toBe(156);
      // REQ-134: tampoco lleva costos; la última columna es el total.
      const textos: string[] = [];
      hoja.eachRow((fila) => fila.eachCell((celda) => textos.push(String(celda.value))));
      expect(textos.filter((texto) => /costo/i.test(texto))).toEqual([]);
      expect(hoja.actualColumnCount).toBe(7);
      for (const costo of ['100', '50', '40', '200', '300']) expect(textos).not.toContain(costo);
    });

    it('niega el PDF y el Excel a un analista de otra base (403)', async () => {
      const { versionId } = await crearVersion(bases.CTS);
      const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
      await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}/pdf`)
        .set(analistaLima.auth)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/valorizaciones/${versionId}/excel`)
        .set(analistaLima.auth)
        .expect(403);
      await request(app.getHttpServer()).get(`/api/valorizaciones/${versionId}/pdf`).expect(401);
    });

    it('genera los formatos semanal (FO-OP-07) y diario (FO-OP-08) de la programación', async () => {
      const coordinacion = await crearUsuarioConToken(app, prisma, 'COORDINACION');
      const { servicioId, cuadrillaId, instalacion } = await crearServicio(bases.CTN);
      // REQ-057: dos días no seguidos, lunes 07/12/2026 y miércoles 09/12/2026, 09:30–13:30.
      await prisma.servicio.update({
        where: { id: servicioId },
        data: {
          cuadrillaId,
          fechaProgramada: new Date('2026-12-07T00:00:00.000Z'),
          horaProgramada: '09:30',
          prioridad: 'ALTA',
          duracionHoras: 8,
          diasRequeridos: 2,
          estado: 'PROGRAMADO',
          dias: {
            create: ['2026-12-07', '2026-12-09'].map((fecha, i) => ({
              numero: i + 1,
              fecha: new Date(`${fecha}T00:00:00.000Z`),
              horaInicio: '09:30',
              horaFin: '13:30',
              horasEstimadas: 4,
            })),
          },
        },
      });

      const semanal = await request(app.getHttpServer())
        .get('/api/programacion/formatos/semanal.pdf')
        .query({ baseId: bases.CTN, semana: '2026-12-09' })
        .set(coordinacion.auth)
        .responseType('blob')
        .expect(200);
      expect(semanal.headers['content-type']).toContain('application/pdf');
      expect(semanal.headers['content-disposition']).toContain('FO-OP-07-CTN-2026-12-07');
      expect((semanal.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

      const diaria = await request(app.getHttpServer())
        .get('/api/programacion/formatos/diaria.pdf')
        .query({ baseId: bases.CTN, fecha: '2026-12-07' })
        .set(coordinacion.auth)
        .responseType('blob')
        .expect(200);
      expect(diaria.headers['content-disposition']).toContain('FO-OP-08-CTN-2026-12-07');
      expect((diaria.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

      // REQ-126: los mismos servicios en Excel.
      const libroDe = async (formato: string, query: object) => {
        const respuesta = await request(app.getHttpServer())
          .get(`/api/programacion/formatos/${formato}.xlsx`)
          .query(query)
          .set(coordinacion.auth)
          .responseType('blob')
          .expect(200);
        const libro = new ExcelJS.Workbook();
        await libro.xlsx.load(respuesta.body);
        return { libro, disposicion: respuesta.headers['content-disposition'] };
      };
      const { codigoActa } = await prisma.servicio.findUniqueOrThrow({ where: { id: servicioId } });
      const celdas = (hoja: ExcelJS.Worksheet, texto: string) => {
        const encontradas: ExcelJS.Cell[] = [];
        hoja.eachRow((fila) =>
          fila.eachCell((celda) => {
            if (String(celda.value).includes(texto)) encontradas.push(celda);
          }),
        );
        return encontradas;
      };
      const semana = await libroDe('semanal', { baseId: bases.CTN, semana: '2026-12-09' });
      expect(semana.disposicion).toContain('FO-OP-07-CTN-2026-12-07.xlsx');
      const grilla = semana.libro.getWorksheet('Semana')!;
      expect(grilla.getCell('B4').value).toBe('Lunes 07/12');
      // Lunes (B) y miércoles (D), en la fila de su cuadrilla.
      const enGrilla = celdas(grilla, codigoActa);
      expect(enGrilla.map((c) => c.address[0])).toEqual(['B', 'D']);
      expect(String(enGrilla[1]!.value)).toContain('09:30–13:30');
      expect(String(enGrilla[1]!.value)).toContain('Día 2/2');
      const detalle = semana.libro.getWorksheet('Detalle')!;
      expect(
        celdas(detalle, codigoActa).map((c) =>
          (detalle.getCell(`A${c.row}`).value as Date).toISOString().slice(0, 10),
        ),
      ).toEqual(['2026-12-07', '2026-12-09']);

      const delDia = await libroDe('diaria', { baseId: bases.CTN, fecha: '2026-12-07' });
      expect(delDia.disposicion).toContain('FO-OP-08-CTN-2026-12-07.xlsx');
      const hojaDia = delDia.libro.getWorksheet('Día')!;
      expect(String(hojaDia.getCell('A1').value)).toContain('FO-OP-08');
      expect(hojaDia.getCell('A4').value).toBe('Cuadrilla');
      expect(celdas(hojaDia, codigoActa)).toHaveLength(1);
      expect(celdas(hojaDia, 'Sin lista')).not.toHaveLength(0);
      // Un día sin servicios también se descarga.
      const vacio = await libroDe('diaria', { baseId: bases.CTN, fecha: '2030-01-06' });
      expect(celdas(vacio.libro.getWorksheet('Día')!, 'No hay servicios')).toHaveLength(1);

      // Analista de otra base: 403. Sin base: 400.
      const analistaLima = await crearUsuarioConToken(app, prisma, 'ANALISTA', [bases.CTL]);
      await request(app.getHttpServer())
        .get('/api/programacion/formatos/diaria.pdf')
        .query({ baseId: bases.CTN, fecha: '2026-12-07' })
        .set(analistaLima.auth)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/programacion/formatos/semanal.xlsx')
        .query({ baseId: bases.CTN, semana: '2026-12-07' })
        .set(analistaLima.auth)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/programacion/formatos/semanal.pdf')
        .query({ semana: '2026-12-07' })
        .set(coordinacion.auth)
        .expect(400);

      // Contenido de las plantillas (con datos de la misma forma que usa el servicio).
      const servicioFormato = {
        id: servicioId,
        fecha: new Date('2026-12-07T00:00:00.000Z'),
        hora: '09:30',
        horaFin: '13:30',
        numeroDia: 1,
        totalDias: 2,
        prioridad: 'ALTA' as const,
        personal: [] as { nombre: string; cargo: string | null; esLider: boolean }[],
        duracionHoras: null,
        codigoActa: 'ACTA-DEMO',
        numeroInstalacion: instalacion.numero,
        razonSocial: instalacion.razonSocial,
        direccion: 'Av. Ficticia 123',
        distrito: 'Distrito Demo',
        ubigeo: '150101',
        contactoNombre: 'Contacto Demo',
        contactoTelefono: '999000111',
        serieTanque: 'TQ-1',
        capacidadTanqueGal: null,
        actividad: 'Mantenimiento demo',
        alcance: null,
        indicaciones: `Llevar EPP ${XSS}`,
        requiereHomologacion: true,
        estadoHomologacion: 'PENDIENTE_HOMOLOGACION' as const,
        coordinadoConCliente: false,
      };
      const cuadrilla = {
        id: cuadrillaId,
        codigo: 'CU-DEMO',
        nombre: null,
        placa: null,
        lider: 'Líder Ficticio',
        integrantes: [{ nombre: 'Ayudante Ficticio', cargo: 'Ayudante' }],
        servicios: [servicioFormato],
      };
      const dias = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(2026, 11, 7 + i)));
      const htmlSem = htmlSemanal({
        base: 'CTN · Norte',
        dias,
        cuadrillas: [cuadrilla],
        generadoEn: new Date(),
      });
      expect(htmlSem).toContain('FO-OP-07');
      expect(htmlSem).toContain('Lunes 07/12');
      expect(htmlSem).toContain('Sábado 12/12');
      expect(htmlSem).toContain('ACTA-DEMO');
      expect(htmlSem).toContain('Prioridad Alta');
      // REQ-057: cada día del servicio con su número dentro del plan y su horario.
      expect(htmlSem).toContain('Día 1/2');
      expect(htmlSem).toContain('09:30–13:30');
      expect(htmlSem).not.toMatch(/\bOT\b/);
      expect(htmlSem).not.toMatch(/<script/i);

      const htmlDia = htmlDiaria({
        base: 'CTN · Norte',
        fecha: dias[0]!,
        cuadrillas: [cuadrilla],
        generadoEn: new Date(),
      });
      for (const texto of [
        'FO-OP-08',
        'Líder Ficticio',
        'Ayudante Ficticio (Ayudante)',
        'Av. Ficticia 123',
        '150101',
        'Contacto Demo · 999000111',
        'Sí · Pendiente de homologación',
        'Alta / —',
        'Día 1/2',
      ]) {
        expect(htmlDia).toContain(texto);
      }
      expect(htmlDia).not.toMatch(/<script/i);
      expect(htmlDia).toContain('Llevar EPP &lt;script&gt;');
      expect(htmlDia).toContain('ACTA-DEMO');
      expect(htmlDia).not.toMatch(/\bOT\b/);

      // REQ-059: con personal asignado al día, el formato muestra ese personal y no la plantilla.
      const conPersonal = {
        ...cuadrilla,
        servicios: [
          {
            ...servicioFormato,
            personal: [
              { nombre: 'Rosa Elena Quispe Mamani', cargo: 'Técnico', esLider: true },
              { nombre: 'Luis Ramos', cargo: null, esLider: false },
            ],
          },
          {
            ...servicioFormato,
            codigoActa: 'ACTA-DEMO-2',
            personal: [{ nombre: 'Rosa Elena Quispe Mamani', cargo: 'Técnico', esLider: true }],
          },
        ],
      };
      const diaAsignado = htmlDiaria({
        base: 'CTN · Norte',
        fecha: dias[0]!,
        cuadrillas: [conPersonal],
        generadoEn: new Date(),
      });
      expect(diaAsignado).toContain('<strong>Líder:</strong> Rosa Elena Quispe Mamani');
      expect(diaAsignado).toContain('Luis Ramos');
      expect(diaAsignado).not.toContain('Ayudante Ficticio');
      // El segundo servicio lleva solo parte del equipo: se indica en su fila.
      expect(diaAsignado).toContain('<strong>Personal:</strong> Rosa Elena Quispe Mamani (líder)');
      const semanaAsignada = htmlSemanal({
        base: 'CTN · Norte',
        dias,
        cuadrillas: [conPersonal],
        generadoEn: new Date(),
      });
      expect(semanaAsignada).toContain('Personal: Quispe R. (líder), Ramos L.');
    });
  },
);
