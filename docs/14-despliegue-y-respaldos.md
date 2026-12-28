# Despliegue y respaldos (REQ-037, REQ-038)

Pruebas y producción corren en el mismo VPS de Hostinger (2 vCPU, 8 GB, 100 GB NVMe) con Docker Compose. El flujo de ramas está en [10-flujo-de-ramas-y-ambientes.md](10-flujo-de-ramas-y-ambientes.md): merge a `test` despliega pruebas y merge a `main` despliega producción.

## Piezas

| Archivo | Qué hace |
|---|---|
| `apps/api/Dockerfile` | Imagen de la API: compila `@citec/shared` y la API, deja solo dependencias de producción, Chromium headless para los PDF, usuario `node` (no root). Al arrancar aplica `prisma migrate deploy` (`infra/docker/api-entrypoint.sh`). Healthcheck a `/api/health` |
| `apps/web/Dockerfile` | Imagen de la web: compila con Vite y sirve el estático con un Caddy interno (puerto 8080, fallback a `index.html`) |
| `infra/docker-compose.prod.yml` | `caddy` (80/443), `postgres` (16, sin puertos publicados), `api-prod`, `api-test`, `web-prod`, `web-test`, con límites de memoria |
| `infra/Caddyfile` | HTTPS automático para `DOMINIO_PROD` y `DOMINIO_TEST`; `/api/*` a la API del ambiente, el resto a su web; HSTS, nosniff, `frame-ancestors`, referrer-policy y compresión |
| `infra/postgres/init/10-bases-citec.sh` | En el primer arranque crea `citec_prod` y `citec_test`, cada una con su usuario |
| `infra/env.prod.example` | Plantilla del `.env` del VPS (se llama así porque `.gitignore` excluye `.env.*`) |
| `infra/scripts/respaldo.sh`, `restaurar.sh` | Respaldo diario y restauración |
| `.github/workflows/deploy-test.yml`, `deploy-prod.yml` | Despliegue; los pasos están en `deploy-comun.yml` |

Memoria máxima por contenedor: postgres 2 GB, api-prod 1,5 GB, api-test 1 GB, caddy 256 MB y cada web 64 MB. Quedan unos 3 GB para el sistema, los respaldos y los picos de Chromium.

## 1. Preparar el VPS (una vez)

Con Ubuntu 24.04 LTS y acceso root (cuenta de Hostinger a nombre de CITEC):

```bash
# Actualizaciones y Docker (repositorio oficial)
apt update && apt -y upgrade
curl -fsSL https://get.docker.com | sh

# Usuario de despliegue, sin contraseña, con acceso a Docker
adduser --disabled-password --gecos "" despliegue
usermod -aG docker despliegue
install -d -o despliegue -g despliegue -m 750 /opt/citec
install -d -o despliegue -g despliegue -m 700 /var/backups/citec

# Firewall: solo SSH, HTTP y HTTPS
ufw default deny incoming
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw enable
```

Docker publica puertos saltándose `ufw`; por eso en el compose **solo** `caddy` publica puertos. PostgreSQL no se expone.

Endurecer SSH en `/etc/ssh/sshd_config`: `PasswordAuthentication no` y `PermitRootLogin prohibit-password`; luego `systemctl restart ssh`. Activar también el firewall del panel de Hostinger con las mismas reglas.

### Clave SSH para GitHub Actions

En tu máquina (no en el VPS):

```bash
ssh-keygen -t ed25519 -C "github-actions-citec" -f citec_despliegue -N ""
```

- Copia `citec_despliegue.pub` a `/home/despliegue/.ssh/authorized_keys` en el VPS (permisos `700` la carpeta y `600` el archivo).
- El contenido de `citec_despliegue` (clave privada) va al secreto `VPS_SSH_KEY`. Después borra la copia local.
- `ssh-keyscan -t ed25519 <ip-del-vps>`: compara la huella con la que muestra el VPS (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) y guarda la línea en el secreto `VPS_KNOWN_HOSTS`.

## 2. DNS

En el DNS del dominio de CITEC, dos registros **A** apuntando a la IP del VPS. Los configuró CITEC el 20/12/2026:

| Registro | Ambiente |
|---|---|
| `soft.citecservices.com` | producción (`DOMINIO_PROD`) |
| `test.soft.citecservices.com` | pruebas (`DOMINIO_TEST`) |

