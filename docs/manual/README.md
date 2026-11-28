# Manual de usuario

**Sistema de Control Económico y Operativo de Servicios · CITEC SERVICES PERU S.A.C.**

Este manual explica, paso a paso, cómo usar el sistema según tu rol. Empieza por la introducción y por las cinco reglas obligatorias; después ve directo al capítulo de tu rol.

> Todas las pantallas del manual muestran **datos ficticios** (instalaciones, personas, tarifas y montos inventados). No corresponden a clientes ni a tarifas reales.

## Contenido

| Capítulo | Para quién |
|---|---|
| [1. Introducción: acceso, pantalla y conceptos](01-introduccion.md) | Todos |
| [2. Las cinco reglas obligatorias](02-reglas-obligatorias.md) | Todos |
| [3. Analista de base](03-analista-de-base.md) | Analistas de Norte, Lima y Sur |
| [4. Supervisor](04-supervisor.md) | Supervisor general |
| [5. Coordinación](05-coordinacion.md) | Coordinación de Operaciones (usuario líder) |
| [6. Gerencia](06-gerencia.md) | Gerencia |
| [7. Practicante, Almacén y Administración](07-otros-roles.md) | Roles de consulta |
| [8. Maestros y parámetros](08-maestros-y-parametros.md) | Gerencia y Coordinación |
| [9. Usuarios, bitácora y alertas por correo](09-usuarios-bitacora-y-alertas.md) | Gerencia y Coordinación |
| [10. Preguntas frecuentes](10-preguntas-frecuentes.md) | Todos |
| [11. Glosario](11-glosario.md) | Todos |

## Qué hace cada rol (resumen)

| Rol | Ve | Hace |
|---|---|---|
| **Gerencia** | Las tres bases | Todo lo operativo, maestros, parámetros, usuarios, bitácora y notificaciones. **No** valida la valorización final (eso es de Coordinación). |
| **Coordinación** | Las tres bases | Todo lo de Gerencia y, además, **valida u observa** la valorización final (regla R4). |
| **Supervisor** | Sus bases | Registra y opera servicios: prevalorización, ejecución, adicionales, documentos y valorización. |
| **Analista** | Su base | Igual que el supervisor, en su base: registra, prevaloriza, programa, culmina y valoriza. |
| **Practicante** | Su base | Consulta: bolsa, fichas, Gantt, nota diaria, requerimiento y reportes. |
| **Almacén** | Sus bases | Consulta, sobre todo el requerimiento de materiales. |
| **Administración** | Las tres bases | Consulta y reportes (montos presentados y aprobados). |

## Notas de esta versión (ambiente de pruebas)

Lo siguiente ya existe en el servidor, pero todavía **no tiene pantalla** en esta versión. Mientras tanto, pide ayuda a Coordinación o al equipo de DIFFCODE:

- **Programar un servicio por primera vez** (asignar cuadrilla, día y hora). En la web hoy solo se puede reprogramar o reasignar un servicio ya programado. Ver [3.4](03-analista-de-base.md#34-programar-el-servicio).
- **Cambiar tu propia contraseña.** Si necesitas una nueva, Gerencia o Coordinación la restablecen desde **Usuarios**. Ver [1.3](01-introduccion.md#13-cambiar-la-contraseña).
- **Registrar partidas y sus tarifas** (y cargar el tarifario desde Excel). La pantalla **Actividades y partidas** solo arma la ayuda memoria con las partidas que ya existen. Ver [8.3](08-maestros-y-parametros.md#83-actividades-y-partidas-ayuda-memoria).

## Cómo regenerar las capturas y el PDF

Las capturas (`docs/manual/img/`) y el PDF (`docs/manual/manual-usuario.pdf`) se generan con scripts, en un entorno aislado y con datos ficticios. El PDF no se versiona: es un archivo local que se vuelve a generar cuando cambia el manual.

```bash
# Todo de una vez: base propia «citec_manual», API en :3320, web en :5320,
# datos ficticios, capturas y PDF. Al final detiene la API y la web del manual.
scripts/manual/entorno.sh todo

# Solo el PDF (después de editar el Markdown; no necesita la API ni la web)
scripts/manual/entorno.sh pdf
```

Requisitos: Docker con el PostgreSQL de desarrollo levantado (`pnpm db:up`), dependencias instaladas (`pnpm install`) y el cliente de Prisma generado. Los detalles están en [`scripts/manual/entorno.sh`](../../scripts/manual/entorno.sh) y en la [documentación técnica](../15-documentacion-tecnica.md#14-manual-de-usuario).
