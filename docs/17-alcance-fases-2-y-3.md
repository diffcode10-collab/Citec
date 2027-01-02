# Alcance de las Fases 2 y 3

Fuente: propuesta técnica y económica **DC-PROP-2026-CITEC-03 Rev. 1** (22/12/2026, vigente hasta el 06/01/2027). El PDF no se versiona. La propuesta es informativa: las condiciones se formalizan con un contrato, que todavía no está en este repositorio. Los montos y la forma de pago están en la propuesta, no aquí.

La Fase 1 está cerrada: CITEC la validó y está en producción desde el 23/12/2026.

## Condiciones que afectan al desarrollo

- **Plazo**: 4 semanas como máximo desde la firma y el pago inicial. Semana 1, prototipo y migración de prueba; semana 2, Fase 2 en uso y primera versión de la app; semana 3, Fase 3 y piloto con una cuadrilla; semana 4, pruebas con las tres bases, producción y capacitación.
- **Sin IA**: los 11 casos de IA del informe Rev. 4 que tocan estas fases se resuelven con reglas. No se envían datos a proveedores de IA.
- **App de campo**: Android 10 o superior, instalada como APK, para el líder de cuadrilla. Funciona sin señal y sincroniza después. No incluye iPhone.
- **Solgas**: sin conexión con ManttOne ni con SAP. El estado en ManttOne se registra a mano o se importa desde Excel.
- **Fotos y documentos**: en almacenamiento de objetos (Backblaze B2), a nombre de CITEC, fuera del disco del servidor.
- **Fuera de la propuesta**: Fase 4 (conformidad, HES, facturación y dashboard).
- **Ajustes**: hasta 2 rondas en las pruebas con usuarios. Lo que no está en la sección 2 de la propuesta se cotiza aparte.
- **Garantía**: 60 días desde la puesta en producción. Capacitación virtual por grupo, una sesión práctica de la app y manual en PDF.

## Información que debe entregar CITEC

| Información | Cuándo |
|---|---|
| Planificador de Servicios por Bases actualizado (Excel) | Semana 1 |
| Cuadrillas, líderes, vehículos y técnicos, con documentos y vencimientos | Semana 1 |
| Kits por actividad y capacidad, y stock inicial por base | Semana 1 |
| Formato de asignación de Solgas y cotizaciones de grúa de ejemplo | Semana 1 |
| Formatos de informe técnico, acta y Acta de Entrega Operativa, y fotos mínimas por actividad | Semana 1 |
| Un celular Android por base para el piloto y líderes disponibles | Semana 3 |
| Usuarios clave para las pruebas | Semana 4 |

## Fase 2: programación de servicios y materiales

Estado al 02/01/2027. «Hecho»: existe en producción. «En pruebas»: completo, pero todavía solo se usa en el ambiente de pruebas. «Parcial»: funciona, pero le falta algo de lo que pide la propuesta. CITEC validó lo que estaba en pruebas y pasó a producción el 02/01/2027, salvo la app de campo: falta su APK definitivo, firmado y con la dirección de producción (REQ-108).

| Alcance de la propuesta | Estado | Qué hay y qué falta |
|---|---|---|
| Bolsa de servicios, una fila por servicio | Hecho | REQ-016, REQ-082 |
| Migración de los 511 servicios del planificador y reporte de incompletos | En pausa | Decisión del 27/12/2026: no se cargan servicios por ahora |
| Semáforo y backlog por fecha límite | Hecho | REQ-024, REQ-089, REQ-112 (categorías de la propuesta) |
| Cuadrillas por base con líder y vehículo; capacidad editable y sobrecarga | Hecho | REQ-007, REQ-065, REQ-083, REQ-087 |
| Programación semanal (FO-OP-07) y diaria (FO-OP-08) en Excel y PDF | Hecho | REQ-041, REQ-057, REQ-080; REQ-126 agrega el Excel |
| Plan semanal propuesto por reglas | Hecho | REQ-115. Nada se programa hasta que el analista lo confirma. REQ-127 toma en cuenta el stock de la base |
| Motivos con plan de acción, contador y escalamiento con 2 y 3 reprogramaciones | Hecho | REQ-064; REQ-110 escribe además al supervisor de Solgas si la base tiene su correo |
| Técnicos: SCTR, examen médico e inducción con vencimiento; no programar con documentos vencidos | Hecho | Fechas en el maestro de personal y bloqueo al programar (REQ-059) |
| Avisos de vencimiento de documentos a 30 y 7 días | Hecho | REQ-111 |
| Contacto con el usuario: requisitos de acceso, intentos y confirmación de cita por correo y WhatsApp | Hecho | REQ-117 |
| Kit estándar por actividad y capacidad | Hecho | REQ-063 |
| Requerimiento de materiales por servicio | Hecho | REQ-030, REQ-060, REQ-084 |
| Stock por base | Hecho | REQ-067 (conteos y mínimos); REQ-116 lo actualiza con cada movimiento y sugiere el pedido |
| Salida de almacén contra el servicio | Hecho | REQ-116 |
| Faltantes marcados en la programación diaria | Hecho | REQ-113 |
| Importación de asignaciones de Solgas desde Excel | Hecho | REQ-050 |
| Marca de grúa según tipo y capacidad del tanque | Hecho | REQ-118. Falta que CITEC indique las reglas: se registran en Maestros → Actividades y partidas → Grúa |
| Cuadro comparativo de cotizaciones de grúa | Fuera del alcance por ahora | Decisión del 02/01/2027 (REQ-118): la grúa se maneja en B.3 de la prevalorización, con el costo del proveedor y el margen. La API y las tablas se conservan, sin pantalla ni datos, por si se retoma |

