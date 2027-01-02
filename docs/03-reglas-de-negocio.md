# Reglas de negocio

Fuentes: Informe Rev. 4 (secciones 3, 7, 10, 11 y 13), Contrato N.° 351 Solgas–CITEC, Excel «PROYECTO OPERACIONES CITEC» (comentarios y notas de la hoja PROYECTO) y contrato DC-CONT-2026-CITEC-01.

## 1. Las cinco reglas obligatorias

| N.° | Regla | Validación en el sistema | Tipo |
|---|---|---|---|
| R1 | Ningún servicio inicia sin prevalorización | No se programa ni se registra inicio sin versión PRELIMINAR. Sin excepciones. | Bloqueo |
| R2 | Todo adicional tiene sustento y autorización | Adjunto obligatorio. Si requiere autorización del cliente, queda PENDIENTE hasta adjuntarla. | Bloqueo |
| R3 | Valorización actualizada en máximo 12 h | Reloj desde la culminación (en un servicio de varios días, desde el cierre del último día: REQ-057). A las 12 h: alerta por correo a analista y Coordinación, marca «fuera de plazo», indicador por analista. | Alerta + indicador |
| R4 | Coordinación valida antes de facturar | Solo el rol Coordinación (usuario líder) pasa a FINAL. Sin FINAL no hay monto presentado. | Bloqueo |
| R5 | Toda diferencia se identifica y justifica | Δ1 = final − preliminar, Δ2 = presentado − final, Δ3 = aprobado − presentado. Si Δ ≠ 0, se exigen un motivo del catálogo y un comentario. | Bloqueo |

### Regla del sistema: homologación antes de programar (REQ-056)

Cambio de alcance acordado con CITEC (reunión del 28/11/2026). **Un servicio que requiere homologación no se programa, reprograma ni reasigna a cuadrilla o día hasta que su homologación esté «Concluida».** Igual que R1, se valida en el servidor (`programar`, `reprogramar` y `reasignar` responden 409 con el mensaje «El servicio requiere homologación y aún no está concluida…»); la interfaz además desactiva esas acciones. Si R1 tampoco se cumple, se informa primero R1.

## 1.1 Homologación (REQ-056)

- Algunas instalaciones exigen documentación de acceso. En el servicio se marca «requiere homologación»; al marcarlo queda en **Elaborado**.
- El **analista** (y el supervisor, Gerencia o Coordinación) registra los **requisitos** que pide la homologación: descripción y, si hace falta, observación y archivo de sustento (el archivo queda también en los documentos del servicio). Un requisito no se borra: se **anula con motivo** y deja de contar.
- El **SOMA** (seguridad, salud ocupacional y medio ambiente; rol propio, por base) lleva cada requisito hasta concluirlo y mueve el estado. Gerencia y Coordinación pueden hacer todo.
- **Cada requisito tiene su propio estado** (REQ-072), con el mismo flujo que la homologación; la observación del requisito es su comentario. «Observado» y reabrir un requisito concluido exigen comentario.
- **El estado de la homologación se calcula con el de sus requisitos vigentes** (sin anular): si todos están Concluidos, la homologación pasa sola a **Concluido**; si no, toma el más urgente: Observado, Levantamiento de observaciones, Pendiente de homologación o Elaborado. Sin requisitos, Elaborado.
- También se puede **cambiar a mano** el estado de la homologación, con las mismas transiciones, y se aplica a los requisitos que corresponden: «Enviar/Reenviar a homologación» pasa a Pendiente los Elaborados y los de Levantamiento; «Observado» (comentario obligatorio) pasa a Observado los Pendientes; «Iniciar levantamiento» pasa a Levantamiento los Observados. No se concluye a mano: concluye sola cuando todos los requisitos están concluidos.
- Estados y transiciones válidas (función compartida `errorCambioHomologacion`, con pruebas):

  | Desde | Puede pasar a |
  |---|---|
  | Elaborado | Pendiente de homologación (exige al menos un requisito) |
  | Pendiente de homologación | Observado (con comentario obligatorio) · Concluido |
  | Observado | Levantamiento de observaciones |
  | Levantamiento de observaciones | Pendiente de homologación · Concluido |
  | Concluido | Levantamiento de observaciones (reabrir: solo Gerencia o Coordinación, con motivo) |

- **Concluida no admite cambios**, salvo que Gerencia o Coordinación la reabran (un requisito o la homologación completa), con motivo. Al reabrir, el servicio deja de estar listo y vuelve a bloquearse la programación. El SOMA no reabre.
- Concluida, el servicio muestra la etiqueta **«Homologación lista»** (bolsa, ficha, Gantt, nota diaria y formatos de programación).
- Cada requisito, cambio de estado (manual o calculado) y comentario queda en el **historial del servicio** y en la **bitácora**.
- Con la homologación ya en curso (después de «Elaborado»), solo Gerencia o Coordinación pueden quitar la marca «requiere homologación».
- El SOMA no ve montos: ni valorizaciones, adicionales, tarifas, materiales, reportes ni el tablero (la API responde 403). Ve la bolsa, la ficha (solo el resumen), la programación, instalaciones y cuadrillas.

## 2. Maestros

- **Tarifa con vigencia:** una tarifa nunca se sobrescribe. Un cambio crea una nueva vigencia (desde–hasta, con la adenda de referencia). Lo ya valorizado conserva su tarifa.
- **Misma tarifa en las tres bases**, salvo la movilización, que depende de la distancia.
- **Tarifas contractuales vs. no contractuales:** las partidas del Anexo 2 usan la tarifa del contrato y no se editan en el servicio. Lo no contractual («Otros» y suministros comprados) usa costo de compra × factor de rentabilidad, con tipo de cambio.
- **Inactivos:** un escenario o partida inactiva no aparece en servicios nuevos, pero se conserva en el historial.
- **Capacidad del tanque ≠ escenario:** la capacidad es un dato de la instalación. Elige la partida correcta (por ejemplo, pintado de 500 o de 1,000 gal) y multiplica por el número de tanques.
- **Moneda:** el contrato está en USD sin IGV. Se guarda en USD (o en soles si la partida se pactó en soles) y se muestra en ambas monedas con el tipo de cambio diario e histórico. El IGV es 18 %.

## 3. Asignación (servicio)

