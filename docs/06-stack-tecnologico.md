# Stack tecnológico propuesto

> **Estado: PROPUESTA, pendiente de aprobación.**

La propuesta comercial (Anexo 1 del contrato, sección 4) ya compromete **NestJS + PostgreSQL + React en un VPS en la nube a nombre de CITEC**. Este stack respeta ese compromiso y concreta las piezas que faltan.

**Decisión de infraestructura:** se usará un **VPS de Hostinger** en lugar de Contabo. El contrato menciona a Contabo solo «como referencia» (cláusula 9.1), así que el cambio no requiere adenda. Ver la sección «Infraestructura».

## Criterios

1. **Compromiso contractual:** NestJS, PostgreSQL, React, un VPS a nombre de CITEC (cláusulas 7.4 y 9.1), correo corporativo y subdominio de CITEC.
2. **Las reglas viven en el servidor**, porque la app móvil (Fase 3) y el dashboard (Fase 4) reutilizan los mismos cálculos.
3. **Pocas piezas que operar:** un solo VPS, sin servicios de pago adicionales en la Fase 1.
4. **Propiedad de CITEC:** solo librerías de licencia permisiva (MIT, Apache o BSD). Nada GPL ni comercial que impida a CITEC modificar o ceder el código (cláusula 15).
5. **Dinero exacto:** nunca `float`.

## Stack

