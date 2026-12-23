# Comparativo: contrato de la Fase 1 frente a lo desarrollado

Corte del 23/12/2026. Compara el alcance del contrato **DC-CONT-2026-CITEC-01** (Fase 1) con todo lo que DIFFCODE desarrolló para CITEC hasta la fecha: 99 requerimientos del backlog (REQ-001 a REQ-099).

Sirve para dos cosas:

1. Sustentar la **adenda** de lo desarrollado fuera del alcance de la Fase 1.
2. Dar al área comercial la base para cruzar lo ya construido con los requisitos de los contratos de las **Fases 2, 3 y 4**, y saber cuánto de esas fases ya está avanzado.

> La asignación de cada requerimiento a una fase es una **propuesta de DIFFCODE**. Se apoya en el contrato y en la hoja de ruta de la propuesta (sección 10), que describe las Fases 2 a 4 en un párrafo cada una. Debe contrastarse con los requisitos detallados de los nuevos contratos.

## 1. Fuentes

| Documento | Qué aporta |
|---|---|
| Contrato DC-CONT-2026-CITEC-01 | Cláusula 2 (objeto: módulos M1 a M7, historias de usuario 1 a 9), 2.3 y 3.3 (las Fases 2 a 4 quedan fuera), 12 (cambios de alcance) y 19.4 (toda modificación, por escrito y firmada) |
| Propuesta DC-PROP-2026-CITEC-01 (Anexo 1) | Sección 3 (detalle de M1 a M7), sección 8 (garantía, capacitación, dos rondas de ajustes) y sección 10 (hoja de ruta de las Fases 2 a 4) |
| Backlog del proyecto (`.diffcode/backlog.json`) | Los 99 requerimientos, con su descripción y criterios de aceptación |
| [13-estado-de-avance.md](13-estado-de-avance.md) | Qué está implementado y qué falta |
| [16-fuera-de-contrato.md](16-fuera-de-contrato.md) | Registro que se llevó durante el desarrollo de lo que no estaba en el contrato |

## 2. Resumen

| Grupo | Requerimientos | Cantidad |
|---|---|---|
| A. Dentro del contrato (M1 a M7, infraestructura y entregables) | Ver sección 4 | 35 |
| B. Ajustes sobre lo contratado (rondas de ajustes de las pruebas con usuarios) | Ver sección 5 | 17 |
| C. Fuera del contrato: corresponde a la **Fase 2** | Ver sección 6.1 | 25 |
| D. Fuera del contrato: corresponde a la **Fase 3** | Ver sección 6.2 | 4 |
| E. Fuera del contrato: corresponde a la **Fase 4** | Ver sección 6.3 | 10 |
| F. Fuera del contrato: **no figura en ninguna fase** de la hoja de ruta | Ver sección 6.4 | 8 |
| **Total** | REQ-001 a REQ-099 | **99** |

En números:

- **52 de 99** requerimientos (53 %) corresponden al contrato de la Fase 1 o a sus ajustes.
- **47 de 99** (47 %) son trabajo **fuera del alcance** de la Fase 1: 39 adelantan funciones de las Fases 2 a 4 y 8 son funciones nuevas que ninguna fase contemplaba.

El contrato de la Fase 1 costó S/ 12,780 + IGV a suma alzada por 7 semanas. Casi la mitad de lo construido no estaba en ese precio.

## 3. Estado de la Fase 1 contratada

Lo funcional del contrato (M1 a M7) está desarrollado, con pruebas automáticas, y desplegado en pruebas y en producción (23/12/2026). Para dar la Fase 1 por cerrada **al 100 % según el contrato** todavía faltan estos puntos, que no son de desarrollo de módulos:

