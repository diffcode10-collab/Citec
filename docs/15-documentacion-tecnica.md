# Documentación técnica (REQ-040)

Referencia para quien mantenga el sistema. El contexto y las reglas de negocio están en [03-reglas-de-negocio.md](03-reglas-de-negocio.md) y [04-modelo-de-dominio.md](04-modelo-de-dominio.md); el despliegue y los respaldos, en [14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md). El manual para los usuarios está en [manual/](manual/README.md).

## 1. Arquitectura

```
Navegador ──HTTPS──► Caddy ──► web (React, estáticos)
                         └──► /api ──► API (NestJS) ──► PostgreSQL 16
                                          ├─► Chromium (PDF)
                                          ├─► SMTP corporativo (alertas)
                                          └─► BCRP (tipo de cambio)
```

Monorepo **pnpm** + **Turborepo**:

| Paquete | Ruta | Contenido |
|---|---|---|
| `@citec/api` | `apps/api` | API REST en NestJS 12 (ESM), Prisma 7 sobre PostgreSQL 16 |
| `@citec/web` | `apps/web` | SPA en React 19 + Vite, Tailwind 4, shadcn/ui (Radix), TanStack Router/Query/Table, React Hook Form + Zod |
| `@citec/shared` | `packages/shared` | Tipos y cálculos puros que usan la API y la web, con pruebas |
| — | `infra/` | Docker Compose de desarrollo y de producción, Caddy y scripts del VPS |
| — | `scripts/manual/` | Entorno aislado, datos ficticios, capturas y PDF del manual |

Toda regla de negocio y todo cálculo viven en el **servidor** (o en `@citec/shared`, con pruebas). La web oculta lo que el rol no puede hacer, pero la API lo vuelve a validar siempre.

## 2. Módulos de la API (`apps/api/src`)

Un módulo por dominio, registrado en `app.module.ts`. Las convenciones (ESM, Zod, bitácora en la misma transacción, `Decimal`, vigencias) están en [apps/api/README.md](../apps/api/README.md).

