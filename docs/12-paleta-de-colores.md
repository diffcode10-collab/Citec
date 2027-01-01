# Paleta de colores

**Fuente:** el logo público de CITEC (`https://citecservices.com/images/logo.webp`), guardado en [`assets/brand/logo-citec.webp`](../assets/brand/logo-citec.webp) (512 × 210 px).

Los colores se extrajeron por cuantización de los píxeles opacos del logo. Las escalas se generaron en OKLCH, manteniendo el tono de la marca. Los colores de estado se validaron con el validador de la skill `dataviz` (separación para daltonismo y para visión normal, y contraste).

## 1. Colores de la marca (del logo)

| Color           | Hex       | Dónde aparece en el logo    | Uso en el sistema                                                                                                |
| --------------- | --------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Azul CITEC**  | `#084D9B` | Mitad derecha del isotipo   | **Color primario**: botones de trabajo, enlaces, pestañas, controles activos y bandas de las ventanas            |
| **Ámbar CITEC** | `#FCBB0F` | Mitad izquierda del isotipo | **Acento de marca**, en dos lugares: la pantalla actual en el menú y la acción principal de la pantalla          |
| Azul rey        | `#1413C6` | Texto «CITEC SERVICES PERU» | **Solo en el logo.** Es demasiado saturado para la interfaz: vibra junto al azul CITEC y cansa en uso prolongado |
| Blanco          | `#FFFFFF` | Fondo y la «C»              | Fondo de la aplicación                                                                                           |

## 2. Escalas

### Primario: azul CITEC (el `700` es el color exacto del logo)

| 50        | 100       | 200       | 300       | 400       | 500       | 600       | **700**       | 800       | 900       | 950       |
| --------- | --------- | --------- | --------- | --------- | --------- | --------- | ------------- | --------- | --------- | --------- |
| `#F2F7FE` | `#E2EEFE` | `#C5DDFE` | `#A1C3F3` | `#7AA7E4` | `#5187D1` | `#306BB9` | **`#084D9B`** | `#194277` | `#103059` | `#091F3C` |

### Acento: ámbar CITEC (el `300` es el color exacto del logo)

| 50        | 100       | 200       | **300**       | 400       | 500       | 600       | 700       | 800       | 900       | 950       |
| --------- | --------- | --------- | ------------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| `#FEF6E6` | `#FAEBD0` | `#EFD8AC` | **`#FCBB0F`** | `#C99D40` | `#AB7E07` | `#8A6505` | `#6E5003` | `#563E02` | `#402D01` | `#2A1D01` |

### Neutros: gris con un leve tinte azul (para que combine con la marca)

| 50        | 100       | 200       | 300       | 400       | 500       | 600       | 700       | 800       | 900       | 950       |
| --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| `#F4F7FB` | `#E8EDF5` | `#D6DBE3` | `#BCC1C9` | `#A0A5AC` | `#81878D` | `#676C73` | `#51565C` | `#3E4349` | `#2C3136` | `#1D1F22` |

## 3. Tokens de interfaz (shadcn/ui + Tailwind)

| Token                                       | Valor                               | Contraste (WCAG)         |
| ------------------------------------------- | ----------------------------------- | ------------------------ |
| `--background`                              | `#FFFFFF`                           | —                        |
| `--foreground` (texto)                      | neutral-900 `#2C3136`               | 13.1 : 1 sobre blanco    |
| `--muted-foreground` (texto secundario)     | neutral-600 `#676C73`               | 5.3 : 1 sobre blanco     |
| `--primary` / `--primary-foreground`        | `#084D9B` / `#FFFFFF`               | 8.3 : 1                  |
| `--primary` hover                           | primary-800 `#194277`               | 10.1 : 1                 |
| `--secondary` / texto                       | neutral-100 `#E8EDF5` / neutral-900 | —                        |
| `--muted` (fondos de sección)               | neutral-50 `#F4F7FB`                | —                        |
| `--accent` (hover de filas y menús) / texto | primary-50 `#F2F7FE` / primary-700  | 7.7 : 1                  |
| `--border` (divisiones y tarjetas)          | neutral-200 `#D6DBE3`               | —                        |
| `--input` (borde de los campos)             | neutral-500 `#81878D`               | 3.6 : 1 sobre blanco     |
| `--ring` (foco)                             | primary-600 `#306BB9`               | 5.3 : 1 sobre blanco     |
| `--destructive`                             | `#BA1200`                           | 6.6 : 1 con texto blanco |
| `--sidebar` (menú lateral) / texto          | primary-950 `#091F3C` / `#FFFFFF`   | 16.5 : 1                 |
| `--sidebar-active` / texto                  | `#FCBB0F` / primary-950 `#091F3C`   | 9.6 : 1                  |
| `--brand-accent` / texto encima             | `#FCBB0F` / primary-950 `#091F3C`   | 9.6 : 1                  |