| Pendiente | Cláusula o sección | Estado |
|---|---|---|
| Puesta en producción (Hito 3) | Propuesta, secciones 5 y 6 | **Hecha el 23/12/2026** en `soft.citecservices.com`, con los maestros cargados. Falta que CITEC cree sus usuarios, cuadrillas y personal y empiece a usarlo |
| Conformidad de los hitos 2 y 3 | Cláusula 10.3, Anexo 3 | Pendiente de acta o correo de CITEC |
| Capacitación: dos sesiones por grupo de usuarios | Propuesta, sección 8 | Pendiente |
| Manual de usuario en PDF | Propuesta, sección 8 | Existe, pero está desactualizado (no cubre lo desarrollado desde el 28/11) |
| Alertas por correo en funcionamiento | M7 | Desarrolladas. No envían porque falta que CITEC entregue el servidor de correo (SMTP) |
| Datos definitivos | Cláusula 8.2 | Cargados parcialmente con lo que CITEC entregó; quedan 4 consultas abiertas del levantamiento de actividades |
| Búsqueda de instalación por razón social en el formulario clásico (REQ-048) | Ajuste | Parcial: funciona en el alta guiada de Operaciones |

Dos diferencias de forma frente a la propuesta, acordadas con CITEC durante el desarrollo:

- La propuesta hablaba de «actividad → escenario → partidas». CITEC lo reemplazó por su **ayuda memoria** (actividad principal × capacidad del tanque × actividad secundaria), que cumple la misma función.
- El identificador del servicio es el **código de acta de Solgas** en lugar de «OT + N.° de instalación» (pedido del 28/11).

## 4. Grupo A: dentro del contrato (35)

| Módulo del contrato | Requerimientos | Qué se entregó |
|---|---|---|
| Arquitectura (propuesta, sección 4) | REQ-001, 002, 003 | Monorepo, modelo de datos con migraciones, sistema de diseño y navegación |
| M1 Maestros y configuración | REQ-008, 009, 010, 011, 012, 013, 061 | Instalaciones y tanques, actividades y partidas con tarifa vigente, catálogos y motivos, materiales por familia, parámetros, tipo de cambio diario, carga de la ayuda memoria desde Excel |
| M2 Registro de asignaciones y fechas | REQ-014, 015, 016, 050 | Registro del servicio, estados y cambios de fecha con motivo, listado de servicios, importación del Excel de asignados |
| M3 Prevalorización PRELIMINAR | REQ-017, 018, 019, 020, 021 | Motor de cálculo, ficha, bloque «Otros» (grúa y no contractuales), versión PRELIMINAR con N.° de cotización, PDF y Excel |
| M4 Realizadas y adicionales | REQ-027, 028, 029 | Culminación con reloj de 12 horas, partidas realizadas, adicionales con sustento y autorización, documentos de sustento |
| M5 Valorización final y diferencias | REQ-031, 032 | Versiones, validación por Coordinación, montos presentado y aprobado, diferencias Δ1 a Δ3, tolerancia, comparación de versiones |
| M6 Usuarios, permisos y trazabilidad | REQ-004, 005, 006 | Inicio de sesión, usuarios y roles por base, bitácora y anulación con motivo |
| M7 Reportes, alertas y sugerencia | REQ-033, 034, 035 | Alertas por correo, reportes en Excel, sugerencia de partidas por reglas |
| Infraestructura y respaldos | REQ-037, 038 | Ambientes de pruebas y producción en el VPS, respaldo diario |
| Calidad y entregables | REQ-039, 040 | Prueba automática de las 5 reglas obligatorias, manual y documentación técnica |
| Pantalla de inicio | REQ-026 | Panel de inicio. Lo contratado era la pantalla de inicio; los indicadores gerenciales que creció después se cuentan en la Fase 4 (sección 6.3) |

## 5. Grupo B: ajustes sobre lo contratado (17)

La propuesta incluye **hasta dos rondas de ajustes** en las pruebas con usuarios (sección 8). Estos requerimientos son correcciones o mejoras de pantallas que ya estaban en el contrato. DIFFCODE propone tratarlos como ajustes y **no** cobrarlos en la adenda, aunque en la práctica fueron cuatro rondas de pedidos (28/11, 17/12, 22/12 y 23/12), no dos.

