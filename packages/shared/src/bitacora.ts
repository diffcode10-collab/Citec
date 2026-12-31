/**
 * Nombres visibles de lo que guarda la bitácora. Los usan la pantalla de Bitácora y el reporte de
 * personal (REQ-152).
 */

/** Entidades que registra la API, con su nombre visible. El orden es el del filtro. */
export const NOMBRE_ENTIDAD_BITACORA: Record<string, string> = {
  Servicio: 'Servicio',
  VersionValorizacion: 'Versión de valorización',
  Adicional: 'Adicional',
  Archivo: 'Archivo',
  Instalacion: 'Instalación',
  Tanque: 'Tanque',
  Persona: 'Persona',
  Cuadrilla: 'Cuadrilla',
  ActividadPrincipal: 'Actividad principal',
  ActividadPartida: 'Partida de una actividad',
  Partida: 'Partida del tarifario',
  Material: 'Material',
  KitMaterial: 'Kit de materiales',
  ConteoStock: 'Conteo de stock',
  StockMinimo: 'Stock mínimo',
  CatalogoItem: 'Valor de catálogo',
  PermisoModulo: 'Permiso de módulo',
  RendicionGasto: 'Rendición de gasto',
  GastoDia: 'Gasto del registro diario',
  PlantillaInforme: 'Plantilla de informe',
  CondicionHoraria: 'Condición horaria',
  Parametro: 'Parámetro',
  TipoCambio: 'Tipo de cambio',
  Base: 'Base',
  Usuario: 'Usuario',
  ServicioDia: 'Día de un servicio',
  Vehiculo: 'Vehículo',
  LoteImportacion: 'Importación de asignados',
  ExpedienteActa: 'Acta de liquidación',
  Firmante: 'Firmante del acta',
  ReporteCampo: 'Reporte de la app de campo',
  ContactoCliente: 'Contacto del cliente',
  RequisitoHomologacion: 'Requisito de homologación',
  InstalacionSolgas: 'Datos de Solgas de una instalación',
  VencimientoInstalacion: 'Vencimiento de una instalación',
  ConfiguracionCorreo: 'Configuración del correo',
  AvisoCorreo: 'Aviso por correo',
  MovimientoStock: 'Movimiento de stock',
  PerfilManoObra: 'Perfil de mano de obra',
};

