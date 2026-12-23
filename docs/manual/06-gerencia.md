# 6. Gerencia

Gerencia ve **las tres bases** y tiene acceso a todo el sistema, con una excepción a propósito: **no valida** la valorización final. Esa firma es de Coordinación (**regla R4**), para separar a quien prepara de quien aprueba.

## 6.1 Panel de inicio

El **Inicio** resume el día: servicios registrados, programados de hoy, vencidos y por vencer, servicios por estado y las alertas más urgentes. Usa el selector para ver **Todas las bases** o una sola. Pulsa una alerta para abrir el servicio.

![Panel de inicio con todas las bases](img/02-inicio.png)

## 6.2 Reportes en Excel

Menú **Reportes**. Elige la **base** (o todas) y el **rango de fechas**; los filtros se aplican a los cuatro reportes:

| Reporte | Contenido | El rango filtra por |
|---|---|---|
| **Servicios** | Bolsa con estado, programación, culminación y montos de control | Fecha de asignación |
| **Valorizaciones** | Versiones con sus parámetros congelados y totales en USD | Fecha de creación de la versión |
| **Diferencias** | Δ1, Δ2 y Δ3 con su motivo y comentario | Fecha de registro de la diferencia |
| **Cumplimiento de valorización en plazo** | Por analista: culminados, valorizados a tiempo, fuera de plazo y % de cumplimiento (**R3**) | Fecha de culminación |

![Reportes](img/14-reportes.png)

## 6.3 Seguimiento de la operación

- **Programación (Gantt):** lo proyectado frente a lo real por base y cuadrilla, con los retrasos marcados ([3.5](03-analista-de-base.md#35-gantt-nota-diaria-y-requerimiento-de-materiales)).
- **Ficha del servicio:** historial completo (registro, programación, reprogramaciones con motivo, culminación) y su valorización por versiones.
- **Escalamientos:** los servicios con 3 reprogramaciones muestran **«Escalar a gerencia»**.

## 6.4 Administración

Gerencia puede, igual que Coordinación, mantener los **maestros y parámetros** ([capítulo 8](08-maestros-y-parametros.md)) y gestionar **usuarios, bitácora y notificaciones** ([capítulo 9](09-usuarios-bitacora-y-alertas.md)). Los cambios de parámetros (factor de rentabilidad, IGV, tolerancia, plazos) afectan solo a lo que se valorice **después**: lo ya valorizado conserva sus valores.