| Requerimiento | Ajuste |
|---|---|
| REQ-048 | Buscar la instalación por razón social al registrar |
| REQ-051 | El código de acta identifica al servicio; se quita la OT |
| REQ-052 | Alta guiada del servicio (módulo Operaciones) |
| REQ-053 | Actividades «Otros» y Recertificación / Emisiones acústicas |
| REQ-054 | La fecha límite faltante la completa el analista |
| REQ-062 | Corregir el monto y la fecha de una tarifa o precio |
| REQ-069 | Menú lateral agrupado y desplegable |
| REQ-070 | Rediseño visual pedido por el cliente |
| REQ-071 | Formularios de costos y de servicio: alineación, búsqueda, selección múltiple |
| REQ-074 | Tanque del servicio identificado por el código de acta |
| REQ-075 | Crear un ítem nuevo desde la lista al agregar una línea |
| REQ-076 | Recomendar lo que aplica al tanque del servicio |
| REQ-078 | PDF de la prevalorización: nombre, título y firmas |
| REQ-081 | Formulario de persona: fechas y validaciones |
| REQ-082 | Bolsa de servicios: búsqueda y orden de filtros |
| REQ-085 | Revisión del diseño adaptable (celular y tablet) en todas las pantallas |
| REQ-095 | Panel, menú y reportes: ajustes de texto del 23/12 (incluye el reporte de servicios pendientes) |

REQ-069 y REQ-070 figuran en el backlog como «fuera del contrato». Se proponen aquí como ajustes porque son cambios de presentación, no funciones. Si comercial prefiere cobrarlos, pasan a la sección 6.4.

## 6. Fuera del contrato (47)

### 6.1 Grupo C: adelanto de la Fase 2 (25)

La hoja de ruta define la Fase 2 así: bolsa de servicios, programación semanal y diaria (formatos FO-OP-07 y FO-OP-08), capacidad, semáforo, reprogramación y escalamiento; contacto con el usuario y requisitos documentarios de acceso a la instalación; requerimiento de materiales; migración del planificador. Más cinco usos de IA.

| Función de la Fase 2 | Requerimientos | Qué se entregó | Avance |
|---|---|---|---|
| Programación semanal y diaria | REQ-022, 057, 080, 091 | Asignación a cuadrilla y día, programación por días dentro del plazo, turnos por día (incluso los que cruzan la medianoche), cuadrilla distinta por día | Hecho |
| Formatos FO-OP-07 y FO-OP-08 | REQ-041 | Programación semanal y diaria en PDF | Hecho |
| Cuadrillas y personal | REQ-007, 059, 087 | Maestro de cuadrillas y personal por base, armado de la cuadrilla al programar con el personal disponible (de cualquier base) | Hecho |
| Capacidad | REQ-065 | Capacidad de cuadrillas y carga semanal | Hecho |
| Semáforo | REQ-024, 055 | Semáforo y alertas de fecha límite, prioridad al programar | Hecho |
| Seguimiento (Gantt) | REQ-023, 036, 049, 089 | Gantt por base, proyectado frente a real, ficha e información desde el Gantt, todas las bases y estados, vencidos | Hecho |
| Reprogramación y escalamiento | REQ-064 | Plan de acción por motivo y escalamiento de reprogramaciones | Hecho |
| Requisitos documentarios de acceso a la instalación | REQ-056, 072, 079 | Módulo de Homologación con rol SOMA, estado por requisito, historial tipo conversación | Hecho |
| Contacto con el usuario | REQ-025, 086, 093 | Nota diaria para WhatsApp (texto para copiar), general y por servicio, con los datos de la instalación | Parcial: sin envío automático ni WhatsApp Business |
| Requerimiento de materiales | REQ-030, 060, 084 | Lista de requerimiento desde los suministros, con instalación y código de acta, descarga en PDF | Hecho |
| Migración del planificador | (carga de datos, sin REQ propio) | Instalaciones, tanques, cuadrillas, catálogos, tarifario y kardex cargados desde el planificador de CITEC. No se migró el historial de servicios por decisión de Gerencia | Hecho, salvo el historial |
| IA: lectura de asignaciones, cotizaciones de grúa, propuesta semanal, alertas y contacto con el usuario | — | Nada. La importación del Excel de asignados (REQ-050) y el historial de adicionales (REQ-077) cubren parte de la necesidad sin IA | Sin iniciar |

