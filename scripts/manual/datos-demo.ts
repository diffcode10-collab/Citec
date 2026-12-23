/**
 * Datos de demostración para las capturas del manual de usuario (REQ-040).
 *
 * TODO ES FICTICIO: instalaciones, razones sociales, personas, tarifas y montos se inventaron
 * para que las pantallas tengan contenido. No usar con la base de desarrollo ni con datos reales.
 *
 * - Los maestros (personal, cuadrillas, instalaciones, partidas con tarifa, materiales, tipo de
 *   cambio) se cargan con Prisma, directo en la base del manual.
 * - Los usuarios y el ciclo de los servicios (registro, prevalorización, programación, ejecución,
 *   adicionales, valorización final, montos) pasan por la API, con las mismas reglas que la web.
 *
 * Requisitos: base vacía con migraciones y seed (`citec_manual`), la API levantada y estas
 * variables de entorno (ver `scripts/manual/entorno.sh`):
 *   DATABASE_URL         → la base del manual (nunca citec_dev)
 *   MANUAL_API           → p. ej. http://localhost:3320/api
 *   MANUAL_ADMIN_CLAVE   → la SEED_ADMIN_CLAVE con la que se sembró la base del manual
 *   MANUAL_CLAVE_DEMO    → clave (mín. 10) para los usuarios demo; no se guarda en ningún archivo
 *
 * Uso: pnpm --filter @citec/api exec tsx ../../scripts/manual/datos-demo.ts
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const requireApi = createRequire(join(RAIZ, 'apps/api/package.json'));

const API = process.env.MANUAL_API ?? 'http://localhost:3320/api';
const CLAVE_ADMIN = process.env.MANUAL_ADMIN_CLAVE;
const CLAVE_DEMO = process.env.MANUAL_CLAVE_DEMO;
const URL_BD = process.env.DATABASE_URL ?? '';

if (!CLAVE_ADMIN || !CLAVE_DEMO || CLAVE_DEMO.length < 10) {
  throw new Error('Define MANUAL_ADMIN_CLAVE y MANUAL_CLAVE_DEMO (mín. 10 caracteres)');
}
if (!/\/citec_manual(\?|$)/.test(URL_BD)) {
  throw new Error('DATABASE_URL debe apuntar a la base «citec_manual» (nunca a citec_dev)');
}

// Prisma: el cliente generado vive en apps/api y sus dependencias se resuelven desde allí.
const { PrismaPg } = await import(pathToFileURL(requireApi.resolve('@prisma/adapter-pg')).href);
const { PrismaClient } = await import(
  pathToFileURL(join(RAIZ, 'apps/api/src/generated/prisma/client.ts')).href
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma: any = new PrismaClient({ adapter: new PrismaPg({ connectionString: URL_BD }) });

// ───────────────────────────── Utilidades ─────────────────────────────

const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
/** Fecha y hora de Lima (UTC−5) en ISO con zona. */
const horaLima = (texto: string) => `${texto}:00-05:00`;
const PDF = new TextEncoder().encode('%PDF-1.4\n% documento ficticio para el manual\n%%EOF\n');

type Sesion = { token: string; nombre: string };

