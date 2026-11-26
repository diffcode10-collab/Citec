# Notas de la reunión con Gerencia y de las notas de voz de Coordinación

Fuentes: video de la primera reunión con Fernando Romero (Gerencia), de 36 min, y 8 notas de voz de Cinthia Cadenillas (Coordinación de Operaciones). Las transcripciones son automáticas y no se versionan. Este documento resume lo dicho.

## 1. Lo que pidió el gerente («Proyecto Operaciones CITEC»)

### Flujo de navegación que imagina

1. **N.° de instalación →** muestra el **alcance** de esa instalación: sus actividades principales (rotación, preventivo, correctivo, recalificación, inspección).
2. **Clic en la actividad →** muestra los **códigos de acta** de esa instalación y actividad. CITEC los carga a mano a medida que Solgas asigna, por semana, por mes o por año.
3. **Clic en el acta →** muestra las **actividades secundarias (subpartidas)** ya listadas para esa actividad y capacidad. Es la «ayuda memoria» que armaron con un año de historial, clasificada por capacidad y alcance. El analista solo **marca** lo que corresponde y agrega lo que falte.
4. Las partidas se separan en **servicios** (trasiego, conexionado…) y **suministros** (materiales). Los suministros deben poder convertirse en una **lista de requerimiento de materiales** con un clic.

### La prevalorización es «el cerebro»

El gerente la llamó «la línea base», «la columna vertebral». **El analista entra primero a la prevalorización.**

- **Cabecera:** actividad principal, razón social, base, ingeniero Solgas responsable, escenario (horario normal o nocturno), **serie del tanque** (muy importante), capacidad, tipo de instalación (DC, SI o CA, como abreviatura), fecha de prevalorización, **codificación del acta** (importante), **N.° de cotización** de CITEC, y fechas de asignación, inicio, fin y liquidación.
- **N.° de cotización:** correlativo propio de CITEC con prefijo tipo «CTC-CT1-AAAA-NNN». Solo cambia el año. CITEC no usa la OT para su seguimiento interno.
- **Se descartó** el campo «estructura de código». «Validación de días de servicio» es el plazo de control y se definirá después.
- **Tanques intervenidos:** serie, capacidad y si se intervino o no. Se simplificará.
- **Cuerpo:** mano de obra directa, mano de obra indirecta, facilidades (transporte), servicios, suministros, **grúas** (estiba y desestiba, izaje y rotación, traslado) y **otras partidas excepcionales** (por ejemplo, «hazme una caseta»: descripción, unidad, precio).
- **Grúa:** el monto se negocia por teléfono con el supervisor de Solgas. Hay que registrar el **monto propuesto por el supervisor de Solgas** junto al **costo de CITEC**, y mostrar la **rentabilidad (%)** para que el aprobador decida (por ejemplo: «40 %, vale el riesgo»). La grúa implica gastos de homologación: certificado de operatividad, del operador y del personal.

### Para qué la usará Gerencia

1. **Validar requerimientos de compra** (por ejemplo, «me piden 15,000 dólares más grúa»): con el N.° de instalación y el N.° de acta abre la prevalorización y comprueba si el pedido tiene sentido.
2. **Validar viáticos** (por ejemplo, «4,000 soles para la instalación X»): con las fechas de inicio y fin ve cuántos días dura la actividad («si dura 4 días, ¿por qué piden para 8?»).
3. **Evitar pérdidas con la grúa:** hubo una factura de 36,000 soles por 6 o 7 instalaciones con rentabilidad cero o negativa, porque la valorización se armaba al final.
4. **Regla de disciplina:** no hay requerimiento sin prevalorización previa. Mientras no exista el software, se aplicará a mano.

### Gantt de seguimiento

- **Sin duplicar datos:** el Gantt toma las fechas que ya se cargaron en la asignación y la prevalorización.
- **Columnas:** base, actividad principal, instalación, razón social, cuadrilla, estado, inicio y fin.
- **Clic en la cuadrilla →** muestra el **personal** (nombres y roles: técnico líder y ayudante). Sirve para controlar la seguridad («me mandan dos ayudantes… es gas, no es agua»).
- **Estado** según los tiempos que da el cliente. Si solo se cargó la fecha fin, se muestra el fin. **La fecha límite del cliente es la clave:** si se pasa, Solgas penaliza. Hay que alertar.
- Distribución de cuadrillas por instalación y **tablero de control semanal**.
- Ver **lo proyectado frente a lo real**, en barras superpuestas («una carrera»).
- Mockup de referencia: «Seguimiento de servicios – Gantt», con filtros por sede, actividad, razón social, cuadrilla y estado; indicadores (programados, en programa, pendientes, vencidos, % de cumplimiento); grilla semanal con hitos y retrasos; dona de estados; servicios por semana y panel de alertas. Está abierto a una propuesta mejor y más dinámica.
- Según la hoja del Excel, se necesitan **3 Gantt, uno por base**. Al hacer clic en la fecha de asignación se abre el Gantt. Debe indicar si la instalación requiere **documentación de homologación**.