- Unidad de control: **el servicio lo identifica el código de acta de Solgas**, que es único (un código repetido se rechaza, aunque el servicio anterior esté anulado: ese se **reactiva** con motivo desde Servicios → «Anulados», REQ-137). La OT no identifica al servicio ni se registra (REQ-051, reunión del 28/11/2026); solo se imprime en el expediente del acta, donde son los 8 dígitos finales del código (REQ-149).
- La fecha límite es **opcional** (REQ-054, reunión del 28/11/2026): Solgas asigna muchos servicios sin ella y el analista la completa cuando Solgas la confirma. Mientras falte, el servicio queda marcado «Sin fecha límite» (se puede filtrar en la bolsa) y **no cuenta** para vencidos, «vence hoy», «por vencer», semáforo, avisos por correo ni reportes de vencimiento; el tablero informa cuántos abiertos están sin ella. Completarla no pide motivo; el cambio queda en el historial. Una fecha límite registrada se puede cambiar, pero no dejar vacía.
- Selección en cascada: actividad → solo sus escenarios → solo las partidas del escenario (con las obligatorias marcadas). No se agregan partidas de otro escenario salvo como **adicional**.
- La reprogramación, la cancelación y la reasignación siempre llevan un motivo e historial. La fecha anterior nunca se borra.

### Codificación de acta (comentario del Excel)

El código de acta **lo asigna Solgas** y llega tal cual (importado de su Excel o pegado a mano): **el sistema no lo genera**. Solo se exige que no esté vacío, que no tenga espacios y que no pase de 80 caracteres; se guarda en mayúsculas. Su forma habitual es:

`N.° instalación` (8 dígitos, o **serie del tanque** en Rotación, Cambio de válvulas y Recertificación, a veces con un sufijo como `A_`) + `código de servicio` + `activo` + `base` + 8 dígitos finales

Es decir: los últimos 17 caracteres son 9 letras y 8 dígitos; lo anterior es el identificador. Del código **se sugieren** la base (el usuario la confirma), el tanque (si el identificador es la serie de un tanque de la instalación) y el código de servicio y el activo. Si el código no tiene esa forma, se acepta igual y esos datos se eligen a mano: el formato nunca bloquea un código de Solgas. Los 8 dígitos finales no se guardan aparte.

| Elemento | Valores |
|---|---|
| Código de servicio | MPV (preventivo), MCP / MCE (correctivo), INS (inspección), CVL (cambio de válvulas), RCT / RCI (recertificación), ROT (rotación), IAS (inyecto asistido), OTS |
| Activo | INT (instalación), TNQ (tanque), MRE |
| Base | CTL (Lima), CTN (Norte), CTS (Sur) |

Ejemplos de forma (valores ficticios): `6XXXXXXX` + `MCP` + `INT` + `CTS` + `5XXXXXXX`, y `TXXXXXXX` + `CVL` + `TNQ` + `CTL` + `2026XXXX`.

> Por confirmar: la diferencia entre MCP y MCE, entre RCT y RCI, y qué significa MRE.

### Escenario como recargo horario (Excel)

En la ficha del Excel, el «escenario» también se usa como condición horaria, con recargo automático sobre la mano de obra:

- «nocturno» / «noche»: +20 %
- «domingo» / «feriado»: +50 %
- otro texto: sin recargo

> **Resuelto en la segunda reunión (26/11/2026):** los escenarios de alcance (E1, E2, E3) del Informe Rev. 4 **se descartan**. El flujo es N.° de instalación → actividad principal → código de acta → actividades secundarias (de la «ayuda memoria» por actividad y capacidad). El «escenario» queda solo como **condición horaria**, con recargos **configurables** por Gerencia y Coordinación.

## 4. Prevalorización y valorización

- Ingreso estimado = A (partidas del contrato) + B (materiales facturables) + C (Otros cobrables).
- Costo estimado = mano de obra + equipos + todos los materiales + C + D (Otros no cobrables).
- Margen = ingreso − costo.
- La versión 1 (PRELIMINAR) es de solo lectura. Cada cambio posterior crea una versión nueva.
- **Eliminar una versión que sobra (REQ-142):** a pedido de CITEC, Operaciones puede eliminarla con motivo; la bitácora guarda la copia completa. No se elimina una FINAL ni una por validar, ni la que tiene gastos de días trabajados o avances de la app, ni si ya hay monto presentado. La PRELIMINAR solo se elimina si es la única y el servicio no está programado ni iniciado (R1).
- **Estados:** BORRADOR → PRELIMINAR → EN EJECUCIÓN → EN ACTUALIZACIÓN → POR VALIDAR → FINAL (o OBSERVADA, con comentario obligatorio) → PRESENTADA / APROBADA / FACTURADA (las de Administración son de la Fase 4).
- **Tolerancia** estimado vs. final configurable (10 % por defecto). Si se supera, el servicio se marca para revisión. El uso exacto del «10 %» (margen, contingencia o tolerancia) **está por confirmar con la Jefatura**.

### Estructura de la ficha de control operativo (Excel)

- **A. Suministros:** compra de suministros (costo de compra × factor).
  - **Kit de materiales (REQ-063):** cada actividad principal tiene un kit por rango de capacidad (material, cantidad por tanque, facturable a Solgas). La ficha propone sus materiales según los tanques del servicio (cantidad por tanque × tanques del rango; si la instalación no tiene tanques, solo lo que aplica a cualquier capacidad, × 1) y el analista los acepta o descarta. Un material no facturable entra como costo de CITEC, sin ingreso. Los rangos de un mismo material no se cruzan. El requerimiento suma, por servicio, los suministros de la **última versión de la ficha, aunque siga en borrador** (REQ-141), y lo del kit que esa ficha aún no refleja (ni está en sus líneas ni lo aceptó o descartó el analista). Incluye los servicios por ejecutar programados en el rango y los que tienen prevalorización pero aún no tienen fecha (estos, al final del reparto del stock). Las actividades y facilidades de la ficha (B.2 y B.3) van en una lista aparte, sin stock; la mano de obra no se pide.
  - **Stock por base (REQ-067):** cada base registra conteos físicos de sus materiales (uno a uno o desde Excel). Cada conteo queda en el historial y el último (por fecha de conteo; a igual fecha, el último registrado) es el stock vigente; un conteo errado se corrige con otro o se anula con motivo. Cada material puede tener un stock mínimo por base: si el stock vigente (sin conteo, cero) queda por debajo, se marca «bajo el mínimo» y se avisa por correo a la base (analistas y Coordinación), una vez al día hábil. El requerimiento de materiales compara lo que piden los servicios de cada base con su stock: faltante = lo requerido − el stock (nunca negativo), valorizado en USD con el costo vigente del material (en soles, con el tipo de cambio de venta vigente; sin precio, no se valoriza); «Solicitar» se marca si hay faltante o si, atendido el requerimiento, el saldo queda bajo el mínimo.
  - **Movimientos de almacén (REQ-116):** el stock vigente es el último conteo más los ingresos y devoluciones y menos las salidas posteriores. Un movimiento de fecha anterior al último conteo no lo cambia.
  - **Carga de ingresos desde Excel (REQ-157):** un solo archivo sirve para todas las bases y cada quien carga solo en las suyas. Con un error no se guarda ninguna fila. Un ingreso ya registrado (misma base, fecha, material, cantidad y guía) no se repite; la misma guía con otra cantidad es un error y se corrige anulando el ingreso anterior.
