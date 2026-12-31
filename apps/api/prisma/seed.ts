/**
 * Datos iniciales: bases, usuario administrador, catálogos, parámetros y actividades.
 * Es idempotente (se puede ejecutar varias veces). No carga tarifas ni datos del cliente:
 * esos se registran o importan desde el sistema.
 *
 * Uso: `pnpm --filter @citec/api db:seed`
 */
import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { existsSync } from 'node:fs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  CategoriaMotivo,
  Rol,
  TipoCatalogo,
  TipoParametro,
} from '../src/generated/prisma/enums.js';

if (!process.env.DATABASE_URL && existsSync('../../.env')) process.loadEnvFile('../../.env');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const catalogos: Record<TipoCatalogo, [codigo: string, nombre: string][]> = {
  CODIGO_SERVICIO: [
    ['MPV', 'Mantenimiento preventivo'],
    ['MCP', 'Mantenimiento correctivo programado'],
    ['MCE', 'Mantenimiento correctivo de emergencia'],
    ['INS', 'Inspección'],
    ['CVL', 'Cambio de válvulas'],
    ['RCT', 'Recertificación'],
    ['RCI', 'Recertificación con inspección'],
    ['ROT', 'Rotación'],
    ['IAS', 'Inyecto asistido'],
    ['OTS', 'Otros'],
  ],
  ACTIVO_ACTA: [
    ['INT', 'Instalación'],
    ['TNQ', 'Tanque'],
    ['MRE', 'MRE'],
  ],
  TIPO_INSTALACION: [
    ['DC', 'Doméstico comercial'],
    ['SI', 'Servicio industrial'],
    ['CA', 'Canalizado'],
  ],
  TIPO_TANQUE: [
    ['NIVEL', 'A nivel'],
    ['ELEVADO', 'Elevado'],
    ['SOTERRADO', 'Soterrado'],
  ],
  CARGO_PERSONAL: [
    ['LIDER', 'Líder de cuadrilla'],
    ['TECNICO', 'Técnico'],
    ['AYUDANTE', 'Ayudante'],
    ['ING_SEGURIDAD', 'Ingeniero de seguridad'],
    ['CONDUCTOR', 'Conductor'],
  ],
  FAMILIA_MATERIAL: [
    ['VALVULAS', 'Válvulas'],
    ['TANQUES', 'Tanques'],
    ['MANGUERAS', 'Mangueras'],
    ['MANOMETROS', 'Manómetros'],
    ['ACCESORIOS', 'Accesorios'],
    ['PINTURA', 'Pintura y consumibles'],
  ],
  TIPO_OTRO: [
    ['GRUA', 'Grúa y maniobras'],
    ['ANDAMIO', 'Andamio'],
    ['OBRA_CIVIL', 'Obra civil'],
    ['PERMISO', 'Permisos y trámites'],
    ['OTRO', 'Otro'],
  ],
  TIPO_DOCUMENTO: [
    ['OS_CLIENTE', 'Orden de servicio del cliente'],
    ['PRESUPUESTO', 'Presupuesto'],
    ['INFORME_TECNICO', 'Informe técnico'],
    ['MEMORIA_FOTOGRAFICA', 'Memoria fotográfica'],
    ['ACTA_ENTREGA', 'Acta de entrega operativa'],
    ['ACTA_HERMETICIDAD', 'Acta de hermeticidad'],
    ['GUIA_REMISION', 'Guía de remisión'],
    ['PANTALLA_OSINERGMIN', 'Pantalla Osinergmin'],
    ['AUTORIZACION_CLIENTE', 'Autorización del cliente'],
    ['COTIZACION_PROVEEDOR', 'Cotización de proveedor'],
    ['OTRO', 'Otro documento'],
  ],
  MOTIVO_REPROGRAMACION: [
    ['CLIENTE', 'A pedido del cliente'],
    ['ACCESO', 'Sin acceso a la instalación'],
    ['CLIMA', 'Condiciones climáticas'],
    ['RECURSOS', 'Falta de personal o unidad'],
    ['MATERIALES', 'Falta de materiales'],
    ['PRIORIDAD', 'Cambio de prioridad'],
  ],
  MOTIVO_CANCELACION: [
    ['CLIENTE', 'Cancelado por el cliente'],
    ['DUPLICADO', 'Servicio duplicado'],
    ['NO_APLICA', 'Ya no aplica'],
  ],
  MOTIVO_REASIGNACION: [
    ['CARGA', 'Balance de carga entre cuadrillas'],
    ['AUSENCIA', 'Ausencia de personal'],
    ['UBICACION', 'Cercanía a la instalación'],
  ],
  MOTIVO_ANULACION: [
    ['ERROR_REGISTRO', 'Error de registro'],
    ['DUPLICADO', 'Registro duplicado'],
  ],
  MOTIVO_ADICIONAL: [
    ['HALLAZGO', 'Hallazgo en campo'],
    ['CLIENTE', 'Solicitud del cliente'],
    ['SEGURIDAD', 'Condición de seguridad'],
  ],
  MOTIVO_DIFERENCIA: [
    ['ADICIONAL', 'Adicionales ejecutados'],
    ['NO_EJECUTADO', 'Partidas no ejecutadas'],
    ['CANTIDAD', 'Ajuste de cantidades'],
    ['OBSERVACION_CLIENTE', 'Observación del cliente'],
  ],
  MOTIVO_OBSERVACION: [
    ['CLIENTE', 'Observado por el cliente'],
    ['COORDINACION', 'Observado por Coordinación'],
  ], // Se alimentan solos con la importación del Excel de asignados (REQ-050). Los servicios de
  // Solgas conocidos se cargan abajo, después de las actividades, porque se mapean a ellas.
  SERVICIO_SOLGAS: [],
  ALCANCE: [],
  RUBRO: [],
  CLASIFICACION: [],
  // Listas del módulo Administrativo (REQ-097): las mismas que carga la migración.
  STATUS_ACTA: [
    ['PENDIENTE', 'Pendiente'],
    ['OBSERVADO', 'Observado'],
    ['EJECUTADO', 'Ejecutado'],
    ['ENTREGADO', 'Entregado'],
    ['FIRMADO', 'Firmado'],
  ],
  ESTADO_MANTTONE: [
    ['ASIGNADO', 'Asignado'],
    ['EJECUTADO', 'Ejecutado'],
    ['APROBADO', 'Aprobado'],
    ['OBSERVADO', 'Observado'],
    ['CERTIFICADO', 'Certificado'],
  ],
  ESTADO_PAGO_MANTTONE: [
    ['PENDIENTE', 'Pendiente'],
    ['EN_PROCESO_DE_PAGO', 'En proceso de pago'],
    ['PAGADO', 'Pagado'],
    ['OBSERVADO', 'Observado'],
    ['CERTIFICADO', 'Certificado'],
    ['RECHAZADO', 'Rechazado'],
    ['POR_CONTRATOS', 'Por contratos'],
  ],
};

