# 1. Introducción

El sistema controla cada servicio de mantenimiento e inspección de GLP **desde que Solgas lo asigna hasta que se cobra**: su programación, su valor económico y su historial. Reemplaza el planificador en Excel y la valorización hecha a mano.

El valor de un servicio se controla en tres momentos:

1. **Antes de ejecutar:** la **prevalorización** (versión PRELIMINAR). Sin ella el servicio no se inicia.
2. **Durante la ejecución:** los **adicionales**, siempre con su sustento y, si corresponde, con la autorización del cliente.
3. **Al cerrar:** la **valorización final**, que valida Coordinación, y las **diferencias** entre lo estimado, lo final, lo presentado y lo aprobado.

## 1.1 Cómo ingresar

Abre el sistema en el navegador (Chrome, Edge o Firefox actualizados) con la dirección que te dio CITEC.

![Pantalla de inicio de sesión](img/01-login.png)

1. Escribe tu **usuario** (por ejemplo, `analista.lima`).
2. Escribe tu **contraseña**. Con el ícono del ojo puedes verla mientras la escribes.
3. Pulsa **Ingresar**.

Si te equivocas, verás «Usuario o contraseña incorrectos. Revísalos e inténtalo de nuevo.».

> **Bloqueo por seguridad:** después de **5 intentos fallidos** seguidos, la cuenta se bloquea **15 minutos** («Cuenta bloqueada por intentos fallidos. Intenta de nuevo en 15 minutos»). Espera ese tiempo o pide a Gerencia o Coordinación que restablezcan tu contraseña.

La sesión dura hasta **7 días** en el mismo navegador, aunque cierres la pestaña. En una computadora compartida, cierra sesión al terminar.

## 1.2 Cerrar sesión

Pulsa tu nombre, arriba a la derecha, y elige **Cerrar sesión**. En ese mismo menú ves tu usuario, tu rol y las bases que tienes asignadas.

![Menú de la cuenta](img/03-menu-usuario.png)

## 1.3 Cambiar la contraseña

- **Usuario nuevo o contraseña restablecida:** Gerencia o Coordinación te entregan una **contraseña temporal** (mínimo 10 caracteres).
- **Cambiarla tú mismo:** en esta versión todavía no hay una pantalla para hacerlo (ver *Notas de esta versión* en el [índice](README.md)). Si sospechas que alguien conoce tu contraseña, pide que la restablezcan desde **Usuarios** ([capítulo 9](09-usuarios-bitacora-y-alertas.md#91-usuarios)).

Recomendaciones: no compartas tu usuario, no anotes la contraseña a la vista y usa una frase larga en lugar de una palabra corta.

## 1.4 La pantalla principal

![Panel de inicio (Gerencia)](img/02-inicio.png)

- **Menú lateral (izquierda):** las pantallas a las que tienes acceso, agrupadas en *principal*, **Maestros** y **Administración**. El botón ▯ junto al título lo contrae para ganar espacio.
- **Cabecera (arriba):** tu nombre y rol; desde allí cierras sesión.
- **Contenido:** la pantalla elegida. Casi todas tienen filtros arriba y una tabla o tarjetas abajo.

El **Inicio** muestra los indicadores del día:

| Indicador | Qué significa |
|---|---|
| Servicios del día | Servicios registrados en las bases que ves (sin contar los anulados) |
| Programados de hoy | Servicios con fecha programada para hoy |
| Vencidos | Servicios abiertos cuya fecha límite ya pasó |
| Por vencer | Servicios abiertos que vencen dentro de los días de alerta configurados |

Debajo están **Servicios por estado** y **Alertas más urgentes** (los vencidos primero). Gerencia y Coordinación pueden ver **Todas las bases** o filtrar por una; quien tiene varias bases elige entre las suyas, y quien tiene una sola ve solo esa.

### En el celular

El sistema funciona en el celular. El menú se abre con el botón ☰ de la esquina superior izquierda y las tablas se desplazan de lado.

| Inicio de sesión | Panel de inicio | Nota diaria |
|---|---|---|
| ![Inicio de sesión en el celular](img/30-movil-login.png) | ![Inicio en el celular](img/31-movil-inicio.png) | ![Nota diaria en el celular](img/32-movil-nota.png) |

## 1.5 Roles y bases

Cada usuario tiene **un rol** y, salvo los roles globales, **una o más bases** (Norte, Lima, Sur). Solo ves y operas los servicios de tus bases.

| Acción | Gerencia | Coordinación | Supervisor | Analista | Practicante | Almacén | Administración |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Ver servicios, Gantt, nota diaria, requerimiento y reportes | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Registrar y editar servicios, prevalorizar, ejecutar, adicionales, documentos | ✔ | ✔ | ✔ | ✔ | — | — | — |
| Registrar montos presentado y aprobado | ✔ | ✔ | ✔ | ✔ | — | — | — |
| **Validar u observar la valorización final** | — | ✔ | — | — | — | — | — |
| Instalaciones, personal y cuadrillas (crear y editar) | ✔ | ✔ | ✔ | ✔ | — | — | — |
| Actividades, materiales, catálogos, parámetros, tipo de cambio | ✔ | ✔ | — | — | — | — | — |
| Usuarios, bitácora y notificaciones | ✔ | ✔ | — | — | — | — | — |
| Bases que ve | Todas | Todas | Las suyas | La suya | La suya | Las suyas | Todas |

Si intentas algo que tu rol no permite, el botón no aparece o el sistema responde «No tienes permiso…». El servidor revisa el permiso aunque la pantalla muestre el botón.

## 1.6 Estados del servicio

Un servicio es **una OT de Solgas en una instalación** (OT + N.° de instalación). No puede haber dos servicios con la misma OT en la misma instalación.

| Estado | Cuándo |
|---|---|
| **Pendiente** | Registrado, aún sin programar |
| **Programado** | Tiene cuadrilla y día |
| **Reprogramado** | Se cambió la fecha programada (con motivo) |
| **Ejecutado** | Se registró la culminación en campo |
| **Observado** | Tiene una observación pendiente de resolver |
| **Cancelado** | Ya no se hará (con motivo) |

«**Vencido**» no es un estado: es una **alerta** que aparece cuando pasa la fecha límite de un servicio abierto (borde rojo, ◆ e insignia «Vencido · N días»).

La **valorización** tiene sus propios estados: **Borrador** → **Preliminar** (la prevalorización cerrada) → **En actualización** → **Por validar** → **Final** (u **Observada**, para corregir y reenviar).

## 1.7 Nada se borra

En el sistema **no se elimina nada**. Lo que ya no sirve se **anula** o se **inactiva** con un motivo, y queda en la **bitácora** con el usuario y la fecha. Un servicio anulado sigue visible, marcado en rojo con su motivo.

## 1.8 Fechas, horas y montos

- Fechas en formato **dd/mm/aaaa** y horas de Lima.
- Montos en **dólares (USD) sin IGV**, salvo que la pantalla diga otra cosa. Los costos en soles se convierten con el **tipo de cambio** del día de cálculo, que queda guardado en cada versión.
- Los cálculos los hace y guarda el **servidor**: lo que ves en pantalla es lo que queda registrado.
