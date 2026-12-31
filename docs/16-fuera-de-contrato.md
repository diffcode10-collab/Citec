# Trabajo fuera del contrato (para la adenda)

Registro de lo que se desarrolla en la Fase 1 y **no está en el contrato DC-CONT-2026-CITEC-01**. Al cerrar la Fase 1 se presenta a CITEC como adenda. En las fases siguientes estas funciones se cobran, pero no se vuelven a desarrollar porque ya están hechas.

El comparativo completo del contrato frente a los 99 requerimientos, con la fase a la que corresponde cada uno, está en [17-comparativo-contrato-fase-1.md](17-comparativo-contrato-fase-1.md).

Reglas:

- Cada requerimiento fuera del contrato lo dice en su descripción del backlog (`.diffcode/backlog.json`) y aparece en este registro con su origen y la razón.
- El alcance del contrato está en [02-alcance-y-alineamiento-contractual.md](02-alcance-y-alineamiento-contractual.md): módulos M1 a M7 (cláusula 2). Las Fases 2 a 4 están excluidas (cláusulas 2.3 y 3.3).
- La clasificación de las secciones 2 y 3 es preliminar: la confirma el jefe de proyecto antes de armar la adenda.

## 1. Planificador de CITEC (17/12/2026)

Origen: el planificador en Excel que CITEC usa para su rutina semanal (versión del 18/11/2026). No se carga su historial de servicios: Gerencia quiere el sistema sin datos históricos. Sí se cargan los datos que sirven para registrar servicios nuevos (instalaciones, tanques, cuadrillas, catálogos).

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-063 Kit de materiales por actividad y capacidad | M3 propone partidas según los tanques; proponer materiales es una ampliación de M3 y M7 |
| REQ-064 Plan de acción y escalamiento de reprogramaciones | El escalamiento es de la Fase 2 (programación) |
| REQ-065 Capacidad de cuadrillas y carga semanal | Programación de la Fase 2; el acuerdo del 26/11 no incluyó la capacidad |
| REQ-066 Indicadores de cumplimiento en el panel de inicio | Usa la programación de la Fase 2; no está en los reportes de M7 |
| REQ-067 Stock de materiales por base | Gestión de almacén, excluida del contrato |
| REQ-068 Acta de liquidación y control de Solgas | «Control Solgas» (AFI, Solped, orden de compra, HES) es de la Fase 4 |