- **B. Servicio:**
  - B.1 mano de obra (técnico, ayudante, ingeniero de seguridad, recargo horario)
  - B.2 actividades (partidas del contrato)
  - B.3 facilidades y otras actividades (transporte, grúa, andamios y otros)
  - Los bloques cambiaron el 29/12/2026 a pedido de CITEC (REQ-135). El sistema sigue distinguiendo por dentro la movilización, la grúa y los otros, porque cada uno tiene su regla de cobro.
- **Totales:** total en USD sin IGV, IGV y total con IGV.
- **Costos internos (REQ-134):** el costo de compra solo se ve en el sistema. El PDF y el Excel de la prevalorización y de la valorización, que recibe Solgas, llevan precios y totales, nunca costos.
- **Documentos de sustento** (16 tipos marcables): O/S de Solgas, presupuesto, informe técnico, memoria fotográfica, acta de entrega operativa, acta de hermeticidad, guía de remisión, pantalla Osinergmin, etc.
- **Control Solgas:** N.° AFI / gasto, tipo de trabajo, Solped, orden de compra y hoja de entrada (HES). Implementado en REQ-068 (sección 4.2).

### 4.1 Registro diario que alimenta la valorización (REQ-058)

Cambio de alcance acordado con CITEC (reunión del 28/11/2026, revisado por la jefatura). **La valorización se arma con lo registrado en los días trabajados**, para cobrarle a Solgas.

- **Por cada día trabajado** (pestaña Ejecución, «Registro diario») se registran:
  - **lo realizado**, al cerrar el día (obligatorio en la interfaz), y las **horas ejecutadas** (si no se indican, las que hay entre el inicio y el cierre reales, hasta 24);
  - **lo gastado**: horas-hombre (persona y perfil de mano de obra; la persona propone su perfil), movilización, repuestos (material), grúa y otros, con archivo de sustento opcional.
- Un gasto se registra solo en un día **en curso o cerrado**. Guarda la **foto del costo**: el del perfil o el precio del material **vigente en la fecha del día** (o el costo que se indique). Nunca se borra: se **anula con motivo**.
- Cada gasto va a una sección de la ficha y **se cobra con precio = costo × factor de la versión**, como toda línea no contractual:

  | Gasto | Sección | Se cobra por defecto |
  |---|---|---|
  | Horas-hombre | B.1 mano de obra (cantidad = horas, con recargo horario) | Sí |
  | Movilización | B.3 facilidades y otras actividades | Sí |
  | Repuesto | A. suministros | Si el material es facturable |
  | Grúa | B.3 facilidades y otras actividades | No (requiere aprobación de Solgas, sección 5) |
  | Otros | B.3 facilidades y otras actividades | No (ídem) |

  «Se cobra» se puede cambiar en cada gasto. La grúa y los otros exigen un costo mayor que cero.
- **Al cerrar cada día**, sus gastos entran como líneas «Registro diario» («Día 2 (21/11): …») a la **versión abierta** de la valorización (en actualización u observada). Si la última versión es la PRELIMINAR, se abre la siguiente (copia las líneas y los adicionales autorizados, igual que «Nueva versión»). La **PRELIMINAR nunca se toca**; a una versión **por validar o final no se le incorpora nada**: lo pendiente entra en la versión siguiente. Un gasto registrado o anulado en un día ya cerrado se refleja de inmediato en la versión abierta.
- La incorporación es **idempotente**: agrega solo lo que no está en ninguna versión (como los adicionales). Un gasto anulado deja su línea como **no realizada** (no se borra y no suma). Una línea del registro diario no se quita de la versión: se anula el gasto en su día.
- Cuando entran las primeras horas-hombre o movilización reales, las líneas **estimadas** de mano de obra y movilización que venían de la prevalorización quedan **no realizadas** (se conservan; la diferencia Δ1 lo refleja). Si el analista vuelve a marcar alguna como realizada, no se toca de nuevo.
- **No se envía a validación** una versión mientras queden días programados o en curso (409).
- **El plazo de 12 h para valorizar empieza al cerrar el último día** (REQ-057, R3).
- El SOMA no ve el registro diario (lleva costos).

Ejemplo de dos días (valores ficticios; factor 1.3, tipo de cambio 3.8). PRELIMINAR: técnico estimado 8 H-H × 20 USD, movilización estimada 100 USD y un material.

| Día | Gasto | Línea en la versión 2 | Precio unitario |
|---|---|---|---|
| 1 | 9.5 H-H de técnico (20 USD) | B.1 «Día 1 (20/11): Técnico» | 26 USD, con recargo horario |
| 1 | Movilización S/ 380 | B.3 «Día 1 (20/11): Camioneta…» | S/ 494 |
| 1 | 2 válvulas (precio vigente el 20/11: 50 USD) | A «Día 1 (20/11): …» | 65 USD |
| 2 | Grúa S/ 900, no cobrable | B.3 «Día 2 (21/11): Grúa…» | solo costo |

Al cerrar el día 1 se abre la versión 2 con las tres primeras líneas, y el técnico y la movilización estimados pasan a no realizados; al cerrar el día 2 la grúa entra en la misma versión 2 y empieza el reloj de 12 h.

### 4.2 Acta de liquidación y control Solgas (REQ-068)

Con la valorización FINAL el servicio se liquida con Solgas: se le envía el acta (o el informe) y Solgas emite la orden de compra y la hoja de entrada (HES).

