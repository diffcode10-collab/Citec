# CITEC: Sistema de Control Económico y Operativo de Servicios

Sistema web para **CITEC SERVICES PERU S.A.C.** que controla cada servicio de mantenimiento e inspección de GLP asignado por Solgas: su programación, su valor económico (prevalorización → adicionales → valorización final) y su trazabilidad.

Lo desarrolla **DIFFCODE S.A.C.** bajo el contrato DC-CONT-2026-CITEC-01 (Fase 1).

## Documentación de contexto

| Documento | Contenido |
|---|---|
| [docs/01-contexto-del-negocio.md](docs/01-contexto-del-negocio.md) | Partes, proceso actual y objetivo, fases, fuentes |
| [docs/02-alcance-y-alineamiento-contractual.md](docs/02-alcance-y-alineamiento-contractual.md) | Qué cubre el contrato, la nueva prioridad y las brechas |
| [docs/03-reglas-de-negocio.md](docs/03-reglas-de-negocio.md) | Las 5 reglas obligatorias y las reglas por módulo |
| [docs/04-modelo-de-dominio.md](docs/04-modelo-de-dominio.md) | Entidades, volúmenes y glosario |
| [docs/05-cronograma-repriorizado.md](docs/05-cronograma-repriorizado.md) | Gantt reordenado según la nueva prioridad |
| [docs/06-stack-tecnologico.md](docs/06-stack-tecnologico.md) | Stack propuesto (pendiente de aprobación) |
| [docs/07-pendientes-riesgos-y-preguntas.md](docs/07-pendientes-riesgos-y-preguntas.md) | Información pendiente, riesgos y preguntas para CITEC |
| [docs/08-notas-reunion-gerencia.md](docs/08-notas-reunion-gerencia.md) | Resumen de la reunión con Gerencia y de las notas de voz |
| [docs/09-consultas-para-citec.md](docs/09-consultas-para-citec.md) | **Para enviar al cliente:** información pendiente y preguntas cerradas, con la referencia de cada dato |
| [docs/10-flujo-de-ramas-y-ambientes.md](docs/10-flujo-de-ramas-y-ambientes.md) | Ramas `dev` → `test` → `main` y sus ambientes |
| [docs/11-skills-de-frontend.md](docs/11-skills-de-frontend.md) | Skills de frontend elegidas y su reparto por pantalla |
| [docs/12-paleta-de-colores.md](docs/12-paleta-de-colores.md) | Paleta de la marca, tokens de interfaz y colores de estado validados |
| [docs/13-estado-de-avance.md](docs/13-estado-de-avance.md) | Qué requerimientos están listos y qué falta, con la verificación automática |
| [docs/16-fuera-de-contrato.md](docs/16-fuera-de-contrato.md) | Lo desarrollado fuera del contrato, para presentarlo en la adenda |
| [docs/17-comparativo-contrato-fase-1.md](docs/17-comparativo-contrato-fase-1.md) | Comparativo del contrato de la Fase 1 frente a lo desarrollado, por fase |
| [docs/18-app-de-campo.md](docs/18-app-de-campo.md) | App de campo (Fase 3): decisiones, trabajo sin señal y la API `/api/campo` |

## Ramas

| Rama | Uso |
|---|---|
| `dev` | Desarrollo. Las ramas `feat/<CODIGO>-...` salen de aquí y vuelven aquí |
| `test` | Lo que CITEC está validando (ambiente de pruebas) |
| `main` | Producción. Solo entra lo validado por CITEC |

Al clonar, activa el hook que bloquea el push directo a `main` y `test`:

```powershell
git config core.hooksPath .githooks
```

## Política del repositorio

Los documentos fuente del cliente (contratos, Excel, Word, PDF, audios y video) son **confidenciales** y **no se versionan** (ver `.gitignore` y la cláusula 13 del contrato). En el repositorio solo van:

- el código del sistema;
- archivos `.md` con contexto, reglas de negocio y decisiones.

Nunca se copian al repositorio datos personales, tarifas completas ni datos de clientes de Solgas. Los `.md` describen las reglas y la estructura, no los datos.

## Desarrollo local

Todo queda dentro del proyecto: no se instala nada global y los puertos son propios para no chocar con otros proyectos de la máquina.

Requisitos: Node 24 (ver `.nvmrc`), pnpm 11 y Docker Desktop.

### Primera vez

```powershell
# 1. Variables de entorno (el .env no se versiona)
cp .env.example .env
#    Edita .env: pon una POSTGRES_PASSWORD, un JWT_SECRET largo y una SEED_ADMIN_CLAVE (mín. 10).
#    Genera un secreto con:
#    node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 2. Dependencias
pnpm install

# 3. Base de datos en Docker (PostgreSQL 16, proyecto «citec-dev», puerto 5544)
pnpm db:up

# 4. Migraciones + datos iniciales (crea catálogos, parámetros y el usuario «admin»)
pnpm db:deploy
pnpm db:seed

# 5. Arranca API + web
pnpm dev
```

### URLs y puertos

| Servicio | URL / puerto |
|---|---|
| Web (Vite) | http://localhost:5310 |
| API (NestJS) | http://localhost:3310/api |
| Health check | http://localhost:3310/api/health |
| PostgreSQL | localhost:5544 |

No hay Swagger: la API se prueba desde la web o con las pruebas de `apps/api`.

### Credenciales de desarrollo

Son solo para el entorno local (este repositorio es privado). En producción se usan otras y nunca se versionan.

| Qué | Dónde / valor |
|---|---|
| Usuario inicial de la app | **`admin`**, con la clave de `SEED_ADMIN_CLAVE` de tu `.env` (nunca la escribas en archivos versionados). Se pide cambiarla al entrar. |
| Lo crea | `pnpm db:seed` (rol Gerencia, acceso a las tres bases) |
| PostgreSQL | usuario `citec`, base `citec_dev`, puerto `5544`; la contraseña vive en `POSTGRES_PASSWORD`/`DATABASE_URL` del `.env` |

### Comandos útiles

| Comando | Qué hace |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm build` | Verificaciones; las mismas que corre la integración continua en cada PR |
| `pnpm format` | Aplica Prettier |
| `pnpm db:deploy` · `pnpm db:seed` | Aplica migraciones · carga los datos iniciales |
| `pnpm db:down` | Detiene PostgreSQL (los datos quedan en el volumen `citec_dev_pgdata`) |
| `pnpm db:logs` | Sigue los logs de PostgreSQL |

Estructura: `apps/api` (NestJS), `apps/web` (React + Vite), `packages/shared` (tipos y reglas compartidas) e `infra/` (Docker).