## Fase 3: app de campo Android y cierre documentario

La app Android (Flutter, `apps/movil`) es para el líder de cuadrilla; el analista sigue trabajando en la web.

| Alcance de la propuesta | Estado | Qué hay y qué falta |
|---|---|---|
| App Android con base local, trabajo sin señal y sincronización | En pruebas | REQ-101, REQ-102, REQ-107. Primera prueba el 29/12/2026: ingreso y marcado de trabajos, 12 operaciones recibidas sin errores. Falta probar inicio, fotos, reportes, gastos, incidente y cierre. Falta también el APK firmado definitivo (REQ-108) y el aviso de versión nueva (REQ-123) |
| Programación del día para el líder, con instalación, tanques, contactos y mapa | En pruebas | REQ-102. REQ-124 usa las coordenadas de Solgas si el maestro no las tiene |
| Resultado del servicio con hora real de inicio y culminación; reloj de 12 horas | En pruebas | REQ-105 |
| Evidencias válidas: fotos con fecha, hora y GPS, mínimas por actividad, aviso por distancia, cierre bloqueado sin evidencias | Parcial, en pruebas | REQ-103: la app no deja cerrar sin las fotos obligatorias. REQ-125: culminar desde la web las exige o pide un motivo, y la oficina ve la distancia de cada foto. Solo se exigen en las 6 de 8 actividades que tienen lista de fotos: CITEC debe entregar las que faltan |
| Partidas realizadas y adicionales con fotos de sustento | Parcial, en pruebas | REQ-104. Lo que marca el líder llega como informe: no cambia la valorización hasta que la oficina registra el adicional |
| Incidentes con reloj de 12 horas para el informe | En pruebas | REQ-105 |
| Informe técnico y acta generados con plantillas | Parcial | Módulo «Acta de liquidación» (REQ-099): arma el expediente con cotización, informe con fotos y Acta de Entrega Operativa. Plantillas de informe por actividad con su lista de fotos (REQ-100). Las fotos de la app llegan a su casillero (REQ-103). Falta el formato definitivo del Acta de Entrega Operativa |
| Plazo de 7 días con alertas; Acta de Entrega Operativa en 5 días hábiles; garantía de 12 meses | Parcial | REQ-119: plazo de 7 días. El Acta de Entrega Operativa y la garantía esperan el formato de CITEC |
| Estado en ManttOne con fecha | Parcial | REQ-097 guarda el estado. La fecha y la importación desde Excel esperan un archivo de ejemplo |
| Ficha de la instalación: ubicación, tanques, contactos | Hecho | REQ-008, REQ-073 |
| Ficha de la instalación: historial de servicios y montos, documentos, garantía, vencimientos con avisos e indicadores | Hecho | REQ-121. La garantía depende del Acta de Entrega Operativa |
| Alertas de valorización vencida y fecha límite | Hecho | REQ-033 |
| Alertas de servicio sin inicio, sin evidencias y acta pendiente | Hecho | REQ-120 |
| Marca de riesgo de reprogramación | Hecho | REQ-114 |
| Avisos de estado al cliente en cada etapa | Hecho | REQ-122. Desactivados hasta que CITEC los active |
| Fotos y documentos en Backblaze B2 | En espera | Falta la cuenta de CITEC. Hoy los archivos están en el disco del VPS |

## Puntos por aclarar antes de empezar

