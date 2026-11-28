# Estado de avance (Fase 1)

Corte de desarrollo de la rama `feat/REQ-002-base-y-operaciones`. Resume qué requerimientos del
backlog (`.diffcode/backlog.json`) están implementados y verificados, y qué falta. El avance del
tablero del Portal DIFFCODE lo gobiernan las ramas y los PR con código `REQ-…`, no este documento.

## Verificación automática

Todo el monorepo queda en verde con los mismos comandos que corre la integración continua:

| Comando | Resultado |
|---|---|
| `pnpm -w lint` | 4/4 paquetes sin errores |
| `pnpm -w build` | 3/3 paquetes |
| `pnpm -w test` | **105 pruebas** · `@citec/shared` 23 · `@citec/web` 33 · `@citec/api` 49 |

Las pruebas de la API corren con Supertest contra una base `*_test` real (migrada, sin seed);
las de la web con Vitest + Testing Library; las de `shared` cubren los cálculos puros.

## Listo (OK)

### Base y Acceso — REQ-001 a REQ-006
- Monorepo pnpm + Turborepo, PostgreSQL en Docker, CI en GitHub Actions, `.env.example` sin secretos.
- Esquema Prisma del dominio con migraciones; todo monto en `numeric`/`Decimal`; sin borrado físico.
- Sistema de diseño (tokens de marca, Poppins/Inter propias), layout y navegación responsive.
- Login propio con argon2, refresh token en cookie httpOnly, bloqueo por intentos y cierre de sesión.
- Usuarios, roles y permisos por base; la API rechaza acciones sin permiso aunque la UI las oculte.
- Bitácora transversal y anulación lógica con motivo.

### Maestros — REQ-007 a REQ-013
Backend (CRUD, vigencias e importación Excel) **y** pantalla para cada uno:
- Cuadrillas y personal por base · Instalaciones y tanques (import Excel) · Actividades, partidas y
  tarifas con vigencia (sugerencia por capacidad) · Catálogos del código de acta y motivos ·
  Materiales por familia con precio vigente · Parámetros configurables · Tipo de cambio diario
  (sincronización automática con el BCRP + registro manual).

### Servicios y motor de cálculo — REQ-014 a REQ-017
- Backend: registro del servicio (OT de 8 dígitos, unicidad, código de acta, homologación),
  ciclo de estados y cambios de fecha con motivo e historial, y **bolsa de servicios** (frontend)
  con filtros y la vista de «listos para programar».
- Motor de cálculo puro y compartido (`@citec/shared`): ingreso, costo y margen en USD y PEN,
  IGV, recargo horario y factor de rentabilidad, con aritmética decimal exacta y pruebas.

### Prevalorización — REQ-017 a REQ-020
- Versión en BORRADOR con snapshot de tipo de cambio, factor, recargo e IGV; líneas por sección
  (suministros, mano de obra, facilidades, actividades secundarias, **grúa y otros no
  contractuales** con cobrable/no cobrable y monto propuesto — REQ-019); recálculo con el motor
  compartido; cierre como **PRELIMINAR** inmutable con número de cotización configurable.
- Ficha de prevalorización (frontend) con el flujo acordado y totales del servidor.

### Programación — REQ-022 a REQ-026
- Asignación a cuadrilla, día y hora (bloquea sin prevalorización PRELIMINAR — regla R1; avisa al
  superar la capacidad diaria; marca el horario fuera de contrato como coordinado).
- Semáforo y alertas de fecha límite (umbrales configurables; «vencido» es alerta, no estado).
- Gantt de seguimiento por base (frontend) · Nota diaria para WhatsApp (frontend) · Panel de
  inicio gerencial con indicadores y gráfico por estado (frontend + endpoint de tablero).

## Falta

### En el alcance ya iniciado
- **REQ-021** PDF y Excel de la prevalorización.
- **REQ-041** Formatos PDF de programación semanal (FO-OP-07) y diaria (FO-OP-08).
- **UI de registro/edición de servicio** y acciones de estado (reprogramar/cancelar/reasignar)
  desde la pantalla: el backend está completo (REQ-014/REQ-015), falta el formulario.

### Módulos siguientes del cronograma
- **Ejecución** — REQ-027 culminación y partidas realizadas (reloj de 12 h), REQ-028 adicionales
  con sustento y autorización, REQ-029 documentos de sustento, REQ-030 requerimiento de materiales.
- **Valorización final** — REQ-031 versiones y validación de Coordinación, REQ-032 diferencias y
  tolerancia (las funciones de cálculo ya existen en `@citec/shared`; falta el flujo y la UI).
- **Control** — REQ-033 alertas por correo, REQ-034 reportes en Excel, REQ-035 sugerencia de
  partidas por reglas, REQ-036 Gantt proyectado vs. real.
- **Infraestructura y cierre** — REQ-037 ambientes de pruebas/producción en el VPS, REQ-038
  respaldos diarios, REQ-039 pruebas E2E de las 5 reglas, REQ-040 manual y documentación.

## Deuda técnica conocida
- La rama mezcla varios requerimientos (se trabajó de corrido). Los commits quedan ordenados por
  módulo y con su código `REQ-…`; a futuro, una rama por tarea como indica la convención.
- `apps/web/src/pages/en-construccion.tsx` quedó sin referencias (placeholder); se conserva por si
  se necesita y no afecta lint/build/test.
