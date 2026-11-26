# Consultas e información pendiente para CITEC

**Proyecto:** Sistema de Control Económico y Operativo de Servicios, Fase 1 (contrato DC-CONT-2026-CITEC-01)
**Para:** Fernando Romero (Gerencia) y Cinthia Cadenillas (Coordinación de Operaciones)
**De:** DIFFCODE S.A.C.
**Fecha:** 26/11/2026

Para avanzar con el diseño necesitamos: (1) la información de la sección 2 y (2) las respuestas a las preguntas de la sección 3. Casi todas se responden marcando una opción ( ☐ → ☒ ) o completando un dato corto. Cada punto indica **de qué documento sale**, para que puedan revisar el origen.

---

## 1. Documentos de referencia y siglas usadas

### 1.1 Documentos citados

| Código | Documento | Quién lo emitió |
|---|---|---|
| **[CT-DC]** | Contrato DC-CONT-2026-CITEC-01 (CITEC – DIFFCODE), con sus anexos: Propuesta, Gantt y acta de conformidad | DIFFCODE / CITEC |
| **[PROP]** | Propuesta Técnica y Económica DC-PROP-2026-CITEC-01 (Anexo 1 del contrato) | DIFFCODE |
| **[INF]** | «Informe de Implementación de Software + IA para los Procesos Operativos», Rev. 4 (20/11/2026) | CITEC (Coordinación de Operaciones) |
| **[C351]** | Contrato N.° 351 Solgas – CITEC y sus anexos (Anexo 2: tarifas) | Solgas / CITEC |
| **[XLS-OP]** | Excel «PROYECTO OPERACIONES CITEC.xlsx», hoja PROYECTO (ficha de control operativo, notas y mockups) | CITEC |
| **[XLS-ACT]** | Excel «ACTIVIDADES CITEC.xlsx» (77 actas valorizadas, por actividad y capacidad) | CITEC |
| **[XLS-PART]** | Excel «Partidas_Listado Mantenimiento revisado.xlsx» (hojas MANTENIMIENTO y PROYECTOS) | CITEC |
| **[VID]** | Video de la reunión con Gerencia (citec.mp4); se indica el minuto | Reunión CITEC – DIFFCODE |
| **[AUD n]** | Notas de voz de Coordinación, «AUDIO n.ogg» | CITEC |
| **[GANTT-R2]** | Cronograma Rev. 2, repriorizado (preparado por DIFFCODE después de la reunión) | DIFFCODE |

### 1.2 Siglas y términos

