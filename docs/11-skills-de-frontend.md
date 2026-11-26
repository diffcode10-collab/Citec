# Skills de frontend para el proyecto

Las skills están en `.claude/skills/` y se versionan con el repositorio, para que todo el equipo trabaje con las mismas.

## Análisis: qué tipo de producto es Citec

Citec es una **aplicación operativa interna**, no una web de marketing:

- Formularios densos (ficha de prevalorización con decenas de líneas y montos).
- Tablas y filtros (bolsa de servicios, listados por base y estado).
- Una vista Gantt y un tablero con indicadores.
- Usuarios que la usan todo el día (analistas, Coordinación), en PC y a veces en tablet o celular.

En este tipo de producto la calidad está en la **precisión, la consistencia y la velocidad de uso**, no en el impacto visual. El criterio para elegir las skills fue ese.

## Skills elegidas

| Skill | Veredicto | Por qué |
|---|---|---|
| **impeccable** | ✅ **Principal** | Tiene un modo **«Operate»** pensado para UI de aplicaciones, dashboards y paneles de administración, donde «la facilidad de lectura y la consistencia priman sobre la expresión». Cubre todo el ciclo: `shape` (planificar la pantalla antes de codificar), `init` y `document` (PRODUCT.md y DESIGN.md), `critique` y `audit` (revisión UX y técnica), `harden` (errores, casos borde) y `polish` (pase final). |
| **modern-web-guidance** | ✅ **Obligatoria en código de UI** | Citec es sobre todo **formularios y tablas**, justo donde más ayuda: validación, inputs numéricos y de fecha, tablas responsivas, diálogos y popovers, accesibilidad, rendimiento. Se usa al **empezar** cada componente, no al final. Copia local fijada, con `DISABLE_TELEMETRY=1`. |
| **emil-design-eng** | ✅ **Complementaria, con moderación** | Sirve para los detalles de interacción: botones con respuesta inmediata, popovers (por ejemplo, el personal de la cuadrilla en el Gantt), tooltips, toasts de alertas, transiciones de estado. En una app operativa, **la mayoría de las acciones no deben animarse**. Esta skill ayuda justamente a decidir *si* algo debe animarse. |
| **design-taste-frontend** | ❌ **No se incluye** | Está hecha para **webs de empresa y landing pages**: hero, fotografías, «una sección por pantalla», efectos visuales. No aplica a tablas, formularios ni Gantt. Además, trae un **hook `Stop`** que ejecuta un verificador en el navegador (hasta 10 min) al terminar cada turno, lo que frenaría todo el desarrollo. Si más adelante se hace una web pública de CITEC, se puede usar en ese proyecto. |

## Reparto por pantalla y momento

| Pantalla o tarea | Skills | Cómo |
|---|---|---|
| Inicio de cada pantalla nueva (login, ficha, Gantt, tablero) | impeccable `shape` | Plan de la pantalla (jerarquía, estados, flujos) antes de escribir código |
| Arranque del frontend (una vez) | impeccable `init` + `document` | PRODUCT.md (usuarios, tono, contexto) y DESIGN.md (tokens, componentes) basados en shadcn/ui |
| Pantalla de acceso e inicio con logo | impeccable (modo Operate, con un toque de marca) + emil-design-eng | Sobria, rápida y con marca CITEC; sin animaciones decorativas |
| **Ficha de prevalorización** (formulario) | **modern-web-guidance** (forms, validation, number input) + impeccable `harden` | Validación clara, totales en vivo, errores junto al campo, montos alineados |
| **Bolsa de servicios y listados** (tablas) | **modern-web-guidance** (responsive data table) + impeccable `layout` | Encabezados fijos, filtros, densidad legible, versión para tablet |
| **Gantt de seguimiento y tablero** | impeccable `critique` + emil-design-eng (popovers y tooltips) + modern-web-guidance (anchor positioning, popover) | Grilla legible, semáforo con color **y** texto (accesible), popover del personal |
| Alertas, toasts, confirmaciones | emil-design-eng + modern-web-guidance (dialog, popover) | Feedback inmediato; confirmar solo lo destructivo |
| Manejo de errores, estados vacíos, carga | impeccable `harden` + `onboard` + modern-web-guidance | Mensajes accionables, estados vacíos que guían |
| **Antes de cada entrega a `test`** (R1, R2, R3) | impeccable `audit` + `polish` | Revisión de accesibilidad, responsive y rendimiento, y pase final |

## Notas

- Lo que haga **impeccable** sobre colores y tipografía debe respetar shadcn/ui y Tailwind (stack aprobado), no reemplazarlos.
- **modern-web-guidance** no aplica a backend, SQL, CI ni Docker (lo dice su propia descripción).
- **Otras skills disponibles en el proyecto UGC** que se pueden sumar más adelante: `break-ui` (probar tablas y Gantt con datos extremos: razones sociales largas, muchos servicios en un día) y `pick-ui-library` (elegir librerías puntuales).