| Capa | Elección | Por qué |
|---|---|---|
| Lenguaje | **TypeScript** en todo el monorepo | Tipos compartidos entre la API y la web (DTOs, enums de estados, cálculos) |
| Monorepo | **pnpm workspaces + Turborepo** | `apps/api`, `apps/web` y `packages/shared` (tipos, validaciones Zod y motor de cálculo puro) |
| Backend | **NestJS 12** (REST + OpenAPI/Swagger), en módulos ES | Comprometido. Versión estable al iniciar el desarrollo (27/11/2026); exige TypeScript 6 e imports con extensión `.js`. Módulos por dominio, guards para RBAC, interceptores para la bitácora |
| ORM / BD | **PostgreSQL 16 + Prisma** | Migraciones versionadas. `numeric(14,4)` para montos, `daterange` para vigencias, JSONB para los snapshots de versión |
| Auditoría | Interceptor de Nest + tabla `bitacora` y anulación lógica | Regla «ningún registro se elimina» |
| Permisos | **CASL** (RBAC + alcance por base) | La matriz de permisos depende del rol y de la base («Sí, su base») |
| Autenticación | **Usuario y contraseña propios** (decidido el 27/11/2026, sin Firebase): JWT de acceso + refresh en cookie httpOnly, contraseñas con **argon2** | Sin proveedor externo ni costo; los datos de acceso quedan en el servidor de CITEC |
| Tareas programadas | **pg-boss** (cola sobre PostgreSQL) | Reloj de 12 h, alertas diarias, semáforo y tipo de cambio, sin agregar Redis |
| Correo | **Nodemailer** por SMTP del correo corporativo de CITEC | Comprometido; sin costo |
| Tipo de cambio | API oficial del **BCRP** (serie diaria de compra y venta), con respaldo manual | Fuente oficial pública y gratuita, con historial por fecha |
| Excel | **ExcelJS** | Importación de maestros (con validación) y reportes |
| PDF | Plantillas HTML + **Playwright/Chromium** headless | Formato de prevalorización y FO-OP-07/08 fieles al diseño |
| Frontend | **React 19 + Vite + TypeScript** | Comprometido |
| Ruteo y datos | **TanStack Router + TanStack Query** | Caché y estados de carga; rutas tipadas |
| UI | **Tailwind CSS + shadcn/ui** (Radix) | Responsivo para computadora, tablet y celular; componentes accesibles; licencia MIT |
| Tablas | **TanStack Table** | Bolsa de servicios, listados y filtros por base, actividad y estado |
| Gantt | **Vista Gantt propia** (grilla por día y semana) sobre TanStack Table, con **SVAR React Gantt (MIT)** como alternativa | El mockup del gerente es una grilla por día con barras por cuadrilla, hitos y retrasos. Una vista propia da control total y evita licencias GPL o comerciales (dhtmlx, Bryntum) |
| Gráficos | **Recharts** | Dona de estados, servicios por semana e indicadores |
| Formularios | **React Hook Form + Zod** (esquemas compartidos con la API) | Las mismas validaciones en el cliente y el servidor |
| Archivos | Disco del VPS (`/data/uploads`), detrás de la API con control de acceso | Comprometido (100 GB) |
| Nota de WhatsApp | Texto generado con botón **Copiar** y enlace `wa.me` / compartir | Sin la API de WhatsApp Business en la Fase 1 (tiene costo; queda para fases con IA) |
| Pruebas | **Vitest** (motor de cálculo y reglas), Supertest (API), **Playwright** (e2e) | Las 5 reglas y los cálculos con pruebas automatizadas |
| Calidad | ESLint, Prettier, Husky + lint-staged, commits convencionales | — |
| Contenedores | **Docker Compose**: api, web (estático), postgres y caddy | Un comando para levantar pruebas y producción |
| Proxy y HTTPS | **Caddy** (certificados automáticos de Let's Encrypt) | HTTPS sin mantenimiento en el subdominio de CITEC |
| CI/CD | **GitHub Actions**: lint, test y build en cada PR; despliegue por SSH al ambiente de pruebas (merge a `test`) y al de producción (merge a `main`) | Ramas `dev` → `test` → `main`. Ver [10-flujo-de-ramas-y-ambientes.md](10-flujo-de-ramas-y-ambientes.md). `dev` corre en local |
| Respaldos | `pg_dump` **diario** y comprimido + uploads, con copia **fuera del VPS** + backup semanal de Hostinger | Contrato: base de datos y su respaldo. Hostinger solo hace backups semanales; la propuesta ofreció respaldos diarios |
| Observabilidad | Logs estructurados (pino), healthcheck y Uptime Kuma (opcional) | Ligero para el VPS |

## Infraestructura: VPS de Hostinger

| Recurso | Hostinger | Referencia del contrato (Contabo) | Comentario |
|---|---|---|---|
| CPU | 2 vCPU | 4 vCPU | Suficiente para unos 10–20 usuarios internos. Se limita a un render de PDF a la vez |
| RAM | 8 GB | 8 GB | Igual |
| Disco | 100 GB NVMe | 100 GB SSD | Igual tamaño; NVMe es más rápido |
| Ancho de banda | 8 TB | — | De sobra |
| Backups del proveedor | Semanales, gratis | Diarios (USD 2/mes) | **Se complementan con un respaldo diario propio** |
| Terminal web con IA | Incluida | — | Útil para emergencias. La operación normal es por SSH y CI/CD |

Distribución en el VPS (Docker Compose):

| Contenedor | Uso aproximado de RAM |
|---|---|
| Caddy (HTTPS, proxy) | ~50 MB |
| API producción (NestJS + pg-boss) | ~300–500 MB |
| API pruebas | ~300–500 MB |
| PostgreSQL (una instancia con dos bases: `citec_prod` y `citec_test`) | ~1–2 GB |
| Chromium para PDF (bajo demanda) | ~300–600 MB por render |
| La web (estática, servida por Caddy) | — |

Condiciones:
- **La cuenta de Hostinger debe estar a nombre de CITEC** (cláusulas 7.4 y 9.1). DIFFCODE recibe un acceso delegado y entrega los accesos de administración.
- Elegir el **centro de datos más cercano a Lima** de los que ofrezca el plan.
- Hay que **avisar a CITEC por escrito** del cambio de proveedor y de su costo. El costo lo paga CITEC directamente (cláusula 6.6) y es distinto del estimado en la propuesta.
- Respaldo diario propio: `pg_dump` y archivos adjuntos, con 14 días de retención en el VPS y una copia fuera de él (por ejemplo, Google Drive o un bucket de CITEC).
- Para la Fase 3 (fotos de la app móvil) habrá que ampliar el disco o mover los archivos a un almacenamiento de objetos.

## Estructura del repositorio

```
citec/
├─ apps/
│  ├─ api/            NestJS (módulos: auth, usuarios, maestros, instalaciones, servicios,
│  │                   valorizacion, programacion, alertas, reportes, archivos, bitacora)
│  └─ web/            React + Vite
├─ packages/
│  └─ shared/         tipos, enums de estado, esquemas Zod, motor de cálculo (puro y testeado)
├─ infra/             docker-compose, Caddyfile, scripts de backup y despliegue
├─ docs/              contexto y reglas de negocio (.md)
└─ .github/workflows/
```

## Decisiones abiertas para el OK

1. **Prisma vs. Drizzle:** recomiendo Prisma por la madurez de sus migraciones y porque el equipo se adapta rápido.
2. **Gantt propio vs. SVAR:** recomiendo el propio. Si en la semana 1 el prototipo pide arrastrar y soltar barras, se evalúa SVAR.
3. **Fuente del tipo de cambio:** BCRP o SUNAT. Hay que confirmar con Administración cuál usa CITEC para facturar.
