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

Estado al 23/12/2026, cruzado con el código. «Hecho» significa que existe en producción; no que cumpla cada detalle de la propuesta: eso se revisa en la semana 1.

| Alcance de la propuesta | Estado | Qué hay y qué falta |
|---|---|---|
| Bolsa de servicios, una fila por servicio | Hecho | REQ-016, REQ-082 |
| Migración de los 511 servicios del planificador y reporte de incompletos | Falta | Del planificador solo se cargaron maestros (instalaciones, cuadrillas, kits, stock), sin servicios. Hasta ahora la indicación era no cargar servicios históricos: hay que confirmarla |
| Semáforo y backlog por fecha límite | Hecho, por revisar | REQ-024, REQ-089. Falta comprobar que las cinco categorías de la propuesta coincidan con las del sistema |
| Cuadrillas por base con líder y vehículo; capacidad editable y sobrecarga | Hecho | REQ-007, REQ-065, REQ-083, REQ-087 |
| Programación semanal (FO-OP-07) y diaria (FO-OP-08) en Excel y PDF | Hecho | REQ-041, REQ-057, REQ-080 |
| Plan semanal propuesto por reglas | Falta | No hay propuesta automática; el analista programa a mano |
| Motivos con plan de acción, contador y escalamiento con 2 y 3 reprogramaciones | Hecho, por revisar | REQ-064. Falta comprobar a quién llega el aviso (supervisor de Solgas con 2, gerencia con 3) |
| Técnicos: SCTR, examen médico e inducción con vencimiento; no programar con documentos vencidos | Hecho | Fechas en el maestro de personal y bloqueo al programar (REQ-059) |
| Avisos de vencimiento de documentos a 30 y 7 días | Falta | No existe esa alerta |
| Contacto con el usuario: requisitos de acceso, intentos y confirmación de cita por correo y WhatsApp | Falta | Solo se guarda el contacto de la instalación |
| Kit estándar por actividad y capacidad | Hecho | REQ-063 |
| Requerimiento de materiales por servicio | Hecho, por revisar | REQ-030, REQ-060, REQ-084. La propuesta lo pide generado al programar |
| Stock por base | Hecho | REQ-067, por conteos y mínimos |
| Salida de almacén contra el servicio | Falta | No hay movimientos de almacén |
| Faltantes marcados en la programación diaria | Parcial | Los faltantes se ven en el requerimiento, no en la programación diaria |
| Importación de asignaciones de Solgas desde Excel | Hecho | REQ-050 |
| Marca de grúa según tipo y capacidad del tanque | Falta | |
| Cuadro comparativo de cotizaciones de grúa | Falta | |

## Fase 3: app de campo Android y cierre documentario

No existe ninguna app Android: el repositorio solo tiene la API y la web. Varias funciones ya están en la web para el analista; la propuesta las pide en la app para el líder de cuadrilla.

| Alcance de la propuesta | Estado | Qué hay y qué falta |
|---|---|---|
| App Android con base local, trabajo sin señal y sincronización | Falta | Es el trabajo más grande de las dos fases |
| Programación del día para el líder, con instalación, tanques, contactos y mapa | Falta en la app | En la web existen la programación diaria y la nota por servicio (REQ-093) |
| Resultado del servicio con hora real de inicio y culminación; reloj de 12 horas | Falta en la app | En la web: culminación, no ejecutado con motivo y registro diario (REQ-015, REQ-027, REQ-058) |
| Evidencias válidas: fotos con fecha, hora y GPS, mínimas por actividad, aviso por distancia, cierre bloqueado sin evidencias | Falta | La web solo adjunta archivos (REQ-029) |
| Partidas realizadas y adicionales con fotos de sustento | Falta en la app | En la web: REQ-027, REQ-028, REQ-058 |
| Incidentes con reloj de 12 horas para el informe | Falta | |
| Informe técnico y acta generados con plantillas | Parcial | Módulo «Acta de liquidación» (REQ-099): arma el expediente con cotización, informe con fotos y Acta de Entrega Operativa. Plantillas de informe por actividad con su lista de fotos (REQ-100). Falta alimentarlo con las fotos de la app |
| Plazo de 7 días con alertas; Acta de Entrega Operativa en 5 días hábiles; garantía de 12 meses | Falta | |
| Estado en ManttOne con fecha | Parcial | El módulo Administrativo (REQ-097) guarda el estado, sin fecha ni importación desde Excel |
| Ficha de la instalación: ubicación, tanques, contactos | Hecho | REQ-008, REQ-073 |
| Ficha de la instalación: historial de servicios y montos, documentos, garantía, vencimientos con avisos e indicadores | Falta | |
| Alertas de valorización vencida y fecha límite | Hecho | REQ-033 |
| Alertas de servicio sin inicio, sin evidencias y acta pendiente | Falta | |
| Marca de riesgo de reprogramación | Falta | El contador de reprogramaciones ya existe (REQ-064) |
| Avisos de estado al cliente en cada etapa | Falta | |
| Fotos y documentos en Backblaze B2 | Falta | Hoy los archivos están en el disco del VPS |

## Puntos por aclarar antes de empezar

1. **Migración de los 511 servicios**: contradice la indicación de no cargar servicios históricos. Hay que decidir si entran todos, solo los pendientes o ninguno.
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

1. **Una plantilla de informe por actividad (decidido el 23/12/2026).** El módulo Acta de liquidación se hizo con una sola plantilla para todas las actividades; pasa a tener una por actividad, y esa plantilla comparte su lista de fotos con el checklist de la app. Los formatos muestran al menos tres: visita técnica o mantenimiento, cambio de válvulas y presurización. Cada una fija su lista de fotos, el texto de cada figura y sus conclusiones. **Hecho en la web (REQ-100):** maestro de plantillas con las tres cargadas; en el acta crean los casilleros de foto. Falta que la app use la misma lista como checklist.
2. **La foto nace etiquetada.** Si en la app cada foto se toma dentro de un ítem del checklist, el informe se arma solo: el ítem da la descripción de la figura y el orden. Hoy el analista sube las fotos y escribe cada descripción.
3. **Antes y después.** El checklist y los informes piden pares de fotos; la app debe pedir las dos y el informe ponerlas juntas.
4. **Ítems por tanque.** En el informe de visita técnica las fotos se repiten por cada tanque de la instalación.
5. **Videos.** Los checklists piden videos de las pruebas jabonosas. La propuesta solo habla de fotos: hay que decidir si la app graba video y dónde se guarda. Mientras tanto, en la web el video es un ítem que se marca como verificado, sin subir el archivo.
6. **Datos que ya existen.** Los accesorios del tanque (marca, código, serie y fabricación de cada válvula), el fabricante y las coordenadas de la instalación ya están en el sistema. Falta el «% actual» de GLP del tanque, que se toma en campo.

Todavía falta de la semana 1: el formato del acta y del Acta de Entrega Operativa, el planificador actualizado, los técnicos con sus documentos, los kits y el stock inicial, y cotizaciones de grúa de ejemplo.
