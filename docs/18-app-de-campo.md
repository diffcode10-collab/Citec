# App de campo (Fase 3)

Aplicación Android para los **técnicos de cuadrilla**. Muestra lo que la oficina programó en la web y registra lo que pasa en el servicio, también sin señal. Se entrega como APK; no se publica en Play Store.

## Decisiones (23/12/2026)

- **Tecnología:** Flutter, solo Android. El código vive en `apps/movil`, en este mismo repositorio.
- **Quién la usa:** los técnicos de la cuadrilla, con un usuario de rol `CAMPO` enlazado a su ficha del maestro de personal. Ese usuario no entra al sistema web. El **líder** inicia y cierra el día y registra los gastos; **cualquiera de la cuadrilla** llena el informe y reporta adicionales e incidentes (REQ-148, 31/12/2026; antes solo entraba el líder).
- **Gastos:** el líder los registra desde la app y entran al registro diario del servicio, igual que los que carga el analista. Quedan marcados «Registrado desde campo». Están dentro del alcance (no van a la adenda).
- **Videos:** el checklist solo marca que se hicieron. Los archivos los guarda CITEC.
- **Mapa:** la app abre la aplicación de mapas del teléfono; no lleva mapa propio.

## Cómo trabaja sin señal

1. El teléfono guarda una **copia local** de los días de servicio de la persona (base SQLite). La pantalla siempre lee de ahí.
2. Cada acción se guarda como una **operación pendiente** con un identificador único (UUID) generado en el teléfono.
3. Cuando hay señal, la app envía las operaciones **en orden**. El servidor aplica cada una con las mismas reglas de la web y responde su resultado.
4. Si la respuesta se pierde, la app reenvía: el servidor reconoce el identificador y **no aplica dos veces**.
5. Después de enviar, la app vuelve a descargar lo programado.

Reglas para los conflictos:

- La programación la manda la web. En la app es de solo lectura.
- Lo que la regla de negocio no permite queda **rechazado con su motivo**: la app lo muestra a quien lo registró y la web lo anota en el historial del servicio («App de campo») para que el analista lo revise.
- Si el reloj del teléfono va adelantado, el servidor registra su propia hora.

## API (`/api/campo`, REQ-101)

Solo el rol `CAMPO` usa estas rutas, y es lo único que ese rol puede usar.

| Ruta | Qué hace |
| --- | --- |
| `POST /campo/login` | Inicia sesión. Devuelve `accessToken` (15 min) y `refreshToken` (30 días). |
| `POST /campo/renovar` | Con el `refreshToken` devuelve otro `accessToken` y corre el vencimiento 30 días. El token de refresco **no rota**, para no perder la sesión si se corta la señal a mitad. |
| `POST /campo/salir` | Cierra la sesión. |
| `POST /campo/cambiar-clave` | Cambia la contraseña (obligatorio en el primer ingreso). |
| `GET /campo/servicios` | Días donde la persona está asignada: lo que falta hacer hasta 14 días adelante, aunque su fecha ya haya pasado; lo que está en curso; y lo cerrado en los **últimos 15 días** (REQ-159; antes 3). Trae servicio, instalación, tanques, contacto, personal, si es el líder de ese día (`soyLider`), los gastos (solo al líder), el informe (`fotos`, lo que pide la plantilla, y `puntos`, los trabajos agregados), su envío y la respuesta del analista (`informe`), a quién se le puede pedir el OK (`analistas`) y, si aplica, por qué no puede iniciar (`bloqueo` y `bloqueoCodigo`). No trae montos del servicio. |
| `GET /campo/historial` | Todos los días que la persona ya trabajó, del más reciente al más antiguo (REQ-159). `q` busca por cliente, instalación, acta o actividad; `pagina` y `porPagina`. Cada fila trae cuántas fotos se tomaron ese día y en qué quedó su informe. |
| `GET /campo/historial/:diaId` | Un día del historial, con el mismo detalle de la descarga. Solo si la persona estuvo asignada. |
| `POST /campo/operaciones` | Recibe hasta 50 operaciones. Responde el resultado de cada una: `APLICADA`, `RECHAZADA` (con `error`) o `PENDIENTE` (fallo temporal: se reenvía). |
| `POST /campo/fotos` | Una foto del informe, un comprobante o un sustento, en `multipart/form-data` (REQ-103). Responde igual que una operación. |
| `GET /campo/fotos/:adjuntoId` | Una foto del informe que ya está en el servidor, para verla en otro teléfono de la cuadrilla (REQ-148). |