| Módulo | Responsabilidad | Requerimientos |
|---|---|---|
| `auth` | Login con argon2, token de acceso (JWT, 15 min) y refresh token en cookie httpOnly (7 días, rotativo, revocable), bloqueo tras 5 intentos (15 min), cambio de clave (conserva la sesión actual y revoca las demás; la web obliga a cambiarla si `debeCambiarClave`). Guarda global: toda ruta exige sesión salvo `@Publico()` | REQ-004 |
| `usuarios` | Altas, edición, roles, bases, inactivación y restablecimiento de clave | REQ-005 |
| `bitacora` | Registro transversal (`BitacoraService.registrar`) y consulta de solo lectura | REQ-006 |
| `catalogos` | Catálogos editables (códigos del acta, tipos, motivos…) y bases. Los de la importación de Solgas (servicio de Solgas, alcance, rubro, clasificación) se alimentan solos; el servicio de Solgas se mapea a la actividad principal (`actividadId`). Los motivos de reprogramación llevan su plan de acción (`accion`: categoría, responsable, acción sugerida, plazo en días; tabla `motivo_accion`) | REQ-010, REQ-050, REQ-064 |
| `parametros` | Parámetros tipados y condiciones horarias (recargos) | REQ-012 |
| `personal` | Personas (habilitación por SCTR, examen médico e inducción) y cuadrillas (con su capacidad en servicios por día, `capacidadDia`; `null` = el parámetro) | REQ-007, REQ-065 |
| `vehiculos` | Vehículos de las cuadrillas (adenda): documentos con vencimiento, odómetro con historial (`POST /vehiculos/:id/odometro`; no retrocede), mantenimiento por kilometraje (`POST /vehiculos/:id/mantenimiento`) y alertas calculadas en `packages/shared/src/vehiculos.ts` con los parámetros `VEHICULO_AVISO_KM_MANTENIMIENTO` y `VEHICULO_AVISO_DIAS_VENCIMIENTO`. `GET /servicios/:id/vehiculo` dice qué vehículo lleva el próximo cierre; `culminar` acepta `odometroKm` | REQ-083 |
| `instalaciones` | Instalaciones y tanques, importación desde Excel con validación previa | REQ-008 |
| `tarifario` | Partidas y tarifas con vigencia, importación del tarifario | REQ-009 |
| `actividades` | Actividades principales, ayuda memoria (partidas sugeridas por capacidad) y kit de materiales por rango de capacidad (`/actividades/:id/kit-materiales`; importación `POST /actividades/kit-materiales/importar?simular=true\|false` y plantilla `GET /actividades/kit-materiales/plantilla`, solo Gerencia y Coordinación; el SOMA no lo ve) | REQ-009, REQ-035, REQ-061, REQ-063 |
| `materiales` | Materiales y precios con vigencia | REQ-011 |
| `stock` | Stock por base (`/stock-materiales`): conteos con historial (el vigente es el último no anulado; `POST /stock-materiales/conteos`, `POST /stock-materiales/conteos/:id/anular` con motivo), stock mínimo (`PUT /stock-materiales/minimo`, `null` lo quita), lista con `?bajoMinimo=true` e importación `POST /stock-materiales/importar?simular=true\|false` con plantilla `GET /stock-materiales/plantilla`. Consultan todos menos el SOMA; registran los roles de la operación, solo en sus bases | REQ-067 |
| `tipo-cambio` | Tipo de cambio diario (BCRP y manual) y consulta del vigente | REQ-013 |
| `servicios` | Registro del servicio con el código de acta de Solgas (único: 409 si se repite; sugiere base, tanque y código de servicio a partir del código), edición con historial, reprogramar y reasignar (ambos exigen PRELIMINAR, regla R1), cancelar, anular, bolsa (filtros por lote, «por revisar», base por confirmar, sin ficha y estado de liquidación `?liquidacion=`), `POST /servicios/:id/revision-importacion` y `POST /servicios/:id/confirmar-base` | REQ-014, REQ-015, REQ-016, REQ-050, REQ-068 |
| `control-solgas` | Datos de cobro de Solgas por servicio (`GET`/`PATCH /servicios/:id/control-solgas`: fecha de envío, AFI o gasto, tipo de trabajo, Solped, OC y HES; solo con valorización FINAL, motivo para corregir, bitácora `CONTROL_SOLGAS`), acta de liquidación en PDF (`GET /servicios/:id/acta-liquidacion/pdf`) y estado de liquidación (`estado.ts`, compartido con la bolsa y el tablero) | REQ-068 |
| `importacion-asignados` | Importación del Excel de asignados de Solgas por lote: `POST /importaciones/asignados?simular=true\|false` (vista previa y carga en una sola transacción; solo Gerencia y Coordinación), `GET /importaciones/lotes` y `GET /importaciones/lotes/:id` (roles globales) | REQ-050 |
| `valorizacion` | Versiones (BORRADOR → PRELIMINAR → actualización → POR_VALIDAR → FINAL/OBSERVADA), líneas, sugerencias de partidas y de materiales del kit (`/valorizaciones/:id/sugerencias-materiales`: lo no facturable entra como costo de CITEC sin ingreso), validación, comparación, montos y diferencias; también perfiles de mano de obra (`/perfiles-mano-obra`) | REQ-017 a REQ-020, REQ-031, REQ-032, REQ-035, REQ-063 |
| `programacion` | Programar y desprogramar (regla R1, capacidad, horario contractual; no se desprograma lo iniciado, ejecutado o cancelado) y agenda por rango. Plan de acción de las reprogramaciones: `GET /programacion/plan-accion?baseId=` (todos los roles, en sus bases; sin montos) y escalamiento por parámetros al reprogramar. Capacidad semanal de las cuadrillas: `GET /programacion/capacidad?baseId=&semana=` (servicios por cuadrilla y día frente a su capacidad, total y % de uso de la semana, servicios «por asignar»; todos los roles, en sus bases) | REQ-022, REQ-064, REQ-065 |
| `alertas` | Semáforo de fecha límite | REQ-023 |
| `tablero` | Indicadores del panel de inicio (con actas por enviar y monto por liquidar). Cumplimiento del mes: `GET /tablero/cumplimiento?baseId=&loteId=&mes=` (totales y por base, avance semanal, reprogramaciones por causa) y `GET /tablero/cumplimiento/:indicador` (`PROGRAMADOS`, `EJECUTADOS`, `PENDIENTES`, `REPROGRAMADOS`, `VENCIDOS`); mismos roles que el panel | REQ-026, REQ-066, REQ-068 |
| `ejecucion` | Inicio y culminación (reloj de 12 h), adicionales con sustento y autorización, requerimiento de materiales (suministros de la versión cerrada más el kit que la ficha aún no refleja, con su origen; comparado con el stock de cada base: faltante, su valor en USD y «Solicitar») | REQ-027, REQ-028, REQ-030, REQ-063, REQ-067 |
| `archivos` | Documentos de sustento: subida validada (tipo real y tamaño ≤ 20 MB), descarga y anulación | REQ-029 |
| `documentos` | PDF (Chromium) y Excel de la prevalorización, formatos FO-OP-07/08 y acta de liquidación (`acta-liquidacion.ts` arma el acta desde la última versión FINAL) | REQ-021, REQ-041, REQ-068 |
| `reportes` | Reportes en Excel: servicios, valorizaciones, diferencias, cumplimiento 12 h | REQ-034 |
| `notificaciones` | Correos de alerta con registro, deduplicación y reintentos; tareas programadas. Aviso de escalamiento por reprogramaciones (tipo `ESCALAMIENTO`, uno por servicio y nivel) y de stock bajo el mínimo (tipo `STOCK_BAJO_MINIMO`, uno por base y día). Servidor de correo y avisos configurables (`configuracion_correo`, `aviso_correo`) | REQ-033, REQ-064, REQ-067, REQ-110 |
| `health` | `GET /api/health` (público) | — |

