#!/usr/bin/env bash
# Entorno aislado para regenerar las capturas y el PDF del manual de usuario (REQ-040).
#
# Usa una base propia («citec_manual») en el PostgreSQL de desarrollo (Docker, puerto 5544) y
# levanta la API y la web en puertos propios (3320 y 5320), sin tocar citec_dev ni los puertos
# 3310/5310 del entorno de desarrollo. Todos los datos son ficticios (datos-demo.ts).
#
# Las claves (admin del manual, usuarios demo, JWT) se generan al «preparar» y se guardan en
# data/manual/secretos.env, que no se versiona (data/ está en .gitignore).
#
# Uso (Git Bash o Linux, desde cualquier carpeta):
#   scripts/manual/entorno.sh todo        # preparar + levantar + datos + capturas + pdf + detener
#   scripts/manual/entorno.sh preparar    # recrea citec_manual, migra, siembra y compila la API
#   scripts/manual/entorno.sh levantar    # API en :3320 y web en :5320, en segundo plano
#   scripts/manual/entorno.sh datos       # carga los datos ficticios
#   scripts/manual/entorno.sh capturas    # PNG en docs/manual/img/
#   scripts/manual/entorno.sh pdf         # docs/manual/manual-usuario.pdf (no necesita la API)
#   scripts/manual/entorno.sh detener     # detiene solo la API y la web del manual
#   scripts/manual/entorno.sh borrar-bd   # elimina la base citec_manual
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TRABAJO="$RAIZ/data/manual"
SECRETOS="$TRABAJO/secretos.env"
SALIDA_API="$RAIZ/apps/api/node_modules/.cache/citec-manual"
API_PORT=3320
WEB_PORT=5320
BD=citec_manual
CONTENEDOR=citec-dev-postgres

mkdir -p "$TRABAJO"
cd "$RAIZ"

# Solo las credenciales de PostgreSQL del .env de desarrollo (para crear la base propia). No se
# carga el .env completo: sus API_PORT/WEB_PORT/DATABASE_URL son los del entorno de desarrollo.
leer_env() { sed -n "s/^$1=//p" "$RAIZ/.env" | tail -n 1 | tr -d '"\r'; }
POSTGRES_USER="$(leer_env POSTGRES_USER)"
POSTGRES_PASSWORD="$(leer_env POSTGRES_PASSWORD)"
POSTGRES_PORT="$(leer_env POSTGRES_PORT)"
URL_BD="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@localhost:${POSTGRES_PORT:-5544}/$BD?schema=public"

cargar_secretos() {
  if [ ! -f "$SECRETOS" ]; then
    node -e "const c=require('crypto');const r=n=>c.randomBytes(n).toString('base64url');
console.log('MANUAL_ADMIN_CLAVE='+r(12));console.log('MANUAL_CLAVE_DEMO='+r(12));
console.log('MANUAL_JWT='+r(48));" > "$SECRETOS"
  fi
  set -a
  # shellcheck disable=SC1090
  . "$SECRETOS"
  set +a
}

psql_admin() {
  docker exec "$CONTENEDOR" psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -tAc "$1"
}

preparar() {
  rm -f "$SECRETOS"
  cargar_secretos
  psql_admin "DROP DATABASE IF EXISTS $BD WITH (FORCE)"
  psql_admin "CREATE DATABASE $BD"
  DATABASE_URL="$URL_BD" pnpm --filter @citec/api exec prisma migrate deploy
  DATABASE_URL="$URL_BD" SEED_ADMIN_CLAVE="$MANUAL_ADMIN_CLAVE" pnpm --filter @citec/api db:seed
  # La API se compila aparte (no en apps/api/dist, que usa el entorno de desarrollo). El cliente
  # de Prisma ya debe estar generado (`pnpm --filter @citec/api generate`): no se regenera aquí
  # para no disparar el modo «watch» de un servidor de desarrollo que esté corriendo.
  rm -rf "$SALIDA_API"
  (cd apps/api && \
    pnpm exec tsc -p tsconfig.build.json --outDir "$SALIDA_API" --sourceMap false --incremental false)
  echo '{"type":"module"}' > "$SALIDA_API/package.json"
}

esperar_puerto() {
  for _ in $(seq 1 60); do
    if curl -fs "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "No respondió $1" >&2
  return 1
}

levantar() {
  cargar_secretos
  (cd apps/api && DATABASE_URL="$URL_BD" API_PORT=$API_PORT JWT_SECRET="$MANUAL_JWT" \
    UPLOADS_DIR="$TRABAJO/adjuntos" SMTP_HOST= PLAYWRIGHT_BROWSERS_PATH=0 \
    nohup node "$SALIDA_API/main.js" > "$TRABAJO/api.log" 2>&1 & echo $! > "$TRABAJO/api.pid")
  (cd apps/web && API_PORT=$API_PORT WEB_PORT=$WEB_PORT \
    nohup pnpm exec vite --port $WEB_PORT --strictPort > "$TRABAJO/web.log" 2>&1 & echo $! > "$TRABAJO/web.pid")
  esperar_puerto "http://localhost:$API_PORT/api/health"
  esperar_puerto "http://localhost:$WEB_PORT/"
  echo "API: http://localhost:$API_PORT/api · Web: http://localhost:$WEB_PORT"
}

detener() {
  # Solo los procesos del manual: por PID guardado y, si quedó alguno, por su puerto.
  for nombre in api web; do
    if [ -f "$TRABAJO/$nombre.pid" ]; then
      kill "$(cat "$TRABAJO/$nombre.pid")" 2>/dev/null || true
      rm -f "$TRABAJO/$nombre.pid"
    fi
  done
  if command -v netstat >/dev/null && command -v taskkill >/dev/null; then
    for puerto in $API_PORT $WEB_PORT; do
      for pid in $(netstat -ano | awk -v p=":$puerto" '$2 ~ p"$" && /LISTEN/ {print $NF}' | sort -u); do
        taskkill //PID "$pid" //T //F >/dev/null 2>&1 || true
      done
    done
  fi
}

datos() {
  cargar_secretos
  DATABASE_URL="$URL_BD" MANUAL_API="http://localhost:$API_PORT/api" \
    pnpm --filter @citec/api exec tsx ../../scripts/manual/datos-demo.ts
}

capturas() {
  cargar_secretos
  PLAYWRIGHT_BROWSERS_PATH=0 MANUAL_API="http://localhost:$API_PORT/api" \
    MANUAL_WEB="http://localhost:$WEB_PORT" \
    pnpm --filter @citec/api exec tsx ../../scripts/manual/capturas.ts
}

pdf() {
  PLAYWRIGHT_BROWSERS_PATH=0 pnpm --filter @citec/api exec tsx ../../scripts/manual/generar-pdf.ts
}

case "${1:-}" in
  preparar) preparar ;;
  levantar) levantar ;;
  datos) datos ;;
  capturas) capturas ;;
  pdf) pdf ;;
  detener) detener ;;
  borrar-bd) detener; psql_admin "DROP DATABASE IF EXISTS $BD WITH (FORCE)" ;;
  todo)
    preparar
    trap detener EXIT
    levantar
    datos
    capturas
    pdf
    ;;
  *)
    sed -n '2,20p' "$0"
    exit 1
    ;;
esac