/** Plan de acción de los motivos de reprogramación de ejemplo (REQ-064). */
const planMotivos: [string, CategoriaMotivo, string, string, number][] = [
  [
    'CLIENTE',
    'CLIENTE_FINAL',
    'Coordinador CITEC',
    'Coordinar con el cliente una nueva fecha y confirmarla',
    3,
  ],
  [
    'ACCESO',
    'CLIENTE_FINAL',
    'Coordinador CITEC',
    'Confirmar el acceso a la instalación antes de reprogramar',
    3,
  ],
  ['CLIMA', 'EXTERNO', 'Coordinador CITEC', 'Reprogramar en cuanto mejoren las condiciones', 2],
  [
    'RECURSOS',
    'CITEC_INTERNO',
    'Coordinador CITEC',
    'Reasignar personal o unidad y reprogramar',
    2,
  ],
  ['MATERIALES', 'CITEC_INTERNO', 'Almacén CITEC', 'Reponer el material y reprogramar', 5],
  [
    'PRIORIDAD',
    'SOLGAS',
    'Ejecutivo comercial Solgas',
    'Confirmar con Solgas la nueva prioridad',
    7,
  ],
];

const parametros: [string, string, string, TipoParametro, string, string?][] = [
  [
    'FACTOR_RENTABILIDAD',
    'calculo',
    'Factor de rentabilidad',
    'NUMERO',
    '1.3',
    'Se aplica al costo de lo no contractual (1.3 = margen de 30 %)',
  ],
  ['IGV', 'calculo', 'IGV (%)', 'PORCENTAJE', '18'],
  [
    'DETRACCION',
    'calculo',
    'Detracción (%)',
    'PORCENTAJE',
    '12',
    'Sugerencia del módulo Administrativo, sobre el monto con IGV; el analista puede corregirla',
  ],
  [
    'TOLERANCIA',
    'calculo',
    'Tolerancia entre preliminar y final (%)',
    'PORCENTAJE',
    '10',
    'Al superarla, el servicio se marca para revisión',
  ],
  [
    'HORAS_VALORIZACION',
    'alertas',
    'Plazo para valorizar tras la culminación (horas)',
    'NUMERO',
    '12',
  ],
  [
    'DIAS_ALERTA_FECHA_LIMITE',
    'alertas',
    'Días de anticipación de la alerta de fecha límite',
    'LISTA_NUMEROS',
    '14,7,3,1',
  ],
  // REQ-111. La migración 20261228110000_aviso_documentos lo crea en las bases ya desplegadas.
  [
    'DIAS_AVISO_DOCUMENTOS',
    'alertas',
    'Aviso de vencimiento de documentos del personal (días)',
    'LISTA_NUMEROS',
    '30,7',
    'Días antes del vencimiento del SCTR, el examen médico o la inducción en que se avisa',
  ],
  // REQ-119. La migración 20261228160000_cierre_documentario los crea en las bases ya desplegadas.
  [
    'DIAS_CIERRE_DOCUMENTARIO',
    'alertas',
    'Plazo del cierre documentario (días)',
    'NUMERO',
    '7',
    'Días desde la culminación para completar el informe y el acta. 0 desactiva el plazo',
  ],
  [
    'DIAS_AVISO_CIERRE',
    'alertas',
    'Aviso del cierre documentario (días)',
    'LISTA_NUMEROS',
    '2',
    'Días antes de que venza el plazo en que se avisa; también se avisa al vencer',
  ],
  // REQ-120. La migración 20261228170000_alertas_de_atencion lo crea en las bases ya desplegadas.
  [
    'MINUTOS_TOLERANCIA_INICIO',
    'alertas',
    'Tolerancia para la alerta «Sin inicio» (minutos)',
    'NUMERO',
    '30',
    'Minutos después de la hora programada en que un servicio sin inicio registrado empieza a avisar',
  ],
  // REQ-121. La migración 20261228180000_vencimientos_de_instalacion lo crea en las desplegadas.
  [
    'DIAS_AVISO_INSTALACIONES',
    'alertas',
    'Aviso de vencimientos de las instalaciones (días)',
    'LISTA_NUMEROS',
    '30,7',
    'Días antes del preventivo, la recertificación o la inspección en que se avisa',
  ],
  [
    'CAPACIDAD_CUADRILLA_DIA',
    'programacion',
    'Servicios por cuadrilla por día',
    'NUMERO',
    '2',
    'Capacidad diaria de una cuadrilla que no tiene la suya. Superarla se avisa, no se bloquea',
  ],
  // REQ-065: capacidad semanal de las cuadrillas. La migración 20261217120000_capacidad_cuadrillas
  // lo crea en las bases ya desplegadas.
  [
    'DIAS_LABORABLES_SEMANA',
    'programacion',
    'Días laborables por semana',
    'NUMERO',
    '6',
    'Días de trabajo de la semana desde el lunes (6 = lunes a sábado). Con ellos se calcula la capacidad semanal de cada cuadrilla',
  ],
  // REQ-152: reporte de personal. La migración 20261231140000_reporte_de_personal los crea en las
  // bases ya desplegadas.
  [
    'HORAS_JORNADA',
    'programacion',
    'Jornada normal de una persona (horas)',
    'NUMERO',
    '8',
    'Horas de un día normal de trabajo. Con ellas y los días laborables, el reporte de personal calcula la ocupación de cada persona',
  ],
  [
    'OCUPACION_MINIMA',
    'programacion',
    'Poca asignación: ocupación menor de (%)',
    'PORCENTAJE',
    '50',
    'El reporte de personal señala con «poca asignación» a quien queda por debajo de este porcentaje de su jornada',
  ],
  // REQ-083: alertas de los vehículos. La migración 20261222140000_vehiculos los crea en las bases
  // ya desplegadas.
  [
    'VEHICULO_AVISO_KM_MANTENIMIENTO',
    'vehiculos',
    'Aviso de mantenimiento (km)',
    'NUMERO',
    '500',
    'Kilómetros antes del mantenimiento en que el vehículo empieza a avisar',
  ],
  [
    'VEHICULO_AVISO_DIAS_VENCIMIENTO',
    'vehiculos',
    'Aviso de vencimiento de documentos (días)',
    'NUMERO',
    '30',
    'Días antes del vencimiento del SOAT o de la revisión técnica en que el vehículo empieza a avisar',
  ],
  // REQ-064: escalamiento de las reprogramaciones. La migración 20261217110000_plan_de_accion
  // los crea en las bases ya desplegadas.
  // REQ-114. La migración 20261228120000_riesgo_reprogramacion lo crea en las bases ya desplegadas.
  [
    'RIESGO_REPROGRAMACIONES_DESDE',
    'programacion',
    'Marcar riesgo desde N reprogramaciones',
    'NUMERO',
    '2',
    'Reprogramaciones de una instalación, sumando todos sus servicios, desde las que se marca con riesgo de reprogramación. Un motivo repetido también la marca. 0 desactiva la marca',
  ],
  [
    'ESCALAR_SUPERVISOR_DESDE',
    'programacion',
    'Escalar al supervisor de Solgas desde la reprogramación N.º',
    'NUMERO',
    '2',
    'Con esta cantidad de reprogramaciones el servicio se escala al supervisor de Solgas y se avisa a Coordinación. 0 desactiva el escalamiento',
  ],
  [
    'ESCALAR_GERENCIA_DESDE',
    'programacion',
    'Escalar a Gerencia desde la reprogramación N.º',
    'NUMERO',
    '3',
    'Con esta cantidad de reprogramaciones el servicio se escala a Gerencia y se le avisa por correo. 0 desactiva el escalamiento',
  ],
  ['HORA_INICIO_CONTRACTUAL', 'programacion', 'Inicio del horario contractual', 'TEXTO', '07:00'],
  ['HORA_FIN_CONTRACTUAL', 'programacion', 'Fin del horario contractual', 'TEXTO', '18:00'],
  [
    'FORMATO_COTIZACION',
    'cotizacion',
    'Formato del número de cotización',
    'TEXTO',
    'CTC-{BASE}-{AAAA}-{NNN}',
    'Comodines: {BASE}, {AAAA}, {AA}, {MM}, {NNN} (correlativo)',
  ],
];