Para cambiar un dominio: actualiza `DOMINIO_PROD` o `DOMINIO_TEST` en `/opt/citec/.env`, recrea Caddy (`docker compose -f docker-compose.prod.yml up -d caddy`) y cambia la variable `DOMINIO` del environment de GitHub, que el despliegue usa para comprobar `/api/health`.

Caddy pide los certificados solo cuando el DNS ya apunta al VPS y los puertos 80/443 están abiertos.

## 3. Secretos de GitHub

En el repositorio, **Settings → Environments**, crea `test` y `produccion` (a `produccion` conviene ponerle *Required reviewers*). En cada uno:

| Tipo | Nombre | Valor |
|---|---|---|
| Secreto | `VPS_HOST` | IP o nombre del VPS |
| Secreto | `VPS_USER` | `despliegue` |
| Secreto | `VPS_SSH_KEY` | clave privada de despliegue |
| Secreto | `VPS_PATH` | `/opt/citec` |
| Secreto (recomendado) | `VPS_KNOWN_HOSTS` | línea verificada de `ssh-keyscan` |
| Variable | `DOMINIO` | el dominio del ambiente (para el enlace y la comprobación de `/api/health`) |
| Variable (opcional) | `VPS_PORT` | si SSH no está en el 22 |

Las imágenes se publican en GHCR (`ghcr.io/<owner>/citec-api` y `citec-web`) con el `GITHUB_TOKEN` del workflow; el VPS inicia sesión con ese mismo token solo durante el despliegue. No hace falta otro token.

Los secretos de la aplicación (claves de la base, `JWT_SECRET`, SMTP) **no** van a GitHub: viven solo en el `.env` del VPS.

La contraseña del correo que se configura desde el sistema (REQ-110) se cifra con una llave derivada de `JWT_SECRET`. Si se cambia `JWT_SECRET`, hay que volver a escribirla en Notificaciones → Servidor de correo.

## 4. Primer arranque

1. En el VPS, como `despliegue`, crea `/opt/citec/.env` a partir de `infra/env.prod.example` (se copia sola en el primer despliegue; también puedes subirla a mano). Genera cada contraseña y secreto con `openssl rand -hex 32` (sin caracteres especiales: van dentro de `DATABASE_URL`). `chmod 600 /opt/citec/.env`.
2. Pon `TEST_SEED_ADMIN_CLAVE` y `PROD_SEED_ADMIN_CLAVE` (mínimo 10 caracteres) para el primer `db:seed`.
3. Haz el merge a `test` (o ejecuta *Despliegue a pruebas* desde Actions con *Run workflow*). El workflow repite el CI, construye y publica las imágenes, copia `infra/` a `/opt/citec`, levanta `postgres`, `caddy`, `api-test` y `web-test` y espera a que la API responda. Al primer arranque de `postgres` se crean las dos bases; la API aplica las migraciones al iniciar.
4. Carga los datos iniciales (idempotente):

   ```bash
   cd /opt/citec
   docker compose -f docker-compose.prod.yml exec api-test prisma db seed
   ```

5. Entra con el usuario `admin` y cambia la clave. Luego borra `TEST_SEED_ADMIN_CLAVE` del `.env`.
6. Para producción, lo mismo con el merge a `main` y `api-prod`.

Comandos útiles en `/opt/citec` (alias sugerido: `alias dc='docker compose -f docker-compose.prod.yml'`):

| Para | Comando |
|---|---|
| Ver estado | `dc ps` |
| Logs | `dc logs -f --tail 100 api-test` |
| Reiniciar un ambiente | `dc up -d --no-deps api-test web-test` |
| Volver a una versión anterior | cambiar `TAG_TEST` (o `TAG_PROD`) en `.env` por un `sha-...` anterior y `dc up -d --no-deps api-test web-test`. Ojo: las migraciones no se revierten solas |
| Consola SQL | `dc exec postgres psql -U postgres -d citec_test` |

El `.env` y el `Caddyfile` son comunes a los dos ambientes: un cambio de `infra/` que llega con un despliegue a pruebas también recarga Caddy para producción (Caddy valida la configuración antes de aplicarla).

## 5. Respaldos diarios (REQ-038)

`respaldo.sh` guarda en `RESPALDO_DIR/<AAAA-MM-DD_HHMM>/`:

