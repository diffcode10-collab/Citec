# Modelo de dominio y glosario

Es el modelo conceptual que se usará como base de la arquitectura. La propuesta (sección 4) pide que el modelo cubra **las cuatro fases** desde la semana 1, aunque solo se construyan los módulos de la Fase 1.

## Entidades principales

```
Base (Norte CTN · Lima CTL · Sur CTS)
 ├─ Cuadrilla (C1, C2, C3, C-2B, C-L…) ── Líder + Técnicos/Ayudantes · capacidad en servicios por día (REQ-065; sin ella, la del parámetro)
 │     └─ Unidad / Vehículo (placa)
 └─ Instalación (N° instalación Solgas, razón social, tipo DC/SI/CA, ubigeo, GPS, zona de movilización, contactos; accesorios en redes y equipos, REQ-153)
       └─ Tanque (serie, capacidad gal, tipo: a nivel / elevado / soterrado, año)

ActividadPrincipal (Cambio de válvulas, Inspección, Inyecto asistido, Mantenimiento correctivo, Mantenimiento preventivo, Recertificación / Emisiones acústicas, Rotación, Otros)
 ├─ Escenario (2–4 por actividad; variante de alcance)
 │     └─ EscenarioPartida (obligatoria?, cantidad sugerida por tanque/capacidad)
 └─ KitMaterial (REQ-063: material, rango de capacidad, cantidad por tanque, facturable a Solgas sí/no)

Partida (código Anexo 2, descripción, unidad, rango de capacidad, contractual sí/no)
 ├─ TarifaVigencia (USD/PEN, desde–hasta, adenda)
 ├─ PartidaMaterial (material, cantidad por unidad, facturable a Solgas sí/no)
 ├─ PartidaRecurso (MO directa: técnico/ayudante H-H; MO indirecta: ing. seguridad; equipos/camión)
 └─ tiempo estándar

Material (familia: válvulas, tanques, mangueras, manómetros, accesorios…) ── PrecioVigencia
 ├─ ConteoStock (REQ-067: base, cantidad, fecha de conteo, registrado por; anulación con motivo; el último no anulado es el stock vigente)
 └─ StockMinimo (REQ-067: base, mínimo; sin mínimo = no se vigila)
TipoCambio (fecha, compra/venta, fuente oficial)

Vehiculo (REQ-083, adenda: placa única, marca, modelo, año, base, SOAT y revisión técnica con vencimiento, odómetro actual, último mantenimiento y frecuencia en km; se inactiva con motivo)
 └─ LecturaOdometro (km, km anterior, origen: a mano / al culminar un servicio / mantenimiento, servicio, usuario; nunca baja)
Cuadrilla ── Vehiculo (opcional: el vehículo en que se traslada)

InstalacionSolgas (REQ-073, adenda: datos de referencia de la base B2B de Solgas por número de instalación: nombre, canal, ficha SAP, dirección de Osinergmin, coordenadas, tanques según SAP; sin relación con Instalacion)

LoteImportacion (L-AAAAMMDD-NN, archivo y su huella, usuario, contadores, detalle fila por fila) — REQ-050

Servicio  ⟵ unidad de control  (código de acta de Solgas, único)
 ├─ instalación, base (sugerida por el acta; si viene de una importación queda «por confirmar»), tanque, fecha asignación, fecha límite (opcional: la completa el analista, REQ-054), inicio/fin (programado y real)
 ├─ datos de Solgas (REQ-050): servicio de Solgas, clasificación (AFI/GASTO), alcance, lote que lo creó; marca «por revisar» si un lote posterior cambió esos datos
 ├─ actividad, escenario, condición horaria (normal / nocturno / domingo-feriado)
 ├─ ingeniero Solgas, requiere homologación sí/no + estado de homologación (REQ-056: Elaborado → Pendiente → Observado → Levantamiento → Concluido)
 ├─ RequisitoHomologacion (descripción, observación, estado propio, sustento = Archivo, concluido por/en, anulación con motivo) — REQ-056, REQ-072
 ├─ Plan de días (REQ-057): inicio y fin tentativos, cantidad de días, último día
 │   └─ cada día (REQ-080): hasta 4 turnos (hora de inicio y fin de cada uno) y su propia cuadrilla, una por día
 │   └─ cuadrilla armada (REQ-087): el día va sin cuadrilla del maestro y su personal es la cuadrilla; cada día guarda
 │      además el vehículo elegido al programar (su odómetro se registra al culminar)
 │     └─ ServicioDia (n.°, fecha, hora inicio/fin, horas estimadas, estado PROGRAMADO / EN_CURSO / EJECUTADO / REPROGRAMADO / ANULADO,
 │                     inicio y fin reales, horas ejecutadas, lo realizado, cerrado por, reprogramado de → día anterior,
 │                     motivo, anulación con motivo)
 │           └─ GastoDia (REQ-058: horas-hombre / movilización / repuesto / grúa / otro; persona, perfil o material;
 │                        cantidad, foto del costo, se cobra, sustento; anulación con motivo)
 │           └─ AsignacionPersonal (REQ-059: persona, fecha del día, líder sí/no, base de origen (foto), creado por, anulación con motivo)
 │              · la cuadrilla real del día; la Cuadrilla del servicio queda como equipo/plantilla y fila del Gantt
 │        · fecha programada, hora y duración del servicio son el resumen de sus días (primer día por trabajar y total de horas)
 ├─ HistorialFechas (reprogramación / cancelación / reasignación + motivo + responsable)
 ├─ Valorizacion
 │     └─ VersionValorizacion (v1 PRELIMINAR, v2…, estado, montos, usuario, fecha)
 │           └─ LineaValorizacion (partida | material | otro, cant., tarifa congelada, subtotal,
 │                                  origen: prevalorizada/sugerida/adicional/ajuste/registro diario → GastoDia;
 │                                  en B.3: qué se contrata, proveedor, descripción adicional y moneda del costo, REQ-147)
 ├─ Adicional (partida, cant., motivo, sustento adjunto, estado autorización: pendiente/autorizado/rechazado)
 ├─ Otro (tipo, costo est./real, margen, precio, cobrable, aprobación Solgas, cotizaciones ≥2, requisitos especiales)
 ├─ Montos (preliminar, final, presentado, aprobado) + Diferencia (Δ1, Δ2, Δ3, motivo, comentario)
 ├─ Documento/Adjunto (16 tipos de sustento)
 └─ ControlSolgas (fecha de envío del acta, AFI o gasto, tipo de trabajo, Solped, OC, HES; 1 por servicio)  ← Fase 4, adelantado en REQ-068 (adenda)

Programación (Fase 2, ahora priorizada)
 ├─ ProgramacionSemanal (FO-OP-07) / ProgramacionDiaria (FO-OP-08)
 ├─ Asignación servicio ↔ cuadrilla ↔ días (REQ-057: días no seguidos dentro del plazo, cada uno con su horario; prioridad Baja/Media/Alta)
 ├─ NotaDiaria (texto WhatsApp por base y fecha)
 └─ Semáforo / Alerta / Escalamiento

Usuario ── Rol (Líder/Coordinación, Supervisor general, Analista de base, Practicante, Almacén, Administración, SOMA) ── Base(s)
Bitacora (entidad, id, acción, antes/después, usuario, fecha)  — transversal
PermisoModulo (REQ-096): qué rol ve cada módulo restringido (Administrativo, Gastos); Gerencia siempre entra
ControlAdministrativo (REQ-097): 1:1 con el Servicio; lo que se registra a mano para el cobro (OT, Manttone, status de informe y acta, detracción, factura, pago)
RendicionGasto (REQ-098): 1:1 con cada GastoDia, o suelta (gasto registrado en el módulo, con responsable y, desde REQ-139, un servicio opcional). `previsto` marca el que se anticipa antes de ejecutar (REQ-140); depositado, gastado, comprobantes y fecha de saldo. La diferencia y «a favor de» se calculan
OperacionCampo (REQ-101): cada acción que un técnico envía desde la app de campo (iniciar, cerrar el día, gasto, informe), con el identificador que genera el teléfono, su resultado (aplicada o rechazada con motivo), la hora del teléfono y el GPS. Usuario.personaId enlaza al usuario de campo con su ficha de personal; GastoDia.operacionCampoId marca los gastos registrados desde la app.
InformeCampo (REQ-151): cada envío del informe desde la app (servicio, día, quién y cuándo), su estado (enviado, aprobado o devuelto con nota), quién respondió y, si fue sin señal, el nombre del analista que dio el OK por teléfono. Vale el último del día
Catálogos: motivos (adicional, diferencia, reprogramación, cancelación, anulación, no ejecución), tipos de «Otros», parámetros (tolerancia 10 %, capacidad cuadrilla y días laborables por semana, recargos 20 %/50 %, factor de rentabilidad, escalamiento de reprogramaciones)
MotivoAccion (REQ-064): plan de acción del motivo de reprogramación (categoría, responsable, acción sugerida, plazo en días), 1:1 con su valor del catálogo
Catálogos que se alimentan solos con la importación de Solgas (REQ-050): servicio de Solgas (mapeado a la actividad principal), alcance, rubro (de la instalación) y clasificación
```