/**
 * Actividades principales: código, nombre, código de servicio y activo del acta, y si el acta
 * usa la serie del tanque. «Otros» (REQ-053) no tiene activo fijo ni ayuda memoria: el analista
 * agrega sus líneas a mano y el código de servicio llega en el código de acta.
 */
const actividades: [string, string, string, string | null, boolean][] = [
  ['PREVENTIVO', 'Mantenimiento preventivo', 'MPV', 'INT', false],
  ['CORRECTIVO', 'Mantenimiento correctivo', 'MCP', 'INT', false],
  ['INSPECCION', 'Inspección', 'INS', 'INT', false],
  ['CAMBIO_VALVULAS', 'Cambio de válvulas', 'CVL', 'TNQ', true],
  ['RECERTIFICACION', 'Recertificación / Emisiones acústicas', 'RCT', 'TNQ', true],
  ['ROTACION', 'Rotación', 'ROT', 'TNQ', true],
  ['INYECTO_ASISTIDO', 'Inyecto asistido', 'IAS', 'INT', false],
  ['OTROS', 'Otros', 'OTS', null, false],
];

/**
 * Nombres que cambiaron después de desplegar: se actualizan solo si la actividad conserva el
 * nombre anterior del seed, para no pisar un nombre que se haya editado en Maestros.
 * La migración 20261202090000_actividades_otros hace lo mismo en las bases ya desplegadas.
 */