| Sigla / término | Significado | Origen |
|---|---|---|
| **R1, R2, R3** | **Versiones de entrega** que propone DIFFCODE para entregar la Fase 1 por partes. **R1 «Operaciones»:** asignaciones, códigos de acta, prevalorización y Gantt de seguimiento (para uso piloto). **R2 «Ejecución y valorización final»:** realizadas, adicionales, requerimiento de materiales, valorización final y diferencias. **R3 «Control y reportes»:** reportes, alertas, permisos por base y sugerencia de partidas. No están en el contrato: son una forma de ordenar las entregas según la prioridad que pidió Gerencia. | [GANTT-R2] (propuesta DIFFCODE) |
| **Fase 1, 2, 3, 4** | Etapas del proyecto completo. La Fase 1 (control económico) es la contratada. La Fase 2 es la programación; la Fase 3, la app móvil; la Fase 4, la facturación y el dashboard. | [INF] sección 14 · [PROP] sección 10 · [CT-DC] cláusula 2.3 |
| **M1 … M7** | Módulos de la Fase 1: M1 maestros · M2 asignaciones y fechas · M3 prevalorización y «Otros» · M4 realizadas y adicionales · M5 valorización final y diferencias · M6 usuarios, permisos y bitácora · M7 reportes, alertas y sugerencia de partidas | [CT-DC] cláusula 2.1 · [PROP] sección 3 |
| **HU 1 … HU 9** | Historias de usuario de la Fase 1, con sus criterios de aceptación | [INF] sección 14.1 |
| **Reglas 1 a 5** | Reglas obligatorias: (1) nada sin prevalorización; (2) adicional con sustento y autorización; (3) valorización en 12 h; (4) Coordinación valida el FINAL; (5) diferencias justificadas | [INF] sección 13 · [PROP] sección 2 |
| **PRELIMINAR / FINAL** | Estados de la valorización: monto estimado antes de ejecutar / monto validado por Coordinación al cerrar | [INF] sección 11 |
| **Δ1, Δ2, Δ3** | Diferencias: Δ1 = final − preliminar · Δ2 = presentado − final · Δ3 = aprobado − presentado | [INF] sección 11.1 · [PROP] M5 |
| **Otros** | Servicios fuera del contrato con Solgas (grúa, embalaje, traslado, andamio, obra civil, permisos…) | [INF] sección 11.4 · [AUD 1] |
| **E1, E2, E3** | **Escenarios propuestos** por actividad (por ejemplo, Preventivo E1 «mantenimiento estándar», E2 «con señalización», E3 «resane post inspección»). Los propuso la Coordinación y **deben ser validados por la Jefatura de Mantenimiento**. | [INF] sección 8.1, tabla «Matriz maestra» |
| **Códigos de servicio del acta:** MPV, MCP, MCE, INS, CVL, RCT, RCI, ROT, IAS, OTS | Parte del código de acta que identifica el tipo de servicio | Comentario en la celda «Codificación de acta» (AJ10) de [XLS-OP] · columna «codigo_acta» de la hoja oculta «ACTIVIDADES (2)» de [XLS-ACT] |
| **Activo del acta:** INT, TNQ, MRE | Parte del código de acta que identifica sobre qué se trabaja (instalación, tanque, ¿?) | Igual que la fila anterior |
| **Base del acta:** CTL, CTN, CTS | Lima, Norte, Sur | Igual que la fila anterior |
| **DC, SI, CA** | Tipo de instalación: Doméstico Comercial, Servicio Industrial, Canalizado | Nota junto al panel de control en [XLS-OP] · [VID] min 06:33 |
| **CTC-CT1-AAAA-NNN** | Formato de N.° de cotización de CITEC (ejemplo citado: CTC-CT1-2026-466) | [INF] secciones 10.3 y 16 · [VID] min 08:12–09:15 |
| **FO-OP-07 / FO-OP-08** | Formatos de programación semanal y diaria | [INF] secciones 7.3 y 10 |
| **HES, AFI, Solped, OC** | Documentos de Solgas para el pago: hoja de entrada de servicio, código de gasto, solicitud de pedido, orden de compra | [XLS-OP] bloque «Control Solgas» · [INF] glosario |
| **Hito 1, 2, 3** | Pagos del contrato: 50 % a la firma · 30 % con el sistema en pruebas · 20 % en producción | [CT-DC] cláusula 6.2 |
| **Tolerancia del 10 %** | Margen de error aceptado entre lo estimado y lo real (no es margen de utilidad) | [INF] sección 6.1 · confirmado en [AUD 6] |

---

## 2. Información pendiente de CITEC

Esta información la pide el contrato ([CT-DC] cláusula 8.2 y [PROP] sección 9) y la menciona Coordinación en [AUD 8]. Para cada punto indicamos el formato que más nos ayuda. **Un Excel simple con esas columnas es suficiente.**

