#!/usr/bin/env bash
# Respaldo diario de CITEC (REQ-038): bases citec_prod y citec_test + adjuntos de cada ambiente.
#
# - pg_dump en formato custom (comprimido) de cada base, más los roles (pg_dumpall --globals-only).
# - tar.gz de los adjuntos (volúmenes uploads_prod y uploads_test, leídos directamente).
# - Sumas SHA-256 de todo, retención de N días en el VPS (14 por defecto).
# - Copia fuera del VPS con rclone si RESPALDO_RCLONE_DESTINO está definido.
# - Registro en $RESPALDO_DIR/respaldo.log. Sale con código distinto de 0 si algo falló.
#
# Cron sugerido (usuario de despliegue, diario 2:00 a. m. hora de Lima):
#   CRON_TZ=America/Lima
#   0 2 * * * /opt/citec/scripts/respaldo.sh >> /var/backups/citec/cron.log 2>&1
#
# Variables (en el .env del despliegue o en el entorno):
#   RESPALDO_DIR                    carpeta de respaldos (por defecto /var/backups/citec)
#   RESPALDO_RETENCION_DIAS         días que se conservan en el VPS (por defecto 14)
#   RESPALDO_RCLONE_DESTINO         remoto de rclone, p. ej. gdrive-citec:respaldos/citec (vacío = no copia)
#   RESPALDO_RCLONE_RETENCION_DIAS  días que se conservan en el remoto (por defecto 30)
set -euo pipefail

# shellcheck source=comun.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/comun.sh"

RESPALDO_DIR="$(leer_var RESPALDO_DIR /var/backups/citec)"
RETENCION="$(leer_var RESPALDO_RETENCION_DIAS 14)"
RCLONE_DESTINO="$(leer_var RESPALDO_RCLONE_DESTINO '')"
RCLONE_RETENCION="$(leer_var RESPALDO_RCLONE_RETENCION_DIAS 30)"
BASES=(citec_prod citec_test)
AMBIENTES=(prod test)

umask 077
mkdir -p "$RESPALDO_DIR"
REGISTRO="$RESPALDO_DIR/respaldo.log"

registrar() { echo "$(ahora) $*" | tee -a "$REGISTRO"; }

# Una sola ejecución a la vez.
exec 9>"$RESPALDO_DIR/.respaldo.lock"
if command -v flock >/dev/null 2>&1 && ! flock -n 9; then
  registrar "ERROR otro respaldo está en curso"
  exit 1
fi

FECHA="$(TZ=America/Lima date '+%Y-%m-%d_%H%M')"
DESTINO="$RESPALDO_DIR/$FECHA"
TEMPORAL="$DESTINO.incompleto"
ERRORES=0

al_fallar() {
  local codigo=$?
  registrar "ERROR respaldo $FECHA interrumpido (código $codigo). Queda en $TEMPORAL"
  exit "$codigo"
}
trap al_fallar ERR

if ! servicio_corriendo postgres; then
  registrar "ERROR el contenedor de postgres no está corriendo"
  exit 1
fi

registrar "INICIO respaldo $FECHA en $DESTINO"
rm -rf "$TEMPORAL"
mkdir -p "$TEMPORAL"

# 1. Bases de datos
for base in "${BASES[@]}"; do
  archivo="$TEMPORAL/$base.dump"
  dc exec -T postgres pg_dump -U "$PG_SUPERUSUARIO" -d "$base" --format=custom --compress=6 >"$archivo"
  # Comprueba que el archivo se puede leer (índice del dump).
  dc exec -T postgres pg_restore --list <"$archivo" >/dev/null
  registrar "OK base $base ($(du -h "$archivo" | cut -f1))"
done
dc exec -T postgres pg_dumpall -U "$PG_SUPERUSUARIO" --globals-only >"$TEMPORAL/roles.sql"

# 2. Adjuntos de cada ambiente. Se lee el volumen directamente (con la imagen de postgres, que ya
# está en el servidor): así no depende de que la API del ambiente esté desplegada ni del registro.
PROYECTO="${COMPOSE_PROJECT_NAME:-citec}"
for amb in "${AMBIENTES[@]}"; do
  archivo="$TEMPORAL/adjuntos_$amb.tar.gz"
  volumen="${PROYECTO}_uploads_$amb"
  if ! docker volume inspect "$volumen" >/dev/null 2>&1; then
    registrar "AVISO sin adjuntos $amb: el volumen $volumen aún no existe"
    continue
  fi
  if docker run --rm --network none -v "$volumen:/data/uploads:ro" --entrypoint tar \
    postgres:16-alpine -czf - -C /data uploads >"$archivo" 2>"$TEMPORAL/adjuntos_$amb.err" &&
    gzip -t "$archivo"; then
    rm -f "$TEMPORAL/adjuntos_$amb.err"
    registrar "OK adjuntos $amb ($(du -h "$archivo" | cut -f1))"
  else
    ERRORES=$((ERRORES + 1))
    rm -f "$archivo"
    registrar "ERROR adjuntos $amb: $(tr '\n' ' ' <"$TEMPORAL/adjuntos_$amb.err")"
  fi
done

# 3. Sumas de verificación y cierre
(cd "$TEMPORAL" && sha256sum -- * >SHA256SUMS)
mv "$TEMPORAL" "$DESTINO"
trap - ERR
registrar "OK respaldo $FECHA completo ($(du -sh "$DESTINO" | cut -f1))"

# 4. Retención en el VPS
while IFS= read -r viejo; do
  rm -rf -- "$viejo"
  registrar "OK retención: eliminado $(basename "$viejo")"
done < <(find "$RESPALDO_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_*' -mtime "+$((RETENCION - 1))")

# 5. Copia fuera del VPS
if [[ -n "$RCLONE_DESTINO" ]]; then
  if ! command -v rclone >/dev/null 2>&1; then
    ERRORES=$((ERRORES + 1))
    registrar "ERROR RESPALDO_RCLONE_DESTINO está definido pero rclone no está instalado"
  elif rclone copy "$DESTINO" "$RCLONE_DESTINO/$FECHA" &&
    rclone delete "$RCLONE_DESTINO" --min-age "${RCLONE_RETENCION}d" &&
    rclone rmdirs "$RCLONE_DESTINO" --leave-root; then
    registrar "OK copia externa en $RCLONE_DESTINO/$FECHA (retención ${RCLONE_RETENCION} días)"
  else
    ERRORES=$((ERRORES + 1))
    registrar "ERROR copia externa a $RCLONE_DESTINO"
  fi
else
  registrar "AVISO sin copia fuera del VPS (RESPALDO_RCLONE_DESTINO vacío)"
fi

if ((ERRORES > 0)); then
  registrar "FIN respaldo $FECHA con $ERRORES error(es)"
  exit 2
fi
touch "$RESPALDO_DIR/.ultimo_ok"
registrar "FIN respaldo $FECHA sin errores"
