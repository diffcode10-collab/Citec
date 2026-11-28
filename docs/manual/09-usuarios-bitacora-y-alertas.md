# 9. Usuarios, bitácora y alertas por correo

Estas pantallas son de **Gerencia y Coordinación**.

## 9.1 Usuarios

Menú **Usuarios**.

![Usuarios](img/22-usuarios.png)

### Crear un usuario

1. Pulsa **Nuevo usuario**.
2. Escribe el **usuario** de acceso (letras, números, punto, guion; por ejemplo `analista.sur`). No se puede cambiar después.
3. Escribe el **nombre** y el **correo**: el correo es a donde llegan las alertas.
4. Elige el **rol** y las **bases**. Gerencia, Coordinación y Administración ven todas las bases; a los demás roles asígnales sus bases (sin base no ven ningún servicio).
5. Escribe una **contraseña temporal** (mínimo 10 caracteres) y entrégala a la persona por un medio seguro.

### Otras acciones

- **Editar:** nombre, correo, rol y bases.
- **Restablecer contraseña** (ícono de llave): define una nueva contraseña temporal. Úsalo si alguien la olvidó o quedó bloqueado.
- **Inactivar** (con motivo): la persona ya no puede ingresar. Nadie puede inactivar su propio usuario. **Activar** lo revierte.

## 9.2 Bitácora

Menú **Bitácora**. Es el registro de **todo** lo que cambia en el sistema: quién, cuándo, sobre qué (servicio, valorización, adicional, usuario, maestro…), qué acción y con qué motivo. Es de **solo lectura**: nada se edita ni se borra.

![Bitácora](img/23-bitacora.png)

- Filtra por **entidad** y por **fechas**.
- **Detalle** muestra los valores **antes** y **después** del cambio.

Cada servicio tiene, además, su propio **historial** en la ficha (pestaña Resumen), con las fechas anteriores y los motivos de cada cambio.

## 9.3 Alertas por correo

El sistema envía correos automáticos a los **analistas de la base** y a **Coordinación** (y, en el plazo de 12 h, también a quien registró la culminación):

| Alerta | Cuándo se revisa | Qué avisa |
|---|---|---|
| **Plazo de 12 h** (R3) | Cada 10 minutos | Servicio culminado sin valorización enviada a validación dentro del plazo |
| **Adicionales pendientes** (R2) | Lunes a viernes, 08:00 | Adicionales que esperan la autorización del cliente hace más de 24 horas, agrupados por base |
| **Fecha límite** | Todos los días, 07:30 | Servicios que vencen dentro de los días de alerta (14, 7, 3 y 1 por defecto) o ya vencidos |
| **Reintentos** | Minutos 5 y 35 de cada hora | Vuelve a enviar los correos que fallaron |

Un mismo aviso no se repite.

### Pantalla de notificaciones

Menú **Notificaciones**.

![Notificaciones](img/24-notificaciones.png)

- **Procesos programados:** **Ejecutar ahora** corre una revisión en el momento, sin esperar su horario.
- **Enviar correo de prueba:** comprueba que el correo corporativo funcione.
- **Registro de envíos:** cada correo con su fecha, tipo, asunto, destinatarios, intentos y estado:

| Estado | Significado |
|---|---|
| Enviada | Salió correctamente |
| Pendiente | En cola |
| Error | Falló; se reintenta solo |
| Omitida | No se envió: sin destinatarios con correo, o el correo del servidor (SMTP) no está configurado |

> En las capturas de este manual los correos aparecen como **Omitida** porque el ambiente de demostración no tiene correo configurado.
