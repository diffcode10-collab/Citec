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
| `GET /campo/servicios` | Días donde la persona es líder: desde 3 días atrás hasta 14 adelante, más cualquiera en curso. Trae servicio, instalación, tanques, contacto, personal, los gastos que el líder registró, la lista de fotos del servicio (`fotos`) y, si aplica, por qué no puede iniciar (`bloqueo` y `bloqueoCodigo`). No trae montos del servicio. |
| `POST /campo/operaciones` | Recibe hasta 50 operaciones. Responde el resultado de cada una: `APLICADA`, `RECHAZADA` (con `error`) o `PENDIENTE` (fallo temporal: se reenvía). |

| `POST /campo/fotos` | Una foto de la lista del servicio, en `multipart/form-data` (REQ-103). Responde igual que una operación. |

Operaciones:

| Tipo | Datos | Regla que reutiliza |
| --- | --- | --- |
| `INICIAR` | — | Inicio del día (`EjecucionService.iniciar`). Exige prevalorización cerrada (R1) y que sea el siguiente día por trabajar. |
| `CERRAR_DIA` | `realizado`, `horasEjecutadas`, `odometroKm`, `comentario` (opcionales) | Cierre del día (`EjecucionService.culminar`). Al cerrar el último día el servicio queda ejecutado. |
| `GASTO` | `concepto`, `detalle`, `monto`, `moneda`, `pagador` (`LIDER` o `DEPOSITO`) | Gasto «otro» del registro diario (`RegistroDiarioService.registrarGasto`). En el módulo Gastos queda con el líder como responsable y la modalidad según quién pagó: reembolso si lo pagó él, adelanto si CITEC le depositó (REQ-105). |

| `VIDEO` | `plantillaItemId`, `tanqueId`, `verificado` | Marca que el video del casillero se grabó (REQ-103). El video no se sube. |
| `TRABAJO` | `lineaId`, `realizado` | Marca (o desmarca) una partida cotizada como hecha (REQ-104). Solo informa. |
| `ADICIONAL` | `descripcion`, `cantidad` | Propone un adicional para que la oficina lo registre o lo descarte (REQ-104). |
| `INCIDENTE` | `descripcion` | Reporta un incidente (REQ-105). |
| `NO_EJECUTADO`, `REPROGRAMAR` | `motivo` | Cierra el día sin ejecutarlo y lo devuelve a la oficina (REQ-105). |

Toda operación lleva `id` (UUID), `servicioId`, `diaId`, `ocurridoEn` (hora del teléfono) y, si hay, `latitud` y `longitud`. Quedan guardadas en `operacion_campo`.

### Fotos del servicio (REQ-103)

- **La lista sale de la plantilla de informe de la actividad** (REQ-100): los mismos casilleros que arma la web, en el mismo orden y repetidos por tanque. `GET /campo/servicios` los envía en `fotos`, con lo que el servidor ya recibió en cada uno (`fotos`, `antes`, `despues`, `verificado`). Una actividad sin plantilla activa no pide fotos.
- **`POST /campo/fotos`** recibe los campos `id` (UUID), `servicioId`, `diaId`, `plantillaItemId`, `tanqueId`, `momento` (`ANTES` o `DESPUES`), `ocurridoEn`, `latitud`, `longitud` y el archivo en `archivo` (JPG, máximo 8 MB). Es idempotente por `id`: reenviada, no se duplica.
- **La foto entra directo al expediente del servicio**, en su casillero, durante la ejecución: cuando el analista abre el informe, las fotos ya están. Guarda cuándo y dónde se tomó (`tomadaEn`, `latitud`, `longitud`) y la operación que la envió.
- Se aceptan con el día ya iniciado (o culminado, para completar lo que faltó). Si la oficina retiró el casillero del informe, la foto se rechaza con ese motivo.
- Los archivos van al mismo almacenamiento que el resto de adjuntos del sistema (disco del servidor). Pasarlos a Backblaze B2 es un cambio de almacenamiento que no toca la app.

### Comprobante del gasto (REQ-105)

`POST /campo/fotos` con `destino=GASTO` y `referencia=<id de la operación GASTO>` deja la foto como sustento del gasto, en los archivos del servicio. Llega después del gasto; si el gasto no existe o fue anulado, se rechaza con ese motivo. En la web, el gasto aparece en el módulo Gastos con la etiqueta «Desde campo».

### Trabajos realizados y adicionales (REQ-104)

