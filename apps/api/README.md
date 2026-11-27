# API de CITEC (NestJS 12, ESM)

## Convenciones

- **ESM:** los imports relativos llevan extensión `.js` (`./x.service.js`).
- **Un módulo por dominio** en `src/<dominio>/`, registrado en `src/app.module.ts`.
- **Prisma:** `PrismaService` es global. El cliente generado está en `src/generated/prisma` (no se versiona; `prisma generate` lo crea). Tipos y enums: `../generated/prisma/client.js` y `../generated/prisma/enums.js`.
- **Sesión y permisos** (`src/comun/sesion.ts`): todas las rutas exigen sesión salvo `@Publico()`. `@Roles(...ROLES_ADMIN)` para maestros, parámetros y usuarios; `@Roles(...ROLES_OPERACION)` para escribir la operación diaria. `@UsuarioActual()` entrega el `UsuarioSesion`. En listados con base: `where: { ...filtroBase(usuario) }`; al escribir sobre una base: `exigirBase(usuario, baseId)`.
- **Validación:** esquemas Zod con `@Body(new ZodPipe(esquema))` y `@Query(new ZodPipe(esquema))`. Mensajes en español.
- **Nada se borra:** no hay rutas `DELETE` sobre entidades de negocio. Se inactiva (`POST :id/inactivar` y `POST :id/activar`, con `{ motivo }`) o se anula con motivo.
- **Bitácora:** toda creación, edición, inactivación y anulación llama a `BitacoraService.registrar(...)` dentro de la misma transacción (`prisma.$transaction(async (tx) => …)`), con `antes` y `despues`.
- **Dinero:** `Decimal` de Prisma de punta a punta; en JSON viaja como texto. Nunca `number` para montos. En Zod, los montos entran como texto o número y se validan con una expresión regular antes de pasar a Prisma.
- **Vigencias:** tarifas y precios no se sobrescriben; un cambio cierra la vigencia actual (`vigenteHasta`) y crea otra.
- **Errores:** `NotFoundException`, `ConflictException`, etc., con mensaje en español. `PrismaErrorFilter` traduce duplicados (409) y no encontrados (404).
- **Respuestas de listados grandes:** `{ total, pagina, porPagina, datos }` con `pagina` y `porPagina` en la consulta. Los maestros pequeños devuelven el arreglo completo.

## Pruebas

Vitest + Supertest contra una base aparte (`<bd>_test`), que `test/setup-global.ts` crea y migra. Usa `crearApp()`, `asegurarBases()` y `crearUsuarioConToken()` de `test/util.ts`. Las rutas llevan el prefijo `/api`. Como la base se comparte entre archivos y ejecuciones, cada prueba crea sus propios datos con códigos únicos y no asume tablas vacías.

## Base de datos

| Comando (desde la raíz) | Qué hace |
|---|---|
| `pnpm db:up` | Levanta PostgreSQL en Docker |
| `pnpm db:migrate` | Crea y aplica una migración a partir de `prisma/schema.prisma` |
| `pnpm db:seed` | Carga bases, catálogos, parámetros, actividades y el usuario `admin` |
