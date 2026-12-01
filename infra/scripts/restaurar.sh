#!/usr/bin/env bash
# Restaura un respaldo de respaldo.sh en una base indicada (REQ-038).
#
# Uso:
#   restaurar.sh <fecha> <origen> [base_destino] [opciones]
#
#   <fecha>         YYYY-MM-DD (toma el último respaldo de ese día) o el nombre exacto de la
#                   carpeta (YYYY-MM-DD_HHMM). Ver: ls $RESPALDO_DIR
#   <origen>        prod | test: qué base del respaldo se restaura.
#   [base_destino]  por defecto, una base NUEVA citec_restaurada_<origen>_<YYYYMMDD>, para revisar
#                   o probar la restauración sin tocar ningún ambiente.
#
# Opciones:
#   --adjuntos      también restaura los adjuntos del origen (solo si el destino es citec_test o
#                   citec_prod: reemplaza el volumen de adjuntos de ese ambiente).
#   --reemplazar    permite sobrescribir una base existente que no es de ningún ambiente.
#   --produccion    obligatorio para restaurar sobre citec_prod.
#   --si            no pide confirmación (no aplica a citec_prod: ahí siempre se pide).
#
# Si el destino es citec_test o citec_prod, antes de borrar nada guarda un respaldo de seguridad
# de la base (y de los adjuntos, con --adjuntos) en $RESPALDO_DIR/antes-de-restaurar_<fecha>/,
# detiene la API de ese ambiente durante la restauración y la vuelve a levantar (al arrancar
# aplica las migraciones pendientes).
set -euo pipefail

# shellcheck source=comun.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/comun.sh"

uso() {
  sed -n '2,24p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit "${1:-1}"
}

ADJUNTOS=0 REEMPLAZAR=0 PRODUCCION=0 SIN_PREGUNTAR=0
POSICIONALES=()
for arg in "$@"; do
  case "$arg" in
    --adjuntos) ADJUNTOS=1 ;;
    --reemplazar) REEMPLAZAR=1 ;;
    --produccion) PRODUCCION=1 ;;
    --si) SIN_PREGUNTAR=1 ;;
    -h | --help) uso 0 ;;
    --*) echo "Opción desconocida: $arg" >&2; uso ;;
    *) POSICIONALES+=("$arg") ;;
  esac