- **Datos de Solgas por servicio:** fecha de envío del acta o informe, N.° de AFI o gasto, tipo de trabajo, Solped, orden de compra y HES. Todos son opcionales y se registran a medida que Solgas los emite.
  - Solo con **valorización FINAL** (monto final registrado): antes no hay acta ni datos (409). Un servicio anulado no se edita.
  - Los registran los roles de operación (Gerencia, Coordinación, supervisor y analista), los mismos que registran los montos presentado y aprobado. Administración los ve; el SOMA no (no ve montos).
  - La fecha de envío no puede ser posterior a hoy. Los códigos: hasta 40 caracteres (tipo de trabajo, 120), sin saltos de línea; un texto vacío quita el dato.
  - **Corregir o quitar un dato ya registrado pide motivo** (agregar uno nuevo, no). Cada cambio queda en la bitácora (acción «Datos de Solgas») con el antes, el después, el motivo y el usuario.
- **Estado de liquidación** (la etapa más avanzada; los filtros no se superponen):

  | Estado | Cuándo |
  |---|---|
  | Por enviar | Valorización FINAL, no cancelado y sin fecha de envío, orden de compra ni HES |
  | Enviado | Con fecha de envío, sin orden de compra ni HES |
  | Con orden de compra | Con orden de compra, sin HES |
  | Con HES | Con HES |

  La bolsa de servicios filtra por este estado. El panel de inicio muestra las **actas por enviar** y el **monto por liquidar** (suma del monto final de esas actas, USD sin IGV). Es un acumulado: respeta la base y el lote, pero no el mes; no cuenta anulados ni cancelados.
- **Acta de liquidación (PDF):** se arma con la **última versión FINAL** (la que fijó el monto final), con los precios, el tipo de cambio y las líneas tal como quedaron congelados en ella.
  - Cabecera: fecha de emisión (la de envío si está registrada; si no, hoy), base, N.° de instalación, cuadrilla, código de acta, fecha de ejecución, cliente a facturar (SOLGAS S.A.), cliente atendido, capacidad y serie de los tanques, dirección, distrito, actividad, INF/ACTA (los documentos adjuntos cuyo tipo empieza por «Informe» o «Acta») y zona de movilización.
  - Cuerpo en USD, solo lo que se cobra (cobrable y no marcado como no realizado), en cinco grupos: servicios (partidas del contrato), materiales facturables (los de la prevalorización), materiales adicionales (agregados después), movilización (B.2) y adicionales (mano de obra, grúa, otros, partidas adicionales autorizadas y el recargo horario). La suma es el ingreso de la versión.
  - Totales: total sin IGV en US$, tipo de cambio de la versión, total sin IGV en soles y el monto liquidado registrado (el presentado).
  - Documentos de sustento: todos los tipos activos del catálogo, marcados los que tienen un archivo vigente adjunto.
  - Firmas: CITEC (responsable, DNI y cargo en blanco, para llenar a mano: el sistema no imprime datos personales) y SOLGAS S.A. con la clasificación (AFI o gasto), el N.° de AFI o gasto, el tipo de trabajo, la Solped, la orden de compra y la HES.

### 4.3 Expediente del acta de liquidación (REQ-099)

El módulo **Acta de liquidación** arma el expediente completo que se envía a Solgas, en un solo PDF. Convive con el acta de la sección 4.2 (un PDF corto que sale de la ficha): el expediente es el documento de entrega.

- **Qué servicios entran:** los ya ejecutados (ejecutado, culminado o más avanzados) y no anulados. El expediente se puede **armar desde que el servicio está ejecutado**; el **PDF definitivo solo se genera con valorización FINAL** (antes responde 409). La vista previa funciona siempre.
- **Acceso:** módulo de acceso restringido (REQ-096). Por defecto entran Gerencia, Coordinación y Administración; Gerencia lo cambia por rol en Usuarios.
- **Partes del expediente, en este orden:**
  1. Carátula «Acta de liquidación de trabajo» (generada).
  2. Cotización (generada), con el modelo de Solgas: materiales, mano de obra, facilidades y actividades recurrentes. Si se subió el **sustento económico**, va enseguida (REQ-149).
  3. Informe técnico (generado): información del cliente, tipo de instalación, tanques, accesorios, fotos de los trabajos y conclusiones. La plantilla es una sola; cambian el título y la actividad.
  4. Los demás anexos escaneados, tal cual se suben: acta de entrega operativa, PSSR, informe de inspección, consideraciones normativas, hermeticidad, documentos de seguridad u otros.
  5. Legajo del ingeniero que firma (opcional por acta).
- **OT (REQ-149):** son los **8 dígitos finales del código de acta** y se puede corregir. Si el código no tiene la forma de Solgas, queda como dato que falta.
- **Datos:** lo que el sistema sabe se llena solo y **todo es editable**; la corrección vale solo para esa acta y no cambia los maestros. Lo que falta se **sombrea** en la pantalla y en la vista previa, nunca en el PDF definitivo. Dos excepciones que sí actualizan el maestro: el RUC escrito en un acta se guarda en la instalación si no tenía uno, y el botón «Actualizar en el tanque» guarda el fabricante y los accesorios en el tanque.
- **Cotización:** las líneas, cantidades y montos salen de la **última versión FINAL** y no se editan aquí (la valorización no cambia). Solo se reagrupan: suministros → materiales; mano de obra → mano de obra; facilidades y otros → facilidades; lo demás → actividades recurrentes. El analista puede mover una línea de grupo en esa acta.
- **Nota al pie de la cotización (REQ-149):** es opcional. Las líneas que explica se marcan con «( * )» y la nota sale debajo del total. Si hay líneas marcadas y no hay nota, el acta lo señala como dato que falta.
- **Accesorios del tanque:** ocho accesorios (válvula de llenado, medidor, seguridad, drenaje, multiválvula, exceso de flujo de retorno y de bypass, y «Val 3») con marca, código, serie y mes/año de fabricación. Se registran una vez en el tanque y se actualizan cuando se cambia una válvula.
- **Rotación (REQ-149):** el acta lleva dos tanques. El **retirado** es el tanque del servicio (el código de acta lleva su serie). El **nuevo** se elige entre los otros tanques activos de la instalación o, si todavía no está en el maestro, se escriben sus datos en el acta (no crea el tanque). La tabla de tanques muestra los dos; los accesorios y los datos que faltan son solo los del nuevo.
- **Dos formatos de informe (REQ-153):** el **corto** (6 secciones) y el **largo** (13 secciones), que es el de inspección y mantenimiento. El formato lo dice la plantilla de la actividad y se puede cambiar en una acta. Sin plantilla, corto. Preventivo, correctivo e inspección usan el largo. El largo agrega:
  - **5. Accesorios en redes** y **6. Equipos de la instalación:** tablas por tipo, con uno o más por instalación. Se guardan en la instalación con el botón «Actualizar en la instalación»; lo corregido en un acta vale solo para ella. Lo que no está registrado sale con «-». Falta un dato solo si no hay ningún accesorio en redes.
  - **7 a 10. Fotos por sección:** establecimiento, elementos, trabajos e instalación. La sección viene de la plantilla; lo agregado a mano o desde la app entra como trabajo y se puede cambiar. Los trabajos salen agrupados por tanque y al final los de toda la instalación. Una sección sin fotos no se imprime y las demás conservan su número.
  - **Elementos sin foto:** se marca «no cuenta con dicho elemento» o «elemento inaccesible»; el informe lo dice y deja de contar como foto pendiente. Si después llega una foto, la marca se quita sola. Un video no se marca así.
  - **12. Recomendaciones** y **13. Observaciones generales:** por zona y por equipo. Vacías, dicen «NINGUNA»; un equipo que la instalación no tiene dice «NO APLICA».