## 3. Web (`apps/web/src`)

| Carpeta | Contenido |
|---|---|
| `router.tsx` | Rutas (TanStack Router). Todo lo que cuelga de `app` exige sesión |
| `navegacion.ts` | Menú lateral; `menuPara(rol)` quita las entradas restringidas |
| `layouts/app-shell.tsx` | Menú lateral, cabecera con la cuenta y contenido |
| `pages/` | Una carpeta por área: `servicios` (bolsa, ficha con pestañas, prevalorización), `operaciones` (importación de Solgas por lote), `programacion` (Gantt con la capacidad de las cuadrillas y los «por asignar», plan de acción, nota diaria, requerimiento), `reportes`, `maestros`, `admin` |
| `lib/` | Cliente HTTP (`api.ts`, renueva el token con la cookie de refresco), sesión en memoria (`sesion.ts`, `auth.tsx`), permisos por rol (`permisos.ts`), consultas por dominio (`datos.ts`, `valorizacion.ts`, `ejecucion.ts`, `control.ts`), formatos (`formato.ts`) |
| `components/` | Piezas comunes (tabla de datos, diálogos de confirmación y de motivo, insignias de estado) y `ui/` (shadcn/ui) |
| `styles/` | Tokens de la marca ([12-paleta-de-colores.md](12-paleta-de-colores.md)) |

Diseño adaptable (REQ-085): la app se revisa a 375, 768 y 1280 px. Ninguna pantalla debe desplazarse en horizontal; las tablas anchas van en un contenedor `overflow-x-auto` (queda posicionado por una regla base de `globals.css`, para que recorte los textos `.sr-only`). El diálogo base ya limita su alto y se desplaza: no hace falta repetirlo en cada diálogo.

El token de acceso vive **solo en memoria** (nunca en `localStorage`); al recargar, la sesión se recupera con la cookie httpOnly de refresco.

## 4. Paquete compartido (`packages/shared`)

