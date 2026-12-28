# Pendientes, riesgos y preguntas para CITEC

## 1. Información pendiente de CITEC (cláusula 8.2)

| Información | Estado | Necesaria para |
|---|---|---|
| Escenarios por actividad validados por la Jefatura | Cinthia la prepara con los analistas (sin fecha) | R1 (mínimo) y R2 (validado) |
| Catálogo completo de materiales por familia, con precio y si es facturable | Pendiente | R1 y R2 |
| Mano de obra, equipos y tiempo estándar por partida (para costo y margen) | Pendiente | R1 (rentabilidad) |
| Maestro de instalaciones con tanques (exportación de ManttOne) | Pendiente | R1 |
| Cuadrillas, líderes y personal por base | Pendiente | R1 (Gantt) |
| Usuarios y roles | Pendiente | R1 |
| Catálogo de «Otros» y proveedores (grúa, embalaje, traslado…) | Pendiente | R1 |
| Ejemplos reales: una prevalorización, una final con adicionales y una aprobada por Solgas | Parcial (ACTIVIDADES CITEC.xlsx tiene 77 actas) | Pruebas |
| Correo corporativo (SMTP) y subdominio | Subdominio listo (20/12/2026: `soft.citecservices.com`); falta la cuenta de correo, que Gerencia registra en Notificaciones → Servidor de correo (REQ-110) | Infraestructura (semana 1) |
| Cuenta de Hostinger (VPS) a nombre de CITEC | Pendiente | Infraestructura (semana 1) |
| Correo de contacto de CITEC (cláusula 20 en blanco) y N.° de la orden de servicio | Pendiente | Contrato |
| Logo e identidad visual de CITEC | Pendiente | Pantalla de inicio |

## 2. Preguntas abiertas

1. **Escenario:** ¿es una variante de alcance (E1, E2, E3 del Informe) o una condición horaria (normal, nocturno, domingo; Excel y video)? Propuesta: modelar los dos.
2. **Código de acta:** ¿lo entrega Solgas o lo arma CITEC con la regla del Excel? ¿Qué significan MCP/MCE, RCT/RCI y MRE?
3. **N.° de cotización:** confirmar el formato `CTC-CT1-AAAA-NNN`. ¿El correlativo es anual? ¿Es uno global o uno por base?
4. **Recargos** (nocturno +20 %, domingo o feriado +50 %): ¿aplican solo a la mano de obra? ¿Los contempla el contrato con Solgas (por ejemplo, la partida «trabajos en domingos y feriados (50 %)»)?
5. **Factor de rentabilidad** para lo no contractual: ¿cuál es el valor por defecto? ¿Es uno global o uno por tipo?
6. **Tarifario CTC-CT1-2026-466** (213 ítems, con horas-hombre): ¿está incorporado al contrato por adenda?
7. **Tipo de cambio:** ¿BCRP o SUNAT? ¿Compra, venta o promedio?
8. **Requisitos de homologación** por instalación: ¿hay una lista fija de documentos o es texto libre?
9. **Fuente del tipo de instalación** (DC, SI, CA): ¿viene en la exportación de ManttOne?
10. **Pantalla de inicio:** ¿solo marca o también indicadores?

## 3. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| **Expectativa de plazo:** Gerencia entendió «usarlo el otro miércoles» | Insatisfacción temprana | Prototipo el 01/12 y R1 piloto el 10/12, acordados por escrito en la reunión de validación |
| **Alcance de la Fase 2 dentro de la Fase 1:** Gantt con cuadrillas, WhatsApp y requerimiento de materiales | Trabajo no pagado y retraso | Adenda (opción A) o intercambio documentado (opción B). Ver [02](02-alcance-y-alineamiento-contractual.md) |
| **Retraso en la información de CITEC** | Retraso de R1 y R2 | Registrar las fechas por correo. Cláusula 4.3: el plazo se extiende |
| **Ambigüedad del «escenario»** | Rehacer el modelo y el cálculo | Resolver en la sesión de detalle de la semana 1 |
| **Pedidos de otras áreas** (ISO 17020, certificados, cotizaciones) durante la Fase 1 | Dispersión | Registrarlos como una nueva propuesta, fuera de este contrato |
| **Diciembre con 4 feriados o no laborables** y fiestas | Menos capacidad | Ya descontados. Las revisiones caen en días hábiles |
| **Datos confidenciales** (Solgas, tarifas, clientes) | Incumplir las cláusulas 13 y 14 | El repositorio solo lleva código y `.md` sin datos. Los documentos fuente quedan fuera de git |