async function llamar<T = any>( // eslint-disable-line @typescript-eslint/no-explicit-any
  sesion: Sesion,
  metodo: string,
  ruta: string,
  cuerpo?: unknown,
): Promise<T> {
  const respuesta = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${sesion.token}`,
      ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  if (!respuesta.ok) {
    throw new Error(`${metodo} ${ruta} (${sesion.nombre}) → ${respuesta.status}: ${texto}`);
  }
  return (texto ? JSON.parse(texto) : undefined) as T;
}

const post = <T = any>(s: Sesion, ruta: string, cuerpo: unknown = {}) =>
  // eslint-disable-line @typescript-eslint/no-explicit-any
  llamar<T>(s, 'POST', ruta, cuerpo);

async function entrar(usuario: string, clave: string): Promise<Sesion> {
  const respuesta = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario, clave }),
  });
  if (!respuesta.ok) throw new Error(`No se pudo ingresar como ${usuario}: ${respuesta.status}`);
  const datos = (await respuesta.json()) as { accessToken: string };
  return { token: datos.accessToken, nombre: usuario };
}

async function subirDocumento(s: Sesion, servicioId: number, tipo: string, nombre: string) {
  const tipoDocumentoId = await idCatalogo('TIPO_DOCUMENTO', tipo);
  const formulario = new FormData();
  formulario.append('archivo', new Blob([PDF], { type: 'application/pdf' }), nombre);
  formulario.append('tipoDocumentoId', String(tipoDocumentoId));
  const respuesta = await fetch(`${API}/servicios/${servicioId}/archivos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.token}` },
    body: formulario,
  });
  if (!respuesta.ok)
    throw new Error(`Subir ${nombre}: ${respuesta.status} ${await respuesta.text()}`);
  return ((await respuesta.json()) as { id: number }).id;
}

const cacheCatalogo = new Map<string, number>();
async function idCatalogo(tipo: string, codigo: string): Promise<number> {
  const clave = `${tipo}:${codigo}`;
  if (!cacheCatalogo.has(clave)) {
    const item = await prisma.catalogoItem.findUniqueOrThrow({
      where: { tipo_codigo: { tipo, codigo } },
    });
    cacheCatalogo.set(clave, item.id);
  }
  return cacheCatalogo.get(clave)!;
}

// ───────────────────────────── Maestros (Prisma) ─────────────────────────────

async function cargarMaestros() {
  const bases = Object.fromEntries(
    (await prisma.base.findMany()).map((b: { codigo: string; id: number }) => [b.codigo, b.id]),
  ) as Record<'CTL' | 'CTN' | 'CTS', number>;

  // Tipo de cambio ficticio: días hábiles de octubre y noviembre de 2026.
  for (let d = dia('2026-10-01'); d <= dia('2026-11-27'); d = new Date(d.getTime() + 86_400_000)) {
    const semana = d.getUTCDay();
    if (semana === 0 || semana === 6) continue;
    const variacion = ((d.getUTCDate() * 7) % 11) / 1000;
    await prisma.tipoCambio.upsert({
      where: { fecha: d },
      update: {},
      create: {
        fecha: d,
        compra: (3.742 + variacion).toFixed(4),
        venta: (3.751 + variacion).toFixed(4),
        fuente: 'MANUAL',
      },
    });
  }

  // Costos de mano de obra (ficticios, en soles por hora-hombre).
  for (const [codigo, costo] of [
    ['TECNICO', '18.50'],
    ['AYUDANTE', '12.00'],
    ['ING_SEGURIDAD', '32.00'],
  ] as const) {
    await prisma.perfilManoObra.update({ where: { codigo }, data: { costo, moneda: 'PEN' } });
  }

  // Personal y cuadrillas por base.
  const cargo = {
    LIDER: await idCatalogo('CARGO_PERSONAL', 'LIDER'),
    TECNICO: await idCatalogo('CARGO_PERSONAL', 'TECNICO'),
    AYUDANTE: await idCatalogo('CARGO_PERSONAL', 'AYUDANTE'),
    CONDUCTOR: await idCatalogo('CARGO_PERSONAL', 'CONDUCTOR'),
  };
  const personal: [
    base: keyof typeof bases,
    cuadrilla: string,
    nombres: string,
    apellidos: string,
    cargo: keyof typeof cargo,
    sctr: string,
  ][] = [
    ['CTL', 'L-01', 'Julio', 'Mendoza Arce', 'LIDER', '2027-03-31'],
    ['CTL', 'L-01', 'Pedro', 'Salazar Ruiz', 'TECNICO', '2027-02-28'],
    ['CTL', 'L-01', 'Luis', 'Campos Vera', 'AYUDANTE', '2027-01-31'],
    ['CTL', 'L-02', 'Hugo', 'Paredes León', 'LIDER', '2027-04-30'],
    ['CTL', 'L-02', 'César', 'Ñique Tello', 'TECNICO', '2026-11-20'],
    ['CTL', 'L-02', 'Mario', 'Rojas Cano', 'CONDUCTOR', '2027-05-31'],
    ['CTN', 'N-01', 'Walter', 'Chávez Díaz', 'LIDER', '2027-03-31'],
    ['CTN', 'N-01', 'Iván', 'Lozano Peña', 'TECNICO', '2027-02-28'],
    ['CTN', 'N-02', 'Fredy', 'Guevara Silva', 'LIDER', '2027-01-31'],
    ['CTN', 'N-02', 'Óscar', 'Vílchez Mori', 'AYUDANTE', '2027-06-30'],
    ['CTS', 'S-01', 'Edwin', 'Apaza Mamani', 'LIDER', '2027-04-30'],
    ['CTS', 'S-01', 'Renzo', 'Ccori Huanca', 'TECNICO', '2027-03-31'],
  ];
  const cuadrillas: Record<string, number> = {};
  for (const codigo of ['L-01', 'L-02', 'N-01', 'N-02', 'S-01']) {
    const filas = personal.filter((p) => p.at(1) === codigo);
    const base = bases[filas[0]![0]];
    const ids: number[] = [];
    for (const [i, [, , nombres, apellidos, c, sctr]] of filas.entries()) {
      const persona = await prisma.persona.create({
        data: {
          nombres,
          apellidos,
          documento: `9${String(400000 + Object.keys(cuadrillas).length * 10 + i).padStart(7, '0')}`,
          telefono: `9${String(10000000 + Object.keys(cuadrillas).length * 100 + i).slice(0, 8)}`,
          cargoId: cargo[c],
          baseId: base,
          sctrVence: dia(sctr),
          examenMedicoVence: dia('2027-05-15'),
          induccionVence: dia('2027-02-01'),
        },
      });
      ids.push(persona.id);
    }
    const cuadrilla = await prisma.cuadrilla.create({
      data: {
        codigo,
        nombre: `Cuadrilla ${codigo}`,
        baseId: base,
        liderId: ids[0],
        placaUnidad: `ABC-${codigo.replace('-', '')}`,
        integrantes: { create: ids.map((personaId) => ({ personaId })) },
      },
    });
    cuadrillas[codigo] = cuadrilla.id;
  }

  // Instalaciones con tanques (razones sociales y direcciones inventadas).
  const tipoInst = await idCatalogo('TIPO_INSTALACION', 'DC');
  const tipoInd = await idCatalogo('TIPO_INSTALACION', 'SI');
  const tipoTanque = await idCatalogo('TIPO_TANQUE', 'NIVEL');
  const instalaciones: [
    numero: string,
    base: keyof typeof bases,
    razon: string,
    distrito: string,
    provincia: string,
    departamento: string,
    ubigeo: string,
    tanques: [string, number][],
  ][] = [
    [
      '69000101',
      'CTL',
      'Panificadora El Trigal S.A.C.',
      'Ate',
      'Lima',
      'Lima',
      '150103',
      [['TQ-L-0101', 1000]],
    ],
    [
      '69000102',
      'CTL',
      'Lavandería Río Claro E.I.R.L.',
      'Surco',
      'Lima',
      'Lima',
      '150140',
      [
        ['TQ-L-0201', 500],
        ['TQ-L-0202', 500],
      ],
    ],
    [
      '69000103',
      'CTL',
      'Restaurante Las Brisas S.A.C.',
      'Miraflores',
      'Lima',
      'Lima',
      '150122',
      [['TQ-L-0301', 1000]],
    ],
    [
      '69000104',
      'CTL',
      'Hotel Costa Serena S.A.',
      'San Isidro',
      'Lima',
      'Lima',
      '150131',
      [['TQ-L-0401', 3000]],
    ],
    [
      '69000105',
      'CTL',
      'Colegio Nuevo Horizonte',
      'La Molina',
      'Lima',
      'Lima',
      '150114',
      [['TQ-L-0501', 1000]],
    ],
    [
      '69000106',
      'CTL',
      'Avícola Los Pinos S.A.C.',
      'Lurín',
      'Lima',
      'Lima',
      '150119',
      [['TQ-L-0601', 3000]],
    ],
    [
      '69000107',
      'CTL',
      'Clínica Santa Lucía S.A.C.',
      'Jesús María',
      'Lima',
      'Lima',
      '150113',
      [['TQ-L-0701', 1000]],
    ],
    [
      '69000108',
      'CTL',
      'Textiles Kallpa S.A.C.',
      'San Juan de Lurigancho',
      'Lima',
      'Lima',
      '150132',
      [['TQ-L-0801', 5000]],
    ],
    [
      '69000109',
      'CTL',
      'Pollería Don Ernesto E.I.R.L.',
      'Los Olivos',
      'Lima',
      'Lima',
      '150117',
      [['TQ-L-0901', 500]],
    ],
    [
      '69000201',
      'CTN',
      'Agroindustrias Valle Norte S.A.C.',
      'Trujillo',
      'Trujillo',
      'La Libertad',
      '130101',
      [['TQ-N-0101', 3000]],
    ],
    [
      '69000202',
      'CTN',
      'Hostal Brisa Marina E.I.R.L.',
      'Huanchaco',
      'Trujillo',
      'La Libertad',
      '130104',
      [['TQ-N-0201', 1000]],
    ],
    [
      '69000203',
      'CTN',
      'Conservera Pacífico Norte S.A.',
      'Chimbote',
      'Santa',
      'Áncash',
      '021801',
      [['TQ-N-0301', 5000]],
    ],
    [
      '69000204',
      'CTN',
      'Panadería San Pedro S.A.C.',
      'Chiclayo',
      'Chiclayo',
      'Lambayeque',
      '140101',
      [['TQ-N-0401', 1000]],
    ],
    [
      '69000205',
      'CTN',
      'Lácteos Cajamarca Demo S.A.C.',
      'Cajamarca',
      'Cajamarca',
      'Cajamarca',
      '060101',
      [['TQ-N-0501', 1000]],
    ],
    [
      '69000301',
      'CTS',
      'Hotel Misti Plaza S.A.C.',
      'Yanahuara',
      'Arequipa',
      'Arequipa',
      '040129',
      [['TQ-S-0101', 1000]],
    ],
    [
      '69000302',
      'CTS',
      'Molinera del Sur S.A.',
      'Cerro Colorado',
      'Arequipa',
      'Arequipa',
      '040104',
      [['TQ-S-0201', 3000]],
    ],
    [
      '69000303',
      'CTS',
      'Restaurante Altiplano E.I.R.L.',
      'Juliaca',
      'San Román',
      'Puno',
      '211101',
      [['TQ-S-0301', 500]],
    ],
  ];
  const inst: Record<string, { id: number; tanques: number[] }> = {};
  for (const [
    i,
    [numero, base, razonSocial, distrito, provincia, departamento, ubigeo, tanques],
  ] of instalaciones.entries()) {
    const creada = await prisma.instalacion.create({
      data: {
        numero,
        razonSocial,
        tipoId: i % 4 === 3 ? tipoInd : tipoInst,
        baseId: bases[base],
        direccion: `Av. Ficticia ${100 + i * 7}, ${distrito}`,
        distrito,
        provincia,
        departamento,
        ubigeo,
        enlaceMapa: 'https://maps.google.com/?q=-12.0464,-77.0428',
        zonaMovilizacion: base === 'CTL' ? 'Lima Metropolitana' : 'Provincia',
        contactoNombre: 'Contacto de ejemplo',
        contactoTelefono: '999 000 000',
        tanques: {
          create: tanques.map(([serie, capacidadGal], j) => ({
            serie,
            capacidadGal: String(capacidadGal),
            tipoId: tipoTanque,
            anioFabricacion: 2010 + ((i + j) % 12),
          })),
        },
      },
      include: { tanques: true },
    });
    inst[numero] = { id: creada.id, tanques: creada.tanques.map((t: { id: number }) => t.id) };
  }

  // Partidas con tarifa (montos ficticios, no son las del contrato).
  const partidas: [
    codigo: string,
    descripcion: string,
    unidad: string,
    monto: string,
    min?: number,
    max?: number,
  ][] = [
    ['DEMO-101', 'Inspección visual de tanque estacionario', 'UND', '45.00'],
    ['DEMO-102', 'Prueba de hermeticidad de la instalación', 'UND', '60.00'],
    ['DEMO-103', 'Pintado de tanque hasta 1,000 gal', 'UND', '120.00', 0, 1000],
    ['DEMO-104', 'Pintado de tanque de 1,001 a 5,000 gal', 'UND', '210.00', 1001, 5000],
    ['DEMO-105', 'Cambio de válvula de seguridad', 'UND', '35.00'],
    ['DEMO-106', 'Limpieza y señalización de la zona del tanque', 'UND', '25.00'],
    ['DEMO-107', 'Recertificación de tanque hasta 1,000 gal', 'UND', '180.00', 0, 1000],
    ['DEMO-108', 'Rotación de tanque (retiro e instalación)', 'UND', '150.00'],
    ['DEMO-109', 'Cambio de regulador de primera etapa', 'UND', '40.00'],
  ];
  const partida: Record<string, number> = {};
  for (const [codigo, descripcion, unidad, monto, min, max] of partidas) {
    const creada = await prisma.partida.create({
      data: {
        codigo,
        descripcion,
        unidad,
        capacidadMinGal: min === undefined ? null : String(min),
        capacidadMaxGal: max === undefined ? null : String(max),
        tarifas: {
          create: {
            monto,
            moneda: 'USD',
            vigenteDesde: dia('2025-08-01'),
            referencia: 'Tarifario ficticio para el manual',
          },
        },
      },
    });
    partida[codigo] = creada.id;
  }

  // Ayuda memoria: partidas que se sugieren por actividad y capacidad.
  const actividad = Object.fromEntries(
    (await prisma.actividadPrincipal.findMany()).map((a: { codigo: string; id: number }) => [
      a.codigo,
      a.id,
    ]),
  ) as Record<string, number>;
  const ayuda: [
    act: string,
    par: string,
    porTanque: boolean,
    obligatoria: boolean,
    min?: number,
    max?: number,
  ][] = [
    ['PREVENTIVO', 'DEMO-101', true, true],
    ['PREVENTIVO', 'DEMO-102', false, true],
    ['PREVENTIVO', 'DEMO-103', true, false, 0, 1000],
    ['PREVENTIVO', 'DEMO-104', true, false, 1001, 5000],
    ['PREVENTIVO', 'DEMO-106', false, false],
    ['CORRECTIVO', 'DEMO-102', false, true],
    ['CORRECTIVO', 'DEMO-109', false, false],
    ['INSPECCION', 'DEMO-101', true, true],
    ['CAMBIO_VALVULAS', 'DEMO-105', true, true],
    ['CAMBIO_VALVULAS', 'DEMO-102', false, true],
    ['RECERTIFICACION', 'DEMO-107', true, true, 0, 1000],
    ['ROTACION', 'DEMO-108', true, true],
  ];
  for (const [act, par, porTanque, obligatoria, min, max] of ayuda) {
    await prisma.actividadPartida.create({
      data: {
        actividadId: actividad[act],
        partidaId: partida[par],
        porTanque,
        obligatoria,
        capacidadMinGal: min === undefined ? null : String(min),
        capacidadMaxGal: max === undefined ? null : String(max),
      },
    });
  }

  // Materiales con precio vigente (en soles, ficticios).
  const materiales: [
    codigo: string,
    descripcion: string,
    unidad: string,
    familia: string,
    costo: string,
  ][] = [
    ['VAL-001', 'Válvula de seguridad 1/4" (demo)', 'UND', 'VALVULAS', '85.00'],
    ['VAL-002', 'Válvula de llenado 1 3/4" (demo)', 'UND', 'VALVULAS', '140.00'],
    ['MAN-001', 'Manómetro 0–300 psi (demo)', 'UND', 'MANOMETROS', '45.00'],
    ['MNG-001', 'Manguera para GLP 3/8" (demo)', 'M', 'MANGUERAS', '12.00'],
    ['PIN-001', 'Pintura esmalte blanco, galón (demo)', 'GLN', 'PINTURA', '60.00'],
    ['PIN-002', 'Thinner acrílico, galón (demo)', 'GLN', 'PINTURA', '28.00'],
    ['ACC-001', 'Cinta teflón para gas (demo)', 'UND', 'ACCESORIOS', '3.50'],
    ['ACC-002', 'Regulador de primera etapa (demo)', 'UND', 'ACCESORIOS', '95.00'],
  ];
  const material: Record<string, number> = {};
  for (const [codigo, descripcion, unidad, familia, costo] of materiales) {
    const creado = await prisma.material.create({
      data: {
        codigo,
        descripcion,
        unidad,
        familiaId: await idCatalogo('FAMILIA_MATERIAL', familia),
        precios: { create: { costo, moneda: 'PEN', vigenteDesde: dia('2026-01-01') } },
      },
    });
    material[codigo] = creado.id;
  }

  const perfil = Object.fromEntries(
    (await prisma.perfilManoObra.findMany()).map((p: { codigo: string; id: number }) => [
      p.codigo,
      p.id,
    ]),
  ) as Record<string, number>;

  return { bases, cuadrillas, inst, partida, actividad, material, perfil };
}

// ───────────────────────────── Usuarios (API) ─────────────────────────────

async function crearUsuarios(admin: Sesion, bases: Record<string, number>) {
  const usuarios: [usuario: string, nombre: string, rol: string, bases: string[]][] = [
    ['gerencia.demo', 'Jorge Salinas', 'GERENCIA', []],
    ['coordinacion.demo', 'Lucía Ramírez', 'COORDINACION', []],
    ['supervisor.demo', 'Raúl Quispe', 'SUPERVISOR', ['CTL', 'CTN', 'CTS']],
    ['analista.lima', 'Diana Flores', 'ANALISTA', ['CTL']],
    ['analista.norte', 'Kevin Castillo', 'ANALISTA', ['CTN']],
    ['analista.sur', 'Milagros Huamán', 'ANALISTA', ['CTS']],
    ['practicante.lima', 'Bruno Vega', 'PRACTICANTE', ['CTL']],
    ['almacen.demo', 'Teresa Ríos', 'ALMACEN', ['CTL', 'CTN', 'CTS']],
    ['administracion.demo', 'Óscar Medina', 'ADMINISTRACION', []],
  ];
  for (const [usuario, nombre, rol, cods] of usuarios) {
    await post(admin, '/usuarios', {
      usuario,
      nombre,
      rol,
      correo: `${usuario}@ejemplo.pe`,
      baseIds: cods.map((c) => bases[c]),
      clave: CLAVE_DEMO,
    });
  }
}

// ───────────────────────────── Servicios (API) ─────────────────────────────

type Ctx = Awaited<ReturnType<typeof cargarMaestros>>;

async function main() {
  if (await prisma.usuario.findUnique({ where: { usuario: 'gerencia.demo' } })) {
    throw new Error(
      'La base del manual ya tiene los datos demo. Recréala para volver a cargarlos.',
    );
  }

  console.log('Maestros…');
  const ctx: Ctx = await cargarMaestros();
  const admin = await entrar('admin', CLAVE_ADMIN!);
  console.log('Usuarios…');
  await crearUsuarios(admin, ctx.bases);

  const lima = await entrar('analista.lima', CLAVE_DEMO!);
  const norte = await entrar('analista.norte', CLAVE_DEMO!);
  const sur = await entrar('analista.sur', CLAVE_DEMO!);
  const supervisor = await entrar('supervisor.demo', CLAVE_DEMO!);
  const coordinacion = await entrar('coordinacion.demo', CLAVE_DEMO!);

  const nocturno = (await prisma.condicionHoraria.findUnique({ where: { codigo: 'NOCTURNO' } })).id;
  const normal = (await prisma.condicionHoraria.findUnique({ where: { codigo: 'NORMAL' } })).id;

  /** Registra el servicio y devuelve su id. */
  async function registrar(
    s: Sesion,
    ot: string,
    numero: string,
    actividad: string,
    fechaAsignacion: string,
    fechaLimite: string,
    extra: Record<string, unknown> = {},
  ): Promise<number> {
    const i = ctx.inst[numero]!;
    const usaTanque = ['CAMBIO_VALVULAS', 'RECERTIFICACION', 'ROTACION'].includes(actividad);
    const creado = await post<{ id: number }>(s, '/servicios', {
      ot,
      instalacionId: i.id,
      actividadId: ctx.actividad[actividad],
      tanqueId: usaTanque ? i.tanques[0] : undefined,
      fechaAsignacion,
      fechaLimite,
      condicionHorariaId: normal,
      ingenieroSolgas: 'Ing. de ejemplo',
      ...extra,
    });
    return creado.id;
  }

  /** Prevalorización típica: sugerencias aceptadas + suministros, mano de obra y movilidad. */
  async function prevalorizar(s: Sesion, servicioId: number, cerrar = true, conMateriales = true) {
    const v = await post<{ id: number }>(s, `/servicios/${servicioId}/valorizacion`);
    const sugerencias = await post<{ id: number; cantidadPropuesta: string }[]>(
      s,
      `/valorizaciones/${v.id}/sugerencias`,
    );
    if (cerrar && sugerencias.length > 0) {
      await post(s, `/valorizaciones/${v.id}/sugerencias/resolver`, {
        items: sugerencias.map((sug) => ({ sugerenciaId: sug.id, aceptada: true })),
      });
    }
    if (conMateriales) {
      await post(s, `/valorizaciones/${v.id}/lineas`, {
        seccion: 'SUMINISTRO',
        descripcion: 'Pintura esmalte blanco, galón (demo)',
        materialId: ctx.material['PIN-001'],
        unidad: 'GLN',
        cantidad: 2,
      });
      await post(s, `/valorizaciones/${v.id}/lineas`, {
        seccion: 'SUMINISTRO',
        descripcion: 'Válvula de seguridad 1/4" (demo)',
        materialId: ctx.material['VAL-001'],
        unidad: 'UND',
        cantidad: 1,
      });
    }
    await post(s, `/valorizaciones/${v.id}/lineas`, {
      seccion: 'MANO_OBRA',
      descripcion: 'Técnico',
      perfilId: ctx.perfil['TECNICO'],
      unidad: 'H-H',
      cantidad: 8,
    });
    await post(s, `/valorizaciones/${v.id}/lineas`, {
      seccion: 'MANO_OBRA',
      descripcion: 'Ayudante',
      perfilId: ctx.perfil['AYUDANTE'],
      unidad: 'H-H',
      cantidad: 8,
    });
    await post(s, `/valorizaciones/${v.id}/lineas`, {
      seccion: 'FACILIDAD',
      descripcion: 'Movilidad de la cuadrilla',
      unidad: 'GLB',
      cantidad: 1,
      costoUnitario: '80.00',
      moneda: 'PEN',
    });
    if (cerrar) await post(s, `/valorizaciones/${v.id}/cerrar`);
    return v.id;
  }

  const programar = (
    s: Sesion,
    id: number,
    cuadrilla: string,
    fecha: string,
    hora: string,
    extra = {},
  ) =>
    // REQ-057: un día de 4 h; el plan por días admite más días no seguidos.
    post(s, `/servicios/${id}/programar`, {
      cuadrillaId: ctx.cuadrillas[cuadrilla],
      inicioTentativo: `${fecha}T${hora}`,
      finTentativo: `${fecha}T${String(Number(hora.slice(0, 2)) + 4).padStart(2, '0')}${hora.slice(2)}`,
      diasRequeridos: 1,
      dias: [
        {
          fecha,
          horaInicio: hora,
          horaFin: `${String(Number(hora.slice(0, 2)) + 4).padStart(2, '0')}${hora.slice(2)}`,
        },
      ],
      prioridad: 'MEDIA',
      ...extra,
    });

  const ejecutar = async (s: Sesion, id: number, inicio: string, fin: string) => {
    await post(s, `/servicios/${id}/iniciar`, { fechaHora: inicio });
    await post(s, `/servicios/${id}/culminar`, {
      fechaHora: fin,
      comentario: 'Trabajo concluido sin observaciones (demo).',
    });
  };

  const motivo = (tipo: string, codigo: string) => idCatalogo(tipo, codigo);

  console.log('Servicios de Lima…');
  // L1 · Pendiente, sin prevalorización (vence en 6 días).
  await registrar(lima, '50010001', '69000101', 'PREVENTIVO', '2026-11-20', '2026-12-04');

  // L2 · Pendiente con la prevalorización en borrador y sugerencias por resolver.
  const l2 = await registrar(
    lima,
    '50010002',
    '69000102',
    'PREVENTIVO',
    '2026-11-24',
    '2026-12-20',
    {
      indicaciones: 'Coordinar el ingreso con el encargado de mantenimiento.',
    },
  );
  await prevalorizar(lima, l2, false);

  // L3 y L4 · Programados para hoy en la cuadrilla L-01 (capacidad completa).
  const l3 = await registrar(
    lima,
    '50010003',
    '69000103',
    'CORRECTIVO',
    '2026-11-18',
    '2026-12-12',
    {
      indicaciones: 'Llevar regulador de repuesto. Ingreso por la puerta de servicio.',
    },
  );
  await prevalorizar(lima, l3);
  await programar(lima, l3, 'L-01', '2026-11-28', '08:00', { prioridad: 1 });

  const l4 = await registrar(
    lima,
    '50010004',
    '69000104',
    'CAMBIO_VALVULAS',
    '2026-11-16',
    '2026-12-05',
    {
      requiereHomologacion: true,
      estadoHomologacion: 'CONCLUIDO',
      indicaciones: 'Instalación con homologación: presentar SCTR y charla de inducción.',
    },
  );
  await prevalorizar(lima, l4);
  await programar(lima, l4, 'L-01', '2026-11-28', '13:00');

  // L5 · Programado para el lunes (alimenta el requerimiento de materiales).
  const l5 = await registrar(
    lima,
    '50010005',
    '69000105',
    'INSPECCION',
    '2026-11-19',
    '2026-12-15',
  );
  await prevalorizar(lima, l5);
  await programar(lima, l5, 'L-02', '2026-11-30', '09:00');

  // L6 · Ejecutado con adicional autorizado; valorización enviada a validación (fuera de plazo).
  const l6 = await registrar(
    lima,
    '50010006',
    '69000106',
    'PREVENTIVO',
    '2026-11-12',
    '2026-11-30',
  );
  await prevalorizar(lima, l6);
  await programar(lima, l6, 'L-02', '2026-11-25', '08:00');
  await post(lima, `/servicios/${l6}/iniciar`, { fechaHora: horaLima('2026-11-25T08:40') });
  const sustento6 = await subirDocumento(lima, l6, 'INFORME_TECNICO', 'informe-hallazgo-demo.pdf');
  const autorizacion6 = await subirDocumento(
    lima,
    l6,
    'AUTORIZACION_CLIENTE',
    'autorizacion-cliente-demo.pdf',
  );
  await post(lima, `/servicios/${l6}/adicionales`, {
    partidaId: ctx.partida['DEMO-109'],
    descripcion: 'Cambio de regulador de primera etapa por fuga',
    cantidad: 1,
    motivoId: await motivo('MOTIVO_ADICIONAL', 'HALLAZGO'),
    requiereAutorizacion: true,
    sustentoArchivoId: sustento6,
  }).then((a: { id: number }) =>
    post(lima, `/adicionales/${a.id}/autorizar`, { autorizacionArchivoId: autorizacion6 }),
  );
  await post(lima, `/servicios/${l6}/culminar`, {
    fechaHora: horaLima('2026-11-25T16:10'),
    comentario: 'Se cambió el regulador (adicional autorizado).',
  });
  await subirDocumento(lima, l6, 'MEMORIA_FOTOGRAFICA', 'memoria-fotografica-demo.pdf');
  await subirDocumento(lima, l6, 'ACTA_ENTREGA', 'acta-entrega-demo.pdf');
  const v6 = await post<{ id: number }>(lima, `/servicios/${l6}/valorizacion/nueva-version`);
  await post(lima, `/valorizaciones/${v6.id}/enviar-validacion`);

  // L7 · Ciclo completo: programado el 23, ejecutado el 24, FINAL validada y montos con diferencias.
  const l7 = await registrar(
    lima,
    '50010007',
    '69000107',
    'PREVENTIVO',
    '2026-11-10',
    '2026-11-27',
  );
  await prevalorizar(lima, l7);
  await programar(lima, l7, 'L-01', '2026-11-23', '08:00');
  await ejecutar(lima, l7, horaLima('2026-11-24T08:15'), horaLima('2026-11-24T14:30'));
  await subirDocumento(lima, l7, 'ACTA_ENTREGA', 'acta-entrega-demo.pdf');
  const v7 = await post<{
    id: number;
    lineas: { id: number; seccion: string; descripcion: string }[];
  }>(lima, `/servicios/${l7}/valorizacion/nueva-version`);
  const noRealizada = v7.lineas.find((l) => l.descripcion.startsWith('Limpieza'));
  if (noRealizada) {
    await post(lima, `/valorizaciones/${v7.id}/lineas/${noRealizada.id}/realizada`, {
      realizada: false,
    });
  }
  await post(lima, `/valorizaciones/${v7.id}/lineas`, {
    seccion: 'OTRO',
    descripcion: 'Alquiler de andamio (1 día)',
    tipoOtroId: await idCatalogo('TIPO_OTRO', 'ANDAMIO'),
    unidad: 'DIA',
    cantidad: 1,
    costoUnitario: '150.00',
    moneda: 'PEN',
    cobrable: true,
  });
  await post(lima, `/valorizaciones/${v7.id}/enviar-validacion`);
  await post(coordinacion, `/valorizaciones/${v7.id}/validar`, {
    motivoId: await motivo('MOTIVO_DIFERENCIA', 'CANTIDAD'),
    comentario: 'Se agregó el andamio y no se ejecutó la limpieza de zona.',
  });
  const final7 = (await prisma.servicio.findUnique({ where: { id: l7 } })).montoFinal;
  const presentado7 = (Number(final7) - 12).toFixed(2);
  await post(coordinacion, `/servicios/${l7}/montos/presentado`, {
    monto: presentado7,
    motivoId: await motivo('MOTIVO_DIFERENCIA', 'OBSERVACION_CLIENTE'),
    comentario: 'Se presentó sin el redondeo de movilidad, según lo acordado con el cliente.',
  });
  await post(coordinacion, `/servicios/${l7}/montos/aprobado`, {
    monto: (Number(presentado7) - 5).toFixed(2),
    motivoId: await motivo('MOTIVO_DIFERENCIA', 'OBSERVACION_CLIENTE'),
    comentario: 'El ingeniero del cliente observó una partida menor.',
  });

  // L8 · Culminado hace 4 horas, sin valorizar (corre el reloj) y con un adicional pendiente.
  const l8 = await registrar(
    lima,
    '50010008',
    '69000108',
    'CORRECTIVO',
    '2026-11-17',
    '2026-12-02',
    {
      condicionHorariaId: nocturno,
    },
  );
  await prevalorizar(lima, l8);
  await programar(lima, l8, 'L-01', '2026-11-27', '14:00');
  const hace4h = new Date(Date.now() - 4 * 3_600_000);
  const hace9h = new Date(Date.now() - 9 * 3_600_000);
  await post(lima, `/servicios/${l8}/iniciar`, { fechaHora: hace9h.toISOString() });
  const sustento8 = await subirDocumento(
    supervisor,
    l8,
    'PRESUPUESTO',
    'presupuesto-adicional-demo.pdf',
  );
  await post(supervisor, `/servicios/${l8}/adicionales`, {
    descripcion: 'Reubicación de 3 m de tubería de cobre',
    cantidad: 1,
    montoUsd: '95.00',
    motivoId: await motivo('MOTIVO_ADICIONAL', 'CLIENTE'),
    requiereAutorizacion: true,
    sustentoArchivoId: sustento8,
  });
  await post(lima, `/servicios/${l8}/culminar`, { fechaHora: hace4h.toISOString() });

  // L9 · Reprogramado dos veces (toca escalar al supervisor de Solgas).
  const l9 = await registrar(
    lima,
    '50010009',
    '69000109',
    'INSPECCION',
    '2026-11-13',
    '2026-12-09',
  );
  await prevalorizar(lima, l9, true, false);
  await programar(lima, l9, 'L-02', '2026-11-26', '10:00');
  await post(lima, `/servicios/${l9}/reprogramar`, {
    fechaProgramada: '2026-12-01',
    motivoId: await motivo('MOTIVO_REPROGRAMACION', 'ACCESO'),
    accionTomada: 'Se coordinó con el encargado del local la nueva fecha.',
    comentario: 'El local estuvo cerrado.',
  });
  await post(lima, `/servicios/${l9}/reprogramar`, {
    fechaProgramada: '2026-12-03',
    motivoId: await motivo('MOTIVO_REPROGRAMACION', 'CLIENTE'),
    accionTomada: 'El cliente confirmó la nueva fecha por teléfono.',
    comentario: 'El cliente pidió cambiar la fecha.',
  });

  console.log('Servicios de Norte…');
  // N1 · Ejecutado y FINAL sin diferencias.
  const n1 = await registrar(
    norte,
    '50020001',
    '69000201',
    'PREVENTIVO',
    '2026-11-09',
    '2026-11-30',
  );
  await prevalorizar(norte, n1);
  await programar(norte, n1, 'N-01', '2026-11-23', '08:00');
  await ejecutar(norte, n1, horaLima('2026-11-23T08:20'), horaLima('2026-11-23T15:00'));
  const vn1 = await post<{ id: number }>(norte, `/servicios/${n1}/valorizacion/nueva-version`);
  await post(norte, `/valorizaciones/${vn1.id}/enviar-validacion`);
  await post(coordinacion, `/valorizaciones/${vn1.id}/validar`, {});
  const final1 = (await prisma.servicio.findUnique({ where: { id: n1 } })).montoFinal;
  await post(coordinacion, `/servicios/${n1}/montos/presentado`, {
    monto: Number(final1).toFixed(4),
  });

  // N2 · Programado el 27 y aún sin iniciar (se ve atrasado en el Gantt).
  const n2 = await registrar(
    norte,
    '50020002',
    '69000202',
    'CORRECTIVO',
    '2026-11-16',
    '2026-12-06',
  );
  await prevalorizar(norte, n2);
  await programar(norte, n2, 'N-02', '2026-11-27', '09:00');

  // N3 · Pendiente y vencido.
  await registrar(norte, '50020003', '69000203', 'INSPECCION', '2026-11-02', '2026-11-20');

  // N4 · Valorización observada por Coordinación.
  const n4 = await registrar(
    norte,
    '50020004',
    '69000204',
    'PREVENTIVO',
    '2026-11-11',
    '2026-12-01',
  );
  await prevalorizar(norte, n4);
  await programar(norte, n4, 'N-01', '2026-11-26', '08:00');
  await ejecutar(norte, n4, horaLima('2026-11-26T08:10'), horaLima('2026-11-26T13:40'));
  const vn4 = await post<{ id: number }>(norte, `/servicios/${n4}/valorizacion/nueva-version`);
  await post(norte, `/valorizaciones/${vn4.id}/enviar-validacion`);
  await post(coordinacion, `/valorizaciones/${vn4.id}/observar`, {
    comentario: 'Falta adjuntar el acta de hermeticidad antes de validar.',
  });

  // N5 · Rotación programada la próxima semana.
  const n5 = await registrar(norte, '50020005', '69000205', 'ROTACION', '2026-11-20', '2026-12-18');
  await prevalorizar(norte, n5, true, false);
  await programar(norte, n5, 'N-02', '2026-12-01', '08:30');

  console.log('Servicios de Sur…');
  const s1 = await registrar(sur, '50030001', '69000301', 'PREVENTIVO', '2026-11-18', '2026-12-08');
  await prevalorizar(sur, s1);
  await programar(sur, s1, 'S-01', '2026-11-28', '09:00');
  const s2 = await registrar(sur, '50030002', '69000302', 'CORRECTIVO', '2026-11-12', '2026-12-10');
  await post(sur, `/servicios/${s2}/cancelar`, {
    motivoId: await motivo('MOTIVO_CANCELACION', 'CLIENTE'),
    comentario: 'El cliente cerró temporalmente el local.',
  });
  await registrar(sur, '50030003', '69000303', 'INSPECCION', '2026-11-25', '2026-12-10');

  console.log('Notificaciones…');
  for (const proceso of ['plazos-12h', 'adicionales-pendientes', 'fechas-limite']) {
    await post(admin, `/notificaciones/ejecutar/${proceso}`);
  }
  await post(admin, '/notificaciones/prueba', { correo: 'coordinacion.demo@ejemplo.pe' }).catch(
    () => undefined,
  );

  console.log('Datos demo cargados.');
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