| Archivo | Contenido |
|---|---|
| `valorizacion.ts` | Motor de cálculo: ingreso, costo, margen, IGV y total en USD/PEN, recargo horario, precio desde costo × factor, diferencias Δ1–Δ3 y tolerancia. Aritmética decimal exacta |
| `servicio.ts` | Lectura y normalización del código de acta (`leerCodigoActa`, `normalizarCodigoActa`, `errorCodigoActa`, `tanquePorIdentificador`; solo sugieren, nunca bloquean un código) y formato del número de cotización |
| `importacion-asignados.ts` | Importación del Excel de asignados de Solgas: encabezados tolerantes (tildes y codificación rota), lectura de la fila (fechas `dd/mm/aaaa` o `aaaa-mm-dd`, «—» = vacío), clasificación (nuevo, actualizado, omitido, con error), diferencias con el servicio (un vacío no borra) y código del lote |
| `kit-materiales.ts` | Kit de materiales (REQ-063): rangos de capacidad inclusivos (`null` = sin límite) y sus cruces, propuesta por tanques (`proponerKit`, `agruparTanques`: cantidad por tanque × tanques del rango, separada por «facturable») y qué parte del kit suma el requerimiento (`kitPorSumar`) |
| `stock-materiales.ts` | Stock por base (REQ-067): faltante frente al stock (`calcularFaltante`: faltante = máx(0, requerido − stock), valor en USD con el costo vigente, «Solicitar» si falta o el saldo queda bajo el mínimo), `stockBajoMinimo` y `conteoVigente` |
| `alertas.ts` | Semáforo de fecha límite por umbrales |
| `capacidad.ts` | Capacidad de las cuadrillas (REQ-065): capacidad efectiva (la propia o la general), semana de lunes a domingo y días laborables, nivel de carga del día (libre, lleno, sobrecarga, no laborable) y carga semanal (total, capacidad semanal y % de uso) |
| `cumplimiento.ts` | Indicadores de cumplimiento (REQ-066): programado en el mes (días del plan, también reprogramados), ejecutado en el mes, a tiempo, pendiente, vencido al corte, semanas del mes y avance semanal acumulado, reprogramaciones del mes (por fecha movida) y por causa |
| `plan-accion.ts` | Plan de acción de las reprogramaciones (REQ-064): categorías del motivo, nivel de escalamiento por umbrales, qué servicio requiere acción (vencido, programación vencida, reprogramado), fecha máxima para reprogramar, totales y reprogramaciones por causa |
| `estados-servicio.ts` | Estados del servicio y su orden |
| `bases.ts` | Bases (CTN, CTL, CTS) |
| `control-solgas.ts` | Datos de Solgas (campos, etiquetas y largos), estado de liquidación (`estadoLiquidacion`: por enviar, enviado, con orden de compra, con HES) y grupos del acta de liquidación (`grupoActa`, `entraEnActa`) |

## 5. Modelo de datos (resumen)

Esquema completo en `apps/api/prisma/schema.prisma`; el dominio se explica en [04-modelo-de-dominio.md](04-modelo-de-dominio.md).

| Grupo | Tablas |
|---|---|
| Acceso | `base`, `usuario`, `usuario_base`, `sesion` (refresh tokens por hash), `bitacora` |
| Configuración | `catalogo_item`, `motivo_accion` (plan de acción del motivo de reprogramación, 1:1), `parametro`, `condicion_horaria`, `tipo_cambio`, `correlativo` |
| Recursos | `persona`, `cuadrilla` (con `vehiculoId`), `cuadrilla_integrante`, `vehiculo`, `lectura_odometro` (REQ-083). Cuadrilla armada (REQ-087): no es una tabla; es `servicio_dia.armada` más el personal del día (`asignacion_personal`), con `servicio_dia.vehiculoId` y el resumen `servicio.cuadrillaArmada` |
| Instalaciones | `instalacion`, `tanque`, `instalacion_solgas` (datos de referencia de Solgas por número de instalación, REQ-073) |
| Tarifario | `actividad_principal`, `partida`, `tarifa_partida` (vigencias), `actividad_partida` (ayuda memoria), `kit_material` (kit por actividad y rango de capacidad), `material`, `precio_material`, `conteo_stock` (conteos por material y base, anulables con motivo), `stock_minimo`, `perfil_mano_obra` |
| Servicio | `servicio` (código de acta único; datos de Solgas, lote, `baseConfirmada` y `revisarImportacion`; programación, ejecución y montos de control), `historial_servicio`, `lote_importacion` (L-AAAAMMDD-NN con el detalle fila por fila) |
| Valorización | `version_valorizacion` (snapshot de tipo de cambio, factor, recargo e IGV), `linea_valorizacion` (valores congelados), `sugerencia_partida`, `sugerencia_material`, `adicional`, `diferencia`, `archivo`, `control_solgas` (datos de cobro de Solgas, uno por servicio, REQ-068) |
| Alertas | `notificacion` (clave única para no repetir avisos) |

Reglas transversales del esquema:

