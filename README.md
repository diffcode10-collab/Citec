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

1. `cp .env.example .env` y cambia la contraseña de PostgreSQL.
2. `pnpm install`
3. `pnpm db:up` levanta PostgreSQL 16 en Docker (proyecto `citec-dev`, puerto 5544).
4. `pnpm dev` levanta la API (http://localhost:3310/api/health) y la web (http://localhost:5310).

| Comando | Qué hace |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm build` | Verificaciones; las mismas que corre la integración continua en cada PR |
| `pnpm format` | Aplica Prettier |
| `pnpm db:down` | Detiene PostgreSQL (los datos quedan en el volumen `citec_dev_pgdata`) |

Estructura: `apps/api` (NestJS), `apps/web` (React + Vite), `packages/shared` (tipos y reglas compartidas) e `infra/` (Docker).
