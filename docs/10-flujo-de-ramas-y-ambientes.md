# Flujo de ramas y ambientes

Tres ramas permanentes, cada una con su ambiente:

| Rama | Ambiente | Quién la usa | Dónde corre |
|---|---|---|---|
| `dev` | **Desarrollo** | Equipo DIFFCODE | Máquinas locales (Docker Compose). Opcional: un ambiente dev en el VPS si hace falta mostrar algo interno |
| `test` | **Pruebas / validación del cliente** | CITEC (Fernando, Cinthia, analistas) | VPS Hostinger: `test.<subdominio>` con base `citec_test` |
| `main` | **Producción** | Usuarios reales de CITEC | VPS Hostinger: `<subdominio>` con base `citec_prod` |

## Ciclo de una entrega

```
feat/REQ-xxx ──PR──► dev ──(entrega R1/R2/R3 o ajuste)──► test ──(CITEC valida)──► main
   desarrollo        integración            el cliente prueba               producción
```

1. **Desarrollo:** cada tarea del backlog sale de `dev` en una rama `feat/<CODIGO>-<descripcion>` (o `fix/<CODIGO>-...`), con el código de la tarea del backlog (ver `CLAUDE.md`, «Portal DIFFCODE») y vuelve a `dev` por pull request, con revisión y pruebas en verde.
2. **Entrega a pruebas:** cuando una versión (R1, R2, R3) o un paquete de ajustes está listo, se abre un PR `dev → test`. Al hacer merge, GitHub Actions despliega en el ambiente de pruebas y se avisa a CITEC.
3. **Validación:** CITEC prueba con servicios reales (contrato, cláusula 10: 5 días hábiles para observar). Las observaciones vuelven como tareas a `dev`.
4. **Paso a producción:** con la conformidad de CITEC (acta o correo), se abre un PR `test → main`. Al hacer merge se despliega a producción y se crea un tag `vX.Y.Z`.
5. **Correcciones urgentes en producción:** rama `hotfix/...` desde `main`. Se hace merge a `main` y luego se baja a `test` y `dev` para no perderla.

## Reglas

- **No se hace commit directo** en `test` ni en `main`, solo por PR. El repositorio es privado en una cuenta gratuita, donde GitHub no permite proteger ramas, así que la regla se cumple **por convención** más un hook local (ver abajo).
- `main` siempre refleja lo que está en producción. `test`, lo que CITEC está validando.
- Migraciones de base de datos (Prisma): se aplican en el orden dev → test → main, nunca a mano en producción.
- Datos: `citec_test` puede llevar datos de prueba. `citec_prod` solo datos reales; nunca se copian datos de producción a dev.
- Secretos (`.env`) por ambiente, nunca en el repositorio. Se guardan en GitHub Actions (environments `test` y `produccion`). Despliegue y respaldos: [14-despliegue-y-respaldos.md](14-despliegue-y-respaldos.md).
- **Limpieza de ramas:** una rama de trabajo vive mientras se usa. Cuando su contenido ya está en `test`, se borra en GitHub y en local; solo quedan `dev`, `test` y `main`. Antes de borrarla se comprueba que esté incluida en `test` (`git branch -r --no-merged origin/test`) y que nadie la tenga en uso.
- Versionado: `vMAJOR.MINOR.PATCH`. R1 = `v0.1.0`, R2 = `v0.2.0`, R3 = `v0.3.0`, puesta en producción de la Fase 1 = `v1.0.0`.

## Hook que bloquea el push directo a `main` y `test`

El repositorio trae el hook `.githooks/pre-push`, que rechaza en tu máquina cualquier `git push` hacia `main` o `test`. Los merges de PR se hacen en GitHub, así que el flujo normal no se ve afectado.

**Cada integrante lo activa una vez por clon:**

```powershell
git config core.hooksPath .githooks
```

- **Probarlo:** `git push --dry-run origin dev:test` debe mostrar «Push directo a 'test' bloqueado».
- **Emergencia acordada con el equipo** (por ejemplo, un hotfix sin GitHub disponible): `ALLOW_PROTECTED_PUSH=1 git push ...` en Git Bash. Debe quedar avisado en el grupo.
- Es una protección local: evita errores, no reemplaza la disciplina de usar PR.

## Relación con el contrato

- **Hito 2** (sistema completo en ambiente de pruebas) = el merge de R3 a `test`.
- **Hito 3** (producción y conformidad) = el merge a `main` con la etiqueta `v1.0.0` y el acta firmada.
- El piloto de R1 que pidió Gerencia se hace en `test` o, si CITEC lo pide, en `main` con datos reales.