- **Fotos:** por grupos, cada uno con su descripción editable. El informe pone **dos fotos por hoja** (antes y después). Máximo **400 fotos** por expediente (REQ-149); JPG, PNG o WebP de hasta 8 MB (la web las reduce antes de subirlas).
- **Conclusiones (sin IA):** «Proponer conclusiones» arma el texto con una frase fija de apertura, la **frase para la conclusión** de cada partida valorizada (campo del maestro de partidas) y una frase fija de cierre. La actividad sin frase entra como «Se realizó: …» y queda señalada para que el analista la redacte. El analista edita el resultado. Si la plantilla de la actividad tiene conclusiones, se proponen esas; en una rotación, `{retirado}` y `{nuevo}` se cambian por la serie de cada tanque.
- **Documentos de sustento:** la lista fija de 16 del formato. El sistema marca la cotización (2) siempre, la memoria fotográfica (5) si hay fotos y la casilla de cada anexo: informe de inspección (3), consideraciones normativas (4), entrega operativa (9), hermeticidad (11) y «Otros» (16) para PSSR, seguridad y lo demás. El analista corrige las marcas.
- **Firmantes:** biblioteca con datos, **firma escaneada** y legajo (currículum, habilidad, certificados, con fecha de vencimiento opcional). En cada acta se elige al responsable de la EECC, al responsable de la cotización y al ingeniero del informe. **Excepción a «no imprimir datos personales»:** por pedido del cliente (23/12/2026) el expediente imprime nombre, DNI, cargo, colegiatura y firma escaneada de los firmantes elegidos.
- **Versiones:** cada «Generar PDF» guarda una versión nueva (número, páginas, fecha y usuario); las anteriores se conservan y se pueden descargar. Si el expediente cambia después, vuelve a «En armado» hasta generar de nuevo. El PDF puede pesar hasta **200 MB** (REQ-149); los archivos que se suben siguen con su límite de 20 MB.
- **Estado del expediente:** sin empezar → en armado → generado → enviado (cuando el servicio tiene fecha de envío a Solgas, sección 4.2).
- **Word:** se descarga un Word editable con las partes generadas (carátula, cotización e informe). No se guarda ni reemplaza al PDF, y no incluye los anexos ni el legajo.
- **Avisos antes de generar (REQ-154):** el acta señala lo que Solgas suele observar. **No impiden generar el PDF**; los que había quedan en la bitácora de la versión.
  - **Número de cotización repetido:** está en la valorización o en el acta de otro servicio no anulado. Dos versiones del mismo servicio pueden compartirlo.
  - **Precio sobre el contrato:** la línea cobra más que la tarifa de su partida contractual vigente en la fecha con que se valorizó. Si las monedas difieren, se compara con el tipo de cambio de la versión. Los materiales y las líneas sin partida no se comparan: el maestro guarda su costo, no un precio de contrato.
  - **Hospedaje o alimentación:** alguna línea los cobra. Dice también si falta el sustento económico.
- **Nada se borra:** fotos, grupos, anexos y documentos del legajo se **retiran** (quedan guardados y en la bitácora). Un PDF protegido o dañado entre los anexos detiene la generación con un mensaje que nombra el archivo.

## 5. Otros (no contractual)

- Ningún «otro» se registra sin costo.
- Si es cobrable, suma al ingreso y requiere la aprobación de Solgas. Sin aprobación no se programa, o pasa a no cobrable con el visto del usuario líder.
- Si no es cobrable, solo suma al costo, pero queda mapeado.
- La grúa requiere plan de izaje, operador y rigger certificados, certificado de operatividad, SOAT y póliza vigentes.
- Mínimo dos cotizaciones por «otro».
- **Servicios contratados a terceros (REQ-147, fuera del contrato):** en B.3 hay tres tipos: **servicio por cuarta categoría**, **contratación a otra empresa** y **alquiler de grúa**. Cada línea guarda el costo del proveedor (en su propia moneda), el precio a Solgas, el proveedor y una **descripción adicional**; la pantalla muestra el **margen**.
  - El costo, el proveedor, la descripción adicional y el margen son **internos**: no salen en la prevalorización (PDF o Excel) que recibe Solgas.
  - La grúa puede elegirse como partida del tarifario: el precio a Solgas toma la **tarifa vigente** y se puede corregir. Sin partida ni precio, el precio es costo × factor.
  - Excepción a «ningún otro se registra sin costo»: el **costo de la grúa puede quedar por negociar** al pedirla. Se exige antes de enviar la valorización a validación.
- **Grúa pedida y contratada (REQ-147):** un servicio **pide grúa** si la última versión de su ficha tiene una línea de grúa (alquiler de grúa, o una partida o facilidad cuyo nombre la menciona). Mientras nadie la contrate y el servicio no se haya ejecutado, **Gerencia** la ve en la campana del sistema y recibe un correo por servicio (configurable). **Gerencia, Coordinación o el analista** la marcan como contratada, con proveedor y nota; quitar la marca pide motivo. Todo queda en la bitácora. La grúa se pide, se contrata y se consulta **solo en B.3 de la prevalorización**: la ficha del servicio no tiene una sección aparte (indicación del 02/01/2027).
- El **requerimiento de materiales** lista lo contratado con su tipo, su descripción adicional y si la grúa está contratada o por contratar.

### Informe de campo y OK del analista (REQ-148, REQ-151, REQ-158, fuera del contrato)

