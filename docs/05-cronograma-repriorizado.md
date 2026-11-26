# Cronograma repriorizado (Rev. 2)

Archivo de trabajo local, no versionado: `CRONOGRAMA_GANTT_FASE1_CITEC_DIFFCODE_Rev2_repriorizado.xlsx`. Es una copia del Gantt original con el mismo formato y las mismas fórmulas (días hábiles y feriados) y las filas de desarrollo reordenadas.

- **Inicio:** miércoles 25/11/2026.
- **Fin:** miércoles 20/01/2027.
- **Plazo:** 7 semanas (35 días hábiles). Feriados descontados: 8 y 9/12, 24 y 25/12, 31/12 y 1/1.

## Qué cambió

**Antes:** se construía módulo por módulo (M1 → M2 → M6 → M3 → M4 → M5 → M7) y Gerencia veía algo usable recién en la semana 6.

**Ahora:** hay tres versiones incrementales. La primera es la nueva prioridad, **«Operaciones»**: asignación, prevalorización y Gantt de seguimiento.

| N.° | Actividad | Inicio | Fin |
|---|---|---|---|
| **Semana 1: detalle y arquitectura** | | | |
| 1.1 | Reunión de inicio | 25/11 | 25/11 |
| 1.2 | Revisión de la información | 25/11 | 27/11 |
| 1.3 | **Propuesta de flujo «Operaciones» (vie 27/11)** y sesiones de detalle | 27/11 | 01/12 |
| 1.4 | Arquitectura, modelo de datos e infraestructura | 25/11 | 01/12 |
| 1.5 | **Prototipo de Operaciones:** ficha de prevalorización, Gantt por base y nota diaria | 27/11 | 01/12 |
| 1.6 | ◆ Validación del prototipo, del orden de entregas y del alcance | 01/12 | 01/12 |
| C.1 | Información de CITEC (escenarios, materiales, instalaciones, usuarios, «Otros») | 25/11 | 10/12 |
| **R1 «Operaciones» (semana 2)** | | | |
| 2.1 | Usuarios y roles básicos; instalaciones y tanques, cuadrillas y personal, actividades, partidas y materiales | 02/12 | 04/12 |
| 2.2 | Asignaciones, códigos de acta, fechas y reprogramación con motivo (M2) | 03/12 | 07/12 |
| 2.3 | Prevalorización: ficha completa, grúa con rentabilidad, «Otros», PDF y Excel (M3) | 03/12 | 10/12 |
| 2.4 | Gantt de seguimiento por base, semáforo de fecha límite, personal por cuadrilla y nota de WhatsApp | 04/12 | 10/12 |
| 2.8 | ◆ **Entrega de R1 para uso piloto** con Fernando y Cinthia | 10/12 | 10/12 |
| **R2 «Ejecución y valorización final» (semanas 3 y 4)** | | | |
| 2.5 | Realizadas y adicionales (M4) y lista de requerimiento de materiales | 14/12 | 18/12 |
| 2.6 | Valorización final, versiones, Δ1–Δ3 y tolerancia (M5); tipo de cambio diario | 17/12 | 28/12 |
| 2.9 | ◆ Revisión: avance de R2 y retroalimentación del piloto | 17/12 | 17/12 |
| 2.10 | ◆ Entrega de R2 | 28/12 | 28/12 |
| **R3 «Control y reportes» (semana 5)** | | | |
| 2.7 | Reportes y alertas por correo, permisos por base, bitácora, sugerencia de partidas, Gantt proyectado vs. real (M6, M7) | 28/12 | 06/01 |
| 2.11 | ◆ Entrega de R3: sistema completo | 06/01 | 06/01 |
| **Semana 6: pruebas con usuarios** | 07/01 | 13/01 |
| **Semana 7: producción y capacitación** | 14/01 | 20/01 |
| P.1 / P.2 / P.3 | Hitos de pago | 25/11 · 07/01 · 20/01 | |

Las fechas exactas las calcula el Excel. Si la fecha de inicio cambia, todo se recalcula.

## Supuestos

- Se trabaja en paralelo: backend y frontend, más un tercer perfil para la infraestructura y los maestros. Es lo que se ofreció en la reunión.
- Para R1 basta con un **maestro mínimo**: las partidas del contrato y la «ayuda memoria» de ACTIVIDADES CITEC. El catálogo validado de escenarios y materiales que prepara Cinthia se incorpora en R2.
- Las funciones de la Fase 2 incluidas en R1 (filas 2.4 y parte de 2.5) **dependen del acuerdo escrito** descrito en [02-alcance-y-alineamiento-contractual.md](02-alcance-y-alineamiento-contractual.md). Sin ese acuerdo, R1 sale con un Gantt de solo fechas y estados, sin cuadrillas ni WhatsApp.
- Los hitos de pago no cambian.