/** Acciones que registra la API (bitácora e historial de servicios), con su nombre visible. */
const NOMBRE_ACCION_BITACORA: Record<string, string> = {
  CREAR: 'Creación',
  CREACION: 'Creación',
  EDITAR: 'Edición',
  EDICION: 'Edición',
  ACTIVAR: 'Activación',
  INACTIVAR: 'Inactivación',
  ANULAR: 'Anulación',
  ANULACION: 'Anulación',
  ELIMINAR: 'Eliminación',
  REACTIVAR: 'Reactivación',
  CANCELAR: 'Cancelación',
  CANCELACION: 'Cancelación',
  CAMBIO_ESTADO: 'Cambio de estado',
  PROGRAMACION: 'Programación',
  DESPROGRAMACION: 'Desprogramación',
  REPROGRAMACION: 'Reprogramación',
  REASIGNACION: 'Reasignación',
  INICIAR: 'Inicio de ejecución',
  CULMINAR: 'Culminación',
  CULMINACION: 'Culminación',
  AUTORIZAR: 'Autorización',
  RECHAZAR: 'Rechazo',
  CERRAR_PRELIMINAR: 'Cierre de la prevalorización',
  ENVIAR_VALIDACION: 'Envío a validación',
  VALIDAR: 'Validación',
  OBSERVAR: 'Observación',
  VALORIZADO: 'Valorización registrada',
  LINEA_AGREGADA: 'Línea agregada',
  LINEA_EDITADA: 'Línea editada',
  LINEA_QUITADA: 'Línea quitada',
  LINEA_REALIZADA: 'Línea marcada como realizada',
  MONTO_FINAL: 'Monto final',
  MONTO_PRESENTADO: 'Monto presentado',
  MONTO_APROBADO: 'Monto aprobado',
  CONTROL_SOLGAS: 'Datos de Solgas',
  SUGERENCIAS_GENERADAS: 'Sugerencias generadas',
  SUGERENCIAS_RESUELTAS: 'Sugerencias resueltas',
  SUGERENCIAS_MATERIALES_GENERADAS: 'Materiales del kit sugeridos',
  SUGERENCIAS_MATERIALES_RESUELTAS: 'Materiales del kit resueltos',
  CAMBIO_PRECIO: 'Cambio de precio',
  CAMBIO_TARIFA: 'Cambio de tarifa',
  CORREGIR_PRECIO: 'Corrección de precio',
  CORREGIR_TARIFA: 'Corrección de tarifa',
  BLOQUEO: 'Bloqueo de la cuenta',
  CAMBIO_CLAVE: 'Cambio de contraseña',
  PERMISO: 'Cambio de permiso',
  CONTROL_ADMINISTRATIVO: 'Control administrativo',
  RESTABLECER_CLAVE: 'Contraseña restablecida',
  RECUPERACION: 'Contraseña temporal enviada',
  CLAVE_TEMPORAL: 'Ingreso con contraseña temporal',
  CERRAR_SESIONES: 'Cierre de sesiones',
  APLICAR_PLANTILLA: 'Plantilla aplicada',
  MARCAR_SIN_ELEMENTO: 'Elementos marcados como ausentes',
  REEMPLAZAR_FOTO: 'Foto reemplazada',
  GENERAR: 'Documento generado',
  FIRMA: 'Firma actualizada',
  DESCARTAR: 'Descarte',
  ATENDER: 'Atención',
  CERRAR_DIA: 'Cierre del día',
  NO_EJECUTADO: 'Día cerrado sin ejecutar',
  AGREGAR_DIA: 'Día agregado',
  ADJUNTAR_DOCUMENTO: 'Documento adjuntado',
  REQUISITO_ESTADO: 'Cambio de estado del requisito',
  SUSTENTO: 'Sustento adjuntado',
  HOMOLOGACION_ESTADO: 'Cambio de estado de la homologación',
  HOMOLOGACION_COMENTARIO: 'Comentario de la homologación',
  IMPORTACION: 'Importación',
  IMPORTAR: 'Importación',
  REVISAR_IMPORTACION: 'Revisión de lo importado',
  EDITAR_FIRMAS: 'Edición de las firmas',
  REGISTRO_DIARIO_INCORPORADO: 'Registro diario incorporado',
  ODOMETRO: 'Lectura del odómetro',
  MANTENIMIENTO: 'Mantenimiento',
  RETIRAR: 'Retiro',
  CONFIRMAR_BASE: 'Base confirmada',
  PERSONAL: 'Cambio de personal',
  ENVIAR_INFORME: 'Envío del informe de campo',
  VALIDAR_INTERNAMENTE: 'OK del analista dado sin señal',
  APROBAR_INFORME: 'OK al informe de campo',
  DEVOLVER_INFORME: 'Informe de campo devuelto',
};

/**
 * Respaldo para un nombre sin traducción: separa «PascalCase» y «SNAKE_CASE» en palabras
 * («VersionValorizacion» → «Version valorizacion», «CERRAR_PRELIMINAR» → «Cerrar preliminar»).
 */
export function textoLegible(crudo: string): string {
  const texto = crudo
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLocaleLowerCase('es-PE');
  return texto ? texto.charAt(0).toLocaleUpperCase('es-PE') + texto.slice(1) : crudo;
}

export function nombreEntidad(entidad: string): string {
  return NOMBRE_ENTIDAD_BITACORA[entidad] ?? textoLegible(entidad);
}

export function nombreAccion(accion: string): string {
  return NOMBRE_ACCION_BITACORA[accion] ?? textoLegible(accion);
}