**Estimación:** la parte funcional de la Fase 2 (sin IA) está prácticamente completa. Queda la IA y el contacto automático con el usuario.

### 6.2 Grupo D: adelanto de la Fase 3 (4)

Fase 3 según la hoja de ruta: app móvil del líder de cuadrilla con evidencias fechadas y georreferenciadas; cierre documentario, estado ManttOne y ficha por instalación. Más cinco usos de IA.

| Función de la Fase 3 | Requerimientos | Qué se entregó | Avance |
|---|---|---|---|
| Registro de la ejecución en campo | REQ-058 | Registro diario de ejecución (lo realizado, horas, movilización, repuestos, grúa), que alimenta la valorización. Es web adaptable al celular, no una app | Parcial: sin app, sin evidencias georreferenciadas |
| Cierre documentario: informe y acta | REQ-099 | Módulo Acta de liquidación: expediente completo en PDF (carátula, cotización, informe técnico con fotos y conclusiones, anexos, legajo), firmantes con firma escaneada, exportación a Word. Las conclusiones se proponen por reglas, sin IA | Hecho (sin IA) |
| Ficha por instalación | REQ-073 | Datos de Solgas por instalación (base B2B: ficha SAP, dirección, tanques) en el resumen del servicio | Parcial |
| Apoyo al analista | REQ-077 | Historial de otros adicionales por actividad | Hecho |
| App móvil, estado ManttOne, IA de evidencias y borradores | — | Nada | Sin iniciar |

**Estimación:** avance parcial. El cierre documentario está adelantado; la app móvil, que es el núcleo de la Fase 3, no se ha iniciado.

### 6.3 Grupo E: adelanto de la Fase 4 (10)

Fase 4 según la hoja de ruta: conformidad, HES, montos presentado y aprobado, facturación y dashboard de operaciones. IA: anomalías y asistente de consulta.

| Función de la Fase 4 | Requerimientos | Qué se entregó | Avance |
|---|---|---|---|
| Conformidad y HES | REQ-068 | Acta de liquidación simple y control de Solgas: fecha de envío, AFI o gasto, Solped, orden de compra y HES, con estado de liquidación | Hecho |
| Montos presentado y aprobado | (ya en M5 del contrato) | Incluido en la Fase 1 | Hecho |
| Facturación | REQ-097 | Módulo Administrativo: control de cobro por servicio (estado del acta, factura, detracción, pago) | Hecho como control; sin integración con SUNAT |
| Dashboard de operaciones | REQ-042, 043, 044, 045, 046, 047, 066, 088 | Filtro por lote, tarjetas del día con su lista, indicadores de actas cargadas, cotizado, ejecutado y valorizado, comparativa por base, tendencia, horas por actividad, indicadores de cumplimiento, curva S del avance | Hecho |
| IA: anomalías y asistente de consulta | — | Nada | Sin iniciar |

**Estimación:** la parte funcional de la Fase 4 (sin IA ni SUNAT) está mayormente completa.

### 6.4 Grupo F: funciones nuevas que ninguna fase contemplaba (8, más la carga de datos)