| N.° | Información | Formato sugerido (columnas) | Para qué la usamos | Entrega |
|---|---|---|---|---|
| **I-1** | **Archivo «Prevalorizaciones_Cambio_Valvulas_REAL.xlsx».** La ficha de [XLS-OP] toma sus precios y referencias de este libro (hojas SUMINISTROS, REF_CAMBIO_VALVULAS, SERIES_TANQUES, CONFIG, LISTAS, ANALISIS_GRUA y PV_01 a PV_30), pero no nos llegó. | El archivo tal como está | Replicar la lógica real de la ficha: costos de compra, factor, grúa, series de tanques y parámetros | ☐ Lo antes posible |
| **I-2** | **Escenarios por actividad**, validados por la Jefatura de Mantenimiento | Actividad · Escenario (nombre) · Partidas que incluye · ¿Obligatoria? (Sí/No) · Cantidad sugerida por tanque | El selector actividad → escenario → partidas (R1) | Fecha: ____ |
| **I-3** | **Catálogo de materiales (suministros)** agrupado por familia: válvulas de todas las medidas, tanques, mangueras, manómetros, accesorios… | Familia · Código interno · Descripción · Unidad · Costo de compra sin IGV (USD o S/) · Moneda · ¿Facturable a Solgas? (Sí/No) | La lista de selección de suministros y el costo y margen de la prevalorización | Fecha: ____ |
| **I-4** | **Mano de obra, equipos y tiempo estándar por partida** | Partida (N.° del Anexo 2) · Técnico (H-H) · Ayudante (H-H) · Ing. de seguridad (H-H) · Equipos · Tiempo estándar (h) | Calcular el costo, el margen y la rentabilidad por servicio | Fecha: ____ |
| **I-5** | **Instalaciones y tanques** (exportación de ManttOne o Excel propio) | N.° instalación · Razón social · Tipo (DC/SI/CA) · Base · Dirección · Ubigeo · Enlace de Maps · Contacto · Teléfono · Serie del tanque · Capacidad (gal) · Tipo de tanque · ¿Requiere homologación? | Autocompletar los datos al registrar la asignación y la nota diaria | Fecha: ____ |
| **I-6** | **Cuadrillas y personal** por base | Base · Cuadrilla (C1, C2…) · Nombre · Rol (técnico líder / técnico / ayudante / ing. de seguridad) · Placa de la unidad | El Gantt por cuadrilla y la vista del personal asignado | Fecha: ____ |
| **I-7** | **Usuarios del sistema** | Nombre · Correo · Rol (Coordinación / Supervisor general / Analista / Practicante / Almacén / Administración) · Base(s) | Crear los accesos de R1 | Fecha: ____ |
| **I-8** | **Catálogo de «Otros»** y proveedores de referencia | Tipo (grúa, embalaje, traslado, andamio, obra civil, permiso…) · Unidad · Costo de referencia · Proveedor(es) · Requisitos especiales (por ejemplo, plan de izaje) | El bloque «Otros» de la prevalorización | Fecha: ____ |
| **I-9** | **Requisitos de homologación** (documentos que piden los clientes para ingresar) | Documento · ¿Vence? (Sí/No) · Se pide a: personal / empresa / grúa | Marcar en el Gantt las instalaciones con homologación pendiente | Fecha: ____ |
| **I-10** | **Logo** y colores de CITEC | PNG o SVG | Pantalla de inicio e impresos (PDF) | Fecha: ____ |
| **I-11** | **Accesos de infraestructura**: VPS de Hostinger contratado a nombre de CITEC (2 vCPU, 8 GB de RAM, 100 GB NVMe), con acceso delegado a DIFFCODE; subdominio y una cuenta del correo corporativo (SMTP) para las alertas | Datos de acceso **por un medio seguro** (no por WhatsApp) | Montar los ambientes de pruebas y producción | Fecha: ____ |
| **I-12** | **Datos del contrato**: correo de contacto de CITEC (cláusula 20.1, en blanco) y N.° y fecha de la orden de servicio (cláusula 3.1 d) | Texto | Completar el contrato | Fecha: ____ |

---

## 3. Preguntas abiertas

### P1. ¿Qué significa «escenario»?

**Origen:** los documentos usan la palabra con dos sentidos distintos.
- **Sentido A (variante de alcance):** [INF] sección 8.1 define 2 a 4 escenarios por actividad (E1, E2, E3), por ejemplo «Cambio de válvulas E2: con trasiego».
- **Sentido B (condición horaria):** en la ficha de [XLS-OP], el campo «Escenario» (celda AF12) tiene un comentario que dice «Horario normal», «Trabajo nocturno», «Domingo / feriado», con un recargo automático. En [VID] min 06:20, Gerencia lo describe como «horario normal o a veces horario nocturno».

**¿Cómo lo manejamos?** (marcar una)
- ☐ **a)** Son dos datos distintos: un **escenario de alcance** (E1, E2…) **y** una **condición horaria** (normal / nocturno / domingo / feriado). *(Recomendado por DIFFCODE)*
- ☐ **b)** Solo existe la condición horaria. Las partidas se eligen sin escenarios de alcance.
- ☐ **c)** Solo existe el escenario de alcance. La condición horaria no se registra.

Si eligen **a)** o **c)**, confirmen los escenarios propuestos en [INF] sección 8.1:

| Actividad | Escenarios propuestos en [INF] 8.1 | ☐ De acuerdo / ☐ Cambiar (indicar) |
|---|---|---|
| Preventivo | E1 estándar · E2 con señalización · E3 resane post inspección | |
| Correctivo | E1 cambio de accesorios · E2 pruebas y purgados | |
| Cambio de válvulas | E1 remanente bajo · E2 con trasiego · E3 con quemado de remanente | |
| Rotación | E1 estándar · E2 con trasiego a granelera · E3 con cambio de domo | |
| Inspección, Recertificación / Emisiones acústicas, Inyecto asistido | No tienen escenarios propuestos | |