- El informe lo llena y lo envía **cualquier técnico** de la cuadrilla. El líder inicia y cierra el día y registra los gastos.
- Al terminar **cada día de trabajo**, la cuadrilla envía el informe de ese día, con al menos una foto suya. En el último van además las obligatorias de la plantilla.
- **Sin el OK del analista, la app no cierra el día.** El OK es **uno por cada día trabajado** (indicación de CITEC del 31/12/2026; antes era uno por servicio). Lo que ya tiene el OK no se cambia desde la app. Lo dan los analistas de la base y Coordinación, que también lo pueden **devolver** diciendo qué falta. Devuelto, se corrige y se envía otro; todos los envíos se conservan.
- **Sin señal:** el técnico llama al analista y registra en la app quién le dio el OK. Con eso puede cerrar. Queda en la bitácora que fue por falta de señal, con ambos nombres y la hora, y el analista lo **confirma** en el sistema cuando le llega.
- Cerrar un día sin ejecutarlo, o cerrar desde la oficina, no pide el OK. Desde la oficina siguen mandando las fotos obligatorias o un motivo (REQ-125).

### Reporte de personal (REQ-152, fuera del contrato)

Solo para **Gerencia y Coordinación** (`/reportes/personal`), por día, semana (lunes a domingo) o mes. Es de lectura.

- **Qué cuenta:** los días en que la persona está asignada. No cuentan los días anulados o reprogramados ni los servicios anulados o cancelados.
- **Horas ejecutadas de una persona en un día:** las horas-hombre que se registraron a su nombre; si no hay, las horas ejecutadas del día. Un día sin ejecutar suma 0.
- **Ocupación:** (horas ejecutadas + horas programadas que faltan) ÷ (días laborables × jornada). Un período que sigue más allá de esta semana se mide hasta el domingo: lo que aún no se programa no es falta de trabajo.
- **Señales:** sin horas es «Sin asignación»; por debajo del mínimo, «Poca asignación»; sobre 100 %, «Más de su jornada».
- **Parámetros:** jornada normal (8 h), días laborables por semana (6) y mínimo de ocupación (50 %).
- **Usuarios del sistema:** cuenta lo que cada usuario registró según la bitácora y en cuántos días. No mide horas de trabajo.

## 6. Programación (prioridad nueva; ver [05-cronograma-repriorizado.md](05-cronograma-repriorizado.md))

- **Bolsa de servicios:** una fila por servicio (instalación + actividad). Hoy hay 511: Norte 275, Sur 140 y Lima 96.
- **Capacidad:** 2 servicios por día por cuadrilla, 6 días por semana (parámetro).
- **Capacidad de las cuadrillas (REQ-065, fuera del contrato):**
  - Cada cuadrilla puede tener su **capacidad en servicios por día** (1 a 20, en Maestros → Cuadrillas, con bitácora); sin ella usa el parámetro «Servicios por cuadrilla por día» (`CAPACIDAD_CUADRILLA_DIA`, 2). Los **días laborables por semana** son otro parámetro (`DIAS_LABORABLES_SEMANA`, 6: de lunes a sábado; con 5, de lunes a viernes).
  - Un servicio **cuenta en cada día** que tiene programado, en curso o ejecutado (no los reprogramados ni anulados, ni los servicios anulados o cancelados).
  - Al programar, agregar o reprogramar un día en que la cuadrilla **ya llegó a su capacidad**, se **avisa y no se bloquea** (la advertencia queda en la respuesta y en el historial).
  - La **programación semanal** (Gantt) muestra por cuadrilla y día los servicios frente a la capacidad («2/2»), el **total de la semana** frente a la capacidad semanal (capacidad diaria × días laborables) y el **% de uso**, y resalta la **sobrecarga** (un día por encima de la capacidad, o la semana por encima de la capacidad semanal). Un día no laborable no suma capacidad: sus servicios se cuentan y se muestran aparte.
  - Los servicios abiertos con fecha programada (o un día por trabajar) en la semana y **sin cuadrilla** se listan aparte como **«por asignar»**; no cuentan en la capacidad de ninguna cuadrilla.
- **Horario contractual:** lunes a sábado de 7:00 a 18:00. Fuera de ese horario se marca como «coordinado con Solgas».
- **Turno de madrugada (REQ-091):** un turno puede terminar al día siguiente (22:00–02:00). Solo el último turno del día puede cruzar la medianoche, sin alcanzar el primero; sus horas cuentan completas y queda fuera del horario contractual.
- **Cuadrilla:** pertenece a una base y tiene un líder. Un servicio con fecha y sin cuadrilla queda «por asignar».
- **Semáforo:** vencido / programación vencida / vence en ≤ 7 días / vence en ≤ 30 días / sin fecha límite.
- **Reprogramación:** motivo de catálogo (categoría, responsable, acción sugerida, plazo). El contador sube en +1. Con 2 reprogramaciones se escala al supervisor de Solgas; con 3, a gerencia.
- **Plan de acción y escalamiento (REQ-064, fuera del contrato):**
  - Cada motivo de reprogramación tiene su **plan**: categoría (Cliente final, Solgas, CITEC interno, Seguridad, Externo, Otro), responsable de la acción (texto libre), acción sugerida y plazo para reprogramar (1 a 30 días). Se edita en Maestros → Catálogos, con bitácora.
  - Al reprogramar (el servicio o un día) se registra **obligatoriamente la acción tomada o el compromiso**; queda en el historial con el motivo.
  - **Escalamiento** por parámetros: al supervisor de Solgas desde la reprogramación N.º `ESCALAR_SUPERVISOR_DESDE` (2) y a Gerencia desde la N.º `ESCALAR_GERENCIA_DESDE` (3); 0 lo desactiva. Al **alcanzar** un nivel, el historial lo indica y se avisa por correo (una vez por servicio y nivel): desde el del supervisor, a Coordinación y a los analistas de la base (el supervisor de Solgas no es usuario: Coordinación escala); desde el de Gerencia, también a Gerencia.
  - **Requiere acción** un servicio abierto (pendiente, programado, reprogramado u observado; no anulado) que esté **vencido** (fecha límite pasada; sin fecha límite no vence), con la **programación vencida** (programado o reprogramado con su primer día por trabajar ya pasado) o **reprogramado** (al menos una vez).
  - **Reprogramar a más tardar** = la fecha que no se cumplió + el plazo del motivo de la última reprogramación: si la programación ya pasó, desde el día programado; si no, desde el día que movió la última reprogramación. Está **fuera de plazo** si la nueva fecha (o hoy, si aún no se reprograma) pasa esa fecha. Sin reprogramaciones no hay motivo: la pantalla sugiere el paso siguiente (reprogramar con motivo, o programar / coordinar una nueva fecha límite).
