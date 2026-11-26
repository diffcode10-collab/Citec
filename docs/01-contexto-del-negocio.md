# Contexto del negocio

## Las partes

- **CITEC SERVICES PERU S.A.C.:** presta servicios de mantenimiento e inspección de instalaciones de GLP para clientes B2B de **Solgas**, bajo el **Contrato N.° 351** (Servicio de Mantenimiento B2B Lima, Sur y Nor Oriente, vigente del 01/08/2025 al 31/07/2028, a precios unitarios en USD sin IGV).
- **DIFFCODE S.A.C.:** desarrolla el sistema bajo el contrato **DC-CONT-2026-CITEC-01** (Fase 1).
- **Contrapartes de CITEC:**
  - Fernando Romero (Gerencia): valida los hitos.
  - Cinthia Cadenillas (Coordinación de Operaciones de Mantenimiento e Inspecciones): usuario líder y contraparte con poder de decisión.
  - Jefatura de Mantenimiento: valida los escenarios.
  - Supervisor general (Marcos).
  - Analistas por base, practicante (Lima), almacén y Administración.
- **Líder del proyecto por DIFFCODE:** David Morillo.

## Cómo funciona hoy (AS IS)

1. Solgas asigna los servicios (ManttOne, correo o Excel) con su OT y N.° de instalación.
2. El analista de cada base (Norte, Lima, Sur) los registra en el **Planificador de Servicios por Bases** (Excel): 511 servicios, carga por cuadrilla, semáforo, kits y acta de liquidación.
3. Contacta al usuario de la instalación y cumple los requisitos documentarios de acceso (homologación), luego programa la semana y el día por cuadrilla.
4. Las cuadrillas ejecutan. El supervisor general registra lo realizado y los adicionales.
5. Al final se arma la valorización **a mano, sin versiones**. Los adicionales y los servicios fuera de contrato (grúa, embalaje, traslado) no quedan sustentados ni autorizados de forma trazable.
6. Los analistas cargan las fotos, el informe y el acta en ManttOne. El ingeniero de Solgas de la base aprueba. Después vienen la conformidad, la HES y la factura.

**Problema central:** el valor económico del servicio no se conoce hasta el final. No se sabe si es rentable antes de programarlo, y las diferencias entre lo estimado, lo final, lo presentado y lo aprobado no quedan explicadas.

## Hacia dónde va (TO BE)

Un sistema web que controle cada servicio **desde la asignación hasta el cobro**, con control económico en tres momentos:

1. **Antes de ejecutar:** prevalorización PRELIMINAR. Sin ella no se programa.
2. **Durante la ejecución:** adicionales con sustento y autorización.
3. **Al cerrar:** valorización FINAL validada por Coordinación, con diferencias justificadas.

Macroflujo: Origen → Prevalorización → Programación y materiales → Ejecución → Valorización final → Cierre y cobro.

## Fases (hoja de ruta del Informe Rev. 4)

| Fase | Contenido | ¿En el contrato actual? |
|---|---|---|
| **1** | Maestros, asignación, prevalorización PRELIMINAR + Otros, realizadas y adicionales, valorización FINAL, diferencias, usuarios y permisos, bitácora, reportes y alertas, sugerencia de partidas | **Sí** (M1–M7, HU 1–9) |
| 2 | Bolsa de servicios, programación semanal y diaria (FO-OP-07 y FO-OP-08), capacidad, semáforo, reprogramación, escalamiento, contacto con el usuario, requisitos de acceso, requerimiento de materiales, migración del planificador, IA | No |
| 3 | App móvil del líder de cuadrilla, evidencias con GPS, cierre documentario, ficha por instalación, IA | No |
| 4 | Conformidad, HES, presentado y aprobado, facturación, dashboard, IA | No |

> **Importante:** el gerente pidió priorizar el **«Proyecto Operaciones CITEC»** (seguimiento y programación con Gantt por base). Ese contenido corresponde, en su mayor parte, a la **Fase 2**. Ver [02-alcance-y-alineamiento-contractual.md](02-alcance-y-alineamiento-contractual.md).

## Fuentes recibidas (no versionadas, confidenciales)

| Archivo | Contenido |
|---|---|
| `CONTRATO_FASE1_CITEC_DIFFCODE_CON_ANEXOS.pdf` | Contrato DIFFCODE–CITEC, la propuesta (Anexo 1), el Gantt (Anexo 2) y el acta (Anexo 3) |
| `CRONOGRAMA_GANTT_FASE1_CITEC_DIFFCODE.xlsx` | Gantt de la Fase 1 (inicio el 25/11/2026), reuniones y feriados |
| `informacioncitec/CONTRA_1 (1).PDF` | Contrato N.° 351 Solgas–CITEC con sus anexos 1 a 7 (tarifas en el Anexo 2, penalidades en el Anexo 4) |
| `informacioncitec/Informe_..._Rev4.docx` | Especificación funcional (Informe Rev. 4) |
| `informacioncitec/Partidas_Listado Mantenimiento revisado.xlsx` | Partidas de mantenimiento con tarifa y cantidad anual, más el listado de «Proyectos» |
| `informacioncitec/AUDIO 1–8.ogg` | Notas de voz de Cinthia con aclaraciones |
| `PROYECTO OPERACIONES CITEC/…/PROYECTO OPERACIONES CITEC.xlsx` | **Nueva prioridad:** ficha de control operativo, módulos Operaciones y Recursos, paneles de control, mockup del Gantt de seguimiento y nota diaria |
| `PROYECTO OPERACIONES CITEC/…/ACTIVIDADES CITEC.xlsx` | 77 actas reales valorizadas (1,085 líneas) por actividad y capacidad |
| `video de la primera reunion/citec.mp4` | Reunión con el gerente (36 min) |