## Volumen de referencia

| Dato | Valor | Fuente |
|---|---|---|
| Partidas del Anexo 2 | 95–96 | Contrato 351 / Informe |
| Listado de partidas de mantenimiento | ~60 con tarifa + listado de «Proyectos» | Partidas_Listado Mantenimiento revisado.xlsx |
| Tarifario del planificador | 213 ítems (cotización CTC-CT1-2026-466) | Por validar adenda |
| Tarifario de materiales | 577 ítems | Planificador |
| Servicios en bolsa | 511 (Norte 275, Sur 140, Lima 96) | Planificador |
| Actas valorizadas de ejemplo | 77 actas / 69 instalaciones / 1,085 líneas | ACTIVIDADES CITEC.xlsx |

Distribución de líneas en ACTIVIDADES CITEC.xlsx: Preventivo 526, Cambio de válvulas 229, Rotación 141, Correctivo 120, Recertificación 34, Inspección 30, Inyecto asistido 5. Tipos de recurso: actividad secundaria, mano de obra directa, camión / unidad.

## Glosario

| Término | Definición |
|---|---|
| Solgas | Cliente de CITEC; asigna servicios bajo el Contrato N.° 351 (vigencia 01/08/2025–31/07/2028). |
| ManttOne | Plataforma de Solgas donde se registran servicios. Sin integración en Fase 1. |
| Código de acta | Código que Solgas asigna al servicio y lo identifica (único). Lo trae Solgas; el sistema no lo genera. Ver `03-reglas-de-negocio.md`. |
| OT | Orden de trabajo de Solgas. No se usa en el sistema desde REQ-051 (28/11/2026). |
| Actividad principal | Tipo de trabajo asignado por Solgas. Recertificación y emisiones acústicas son una sola actividad (REQ-053). |
| Actividad «Otros» | Actividad principal sin actividades secundarias predeterminadas (ayuda memoria vacía): el analista agrega las líneas a mano y el código de servicio llega en el código de acta (REQ-053). No confundir con los «Otros» fuera del contrato. |
| Kit de materiales | Materiales estándar que lleva cada tanque según la actividad principal y su rango de capacidad (REQ-063), con la cantidad por tanque y si se factura a Solgas; el mismo material puede facturarse en un kit y no en otro. La ficha lo propone en A. Suministros (cantidad × tanques) y el requerimiento de materiales lo suma. Lo no facturable entra como costo de CITEC, sin precio de venta. |
| Stock por base | Stock contado de cada material en cada base (REQ-067). Cada conteo queda en el historial; el vigente es el de fecha de conteo más reciente (a igual fecha, el último registrado). Un conteo errado se corrige con otro o se anula con motivo. No es un kardex: los servicios no descuentan stock. |
| Stock mínimo | Cantidad por debajo de la cual un material de una base se marca «bajo el mínimo» y se avisa por correo (REQ-067). Sin conteo, el stock cuenta como cero. |
| Faltante | En el requerimiento de materiales: lo que piden los servicios de la base menos su stock vigente (nunca negativo), valorizado en USD con el costo vigente. «Solicitar» se marca si hay faltante o si, atendido el requerimiento, el saldo queda bajo el mínimo (REQ-067). |
| Actividad secundaria / partida | Ítem del tarifario (Anexo 2 o no contractual) que compone el servicio. |
| Escenario | Variante de alcance de una actividad (2–4 por actividad). |
| Prevalorización PRELIMINAR | Monto estimado antes de ejecutar (versión 1). |
| Valorización FINAL | Monto validado por Coordinación. |
| Adicional | Trabajo no previsto en la prevalorización; requiere sustento y autorización. |
| Otros | Servicios fuera del contrato (grúa, andamio, obra civil, permisos…). |
| HES | Hoja de entrada de servicio emitida por Solgas. |
| AFI / Solped | Códigos de gasto y solicitud de pedido de Solgas (control de pago). |
| FO-OP-07 / FO-OP-08 | Formatos de programación semanal y diaria. |
| Día de trabajo | Cada día programado de un servicio (REQ-057). Los días no tienen que ser seguidos y se eligen desde la asignación; la fecha límite es una referencia (REQ-136). Reprogramar un día cuenta como reprogramación del servicio; el servicio se culmina al cerrar su último día. |
| Personal del día | Personas asignadas a un día de trabajo, con su líder (REQ-059). Una persona está ocupada si ya tiene otra asignación vigente esa fecha con horas que se cruzan (sin horas: el día completo); si es de otra base, se coordina su traslado con el supervisor de esa base. |
| Registro diario | Lo realizado y lo gastado en cada día trabajado (REQ-058). Al cerrar el día, lo gastado entra como líneas «Registro diario» a la versión abierta de la valorización (o a la siguiente). Ver `03-reglas-de-negocio.md`, sección 4.1. |
| Homologación | Documentación de acceso que exige la instalación/cliente antes de ingresar. Se gestiona en su módulo (REQ-056): el analista registra los requisitos y el SOMA los subsana; sin homologación concluida el servicio no se programa. Concluida, el servicio muestra «Homologación lista». |
| SOMA | Seguridad, salud ocupacional y medio ambiente. Rol que gestiona la homologación (REQ-056); no ve montos. |
| DC / SI / CA | Tipo de instalación: Doméstico Comercial / Servicio Industrial / Canalizado. |
| Usuario líder | Coordinadora de Operaciones de Mantenimiento e Inspecciones (Cinthia). |
| Lote de importación | Cada carga del Excel de asignados de Solgas (REQ-050), con código L-AAAAMMDD-NN. Crea los servicios nuevos (pendientes, sin ficha y con la base por confirmar), actualiza los datos de Solgas de los existentes y los marca «por revisar»; STAND_BY y lo que no cambió se omiten. |
| Base por confirmar | Base que la importación sugiere desde el código de acta (CTL, CTN o CTS) y que el analista confirma (o corrige) en la ficha. No se deduce de la provincia. |