- **Dinero y cantidades** en `numeric` (`Decimal` de Prisma); en JSON viajan como texto. Nunca `float`.
- **Nada se borra:** no hay rutas `DELETE` ni borrado en cascada sobre entidades de negocio; se inactiva (`activo`) o se anula (`anuladoEn` + motivo).
- **Vigencias:** tarifas y precios no se sobrescriben; un cambio cierra la vigencia y abre otra. Una vigencia mal cargada se corrige con motivo (`PATCH /partidas/:id/tarifas/:tarifaId`, `PATCH /materiales/:id/precios/:precioId`, REQ-062): si cambia el inicio, se ajusta el fin de la anterior y no se aceptan cruces. Lo valorizado guarda una copia de tarifa, costo, factor y tipo de cambio, así que una corrección no lo altera.

## 6. Seguridad

| Tema | Cómo se resuelve |
|---|---|
| Autenticación | argon2 para las claves; JWT de 15 min en memoria; refresh token aleatorio en cookie httpOnly `SameSite=Lax` (y `Secure` en producción), guardado como hash y rotado en cada uso; cerrar sesión o cambiar la clave lo revoca |
| Fuerza bruta | 5 intentos fallidos → bloqueo de 15 min (queda en la bitácora) |
| Autorización | `@Roles(...)` por ruta: `ROLES_ADMIN` (Gerencia, Coordinación) para maestros, parámetros, usuarios, bitácora y notificaciones; `ROLES_OPERACION` (más Supervisor y Analista) para escribir la operación; validar u observar la valorización final, **solo Coordinación** |
| Bases | `filtroBase(usuario)` en los listados y `exigirBase(usuario, baseId)` al leer o escribir un registro de una base. Gerencia, Coordinación y Administración son globales |
| Validación | Zod en cada cuerpo y consulta, con mensajes en español; los montos se validan con expresión regular, sin `parseFloat` |
| Archivos | Se verifica el tipo real del contenido y el tamaño; se guardan fuera del directorio público y se descargan por la API con permiso de base |
| Trazabilidad | `BitacoraService.registrar` dentro de la misma transacción, con `antes`, `despues`, motivo y usuario. La bitácora solo se inserta |
| PDF | Chromium sin JavaScript y sin red: plantillas con CSS y logo embebidos |

## 7. Las cinco reglas en el código

| Regla | Dónde se hace cumplir | Prueba |
|---|---|---|
| R1 | `programacion.service.ts` (programar) y `ejecucion.service.ts` (`MENSAJE_R1`, iniciar y culminar) | `test/reglas-obligatorias.test.ts`, `programacion.test.ts`, `ejecucion.test.ts` |
| R2 | `ejecucion/esquemas.ts` (sustento obligatorio) y `adicionales.service.ts` (autorización y costo) | `reglas-obligatorias.test.ts`, `ejecucion.test.ts` |
| R3 | `ejecucion.service.ts` (plazo al culminar), `valorizacion.service.ts` (`enviarValidacion` fija `valorizadoEn` y `fueraDePlazo`), `notificaciones` (aviso cada 10 min) | `reglas-obligatorias.test.ts`, `notificaciones.test.ts` |
| R4 | `@Roles(Rol.COORDINACION)` en validar y observar; `registrarPresentado` exige versión FINAL | `reglas-obligatorias.test.ts`, `valorizacion-final.test.ts` |
| R5 | `exigirSustento` en `valorizacion.service.ts` (Δ1 al validar, Δ2 y Δ3 al registrar montos) | `reglas-obligatorias.test.ts`, `valorizacion-final.test.ts` |

## 8. Variables de entorno

Plantilla en [`.env.example`](../.env.example); el `.env` no se versiona. En producción se usan otras claves (ver [14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md)).

