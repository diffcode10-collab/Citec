# CITEC: Sistema de Control Económico y Operativo de Servicios

Sistema web para CITEC SERVICES PERU S.A.C. (servicios de mantenimiento de GLP para Solgas). Lo desarrolla DIFFCODE S.A.C., Fase 1 (contrato DC-CONT-2026-CITEC-01).

## Antes de trabajar

- El contexto y las reglas de negocio están en `docs/`. Empieza por `README.md`. Lo esencial: `docs/03-reglas-de-negocio.md` (las 5 reglas obligatorias), `docs/04-modelo-de-dominio.md` y `docs/02-alcance-y-alineamiento-contractual.md` (qué está y qué no está en el contrato).
- El stack está en `docs/06-stack-tecnologico.md`: NestJS + Prisma + PostgreSQL, React + Vite + Tailwind + shadcn/ui, monorepo pnpm, VPS Hostinger.

## Ramas

`dev` (desarrollo) → `test` (validación del cliente) → `main` (producción). Se trabaja en ramas `feat/<CODIGO>-...` (o `fix/<CODIGO>-...`) que salen de `dev`. Nunca hacer commit directo en `test` ni en `main`: no hay protección en GitHub (cuenta gratuita), solo la convención y el hook `.githooks/pre-push` (activar con `git config core.hooksPath .githooks`). No usar `ALLOW_PROTECTED_PUSH` sin pedido explícito del usuario. Detalle en `docs/10-flujo-de-ramas-y-ambientes.md`.

## Portal DIFFCODE (backlog y avance)

El repo está vinculado a portal.diffcode.com.pe. Antes de tocar el backlog, usa la skill `backlog-diffcode`.

- **Backlog:** vive en `.diffcode/backlog.json`. El portal lo lee en cada push a la rama principal y crea o actualiza las tareas (check «diffcode/backlog» en el commit). Un campo desconocido o un error rechaza todo el archivo: valida el JSON antes del commit.
- **Códigos:** `REQ-nnn` es la identidad del requerimiento; nunca se cambia ni se reutiliza. Uno nuevo toma el siguiente número libre. El prefijo `T-` es del portal: no usarlo.
- `estado`, fechas y responsable solo valen al crear la tarea; después los maneja el tablero. Quitar un requerimiento no lo borra en el portal. Sin contraseñas, tokens ni datos personales.
- **Una tarea por rama:** `feat/<CODIGO>-<descripcion-corta>` o `fix/<CODIGO>-...`. Commits con el código (`REQ-004: valida la contraseña`). El título del PR empieza con el código (`REQ-004: inicio de sesión`). Sin código, el portal no mueve nada.
- Antes de empezar una tarea, confirma que su código existe en el backlog; si no, pregunta.
- **Nunca validar:** «Validado» lo marca Gerencia en el portal. No intentes avanzar ni validar tareas editando el backlog.

## Skills de frontend

El reparto está en `docs/11-skills-de-frontend.md`:
- **impeccable** (modo Operate): `shape` antes de cada pantalla nueva; `harden`, `audit` y `polish` antes de entregar a `test`.
- **modern-web-guidance**: consultarla **al empezar** cualquier formulario, tabla, diálogo o popover. Siempre con el script local y `DISABLE_TELEMETRY=1`.
- **emil-design-eng**: solo para microinteracciones (feedback de botones, popovers, toasts). En esta app, la mayoría de las acciones no se animan.

## Reglas del proyecto

- **Confidencialidad:** los documentos del cliente (PDF, Excel, Word, audios, video) no se versionan. Nunca copies al repositorio tarifas completas, datos de instalaciones, clientes de Solgas ni datos personales. En los ejemplos usa valores ficticios.
- **Dinero:** `numeric`/`Decimal`, nunca `float`. Tarifas con vigencia; lo ya valorizado conserva su tarifa.
- **Nada se borra:** se anula con motivo y queda en la bitácora.
- Las reglas de negocio y los cálculos viven en el servidor (o en `packages/shared`, con pruebas), no solo en la UI.
- Documentación y textos de la interfaz en español (Perú).