### P2. Código de acta

**Origen:** comentario de la celda «Codificación de acta» (AJ10) en [XLS-OP]: *N.° instalación (o serie del tanque en rotación, cambio de válvulas y recertificación) + código de servicio + activo + base + OT*. Gerencia lo señaló como importante en [VID] min 09:25 y explicó en min 01:19–01:46 que CITEC lo cargará a mano.

**P2.1 ¿Quién genera el código de acta?**
- ☐ Lo entrega Solgas y el sistema solo lo registra.
- ☐ Lo arma el sistema automáticamente con la regla de arriba.
- ☐ El sistema lo propone con la regla y el analista puede corregirlo.

**P2.2 Completar el significado de cada código.** En la columna «En las 77 actas» indicamos cuántas veces aparece en [XLS-ACT].

| Código | ¿Qué significa? | ¿A qué actividad corresponde? | En las 77 actas |
|---|---|---|---|
| MPV | Mantenimiento preventivo | Preventivo | 25 actas (MPV-INT) |
| **MCP** | ____ | Correctivo | 6 MCP-INT y 1 MCP-TNQ |
| **MCE** | ____ | Correctivo | 4 MCE-INT |
| INS | Inspección | Inspección | 10 INS-INT |
| CVL | Cambio de válvulas | Cambio de válvulas | 19 CVL-TNQ |
| **RCT** | ____ | Recertificación | 4 RCT-TNQ |
| **RCI** | ____ | Recertificación / Emisiones acústicas | 1 RCI-TNQ |
| ROT | Rotación | Rotación | 6 ROT-TNQ |
| **IAS** | ____ (¿Inyecto asistido?) | Inyecto asistido | 1 IAS-INT |
| **OTS** | ____ | ____ | No aparece |
| INT / TNQ | Instalación / Tanque | — | — |
| **MRE** | ____ | ____ | No aparece |

**P2.3** ¿La OT del código tiene siempre 8 dígitos? (la ficha de [XLS-OP] lo valida así) ☐ Sí ☐ No, puede tener ____ dígitos.

### P3. N.° de cotización de CITEC

**Origen:** [VID] min 08:12–09:15 («es el código de la cotización») · [INF] secciones 10.3 y 16 (ejemplo CTC-CT1-2026-466) · campo «Fecha de cotización» de la ficha [XLS-OP].

- **P3.1** ¿El formato es **CTC-CT1-AAAA-NNN**? ☐ Sí ☐ No, es: ____________
- **P3.2** ¿Qué significan «CTC» y «CT1»? ____________ ¿«CT1» cambia (CT2, CT3…)? ☐ No ☐ Sí, según ____________
- **P3.3** El correlativo (NNN): ☐ reinicia cada año ☐ nunca reinicia
- **P3.4** El correlativo es: ☐ uno solo para todo CITEC ☐ uno por base
- **P3.5** ¿Con qué número empieza el sistema? ____________ (por ejemplo, el siguiente al último emitido)
- **P3.6** ¿Cada prevalorización lleva un N.° de cotización? ☐ Sí, siempre ☐ Solo cuando se envía a Solgas

### P4. Recargos por horario (nocturno, domingo, feriado)

**Origen:** hay tres valores que no coinciden entre sí.
- Comentario de la celda «Escenario» (AF12) en [XLS-OP]: nocturno **+20 %**, domingo o feriado **+50 %**, sobre la mano de obra.
- Hoja PROYECTOS de [XLS-PART]: nocturno de lunes a sábado **+20 %**, domingo **+30 %**, sobre el costo.
- [XLS-ACT]: partida «TRABAJOS EN DOMINGOS Y FERIADOS (50 %)».

| Condición | % de recargo |
|---|---|
| Nocturno (lunes a sábado) | ____ % |
| Domingo | ____ % |
| Feriado | ____ % |
| Fuera de horario diurno (lunes a sábado, fuera de 7:00–18:00) | ____ % |

- **P4.1** El recargo se aplica sobre: ☐ solo la mano de obra ☐ todo el servicio
- **P4.2** El recargo: ☐ se cobra a Solgas (suma al ingreso) ☐ es solo costo interno ☐ depende: ____________