- **Programación por días (REQ-057, reunión del 28/11/2026, revisado por la jefatura):**
  - Al programar se indican la **fecha y hora tentativas de inicio y de fin**, la **cantidad de días** y los **días a trabajar**, cada uno con su horario (por defecto, el del inicio y fin tentativos). Los días **no tienen que ser seguidos**: se eligen desde la **fecha de asignación** (antes, 400). La **fecha límite es una referencia** (REQ-136, a pedido de CITEC): un servicio vencido se puede programar; los días que la pasan se avisan y el aviso queda en el historial. Un día fuera del inicio y fin tentativos también solo se avisa. Las fechas no se repiten y la cantidad de días debe coincidir con los días elegidos (1 a 60).
  - Siguen valiendo R1 (sin PRELIMINAR no se programa), la homologación concluida (REQ-056), la prioridad (REQ-055), el aviso de capacidad de la cuadrilla (por cada día) y el horario contractual (si un día empieza antes o termina después, se marca «coordinado con el cliente»).
  - **Reprogramar un día** que aún no empieza (por ejemplo, falta un repuesto) **cuenta como reprogramación del servicio**: motivo del catálogo MOTIVO_REPROGRAMACION, el contador sube en +1, el servicio pasa a «Reprogramado» y aplica el mismo escalamiento. El día no se edita: queda «Reprogramado» y se crea otro que apunta a él. Al reprogramar **se permite pasar la fecha límite** con una advertencia que queda en el historial; nunca antes de la asignación ni en un día que el plan ya tiene. «Reprogramar» del servicio muestra **todos los días que aún no empiezan** y mueve los que se cambien (REQ-161): es **una sola reprogramación** (+1, un motivo y una acción tomada) con la fecha anterior y la nueva de cada día en el historial. Se mueven todos o ninguno, y un día puede ir a la fecha que otro del mismo plan deja libre.
  - **Rango tentativo al reprogramar (REQ-161):** si se mueven **todos los días que faltan**, el inicio y el fin tentativos van con ellos y conservan la holgura que tenían; con días ya trabajados solo cambia el fin. Si el rango ya no cubría los días (una reprogramación anterior que no lo movió), pasa a ir del inicio del primer día al fin del último. Si queda algún día sin mover, el rango sigue siendo el acordado. El cambio queda en el historial.
  - **Agregar un día** lleva motivo y no cuenta como reprogramación (también puede pasar la fecha límite con advertencia). **Anular un día** pendiente lleva motivo; no se anula el único día del plan (para eso se quita la programación). Si al anular ya no quedan días por trabajar y hay días ejecutados, el servicio se culmina con el cierre del último día.
  - **Ejecución por días:** «Registrar inicio» inicia el primer día por trabajar (queda «En curso») y «Registrar culminación» cierra el día en curso. Mientras queden días programados o en curso, el servicio sigue en ejecución; al **cerrar el último día** pasa a «Ejecutado» y **empieza el reloj de 12 h** de la valorización (R3). Desde REQ-058 cada día se inicia y se cierra en el registro diario, con lo realizado y lo gastado (sección 4.1).
  - Quitar la programación, cancelar o anular el servicio anulan sus días pendientes (con el motivo). Nada se borra.
  - El Gantt, la nota diaria y los formatos FO-OP-07/08 muestran **cada día** («Día 2/4» con su horario); «Programados para hoy» cuenta el servicio el día que le toca, y el requerimiento de materiales toma los servicios con algún día en el rango (una vez por servicio).
- **Armado de la cuadrilla con el personal disponible (REQ-059, reunión del 28/11/2026, revisado por la jefatura):**
  - Al programar se ve la lista del personal activo de **todas las bases** y se elige quiénes van y quién es el **líder** (un líder por día). La cuadrilla del maestro queda como **equipo/plantilla** (código, líder, placa y fila del Gantt): elegirla precarga a sus integrantes libres. La cuadrilla real de cada día es el **personal asignado a ese día**.
  - Una persona está **ocupada** si ya tiene una asignación vigente en otro servicio (no anulado ni cancelado) **en la misma fecha y con horas que se cruzan**; terminar a la hora en que empieza el otro no es cruce, y si alguno de los dos días no tiene horas se toma el **día completo**. La persona ocupada se ve en gris con la etiqueta **«Asignado a otra actividad»** (acta y horario) y no se puede elegir; el servidor responde **409** si se intenta. El personal **no habilitado** (SCTR, examen médico o inducción vencidos a la fecha del día) también se ve deshabilitado con su motivo (400).
  - La lista se filtra por base (empieza en la del servicio). Si se elige personal **de otra base**, aparece un aviso para **coordinar su traslado con el supervisor** de esa base (usuarios SUPERVISOR de la base); el aviso queda también en el historial.
  - El personal de un día que aún no se cierra se puede cambiar (quien sale queda con su asignación anulada y el motivo). Al **reprogramar** un día o **agregar** uno, el personal se copia del día (o del último día del plan) y se revalida en la nueva fecha: quien esté ocupado se omite con aviso. Anular un día, quitar la programación, cancelar o anular el servicio **liberan** a su personal. Las asignaciones se validan dentro de la transacción con un bloqueo por persona, para que dos programaciones simultáneas no asignen dos veces a la misma persona.
  - La nota diaria, el detalle del Gantt y los formatos FO-OP-07/08 muestran el **personal asignado ese día**, no la plantilla de la cuadrilla.
- **Gantt por base:** Norte, Lima y Sur. Al hacer clic en la fecha de asignación se abre el Gantt de los servicios programados, en ejecución, vencidos o retrasados y reprogramados. Debe indicar si la instalación o el proyecto requiere **documentación de homologación**.
- **Gantt de seguimiento (REQ-089):** muestra los servicios de **cualquier estado** (filtro rápido por estado; por defecto, programados y reprogramados), de una base o de todas. Cada servicio lleva su **rango** (del inicio al fin tentativos) y sus días de trabajo. Un pendiente sin programar se ubica en su fecha límite. El **plazo** es el fin del rango o la fecha límite, lo que llegue primero; un servicio abierto con el plazo pasado se arrastra como **vencido** desde el día siguiente hasta hoy, hasta que se ejecute, se cancele o se reprograme.
  - **Fechas (REQ-144):** se ve por día, semana o mes, o en un rango propio de hasta 186 días. La capacidad y los servicios por asignar son por semana.
