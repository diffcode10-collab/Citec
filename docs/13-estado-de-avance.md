# Estado de avance (Fase 1)

Corte del 30/11/2026 en la rama `dev` (incluye los ajustes de la primera presentación). Resume qué requerimientos del backlog (`.diffcode/backlog.json`) están implementados y verificados, y qué falta validar. El avance del tablero del Portal DIFFCODE lo gobiernan las ramas y los PR con código `REQ-…`, no este documento.

## Verificación automática

Todo el monorepo queda en verde con los mismos comandos que corre la integración continua (GitHub Actions, también en verde):

| Comando | Resultado |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm build` | 13/13 tareas |
| `pnpm test` | **252 pruebas** · `@citec/api` 104 · `@citec/web` 117 · `@citec/shared` 31 |

> Las 2 pruebas de PDF de `apps/api/test/documentos.test.ts` necesitan el Chromium de Playwright (`pnpm --filter @citec/api exec playwright install chromium`). En una máquina sin él fallan por el entorno, no por el código.

- Las pruebas de la API corren contra una base PostgreSQL real (`*_test`).
- `apps/api/test/reglas-obligatorias.test.ts` recorre el ciclo completo de un servicio y comprueba las **5 reglas obligatorias** (R1 a R5). Si una falla, el CI falla y no se despliega.

## Implementado (41 de 41 requerimientos del backlog inicial)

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

## Ajustes de la primera presentación (28/11) — REQ-042 a 049

Observaciones de Gerencia en la primera presentación del sistema. Se agregaron al backlog como REQ-042 a REQ-049 (módulo «Ajustes reunión 28/11»), sin modificar los REQ-001 a 041.

| Requerimiento | Estado | Qué se hizo |
|---|---|---|
| REQ-042 Filtro por lote | Implementado | Selector de **lote importado** (REQ-050), con «Todos los lotes» por defecto; el mes de asignación queda como filtro secundario. Todo el panel respeta el lote (tarjetas, listas, indicadores, comparativa, tendencia y alertas). `GET /tablero?loteId=…&mes=AAAA-MM` |
| REQ-043 Tarjetas del día | Implementado | Pendientes (respeta el mes), Programados para hoy, Vencen hoy, Vencido acumulado y Ejecutados hoy. Al hacer clic se abre la lista de sus servicios (`GET /tablero/tarjetas/:tarjeta`). Sin fecha límite no cuentan como vencidos ni «vencen hoy» |
| REQ-044 Indicadores | Implementado | En cantidad y USD sin IGV: **actas cargadas** (importadas, con lote), **prevalorizado** (con PRELIMINAR, monto preliminar), **ejecutado** (culminados) y **valorizado** (con valorización FINAL, monto final). Actas y ejecutado suman el monto de referencia: el final o, si no hay, el preliminar |
| REQ-045 Comparativa por base | Implementado | Una columna por base y el total: actas cargadas, prevalorizado, ejecutados con su ingreso, valorizado y diferencia. Respeta el lote y las bases del usuario |
| REQ-046 Prevalorizado vs. valorizado | Implementado | Gráfico de los últimos 6 meses y diferencia % resaltada si supera la tolerancia de Parámetros |
| REQ-047 Horas trabajadas | Implementado | Bloque «Horas trabajadas» del panel, con el lote, el mes y la base. **Ejecutadas**: suma de las horas de los días ejecutados (registro diario); **estimadas**: días del plan vigente (sin reprogramados ni anulados); **horas-hombre**: personas × horas registradas. Por actividad principal, promedio real frente al estimado por servicio y desviación %, solo de los servicios que terminaron su plan. Cálculo en `resumirHoras` (`@citec/shared`); `GET /tablero` devuelve `horas` |
| REQ-048 Buscar instalación por razón social | **En espera** | Postergado por decisión del equipo |
| REQ-049 Etiquetas del Gantt | Implementado | La barra muestra hora y duración, N.° de instalación, razón social y distintivos con texto (Vencido, retraso, Homolog.) |

- El cálculo de la producción vive en `packages/shared/src/tablero.ts` (con pruebas) y lo usa la API.
- Las definiciones de lote, tarjetas e indicadores las fijó la jefatura el 01/12/2026 (`docs/09`, P14).
- Los analistas ven los montos de producción (ingreso) de su base. Si CITEC confirma que los montos son solo para Gerencia y Coordinación (`docs/09`, P12.12), hay que ocultarlos para ese rol.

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

## Pendiente de validar (no cubierto por las pruebas automáticas)

- **Revisión visual en navegador** de lo corregido después de las capturas: prevalorización y bolsa a 1440 px, diálogo de programar, Mi cuenta, partidas y perfiles. Las pruebas corren en jsdom.
- **Manual de usuario**: congelado por indicación del usuario; su sección de limitaciones describe defectos que ya se corrigieron.
- **HTTPS real y despliegue**: requiere el VPS de Hostinger a nombre de CITEC, los subdominios y los secretos de GitHub (lista en `docs/14`).
- **Correo**: requiere el SMTP corporativo de CITEC. Sin `SMTP_HOST` los avisos quedan registrados como «omitidos».
- **Datos reales**: catálogo de actividades y materiales, archivo de ejemplo de la descarga de instalaciones y formato del N.° de cotización (pendientes de CITEC en `docs/09`).

## Decisiones de diseño tomadas durante el desarrollo (a confirmar con CITEC)

- Un adicional autorizado con una versión de actualización ya abierta entra en la **siguiente** versión.
- Después de FINAL se puede abrir otra versión mientras no se haya registrado el monto presentado.
- Autorizar o rechazar un adicional lo puede hacer cualquier rol de operación de la base.
- La tarifa de un adicional con partida es la vigente **el día del registro**.
- Las líneas no realizadas quedan con subtotal cero (se conserva la cantidad registrada).
- El aviso de fecha límite se envía una vez por umbral (14, 7, 3 y 1 días) y al vencer (solo vencidos de hasta 7 días, para no enviar correos masivos de servicios antiguos).

## Deuda técnica conocida

- La obligación de cambiar la contraseña la aplica la web; la API todavía no bloquea otras rutas mientras `debeCambiarClave` sea verdadero.
- La API de perfiles de mano de obra vive en el módulo de valorización (`src/valorizacion/perfiles.ts`); encajaría mejor en el tarifario.
- El costo de un perfil de mano de obra no tiene historial de vigencias (lo ya valorizado conserva su costo porque la línea lo congela).

- El trabajo entró a `dev` sin una rama por requerimiento. Los commits llevan su código `REQ-…`; los PR por tarea se ordenan al cerrar, como se acordó.
- El paquete JS de la web pesa unos 650 kB (sin división por ruta todavía).
