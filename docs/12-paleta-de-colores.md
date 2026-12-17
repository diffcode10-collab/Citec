# Paleta de colores

**Fuente:** el logo público de CITEC (`https://citecservices.com/images/logo.webp`), guardado en [`assets/brand/logo-citec.webp`](../assets/brand/logo-citec.webp) (512 × 210 px).

Los colores se extrajeron por cuantización de los píxeles opacos del logo. Las escalas se generaron en OKLCH, manteniendo el tono de la marca. Los colores de estado se validaron con el validador de la skill `dataviz` (separación para daltonismo y para visión normal, y contraste).

## 1. Colores de la marca (del logo)

| Color | Hex | Dónde aparece en el logo | Uso en el sistema |
|---|---|---|---|
| **Azul CITEC** | `#084D9B` | Mitad derecha del isotipo | **Color primario**: botones principales, enlaces, navegación activa, encabezados de tablas |
| **Ámbar CITEC** | `#FCBB0F` | Mitad izquierda del isotipo | **Acento de marca**, con uso mínimo: barra superior, indicador del menú activo, pantalla de inicio |
| Azul rey | `#1413C6` | Texto «CITEC SERVICES PERU» | **Solo en el logo.** Es demasiado saturado para la interfaz: vibra junto al azul CITEC y cansa en uso prolongado |
| Blanco | `#FFFFFF` | Fondo y la «C» | Fondo de la aplicación |

## 2. Escalas

### Primario: azul CITEC (el `700` es el color exacto del logo)

| 50 | 100 | 200 | 300 | 400 | 500 | 600 | **700** | 800 | 900 | 950 |
|---|---|---|---|---|---|---|---|---|---|---|
| `#F2F7FE` | `#E2EEFE` | `#C5DDFE` | `#A1C3F3` | `#7AA7E4` | `#5187D1` | `#306BB9` | **`#084D9B`** | `#194277` | `#103059` | `#091F3C` |

### Acento: ámbar CITEC (el `300` es el color exacto del logo)

| 50 | 100 | 200 | **300** | 400 | 500 | 600 | 700 | 800 | 900 | 950 |
|---|---|---|---|---|---|---|---|---|---|---|
| `#FEF6E6` | `#FAEBD0` | `#EFD8AC` | **`#FCBB0F`** | `#C99D40` | `#AB7E07` | `#8A6505` | `#6E5003` | `#563E02` | `#402D01` | `#2A1D01` |

### Neutros: gris con un leve tinte azul (para que combine con la marca)

| 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950 |
|---|---|---|---|---|---|---|---|---|---|---|
| `#F4F7FB` | `#E8EDF5` | `#D6DBE3` | `#BCC1C9` | `#A0A5AC` | `#81878D` | `#676C73` | `#51565C` | `#3E4349` | `#2C3136` | `#1D1F22` |

## 3. Tokens de interfaz (shadcn/ui + Tailwind)

| Token | Valor | Contraste (WCAG) |
|---|---|---|
| `--background` | `#FFFFFF` | — |
| `--foreground` (texto) | neutral-900 `#2C3136` | 13.1 : 1 sobre blanco |
| `--muted-foreground` (texto secundario) | neutral-600 `#676C73` | 5.3 : 1 sobre blanco |
| `--primary` / `--primary-foreground` | `#084D9B` / `#FFFFFF` | 8.3 : 1 |
| `--primary` hover | primary-800 `#194277` | 10.1 : 1 |
| `--secondary` / texto | neutral-100 `#E8EDF5` / neutral-900 | — |
| `--muted` (fondos de sección) | neutral-50 `#F4F7FB` | — |
| `--accent` (hover de filas y menús) / texto | primary-50 `#F2F7FE` / primary-700 | 7.7 : 1 |
| `--border`, `--input` | neutral-200 `#D6DBE3` | — |
| `--ring` (foco) | primary-600 `#306BB9` | 5.3 : 1 sobre blanco |
| `--destructive` | `#BA1200` | 6.6 : 1 con texto blanco |
| `--sidebar` (menú lateral) / texto | primary-950 `#091F3C` / `#FFFFFF` | 16.5 : 1 |
| `--sidebar-active` | primary-700 `#084D9B` con barra izquierda ámbar `#FCBB0F` | — |
| `--brand-accent` / texto encima | `#FCBB0F` / primary-950 `#091F3C` | 9.6 : 1 |

### Mensajes y alertas (fondo suave + texto oscuro + ícono)

| Tipo | Fondo | Texto e ícono | Contraste |
|---|---|---|---|
| Éxito | `#E6F4EC` | `#026B40` | 5.8 : 1 |
| Advertencia | ámbar-100 `#FAEBD0` | ámbar-700 `#6E5003` | 6.4 : 1 |
| Error | `#FDECEA` | `#BA1200` | 5.8 : 1 |
| Información | primary-50 `#F2F7FE` | primary-700 `#084D9B` | 7.7 : 1 |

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
  --input: #d6dbe3;
  --ring: #306bb9;
  --destructive: #ba1200;
  --destructive-foreground: #ffffff;
  --sidebar: #091f3c;
  --sidebar-foreground: #ffffff;
  --sidebar-active: #084d9b;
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
  --font-display: "Poppins", system-ui, sans-serif;
  --font-sans: "Inter", system-ui, sans-serif;
}
```

## 4. Colores de estado de los servicios (Gantt, dona y barras)

Son los **6 estados confirmados por CITEC** (los mismos del planificador actual): Ejecutado, Programado, Pendiente, Reprogramado, Cancelado y Observado. Ver P13 en [09-consultas-para-citec.md](09-consultas-para-citec.md). **«Vencido» no es un estado, es una alerta.**

| Orden | Estado | Color de la barra | Texto dentro | Contraste del texto |
|---|---|---|---|---|
| 1 | **Ejecutado** | `#099C6E` (verde) | Tinta `#0B1626` | 5.2 : 1 |
| 2 | **Programado** | `#005A9E` (azul) | Blanco | 7.1 : 1 |
| 3 | **Pendiente** | `#E7A510` (ámbar) | Tinta `#0B1626` | 8.5 : 1 |
| 4 | **Reprogramado** | `#BE4503` (naranja) | Blanco | 5.2 : 1 |
| 5 | **Observado** | `#A270CC` (violeta) | Tinta `#0B1626` | 5.0 : 1 |
| — | **Cancelado** | Gris `#81878D` con **textura rayada** | Tinta `#0B1626` | 5.0 : 1 |
| ⚠ | **Vencido (alerta)** | **No es relleno:** borde rojo `#BA1200` en la barra, **◆ rojo** en la fecha límite e insignia «Vencido · N días» | Blanco sobre la insignia | 6.6 : 1 |