### P5. Factor de rentabilidad para lo no contractual

**Origen:** [XLS-OP] bloque «A.1 Compra de suministros (costo de compra × factor)» (celda AF20) y la nota «Tarifas no contractuales: considerar un factor de rentabilidad y el tipo de cambio». En [VID] min 15:42–16:00, Gerencia da el ejemplo de una grúa con 40 % de rentabilidad.

- **P5.1** Factor por defecto para suministros comprados: ____ (por ejemplo, 1.30 = 30 % sobre el costo)
- **P5.2** El factor es: ☐ uno solo ☐ distinto por tipo (suministros ____ · grúa ____ · otros ____)
- **P5.3** Rentabilidad mínima aceptable. Por debajo, el sistema la marca en rojo para el aprobador: ____ %
- **P5.4** ¿Quién puede cambiar estos valores? ☐ Solo Coordinación ☐ Coordinación y Gerencia

### P6. Tarifas: fuente oficial

**Origen:** [INF] secciones 10.3 y 16 piden validar si el tarifario CTC-CT1-2026-466 (213 ítems, con horas-hombre) está incorporado al contrato por adenda. Además, al comparar [C351] Anexo 2 con [XLS-PART] encontramos una diferencia:

| Partida | [C351] Anexo 2 | [XLS-PART] |
|---|---|---|
| N.° 20: Lavado de tanque hasta 500 gal | USD 30.80 | USD 3.80 |

- **P6.1** El tarifario CTC-CT1-2026-466: ☐ forma parte del contrato por adenda (adjuntar la adenda) ☐ es solo referencial ☐ no aplica
- **P6.2** Partida 20, ¿cuál es correcta? ☐ 30.80 ☐ 3.80 ☐ otra: ____
- **P6.3** Ante cualquier diferencia, ¿qué fuente manda? ☐ [C351] Anexo 2 ☐ [XLS-PART]

### P7. Tipo de instalación

**Origen:** [XLS-OP] (DC: Doméstico Comercial · SI: Servicio Industrial · CA: Canalizado) y [VID] min 06:33. En cambio, [INF] sección 12.1 menciona: industrial, comercial, avícola, residencial y canalizado.

- **P7.1** La lista válida es: ☐ solo DC / SI / CA ☐ la de [INF] 12.1 ☐ otra: ____________
- **P7.2** ¿El dato viene en la exportación de ManttOne? ☐ Sí ☐ No, lo registra el analista

### P8. Homologación (requisitos de acceso a la instalación)

**Origen:** nota del panel de programación en [XLS-OP] («que en el Gantt se pueda identificar por cada instalación o proyecto si requiere documentación de homologación») · [AUD 2] · [VID] min 15:56.

- **P8.1** Por instalación, basta con: ☐ un indicador Sí/No ☐ la lista de documentos requeridos y si ya se entregaron
- **P8.2** ¿El sistema debe impedir programar si falta la homologación? ☐ Sí, bloquear ☐ No, solo alertar

### P9. Personal por cuadrilla

**Origen:** [VID] min 20:30–21:00 («debería saber: un técnico y un ayudante, y sus nombres… me mandan dos ayudantes… es gas»).

- **P9.1** Composición mínima de una cuadrilla: ☐ 1 técnico líder + 1 ayudante ☐ otra: ____________
- **P9.2** Si una cuadrilla no cumple la composición mínima, el sistema: ☐ bloquea la programación ☐ solo alerta
- **P9.3** ¿El ingeniero de seguridad va asignado a la cuadrilla? ☐ Sí ☐ No, se asigna por servicio

### P10. Fechas del servicio

**Origen:** [VID] min 09:41–09:56 (fechas de asignación, inicio, fin y liquidación), min 11:29–11:49 y 21:38 (fecha límite y penalidad), min 07:52–08:07 («validación de días de servicio», por definir) · [AUD 4] (Solgas asigna; Coordinación ajusta con motivo).

- **P10.1** Completar quién registra cada fecha y si es obligatoria:

| Fecha | ¿Quién la registra? | ¿Obligatoria al crear el servicio? |
|---|---|---|
| Asignación | ☐ Solgas (se copia) ☐ Analista | ☐ Sí ☐ No |
| Fecha límite (penalidad) | ☐ Solgas (se copia) ☐ Analista | ☐ Sí ☐ No |
| Inicio y fin programados | ☐ Analista ☐ Coordinación | ☐ Sí ☐ No |
| Inicio y fin reales | ☐ Analista ☐ Supervisor ☐ Líder de cuadrilla | ☐ Sí ☐ No |
| Liquidación | ☐ Analista ☐ Administración | ☐ Sí ☐ No |

