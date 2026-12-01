# Alcance y alineamiento contractual

Contrato **DC-CONT-2026-CITEC-01**: Fase 1, 7 semanas (35 días hábiles), S/ 12,780 + IGV a suma alzada, en tres hitos (50 % / 30 % / 20 %).

## 1. Qué cubre el contrato (cláusula 2)

Módulos M1–M7 = historias de usuario 1 a 9 del Informe Rev. 4:

| Módulo | Contenido |
|---|---|
| M1 | Maestros y configuración: actividades y escenarios, 96 partidas con vigencia, catálogo de materiales por familia, movilización por zona, tipo de cambio diario, instalaciones y tanques, catálogos, carga desde Excel |
| M2 | Registro de asignaciones y fechas: OT + instalación únicas, fecha límite, inicio y fin ajustables con motivo (reprogramar, cancelar, reasignar), listado de «listos para programar» |
| M3 | Prevalorización PRELIMINAR: cascada actividad → escenario → partidas, cantidades según los tanques, cálculo de ingreso, costo y margen en USD y PEN, bloque «Otros» (grúa…), v1 de solo lectura, PDF y Excel |
| M4 | Realizadas y adicionales: culminación (inicia el reloj de 12 h), partidas realizadas, adicionales con sustento y flujo de autorización |
| M5 | Valorización final: versiones, estados, tolerancia del 10 %, montos presentado y aprobado, Δ1–Δ3, comparación de versiones |
| M6 | Usuarios, roles (matriz de permisos) y bitácora (sin borrado físico) |
| M7 | Reportes en Excel, alertas por correo y sugerencia de partidas por reglas |

Además: la infraestructura en un VPS a nombre de CITEC (se usará Hostinger; Contabo era solo la referencia), el código en un repositorio con acceso de CITEC, el respaldo de la base de datos, la documentación técnica, el manual en PDF, 2 sesiones de capacitación por grupo, 2 rondas de ajustes en las pruebas con usuarios y 60 días de garantía.

**Excluido (cláusulas 2.3 y 3.3):** todo lo de las Fases 2 a 4, aunque el Informe Rev. 4 lo describa. La IA de pago, WhatsApp Business, ManttOne y SUNAT.

## 2. La nueva prioridad del gerente frente al contrato

Esta matriz cruza lo pedido en la reunión y en el Excel «PROYECTO OPERACIONES CITEC» con el contrato.

| Lo que pidió Gerencia | ¿En el contrato? | Comentario |
|---|---|---|
| N.° instalación → alcance → códigos de acta → subpartidas | **Sí** (M1, M2, M3) | La cascada actividad → escenario → partidas ya está en el contrato. Hay que agregar el **código de acta** como dato del servicio (está en las reglas del Excel). |
| Ficha de prevalorización (suministros, MO directa e indirecta, facilidades, servicios, grúa, otros) | **Sí** (M3) | Es el núcleo del contrato. Hay que ajustar el formato a la ficha del Excel. |
| Monto propuesto por el supervisor de Solgas vs. costo y rentabilidad de la grúa | **Sí** (M3, «Otros») | Es un campo adicional dentro del bloque «Otros». |
| N.° de cotización correlativo de CITEC | **Sí**, ajuste menor | Es un campo y un correlativo en M3. |
| Recargo por escenario horario (nocturno +20 %, domingo o feriado +50 %) | **Sí**, ajuste menor | Es un parámetro del cálculo. |
| Tipo de cambio diario | **Sí** (M1) | — |
| Fechas de asignación, inicio, fin y límite, ajustables por Coordinación con motivo | **Sí** (M2) | — |
| Alerta de fecha límite y de acta pendiente | **Parcial** | Las alertas de M7 cubren las 12 h, los adicionales y los «Otros». Las de fecha límite y acta pendiente son de la Fase 2 o 3. Son baratas si se reutiliza el motor de alertas. |
| **Gantt de seguimiento por base** con estado y semáforo | **Parcial / Fase 2** | El contrato tiene las fechas (M2), pero la vista Gantt, el semáforo y el tablero semanal son de la Fase 2. |
| **Cuadrillas y personal** (clic en la cuadrilla → técnico y ayudante) | **No (Fase 2)** | Requiere los maestros de cuadrillas y personal, y la asignación servicio → cuadrilla. |
| Proyectado vs. real superpuestos | **No (Fase 2 o 3)** | — |
| **Nota diaria para WhatsApp** (copiar y pegar) | **No (Fase 2)** | Es barata: plantilla de texto y botón de copiar, sin la API. |
| **Lista de requerimiento de materiales** desde los suministros | **No (Fase 2)** | Es una lista o exportación simple, no la gestión de almacén. |
| Pantalla de inicio con el logo | Sí (UI) | — |
| Integración de otras áreas (ISO 17020, certificados, cotizaciones comerciales) | **No** | Es una **nueva oportunidad**: hay que hacer una propuesta aparte. |
| Migración del historial (511 servicios) | **No se requiere** | Gerencia dijo «no quiero data histórica». El contrato tampoco la incluía. |

> **Actualización 26/11/2026:** CITEC y DIFFCODE **acordaron incluir** en las entregas de la Fase 1 las funciones de la Fase 2 de la tabla anterior: Gantt por base con cuadrillas y personal, proyectado vs. real, nota de WhatsApp y requerimiento de materiales. Falta dejarlo por escrito (cláusula 19.4). Ver [09-consultas-para-citec.md](09-consultas-para-citec.md), D1.

## 3. Recomendación para alinear sin perder margen

1. **Reordenar sin cambiar el alcance:** en las semanas 2 y 3 se entrega primero lo que Gerencia necesita y ya está en el contrato (M1 mínimo, M2, M3 y lo básico de M6), como **R1 «Operaciones»** para uso piloto. Ver [05-cronograma-repriorizado.md](05-cronograma-repriorizado.md).
2. **Funciones de la Fase 2 en R1** (Gantt por base con cuadrillas y personal, nota de WhatsApp, lista de requerimiento): **no se pueden incluir sin un acuerdo escrito** (cláusulas 12 y 19.4). Hay dos opciones para el OK:
   - **A. Adenda con costo y plazo:** se cotiza el «paquete Operaciones lite» como cambio de alcance.
   - **B. Intercambio sin costo:** se incluye el paquete lite y, a cambio, pasan a la Fase 2 partes de menor valor inmediato para Gerencia, como la **sugerencia de partidas** de M7 y algunos reportes. En ambos casos queda **firmado en una adenda**.
3. **Gestionar la expectativa de «usarlo el otro miércoles»:** se ofrece un **prototipo navegable** el 01/12 y la **R1 piloto** el 10/12, ya que el 8 y el 9 de diciembre son feriados. Debe confirmarse por escrito en la reunión de validación del prototipo.
4. **Usar R1 en producción antes del Hito 2:** conviene (adopción temprana, retroalimentación real), pero hay que dejar claro que el Hito 2 sigue siendo el «sistema completo en ambiente de pruebas» y que los datos cargados en el piloto **se conservan**.
5. **Dependencias de CITEC (cláusula 8.2):** el catálogo de escenarios y materiales lo está preparando Cinthia con los analistas, sin fecha confirmada. Un retraso **extiende el plazo** (cláusula 4.3). Hay que registrarlo por correo.