- `citec_prod.dump` y `citec_test.dump`: `pg_dump` en formato custom (comprimido), verificado con `pg_restore --list`.
- `roles.sql`: usuarios de PostgreSQL (`pg_dumpall --globals-only`).
- `adjuntos_prod.tar.gz` y `adjuntos_test.tar.gz`: los volúmenes de adjuntos (se leen directamente; no hace falta que la API esté desplegada).
- `SHA256SUMS`.

Borra los respaldos de más de 14 días (`RESPALDO_RETENCION_DIAS`), copia la carpeta fuera del VPS con `rclone` si `RESPALDO_RCLONE_DESTINO` está definido (retención externa: `RESPALDO_RCLONE_RETENCION_DIAS`, 30 días por defecto) y anota cada paso en `RESPALDO_DIR/respaldo.log`. Si algo falla, sale con error y lo deja en el registro. Esto complementa los backups semanales de Hostinger.

### Copia fuera del VPS

```bash
sudo apt install -y rclone
sudo -u despliegue rclone config   # crea un remoto, p. ej. «gdrive-citec» (Google Drive o bucket de CITEC)
```

Luego en `.env`: `RESPALDO_RCLONE_DESTINO=gdrive-citec:respaldos/citec`. La cuenta de destino debe ser de CITEC.

### Programarlo

`crontab -e` como `despliegue`:

```cron
CRON_TZ=America/Lima
0 2 * * * /opt/citec/scripts/respaldo.sh >> /var/backups/citec/cron.log 2>&1
```

Prueba manual: `/opt/citec/scripts/respaldo.sh` y revisa `tail /var/backups/citec/respaldo.log`. Para vigilarlo: `/var/backups/citec/.ultimo_ok` se actualiza en cada respaldo sin errores.

## 6. Restaurar

```bash
cd /opt/citec
scripts/restaurar.sh <fecha> <prod|test> [base_destino] [--adjuntos] [--reemplazar] [--produccion] [--si]
```

- **Por defecto no toca ningún ambiente:** restaura en una base nueva `citec_restaurada_<origen>_<AAAAMMDD>` y muestra cuántas tablas y migraciones tiene.
- `<fecha>`: `AAAA-MM-DD` (el último respaldo de ese día) o el nombre exacto de la carpeta.
- Siempre pide escribir el nombre de la base destino para confirmar (`--si` lo omite, salvo en producción).
- Sobre `citec_test` o `citec_prod`: guarda antes un respaldo de seguridad del estado actual en `RESPALDO_DIR/antes-de-restaurar_<ambiente>_<fecha>/`, detiene la API del ambiente, recrea la base con su usuario, restaura y vuelve a levantar la API (que aplica las migraciones pendientes). Con `--adjuntos` también reemplaza los adjuntos. Esas carpetas de seguridad no entran en la retención automática: bórralas a mano cuando ya no hagan falta.
- Si falla a mitad, la API del ambiente queda detenida a propósito: revisa el error y levántala con `dc up -d --no-deps api-test`.
- `citec_prod` exige además `--produccion`.

Ejemplos:

```bash
# Revisar el respaldo de producción del 15/12 sin tocar nada
scripts/restaurar.sh 2026-12-15 prod

# Cargar en pruebas el respaldo de pruebas del 15/12, con adjuntos
scripts/restaurar.sh 2026-12-15 test citec_test --adjuntos

# Emergencia en producción (acordado con CITEC)
scripts/restaurar.sh 2026-12-15_0200 prod citec_prod --adjuntos --produccion
```

Si el respaldo se bajó del remoto: `rclone copy gdrive-citec:respaldos/citec/<carpeta> /var/backups/citec/<carpeta>` y luego `restaurar.sh`.

### Probar la restauración (una vez al mes)

```bash
scripts/restaurar.sh $(date +%F) prod --si
# Revisa el resumen (tablas y migraciones) y algún dato:
docker compose -f docker-compose.prod.yml exec postgres psql -U postgres -d citec_restaurada_prod_$(date +%Y%m%d) -c 'SELECT count(*) FROM usuario;'
docker compose -f docker-compose.prod.yml exec postgres psql -U postgres -c 'DROP DATABASE citec_restaurada_prod_'$(date +%Y%m%d)';'
```

Anota la fecha y el resultado de cada prueba.