Operaciones:

| Tipo | Datos | Regla que reutiliza |
| --- | --- | --- |
| `INICIAR` | — | Inicio del día (`EjecucionService.iniciar`). Exige prevalorización cerrada (R1) y que sea el siguiente día por trabajar. |
| `CERRAR_DIA` | `realizado`, `horasEjecutadas`, `odometroKm`, `comentario` (opcionales) | Cierre del día (`EjecucionService.culminar`). Al cerrar el último día el servicio queda ejecutado; cada día exige el OK a su informe (REQ-158). |
| `GASTO` | `concepto`, `detalle`, `monto`, `moneda`, `pagador` (`LIDER` o `DEPOSITO`) | Gasto «otro» del registro diario (`RegistroDiarioService.registrarGasto`). En el módulo Gastos queda con el líder como responsable y la modalidad según quién pagó: reembolso si lo pagó él, adelanto si CITEC le depositó (REQ-105). |
| `VIDEO` | `plantillaItemId`, `tanqueId`, `verificado` | Marca que el video del casillero se grabó (REQ-103). El video no se sube. |
| `PUNTO` | `descripcion` | Agrega al informe un trabajo que la plantilla no pide (REQ-148). Sus fotos llegan después, con `destino=PUNTO`. |
| `DESCRIBIR` | `foto` o `trabajo` (id de su operación) y `descripcion` | Corrige lo escrito en una foto ya enviada o en un trabajo agregado (REQ-148). |
| `ENVIAR_INFORME` | — | Envía el informe **del día** para el OK del analista (REQ-151, REQ-158). Pide al menos una foto de ese día; en el último, además, las obligatorias de la plantilla. Si ese día ya tiene uno enviado o aprobado, no lo repite. |
| `OK_INTERNO` | `analista` (nombre) | Sin señal: el analista dio el OK por teléfono (REQ-151). Permite cerrar; el analista lo confirma después. |
| `TRABAJO` | `lineaId`, `realizado` | Solo lo envían las versiones anteriores de la app: marcaba una partida cotizada como hecha (REQ-104). |
| `ADICIONAL` | `descripcion`, `cantidad` | Propone un adicional para que la oficina lo registre o lo descarte (REQ-104). |
| `INCIDENTE` | `descripcion` | Reporta un incidente (REQ-105). |
| `NO_EJECUTADO`, `REPROGRAMAR` | `motivo` | Cierra el día sin ejecutarlo y lo devuelve a la oficina (REQ-105). |

`INICIAR`, `CERRAR_DIA`, `GASTO`, `NO_EJECUTADO` y `REPROGRAMAR` son solo del líder del día. Las demás las puede enviar cualquiera de la cuadrilla, desde la fecha del día aunque el inicio del líder todavía no haya llegado (puede seguir en su teléfono, sin señal).

Toda operación lleva `id` (UUID), `servicioId`, `diaId`, `ocurridoEn` (hora del teléfono) y, si hay, `latitud` y `longitud`. Quedan guardadas en `operacion_campo`.

### El informe de campo (REQ-148)

«Trabajos realizados» es el informe del servicio. El técnico toma cada foto, describe lo que hizo y lo envía; el analista lo recibe ya puesto en la sección «Fotos» de su Acta de liquidación y completa lo demás.

- **Las pautas** son los puntos de la plantilla de la actividad (lo de «Fotos del servicio», abajo), con su antes y después.
- **Lo que la plantilla no pide** se agrega como otro trabajo (`PUNTO`): una descripción y las fotos que hagan falta, marcadas o no como antes o después. En el acta es un grupo de fotos más, con la etiqueta «Agregado desde campo».
- **Descripción:** cada foto puede llevar un texto (hasta 500 letras). En el acta se imprime al pie de la foto, y el analista lo puede corregir.
- **Volver a tomar una foto:** la nueva viaja con `reemplazaA` (el id de la anterior) y ocupa su lugar. La anterior sale del informe, pero se conserva y queda en la bitácora.
- **Toda la cuadrilla ve el mismo informe**, con el nombre de quien tomó cada foto.
- Las partidas cotizadas ya no bajan a la app. Lo que se marcó antes se sigue viendo en la pestaña «Ejecución» del servicio.

### El OK del analista, cada día (REQ-151, REQ-158)

