#!/bin/sh
# Entrada del contenedor de la API: aplica las migraciones pendientes y arranca.
# MIGRAR_AL_INICIAR=0 desactiva la migración (por ejemplo, para un contenedor de mantenimiento).
set -eu

if [ "${MIGRAR_AL_INICIAR:-1}" = "1" ]; then
  echo "[entrada] Aplicando migraciones (prisma migrate deploy)..."
  prisma migrate deploy
fi

exec "$@"
