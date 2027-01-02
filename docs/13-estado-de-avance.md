# Estado de avance (Fase 1)

Corte del 02/01/2027. `dev`, `test` y `main` tienen **REQ-001 a REQ-163**. Producción se desplegó por primera vez el 23/12/2026 y recibió REQ-100 a 144 el 29/12, REQ-145 el 31/12 y REQ-146 a 163 el 02/01/2027, ya validados con CITEC. El resumen de abajo llega hasta REQ-095. Resume qué requerimientos del backlog (`.diffcode/backlog.json`) están implementados y verificados, y qué falta validar. El avance del tablero del Portal DIFFCODE lo gobiernan las ramas y los PR con código `REQ-…`, no este documento: las tareas pasan a «Hecho» cuando su código llega a `main`.

## Resumen

| | Requerimientos | Estado |
|---|---|---|
| Backlog inicial | REQ-001 a 041 | 41 implementados |
| Ajustes de la reunión del 28/11 | REQ-042 a 060 | 18 implementados y 1 parcial (REQ-048) |
| Levantamiento de actividades 2026 | REQ-061 y 062 | 2 implementados |
| Planificador de CITEC (fuera del contrato: adenda, ver [16](16-fuera-de-contrato.md)) | REQ-063 a 068 | 6 implementados |
| Menú, rediseño visual, formularios y homologación por requisito | REQ-069 a 072 | 4 implementados |
| Base B2B de Solgas (adenda) | REQ-073 | 1 implementado |
| Pedido del 22/12/2026 (REQ-083 va a la adenda) | REQ-074 a 086 | 13 implementados |
| Cuadrilla armada al programar (por clasificar) | REQ-087 | 1 implementado |
| Curva S del panel y Gantt de seguimiento (por clasificar) | REQ-088 y 089 | 2 implementados |
| Pedido del 23/12/2026, bloques 1 y 2 (por clasificar) | REQ-090 a 095 | 6 implementados en `dev` |
| **Total** | **95** | **94 implementados y 1 parcial** |

## Ambientes

| Ambiente | Rama | Estado |
|---|---|---|
| Desarrollo | `dev` | Igual que `test` y `main` (REQ-001 a REQ-163) |
| Pruebas | `test` | Desplegado en el VPS el 17/12/2026 con REQ-001 a 068 y todas las migraciones (respaldo previo `2026-12-17_1101`). El 16/12 se borraron los datos ficticios de la demostración (con respaldo previo en el VPS). Quedan los dos lotes reales de asignados de Solgas del 11/12 y el levantamiento de actividades 2026, con las respuestas de CITEC aplicadas el 17/12: 101 partidas, 52 materiales, 5 perfiles de mano de obra, el recargo «Fuera del horario» y la ayuda memoria (ver `docs/09`, P15). El 17/12 se cargaron además los datos del planificador de CITEC que sirven para registrar servicios nuevos, sin su historial: 285 instalaciones nuevas y 10 completadas con 601 tanques, 19 cuadrillas, 8 motivos de reprogramación nuevos y 3 renombrados, 8 tipos de documento, 115 partidas (17 no contractuales) y 546 materiales del kardex; después del despliegue, el plan de acción de los 14 motivos de reprogramación (3 con una propuesta de DIFFCODE, porque no están en el planificador), 127 filas de kits y 361 conteos de stock de Lima y Sur (ver `docs/09`, P16) |
| Producción | `main` | **Desplegado el 23/12/2026** en `soft.citecservices.com` con REQ-001 a REQ-099 y las 30 migraciones. Se copiaron de pruebas los maestros: bases, catálogos, motivos con plan de acción, parámetros, recargos horarios, tipo de cambio, 298 instalaciones con 601 tanques y los datos de Solgas, 8 actividades principales, 268 partidas con tarifa, ayuda memoria, 598 materiales con precios, kits y perfiles de mano de obra. **No** se copiaron cuadrillas, personal, vehículos, stock, lotes de asignados ni servicios: producción arranca sin servicios. No se corrió el `db:seed`: no existe el usuario `admin`; el único usuario es `soporte.diffcode` (Gerencia, de DIFFCODE), que crea a los demás. Respaldo previo y copia en `/root/copia-maestros-2026-12-23_0444` del VPS. **Pase del 02/01/2027** (PR 187, 6 migraciones): ensayado antes con una copia de la base real; respaldo propio en `/var/backups/citec/antes-de-pase_2027-01-02` e imágenes anteriores con la etiqueta `retorno-2027-01-02` |

- El VPS (Hostinger) ya está preparado para los dos ambientes: Caddy con HTTPS, PostgreSQL, respaldo diario y despliegue por GitHub Actions ([14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md)).
- Dominios de CITEC desde el 20/12/2026: producción `soft.citecservices.com` y pruebas `test.soft.citecservices.com`, con certificados de Let's Encrypt. Los temporales `*.sslip.io` ya no responden.

## Verificación automática

Todo el monorepo queda en verde con los mismos comandos que corre la integración continua (GitHub Actions, también en verde):