- **Partidas cotizadas:** `GET /campo/servicios` envía en `trabajos` las partidas del contrato (B.2) de la prevalorización cerrada, con cantidad y unidad y **sin montos**. La marca del líder se guarda aparte (`trabajo_campo`) y la web la muestra en la pestaña «Ejecución» del servicio, en «Trabajos marcados en campo». No cambia la valorización: eso lo sigue decidiendo el analista.
- **Adicionales:** lo que el líder informa es una **propuesta sin monto** (`reporte_campo`), con su foto (`POST /campo/fotos` con `destino=REPORTE` y `referencia=<id de la operación ADICIONAL>`). En la web aparece dentro de «Adicionales», en «Informados desde campo, por atender»:
  - **Registrar** abre el formulario de siempre ya lleno, con la foto como sustento (regla R2). La oficina pone el motivo y el monto, y decide si pide la autorización del cliente. La propuesta queda atendida.
  - **Descartar** pide un motivo, que el líder ve en su app.
- La app muestra cada adicional como «pendiente de autorizar», «autorizado» o «no autorizado» con el motivo, y avisa cuando la oficina responde.
- La oficina usa `GET /servicios/:id/reportes-campo` y `POST /reportes-campo/:id/descartar`. El registro del adicional lleva `reporteCampoId`.

### Incidentes y días sin ejecutar (REQ-105)

- **Incidente:** `INCIDENTE` lleva la descripción y, si la hay, una foto (`destino=REPORTE`). Queda en el historial del servicio y en «Novedades de campo», con el plazo de 12 horas del informe escrito que pide el contrato con Solgas (docs/03, §7). Lo atiende la oficina o el SOMA, con una nota.
- **No ejecutado / Hay que reprogramar:** `NO_EJECUTADO` y `REPROGRAMAR` piden el motivo. El día vuelve a «Programado», sin hora de inicio (la hora en que empezó queda en el historial), y **la oficina decide**: lo reprograma o lo anula con las reglas de siempre. No cuenta como reprogramación hasta que la oficina la registra. Si el líder al final puede trabajar, vuelve a iniciar el día y lo informado queda atendido.
- Con estos dos resultados no se exigen las fotos obligatorias.
- **Dónde lo ve la oficina:** en Inicio, «Reportes de campo por atender» junta incidentes, días sin ejecutar y adicionales de sus bases (primero los incidentes). El SOMA, que entra por Homologación, ve ahí los incidentes y los atiende.
- `GET /reportes-campo/pendientes` y `POST /reportes-campo/:id/atender` (con `nota`). El aviso es dentro del sistema: no se envía correo.

## La app (`apps/movil`, REQ-102)

Primera entrega: ingreso, «Hoy», «Semana», el servicio (iniciar, gastos y culminar) y «Envíos», todo también sin señal.

El diseño sigue la **maqueta de DIFFCODE** («CITEC Campo · maquetas de la app», 13 pantallas): barra azul con el isotipo, franja de envío a todo el ancho, filas con la hora en una columna, barra inferior Hoy / Semana / Envíos, reloj del servicio en curso y acción principal fija abajo.