Al terminar **cada día de trabajo**, un técnico toca «Enviar informe al analista». En un servicio de tres días hay tres envíos y tres OK (indicación de CITEC del 31/12/2026; antes era uno solo, al final). Los analistas de la base y Coordinación lo ven en la campana del sistema y, si el correo está configurado, reciben un aviso. Lo revisan con sus fotos en la pestaña «Ejecución» del servicio (`GET /servicios/:id/informe-campo`) y responden ahí o desde el Acta de liquidación: **dar el OK** (`POST /informes-campo/:id/aprobar`) o **devolver** con lo que falta (`…/devolver`).

- **Sin el OK, `CERRAR_DIA` se rechaza**, sea el día que sea. Los cierres sin ejecutar no lo piden.
- **Qué se exige:** cada día, al menos una foto suya. Las obligatorias de la plantilla se completan a lo largo del servicio y se piden en el último: las de «después» no existen antes.
- **La web muestra el avance por día:** en «Ejecución», cada día trae sus fotos, su estado y su propio botón para dar el OK. Las fotos aparecen a medida que llegan, sin esperar el envío.
- **Devuelto:** la app avisa, muestra la nota y deja corregir y enviar otra vez. Cada envío queda guardado.
- **Aprobado:** lo de ese día ya no se cambia desde la app (ni volver a tomar sus fotos ni corregir sus textos). Los otros días siguen abiertos. Lo que otro teléfono tenía por subir sí se recibe.
- **En «Acta de liquidación»** el servicio aparece desde que llegan sus fotos, marcado «En ejecución · 1 de 2 días cerrados». El PDF definitivo sigue esperando la valorización FINAL.
- **Sin señal:** la app ofrece «Registrar el OK del analista», con los nombres de la base o uno escrito. Con eso se cierra. El sistema lo muestra al analista como «Validado sin señal: falta confirmarlo».
- **Qué queda:** el historial del servicio y la bitácora guardan quién envió, quién dio el OK o lo devolvió, y el OK dado sin señal, con la hora del teléfono.

### Fotos del servicio (REQ-103)

- **La lista sale de la plantilla de informe de la actividad** (REQ-100): los mismos casilleros que arma la web, en el mismo orden y repetidos por tanque. `GET /campo/servicios` los envía en `fotos`, con lo que el servidor ya recibió en cada uno (`tomas`: quién tomó cada foto, cuándo, si es de antes o de después y su descripción; `verificado` para el video). Una actividad sin plantilla activa no pide fotos.
- **`POST /campo/fotos`** recibe los campos `id` (UUID), `servicioId`, `diaId`, `plantillaItemId`, `tanqueId`, `momento` (`ANTES` o `DESPUES`), `descripcion`, `reemplazaA`, `ocurridoEn`, `latitud`, `longitud` y el archivo en `archivo` (JPG, máximo 8 MB). Es idempotente por `id`: reenviada, no se duplica.
- **La foto entra directo al expediente del servicio**, en su casillero, durante la ejecución: cuando el analista abre el informe, las fotos ya están. Guarda cuándo y dónde se tomó (`tomadaEn`, `latitud`, `longitud`) y la operación que la envió.
- Se aceptan desde la fecha del día (o con el día culminado, para completar lo que faltó). Si la oficina retiró el casillero del informe, la foto se rechaza con ese motivo.
- Los archivos van al mismo almacenamiento que el resto de adjuntos del sistema (disco del servidor). Pasarlos a Backblaze B2 es un cambio de almacenamiento que no toca la app.

### Comprobante del gasto (REQ-105)

`POST /campo/fotos` con `destino=GASTO` y `referencia=<id de la operación GASTO>` deja la foto como sustento del gasto, en los archivos del servicio. Llega después del gasto; si el gasto no existe o fue anulado, se rechaza con ese motivo. En la web, el gasto aparece en el módulo Gastos con la etiqueta «Desde campo».

### Adicionales (REQ-104)

- Lo que la cuadrilla informa es una **propuesta sin monto** (`reporte_campo`), con su foto (`POST /campo/fotos` con `destino=REPORTE` y `referencia=<id de la operación ADICIONAL>`). En la web aparece dentro de «Adicionales», en «Informados desde campo, por atender»:
  - **Registrar** abre el formulario de siempre ya lleno, con la foto como sustento (regla R2). La oficina pone el motivo y el monto, y decide si pide la autorización del cliente. La propuesta queda atendida.
  - **Descartar** pide un motivo, que la cuadrilla ve en su app.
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