| Comando | Resultado |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm build` | En verde |
| `pnpm test` | **794 pruebas** · `@citec/api` 286 · `@citec/web` 275 · `@citec/shared` 233 |

> Las 2 pruebas de PDF de `apps/api/test/documentos.test.ts` necesitan el Chromium de Playwright (`pnpm --filter @citec/api exec playwright install chromium`). En una máquina sin él fallan por el entorno, no por el código.

- Las pruebas de la API corren contra una base PostgreSQL real (`*_test`).
- `apps/api/test/reglas-obligatorias.test.ts` recorre el ciclo completo de un servicio y comprueba las **5 reglas obligatorias** (R1 a R5). Si una falla, el CI falla y no se despliega.
- El despliegue a `test` y a producción vuelve a correr toda la CI (`ci.yml`) antes de publicar.

## Implementado: backlog inicial (REQ-001 a 041)

| Bloque | Requerimientos | Contenido |
|---|---|---|
| Base y acceso | REQ-001 a 006 | Monorepo, modelo de datos con migraciones, sistema de diseño, login propio (argon2, refresh en cookie httpOnly, bloqueo), usuarios, roles y permisos por base, bitácora y anulación con motivo |
| Maestros | REQ-007 a 013 | Cuadrillas y personal, instalaciones y tanques (importación Excel), actividades, partidas y tarifas con vigencia, catálogos, materiales, parámetros, tipo de cambio del BCRP |
| Servicios | REQ-014 a 016 | Formulario de alta y edición, ficha con historial (incluye ediciones), estados y cambios de fecha con motivo, bolsa de servicios |
| Prevalorización | REQ-017 a 021 | Motor de cálculo compartido, ficha con el flujo del Excel de Operaciones, grúa y otros, PRELIMINAR con N.° de cotización, PDF y Excel de la ficha |
| Programación | REQ-022 a 026, 041 | Asignación a cuadrilla y día (exige PRELIMINAR), semáforo de fecha límite, Gantt por base, nota diaria de WhatsApp, panel gerencial, formatos FO-OP-07 y FO-OP-08 en PDF |
| Ejecución | REQ-027 a 030 | Inicio y culminación con plazo de 12 h, adicionales con sustento y autorización, documentos de sustento, requerimiento de materiales |
| Valorización final | REQ-031, 032 | Versiones, validación solo por Coordinación, observación, montos presentado y aprobado, diferencias D1 a D3 con motivo, tolerancia, comparación de versiones |
| Control | REQ-033 a 036 | Alertas por correo (12 h, adicionales pendientes, fechas límite) con registro y reintentos, reportes Excel, sugerencia de partidas con registro de lo aceptado, Gantt proyectado vs. real |
| Infraestructura | REQ-037, 038 | Imágenes Docker, compose de producción con Caddy (HTTPS) y PostgreSQL, despliegue por GitHub Actions, respaldo y restauración. Ver [14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md) |
| Calidad | REQ-039, 040 | Prueba de las 5 reglas en el CI; manual de usuario y documentación técnica ([15-documentacion-tecnica.md](15-documentacion-tecnica.md), `docs/manual/`) |

## Ajustes de la reunión del 28/11 (REQ-042 a 060)

Observaciones de Gerencia en la primera presentación y requerimientos que la jefatura comparó con el backlog. Están en el módulo «Ajustes reunión 28/11», sin modificar los REQ-001 a 041. Cada uno entró a `dev` por su rama y su PR.

### Panel de inicio (REQ-042 a 049)

| Requerimiento | Estado | Qué se hizo |
|---|---|---|
| REQ-042 Filtro por lote | Implementado | Selector de **lote importado** (REQ-050), con «Todos los lotes» por defecto; el mes de asignación queda como filtro secundario. Todo el panel respeta el lote (tarjetas, listas, indicadores, comparativa, tendencia y alertas). `GET /tablero?loteId=…&mes=AAAA-MM` |
| REQ-043 Tarjetas del día | Implementado | Pendientes (respeta el mes), Programados para hoy, Vencen hoy, Vencido acumulado y Ejecutados hoy. Al hacer clic se abre la lista de sus servicios (`GET /tablero/tarjetas/:tarjeta`). Sin fecha límite no cuentan como vencidos ni «vencen hoy» |
| REQ-044 Indicadores | Implementado | En cantidad y USD sin IGV: **actas cargadas** (importadas, con lote), **prevalorizado** (con PRELIMINAR, monto preliminar), **ejecutado** (culminados) y **valorizado** (con valorización FINAL, monto final). Actas y ejecutado suman el monto de referencia: el final o, si no hay, el preliminar |
| REQ-045 Comparativa por base | Implementado | Una columna por base y el total: actas cargadas, prevalorizado, ejecutados con su ingreso, valorizado y diferencia. Respeta el lote y las bases del usuario |
| REQ-046 Prevalorizado vs. valorizado | Implementado | Gráfico de los últimos 6 meses y diferencia % resaltada si supera la tolerancia de Parámetros |
| REQ-047 Horas trabajadas | Implementado | Bloque «Horas trabajadas» del panel, con el lote, el mes y la base. **Ejecutadas**: suma de las horas de los días ejecutados (registro diario); **estimadas**: días del plan vigente (sin reprogramados ni anulados); **horas-hombre**: personas × horas registradas. Por actividad principal, promedio real frente al estimado por servicio y desviación %, solo de los servicios que terminaron su plan. Cálculo en `resumirHoras` (`@citec/shared`); `GET /tablero` devuelve `horas` |
| REQ-048 Buscar instalación por razón social | **Parcial** | El alta guiada de Operaciones (REQ-052) busca por número o razón social. El formulario clásico de servicio sigue buscando solo por número: quedó en espera por decisión del equipo |
| REQ-049 Etiquetas del Gantt | Implementado | La barra muestra hora y duración, N.° de instalación, razón social y distintivos con texto (Vencido, retraso, Homolog.) |

- El cálculo de la producción vive en `packages/shared/src/tablero.ts` (con pruebas) y lo usa la API.
- Las definiciones de lote, tarjetas, indicadores y horas las fijó la jefatura el 01/12/2026 (`docs/09`, P14).
- Los analistas ven los montos de producción (ingreso) de su base. Si CITEC confirma que los montos son solo para Gerencia y Coordinación (`docs/09`, P12.12), hay que ocultarlos para ese rol.

### Servicios, Operaciones y ejecución (REQ-050 a 060)

| Requerimiento | Estado | Qué se hizo |
|---|---|---|
| REQ-050 Importación de asignados de Solgas | Implementado | Carga el Excel de asignados como un **lote** (`L-AAAAMMDD-nn`) con vista previa antes de confirmar. Los servicios nuevos quedan pendientes y sin ficha. Al reimportar, los que cambiaron se actualizan y se marcan; los STAND_BY no se cargan hasta que cambien. La base se elige a mano. Catálogos de servicio Solgas, alcance, rubro y clasificación |
| REQ-051 Código de acta como identificador | Implementado | El código de acta de Solgas es único y reemplaza a la OT. Se lee para sugerir la base y el tanque (`leerCodigoActa` en `@citec/shared`), sin rechazar formatos nuevos |
| REQ-052 Operaciones: alta guiada | Implementado | Instalación → actividades principales → códigos de acta (los importados sin ficha o uno pegado a mano) → actividades secundarias de la ayuda memoria → una ficha por acta |
| REQ-053 «Otros» y Recertificación / Emisiones acústicas | Implementado | «Otros» lleva líneas y código manuales; Recertificación y Emisiones acústicas son una sola actividad principal |
| REQ-054 Fecha límite faltante | Implementado | La fecha límite es opcional y la completa el analista (edición normal, sin motivo, queda en el historial). Sin fecha no hay semáforo, alertas ni vencidos |
| REQ-055 Prioridad | Implementado | Baja, Media o Alta al programar; las prioridades numéricas anteriores pasaron a Media |
| REQ-056 Homologación con rol SOMA | Implementado · cambio de alcance | El analista registra los requisitos y el SOMA concluye la homologación. Mientras esté abierta no se puede programar, reprogramar ni reasignar. El SOMA no ve montos |
| REQ-072 Homologación: estado por requisito | Implementado · ajuste de REQ-056 | Cada requisito tiene su estado y el de la homologación se calcula con ellos (concluye sola); también se cambia a mano. Gerencia y Coordinación pueden reabrir lo concluido, con motivo |
| REQ-057 Programación por días | Implementado · cambio de alcance | Cada día del servicio tiene cuadrilla, hora y duración; reprogramar un día cuenta como reprogramación. El plazo de 12 h corre desde el cierre del último día. Aviso si el plan pasa la fecha límite |
| REQ-058 Registro diario | Implementado | Por cada día: lo realizado, horas, horas-hombre, movilización, repuestos, grúa y otros. Alimenta la valorización; no se puede enviar a validación con días pendientes |
| REQ-059 Armado de cuadrilla | Implementado · cambio de alcance | Al programar se elige el personal disponible del día (ocupado = horas que se cruzan). `GET /programacion/disponibilidad` |
| REQ-060 Requerimiento de materiales | Implementado | Cada servicio se identifica por su código de acta y la instalación (API, Excel y web), en lugar de la OT |

La homologación, la programación por días y el armado de cuadrilla se formalizaron como **cambio de alcance**.

## Levantamiento de actividades 2026 (REQ-061 y 062)

| Requerimiento | Estado | Qué se hizo |
|---|---|---|
| REQ-061 Importar la ayuda memoria desde Excel | Implementado | Maestros → Actividades y partidas → «Importar ayuda memoria». Plantilla con actividad, partida, capacidad mín. y máx., cantidad sugerida, por tanque, obligatoria, activo y motivo. Primero simula y muestra los errores por fila; luego carga todo en una transacción con bitácora. Un vínculo por actividad y partida: si existe se actualiza; con Activo = No se inactiva con motivo |
| REQ-062 Corregir el monto y la fecha de una tarifa o precio | Implementado | Pedido de CITEC en las respuestas L1, L2, L7 y L8. En Maestros → Partidas (panel «Tarifas») y Maestros → Materiales (panel «Precios», nuevo) cada vigencia tiene «Corregir»: monto o costo, moneda, fecha de inicio y, en tarifas, referencia, con motivo. Si cambia el inicio, el fin de la vigencia anterior se ajusta; no se acepta un inicio que se cruce con la anterior o la siguiente. Queda en la bitácora («Corrección de tarifa» / «Corrección de precio»). Las líneas ya valorizadas conservan su precio. Solo Gerencia y Coordinación |

## Planificador de CITEC (REQ-063 a 068)

Mejoras tomadas del planificador en Excel que CITEC usa hoy. Están fuera del contrato: se desarrollan en la Fase 1 y se presentan en la adenda ([16-fuera-de-contrato.md](16-fuera-de-contrato.md)). Las consultas abiertas están en `docs/09`, P16.

| Requerimiento | Estado | Qué se hizo |
|---|---|---|
| REQ-063 Kit de materiales por actividad y capacidad | Implementado | Maestros → Actividades: kit por actividad y rango de capacidad, con importación Excel. En la prevalorización, «Sugerir materiales» propone cantidad por tanque × tanques del rango; el analista acepta o descarta. El requerimiento de materiales suma el kit de los servicios sin ficha cerrada |
| REQ-064 Plan de acción y escalamiento | Implementado | Cada motivo de reprogramación tiene categoría, responsable, acción sugerida y plazo. Reprogramar exige la acción tomada. Desde la 2.ª reprogramación se avisa a Coordinación y a los analistas de la base; desde la 3.ª, también a Gerencia (parámetros). Pantalla Programación → Plan de acción |
| REQ-065 Capacidad de cuadrillas y carga semanal | Implementado | Capacidad por cuadrilla (o la general: 2 por día, 6 días). El Gantt muestra servicios por día frente a la capacidad, % de uso, sobrecarga y servicios por asignar. Superar la capacidad avisa, no bloquea |
| REQ-066 Indicadores de cumplimiento | Implementado | Inicio: programados, ejecutados, % de cumplimiento, % a tiempo, pendientes, reprogramaciones y vencido acumulado del mes, avance semanal y reprogramaciones por causa. Cada indicador abre su lista de servicios |
| REQ-067 Stock de materiales por base | Implementado | Maestros → Stock por base: conteos, stock mínimo e importación Excel. El requerimiento de materiales muestra stock, faltante, valor y «Solicitar». Aviso diario de stock bajo el mínimo. No es un kardex: los servicios no descuentan stock |
| REQ-068 Acta de liquidación y control de Solgas | Implementado | Ficha → Valorización: datos de Solgas (envío, AFI, Solped, orden de compra, HES) con motivo al corregir, y acta de liquidación en PDF desde la versión FINAL. Filtro de la bolsa por estado de liquidación y actas por enviar en Inicio |

Revisión de código (17/12/2026), corregida en los PR #36 a #39:

- REQ-063: aceptar un material del kit en un borrador lo sacaba del requerimiento hasta cerrar la versión; dos «Aplicar» a la vez podían duplicar la línea.
- REQ-064: la reprogramación esperaba al servidor de correo para responder.
- REQ-065: reasignar la cuadrilla no avisaba si la nueva superaba su capacidad.
- REQ-068: la API dejaba al SOMA filtrar la bolsa por estado de liquidación.

Desplegados en `test` el 17/12/2026, con el plan de acción de los motivos, los kits (127 filas) y el stock (361 conteos de Lima y Sur) ya cargados.

## Base B2B de Solgas (REQ-073)

Fuera del contrato (ver [16-fuera-de-contrato.md](16-fuera-de-contrato.md)). Pedido de Gerencia del 21/12/2026.

| Requerimiento | Estado | Qué hace |
|---|---|---|
| REQ-073 Datos de Solgas por instalación | Implementado en `dev` | Ficha → Resumen → «Instalación»: nombre de la instalación, canal, ficha según SAP, dirección, distrito, provincia y departamento de Osinergmin, latitud y longitud con enlace a Google Maps (las registradas en la instalación o, si faltan, las de Solgas: REQ-131) y las series de los tanques según SAP. Se cargan en Maestros → Instalaciones → «Importar datos de Solgas» (Gerencia y Coordinación), con plantilla y simulación. |

Decisiones a confirmar con CITEC:

- Los datos son de referencia: se guardan aparte (`instalacion_solgas`) y se buscan por número de instalación. No cambian la razón social, la dirección ni los tanques del maestro.
- Volver a importar reemplaza los datos de la instalación por los del archivo; cada cambio queda en la bitácora. Las altas de una importación se anotan en una sola entrada.
- Una instalación puede tener varios tanques en el SAP: se muestran todos, con su capacidad. Los que el SAP tiene sin serie salen como «Sin serie».

## Pedido del 22/12/2026 (REQ-074 a 086)

Trece pedidos de Gerencia tras usar `test`. Todos están en `dev`; ninguno se revisó todavía con usuarios.

| Requerimiento | Estado | Qué hace |
|---|---|---|
| REQ-074 Tanque por código de acta | Implementado | El servicio toma su tanque de la serie que trae el código de acta. `POST /instalaciones/completar-tanques-servicios` completa los servicios ya cargados (hay que llamarlo una vez en cada ambiente) |
| REQ-075 Crear ítem desde «Agregar línea» | Implementado | Gerencia y Coordinación crean un material o un perfil de mano de obra sin salir de la prevalorización |
| REQ-076 Recomendar por tanque | Implementado | «Agregar línea» pone primero, marcado «Recomendado», lo que aplica a la capacidad del tanque del servicio |
| REQ-077 Historial de «Otros adicionales» | Implementado · por clasificar | Al agregar una línea de «Otros» se ofrecen los conceptos ya usados en servicios de la misma actividad (descripción y unidad, no el costo) |
| REQ-078 PDF de la prevalorización | Implementado | Nombre del archivo, título y firmas según el pedido |
| REQ-079 Homologación: selector e historial | Implementado | El estado de cada requisito se cambia con un selector visible y el historial se lee como una conversación |
| REQ-080 Turnos y cuadrilla por día | Implementado · por clasificar | Cada día del plan puede tener hasta 4 turnos y su propia cuadrilla (una por día). El contador de días elegidos cambia de color y se ajusta con flechas |
| REQ-081 Formulario de persona | Implementado | Fechas alineadas y validación de documento, nombres y teléfono (reglas en `packages/shared`) |
| REQ-082 Bolsa de servicios | Implementado | Busca también por el nombre de la instalación y ordena los filtros |
| REQ-083 Módulo de vehículos | Implementado · adenda | Maestros → Vehículos: placa, documentos, odómetro y mantenimiento por kilometraje, con alertas. Detalle abajo |
| REQ-084 Requerimiento de materiales | Implementado | Deja fuera los servicios ya ejecutados y se descarga en PDF |
| REQ-085 Revisión del diseño adaptable | Implementado | Las 27 pantallas revisadas a 375, 768 y 1280 px. Detalle abajo |
| REQ-086 Nota diaria con datos mínimos | Implementado | Cada servicio de la nota lleva instalación, dirección, contacto (nombre, teléfono y correo, registrados a mano por CITEC en la instalación) y tanque; lo que falta no sale |

### Vehículos (REQ-083)

- **Datos**: placa (única, 6 o 7 letras y números), marca, modelo, año, base, SOAT y revisión técnica con su vencimiento. No se borra: se inactiva con motivo y deja de estar en su cuadrilla.
- **Cuadrilla**: cada cuadrilla puede llevar un vehículo activo de su base (Maestros → Cuadrillas).
- **Odómetro**: se registra a mano, al registrar un mantenimiento o al culminar un servicio (o cerrar un día); toma el vehículo de la cuadrilla del día. No acepta un valor menor que el anterior y cada lectura queda en el historial.
- **Mantenimiento por kilometraje**: fecha y odómetro del último mantenimiento más la frecuencia en km; el sistema calcula cuándo toca el siguiente.
- **Alertas** en la pantalla de Vehículos: mantenimiento cercano o pasado, SOAT y revisión técnica por vencer o vencidos. Umbrales en Parámetros → Vehículos: 500 km y 30 días por defecto.
- Límite: las alertas todavía no salen en Inicio ni por correo.

## Curva S del panel de inicio (REQ-088)

Pedido de Gerencia del 22/12/2026. Está en `dev`; no se revisó todavía con usuarios.

- La gráfica «Avance semanal» del cumplimiento pasa a ser «Avance acumulado (curva S)»: dos curvas, programado acumulado y ejecutado acumulado, en cantidad de servicios.
- **Por día**: cada día del mes elegido en el panel. Cierra en los programados y ejecutados del mes.
- **Por mes**: de enero a diciembre del año del mes elegido; suma los programados y ejecutados de cada mes. Un servicio con días en dos meses cuenta en ambos, igual que en los indicadores.
- Los días y meses que aún no llegan no tienen ejecutado. Una línea marca hoy (o el mes actual).
- Al pasar por la gráfica se ve el programado, el ejecutado y lo que falta por ejecutar. La tabla oculta da los mismos datos al lector de pantalla.
- Las fórmulas están en `packages/shared` (`curvaDelMes` y `curvaDelAnio`, en `cumplimiento.ts`). `GET /tablero/cumplimiento` devuelve `curva.dias` y `curva.meses`, y ya no devuelve `semanas`.

## Gráficos de gestión del mes (REQ-109)

Pedido del cliente del 24/12/2026: ver en el inicio los gráficos del Dashboard de su Planificador. Está en `dev`; no se revisó todavía con usuarios.

- El bloque «Gestión del mes» va debajo de las tarjetas del día, con los seis gráficos en el orden del Excel: por base, estado (dona), avance semanal, curva S, por actividad y por cuadrilla.
- Usa los filtros de lote, mes y base. Sin mes elegido, el actual. El mes es el de la programación.
- Cada barra y cada estado abre la lista de sus servicios.
- **Color:** Programado azul y Ejecutado verde en todos (el Excel usa ámbar en las barras y verde en la dona).
- La dona reemplaza a «Servicios por estado», que contaba por mes de asignación. La curva S pasó de «Cumplimiento» a este bloque.
- Debajo de la dona, «Sin programar» muestra los pendientes sin fecha y cuántos vencieron. La fila «Pendiente» solo sale si hay alguno con fecha en el mes.
- El % de cumplimiento de la semana va escrito sobre las barras, sin segundo eje.
- Las actividades son las del maestro; el Excel tiene además «Inspección y jabonosa», «Inspección post servicio» y «EA (por definir)».
- `GET /tablero/cumplimiento` devuelve `graficos`; la lista acepta `semana`, `actividadId`, `cuadrilla` y `estadoMes`. Sin migraciones.

## Gantt de seguimiento (REQ-089)

Pedido de Gerencia del 22/12/2026. En `test` desde el 22/12/2026; no se revisó todavía con usuarios.

- **Abrir la ficha**: toda la barra del servicio es un enlace a su ficha. Al volver, el Gantt conserva la base, la semana y los filtros (mientras no se recargue la página).
- **Información**: el ícono de la esquina superior derecha abre un panel ordenado: acta y estado, instalación, actividad, día y horario, rango, días de trabajo, fecha límite, vehículo, prioridad, ejecución real y avisos. No repite la cuadrilla ni el personal, que están en la columna «Cuadrilla». Se quitó la etiqueta que salía al pasar el cursor.
- **Todas las bases**: el selector de base la ofrece a quien ve más de una; las cuadrillas se agrupan por base. La capacidad semanal, «Por asignar» y el PDF FO-OP-07 siguen siendo por base.
- **Estados**: botones «Programados» (por defecto: programados y reprogramados) y «Todos», y uno por estado con la cantidad de servicios en el rango. Antes se veía todo servicio con días en el plan, también los ejecutados; ahora los ejecutados, observados y cancelados se ven al activar su estado.
- **Pendientes**: un servicio sin programar no tiene fechas tentativas, así que se ubica en su **fecha límite**, en la fila «Sin programar» de su base. Sin fecha límite no se puede dibujar: sigue solo en la bolsa.
- **Rango**: una franja punteada va del inicio al fin tentativos (ampliada si algún día de trabajo cae fuera); encima, los días de trabajo. Un servicio se ve en la semana aunque no tenga día de trabajo en ella.
- **Vencido que se arrastra**: un servicio abierto (pendiente, programado, reprogramado u observado) con el plazo pasado se pinta con un rayado rojo desde el día siguiente al plazo hasta hoy, semana tras semana, con «Vencido · N d». El **plazo** es el fin de su rango o su fecha límite, lo que llegue primero. Deja de arrastrarse al ejecutarlo, cancelarlo o reprogramarlo a una fecha que no pasó.
- **Instalación**: un buscador filtra por número o nombre de la instalación, sin distinguir tildes ni mayúsculas; con él solo se ven las filas que tienen algo.
- **Datos**: `GET /programacion/seguimiento` (servicios de cualquier estado con su tramo); la regla está en `packages/shared` (`seguimiento-gantt.ts`). Sin migraciones.
- Límites: la consulta trae como máximo 1500 servicios por rango. Una base con muchos pendientes vencidos llena la fila «Sin programar» al activar «Pendiente». El vencido del Gantt usa el plazo del plan; la tarjeta «Vencido acumulado» del panel sigue usando solo la fecha límite.

## Pedido del 23/12/2026, bloques 1 y 2 (REQ-090 a 095)

Lista de 21 pedidos de Gerencia. Se desarrollaron los 16 que no necesitaban más contexto; están en `dev`, revisados en local con datos ficticios y sin revisar todavía con usuarios. Los 3 módulos nuevos (Administrativo, Gastos y Acta de liquidación) esperan el material de CITEC (ver «Pendiente»).

- **Prevalorización (REQ-090)**:
  - El documento muestra el ubigeo como distrito, provincia y departamento, y ya no dice «(no cobrable)».
  - **Vista previa** antes de cerrar: el PDF en pantalla y, al lado, las firmas («Elaborado por» y «Revisado por», nombre y cargo escritos), que es lo único que se edita ahí. Con la versión cerrada no se cambian.
  - En B.2 (antes B.3) se puede **crear una actividad** que no está en el listado: se guarda en el tarifario como no contractual, con su tarifa, y queda disponible para los siguientes servicios. Solo Gerencia y Coordinación.
- **Gantt y turnos (REQ-091)**: la franja del rango lleva «Inicio» arriba a la izquierda del primer día y «Fin» arriba a la derecha del último. Un turno puede **cruzar la medianoche** (22:00–00:00, 22:00–02:00): se acepta, se avisa que termina al día siguiente y cuenta sus horas completas.
- **Vehículos y cuadrillas (REQ-092)**: año, odómetro y kilometrajes solo aceptan números. El SOAT y la revisión técnica se **adjuntan como archivo** (opcionales) y conservan su fecha de vencimiento. Las tablas de personal y de cuadrillas muestran el teléfono.
- **Nota diaria (REQ-093)**: se mantiene el resumen del día y se agrega **una nota por servicio**, como texto para copiar, con su cuadrilla, personal, vehículo y los datos de la instalación.
- **Carga masiva y eliminación (REQ-094)**:
  - Materiales y Actividades tienen «Carga masiva» por Excel con plantilla descargable: valida primero y crea solo lo que no existe.
  - Se pueden **eliminar** materiales, actividades, partidas y servicios **que nunca se usaron**, con motivo y bitácora. Lo que tiene historia se sigue inactivando o anulando (regla en `docs/03`, sección 8). Eliminan Gerencia, Administración y Coordinación.
- **Panel, menú y reportes (REQ-095)**:
  - Inicio dice «Cotizado» en lugar de «Prevalorizado». Los indicadores de producción son cuatro tarjetas por etapa (actas cargadas, cotizado, ejecutado y valorizado), cada una con su color, su monto y el porcentaje de las actas cargadas que llegó a esa etapa; arriba, la diferencia entre valorizado y cotizado.
  - El menú «Administración» se llama «Configuración».
  - En «Registrar gasto» el material se elige con un buscador que acota la lista mientras se escribe.
  - Reportes ofrece **«Servicios pendientes»** en Excel: lo que falta ejecutar, del más urgente al menos urgente, con los días al límite o el atraso.
  - En Operaciones, el número junto a cada actividad dice «(N por registrar)»: son las actas importadas de esa instalación que aún no tienen ficha.
- **Módulo Acta de liquidación (REQ-099)**, en `dev` desde el 23/12/2026:
  - Lista de servicios ejecutados con el estado del expediente; editor en pantalla dividida (datos a la izquierda, vista previa del PDF a la derecha; en el celular se alternan).
  - Expediente en un solo PDF: carátula, cotización, informe con fotos y conclusiones, anexos escaneados y legajo. Lo que falta se sombrea. PDF definitivo solo con valorización FINAL, guardado por versiones. Word de las partes generadas.
  - Biblioteca de firmantes (firma escaneada y legajo), accesorios en el maestro de tanques y «frase para la conclusión» en el maestro de partidas.
  - Trae 1 migración. Reglas en [03-reglas-de-negocio.md](03-reglas-de-negocio.md), sección 4.3. Falta validar con CITEC el formato impreso contra un acta real.
- **Plantillas de informe por actividad (REQ-100, Fase 3)**, en `dev` desde el 23/12/2026; **falta desplegarlo en `test`**:
  - Maestro en Acta de liquidación → «Plantillas de informe»: título del informe, lista de fotos (foto, antes y después o video; por tanque; obligatoria o «si aplica») y conclusiones. Una plantilla sirve a una o más actividades.
  - Vienen cargadas tres, según los formatos que entregó CITEC: mantenimiento y visita técnica (50 ítems), cambio de válvulas (13) y presurización de nitrógeno (8). Rotación y Otros quedan sin plantilla y siguen con grupos de fotos libres.
  - En el acta, «Aplicar plantilla» crea los casilleros de foto ya descritos y en orden (los ítems por tanque se repiten por tanque), sin duplicar los que existen. Los obligatorios incompletos salen entre lo que falta. El video se marca como verificado: no se sube.
  - «Proponer conclusiones» trae las de la plantilla; si no tiene, junta las frases de las partidas como antes. El tope de fotos por expediente sube de 60 a 150.
  - Trae 1 migración. La misma lista será el checklist de fotos mínimas de la app de campo.
- Límites conocidos: la disponibilidad del personal se compara dentro del mismo día, así que un turno de madrugada no bloquea a la persona la mañana siguiente. La carga masiva no actualiza registros existentes. Eliminar un servicio importado de Solgas no impide que una importación posterior lo vuelva a crear.

## Pedido del 23/12/2026, bloque 3: módulos nuevos (REQ-096 a 098)

Pedido de Gerencia del 23/12/2026, con los Excel que hoy lleva CITEC como referencia. Implementado en `dev` el 23/12/2026; **falta desplegarlo en `test` y revisarlo con usuarios**. No se carga el historial de esos Excel. Fuera del contrato: va a la adenda (`docs/16`).

- **Permisos de módulos (REQ-096)**: Administrativo y Gastos son módulos de acceso restringido. En Configuración → Usuarios, Gerencia marca con un check qué roles los ven; Gerencia siempre entra. Sin permiso, el módulo no aparece en el menú y la API responde 403. Cada cambio queda en la bitácora. Por defecto: Administrativo para Gerencia, Coordinación y Administración; Gastos, además, para el Analista.
- **Módulo Administrativo (REQ-097)**: control de cobro por servicio, con las 47 columnas del Excel de control de CITEC.
  - La tabla muestra lo principal; el N.° de instalación abre el registro completo. Lo que el sistema ya conoce se llena solo (instalación, acta, cliente, fechas, monto final, OC y HES de Solgas); el resto se registra a mano: OT, estado y pago de Manttone, status del informe y del acta, detracción, fechas de OC y HES, factura, vencimiento, pago real y orden de Telebanking.
  - **Status acta** es una lista editable (catálogo): Pendiente, Observado, Ejecutado, Entregado y Firmado.
  - La **detracción** se sugiere (12 % del monto con IGV, parámetro `DETRACCION`) y se puede cambiar.
  - Facturación y pago se deducen: con número de factura está «Facturado»; con fecha de pago, «Pagado».
  - Filtros por base, mes de culminación, estado, status acta, facturación y pago. «Descargar Excel» baja todos los registros del filtro con las 47 columnas.
- **Módulo Gastos (REQ-098)**: rendición de viáticos y gastos, gasto por gasto.
  - Cada gasto del registro diario de un servicio aparece solo, con su servicio, concepto y monto estimado. También se registran **gastos sin servicio**, a cargo de un responsable.
  - Por gasto se anota la modalidad (adelanto o reembolso), lo depositado, lo realmente gastado y los comprobantes (depósito, sustento y saldo). El sistema calcula la diferencia y a favor de quién queda: si sobró, el trabajador devuelve; si faltó, CITEC le repone. Con la fecha de saldo, el gasto queda saldado.
  - Arriba, los totales del filtro por moneda: estimado, depositado, gastado, por rendir y lo pendiente a favor del trabajador y de CITEC. Filtros por rango de fechas, base, responsable, estado y origen; con el responsable se ve todo lo que debe o se le debe.
  - «Descargar Excel» baja los gastos del filtro con las columnas del formulario de viáticos más las de la rendición.
  - En «Registrar gasto» del servicio, el tipo «Otro» sugiere los conceptos frecuentes (alimentación, peaje, hospedaje…) y admite cualquier otro.
  - **La valorización no cambia**: conserva el monto registrado al inicio; el monto real no entra. Es la consulta P17 de `docs/09`, pendiente de CITEC.
- Límites conocidos: el concepto y el monto estimado de un gasto de servicio solo se corrigen en el registro diario; un gasto de servicio se anula allí, no en el módulo. Los totales no convierten monedas: soles y dólares van por separado.
- **Pendiente**: el módulo «Acta de liquidación» (expediente en PDF para Solgas) está analizado con Gerencia; falta su pase para desarrollarlo.

## Fases 2 y 3: lo que faltaba (desde REQ-110)

Se desarrolla en `dev` y se valida en `test`; pasa a producción cuando CITEC lo valida. En producción: REQ-100 a 144 desde el 29/12/2026 y REQ-146 a 163 desde el 02/01/2027. La app de campo todavía no: su servidor está listo, pero el APK entregado apunta a pruebas (ver [18](18-app-de-campo.md)).

- **Correo y avisos configurables (REQ-110)**: en Configuración → Notificaciones hay dos pestañas nuevas.
  - *Servidor de correo*: servidor, puerto, usuario, contraseña y remitente. La contraseña se guarda cifrada y no se vuelve a mostrar; si cambia el servidor o el usuario, hay que escribirla de nuevo. Lo configurado aquí manda sobre las variables `SMTP_*`.
  - *Avisos*: cada aviso se activa, se desactiva y admite correos adicionales. Lo desactivado queda como «Omitida».
  - El supervisor de Solgas de cada base recibe el escalamiento por correo si se registra su dirección; si está vacía, no se le escribe.
  - Trae 1 migración. Los avisos salen cuando CITEC entregue la cuenta de correo.
- **Documentos del personal (REQ-111)**: el inicio lista a quien tiene SCTR, examen médico o inducción vencidos o por vencer, y sale un correo por base al faltar 30 y 7 días, al vencer y cada lunes mientras quede algo pendiente. Los días se cambian en Parámetros (`DIAS_AVISO_DOCUMENTOS`).
- **Semáforo del backlog (REQ-112)**: la bolsa cuenta y filtra los servicios abiertos por vencido, programación vencida, vence en 7 días o menos, en 30 días o menos, en plazo y sin fecha límite. Cada uno cae en una sola categoría y la lista sale por urgencia.
- **Faltantes en la programación diaria (REQ-113)**: la nota de WhatsApp y el PDF diario dicen, por servicio, si el material está completo, qué falta o si no tiene lista (ni ficha cerrada ni kit). El stock de la base se reparte desde hoy en el orden de la programación. El Excel del requerimiento trae la hoja «Material por servicio».
- **Riesgo de reprogramación (REQ-114)**: la bolsa y la ficha marcan los servicios abiertos de una instalación con 2 o más reprogramaciones o con un motivo repetido, y dicen la causa. El umbral está en Parámetros (`RIESGO_REPROGRAMACIONES_DESDE`; 0 la desactiva).
- **Plan semanal propuesto (REQ-115)**: en Planificación → Plan semanal, el sistema reparte los pendientes de la base por fecha límite y prioridad, los agrupa por zona (la de movilización o el distrito) y respeta la capacidad, el horario libre de cada cuadrilla y los días laborables. Dice por qué propone cada uno y por qué deja otros fuera. El analista cambia el día, la cuadrilla o el horario, o quita servicios; al confirmar rigen las reglas de siempre y se informa cuáles no se programaron. Propone un día por servicio.
- **Materiales en el plan semanal (REQ-127)**: el plan compara lo que pide cada servicio (ficha cerrada y kit) con el stock de la base, sin lo que usarán los servicios ya programados hasta el fin de esa semana. Al que le falta material lo propone el último día con cupo (de preferencia dentro de su plazo) y dice qué falta; no lo deja fuera. Si la base nunca contó un material, avisa que hay que verificarlo y no cambia el día.
- **Mejoras de acceso (REQ-128)**: «Olvidé mi contraseña» envía una contraseña temporal al correo registrado en la cuenta (vence en 30 minutos, sirve una vez y obliga a crear otra). Funciona cuando se registre la cuenta de correo del sistema; mientras tanto, la pantalla lo avisa. También: límite de intentos por conexión, cambios de usuario que rigen de inmediato, varias pestañas sin volver al ingreso, sesiones abiertas en «Mi cuenta» y accesos por usuario en Usuarios. El segundo paso con código no se hizo, por decisión del 29/12/2026.
- **Almacén (REQ-116)**: Planificación → Almacén. La salida se arma con lo que el servicio aún no se llevó; también se registran devoluciones e ingresos. El stock es el último conteo más los ingresos y devoluciones y menos las salidas posteriores. Sacar más de lo que hay pide motivo, y lo errado se anula con motivo. Lo entregado deja de pedirse en el requerimiento. El pedido sugerido cubre los servicios del rango y repone el mínimo (también en una hoja del Excel).
- **Contacto con el cliente (REQ-117, REQ-129)**: el contacto, el teléfono, el correo y los requisitos de acceso son de la instalación. Se ven en la sección «Instalación» de la ficha del servicio y se corrigen ahí con «Editar contacto»; el cambio vale para todos los servicios de la instalación y queda en la bitácora. Si el teléfono o el correo vinieron junto al nombre, el formulario los propone separados para revisarlos antes de guardar. La importación de asignados de Solgas ya los guarda separados (REQ-130), sin tocar un contacto registrado. Desde la ficha se abre WhatsApp con el mensaje escrito (lo envía la persona) o se envía el correo de la cita, si el correo está configurado. Cada intento guarda fecha, medio, resultado y comentario. Confirmar la cita marca el servicio como coordinado; pedir otra fecha quita la marca.
- **Grúa y cotizaciones (REQ-118)**: la regla se edita en Maestros → Actividades y partidas → Grúa, por actividad, tipo de tanque y capacidad. El servicio que la cumple se marca en la bolsa y en la ficha; el analista puede corregirlo con motivo. En la ficha se registran las cotizaciones y el cuadro calcula el total de cada una para las horas del trabajo (o las mínimas del proveedor), dice qué certificados faltan y señala la más económica. La elegida queda con su motivo. **Falta que CITEC indique las reglas**: sin ellas ningún servicio se marca solo. **Desde el 02/01/2027** la ficha ya no tiene la sección «Grúa» (pedido del usuario: la grúa se maneja en B.3), así que no hay pantalla para corregir la marca ni para las cotizaciones. El cuadro de cotizaciones quedó **fuera del alcance por ahora**, por decisión del usuario del mismo día. La regla y la etiqueta «Necesita grúa» siguen; la API y las tablas de cotizaciones se conservan, sin datos.
- **Programación en Excel (REQ-126)**: los formatos FO-OP-07 (Programación) y FO-OP-08 (Nota diaria) se descargan en PDF y en Excel, con los mismos servicios. El semanal trae la grilla por cuadrilla y una hoja «Detalle» con un dato por columna para filtrar; el diario, una fila por servicio con el equipo de su cuadrilla y el material.

## Cierre y seguimiento (Fase 3, 28/12)

- **Plazo del cierre documentario (REQ-119)**: desde la culminación corren 7 días para completar el informe y el acta. La lista de Acta de liquidación muestra los días que quedan. Se cumple al generar el PDF definitivo o al registrar el envío a Solgas. Sale un correo por base 2 días antes, al vencer y los lunes si queda algo pendiente. El plazo y los días de aviso están en Parámetros.
- **Alertas de atención (REQ-120)**: panel «Servicios por atender» en el inicio, con tres grupos: «Sin inicio» (pasaron 30 minutos de la hora programada y no se registró el inicio), «Sin evidencias» (ejecutado sin las fotos obligatorias o sin ninguna) y «Acta pendiente» (ejecutado sin PDF definitivo ni envío a Solgas). Cada una abre su servicio. Por correo, el sin inicio sale el mismo día y las evidencias al día siguiente; el del acta es el del plazo de cierre. La tolerancia está en Parámetros.
- **Ficha de la instalación (REQ-121)**: se abre desde el número en Maestros → Instalaciones y en la ficha del servicio. Reúne contacto y requisitos de acceso, tanques, historial de servicios con su monto (el SOMA no lo ve), documentos e indicadores: servicios, reprogramaciones y ejecutados a tiempo. Ahí se registran los vencimientos de preventivo, recertificación e inspección, de un tanque o de toda la instalación. Se avisa en el inicio y por correo a 30 y 7 días, al vencer y los lunes; los días están en Parámetros. Al marcar uno como realizado se programa el siguiente.
- **Ubicación por revisar (REQ-132)**: se avisa si las coordenadas de una instalación caen fuera del Perú (dice si falta el signo menos o si están intercambiadas) o a más de 5 km de las que tiene Solgas. El aviso sale al editar la instalación, en su detalle y en la ficha del servicio; no impide guardar. En Maestros → Instalaciones, el filtro «Ubicación → Por revisar» las reúne.
- **Búsqueda de instalaciones (REQ-133)**: en Maestros → Instalaciones la lista se filtra mientras se escribe; al borrar el texto vuelven a salir todas y «Limpiar» quita todos los filtros.
- **Documentos sin costos internos (REQ-134)**: el PDF y el Excel de la prevalorización y de la valorización ya no llevan el costo de compra ni el monto propuesto por el supervisor; esos datos solo se ven en el sistema.
- **Bloques de la prevalorización (REQ-135)**: A. Suministros, B.1 Mano de obra, B.2 Actividades y B.3 Facilidades y otras actividades, en la pantalla, el PDF y el Excel. La movilización y la grúa del registro diario (y las que ya existían) se ven en B.3; las reglas de cálculo no cambiaron.
- **Programar servicios vencidos (REQ-136)**: la fecha límite es una referencia. Al programar se puede elegir cualquier día desde la asignación; los que pasan la fecha límite se marcan y se avisan, y el aviso queda en el historial. El plan semanal también propone los vencidos. El semáforo «Vencido» no cambió.
- **Servicios anulados (REQ-137)**: en Servicios, el filtro rápido «Anulados» los lista con su fecha y motivo, y permite **reactivarlos** con motivo (también desde la ficha). El que estaba programado y sin iniciar vuelve a pendiente, porque sus días y su personal se liberaron al anularlo; el ejecutado conserva su estado. Queda en el historial y en la bitácora. «Cancelado» es otro estado y no se reactiva.
- **Textos de Inicio y de la cotización (REQ-138)**: Inicio dice «Servicios asignados» en lugar de «Actas cargadas» (es el mismo dato: lo importado de Solgas), y el PDF de la prevalorización ya no lleva «Prevalorización del servicio» bajo el título.
- **Gastos de un servicio (REQ-139)**: en el módulo Gastos, «Registrar gasto» permite elegir un **servicio** (abierto o ya ejecutado; se busca por acta, instalación o cliente) y la base sale del servicio. Se puede asociar o soltar después. Ese gasto se rinde en el módulo y **no entra a la valorización**: para eso se registra en el día del servicio. Todo gasto se puede **eliminar** con motivo, también el del registro diario: sale de la lista y de los totales, su línea deja de sumar en la valorización abierta y la bitácora guarda quién lo eliminó y sus datos. Lo que ya está en una valorización final no cambia. Trae 1 migración.
- **Gastos previstos (REQ-140)**: mientras el servicio no se inicia, su pestaña Ejecución y el módulo Gastos permiten registrar **gastos previstos** (tipo, concepto, monto, fecha prevista y, si se sabe, el responsable). Se les puede registrar el depósito como a cualquier otro. **No entran a la valorización.** Al ejecutar, los gastos se registran en su día como siempre; en ese formulario, «Traer de un gasto previsto» lo convierte en el gasto real y conserva su depósito y comprobantes, así no se cuenta dos veces. Trae 1 migración.
- **Requerimiento completo (REQ-141)**: todo lo que se llena en un servicio termina en Planificación → Requerimiento. Usa la **última versión** de la ficha aunque esté en borrador (antes, solo la cerrada), suma los servicios con prevalorización **sin fecha** y agrega la lista «Actividades y facilidades por atender» con lo de B.2 y B.3 (lo escrito como actividad, por ejemplo «suministro e instalación de válvula», antes no aparecía). Abre con las próximas 4 semanas y avisa si hay servicios programados fuera del rango. La mano de obra no se pide aquí y las actividades no tienen marca de «atendido»: el material sí, desde Almacén. Sin migraciones.
- **Eliminar prevalorizaciones (REQ-142)**: la versión que sobra se elimina con motivo desde la pestaña Valorización o la ficha de prevalorización. A pedido de CITEC se borra de verdad, pero la **bitácora guarda la copia completa** (montos y líneas). No se elimina una final ni una por validar, ni la que tiene gastos de días trabajados o avances de la app, ni si ya hay monto presentado. La preliminar solo se elimina si es la única y el servicio no está programado (R1). Sin migraciones.
- **Todas las bases por defecto (REQ-143)**: Inicio, Programación, Nota diaria, Plan semanal y Almacén arrancan en «Todas las bases» y un usuario de una sola base arranca en la suya; los demás filtros de base ya no ofrecen bases ajenas. La nota, el plan y el almacén muestran una sección por base. En Programación, la capacidad y los servicios por asignar se ven también con todas las bases, y la descarga semanal pregunta de qué base.
- **Programación por rango y por mes (REQ-144)**: «Desde» y «Hasta» se editan para ver cualquier rango (hasta 186 días) y hay vista **Mes** junto a Día y Semana. Las flechas avanzan un día, una semana, un mes o el largo del rango. La capacidad y los servicios por asignar son por semana: se ven en Día y Semana.
- **Solo una nota por servicio (REQ-145)**: la Nota diaria ya no muestra el texto que resumía todos los servicios del día. Queda una nota por servicio, y cada una se copia o se comparte por WhatsApp. La descarga del formato FO-OP-08 (Programación diaria, PDF y Excel) se mantiene.
- **Anexos y legajo visibles (REQ-146)**: en el Acta de liquidación, el anexo se sube apenas se elige y se confirma con el nombre del archivo. Al marcar «Ver también anexos y legajo», la vista previa salta a la página donde empiezan; si no hay nada que mostrar, dice qué falta (subir un anexo, elegir al ingeniero o cargar su legajo).
- **Servicios contratados** (REQ-147): la grúa pedida se deduce de la última ficha (línea de grúa o descripción que la menciona), no de una marca aparte; por eso las cuatro partidas de grúa del tarifario cuentan sin configurar nada. El correo a Gerencia sale solo si el correo corporativo está configurado; la campana funciona siempre y abre B.3, donde se marca la grúa como contratada.
- **Informe de campo (REQ-148)**: «Trabajos realizados» de la app pasó a ser el informe del servicio, que llena cualquiera de la cuadrilla. El líder conserva el inicio, el cierre y los gastos. Un compañero puede informar desde la fecha del día aunque el inicio del líder siga sin enviarse. Las fotos llevan descripción y se pueden volver a tomar; llegan al acta de liquidación con su autor y se imprimen con el texto al pie. El sello cambió de orden: fecha y hora, coordenadas, y nombre de la instalación con su número. Requiere instalar la versión nueva del APK; la anterior sigue funcionando para el líder.
- **Acta según los expedientes reales (REQ-149)**: ajustes que salieron de comparar el módulo con seis expedientes enviados a Solgas. La **OT** se llena sola con los 8 dígitos finales del código de acta. Hay más **tipos de anexo** y cada uno marca su casilla de la carátula; el **sustento económico** va entre la cotización y el informe. La cotización admite una **nota al pie** con líneas marcadas «( * )». Se generan expedientes de hasta **400 fotos y 200 MB** (antes 150 fotos y 20 MB): el PDF se arma por tandas de 20 fotos para no agotar la memoria del servidor. La **Rotación** tiene plantilla de informe y muestra el tanque retirado y el nuevo. Trae 1 migración, que asigna la plantilla a la actividad Rotación: desde entonces, al culminar una rotación se piden sus fotos obligatorias (o un motivo).
- **Dictado y foto borrosa (REQ-150)**: las descripciones de la app se pueden dictar; solo se guarda el texto. El teléfono transcribe por su cuenta si tiene el español descargado; si no, usa el servicio de voz de Android, que envía el audio a Google. La app avisa si una foto salió movida o desenfocada, pero deja guardarla. El código REQ-149 es del acta de liquidación según los expedientes reales (otra rama).
- **OK del analista (REQ-151)**: al terminar el servicio, la cuadrilla envía el informe desde la app y el analista de la base o Coordinación le da el OK o lo devuelve con lo que falta. Sin ese OK la app no cierra el servicio. Sin señal, el técnico registra qué analista se lo dio por teléfono, puede cerrar y el analista lo confirma después. Avisa por la campana (ahora también para analistas y Coordinación) y por correo, si está configurado. Todo queda en el historial y en la bitácora. Trae 1 migración, que solo agrega una tabla. **Para cerrar el último día hace falta la versión nueva del APK**: la anterior no sabe enviar el informe. La oficina puede culminar desde la web como siempre.
- **Reporte de personal (REQ-152)**: pantalla nueva para Gerencia y Coordinación, junto a «Reportes». Por día, semana o mes y por base: qué hizo cada persona y dónde, sus horas-hombre, su ocupación y quién tiene poca o ninguna asignación (sale primero). También las horas-hombre por actividad, lo que registró cada usuario del sistema y la descarga en Excel. La jornada (8 h) y el mínimo de ocupación (50 %) se cambian en Parámetros. Trae 1 migración, que solo agrega esos dos parámetros. Solo aparecen como usuarios los que tienen cuenta: las demás personas salen por sus servicios.
- **Informe largo de 13 secciones (REQ-153)**: el informe de inspección y mantenimiento que CITEC envía a Solgas. Agrega al corto los accesorios en redes, los equipos, las fotos por sección, las recomendaciones y las observaciones por zona y por equipo. El formato se elige en la plantilla y se puede cambiar en cada acta. Los accesorios y equipos se escriben una vez y se guardan en la instalación. Un elemento que no existe o es inaccesible se marca y el informe lo dice; hay un botón para marcar de una vez los que faltan. Trae 1 migración, que pone el formato largo en la plantilla «Mantenimiento y visita técnica» (preventivo, correctivo e inspección): **cambia también las actas en armado de esas actividades**; los PDF ya generados no cambian. Marcar «no cuenta con el elemento» desde la app de campo queda para otra entrega. Falta que CITEC confirme qué formato rige.
- **Avisos antes de generar el acta (REQ-154)**: el acta avisa si el número de cotización ya está en otra, si un precio supera la tarifa del contrato y si se cobra hospedaje o alimentación (y si falta su sustento). Son los puntos que Solgas observó en expedientes ya enviados. Se ven en el acta y al pulsar «Generar PDF», no lo impiden y quedan en la bitácora. Los materiales no se comparan porque no hay precio de contrato registrado para ellos. Sin migraciones.
- **Menú por flujo (REQ-155)**: siete grupos en el orden del trabajo: Servicios, Planificación, Almacén, Administración, Reportes, Maestros y Configuración. Almacén reúne las entregas, el stock por base y el requerimiento; Tipo de cambio y Parámetros pasan a Configuración. Cambian cinco nombres: «Servicios» es «Bolsa de servicios», «Operaciones» es «Alta de servicios», «Almacén» es «Entregas y movimientos», «Administrativo» es «Control de cobro» y «Reportes» es «Reportes en Excel». Las direcciones y los permisos no cambian. Sin migraciones.
- **Filtros de la bolsa (REQ-156)**: a la vista quedan buscar, base, estado, actividad y el rango de fechas, que filtra por **fecha programada** o por fecha límite. «Listos para programar» y «Anulados» están en Estado; sin ficha, base por confirmar y cambios de Solgas, en «Por completar», con su cantidad; homologación, liquidación y lote, en «Más filtros». Cada filtro puesto sale como etiqueta y se quita con un clic. Se busca al escribir. **Corrección:** «Listos para programar» contaba todos los pendientes sin cuadrilla; ahora exige lo mismo que el sistema pide al programar (prevalorización cerrada y homologación concluida). Sin migraciones.
- **Plantilla de ingresos de almacén (REQ-157, fuera del contrato)**: en Almacén > Entregas y movimientos, «Importar ingresos» carga de un solo Excel lo que llegó a Norte, Lima y Sur (fecha, base, material, cantidad y guía o factura). La plantilla trae la lista de materiales activos. Primero valida: cuántos entran en cada base, cuáles ya estaban y qué filas tienen error; con un error no guarda nada. **Un ingreso ya registrado no se repite** (misma base, fecha, material, cantidad y guía), y la misma guía con otra cantidad sale como error, para no duplicar el stock. Avisa los de fecha anterior al último conteo. Sin migraciones.
- **OK del analista por cada día (REQ-158)**: reemplaza al OK único de REQ-151. Cada día de trabajo se envía desde la app con sus fotos y se cierra con su propio OK. En la web, la pestaña «Ejecución» muestra el avance día por día a medida que llegan las fotos, y «Acta de liquidación» lista también los servicios en ejecución que ya tienen fotos; el PDF definitivo sigue esperando la valorización final. Lo aprobado queda fijo; los demás días siguen abiertos. Al cerrar, la app dice qué día sigue. **Requiere la versión 1.2.0 del APK**: la 1.1.0 no ofrece enviar el informe en los días intermedios y no podría cerrarlos. Sin migraciones.
- **Historial en la app de campo (REQ-159)**: pestaña nueva con todo lo que el técnico ya hizo, con búsqueda, sus fotos y la respuesta del analista. El teléfono guarda los últimos 15 días (antes 3) y pide lo anterior al servidor. Un día que no se trabajó a tiempo ya no desaparece: sigue en «Hoy» como «Atrasado» hasta que se haga o se reprograme. **Requiere la versión 1.2.0 del APK**. Sin migraciones.
- **Aviso cuando el acta va sin legajo (REQ-160)**: la vista previa del acta dice por qué el expediente saldría sin legajo (falta elegir al ingeniero, el ingeniero no tiene documentos o se desmarcó) y un botón lleva a «Anexos y firmas». Sin migraciones.
- **Reprogramar todos los días (REQ-161)**: «Reprogramar» muestra todos los días que aún no empiezan y deja cambiar la fecha y el horario de cada uno, o correrlos todos la misma cantidad de días. Antes solo movía el primero. Cuenta como una sola reprogramación; se mueven todos o ninguno. Al mover todos los días que faltan, el inicio y fin tentativos van con ellos. El historial muestra de qué fecha a qué fecha pasó cada día. Sin migraciones.
- **Diseño A «Menú firme» (REQ-162)**: la opción que CITEC aprobó el 31/12/2026 entre tres maquetas. Menú y cabeceras en azul marino, la pantalla actual y la acción principal en ámbar, y el área de trabajo en tarjetas blancas. En Inicio, las instalaciones por vencer y las alertas van en paralelo y los indicadores de cumplimiento llevan semáforo. La ficha del servicio tiene el título de cada sección en una franja azul, los datos más compactos y las acciones de cada día a la vista. Reglas en `12-paleta-de-colores.md`. Solo cambia la web. Sin migraciones.
- **Formularios grandes en pantalla completa (REQ-163)**: los formularios con muchos datos dejan la ventana flotante y ocupan el área de trabajo, en secciones y columnas, con los botones siempre a la vista. Los cortos siguen en ventana. «Atrás» vuelve a la pantalla anterior con sus filtros y avisa si hay cambios sin guardar. Sin migraciones.
- **Avisos de estado al cliente (REQ-122)**: el contacto de la instalación recibe un correo cuando su servicio se programa, se reprograma, se ejecuta o se cancela. Vienen **desactivados**; cada etapa se activa en Notificaciones → Avisos. El correo sale 10 minutos después del último cambio, para que una corrección inmediata no genere dos. No lleva montos, código de acta ni motivos. Sin correo del contacto no se envía nada.

- **Ubicación con las coordenadas de Solgas (REQ-124)**: si la instalación no tiene latitud y longitud en el maestro, la app de campo y el acta de liquidación usan las de la base de Solgas. Con eso funcionan «Cómo llegar» y la distancia de las fotos. El maestro no cambia y, si tiene coordenadas, manda.
- **Fotos obligatorias al culminar (REQ-125)**: al culminar desde la web, si faltan fotos obligatorias de la plantilla de la actividad, el sistema dice cuáles y exige un motivo, que queda en el historial y en la bitácora. Solo se pide en el último día y en las actividades que tienen plantilla. El cierre desde la app no se rechaza en el servidor: la app ya las exigió y las sube después; si no llegan, sale la alerta «Sin evidencias». En las fotos del acta se ve cuándo y a qué distancia de la instalación se tomó cada una, y se resaltan las de más de 150 m o sin ubicación.

## Cuadrilla armada al programar (REQ-087)

Pedido de Gerencia del 22/12/2026, después de usar «Programar servicio» en `test`. Desplegado en `test` el 22/12/2026; no se revisó todavía con usuarios.

- **Formulario**: ya no se elige primero la cuadrilla. Orden: inicio y fin tentativos, cantidad de días, días a trabajar, personal y vehículo.
- **Personal**: lista a todo el personal activo de todas las bases, con su cargo o perfil, su base y su cuadrilla del maestro. La base y la cuadrilla son referencia: se puede elegir a cualquiera. Lo elegido es la cuadrilla (armada) de ese servicio; las cuadrillas del maestro no cambian.
- **Atajo**: «Precargar una cuadrilla (opcional)» trae a los integrantes libres de una cuadrilla del maestro. Si no se agrega a nadie de fuera, el servicio se guarda con esa cuadrilla, como antes; si se agrega a alguien de fuera, pasa a ser una cuadrilla armada.
- **Se mantiene**: un líder por día, y no se puede elegir a quien ya tiene otro servicio a la misma hora ni a quien no está habilitado. El personal de otra base sigue avisando con quién coordinar el traslado.
- **Por día**: «Cada día con su propio personal» deja armar el personal de cada día por separado.
- **Vehículo**: se elige al programar (cualquier vehículo activo; se propone el de la cuadrilla precargada). Es obligatorio en el formulario si hay vehículos activos. El odómetro no se pide al programar: se registra al culminar, en el vehículo elegido.
- **Gantt**: cada cuadrilla armada tiene su fila «Cuadrilla armada», con sus integrantes y su capacidad, que es la cantidad de personas asignadas. El mismo personal en varios servicios o días es la misma fila. Los formatos FO-OP-07 y FO-OP-08 y la nota diaria también la agrupan así.
- **Datos**: `servicio_dia.armada` y `servicio_dia.vehiculoId`; `servicio.cuadrillaArmada` distingue «programado con cuadrilla armada» de «por asignar».
- Límites: la API acepta programar sin vehículo (la obligación está en el formulario). La capacidad semanal en servicios por día (REQ-065) sigue siendo solo de las cuadrillas del maestro; una cuadrilla armada no entra en ese cálculo. «Agregar día» y «Reprogramar día» conservan la cuadrilla armada y su personal, pero no dejan cambiar el vehículo.

### Revisión del diseño adaptable (REQ-085)

Se recorrieron las 27 pantallas con datos ficticios en una base local, a 375, 768 y 1280 px de ancho, midiendo si la página se desplaza en horizontal y abriendo los diálogos más largos en un móvil de 375 × 600.

| Hallazgo | Dónde | Corrección |
|---|---|---|
| La página se desplazaba 492 px en horizontal en móvil y 516 px en tablet | Gantt de Programación y ficha de un servicio programado | Los textos para lector de pantalla (`.sr-only`) se escapaban de los contenedores con desplazamiento. Regla base en `globals.css`: todo contenedor con desplazamiento queda posicionado y los recorta |
| La página se desplazaba 34 px en tablet | Inicio (gráficos de cumplimiento y de producción) | La tabla accesible de cada gráfico va dentro de un contenedor oculto: una tabla ignora el ancho de 1 px de `.sr-only` |
| Unos 40 diálogos no tenían alto máximo: en un móvil bajo el contenido quedaba fuera de la pantalla | Diálogos de toda la app | El diálogo base tiene alto máximo (`100dvh − 2rem`) y desplazamiento vertical |
| Las horas de un turno se partían en dos renglones | Programar servicio, móvil | La etiqueta «Turno n» va en su renglón y las dos horas comparten el ancho |
| El código de acta se partía casi letra por letra | Bolsa de servicios, móvil | Ancho mínimo en la columna; la tabla se desplaza dentro de su contenedor |
| Casilla «Solo con alertas» con un área táctil de 16 px | Vehículos | La etiqueta completa es el área táctil (32 px de alto) |

Resultado: ninguna pantalla se desplaza en horizontal en los tres anchos; las tablas anchas se desplazan dentro de su contenedor.

Lo que no cubrió la revisión:

- Se hizo en un navegador de escritorio que emula el ancho, no en teléfonos reales.
- La base local no tiene tarifario ni materiales: la prevalorización, el requerimiento de materiales y los reportes se midieron con pocas filas o vacíos.
- Los PDF no se revisaron (tienen tamaño de página fijo).
- Los encabezados que ordenan las tablas miden 24 px de alto: cumplen el mínimo de accesibilidad, pero son ajustados para el dedo.

## Correcciones tras la revisión con datos de demostración (28/11)

Al tomar las capturas del manual se recorrió la app con datos ficticios y se corrigió:

- **Regla R1**: reprogramar y reasignar también exigen la prevalorización PRELIMINAR (antes solo programar). «Quitar programación» se bloquea en servicios iniciados, ejecutados o cancelados.
- **Programar un servicio**: nuevo diálogo (cuadrilla, día, hora, duración, prioridad, coordinado con el cliente) en la bolsa y la ficha.
- **Mi cuenta** (`/cuenta`): cambio de contraseña; si el sistema exige cambiarla (usuario nuevo, clave restablecida, admin inicial), la web obliga a hacerlo antes de seguir. Cambiar la clave conserva la sesión actual y cierra las demás.
- **Partidas y tarifas** y **perfiles de mano de obra** (pestañas en «Actividades y partidas»), con vigencias e importación Excel; la mano de obra de la prevalorización elige un perfil y congela su costo.
- Menú filtrado por rol (Usuarios, Bitácora y Notificaciones solo para Gerencia y Coordinación) y aviso claro si se entra por URL sin permiso.
- Nota diaria y Gantt arrancan en la base del usuario y solo ofrecen sus bases.
- Inicio: «Servicios del día» cuenta los de hoy; «Por ejecutar hoy», los que faltan.
- Montos a 2 decimales, etiquetas legibles en parámetros y bitácora, ajustes de ancho en la bolsa y la prevalorización.

## Pendiente

### Después de la puesta en producción

- **Validación de CITEC** de lo desarrollado desde el 28/11 (REQ-042 a REQ-099): producción y pruebas tienen lo mismo, pero los usuarios todavía no lo revisaron.
- **Usuarios de CITEC**: los crea soporte desde `soporte.diffcode`. CITEC registra sus cuadrillas, personal y vehículos.
- **Conformidad del Hito 3**, capacitación y manual actualizado (ver [17-comparativo-contrato-fase-1.md](17-comparativo-contrato-fase-1.md), sección 3).
- Quitar `PROD_SEED_ADMIN_CLAVE` del `.env` del servidor: ya no se usa.

### Depende de CITEC

- **Correo**: requiere una cuenta del correo corporativo de CITEC; se registra en Notificaciones → Servidor de correo (REQ-110). Mientras tanto, los avisos quedan como «omitidos».
- **Datos reales**: partidas y tarifas, ayuda memoria, perfiles de mano de obra, personal, cuadrillas e instalaciones. En `test` solo hay datos ficticios. El 16/12 llegó el levantamiento de actividades de actas 2026 («ACTIVIDADES CITEC 2026.xlsx», no se versiona) y se cargó en `test`. El 17/12 CITEC respondió las consultas L1 a L24 y se aplicaron: 101 partidas con tarifa, 52 materiales como suministro, 5 perfiles de mano de obra y 131 vínculos de ayuda memoria. Quedan pendientes L9, L11, L14 y L15 (`docs/09`, P15).
- **Respaldo fuera del VPS**: copia de los respaldos a una cuenta de CITEC.
- **Módulos nuevos del pedido del 23/12/2026**: «Administrativo» y «Gastos» (acceso restringido; CITEC enviará un Excel de cada uno y dirá quién accede) y «Acta de liquidación» (CITEC enviará un PDF con el contexto). No se empiezan sin ese material.
- **Manual de usuario**: congelado por indicación del usuario; no cubre REQ-042 a 060 y su sección de limitaciones describe defectos que ya se corrigieron.

## Decisiones de diseño tomadas durante el desarrollo (a confirmar con CITEC)

Backlog inicial:

- Un adicional autorizado con una versión de actualización ya abierta entra en la **siguiente** versión.
- Después de FINAL se puede abrir otra versión mientras no se haya registrado el monto presentado.
- Autorizar o rechazar un adicional lo puede hacer cualquier rol de operación de la base.
- La tarifa de un adicional con partida es la vigente **el día del registro**.
- Las líneas no realizadas quedan con subtotal cero (se conserva la cantidad registrada).
- El aviso de fecha límite se envía una vez por umbral (14, 7, 3 y 1 días) y al vencer (solo vencidos de hasta 7 días, para no enviar correos masivos de servicios antiguos).

Ajustes del 28/11:

- **Programación por días**: agregar un día no cuenta como reprogramación. Un día fuera del inicio o fin tentativo solo genera un aviso. La web no permite programar días pasados.
- **Registro diario**: horas-hombre y movilización son cobrables; grúa y «otros» no lo son por defecto. Los gastos de un día anulado no entran en la valorización. «Lo realizado» es obligatorio solo en la web.
- **Horas trabajadas**: el mes es el de asignación; los promedios solo cuentan servicios que terminaron su plan.
- **Homologación**: falta confirmar si Gerencia puede reabrir una homologación concluida y si el SOMA ve Parámetros y Catálogos.
- **Importación de Solgas**: falta confirmar qué indica la columna «Activo» del Excel de asignados. Según el levantamiento de actas 2026, las actas de Recertificación / Emisiones acústicas llegan con los códigos de servicio RCT y RCI.

Planificador (REQ-063 a 068):

- **Cumplimiento de un servicio que cruza de mes** (REQ-066): cuenta como programado en cada mes donde tiene un día y como ejecutado solo si culmina en un mes donde estaba programado. Un servicio del 28/11 al 02/12 queda pendiente en noviembre. Falta confirmar con Gerencia (`docs/09`, P16.13).
- **Escalamiento** (REQ-064): el supervisor de Solgas no es usuario del sistema; el aviso del primer nivel va a Coordinación y a los analistas de la base, que escalan a Solgas. Desde REQ-110 se le escribe además al supervisor si la base tiene su correo.
- **Kit** (REQ-063): un material sin precio vigente no se puede aceptar en la ficha; uno no facturable entra como costo de CITEC sin ingreso.
- **Acta de liquidación** (REQ-068): usa la última versión FINAL; las firmas de CITEC (responsable, DNI, cargo) salen en blanco.
- **Stock** (REQ-067): cualquier rol de operación registra conteos y mínimos de sus bases; el faltante se valoriza al costo del día.

## Deuda técnica conocida

- **Error 500 intermitente al programar**: apareció una vez en unas 6 corridas locales de la suite completa y nunca en el CI. El 17/12 volvió a aparecer en `servicios.test.ts` en dos corridas locales (los agentes y la revisión); al repetirla, pasa. El aviso de `pg` («client.query() when the client is already executing») sale del intérprete interno de Prisma. Se retomará si vuelve a ocurrir.
- Las pantallas nuevas (Operaciones, importación, homologación, programación por días, registro diario) no pasaron todavía por la revisión de diseño (`impeccable`: `audit` y `polish`) prevista antes de producción.
- La API de perfiles de mano de obra vive en el módulo de valorización (`src/valorizacion/perfiles.ts`); encajaría mejor en el tarifario.
- El costo de un perfil de mano de obra no tiene historial de vigencias (lo ya valorizado conserva su costo porque la línea lo congela).
- Los REQ-001 a 041 entraron a `dev` sin una rama por requerimiento (los commits llevan su código `REQ-…`). Desde REQ-042 cada requerimiento tiene su rama y su PR.
- El paquete JS de la web no está dividido por ruta todavía.
- **Requerimiento de materiales** (REQ-067): agrupa por material y unidad. Si una línea de la ficha tiene la unidad escrita distinto a la del material, el mismo material sale en dos filas y cada una se compara con todo el stock de la base.
- **Indicadores de cumplimiento** (REQ-066): cada carga del panel lee todos los servicios del ámbito, de todos los meses. Con miles de servicios conviene filtrar en SQL por el mes.