/**
 * Servicios de Solgas conocidos (columna «Servicio» del Excel de asignados) y la actividad
 * principal a la que corresponden (REQ-050). El código es el que genera la importación (slug del
 * nombre, hasta 30 caracteres). La migración 20261203090000_importacion_asignados hace lo mismo
 * en las bases ya desplegadas.
 */
const serviciosSolgas: [codigo: string, nombre: string, actividad: string][] = [
  ['ROTACION', 'Rotación', 'ROTACION'],
  ['CAMBIO_DE_VALVULAS', 'Cambio de Válvulas', 'CAMBIO_VALVULAS'],
  ['INSPECCION', 'Inspección', 'INSPECCION'],
  ['RECERTIFICACION', 'Recertificación', 'RECERTIFICACION'],
  ['INYECTO_ASISTIDO', 'Inyecto Asistido', 'INYECTO_ASISTIDO'],
  ['MANTENIMIENTO_CORRECTIVO_PROGR', 'Mantenimiento Correctivo Programado', 'CORRECTIVO'],
  ['MANTENIMIENTO_PREVENTIVO', 'Mantenimiento Preventivo', 'PREVENTIVO'],
];

const renombres: [codigo: string, anterior: string][] = [['RECERTIFICACION', 'Recertificación']];

async function main() {
  for (const [codigo, nombre] of [
    ['CTN', 'Norte'],
    ['CTL', 'Lima'],
    ['CTS', 'Sur'],
  ] as const) {
    await prisma.base.upsert({ where: { codigo }, update: {}, create: { codigo, nombre } });
  }

  for (const [tipo, items] of Object.entries(catalogos) as [TipoCatalogo, [string, string][]][]) {
    for (const [orden, [codigo, nombre]] of items.entries()) {
      await prisma.catalogoItem.upsert({
        where: { tipo_codigo: { tipo, codigo } },
        update: {},
        create: { tipo, codigo, nombre, orden },
      });
    }
  }

  // REQ-064: plan de acción de los motivos de reprogramación de ejemplo (se ajusta en Catálogos).
  for (const [codigo, categoria, responsable, accionSugerida, plazoDias] of planMotivos) {
    const motivo = await prisma.catalogoItem.findUnique({
      where: { tipo_codigo: { tipo: 'MOTIVO_REPROGRAMACION', codigo } },
    });
    if (!motivo) continue;
    await prisma.motivoAccion.upsert({
      where: { catalogoItemId: motivo.id },
      update: {},
      create: { catalogoItemId: motivo.id, categoria, responsable, accionSugerida, plazoDias },
    });
  }

  for (const [clave, grupo, nombre, tipo, valor, descripcion] of parametros) {
    await prisma.parametro.upsert({
      where: { clave },
      update: {},
      create: { clave, grupo, nombre, tipo, valor, descripcion },
    });
  }

  for (const [codigo, nombre, recargoPorcentaje] of [
    ['NORMAL', 'Horario normal', 0],
    ['NOCTURNO', 'Nocturno', 20],
    ['DOMINGO_FERIADO', 'Domingo o feriado', 50],
  ] as const) {
    await prisma.condicionHoraria.upsert({
      where: { codigo },
      update: {},
      create: { codigo, nombre, recargoPorcentaje },
    });
  }

  for (const [codigo, nombre, tipo, costo] of [
    ['TECNICO', 'Técnico', 'DIRECTA', 0],
    ['AYUDANTE', 'Ayudante', 'DIRECTA', 0],
    ['ING_SEGURIDAD', 'Ingeniero de seguridad', 'INDIRECTA', 0],
  ] as const) {
    await prisma.perfilManoObra.upsert({
      where: { codigo },
      update: {},
      create: { codigo, nombre, tipo, costo },
    });
  }

  for (const [orden, [codigo, nombre, servicio, activo, usaSerieTanque]] of actividades.entries()) {
    const [codigoServicio, activoActa] = await Promise.all([
      prisma.catalogoItem.findUnique({
        where: { tipo_codigo: { tipo: 'CODIGO_SERVICIO', codigo: servicio } },
      }),
      activo
        ? prisma.catalogoItem.findUnique({
            where: { tipo_codigo: { tipo: 'ACTIVO_ACTA', codigo: activo } },
          })
        : null,
    ]);
    await prisma.actividadPrincipal.upsert({
      where: { codigo },
      update: {},
      create: {
        codigo,
        nombre,
        orden,
        usaSerieTanque,
        codigoServicioId: codigoServicio?.id,
        activoActaId: activoActa?.id,
      },
    });
  }
  for (const [codigo, anterior] of renombres) {
    const nombre = actividades.find(([c]) => c === codigo)![1];
    await prisma.actividadPrincipal.updateMany({
      where: { codigo, nombre: anterior },
      data: { nombre },
    });
  }

  for (const [orden, [codigo, nombre, actividadCodigo]] of serviciosSolgas.entries()) {
    const actividad = await prisma.actividadPrincipal.findUnique({
      where: { codigo: actividadCodigo },
    });
    await prisma.catalogoItem.upsert({
      where: { tipo_codigo: { tipo: 'SERVICIO_SOLGAS', codigo } },
      update: {},
      create: { tipo: 'SERVICIO_SOLGAS', codigo, nombre, orden, actividadId: actividad?.id },
    });
  }

  // Usuario administrador inicial. La clave sale de SEED_ADMIN_CLAVE y debe cambiarse al entrar.
  const claveAdmin = process.env.SEED_ADMIN_CLAVE;
  const existeAdmin = await prisma.usuario.findUnique({ where: { usuario: 'admin' } });
  if (!existeAdmin) {
    if (!claveAdmin || claveAdmin.length < 10) {
      throw new Error(
        'Define SEED_ADMIN_CLAVE (mínimo 10 caracteres) en el .env para crear el administrador',
      );
    }
    await prisma.usuario.create({
      data: {
        usuario: 'admin',
        nombre: 'Administrador',
        rol: Rol.GERENCIA,
        claveHash: await argon2.hash(claveAdmin),
        debeCambiarClave: true,
      },
    });
  }

  console.log('Datos iniciales cargados');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