Los tonos respetan los del planificador actual (Ejecutado verde, Programado azul, Pendiente ámbar, Reprogramado naranja, Observado violeta, Cancelado gris), ajustados para que se distingan bien.

**Validación de los 5 colores de relleno (modo claro, todos los pares, que es la prueba más exigente porque en un Gantt cualquier estado puede quedar junto a cualquier otro):**

| Revisión | Resultado |
|---|---|
| Banda de luminosidad | ✅ los 5 dentro de L 0.43–0.77 |
| Croma mínimo | ✅ los 5 ≥ 0.10 |
| Separación para daltonismo (protanopia y deuteranopia) | ✅ peor par ΔE 10.1 (objetivo ≥ 8) |
| Separación con visión normal | ✅ peor par ΔE 21.7 (mínimo 15) |
| Contraste con el fondo | ⚠️ *Pendiente* queda por debajo de 3 : 1. Eso obliga a mostrar siempre la **etiqueta de texto**, que de todos modos es obligatoria |

> Con 6 colores de relleno (incluyendo el rojo de «Vencido») la prueba de todos los pares **no pasa**: el peor par queda en ΔE 13.4 con visión normal. Por eso «Vencido» se marca con borde, ◆ e insignia en vez de un color de barra más. Además, conceptualmente es una alerta, no un estado.

Reglas de uso:
- **Nunca solo color.** Cada estado se muestra con **texto** (y un ícono en las insignias). En el Gantt, la columna «Estado» y la leyenda siempre están visibles.
- El orden es fijo: la leyenda y la dona siempre siguen 1 → 5 y luego Cancelado.
- Los gráficos que no son de estado (por ejemplo, servicios por semana o comparación entre bases) usan **un solo color**, el primario `#084D9B`, o los tonos de la escala primaria si hay que distinguir las 3 bases.

## 5. Tipografía (tomada de la web de CITEC)

| Uso | Fuente | Pesos |
|---|---|---|
| Títulos, cifras grandes del dashboard, pantalla de inicio | **Poppins** | 600, 700 |
| Texto, tablas, formularios | **Inter** | 400, 500, 600 |

Ambas son libres (Google Fonts, licencia OFL) y se **alojan en el propio servidor**, sin cargarse desde Google. La web también usa el azul `#084D9B` como color principal y un azul más oscuro `#063B78` en elementos destacados, lo que coincide con esta paleta.

## 6. Decisiones importantes

1. **El ámbar de marca no se usa en datos.** El ámbar del logo (`#FCBB0F`) y el estado *Pendiente* (`#DEA805`) son parecidos. Para que no se confundan, el ámbar de marca solo aparece en elementos de identidad (logo, barra superior, indicador del menú activo) y **nunca** en tablas, insignias ni gráficos. En los datos, el ámbar siempre significa «Pendiente» o «Advertencia».
2. **El azul rey del texto del logo no se usa en la interfaz.**
3. **Botones:** un solo botón primario azul por pantalla; el resto, secundarios o de contorno. Los botones destructivos (anular) van en rojo y siempre piden confirmación.
4. **Modo oscuro: no se incluye en la Fase 1.** Los colores de estado no pasan la validación sobre un fondo oscuro. Si se pide más adelante, se define y valida una variante oscura aparte.
5. **Logo:** se usa el `.webp` de 512 px de la web (CITEC lo confirmó, ver I-10). Si aparece una versión vectorial, se reemplaza para los PDF impresos.
6. **El ámbar de «Pendiente» (`#E7A510`) es casi el de la marca.** La regla 1 se mantiene: en los datos, el ámbar significa «Pendiente».

## Fondos con color (REQ-070)

La interfaz ya no va sobre blanco puro. Se usan solo tonos de la paleta:

| Uso | Token | Valor |
|---|---|---|
| Marco de la aplicación (fondo de las pantallas) | `--canvas` = primary-100 | `#E2EEFE` |
| Cabecera superior | `--canvas-header` = primary-50 | `#F2F7FE` |
| Paneles, tarjetas, tablas y campos | `--card` / `--background` | `#FFFFFF` |
| Encabezados de tabla | primary-50 | `#F2F7FE` |
| Bordes de tarjeta | primary-200 | `#C5DDFE` |
| Indicadores del panel de inicio | primary-700 (blanco), primary-200, `--advertencia-fondo`, `--error-fondo`, `--exito-fondo` | — |

Sobre el marco, el texto secundario usa neutral-700 (`#51565C`) para mantener un contraste mayor a 4.5 : 1.