- **P10.2** «Fecha de liquidación» significa: ☐ envío del acta y el informe a Solgas ☐ valorización FINAL ☐ otra: ____________
- **P10.3** ¿Con cuántos días de anticipación se alerta que se acerca la fecha límite? ____ días (el [INF] propone 7 y 3)

### P11. Pantalla de inicio

**Origen:** [VID] min 26:43–27:05 («la primera página… con el logo y todo eso»).

- ☐ Solo la presentación con el logo y el acceso al sistema
- ☐ Presentación más indicadores del día (servicios programados, vencidos, pendientes)

### P12. Confirmación de lo que entendimos

Marquen ☒ si es correcto. Si no, corrijan en la columna de la derecha.

| N.° | Entendimos que… | Origen | ☐ Correcto / Corrección |
|---|---|---|---|
| 1 | **No se migrará información histórica.** El sistema empieza con asignaciones nuevas y CITEC carga la información. | [VID] min 12:32–12:46 | |
| 2 | Sí se cargan como catálogo las «actividades secundarias habituales» por actividad y capacidad de [XLS-ACT] (la «ayuda memoria»). | [VID] min 04:01–04:24 | |
| 3 | La tolerancia del 10 % es el margen de error entre lo estimado y lo real, no el margen de utilidad. | [AUD 6] | |
| 4 | Las tarifas del contrato son las mismas en las tres bases. Solo cambia la movilización por distancia. | [AUD 7] · [INF] sección 3 | |
| 5 | La valorización FINAL la valida solo Coordinación (Cinthia). | [AUD 1] · [INF] regla 4 | |
| 6 | Para la grúa se registran el monto propuesto por el supervisor de Solgas y el costo de CITEC, y el sistema muestra la rentabilidad. | [VID] min 15:00–16:20 | |
| 7 | Los suministros de una prevalorización pueden exportarse como lista de requerimiento de materiales. | [VID] min 23:47–24:12 | |
| 8 | La nota diaria para WhatsApp se genera para copiar y pegar (sin enviarse automáticamente). | [VID] min 25:33–26:05 · [XLS-OP] imagen «Programación diaria» | |
| 9 | Se necesitan 3 vistas Gantt, una por base (Norte, Lima, Sur), además de la vista general. | [XLS-OP] celda BA2 | |

---

## 4. Decisiones de alcance

### D1. Funciones de la Fase 2 pedidas dentro de la Fase 1

En la reunión, Gerencia priorizó el «Proyecto Operaciones CITEC». La mayor parte ya está en el contrato: la ficha de prevalorización, las fechas y los códigos de acta. Estas funciones, en cambio, corresponden a la **Fase 2**, que el contrato excluye ([CT-DC] cláusulas 2.3 y 3.3; [INF] sección 14):

- Gantt de seguimiento por base con cuadrillas, estados y semáforo
- Personal por cuadrilla
- Barras de lo proyectado frente a lo real
- Nota diaria para WhatsApp
- Lista de requerimiento de materiales

Para incluirlas en las entregas de la Fase 1 debe quedar un acuerdo por escrito ([CT-DC] cláusulas 12 y 19.4). Opciones:

- ☐ **A. Adenda:** DIFFCODE cotiza estas funciones como ampliación de alcance (costo y plazo).
- ☐ **B. Intercambio:** se incluyen sin costo y, a cambio, pasan a la Fase 2 funciones de la Fase 1 de menor urgencia: la sugerencia automática de partidas (M7) y ____________ (a acordar).
- ☐ **C.** Se mantienen en la Fase 2. En la Fase 1, el Gantt muestra solo las fechas y los estados de los servicios.

### D2. Definición del «escenario»

Es la pregunta P1. Hay que resolverla **antes de construir la prevalorización**, porque cambia cómo se seleccionan las partidas y cómo se calcula el costo.

---

*Por favor, devuelvan este documento con las opciones marcadas y los datos completados, o respóndanlo en la próxima sesión de detalle. Lo que no se pueda responder aún, márquenlo como «pendiente» con una fecha estimada.*