| Requerimiento | Función | Por qué es nueva |
|---|---|---|
| REQ-063 | Kit de materiales por actividad y capacidad | El contrato propone partidas; proponer materiales es una ampliación |
| REQ-067 | Stock de materiales por base | Gestión de almacén: no está en el contrato ni en la hoja de ruta |
| REQ-083 | Módulo de vehículos: documentos, odómetro y mantenimiento | Gestión de flota |
| REQ-092 | Vehículos: documentos adjuntos (SOAT, revisión técnica) y validaciones | Amplía REQ-083 |
| REQ-090 | Vista previa de la prevalorización con firmas editables, ubigeo, alta de actividades secundarias | Función nueva sobre la prevalorización |
| REQ-094 | Carga masiva por Excel y eliminación de registros sin uso | Función nueva de administración de maestros |
| REQ-096 | Permisos de módulos por rol, configurables por Gerencia | El contrato define roles fijos |
| REQ-098 | Módulo Gastos: rendición de viáticos gasto por gasto | Control de dinero entregado al personal |
| — | Carga y depuración de datos hecha por DIFFCODE | Levantamiento de actividades 2026, planificador y base B2B. La cláusula 8.2 pone la entrega de la información a cargo de CITEC |

## 7. Lo que no se ha desarrollado de las Fases 2 a 4

Para que comercial no lo cuente como avanzado:

- **Toda la IA** de las tres fases: lectura de asignaciones, cotizaciones de grúa, propuesta semanal, validación de evidencias, borradores de informe y acta, anomalías, asistente de consulta, respuestas automáticas.
- **App móvil** del líder de cuadrilla con evidencias fechadas y georreferenciadas.
- **WhatsApp Business** (envío automático). Hoy la nota se copia y se pega.
- Integración con **ManttOne** y con **SUNAT**.
- Migración del **historial** de servicios del planificador (Gerencia pidió el sistema sin datos históricos).

## 8. Situación contractual y adenda

- El contrato excluye las Fases 2 a 4 (cláusulas 2.3 y 3.3) y exige que todo cambio de alcance tenga aprobación escrita (12.2) y conste firmado por ambas partes (19.4). Las coordinaciones por correo o mensajería no modifican el contrato.
- **26/11/2026:** CITEC y DIFFCODE acordaron de palabra incluir en las entregas de la Fase 1 funciones de la Fase 2: Gantt por base con cuadrillas y personal, proyectado frente a real, nota de WhatsApp y requerimiento de materiales. No se dejó por escrito.
- **17/12/2026:** DIFFCODE decidió desarrollar igualmente lo que CITEC fuera pidiendo fuera del contrato y registrarlo en [16-fuera-de-contrato.md](16-fuera-de-contrato.md), para presentarlo como adenda al cierre de la Fase 1.
- **CITEC indicó que este trabajo se formalizaría mediante una adenda.** A la fecha la adenda **no está redactada ni firmada**.
- El contrato prevé que las funciones no contratadas «se cotizan aparte o se incorporan a la fase que corresponda» (propuesta, sección 8). Eso da dos caminos, que se pueden combinar:
  1. **Adenda a la Fase 1** por lo que no pertenece a ninguna fase (grupo F).
  2. **Reconocer en los contratos de las Fases 2, 3 y 4** lo ya entregado (grupos C, D y E): se cobra dentro de esas fases y no se vuelve a desarrollar.

## 9. Cómo usar este documento con los contratos de las Fases 2, 3 y 4

1. Tomar cada requisito del contrato nuevo y buscarlo en las tablas de la sección 6.
2. Si aparece como «Hecho», ya está entregado, en pruebas y en producción: se cobra, no se desarrolla.
3. Si aparece como «Parcial», la columna «Qué se entregó» dice hasta dónde llega.
4. Lo que no aparezca, y todo lo de la sección 7, es trabajo por hacer.
5. Revisar las funciones del grupo F: si el contrato nuevo no las incluye, van a la adenda de la Fase 1.

## 10. Advertencias

- La clasificación por fase es una **propuesta de DIFFCODE** hecha con la hoja de ruta resumida. Puede cambiar al leer los requisitos detallados de los nuevos contratos.
- «Hecho» significa desarrollado, con pruebas automáticas y desplegado en pruebas y en producción. Los pedidos del 22/12 y del 23/12 (REQ-074 a REQ-099) **todavía no fueron revisados por los usuarios de CITEC**.
- Este documento no asigna precio ni horas a lo desarrollado fuera del contrato: eso lo define el área comercial.