done
((${#POSICIONALES[@]} >= 2 && ${#POSICIONALES[@]} <= 3)) || uso

FECHA="${POSICIONALES[0]}"
ORIGEN="${POSICIONALES[1]}"
[[ "$ORIGEN" == prod || "$ORIGEN" == test ]] || { echo "El origen debe ser prod o test." >&2; exit 1; }

RESPALDO_DIR="$(leer_var RESPALDO_DIR /var/backups/citec)"

# Carpeta del respaldo
if [[ -d "$RESPALDO_DIR/$FECHA" ]]; then
  CARPETA="$RESPALDO_DIR/$FECHA"
else
  CARPETA="$(find "$RESPALDO_DIR" -mindepth 1 -maxdepth 1 -type d -name "${FECHA}_*" ! -name '*.incompleto' | sort | tail -n 1)"
fi
[[ -n "$CARPETA" && -d "$CARPETA" ]] || { echo "No hay respaldo para '$FECHA' en $RESPALDO_DIR." >&2; exit 1; }
DUMP="$CARPETA/citec_$ORIGEN.dump"
TAR_ADJ="$CARPETA/adjuntos_$ORIGEN.tar.gz"
[[ -f "$DUMP" ]] || { echo "Falta $DUMP" >&2; exit 1; }

DIA="$(basename "$CARPETA" | cut -d_ -f1 | tr -d -)"
DESTINO="${POSICIONALES[2]:-citec_restaurada_${ORIGEN}_${DIA}}"
[[ "$DESTINO" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || { echo "Nombre de base no válido: $DESTINO" >&2; exit 1; }
[[ "$DESTINO" != postgres && "$DESTINO" != template0 && "$DESTINO" != template1 ]] ||
  { echo "No se restaura sobre $DESTINO." >&2; exit 1; }

AMBIENTE=""
case "$DESTINO" in
  citec_prod) AMBIENTE=prod ;;
  citec_test) AMBIENTE=test ;;
esac
if [[ "$AMBIENTE" == prod && $PRODUCCION -ne 1 ]]; then
  echo "El destino es PRODUCCIÓN (citec_prod). Si de verdad es lo que quieres, agrega --produccion." >&2
  exit 1
fi
if ((ADJUNTOS)) && [[ -z "$AMBIENTE" ]]; then
  echo "--adjuntos solo aplica si el destino es citec_test o citec_prod." >&2
  exit 1
fi
if ((ADJUNTOS)) && [[ ! -f "$TAR_ADJ" ]]; then
  echo "Falta $TAR_ADJ" >&2
  exit 1
fi

# Integridad
if [[ -f "$CARPETA/SHA256SUMS" ]]; then
  (cd "$CARPETA" && sha256sum --check --quiet --ignore-missing SHA256SUMS) ||
    { echo "Las sumas SHA-256 no coinciden: respaldo dañado." >&2; exit 1; }
fi

servicio_corriendo postgres || { echo "El contenedor de postgres no está corriendo." >&2; exit 1; }
EXISTE="$(psql_admin -tA -c "SELECT 1 FROM pg_database WHERE datname = '$DESTINO'")"
if [[ "$EXISTE" == 1 && -z "$AMBIENTE" && $REEMPLAZAR -ne 1 ]]; then
  echo "La base $DESTINO ya existe. Usa --reemplazar para sobrescribirla u otro nombre." >&2
  exit 1
fi

# Confirmación
echo "Respaldo:  $CARPETA"
echo "Origen:    citec_$ORIGEN"
echo "Destino:   $DESTINO $([[ "$EXISTE" == 1 ]] && echo '(EXISTE: se borrará y se reemplazará)' || echo '(nueva)')"
((ADJUNTOS)) && echo "Adjuntos:  se reemplazan los adjuntos del ambiente $AMBIENTE"
if [[ "$AMBIENTE" == prod || $SIN_PREGUNTAR -ne 1 ]]; then
  if [[ ! -t 0 ]]; then
    echo "Hace falta confirmar en una terminal interactiva (o usar --si, salvo en producción)." >&2
    exit 1
  fi
  read -r -p "Escribe el nombre de la base destino ($DESTINO) para continuar: " respuesta
  [[ "$respuesta" == "$DESTINO" ]] || { echo "Cancelado."; exit 1; }
fi

SELLO="$(TZ=America/Lima date '+%Y-%m-%d_%H%M%S')"
API=""
if [[ -n "$AMBIENTE" ]]; then
  API="api-$AMBIENTE"
  SEGURIDAD="$RESPALDO_DIR/antes-de-restaurar_${AMBIENTE}_$SELLO"
  (umask 077 && mkdir -p "$SEGURIDAD")
  echo "Respaldo de seguridad del estado actual en $SEGURIDAD ..."
  if [[ "$EXISTE" == 1 ]]; then
    dc exec -T postgres pg_dump -U "$PG_SUPERUSUARIO" -d "$DESTINO" --format=custom >"$SEGURIDAD/$DESTINO.dump"
  fi
  if ((ADJUNTOS)); then
    dc run --rm --no-deps -T --entrypoint tar "$API" -czf - -C /data uploads >"$SEGURIDAD/adjuntos_$AMBIENTE.tar.gz"
  fi
  echo "Deteniendo $API ..."
  dc stop "$API"
  # Si algo falla de aquí en adelante, la API queda detenida a propósito: revisar y levantar a mano.
fi

DUENO="$PG_SUPERUSUARIO"
[[ -n "$AMBIENTE" ]] && DUENO="citec_$AMBIENTE"

echo "Recreando la base $DESTINO ..."
psql_admin -c "DROP DATABASE IF EXISTS \"$DESTINO\" WITH (FORCE)"
psql_admin -c "CREATE DATABASE \"$DESTINO\" OWNER \"$DUENO\" ENCODING 'UTF8' TEMPLATE template0"

echo "Restaurando citec_$ORIGEN → $DESTINO ..."
ROL=()
[[ -n "$AMBIENTE" ]] && ROL=(--role "$DUENO")
dc exec -T postgres pg_restore -U "$PG_SUPERUSUARIO" -d "$DESTINO" --no-owner --no-acl \
  --exit-on-error "${ROL[@]}" <"$DUMP"

if ((ADJUNTOS)); then
  echo "Restaurando adjuntos de $ORIGEN en el volumen de $AMBIENTE ..."
  dc run --rm --no-deps -T --entrypoint sh "$API" \
    -c 'find /data/uploads -mindepth 1 -delete && tar -xzf - -C /data' <"$TAR_ADJ"
fi

TABLAS="$(dc exec -T postgres psql -X -tA -U "$PG_SUPERUSUARIO" -d "$DESTINO" \
  -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")"
MIGRACIONES="$(dc exec -T postgres psql -X -tA -U "$PG_SUPERUSUARIO" -d "$DESTINO" \
  -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL" 2>/dev/null || echo '?')"
echo "Restaurada $DESTINO: $TABLAS tablas en public, $MIGRACIONES migraciones aplicadas."

if [[ -n "$API" ]]; then
  echo "Levantando $API (aplica migraciones pendientes al arrancar) ..."
  dc up -d --no-deps "$API"
fi

if [[ -z "$AMBIENTE" ]]; then
  echo "Listo. Cuando termines de revisarla: DROP DATABASE \"$DESTINO\";"
fi
