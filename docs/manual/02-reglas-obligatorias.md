# 2. Las cinco reglas obligatorias

Son las reglas del control económico que CITEC pidió que el sistema **haga cumplir siempre**. Cuatro de ellas **bloquean** la acción; la tercera **alerta** y deja constancia. Las revisa el servidor: no se pueden saltar desde la pantalla ni desde otro programa.

| Regla | En pocas palabras | Tipo |
|---|---|---|
| **R1** | Ningún servicio se inicia sin prevalorización | Bloqueo |
| **R2** | Todo adicional tiene sustento y, si corresponde, autorización del cliente | Bloqueo |
| **R3** | La valorización se actualiza en máximo 12 horas desde la culminación | Alerta e indicador |
| **R4** | Solo Coordinación valida la valorización final; sin FINAL no hay monto presentado | Bloqueo |
| **R5** | Toda diferencia de montos se identifica y se justifica | Bloqueo |

## R1 · Ningún servicio se inicia sin prevalorización

**Qué significa.** Antes de mandar a la cuadrilla, el servicio debe tener su **prevalorización cerrada como PRELIMINAR**: así se sabe cuánto se espera cobrar y cuánto costará, antes de gastar.

**Qué bloquea.** Programar el servicio, registrar su inicio y registrar su culminación.

**Qué verás.**

- Al programar: «No se puede programar sin la prevalorización cerrada (versión PRELIMINAR)».
- Al registrar inicio o culminación: «Regla R1: el servicio no tiene la prevalorización cerrada (versión PRELIMINAR). Ciérrala antes de iniciar o culminar el servicio».

**Qué hacer.** Abre la **Prevalorización** del servicio, completa sus líneas y pulsa **Cerrar como preliminar** ([3.3](03-analista-de-base.md#33-prevalorizar-el-servicio)).

## R2 · Todo adicional tiene sustento y autorización

**Qué significa.** Un trabajo fuera de lo prevalorizado (un **adicional**) solo se reconoce si hay un **documento que lo respalde** (informe, presupuesto, fotos…). Si además el cliente debe aprobarlo, queda **Pendiente** hasta adjuntar su **autorización**.

**Qué bloquea.** Guardar un adicional sin sustento; autorizarlo sin el documento del cliente cuando lo requiere; registrarlo sin costo.

**Qué verás.**

- «Regla R2: adjunta el archivo de sustento del adicional.»
- «Regla R2: adjunta el archivo con la autorización del cliente.»
- «Ningún adicional se registra sin costo: el monto debe ser mayor que cero».

**Qué hacer.** En la pestaña **Ejecución** del servicio, en **Nuevo adicional**, sube el archivo (o elige uno ya subido). Cuando llegue la autorización del cliente, pulsa **Autorizar** en el adicional y adjúntala ([3.7](03-analista-de-base.md#37-documentos-de-sustento-y-adicionales)).

## R3 · Valorización actualizada en máximo 12 horas

**Qué significa.** Desde que se registra la **culminación**, el equipo tiene **12 horas** (parámetro configurable) para enviar la valorización actualizada a validación. Es lo que permite saber rápido si el servicio fue rentable.

**No bloquea:** alerta y deja constancia.

- En la ficha del servicio corre un **reloj**: «Vence hoy 12:25 · Quedan 7 h 58 min para cerrar la valorización final (12 h desde la culminación)».
- Si se pasa el plazo: «Fuera de plazo · El plazo venció el … y aún no se valoriza», y el sistema envía un **correo** a los analistas de la base, a Coordinación y a quien registró la culminación.
- Al enviar a validación queda marcado como **«Valorizado a tiempo»** o **«Valorizado fuera de plazo»**.
- El reporte **Cumplimiento de valorización en plazo** muestra el porcentaje por analista.

**Qué hacer.** Apenas culmine el servicio, abre la versión nueva de la valorización, ajústala y pulsa **Enviar a validación** ([3.8](03-analista-de-base.md#38-valorización-final-y-envío-a-validación)).

## R4 · Coordinación valida antes de facturar

**Qué significa.** Solo **Coordinación** (el usuario líder) puede pasar la valorización a **FINAL**. Mientras no esté FINAL, no se puede registrar el **monto presentado** al cliente. Ni siquiera Gerencia puede validar: así se separa quien prepara de quien aprueba.

**Qué bloquea.** Validar con otro rol; registrar el monto presentado sin valorización FINAL.

**Qué verás.**

- Los botones **Validar** y **Observar** solo aparecen para Coordinación. Si otro rol lo intenta, el servidor responde «Tu rol no tiene permiso para esta acción».
- El botón **Registrar monto presentado** aparece desactivado con la explicación «Requiere la valorización FINAL validada por Coordinación (regla R4)». Si se intenta igual: «Sin valorización FINAL no se registra el monto presentado; Coordinación debe validarla primero».

**Qué hacer.** Envía la valorización a validación y avisa a Coordinación ([5.1](05-coordinacion.md#51-validar-u-observar-la-valorización-final)).

## R5 · Toda diferencia se identifica y se justifica

**Qué significa.** El sistema compara cuatro montos del servicio y calcula tres diferencias:

| Diferencia | Cálculo | Se registra al… |
|---|---|---|
| **Δ1** | final − preliminar | validar la valorización final |
| **Δ2** | presentado − final | registrar el monto presentado |
| **Δ3** | aprobado − presentado | registrar el monto aprobado |

Si una diferencia **no es cero**, hay que elegir un **motivo** del catálogo (por ejemplo, «Adicionales ejecutados» o «Ajuste de cantidades») y escribir un **comentario** que la explique.

**Qué bloquea.** Validar o registrar un monto con diferencia sin motivo y comentario.

**Qué verás.** En el diálogo, «Obligatorio: la diferencia no es cero (regla R5).», «Elige el motivo de la diferencia» y «Explica la diferencia en el comentario». Si llegara al servidor sin ellos: «La diferencia Δ1 (final − preliminar) es de 40.00 USD: indica el motivo (motivoId) y un comentario».

![Diálogo para validar con diferencia: motivo y comentario obligatorios](img/26-dialogo-validar.png)

Además, si la diferencia entre preliminar y final supera la **tolerancia** (10 % por defecto), el servicio queda marcado **«Para revisión»** en su pestaña Valorización.