| Variable | Uso |
|---|---|
| `API_PORT` · `WEB_PORT` | Puertos de la API (3310) y de Vite (5310) en desarrollo. Vite toma `API_PORT` para su proxy de `/api` |
| `POSTGRES_PORT` · `POSTGRES_USER` · `POSTGRES_PASSWORD` · `POSTGRES_DB` | PostgreSQL de Docker en desarrollo (puerto 5544) |
| `DATABASE_URL` | Conexión de Prisma |
| `JWT_SECRET` | Firma de los tokens de acceso (largo y aleatorio). De él sale también la llave que cifra la contraseña del correo |
| `SEED_ADMIN_CLAVE` | Clave inicial del usuario `admin` que crea el seed (mín. 10) |
| `UPLOADS_DIR` | Carpeta de los documentos de sustento (relativa a `apps/api` o absoluta) |
| `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASS` · `SMTP_FROM` | Correo de respaldo. Manda el configurado en el sistema (REQ-110); sin ninguno, los avisos quedan como «Omitida» |
| `PLAYWRIGHT_BROWSERS_PATH=0` | Chromium dentro de `node_modules` (no en la caché global) |
| `NODE_ENV` | `production` activa la cookie `Secure`; `test` desactiva las tareas programadas |
| `TEST_DB_SUFIJO` | Opcional: base de pruebas distinta para ejecuciones en paralelo |

## 9. Comandos de desarrollo

