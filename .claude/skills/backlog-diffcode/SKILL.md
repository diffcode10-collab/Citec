---
name: backlog-diffcode
description: Escribe o actualiza el backlog del proyecto «SISTEMA DE CONTROL ECONÓMICO DE SERVICIOS — FASE 1» en .diffcode/backlog.json, el archivo que el Portal DIFFCODE lee para crear los requerimientos y las tareas del tablero. Úsalo cuando pidan generar, ampliar, ordenar o corregir el backlog o los requerimientos.
---

# Backlog del proyecto para el Portal DIFFCODE

El portal lee `.diffcode/backlog.json` cada vez que se hace push a la rama principal y convierte cada requerimiento en una
tarea del tablero del proyecto. El resultado aparece como un check «diffcode/backlog» en el commit.

## Formato (JSON, sin comentarios)

```json
{
  "version": 1,
  "requerimientos": [
    {
      "codigo": "REQ-001",
      "nombre": "Inicio de sesión con correo",
      "descripcion": "Qué hay que construir y para qué.",
      "prioridad": "alta",
      "categoria": "backend",
      "modulo": "Autenticación",
      "criterios_aceptacion": ["Bloquea la cuenta tras 5 intentos", "Envía el correo de recuperación"],
      "responsable": "usuario-de-github",
      "inicio": "2026-12-01",
      "fin": "2026-12-05",
      "estado": "pendiente"
    }
  ]
}
```

| Campo | Obligatorio | Reglas |
| --- | --- | --- |
| `codigo` | sí | Forma `PREFIJO-número` (`REQ-001`, `HU-12`). Único. **Nunca** `T-…` (son del portal). **No cambies el código de un requerimiento existente**: es su identidad |
| `nombre` | sí | 3 a 200 caracteres |
| `descripcion` | no | Hasta 4000 caracteres |
| `prioridad` | no | `alta`, `media` (por defecto) o `baja` |
| `categoria` | no | `frontend`, `backend`, `diseño`, `infraestructura` u `otro` |
| `modulo` | no | Agrupa los requerimientos en el portal (hasta 80 caracteres) |
| `criterios_aceptacion` | no | Lista de frases verificables (hasta 30) |
| `responsable` | no | Usuario de GitHub de alguien del equipo del proyecto: nadie del equipo registró su usuario de GitHub todavía |
| `inicio`, `fin` | no | `AAAA-MM-DD`; fin no puede ser anterior a inicio |
| `estado` | no | Solo al crear: `pendiente` (por defecto), `en_progreso`, `en_revision` o `hecho` |

Máximo 500 requerimientos. Campos desconocidos = el archivo se rechaza.

## Reglas al editar

1. Lee primero el archivo actual y **conserva los códigos** existentes. Códigos ya usados en el portal: ninguno todavía.
2. Para un requerimiento nuevo, usa el siguiente número libre del mismo prefijo.
3. El estado, las fechas y el responsable solo se usan al **crear** la tarea; después los maneja el tablero del
   portal y GitHub (ramas y PR). No intentes «avanzar» tareas desde este archivo.
4. Si quitas un requerimiento del archivo, el portal **no lo borra**: lo marca «fuera del backlog» para que el
   equipo decida.
5. **Nunca** pongas contraseñas, tokens, llaves ni datos personales: el archivo se rechaza y además queda en el
   historial del repositorio.
6. Escribe en español, con nombres cortos y criterios verificables.
7. Valida que el JSON sea correcto antes de hacer commit.

Para trabajar una tarea, la rama lleva su código: `feat/REQ-001-inicio-de-sesion`; el título del PR también
(«REQ-001: inicio de sesión»). Así el tablero avanza solo.