1. **Migración de los 511 servicios**: contradice la indicación de no cargar servicios históricos. En pausa desde el 27/12/2026: no se carga ninguno.
2. **Qué va en la app y qué queda en la web**: lo que ya hace el analista en la web, ¿se repite en la app o la app reemplaza ese registro?
3. **Destinatario de los avisos al cliente y del escalamiento a Solgas**: hacen falta los correos y la aprobación de CITEC para escribirle a terceros.
4. **Módulos del 23/12** (Administrativo, Gastos, Acta de liquidación, REQ-096 a 099): se construyeron antes de esta propuesta. Hay que decidir si se cobran dentro de la Fase 3, como adenda de la Fase 1 (`docs/16`) o aparte.
5. **Fase 4**: el módulo Administrativo ya cubre parte de la facturación, que la propuesta deja fuera.

## Formatos entregados por CITEC (23/12/2026)

CITEC entregó parte de la información de la semana 1: los formatos de informe y las fotos mínimas por actividad. Los archivos no se versionan; aquí queda solo para qué sirve cada uno.

| Formato | Qué es | Dónde se usa |
|---|---|---|
| Checklist de evidencia fotográfica: Mantenimiento (50 ítems), Cambio de válvulas (13) y Recertificaciones (7) | Lista de fotos y videos que el técnico debe tomar, con Sí/No, observaciones y firma. Varios ítems piden «antes y después» y otros son «si aplica» | Fase 3, app de campo: son las **fotos mínimas por actividad**. Cada ítem pasa a ser un casillero de foto en la app, y el servicio no se cierra si falta uno obligatorio. En la web, un maestro nuevo para editar la lista por actividad |
| Informe de visita técnica y otros (plantilla y un ejemplo lleno de 17 páginas) | Datos del cliente, motivo de la visita, tanques, válvulas, figuras numeradas con descripción, servicios realizados, observaciones y responsable | Fase 3, cierre documentario: plantilla del **informe técnico**. Amplía la parte «Informe» del módulo Acta de liquidación (REQ-099) |
| Informe de cambio de válvulas (plantilla en blanco y plantilla con actividades y conclusiones fijas) | Cliente, tipo de instalación, tanques, accesorios, evidencia del establecimiento, 8 actividades con foto de antes y después, conclusiones | Igual: plantilla del informe para la actividad Cambio de válvulas |
| Informe de presurización de nitrógeno (dos versiones) | Cliente, tanque y la secuencia de fotos de cada incremento de presión, con conclusiones fijas | Igual: plantilla del informe para Recertificación / Emisiones acústicas |
| FO-OP-07 Programación semanal | PDF que genera el propio sistema (REQ-041) | Ya existe en la Fase 1. Sirve de referencia para revisar la programación de la Fase 2: en el ejemplo, las cuadrillas salen sin líder |

Lo que cambia con estos formatos:

1. **Una plantilla de informe por actividad (decidido el 23/12/2026).** El módulo Acta de liquidación se hizo con una sola plantilla para todas las actividades; pasa a tener una por actividad, y esa plantilla comparte su lista de fotos con el checklist de la app. Los formatos muestran al menos tres: visita técnica o mantenimiento, cambio de válvulas y presurización. Cada una fija su lista de fotos, el texto de cada figura y sus conclusiones. **Hecho en la web (REQ-100):** maestro de plantillas con las tres cargadas; en el acta crean los casilleros de foto. La app usa la misma lista como checklist (REQ-103).
2. **La foto nace etiquetada.** Si en la app cada foto se toma dentro de un ítem del checklist, el informe se arma solo: el ítem da la descripción de la figura y el orden. Hoy el analista sube las fotos y escribe cada descripción.
3. **Antes y después.** El checklist y los informes piden pares de fotos; la app debe pedir las dos y el informe ponerlas juntas.
4. **Ítems por tanque.** En el informe de visita técnica las fotos se repiten por cada tanque de la instalación.
5. **Videos.** Los checklists piden videos de las pruebas jabonosas. La propuesta solo habla de fotos: hay que decidir si la app graba video y dónde se guarda. Mientras tanto, en la web el video es un ítem que se marca como verificado, sin subir el archivo.
6. **Datos que ya existen.** Los accesorios del tanque (marca, código, serie y fabricación de cada válvula), el fabricante y las coordenadas de la instalación ya están en el sistema. Falta el «% actual» de GLP del tanque, que se toma en campo.

Todavía falta de la semana 1: el formato del acta y del Acta de Entrega Operativa, el planificador actualizado, los técnicos con sus documentos, los kits y el stock inicial, y cotizaciones de grúa de ejemplo.