Estado al 17/12/2026: los seis están implementados en `dev` (PR #30 a #35, con las correcciones de la revisión en los PR #36 a #39) y desplegados en `test` el 17/12/2026. El detalle de cada uno está en [13-estado-de-avance.md](13-estado-de-avance.md).

Datos cargados en `test` desde el planificador (trabajo de DIFFCODE, ver la sección 3): instalaciones y tanques, cuadrillas, motivos de reprogramación, tipos de documento, 115 partidas del tarifario y 546 materiales del kardex. Después del despliegue: el plan de acción de los 14 motivos de reprogramación, 127 filas de kits y 361 conteos de stock.

### Base B2B de Solgas (21/12/2026)

Origen: el Excel «Base de datos B2B» de Solgas, hoja «Consultas unitarias», que CITEC consulta por número de instalación. Pedido de Gerencia del 21/12/2026.

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-073 Datos de Solgas por instalación en el resumen del servicio | El contrato cubre el maestro de instalaciones de CITEC; integrar la base de Solgas (ficha SAP, dirección de Osinergmin, tanques según SAP) es una fuente de datos nueva |

La carga de la base en `test` es trabajo de DIFFCODE (ver la sección 3).

### Pedidos de Gerencia del 22/12/2026

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-083 Módulo de vehículos: documentos, odómetro y mantenimiento | El contrato no incluye gestión de flota; antes el sistema solo guardaba la placa de la cuadrilla. Implementado en `dev` el 22/12/2026 |

Del mismo pedido quedan por clasificar (sección 3): REQ-077 (historial de otros adicionales por actividad) y REQ-080 (turnos por día y cuadrilla distinta por día). El resto (REQ-074 a 076, 078, 079, 081, 082 y 084 a 086) se trata como ajustes sobre lo ya construido.

### Módulos nuevos del pedido del 23/12/2026

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-096 Permisos de módulos por rol | El contrato define roles fijos; no incluye configurar qué rol ve cada módulo. Implementado en `dev` el 23/12/2026 |
| REQ-097 Módulo Administrativo (control de cobro por servicio) | El contrato llega hasta la valorización; el seguimiento de facturación, detracción y pago no está en el alcance. Implementado en `dev` el 23/12/2026 |
| REQ-098 Módulo Gastos (rendición de viáticos y gastos) | El contrato registra el gasto del servicio para valorizarlo; no incluye depósitos, sustentos ni saldos con el trabajador. Implementado en `dev` el 23/12/2026 |
| REQ-139 y REQ-140 Gastos asociados a un servicio, eliminar gastos y gastos previstos | Amplían el módulo Gastos (REQ-098), que ya va a la adenda. Implementado en `dev` el 29/12/2026 |

El módulo «Acta de liquidación», del mismo pedido, también va aquí cuando se desarrolle.

### Acta de liquidación según los expedientes reales (pedido del 31/12/2026)

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-149 Rotación con dos tanques, sustento económico, nota al pie, más tipos de anexo, OT automática y expedientes grandes | Amplía el módulo Acta de liquidación (REQ-099), que ya va a la adenda. Implementado en `dev` el 31/12/2026 |
| REQ-153 Informe largo de 13 secciones, con accesorios en redes y equipos de la instalación | Amplía el mismo módulo. Desarrollado el 31/12/2026 |
| REQ-154 Avisos antes de generar el acta | Amplía el mismo módulo. Desarrollado el 31/12/2026 |

### Gráficos del panel (pedido del 24/12/2026)

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-109 Gráficos de gestión del mes en el inicio | Amplía los indicadores de cumplimiento (REQ-066), que ya van a la adenda, con los gráficos del Planificador del cliente. Implementado en `dev` el 24/12/2026 |

### Mejoras de acceso (pedido del 29/12/2026)

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-128 Contraseña temporal por correo, historial de ingresos y sesiones abiertas | Amplía el inicio de sesión (REQ-004) ya entregado. Los límites y controles del servidor son mejoras de seguridad |

### Observaciones de CITEC (pedido del 31/12/2026)

| Requerimiento | Por qué está fuera del contrato |
|---|---|
| REQ-147 Servicios contratados y grúa por contratar | Amplía la ficha de prevalorización (REQ-009 y siguientes) y el requerimiento de materiales con los tipos de contratación, el margen por línea, la marca de grúa contratada y la campana de avisos |
| REQ-148 Informe de campo | La app de la Fase 3 era solo para el líder y marcaba partidas; ahora toda la cuadrilla llena el informe con fotos descritas, trabajos agregados y reemplazos, y llega al acta |
| REQ-150 Dictado y aviso de foto borrosa | No estaban en la propuesta de la app. El dictado usa el reconocimiento de voz del teléfono, sin costo por uso |
| REQ-151 OK del analista para cerrar | En la propuesta el líder cerraba el servicio por su cuenta. Agrega el envío del informe, la respuesta del analista, el OK dado sin señal y sus avisos |
| REQ-152 Reporte de personal | M7 contempla reportes en Excel de los servicios, no el seguimiento de las horas y la ocupación de cada persona ni de lo que registra cada usuario |
| REQ-158 OK del analista por cada día | Cambia el OK único de REQ-151: un envío y una respuesta por día de trabajo, con el avance por día en la web |
| REQ-159 Historial en la app de campo | La propuesta de la app mostraba lo programado, no lo ya realizado. Agrega la consulta y la búsqueda de todo lo trabajado |
| REQ-157 Plantilla de Excel para cargar ingresos de almacén | Amplía los movimientos de almacén (REQ-116), que ya van a la adenda. Desarrollado el 31/12/2026 |

## 2. Funciones de la Fase 2 acordadas el 26/11/2026

CITEC y DIFFCODE acordaron incluirlas en la Fase 1, pero falta dejarlo por escrito (cláusula 19.4). Si no se firma un intercambio sin costo, van a la adenda.

| Función | Requerimientos |
|---|---|
| Gantt de seguimiento por base, con semáforo | REQ-023, REQ-024 |
| Cuadrillas y personal, asignación servicio → cuadrilla | REQ-007, REQ-022, REQ-059 |
| Proyectado frente a real | REQ-036 |
| Nota diaria para WhatsApp | REQ-025 |
| Formatos de programación semanal y diaria | REQ-041 |
| Requerimiento de materiales | REQ-030, REQ-060 |

## 3. Por clasificar

**Módulo Acta de liquidación (REQ-099, pedido del 23/12/2026, implementado en `dev` el 23/12/2026):** función nueva, va a la adenda. Arma el expediente completo para Solgas (carátula, cotización, informe técnico con fotos, anexos escaneados y legajo) con vista previa, biblioteca de firmantes con firma escaneada, accesorios del tanque y exportación a Word. El contrato solo cubre el acta simple de REQ-068.

Del pedido del 23/12/2026 (REQ-090 a REQ-095, implementados en `dev` el 23/12/2026): candidatos a función nueva son la vista previa con firmas editables (REQ-090), los documentos adjuntos del vehículo (REQ-092, amplía REQ-083, que ya va a la adenda), la carga masiva y la eliminación de registros sin uso (REQ-094) y el reporte de servicios pendientes (REQ-095). El resto son ajustes de texto y de pantalla. Los módulos «Administrativo», «Gastos» y «Acta de liquidación» del mismo pedido son funciones nuevas: se registran en el backlog y se clasifican cuando CITEC envíe su material.

El contrato incluye 2 rondas de ajustes en las pruebas con usuarios. Hay que separar qué cambios de la reunión del 28/11 (REQ-042 a REQ-060) son ajustes y cuáles son funciones nuevas. Candidatos a función nueva: REQ-050 (importación del Excel de asignados), REQ-052 (módulo Operaciones), REQ-056 (Homologación con rol SOMA), REQ-057 (programación por días) y REQ-058 (registro diario de ejecución).

También se puede considerar la carga y depuración de datos que hizo DIFFCODE: el levantamiento de actividades 2026 (REQ-061) y los datos del planificador.

Del pedido del 22/12/2026: REQ-077 es una función nueva de apoyo al analista, REQ-080 amplía la programación por días (REQ-057) con turnos y cuadrilla por día, y REQ-087 cambia cómo se arma la cuadrilla al programar (personal de cualquier base, cuadrilla armada por servicio y vehículo por programación; implementado en `dev` el 22/12/2026). REQ-088 cambia la gráfica de avance del panel (REQ-066, que ya va a la adenda) por una curva S por día y por mes. REQ-089 amplía el Gantt (REQ-036) para el seguimiento: ficha, información, todas las bases, todos los estados, rango y vencidos. La clasificación de estos cinco es una propuesta de DIFFCODE, pendiente de confirmar.
