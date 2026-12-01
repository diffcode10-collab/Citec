# 5. Coordinación

Coordinación de Operaciones es el **usuario líder**: ve las tres bases, administra los maestros y es **el único rol que valida la valorización final** (**regla R4**). También puede hacer todo lo del analista ([capítulo 3](03-analista-de-base.md)).

## 5.1 Validar u observar la valorización final

1. Revisa las **alertas** de **Inicio** y busca en **Servicios** los servicios con la valorización **Por validar** (también te llega un aviso si se pasó el plazo de 12 horas).
2. Abre la ficha y la pestaña **Valorización**. Revisa:
   - el **resumen de control** (preliminar, final, presentado y aprobado);
   - la **comparación** entre la preliminar y la versión por validar: qué líneas se agregaron (adicionales, ajustes), cuáles se quitaron o cambiaron, y cómo variaron ingreso, costo y margen;
   - los **documentos de sustento** y los **adicionales** en la pestaña **Ejecución**.

![Valorización por validar, vista por Coordinación](img/25-por-validar.png)

3. Elige:
   - **Validar** → la versión pasa a **Final** y fija el **monto final** del servicio. Si el final difiere del preliminar (**Δ1**), elige el **motivo** y escribe el **comentario** (**R5**). Pulsa **Validar como FINAL**.
   - **Observar** → la versión vuelve al equipo como **Observada**, con tu **comentario** (obligatorio). El equipo la corrige y la reenvía.

![Validar: si hay diferencia, motivo y comentario son obligatorios](img/26-dialogo-validar.png)

![Valorización observada: el equipo ve el comentario de Coordinación](img/27-observada.png)

Si la diferencia entre preliminar y final supera la **tolerancia** (10 % por defecto), el servicio queda marcado **«Para revisión»**.

## 5.2 Montos presentado y aprobado

Con la valorización **Final**, registra en la pestaña **Valorización**:

- **Monto presentado** al cliente (USD sin IGV). Si difiere del final (**Δ2**), motivo y comentario.
- **Monto aprobado** por el cliente. Si difiere del presentado (**Δ3**), motivo y comentario.

Las tres diferencias quedan en la sección **Diferencias** de la ficha, con su motivo y comentario, y en el reporte **Diferencias**.

## 5.3 Programación y seguimiento de las tres bases

- **Inicio:** elige **Todas las bases** o una base.
- **Programación (Gantt)** y **Nota diaria**: cambia de base con el selector.
- **Programar un servicio por primera vez:** en esta versión no tiene pantalla (ver el [índice](README.md#notas-de-esta-versión-ambiente-de-pruebas)); coordina con DIFFCODE su registro mientras se habilita.

## 5.4 Administración del sistema

Coordinación también:

- mantiene los **maestros** (instalaciones, cuadrillas y personal, actividades y ayuda memoria, materiales, catálogos), los **parámetros** y el **tipo de cambio** ([capítulo 8](08-maestros-y-parametros.md));
- crea **usuarios**, asigna roles y bases, restablece contraseñas, revisa la **bitácora** y las **notificaciones** por correo ([capítulo 9](09-usuarios-bitacora-y-alertas.md)).