El diseño sigue la **maqueta de DIFFCODE** («CITEC Campo · maquetas de la app», 13 pantallas): barra azul con el isotipo, franja de envío a todo el ancho, filas con la hora en una columna, barra inferior Hoy / Semana / Historial / Envíos, reloj del servicio en curso y acción principal fija abajo.

- **Pantallas:** ingreso (y cambio de la contraseña temporal); «Hoy» (lo de hoy, lo atrasado y lo del siguiente día con trabajo); «Semana» (próximos días por fecha); «Historial» (lo ya trabajado); el servicio, que cambia con su estado: programado (datos, «Cómo llegar», tanques, contacto e «Iniciar servicio»), en curso (reloj, gastos, datos de la instalación y «Culminar servicio») y culminado (resumen); «Registrar gasto»; «Cerrar servicio»; «Envíos» (lo pendiente y lo no aceptado, por servicio), «Avisos» y «Ajustes» (apariencia, notificaciones y cierre de sesión).
- **Trabajos realizados (REQ-103, REQ-148):** el servicio muestra «Trabajos realizados — 8 de 13 · faltan 5 obligatorias · 2 agregados». La lista numera lo que pide el formato de CITEC; «antes» y «después» van juntos y el video solo se marca. Al final van los trabajos agregados. Tocar un punto sin fotos abre la cámara; con fotos, muestra cada una con su texto, quién la tomó y las opciones de corregir el texto o volver a tomarla.
- **La cámara:** las fotos **solo se toman con la cámara de la app**. Debajo se ve el sello que quedará grabado al pie de la imagen, en este orden: fecha y hora, coordenadas con su precisión, y nombre de la instalación, guion y su número. La imagen se reduce a 1600 px para que suba con poca señal. Después de cada foto se revisa: se describe, se guarda o se repite, y pasa sola a la siguiente.
- **Foto borrosa (REQ-150):** al tomarla, el teléfono mide si salió movida o desenfocada y avisa en la revisión, con «Repetir» a la mano. Solo avisa: no impide guardarla. La medida compara los bordes finos con los gruesos (`lib/logica/nitidez.dart`) y se hace en el teléfono, sin señal. Con fotos reales de expedientes, 1 de 63 nítidas dio una falsa alarma y más del 90 % de sus copias borrosas se detectó.
- **Dictado (REQ-150):** todos los cuadros de texto largos tienen un micrófono. Se toca, se habla y el texto aparece mientras tanto; se puede corregir. **El audio no se guarda ni se envía a CITEC:** solo queda el texto. Lo transcribe el reconocimiento de voz del propio teléfono (`speech_to_text`). La app pide primero que se haga dentro del teléfono; si no tiene el español descargado, usa el servicio de voz de Android, que **envía el audio a Google** y necesita señal. Para dictar sin señal hay que descargar el español una vez en Ajustes de Android → Reconocimiento de voz sin conexión.
- **Historial (REQ-159):** los días que la persona ya trabajó, por mes, con sus fotos y la respuesta del analista. Se busca por cliente, instalación, acta o trabajo. Los últimos 15 días están en el teléfono y se ven sin señal; lo anterior se pide al servidor y es solo de consulta.
- **Lo atrasado (REQ-159):** un día programado que no se trabajó sigue en «Hoy» con la etiqueta «Atrasado» hasta que se inicie o la oficina lo reprograme. Un día en curso está siempre en «Hoy», sea de la fecha que sea, y uno cerrado hoy se queda ahí hasta mañana.
- **Copias en el teléfono:** la foto enviada se conserva mientras el día esté en la lista (15 días), para verla sin señal. Las de los compañeros se piden al servidor al abrirlas.
- **Envío de fotos:** se guardan en el teléfono y se suben de una en una después de los registros; «Envíos» muestra cuántas faltan y cuánto pesan. «Cerrar el día» pide el OK del analista (REQ-158).
- **Gasto (REQ-105):** además del concepto y el monto, «¿Quién pagó?» (Yo lo pagué / Me depositaron) y la foto del comprobante, tomada con la cámara de la app. El comprobante sube después de su gasto.
- **Adicionales (REQ-104):** lo informado, con su estado. «Informar un adicional» pide qué se hizo, la cantidad y la foto de sustento (obligatoria).
- **Incidentes (REQ-105):** la lista de lo reportado y «Reportar un incidente», con foto opcional.
- **Cerrar servicio (REQ-105):** primero el resultado (Ejecutado, No ejecutado, Hay que reprogramar) y luego el resumen. «Ejecutado» exige el OK del informe del día; los otros dos, el motivo. Si quedan días, la app lo dice antes y después de cerrar: «Cierras solo el día 1. Sigue el día 2 de 2: 08/01».
- **Orden de envío:** primero los registros y después las fotos; una foto no sube mientras quede en cola algún registro de su día. El envío del informe, el OK y el cierre que le siguen son la excepción: esperan a que suban las fotos del informe, porque el servidor revisa que esté completo. Si se juntaron varios días sin señal, cada día sale entero antes que el siguiente.
- **Avisos (REQ-106):** en cada descarga la app compara lo nuevo con lo que tenía y avisa los servicios nuevos, los cambios de fecha u hora y los que salieron de la lista. Solo mira lo que falta hacer. El servidor informa hasta qué fecha llega la descarga (`hasta`) para no avisar como nuevo un servicio que solo entró en la ventana de 14 días. Se guardan los últimos 40 en el teléfono.
- **Apariencia (REQ-106):** Automático (la del teléfono), Claro u Oscuro. La elección se conserva al cerrar sesión. Las dos paletas están en `lib/tema.dart`.
- **Estado de envío siempre visible:** franja «Todo enviado · actualizado 7:44», «Sin señal. N registros guardados en el teléfono», «Enviando…» o «N registros no se aceptaron». Cada servicio muestra además lo suyo, y «Envíos» lleva el conteo en la barra inferior.
- **Lo que se ve es lo descargado más lo pendiente:** al iniciar el día sin señal, la pantalla ya lo muestra «En curso». Si luego el servidor lo rechaza, vuelve a su estado real y aparece el motivo.
- **Cuándo sincroniza:** al abrir, al volver a la app, al recuperar la señal, después de cada acción, cada dos minutos (cada medio minuto si se espera el OK del analista) y al deslizar hacia abajo.
- **Con la app cerrada (REQ-107):** si quedó algo por enviar, Android lo envía en cuanto vuelve la señal. Además, una revisión periódica (cada 15 minutos como mínimo; más espaciada si el teléfono ahorra batería) descarga la programación y muestra una notificación por cada cambio. Desde las 17:00 recuerda una vez «Mañana tienes N servicios», también sin señal. Al tocar la notificación se abre el servicio, y cada tipo se apaga en Ajustes. Con la app abierta, la tarea de fondo no trabaja.
- **Sin Firebase:** las notificaciones las arma la app con lo que descarga, así que no son instantáneas y dependen de que el fabricante del teléfono no bloquee el trabajo en segundo plano. Para avisos inmediatos haría falta Firebase.
- **Sesión:** los tokens van en el almacenamiento cifrado de Android. No se puede cerrar sesión con registros por enviar, para no perderlos.
- **En la oficina (REQ-125):** la sección «Fotos» del acta muestra la hora y la distancia de cada foto, y resalta las de más de 150 m o sin ubicación. Las obligatorias se revisan al recibir el envío del informe (REQ-151). Culminar desde la web sí las exige, o un motivo.
- **Coordenadas de la instalación (REQ-124):** las del maestro o, si faltan, las de la base de Solgas. Sin ninguna de las dos no hay «Cómo llegar» (salvo que tenga su enlace de mapa) ni distancia de las fotos.
- **Ubicación:** acompaña cada acción si el teléfono la da en pocos segundos. Sin permiso o sin GPS, la acción se registra igual.
- **Montos:** viajan como texto con dos decimales. El único cálculo de la app es el total de gastos que se muestra, sumado en céntimos enteros (nunca con decimales binarios).
- **Dirección de la API:** se fija al compilar (`--dart-define=API_URL=…`). El APK de entrega solo acepta HTTPS; el de depuración permite HTTP para la API local.

Cómo compilar y probar: [`apps/movil/README.md`](../apps/movil/README.md).

Pendiente antes de entregar el APK a CITEC: la **llave de firma** (la genera y custodia DIFFCODE/CITEC fuera del repositorio) y compilarlo con la dirección de producción, `https://soft.citecservices.com/api`. Los APK 1.1.0 y 1.2.0 apuntan a pruebas. El servidor de producción ya tiene todo lo que usa la app desde el 02/01/2027; faltan también los usuarios de rol `CAMPO`.

## Lo que sigue

1. Notificaciones inmediatas (Firebase), solo si CITEC las necesita.
