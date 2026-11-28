#!/bin/sh
# Primer arranque de PostgreSQL (volumen vacío): crea las bases citec_prod y citec_test,
# cada una con su propio usuario dueño, y les quita el acceso público.
# No se vuelve a ejecutar si el volumen ya tiene datos. Contraseñas: PG_PROD_PASSWORD y
# PG_TEST_PASSWORD (ver infra/env.prod.example).
# Sin `set -u` ni `exit`: si el archivo no es ejecutable, el entrypoint de postgres lo carga
# con `source` dentro de su propio proceso.
set -e

: "${PG_PROD_PASSWORD:?Falta PG_PROD_PASSWORD}"
: "${PG_TEST_PASSWORD:?Falta PG_TEST_PASSWORD}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v prod_pass="$PG_PROD_PASSWORD" -v test_pass="$PG_TEST_PASSWORD" <<'SQL'
CREATE ROLE citec_prod LOGIN PASSWORD :'prod_pass';
CREATE ROLE citec_test LOGIN PASSWORD :'test_pass';

CREATE DATABASE citec_prod OWNER citec_prod ENCODING 'UTF8' TEMPLATE template0;
CREATE DATABASE citec_test OWNER citec_test ENCODING 'UTF8' TEMPLATE template0;

-- Cada usuario solo entra a su base.
REVOKE ALL ON DATABASE citec_prod FROM PUBLIC;
REVOKE ALL ON DATABASE citec_test FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE citec_prod TO citec_prod;
GRANT CONNECT, TEMPORARY ON DATABASE citec_test TO citec_test;
SQL

echo "[init] Bases citec_prod y citec_test creadas con usuarios separados."
