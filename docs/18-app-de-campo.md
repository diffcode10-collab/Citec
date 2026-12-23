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

## Lo que sigue

1. Checklist de fotos por actividad, con fecha, hora y GPS, y subida en segundo plano (almacenamiento Backblaze B2).
2. Partidas realizadas, adicionales con foto de sustento e incidentes.
3. Informe por actividad armado con las fotos de la app.
