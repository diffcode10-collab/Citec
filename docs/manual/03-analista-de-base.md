# 3. Analista de base

El analista lleva los servicios de **su base** de principio a fin: los registra, los prevaloriza, los programa con su cuadrilla, registra la ejecución y deja lista la valorización final para que Coordinación la valide. Este capítulo sigue ese orden.

| Paso | Dónde | Regla |
|---|---|---|
| 1. Registrar el servicio | Servicios → **Nuevo servicio** | OT + instalación única; fecha límite obligatoria |
| 2. Prevalorizar | Ficha → **Prevalorización** | R1 |
| 3. Programar | Programación / ficha | R1 |
| 4. Nota diaria y materiales | **Nota diaria**, **Requerimiento de materiales** | — |
| 5. Registrar inicio y culminación | Ficha → pestaña **Ejecución** | R1, inicia R3 |
| 6. Documentos y adicionales | Ficha → pestaña **Ejecución** | R2 |
| 7. Valorización final | Ficha → pestaña **Valorización** | R3, R5 |

## 3.1 La bolsa de servicios

Menú **Servicios**. Es la lista de todos los servicios de tu base, una fila por OT e instalación, ordenada por fecha límite.

![Bolsa de servicios](img/04-bolsa.png)

- **Buscar:** por OT o por N.° de instalación.
- **Filtros:** base, actividad, estado y rango de fecha límite. Pulsa **Buscar** para aplicarlos.
- **Listos para programar:** muestra solo los servicios pendientes y sin cuadrilla.
- La insignia roja **Vencido · N días** marca los servicios abiertos con la fecha límite pasada.
- Pulsa la **OT** para abrir la ficha. El menú **⋯** de cada fila tiene atajos: ver ficha, prevalorizar, reprogramar, reasignar, cancelar y anular.

## 3.2 Registrar un servicio

Cuando Solgas asigna una OT (por ManttOne, correo o Excel):

