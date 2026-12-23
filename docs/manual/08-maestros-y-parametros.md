# 8. Maestros y parámetros

Los **maestros** son los datos base que usan los servicios y los cálculos. **Instalaciones** y **Cuadrillas y personal** los mantienen los roles de operación (Gerencia, Coordinación, Supervisor y Analista, en sus bases). Lo demás (actividades, materiales, catálogos, parámetros y tipo de cambio) es de **Gerencia y Coordinación**; los otros roles solo lo consultan.

Reglas comunes a todos los maestros:

- **Nada se borra:** se **inactiva** con un motivo (y se puede **activar** de nuevo). Lo inactivo deja de ofrecerse en los formularios, pero se conserva en el historial y en lo ya valorizado.
- Todo cambio queda en la **bitácora**.

## 8.1 Instalaciones y tanques

Menú **Instalaciones**. Cada instalación es un cliente de Solgas en una dirección, con su **N.° de instalación** (único), razón social, base, tipo, ubicación (dirección, distrito, ubigeo, coordenadas o enlace de Maps), zona de movilización, contacto y **tanques**.

![Instalaciones](img/15-instalaciones.png)

- **Nueva instalación:** completa los datos y la base.
- **Detalle:** muestra los tanques. Con **Agregar tanque** registras la **serie**, la **capacidad en galones**, el tipo (a nivel, elevado, soterrado) y el año de fabricación. La capacidad es la que decide qué partidas se sugieren (por ejemplo, pintado de 500 o de 1,000 gal).
- **Importar** (Gerencia y Coordinación): carga instalaciones y tanques desde un Excel. Descarga la plantilla, llénala y súbela; el sistema muestra el **resultado de la validación** fila por fila antes de guardar.

## 8.2 Cuadrillas y personal

Menú **Cuadrillas y personal**, con dos pestañas.

![Personal con su habilitación](img/16-cuadrillas.png)

- **Personas:** nombres, documento, teléfono, cargo (líder, técnico, ayudante, ingeniero de seguridad, conductor), base y las fechas de vencimiento de **SCTR**, **examen médico** e **inducción de Solgas**. Si alguna está vencida, la persona aparece como **No habilitado**.
- **Cuadrillas:** código, nombre, base, **líder**, placa de la unidad e integrantes (todos de la misma base). La base de una cuadrilla no se cambia.

## 8.3 Actividades y partidas (ayuda memoria)

Menú **Actividades y partidas** (Gerencia y Coordinación).

![Actividades principales](img/17-actividades.png)

- **Actividad principal:** código, nombre, **código de servicio** y **activo del acta** que se usan para armar el código de acta, y si usa la **serie del tanque** (rotación, cambio de válvulas, recertificación).
- **Ayuda memoria:** las **partidas sugeridas** de cada actividad. Para cada una indicas el rango de **capacidad (gal)** al que aplica, la **cantidad sugerida**, si se multiplica **por tanque** y si es **obligatoria**. Es lo que usa **Sugerir partidas** en la prevalorización.

> **Partidas y tarifas:** cada partida tiene su tarifa con **vigencia** (desde–hasta, con la adenda de referencia). Una tarifa nunca se sobrescribe: un cambio cierra la vigencia actual y abre otra, y lo ya valorizado conserva su tarifa. En esta versión, el alta de partidas y de tarifas (y la importación del tarifario desde Excel) todavía no tiene pantalla: la registra DIFFCODE a pedido de Coordinación.

## 8.4 Materiales

Menú **Materiales** (Gerencia y Coordinación). Código, descripción, unidad, familia y si es **facturable**. El precio se registra aparte con **Cambiar precio**: costo, moneda y **vigente desde**. El precio anterior no se pierde.

![Materiales con su precio vigente](img/18-materiales.png)

## 8.5 Catálogos

Menú **Catálogos** (Gerencia y Coordinación). Las listas de valores de los formularios: códigos de servicio y activos del acta, tipos de instalación y de tanque, cargos, familias de materiales, tipos de «otros», tipos de documento y los **motivos** (reprogramación, cancelación, reasignación, anulación, adicional, diferencia y observación). Elige el catálogo, y crea, edita o inactiva sus valores. El código de un valor en uso no se cambia.

![Catálogos](img/19-catalogos.png)

## 8.6 Parámetros

Menú **Parámetros** (Gerencia y Coordinación). Pulsa el lápiz para cambiar un valor.

![Parámetros](img/20-parametros.png)

| Parámetro | Por defecto | Para qué |
|---|---|---|
| Factor de rentabilidad | 1.3 | Precio de lo no contractual = costo × factor |
| IGV (%) | 18 | Total con IGV |
| Tolerancia entre preliminar y final (%) | 10 | Si se supera, el servicio queda «Para revisión» |
| Plazo para valorizar tras la culminación (horas) | 12 | Regla R3 |
| Días de anticipación de la alerta de fecha límite | 14, 7, 3, 1 | Alertas y correos de fecha límite |
| Servicios por cuadrilla por día | 2 | Aviso de capacidad al programar |
| Inicio y fin del horario contractual | 07:00 a 18:00 | Fuera de horario se marca «coordinado con el cliente» |
| Formato del número de cotización | `CTC-{BASE}-{AAAA}-{NNN}` | Número de la prevalorización cerrada |

La pestaña **Condiciones horarias** define los recargos sobre la mano de obra (por ejemplo, **nocturno +20 %**, **domingo o feriado +50 %**).

Un cambio de parámetro se aplica a lo que se valorice **desde ese momento**. Cada versión de valorización guarda los valores con los que se calculó.

## 8.7 Tipo de cambio

Menú **Tipo de cambio** (Gerencia y Coordinación). Soles por dólar, **compra** y **venta**, por día.

![Tipo de cambio](img/21-tipo-de-cambio.png)

- El sistema lo trae solo del **BCRP** de lunes a viernes a las 10:30 y a las 16:30 (hora de Lima). **Sincronizar con el BCRP** lo hace en el momento.
- **Registrar día** y **Corregir** permiten cargarlo a mano (por ejemplo, si el BCRP no respondió). Un registro manual no lo sobrescribe la sincronización.
- **Tipo de cambio vigente:** consulta el valor que se usaría para una fecha. Si ese día no tiene registro (fin de semana o feriado), se usa el último día anterior y se indica.
