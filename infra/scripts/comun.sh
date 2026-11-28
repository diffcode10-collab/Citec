#!/usr/bin/env bash
# Funciones comunes de respaldo.sh y restaurar.sh. No se ejecuta solo: se carga con `source`.
#
# Estructura esperada (la misma en el repo, infra/, y en el VPS, <VPS_PATH>/):
#   docker-compose.prod.yml  Caddyfile  postgres/init/  scripts/  .env
#
# Variables que se pueden fijar desde fuera (si no, se leen del .env):
#   CITEC_DIR        directorio del despliegue (por defecto, el padre de scripts/)
#   CITEC_ENV_FILE   archivo .env (por defecto, $CITEC_DIR/.env)

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CITEC_DIR="${CITEC_DIR:-$(dirname "$SCRIPTS_DIR")}"
CITEC_ENV_FILE="${CITEC_ENV_FILE:-$CITEC_DIR/.env}"

if [[ ! -f "$CITEC_ENV_FILE" ]]; then
  echo "No existe el archivo de variables: $CITEC_ENV_FILE" >&2
  exit 1
fi

# Lee una variable: primero del entorno, si no del .env (sin ejecutar el archivo).
leer_var() {
  local nombre="$1" defecto="${2:-}" valor
  if [[ -n "${!nombre:-}" ]]; then
    printf '%s' "${!nombre}"
    return
  fi
  valor="$(grep -E "^${nombre}=" "$CITEC_ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
  valor="${valor%$'\r'}"
  valor="${valor#\"}"
  valor="${valor%\"}"
  printf '%s' "${valor:-$defecto}"
}

# docker compose apuntando al despliegue. COMPOSE_PROJECT_NAME (si está definido) manda.
dc() {
  docker compose --project-directory "$CITEC_DIR" -f "$CITEC_DIR/docker-compose.prod.yml" \
    --env-file "$CITEC_ENV_FILE" "$@"
}

PG_SUPERUSUARIO="$(leer_var POSTGRES_USER postgres)"

# psql como superusuario dentro del contenedor de postgres.
psql_admin() {
  dc exec -T postgres psql -v ON_ERROR_STOP=1 -X -q -U "$PG_SUPERUSUARIO" -d postgres "$@"
}

ahora() { TZ=America/Lima date '+%Y-%m-%d %H:%M:%S'; }

servicio_corriendo() {
  [[ -n "$(dc ps -q --status running "$1" 2>/dev/null)" ]]
}