- **Menú (REQ-155):** ordenado por el flujo del trabajo: Servicios, Planificación, Almacén, Administración, Reportes, Maestros y Configuración. Un grupo con una sola pantalla para el rol sale como entrada suelta. Mover una pantalla de grupo no cambia su dirección ni sus permisos.
- **Listos para programar (REQ-156):** los pendientes sin cuadrilla que el sistema deja programar: con la prevalorización cerrada (R1) y, si la requieren, con la homologación concluida. Los que no la tienen se ven en «Por completar → Sin ficha».
- **Base por defecto (REQ-143):** toda pantalla con filtro de base arranca en «Todas las bases»; quien tiene una sola base arranca en la suya.
- **Nota diaria para WhatsApp:** por cada acta y fecha registrada por el analista de cada base, se genera el texto de «PROGRAMACIÓN DIARIA». Hay **una nota por servicio** y ninguna que los resuma todos (REQ-145). La estructura sale del correo de ejemplo: hora, prioridad / duración, N.° de instalación, dirección, ubigeo, enlace de Maps, contacto, tanque (serie y capacidad), indicaciones, requerimiento de compra o alquiler, y alcance.
- **Técnicos habilitados:** no se programa a un técnico con SCTR, examen médico (más de 6 meses) o inducción Solgas vencidos.
- **Indicadores de cumplimiento en el panel de inicio (REQ-066, fuera del contrato):** por mes (el elegido en el panel; sin él, el actual) y base, con los filtros del panel (base y lote) y las bases del usuario. El mes es el de la **programación y la ejecución**, no el de asignación. Las fórmulas están en `packages/shared` (`cumplimiento.ts`):
  - **Programados del mes:** servicios con algún día del plan en el mes (programado, en curso, ejecutado o **reprogramado**; no los anulados). Sin días (datos anteriores a REQ-057), su fecha programada. Cuentan una vez por mes aunque tengan varios días; no cuentan los cancelados ni los anulados. Un servicio reprogramado de un mes a otro cuenta en los dos.
  - **Ejecutados:** de los programados del mes, los culminados (estado «Ejecutado») **en el mes** (día de Lima de la culminación). **% de cumplimiento** = ejecutados ÷ programados.
  - **Ejecutados a tiempo:** culminados hasta su fecha límite; sin fecha límite no vencen y cuentan a tiempo. **% a tiempo** = a tiempo ÷ ejecutados.
  - **Pendientes** = programados − ejecutados (programados del mes que no se ejecutaron en él, aunque se ejecuten después).
  - **Reprogramaciones:** las del historial cuya **fecha movida** cae en el mes (sin ella, la fecha en que se registró). **Por causa**, de mayor a menor.
  - **Vencido acumulado:** servicios de cualquier mes con la fecha límite pasada y sin culminar al **corte**: hoy en el mes actual (igual que la tarjeta del día) o el último día de un mes pasado.
  - **Curva S (REQ-088):** programado acumulado (por el primer día del plan en el mes) frente a ejecutado acumulado (por el día de culminación). **Por día** del mes, o **por mes** del año (suma de los programados y ejecutados de cada mes, de enero a diciembre). Los días y meses que aún no llegan no tienen ejecutado.
  - **Gestión del mes (REQ-109):** los seis gráficos del Dashboard del Planificador, con las definiciones de arriba. Diferencias con el Excel: allí un ejecutado cuenta sin mirar el mes de su ejecución y los cancelados cuentan como programados.
    - **Avance semanal:** cada servicio cuenta en la semana (de lunes a domingo, con su número del año) de su primer día del plan en el mes. **% de la semana** = de esos, los ejecutados en el mes.
    - **Estado:** los programados del mes más los cancelados que tenían días en él al cancelarse. «Ejecutado» son los ejecutados del mes; los culminados en otro mes van aparte.
    - **Sin programar:** los pendientes sin fecha programada, a hoy y de cualquier mes, con los vencidos. Van aparte, debajo de la dona, porque no son de ningún mes: al darles fecha pasan a «Programado».
    - **Por cuadrilla:** la cuadrilla de los días del mes. Con dos cuadrillas, el servicio cuenta en ambas. Si un día se reprogramó, cuenta la cuadrilla del día nuevo. «Cuadrilla armada» (REQ-087) y «Por asignar» van aparte.
  - Cada indicador abre la lista de sus servicios (los porcentajes, la de los servicios con que se calculan).

## 7. Plazos contractuales con Solgas (Contrato 351)

| Plazo | Control |
|---|---|
| Acta de Entrega Operativa en máximo 5 días hábiles desde la culminación | Alerta al día 5 hábil. La garantía de 12 meses empieza con el acta. |
| Informe y acta en máximo 7 días | Alerta |
| Incidente: informe escrito en máximo 12 h | Reloj y escalamiento a SSOMA |
| Gantt para obras de más de 1 semana | Vista Gantt actualizada |
| Reporte diario de avance (Cuadro de Certificación) | Reporte diario por base |
| Penalidades: 5 % por incumplir el cronograma, 5 % por día sin ejecutar lo programado por falta de recursos, entre otras | Motivo de reprogramación obligatorio con responsable, para sustentar ante Solgas |

## 8. Trazabilidad

- Ningún registro con historia se elimina: se **anula con motivo** (o se inactiva, en los maestros).
- **Excepción acordada con Gerencia el 23/12/2026 (REQ-094):** se puede **eliminar lo que nunca se usó**, con motivo obligatorio y el registro completo en la bitácora.
  - Material: sin líneas de valorización, gastos, conteos de stock, sugerencias ni kits.
  - Actividad principal: sin servicios ni servicios de Solgas vinculados.
  - Partida (actividad secundaria): sin líneas de valorización, sugerencias, adicionales ni actividades que la usen.
  - Servicio: sin programación, valorización, adicionales, archivos, homologación, diferencias, lecturas de odómetro ni control de Solgas.
  - Si no cumple, el sistema lo rechaza diciendo qué lo impide. Eliminan Gerencia, Administración y Coordinación.
- Bitácora de cada versión, adicional, autorización y cambio de estado, con usuario y fecha.
- Toda sugerencia (reglas o IA) registra qué se propuso y qué aceptó o corrigió la persona.