### Mensajes y alertas (fondo suave + texto oscuro + ícono)

| Tipo        | Fondo                 | Texto e ícono         | Contraste |
| ----------- | --------------------- | --------------------- | --------- |
| Éxito       | `#D5F0E4`             | `#03573A`             | 7.1 : 1   |
| Advertencia | `#FDE9BC`             | `#5C4200`             | 7.9 : 1   |
| Error       | `#FBD9D4`             | `#BA1200`             | 5.0 : 1   |
| Información | primary-100 `#E2EEFE` | primary-700 `#084D9B` | 7.0 : 1   |

```css
/* apps/web/src/styles/tokens.css (referencia para Tailwind v4 + shadcn/ui) */
:root {
  --background: #ffffff;
  --foreground: #2c3136;
  --muted: #f4f7fb;
  --muted-foreground: #676c73;
  --primary: #084d9b;
  --primary-hover: #194277;
  --primary-foreground: #ffffff;
  --secondary: #e8edf5;
  --secondary-foreground: #2c3136;
  --accent: #f2f7fe;
  --accent-foreground: #084d9b;
  --border: #d6dbe3;
  --input: #81878d;
  --ring: #306bb9;
  --destructive: #ba1200;
  --destructive-foreground: #ffffff;
  --sidebar: #091f3c;
  --sidebar-foreground: #ffffff;
  --sidebar-active: #fcbb0f;
  --sidebar-active-foreground: #091f3c;
  --brand-accent: #fcbb0f;
  --brand-accent-foreground: #091f3c;

  /* Estados de servicio (Gantt, dona, barras) — orden fijo */
  --estado-ejecutado: #099c6e;
  --estado-programado: #005a9e;
  --estado-pendiente: #e7a510;
  --estado-reprogramado: #be4503;
  --estado-observado: #a270cc;
  --estado-cancelado: #81878d;
  /* Alerta (no es estado): vencido */
  --alerta-vencido: #ba1200;

  /* Tipografía (la misma de citecservices.com) */
  --font-display: 'Poppins', system-ui, sans-serif;
  --font-sans: 'Inter', system-ui, sans-serif;
}
```

## 4. Colores de estado de los servicios (Gantt, dona y barras)

Son los **6 estados confirmados por CITEC** (los mismos del planificador actual): Ejecutado, Programado, Pendiente, Reprogramado, Cancelado y Observado. Ver P13 en [09-consultas-para-citec.md](09-consultas-para-citec.md). **«Vencido» no es un estado, es una alerta.**

| Orden | Estado               | Color de la barra                                                                                                | Texto dentro             | Contraste del texto |
| ----- | -------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------- |
| 1     | **Ejecutado**        | `#099C6E` (verde)                                                                                                | Tinta `#0B1626`          | 5.2 : 1             |
| 2     | **Programado**       | `#005A9E` (azul)                                                                                                 | Blanco                   | 7.1 : 1             |
| 3     | **Pendiente**        | `#E7A510` (ámbar)                                                                                                | Tinta `#0B1626`          | 8.5 : 1             |
| 4     | **Reprogramado**     | `#BE4503` (naranja)                                                                                              | Blanco                   | 5.2 : 1             |
| 5     | **Observado**        | `#A270CC` (violeta)                                                                                              | Tinta `#0B1626`          | 5.0 : 1             |
| —     | **Cancelado**        | Gris `#81878D` con **textura rayada**                                                                            | Tinta `#0B1626`          | 5.0 : 1             |
| ⚠     | **Vencido (alerta)** | **No es relleno:** borde rojo `#BA1200` en la barra, **◆ rojo** en la fecha límite e insignia «Vencido · N días» | Blanco sobre la insignia | 6.6 : 1             |

Los tonos respetan los del planificador actual (Ejecutado verde, Programado azul, Pendiente ámbar, Reprogramado naranja, Observado violeta, Cancelado gris), ajustados para que se distingan bien.

**Validación de los 5 colores de relleno (modo claro, todos los pares, que es la prueba más exigente porque en un Gantt cualquier estado puede quedar junto a cualquier otro):**