Primera vez y URLs: ver el [README](../README.md#desarrollo-local).

| Comando | Qué hace |
|---|---|
| `pnpm dev` | API (`nest start --watch`) y web (Vite) |
| `pnpm db:up` · `pnpm db:down` · `pnpm db:logs` | PostgreSQL en Docker |
| `pnpm db:migrate` | Crea y aplica una migración desde `schema.prisma` |
| `pnpm db:deploy` · `pnpm db:seed` | Aplica migraciones · carga bases, catálogos, parámetros, actividades y `admin` |
| `pnpm --filter @citec/api generate` | Regenera el cliente de Prisma (`src/generated/prisma`, no versionado) |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm build` | Lo mismo que corre la integración continua |
| `pnpm format` · `pnpm format:check` | Prettier |

## 10. Pruebas

| Paquete | Herramienta | Alcance |
|---|---|---|
| `@citec/shared` | Vitest | Cálculos puros (valorización, diferencias, tolerancia, semáforo, código de acta) |
| `@citec/api` | Vitest + Supertest | La app completa contra una base real `<bd>_test` que `test/setup-global.ts` crea y migra. Cada prueba crea sus datos con códigos únicos |
| `@citec/web` | Vitest + Testing Library (jsdom) | Pantallas y componentes con la API simulada |

**`apps/api/test/reglas-obligatorias.test.ts` (REQ-039)** recorre el ciclo completo de un servicio contra la API real (registro → prevalorización → programación → inicio → adicional con sustento y autorización → culminación → versión nueva → envío fuera de plazo → validación solo por Coordinación → montos con diferencias) y comprueba que cada una de las cinco reglas bloquea lo que debe. Si una regla deja de cumplirse, la prueba falla y la integración continua impide el despliegue.

```bash
pnpm --filter @citec/api test -- reglas-obligatorias   # solo las 5 reglas
pnpm test                                              # todo el monorepo
```

La integración continua (`.github/workflows/ci.yml`) corre en cada PR y en `dev`, `test` y `main`: `format:check`, `lint`, `typecheck`, instala Chromium del proyecto, `test` y `build`, con un PostgreSQL 16 de servicio.

## 11. Tareas programadas

Con `@nestjs/schedule`, en hora de Lima. No corren en pruebas (`NODE_ENV=test`); allí se llama directo a los servicios. Ninguna lanza: los errores quedan en el log. Gerencia y Coordinación pueden ejecutarlas a pedido desde **Notificaciones** (`POST /api/notificaciones/ejecutar/:proceso`).

| Tarea | Horario (cron) | Qué hace |
|---|---|---|
| `notificaciones-plazo-12h` | Cada 10 min (`0 */10 * * * *`) | Regla R3: marca y avisa los servicios culminados sin valorizar dentro del plazo |
| `notificaciones-adicionales-pendientes` | L–V 08:00 (`0 0 8 * * 1-5`) | Un correo por base con los adicionales pendientes de autorización de más de 24 h |
| `notificaciones-fecha-limite` | Diario 07:30 (`0 30 7 * * *`) | Servicios por vencer (umbrales `DIAS_ALERTA_FECHA_LIMITE`) y vencidos |
| `notificaciones-stock-bajo-minimo` | L–V 07:45 (`0 45 7 * * 1-5`) | REQ-067: un correo por base con los materiales bajo el stock mínimo (clave `STOCK_BAJO_MINIMO:<base>:<día>`: uno al día mientras sigan bajo el mínimo) |
| `notificaciones-reintentos` | Minutos 5 y 35 (`0 5,35 * * * *`) | Reenvía los correos con error |
| `tipo-cambio-bcrp` | L–V 10:30 y 16:30 (`0 30 10,16 * * 1-5`) | Trae el tipo de cambio del BCRP; no toca los registros manuales |

Cada aviso tiene una clave única en `notificacion`: no se envía dos veces.

## 12. PDF y Excel

- **PDF** (`documentos/pdf.service.ts`): plantillas HTML con CSS y logo embebidos (`documentos/plantillas/`), impresas con Chromium headless de Playwright. El navegador se lanza bajo demanda y se reutiliza; un render a la vez (el VPS tiene 2 vCPU); cada render usa un contexto nuevo **sin JavaScript y sin red** y tiene un tope de 30 s. Formatos: prevalorización por versión (`GET /api/valorizaciones/:id/pdf`), FO-OP-07 semanal y FO-OP-08 diaria (`GET /api/programacion/formatos/semanal.pdf` y `diaria.pdf`; en Excel, `semanal.xlsx` y `diaria.xlsx`, `documentos/programacion.excel.ts`) y acta de liquidación con la última versión FINAL (`GET /api/servicios/:id/acta-liquidacion/pdf`, REQ-068).
- **Excel** (ExcelJS): prevalorización por versión (`/valorizaciones/:id/excel`), reportes (`/reportes/*.xlsx`, con `reportes/excel-tabla.ts`), requerimiento de materiales y plantillas de importación (instalaciones, partidas, materiales, ayuda memoria, kit de materiales, stock por base).
- Chromium vive dentro de `node_modules` (`PLAYWRIGHT_BROWSERS_PATH=0`). Instalación: `pnpm --filter @citec/api exec playwright install chromium-headless-shell`.

## 13. Despliegue y respaldos

Ambientes (pruebas y producción en el VPS de Hostinger), Docker Compose de producción, Caddy, secretos de GitHub, flujo `dev → test → main`, respaldos diarios y restauración: ver [14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md) y [10-flujo-de-ramas-y-ambientes.md](10-flujo-de-ramas-y-ambientes.md).

## 14. Manual de usuario

El manual está en [`docs/manual/`](manual/README.md) (Markdown). Sus capturas y su PDF se regeneran con `scripts/manual/` en un **entorno aislado**, sin tocar `citec_dev` ni los puertos de desarrollo:

| Archivo | Qué hace |
|---|---|
| `scripts/manual/entorno.sh` | Orquesta todo: `preparar` (recrea la base `citec_manual` en el PostgreSQL de Docker, migra, siembra y compila la API en `apps/api/node_modules/.cache/citec-manual`), `levantar` (API en :3320 y web en :5320), `datos`, `capturas`, `pdf`, `detener`, `borrar-bd`, `todo` |
| `scripts/manual/datos-demo.ts` | Datos **ficticios**: maestros por Prisma y el ciclo de los servicios por la API (con sus reglas): pendientes, programados, ejecutados, con adicionales, por validar, observados, FINAL con diferencias, reprogramados y cancelados |
| `scripts/manual/capturas.ts` | Playwright: capturas de escritorio (1440×900; la prevalorización a 1680) y de celular (390×844) en `docs/manual/img/` |
| `scripts/manual/generar-pdf.ts` | Markdown → HTML (conversor propio, sin dependencias) con la marca de CITEC → PDF A4 con índice paginado y numeración. Salida: `docs/manual/manual-usuario.pdf` (no se versiona) |

Las claves del entorno del manual (admin, usuarios demo y JWT) se generan al preparar y quedan en `data/manual/secretos.env`, que no se versiona. Para regenerar todo:

```bash
scripts/manual/entorno.sh todo   # unos 3 minutos
scripts/manual/entorno.sh pdf    # solo el PDF, tras editar el Markdown
```

Requisitos: `pnpm db:up`, `pnpm install` y el cliente de Prisma generado. Al terminar, `entorno.sh detener` apaga solo la API y la web del manual; `entorno.sh borrar-bd` elimina `citec_manual`.