1. En **Servicios**, pulsa **Nuevo servicio**.
2. Escribe el **N.° de instalación** y pulsa **Buscar** (o Enter). Aparece la ficha de la instalación: razón social, base, tipo y tanques activos. Si no existe, primero regístrala en **Instalaciones** ([8.1](08-maestros-y-parametros.md#81-instalaciones-y-tanques)).
3. Elige la **actividad principal** (preventivo, correctivo, inspección, cambio de válvulas, recertificación, rotación…).
4. Si la actividad trabaja sobre un tanque (**cambio de válvulas, recertificación y rotación**), elige el **tanque**: su serie reemplaza al N.° de instalación en el código de acta.
5. Escribe la **OT** de Solgas (exactamente 8 dígitos).
6. Revisa el **código de acta**: se arma solo con *instalación (o serie del tanque) + código de servicio + activo + base + OT*, por ejemplo `69000101-MPV-INT-CTL-50010010`. Puedes corregirlo a mano (por ejemplo, en OTS o IAS).
7. Completa **fecha de asignación** y **fecha límite** (obligatoria; no puede ser anterior a la asignación).
8. Elige la **condición horaria** si aplica (normal, nocturno, domingo o feriado): define el **recargo** sobre la mano de obra.
9. Indica si la instalación **requiere documentación de homologación** y su estado (pendiente, en trámite, aprobada).
10. Escribe las **indicaciones** para la cuadrilla (salen en la nota diaria) y las observaciones.
11. Pulsa **Registrar servicio**.

![Nuevo servicio: instalación, actividad, OT y código de acta](img/05-nuevo-servicio.png)

El servicio queda **Pendiente**. Si la OT ya existe para esa instalación, verás «Ya existe un servicio con la OT … para esta instalación».

**Editar un servicio:** en la ficha, **Editar**. Se pueden cambiar la fecha límite, el código de acta, la condición horaria, el ingeniero de Solgas, la homologación, las indicaciones y las observaciones; cada cambio queda en el **historial**. La OT, la instalación, la actividad y el tanque **no** cambian: si están mal, **anula** el servicio con su motivo y regístralo de nuevo.

## 3.3 Prevalorizar el servicio

La prevalorización es la **cotización interna** del servicio antes de ejecutarlo. Sin ella cerrada como PRELIMINAR, el servicio no se programa ni se inicia (**regla R1**).

El flujo acordado con CITEC es: **N.° de instalación → actividad principal → código de acta → actividades secundarias**. Los tres primeros ya quedaron al registrar el servicio; aquí se arman las actividades secundarias y los demás costos.

1. Abre la ficha del servicio y pulsa **Prevalorización** (o **Prevalorizar** en el menú de la bolsa).
2. Pulsa **Iniciar prevalorización**. El servidor congela el **tipo de cambio**, el **factor de rentabilidad**, el **recargo horario** y el **IGV** de la fecha de asignación: aunque cambien después, esta versión conserva los suyos.
3. En **B.3 Actividades secundarias**, pulsa **Sugerir partidas**. El sistema propone las partidas de la **ayuda memoria** de la actividad, según la **capacidad de los tanques** de la instalación y su cantidad (por ejemplo, el pintado de tanque de hasta 1,000 gal y no el de 5,000). Revisa la cantidad, pulsa **Aceptar** o **Descartar** en cada una y luego **Aplicar**. El sistema guarda qué se propuso y qué aceptaste o corregiste.
4. Completa las otras secciones con **Agregar línea**:

| Sección | Qué va | Cómo se calcula el precio |
|---|---|---|
| **A. Suministros** | Materiales y repuestos que CITEC compra. Elige el material del catálogo (trae su precio vigente) o escribe el costo a mano | Costo × factor de rentabilidad |
| **B.1 Mano de obra** | Técnico, ayudante, ingeniero de seguridad: horas-hombre y costo | Costo × factor; se le aplica el recargo horario |
| **B.2 Transporte y facilidades** | Movilidad, viáticos, facilidades fuera de Lima | Costo × factor |
| **B.3 Actividades secundarias** | Partidas del contrato | **Tarifa vigente** del contrato (no se edita) |
| **B.4 Grúa y maniobras** | Grúa, rigger, maniobras. Costo obligatorio; puedes anotar el **monto propuesto** por el supervisor del cliente | Costo × factor |
| **B.5 Otros adicionales** | Andamios, obra civil, permisos. Siempre con costo | Costo × factor |

   En cada línea puedes indicar la **moneda** (USD o PEN), si es **cobrable** al cliente (si no lo es, solo suma al costo) y si **aplica recargo horario**.

5. Revisa el panel **Totales (USD)**: ingreso, costo, margen, IGV y total, con el tipo de cambio, el factor, el recargo y el IGV usados. Los calcula el servidor.
6. Pulsa **Cerrar como preliminar**. Puedes escribir el **número de cotización** o dejarlo vacío para que se genere solo (por ejemplo, `CTC-CTL-2026-004`). La versión 1 queda **PRELIMINAR** y en **solo lectura**.

![Prevalorización en borrador con la sugerencia de partidas](img/09-prevalorizacion.png)

Con **Descargar PDF** y **Descargar Excel** obtienes la prevalorización en el formato de CITEC.

> Un error frecuente: «La partida no tiene una tarifa vigente en la fecha de cálculo». Significa que esa partida no tiene tarifa para la fecha de asignación del servicio; avisa a Coordinación.

## 3.4 Programar el servicio

Programar es asignar **cuadrilla, día y hora**. El sistema:

- **bloquea** si no hay prevalorización PRELIMINAR (**R1**);
- **avisa** si la cuadrilla ya tiene su capacidad del día cubierta (2 servicios por defecto);
- marca como **«coordinado con el cliente»** lo que caiga fuera del horario contractual (lunes a sábado, de 7:00 a 18:00);
- no deja asignar una cuadrilla de otra base.

> **En esta versión** la pantalla para programar un servicio por primera vez todavía no está disponible (ver el [índice](README.md#notas-de-esta-versión-ambiente-de-pruebas)). Pide a Coordinación que la registre. Una vez programado, los cambios se hacen desde la ficha con **Reprogramar** y **Reasignar**.

### Reprogramar, reasignar, cancelar y anular

Todos piden un **motivo** del catálogo y un comentario opcional, y quedan en el **historial** del servicio (la fecha anterior nunca se borra):

| Acción | Para qué | Efecto |
|---|---|---|
| **Reprogramar** | Cambiar la fecha programada | Pasa a **Reprogramado** y suma una reprogramación |
| **Reasignar** | Cambiar de cuadrilla | Cambia la cuadrilla (de la misma base) |
| **Cancelar** | El servicio ya no se hará | Pasa a **Cancelado** |
| **Anular** | Fue un error de registro | Queda **anulado** (visible, en rojo) con su motivo |

![Reprogramar: nueva fecha y motivo](img/36-dialogo-reprogramar.png)

Con **2 reprogramaciones** la ficha indica **«Escalar al supervisor de Solgas»** y con **3**, **«Escalar a gerencia»**.

![Ficha del servicio: resumen e historial con dos reprogramaciones](img/06-ficha-resumen.png)

## 3.5 Gantt, nota diaria y requerimiento de materiales

### Gantt de seguimiento

Menú **Programación**. Muestra, por base, lo programado por **cuadrilla y día** frente a lo que realmente pasó.

![Gantt por base con lo proyectado y lo real](img/11-gantt.png)

- Elige la **base**, la vista **Día** o **Semana** y muévete con las flechas o **Hoy**.
- Cada barra es un servicio, con el color de su estado y la hora programada. El ícono de escudo indica que **requiere homologación**.
- Con **Mostrar real** activado aparece, debajo, la **barra negra** con la ejecución real (de inicio a culminación); punteada si sigue en ejecución.
- El borde punteado con ⏰ marca un **retraso**: culminó después de lo programado o pasó la hora sin culminar (por ejemplo, «+2 d» o «+5 h»).
- Pulsa una cuadrilla para ver su líder e integrantes.
- **Programación semanal (PDF)** descarga el formato FO-OP-07 de la semana.

### Nota diaria para WhatsApp

Menú **Nota diaria**. Arma el texto de la programación del día por base, con el resumen por cuadrilla y, por servicio, la hora, la instalación, la razón social, la actividad, la OT, el acta y si requiere homologación.

![Nota diaria](img/12-nota-diaria.png)

1. Elige la **base** y la **fecha** (o **Hoy**).
2. Revisa el texto. Si hace falta, corrígelo en el cuadro antes de enviarlo.
3. Pulsa **Copiar** y pégalo en el grupo, o **Compartir por WhatsApp** desde el celular.

**Programación diaria (PDF)** descarga el formato FO-OP-08 del día.

### Requerimiento de materiales

Menú **Requerimiento de materiales**. Suma los **suministros** de las prevalorizaciones cerradas de los servicios programados en el rango de fechas, agrupados por material. Pulsa la flecha de un material para ver de qué servicios sale, y **Descargar Excel** para enviarlo a Almacén.

![Requerimiento de materiales](img/13-requerimiento.png)

## 3.6 Registrar el inicio y la culminación

En la ficha del servicio, pestaña **Ejecución**, sección **Inicio y culminación**. Solo se registran en servicios **programados o reprogramados** y con cuadrilla.

![Ejecución de un servicio programado](img/34-ejecucion-programado.png)

1. **Registrar inicio:** indica la fecha y hora en que empezó el trabajo en campo (por defecto, ahora; no puede ser futura).
2. **Registrar culminación:** indica la fecha y hora de término y, si quieres, un comentario. El servicio pasa a **Ejecutado**.

Desde la culminación corre el **plazo de 12 horas** para enviar la valorización final (**R3**). La ficha muestra el reloj:

![Servicio culminado con el reloj de 12 horas, documentos y un adicional pendiente](img/07-ficha-ejecucion.png)

## 3.7 Documentos de sustento y adicionales

### Documentos de sustento

En **Ejecución → Documentos de sustento**, pulsa **Subir documento**, elige el archivo (PDF, imagen PNG/JPG/WEBP, Excel o Word; máximo 20 MB) y su **tipo** (orden de servicio, informe técnico, memoria fotográfica, acta de entrega, acta de hermeticidad, guía de remisión, pantalla Osinergmin, autorización del cliente…). Los documentos no se borran: se **anulan** con motivo (**Mostrar anulados** los vuelve a mostrar).

### Registrar adicionales

Un adicional es trabajo **fuera de lo prevalorizado** que apareció en campo.

1. En **Ejecución → Adicionales**, pulsa **Nuevo adicional**.
2. Elige la **partida del contrato** (el monto sale de la tarifa vigente) o **Sin partida** y escribe el **monto total en USD** sin IGV (mayor que cero).
3. Escribe la **descripción**, la **cantidad** y el **motivo** (hallazgo en campo, solicitud del cliente, condición de seguridad).
4. Marca **¿Requiere autorización del cliente?** si el cliente debe aprobarlo.
5. Adjunta el **sustento** (obligatorio, **R2**): sube un archivo o elige uno ya subido.
6. Si ya tienes la autorización del cliente, adjúntala también.

![Nuevo adicional: el sustento es obligatorio](img/35-dialogo-nuevo-adicional.png)

| Situación | Estado del adicional |
|---|---|
| No requiere autorización | **Autorizado** al guardarlo |
| Requiere autorización y la adjuntaste | **Autorizado** |
| Requiere autorización y aún no llega | **Pendiente** («Por adjuntar»): pulsa **Autorizar** cuando llegue y adjúntala |
| El cliente no lo aceptó | **Rechazar**, con el motivo |
| Se registró por error | **Anular**, con el motivo |

Los adicionales **autorizados** entran solos en la siguiente versión de la valorización. Los pendientes con más de 24 horas generan un correo de aviso a la base.

![Adicional autorizado con su sustento y la autorización del cliente](img/29-ejecucion-adicional-autorizado.png)

## 3.8 Valorización final y envío a validación

En la ficha, pestaña **Valorización**: resumen de montos, versiones, diferencias, plazo de 12 horas y comparación entre versiones.

1. Pulsa **Nueva versión**. Se copia la última versión cerrada **con sus precios congelados** y se agregan los **adicionales autorizados**. La versión preliminar no se modifica.
2. Pulsa **Prevalorización** (o el enlace de la versión) para editar la versión abierta:
   - marca cada partida como **realizada** o **no realizada** (la no realizada queda tachada y no suma);
   - ajusta cantidades o agrega líneas de **ajuste** (por ejemplo, un andamio que no estaba previsto);
   - registra el costo de toda línea de grúa u otros (sin costo no se puede enviar).
3. Vuelve a **Valorización** y pulsa **Enviar a validación**. La versión queda **Por validar** y ya no se edita. En ese momento se mide el plazo de 12 horas: verás «Valorizado a tiempo» o «Valorizado fuera de plazo».
4. Coordinación la **valida** (pasa a **Final**) o la **observa**. Si la observa, verás su comentario; corrige la versión y vuelve a enviarla.

![Valorización final con montos, diferencias justificadas y comparación de versiones](img/08-ficha-valorizacion.png)

**Comparar versiones** muestra qué líneas se agregaron, quitaron o cambiaron entre dos versiones y cómo variaron el ingreso, el costo, el margen y el IGV. Cada versión se descarga en PDF y Excel.

### Montos presentado y aprobado

Con la valorización **Final** (**R4**):

1. **Registrar monto presentado:** lo que se presentó al cliente, en USD sin IGV. Si difiere del final (Δ2), elige el motivo y explica la diferencia (**R5**).
2. **Registrar monto aprobado:** lo que aprobó el cliente. Si difiere del presentado (Δ3), motivo y comentario.

Una vez registrado el monto presentado, la valorización final ya no se puede reabrir; y una vez registrado el aprobado, el presentado ya no cambia.

## 3.9 Si eres analista: lo que no ves

Solo ves los servicios, cuadrillas, instalaciones y personal de **tu base**. Tampoco puedes validar valorizaciones ni administrar actividades, materiales, catálogos, parámetros, tipo de cambio, usuarios o bitácora (esas pantallas pueden aparecer en el menú, pero responden «Tu rol no tiene permiso para esta acción»).

![Inicio de una analista de Lima: solo su base](img/28-inicio-analista.png)