| Revisión                                               | Resultado                                                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Banda de luminosidad                                   | ✅ los 5 dentro de L 0.43–0.77                                                                                                     |
| Croma mínimo                                           | ✅ los 5 ≥ 0.10                                                                                                                    |
| Separación para daltonismo (protanopia y deuteranopia) | ✅ peor par ΔE 10.1 (objetivo ≥ 8)                                                                                                 |
| Separación con visión normal                           | ✅ peor par ΔE 21.7 (mínimo 15)                                                                                                    |
| Contraste con el fondo                                 | ⚠️ _Pendiente_ queda por debajo de 3 : 1. Eso obliga a mostrar siempre la **etiqueta de texto**, que de todos modos es obligatoria |

> Con 6 colores de relleno (incluyendo el rojo de «Vencido») la prueba de todos los pares **no pasa**: el peor par queda en ΔE 13.4 con visión normal. Por eso «Vencido» se marca con borde, ◆ e insignia en vez de un color de barra más. Además, conceptualmente es una alerta, no un estado.

**Insignias (REQ-162).** El color pleno queda para las barras, la dona y las leyendas. En las insignias de las tablas y las fichas va un fondo del mismo tono con texto oscuro: se reconoce el estado y una lista de cincuenta filas no cansa.

| Estado             | Fondo     | Texto     | Contraste |
| ------------------ | --------- | --------- | --------- |
| Ejecutado          | `#D5F0E4` | `#03573A` | 7.1 : 1   |
| Programado         | `#D6E6FB` | `#083F80` | 8.1 : 1   |
| Pendiente          | `#FDE9BC` | `#5C4200` | 7.9 : 1   |
| Reprogramado       | `#FBDCCB` | `#863002` | 6.5 : 1   |
| Observado          | `#EBDDF7` | `#572A80` | 7.9 : 1   |
| Cancelado (rayado) | `#E1E4E9` | `#3E4349` | 7.8 : 1   |
| Vencido (alerta)   | `#BA1200` | Blanco    | 6.6 : 1   |

Reglas de uso:

- **Nunca solo color.** Cada estado se muestra con **texto** (y un ícono en las insignias). En el Gantt, la columna «Estado» y la leyenda siempre están visibles.
- El orden es fijo: la leyenda y la dona siempre siguen 1 → 5 y luego Cancelado.
- Los gráficos que no son de estado (por ejemplo, servicios por semana o comparación entre bases) usan **un solo color**, el primario `#084D9B`, o los tonos de la escala primaria si hay que distinguir las 3 bases.

## 5. Tipografía (tomada de la web de CITEC)

| Uso                                                       | Fuente      | Pesos         |
| --------------------------------------------------------- | ----------- | ------------- |
| Títulos, cifras grandes del dashboard, pantalla de inicio | **Poppins** | 600, 700      |
| Texto, tablas, formularios                                | **Inter**   | 400, 500, 600 |

Ambas son libres (Google Fonts, licencia OFL) y se **alojan en el propio servidor**, sin cargarse desde Google. La web también usa el azul `#084D9B` como color principal y un azul más oscuro `#063B78` en elementos destacados, lo que coincide con esta paleta.

## 6. Decisiones importantes

1. **El ámbar de marca no se usa en datos.** El ámbar del logo (`#FCBB0F`) y el estado _Pendiente_ (`#DEA805`) son parecidos. Para que no se confundan, el ámbar de marca solo aparece en el logo, en la pantalla actual del menú y en el botón de la acción principal (variante `principal`), y **nunca** en tablas, insignias ni gráficos. En los datos, el ámbar siempre significa «Pendiente» o «Advertencia».
2. **El azul rey del texto del logo no se usa en la interfaz.**
3. **Botones:** un solo botón ámbar por pantalla, el de la acción principal. Los demás botones de trabajo van en azul o con contorno. Los botones destructivos (anular) van en rojo y siempre piden confirmación.
4. **Modo oscuro: no se incluye en la Fase 1.** Los colores de estado no pasan la validación sobre un fondo oscuro. Si se pide más adelante, se define y valida una variante oscura aparte.
5. **Logo:** se usa el `.webp` de 512 px de la web (CITEC lo confirmó, ver I-10). Si aparece una versión vectorial, se reemplaza para los PDF impresos.
6. **El ámbar de «Pendiente» (`#E7A510`) es casi el de la marca.** La regla 1 se mantiene: en los datos, el ámbar significa «Pendiente».

## Diseño A «Menú firme» (REQ-162)

CITEC aprobó esta opción el 31/12/2026 porque los colores anteriores le parecían muy suaves. El color marca la estructura (menú, cabeceras, acción principal) y el área de trabajo queda blanca y tranquila. Reemplaza a los fondos de REQ-070.

