# App de campo (Fase 3)

Aplicación Android para el **líder de cuadrilla**. Muestra lo que la oficina programó en la web y registra lo que pasa en el servicio, también sin señal. Se entrega como APK; no se publica en Play Store.

## Decisiones (23/12/2026)

- **Tecnología:** Flutter, solo Android. El código vive en `apps/movil`, en este mismo repositorio.
- **Quién la usa:** por ahora solo el líder de cuadrilla. Un usuario con rol `CAMPO`, enlazado a su ficha del maestro de personal. Ese usuario no entra al sistema web.
- **Gastos:** el líder los registra desde la app y entran al registro diario del servicio, igual que los que carga el analista. Quedan marcados «Registrado desde campo». Están dentro del alcance (no van a la adenda).
- **Videos:** el checklist solo marca que se hicieron. Los archivos los guarda CITEC.
- **Mapa:** la app abre la aplicación de mapas del teléfono; no lleva mapa propio.

## Cómo trabaja sin señal

1. El teléfono guarda una **copia local** de los días de servicio del líder (base SQLite). La pantalla siempre lee de ahí.
2. Cada acción del líder se guarda como una **operación pendiente** con un identificador único (UUID) generado en el teléfono.
3. Cuando hay señal, la app envía las operaciones **en orden**. El servidor aplica cada una con las mismas reglas de la web y responde su resultado.
4. Si la respuesta se pierde, la app reenvía: el servidor reconoce el identificador y **no aplica dos veces**.
5. Después de enviar, la app vuelve a descargar lo programado.

Reglas para los conflictos:

- La programación la manda la web. En la app es de solo lectura.
- Lo que la regla de negocio no permite queda **rechazado con su motivo**: la app lo muestra al líder y la web lo anota en el historial del servicio («App de campo») para que el analista lo revise.
- Si el reloj del teléfono va adelantado, el servidor registra su propia hora.

## API (`/api/campo`, REQ-101)

Solo el rol `CAMPO` usa estas rutas, y es lo único que ese rol puede usar.

| Ruta | Qué hace |
| --- | --- |
| `POST /campo/login` | Inicia sesión. Devuelve `accessToken` (15 min) y `refreshToken` (30 días). |
| `POST /campo/renovar` | Con el `refreshToken` devuelve otro `accessToken` y corre el vencimiento 30 días. El token de refresco **no rota**, para no perder la sesión si se corta la señal a mitad. |
| `POST /campo/salir` | Cierra la sesión. |
| `POST /campo/cambiar-clave` | Cambia la contraseña (obligatorio en el primer ingreso). |
| `GET /campo/servicios` | Días donde la persona es líder: desde 3 días atrás hasta 14 adelante, más cualquiera en curso. Trae servicio, instalación, tanques, contacto, personal, los gastos que el líder registró y, si aplica, por qué no puede iniciar (`bloqueo` y `bloqueoCodigo`). No trae montos del servicio. |
| `POST /campo/operaciones` | Recibe hasta 50 operaciones. Responde el resultado de cada una: `APLICADA`, `RECHAZADA` (con `error`) o `PENDIENTE` (fallo temporal: se reenvía). |

Operaciones de esta primera entrega:

| Tipo | Datos | Regla que reutiliza |
| --- | --- | --- |
| `INICIAR` | — | Inicio del día (`EjecucionService.iniciar`). Exige prevalorización cerrada (R1) y que sea el siguiente día por trabajar. |
| `CERRAR_DIA` | `realizado`, `horasEjecutadas`, `odometroKm`, `comentario` (opcionales) | Cierre del día (`EjecucionService.culminar`). Al cerrar el último día el servicio queda ejecutado. |
| `GASTO` | `concepto`, `detalle`, `monto`, `moneda` | Gasto «otro» del registro diario (`RegistroDiarioService.registrarGasto`). |

Toda operación lleva `id` (UUID), `servicioId`, `diaId`, `ocurridoEn` (hora del teléfono) y, si hay, `latitud` y `longitud`. Quedan guardadas en `operacion_campo`.

## La app (`apps/movil`, REQ-102)

Primera entrega: ingreso, «Hoy», «Semana», el servicio (iniciar, gastos y culminar) y «Envíos», todo también sin señal.

El diseño sigue la **maqueta de DIFFCODE** («CITEC Campo · maquetas de la app», 13 pantallas): barra azul con el isotipo, franja de envío a todo el ancho, filas con la hora en una columna, barra inferior Hoy / Semana / Envíos, reloj del servicio en curso y acción principal fija abajo.

- **Pantallas:** ingreso (y cambio de la contraseña temporal); «Hoy» (lo de hoy y lo del siguiente día con trabajo); «Semana» (próximos días por fecha y días anteriores); el servicio, que cambia con su estado: programado (datos, «Cómo llegar», tanques, contacto e «Iniciar servicio»), en curso (reloj, gastos, datos de la instalación y «Culminar servicio») y culminado (resumen); «Registrar gasto»; «Cerrar servicio»; «Envíos» (lo pendiente y lo no aceptado, por servicio) y «Mi cuenta» (cierre de sesión).
- **De la maqueta, lo que espera al servidor:** checklist de fotos y cámara, trabajos realizados, incidentes, «¿Quién pagó?» y foto del comprobante en el gasto, los resultados «No ejecutado» y «Reprogramar», notificaciones, avisos y ajustes (modo oscuro). Hoy el cierre solo registra «Ejecutado».
- **Estado de envío siempre visible:** franja «Todo enviado · actualizado 7:44», «Sin señal. N registros guardados en el teléfono», «Enviando…» o «N registros no se aceptaron». Cada servicio muestra además lo suyo, y «Envíos» lleva el conteo en la barra inferior.
- **Lo que se ve es lo descargado más lo pendiente:** al iniciar el día sin señal, la pantalla ya lo muestra «En curso». Si luego el servidor lo rechaza, vuelve a su estado real y aparece el motivo.
- **Cuándo sincroniza:** al abrir, al volver a la app, al recuperar la señal, después de cada acción, cada dos minutos y al deslizar hacia abajo. Con la app cerrada no envía (queda para una entrega posterior).
- **Sesión:** los tokens van en el almacenamiento cifrado de Android. No se puede cerrar sesión con registros por enviar, para no perderlos.
- **Ubicación:** acompaña cada acción si el teléfono la da en pocos segundos. Sin permiso o sin GPS, la acción se registra igual.
- **Montos:** viajan como texto con dos decimales. El único cálculo de la app es el total de gastos que se muestra, sumado en céntimos enteros (nunca con decimales binarios).
- **Dirección de la API:** se fija al compilar (`--dart-define=API_URL=…`). El APK de entrega solo acepta HTTPS; el de depuración permite HTTP para la API local.

Cómo compilar y probar: [`apps/movil/README.md`](../apps/movil/README.md).

Pendiente antes de entregar el APK a CITEC: la **llave de firma** (la genera y custodia DIFFCODE/CITEC fuera del repositorio) y la dirección definitiva de la API.

## Lo que sigue

1. Checklist de fotos por actividad, con fecha, hora y GPS, y subida en segundo plano (almacenamiento Backblaze B2).
2. Partidas realizadas, adicionales con foto de sustento e incidentes.
3. Informe por actividad armado con las fotos de la app.
4. Envío en segundo plano con la app cerrada.
5. Notificaciones y avisos (requiere Firebase), ajustes y modo oscuro.