- **Pantallas:** ingreso (y cambio de la contraseña temporal); «Hoy» (lo de hoy y lo del siguiente día con trabajo); «Semana» (próximos días por fecha y días anteriores); el servicio, que cambia con su estado: programado (datos, «Cómo llegar», tanques, contacto e «Iniciar servicio»), en curso (reloj, gastos, datos de la instalación y «Culminar servicio») y culminado (resumen); «Registrar gasto»; «Cerrar servicio»; «Envíos» (lo pendiente y lo no aceptado, por servicio), «Avisos» y «Ajustes» (apariencia, notificaciones y cierre de sesión).
- **Fotos del servicio (REQ-103):** el servicio en curso muestra «Fotos del servicio — 8 de 13 · faltan 5 obligatorias». La lista numera lo que pide el formato de CITEC; «antes» y «después» van juntos y el video solo se marca. Las fotos **solo se toman con la cámara de la app**: la pantalla muestra la fecha, la hora, las coordenadas con su precisión y la distancia a la instalación, y ese sello queda grabado al pie de la imagen (reducida a 1600 px para que suba con poca señal). Después de cada foto pasa sola a la siguiente. Las fotos se guardan en el teléfono y se suben de una en una después de los registros; «Envíos» muestra cuántas faltan y cuánto pesan. «Culminar servicio» se habilita cuando están las obligatorias (se exige en el último día del servicio).
- **Gasto (REQ-105):** además del concepto y el monto, «¿Quién pagó?» (Yo lo pagué / Me depositaron) y la foto del comprobante, tomada con la cámara de la app. El comprobante sube después de su gasto.
- **Trabajos realizados (REQ-104):** la lista de lo cotizado, que se marca tocando la fila, y los adicionales informados con su estado. «Informar un adicional» pide qué se hizo, la cantidad y la foto de sustento (obligatoria).
- **Incidentes (REQ-105):** la lista de lo reportado y «Reportar un incidente», con foto opcional.
- **Cerrar servicio (REQ-105):** primero el resultado (Ejecutado, No ejecutado, Hay que reprogramar) y luego el resumen. «Ejecutado» exige las fotos obligatorias; los otros dos, el motivo.
- **Orden de envío:** primero los registros y después las fotos; una foto no sube mientras quede en cola algún registro de su día.
- **Avisos (REQ-106):** en cada descarga la app compara lo nuevo con lo que tenía y avisa los servicios nuevos, los cambios de fecha u hora y los que salieron de la lista. Solo mira lo que falta hacer. El servidor informa hasta qué fecha llega la descarga (`hasta`) para no avisar como nuevo un servicio que solo entró en la ventana de 14 días. Se guardan los últimos 40 en el teléfono.
- **Apariencia (REQ-106):** Automático (la del teléfono), Claro u Oscuro. La elección se conserva al cerrar sesión. Las dos paletas están en `lib/tema.dart`.
- **Estado de envío siempre visible:** franja «Todo enviado · actualizado 7:44», «Sin señal. N registros guardados en el teléfono», «Enviando…» o «N registros no se aceptaron». Cada servicio muestra además lo suyo, y «Envíos» lleva el conteo en la barra inferior.
- **Lo que se ve es lo descargado más lo pendiente:** al iniciar el día sin señal, la pantalla ya lo muestra «En curso». Si luego el servidor lo rechaza, vuelve a su estado real y aparece el motivo.
- **Cuándo sincroniza:** al abrir, al volver a la app, al recuperar la señal, después de cada acción, cada dos minutos y al deslizar hacia abajo. 
- **Con la app cerrada (REQ-107):** si quedó algo por enviar, Android lo envía en cuanto vuelve la señal. Además, una revisión periódica (cada 15 minutos como mínimo; más espaciada si el teléfono ahorra batería) descarga la programación y muestra una notificación por cada cambio. Desde las 17:00 recuerda una vez «Mañana tienes N servicios», también sin señal. Al tocar la notificación se abre el servicio, y cada tipo se apaga en Ajustes. Con la app abierta, la tarea de fondo no trabaja.
- **Sin Firebase:** las notificaciones las arma la app con lo que descarga, así que no son instantáneas y dependen de que el fabricante del teléfono no bloquee el trabajo en segundo plano. Para avisos inmediatos haría falta Firebase.
- **Sesión:** los tokens van en el almacenamiento cifrado de Android. No se puede cerrar sesión con registros por enviar, para no perderlos.
- **En la oficina (REQ-125):** la sección «Fotos» del acta muestra la hora y la distancia de cada foto, y resalta las de más de 150 m o sin ubicación. El servidor no rechaza `CERRAR_DIA` por fotos que faltan: llegan después del cierre. Culminar desde la web sí las exige, o un motivo.
- **Coordenadas de la instalación (REQ-124):** las del maestro o, si faltan, las de la base de Solgas. Sin ninguna de las dos no hay «Cómo llegar» (salvo que tenga su enlace de mapa) ni distancia de las fotos.
- **Ubicación:** acompaña cada acción si el teléfono la da en pocos segundos. Sin permiso o sin GPS, la acción se registra igual.
- **Montos:** viajan como texto con dos decimales. El único cálculo de la app es el total de gastos que se muestra, sumado en céntimos enteros (nunca con decimales binarios).
- **Dirección de la API:** se fija al compilar (`--dart-define=API_URL=…`). El APK de entrega solo acepta HTTPS; el de depuración permite HTTP para la API local.

Cómo compilar y probar: [`apps/movil/README.md`](../apps/movil/README.md).

Pendiente antes de entregar el APK a CITEC: la **llave de firma** (la genera y custodia DIFFCODE/CITEC fuera del repositorio) y la dirección definitiva de la API.

## Lo que sigue

1. Notificaciones inmediatas (Firebase), solo si CITEC las necesita.