| Uso                                                   | Token                            | Valor                               |
| ----------------------------------------------------- | -------------------------------- | ----------------------------------- |
| Marco de la aplicación (fondo de las pantallas)       | `--canvas`                       | `#E9EFF7`                           |
| Cabecera superior, con la ruta de la pantalla         | `--canvas-header`                | `#FFFFFF`                           |
| Paneles, tarjetas, tablas y campos                    | `--card` / `--background`        | `#FFFFFF` con borde `--border`      |
| Título de la pantalla / de la sección                 | `--titulo` / `--titulo-seccion`  | `#091F3C` / `#063B78`               |
| Cabecera de las tablas                                | `--tabla-cabecera` = primary-900 | `#103059` con texto blanco (13 : 1) |
| Cabecera de una tabla dentro de un bloque azul marino | utilidad `cabecera-clara`        | primary-100 con texto primary-950   |
| Título de las secciones de la ficha del servicio      | componente `Seccion`             | `#103059` con texto blanco          |
| Sombra de los recuadros                               | `--sombra-tarjeta`               | ligera, solo en el recuadro externo |
| Totales de las tablas                                 | `--tabla-total` = primary-100    | `#E2EEFE`                           |
| Banda del título de las ventanas                      | primary-700                      | `#084D9B` con texto blanco          |
| Pie de las ventanas (botones)                         | `--pie-ventana`                  | `#EDF2F9`                           |
| Barra final de los formularios en pantalla completa   | primary-900                      | `#103059`, con la acción en ámbar   |

La cabecera de las tablas sale del estilo base de `thead` en `globals.css`: una tabla nueva no necesita clases de color. En un `th` no va `text-muted-foreground`: el gris no se lee sobre el azul marino.

- **Secciones de una ficha** (`components/seccion.tsx`): el título va en la franja azul marino, con las acciones a la derecha en `variant="sobre-azul"`. Las tablas de adentro toman solas la cabecera clara. Los datos van en `Datos`, una rejilla que ajusta sus columnas al ancho del bloque; un dato vacío ocupa una sola columna.
- **Sombra** (`sombra-tarjeta`): la lleva cada recuadro sobre el fondo del marco. Un recuadro dentro de otro no la lleva; la utilidad la apaga sola.

### Semáforo de los indicadores de cumplimiento (REQ-162)

| Color         | Cuándo                                                                              |
| ------------- | ----------------------------------------------------------------------------------- |
| Verde         | Porcentaje de 90 o más; ejecutados; pendientes, reprogramaciones o vencidos en cero |
| Ámbar         | Porcentaje de 70 a menos de 90; pendientes o reprogramaciones mayores que cero      |
| Rojo          | Porcentaje menor de 70; vencido acumulado mayor que cero                            |
| Azul / blanco | Azul: solo informa (programados). Blanco: aún no hay con qué medir                  |

- Los límites (90 y 70) están en `UMBRALES_CUMPLIMIENTO`, en `packages/shared`. CITEC no los definió: son una propuesta por confirmar.
- El color de «Cumplimiento» compara lo ejecutado con lo que **ya debía estar ejecutado a la fecha**. Si midiera contra todo el mes, empezaría cada mes en rojo. Cuando ese número difiere del total, se muestra al lado.
- El color va siempre con un ícono y, en los porcentajes, con una palabra: «Va bien», «Regular» o «Bajo».

Sobre el marco, el texto secundario usa neutral-700 (`#51565C`) para mantener un contraste mayor a 4.5 : 1.

### Ventana o pantalla completa (REQ-163)

- **Ventana** (`Dialog`): confirmar, pedir un motivo o llenar **hasta 5 datos** (6 si son cortos: un número, un sí o no), sin perder de vista la pantalla. También los visores (vista previa del PDF, historial).
- **Pantalla completa** (`PantallaFormulario`): formularios con **6 datos o más**, o con una lista o tabla dentro para elegir o llenar. Ocupa el área de trabajo, conserva el menú y termina en la barra azul marino con el resumen y el botón ámbar. «Atrás» la cierra y, si hay cambios sin guardar, pregunta antes de salir.
- **Dentro de la pantalla completa:** los datos van en secciones (`SeccionFormulario`), en dos columnas desde 1280 px y en una sola en celular. El foco empieza en el título. Si el formulario sigue abierto después de guardar (gastos, cobro), se le indica con `hayCambios` cuándo queda algo pendiente.