### Nota diaria para WhatsApp

Con los datos ya cargados, se genera un texto para **copiar y pegar** en los grupos de técnicos como asignación de tareas, sin volver a tipear. Formato: el correo «PROGRAMACIÓN DIARIA» del Excel.

### Datos

- **«No quiero data histórica».** Se empieza con asignaciones nuevas. CITEC cargará la información (habrá un digitador) y la mantendrá. **No hay migración de los 511 servicios del planificador.**
- Sí se necesitan los **catálogos** («ayuda memoria» de partidas por actividad y capacidad, y materiales).
- Pidió una **primera pantalla de presentación** con el logo de CITEC.

### Compromisos verbales de DIFFCODE en la reunión

- Presentar la **propuesta de flujo** de «la primera parte de la Fase 1» **a más tardar el viernes** (27/11/2026).
- «En una semana, desde la primera iteración», tener algo usable. El gerente entendió que podría usarlo **«el otro miércoles»**.
- Reuniones frecuentes y retroalimentación continua.

> **Riesgo:** esta expectativa es más agresiva que el Gantt contractual. Ver [05-cronograma-repriorizado.md](05-cronograma-repriorizado.md) y [07-pendientes-riesgos-y-preguntas.md](07-pendientes-riesgos-y-preguntas.md).

### Futuro (fuera de la Fase 1)

Gerencia quiere integrar después otras áreas:

- el control de equipos calibrados (ISO/IEC 17020, Inacal);
- los correlativos de certificados y de órdenes de trabajo;
- las cotizaciones comerciales.

Lo mencionó como «más fases, quizá en simultáneo». Es una **oportunidad comercial nueva** y no forma parte de este contrato.

## 2. Notas de voz de Coordinación (Cinthia)

| # | Tema | Lo que dijo |
|---|---|---|
| 1 | Cierre | El proceso de ejecución termina cuando los analistas cargan las fotos, el informe y el acta en **ManttOne**. Después queda pendiente la aprobación del ingeniero de Solgas de la base. En la Fase 1, el FINAL es una referencia del cierre económico validada por ella. Los adicionales fuera del contrato (grúa, **embalaje, traslado**) deben quedar mapeados. |
| 2 | Regla 1 | Hoy no existe la prevalorización previa. En el TO BE, la prevalorización va **antes de la programación** y muestra qué tan rentable es el servicio. Antes de fijar la fecha hay que **contactar al usuario** y cumplir los **requisitos documentarios de acceso** (formatos del cliente). |
| 3 | Escenarios | Se debe mostrar la lista de servicios del contrato, reorganizada en escenarios y vinculada a los requerimientos de ejecución. |
| 4 | Fechas | La **fecha asignada la pone el líder de Solgas**. La analista registra la fecha de inicio en ManttOne. Los servicios se caen, se reprograman o se pasan a otra empresa (se cancelan). La Coordinación debe poder **ajustar inicio y fin con un motivo**, y los motivos son variados. |
| 5 | Moneda | Mantenimiento está en USD, pero algunos servicios se trabajaban en soles. Le parece «genial» tener el **tipo de cambio diario**. |
| 6 | 10 % | Es la **tolerancia** o margen de error entre lo estimado y lo real. **No** es margen de utilidad. |
| 7 | Tarifas y actas | Las tarifas son las mismas en las tres bases, con restricciones en los traslados. El acta tiene un plazo de 7 días o 5 días hábiles. Pide **alertas** de instalaciones con acta pendiente, firma de Solgas pendiente y carga de informe pendiente por el analista. |
| 8 | Información pendiente | Trabajará con los analistas unos 3 días (hoy, lunes y martes) para definir los escenarios y los materiales habituales. Quiere un **catálogo completo de materiales agrupado por familia** (válvulas de todas las medidas, tanques, mangueras, manómetros…) del que el analista **seleccione** lo que corresponda. Confirmará la fecha de entrega según la disponibilidad de los analistas. |
