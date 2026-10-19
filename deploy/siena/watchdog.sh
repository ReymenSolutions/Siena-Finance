#!/bin/sh
# OPS-003: vigilante independiente del relay. Corre desde cron cada pocos minutos EN EL VPS y avisa FUERA del
# servidor cuando algo se rompe, y otra vez cuando se recupera (no repite el mismo aviso mientras siga igual).
#
# Revisa:
#   - que los contenedores siena-web y siena-relay estén «healthy»;
#   - que el último respaldo cifrado no sea más viejo que SIENA_WATCHDOG_BACKUP_MAX_HOURS (30 por omisión);
#   - que el disco del servidor y el de los respaldos no pasen de SIENA_WATCHDOG_DISK_MAX_PCT (85 por omisión);
#   - (opcional) que la dirección pública responda: SIENA_WATCHDOG_PUBLIC_URL.
#
# Cómo avisa (tú eliges, ninguno es obligatorio, ninguno guarda datos de Siena):
#   SIENA_ALERT_CMD        comando que recibe el mensaje en $1 (p. ej. 'curl -fsS -d "$1" https://ntfy.sh/tu-tema'
#                          o un correo con tu cliente SMTP). Se ejecuta solo cuando CAMBIA el estado.
#   SIENA_HEARTBEAT_URL    si todo está bien, se le hace un GET en cada corrida (servicio tipo «dead man's switch»:
#                          avisa cuando DEJAN de llegar latidos, que es lo único que detecta un VPS caído o apagado).
# Sin ninguno de los dos solo escribe en el registro (stdout).
set -u
DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
STATE="${SIENA_WATCHDOG_STATE:-/var/tmp/siena-watchdog.state}"
MAX_HOURS="${SIENA_WATCHDOG_BACKUP_MAX_HOURS:-30}"
MAX_DISK="${SIENA_WATCHDOG_DISK_MAX_PCT:-85}"
DOCKER=docker
docker info >/dev/null 2>&1 || DOCKER="sudo docker"

PROBLEMS=""
add() { PROBLEMS="${PROBLEMS}${PROBLEMS:+; }$1"; }

for c in siena-web siena-relay; do
  status="$($DOCKER inspect -f '{{if .State.Running}}{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}{{else}}stopped{{end}}' "$c" 2>/dev/null || echo missing)"
  case "$status" in healthy|running) ;; *) add "contenedor $c: $status" ;; esac
done

newest="$(ls -1t "$DIR"/siena-relay-*.db.age 2>/dev/null | head -n 1 || true)"
if [ -z "$newest" ]; then
  add "no hay respaldos en $DIR"
else
  age_min="$(( ( $(date +%s) - $(stat -c %Y "$newest") ) / 60 ))"
  [ "$age_min" -le "$(( MAX_HOURS * 60 ))" ] || add "el último respaldo tiene $(( age_min / 60 )) h (máximo $MAX_HOURS h)"
fi

for path in / "$DIR"; do
  [ -d "$path" ] || continue
  used="$(df -P "$path" | awk 'NR==2 { gsub("%", "", $5); print $5 }')"
  [ -n "$used" ] && [ "$used" -le "$MAX_DISK" ] || add "disco de $path al ${used:-?}% (máximo $MAX_DISK%)"
done

if [ -n "${SIENA_WATCHDOG_PUBLIC_URL:-}" ]; then
  curl -fsS --max-time 10 -o /dev/null "$SIENA_WATCHDOG_PUBLIC_URL" 2>/dev/null || add "la dirección pública no responde ($SIENA_WATCHDOG_PUBLIC_URL)"
fi

alert() {
  echo "$(date -u +%FT%TZ) $1"
  [ -z "${SIENA_ALERT_CMD:-}" ] || sh -c "$SIENA_ALERT_CMD" -- "$1" || echo "no se pudo enviar el aviso" >&2
}

PREVIOUS="$(cat "$STATE" 2>/dev/null || true)"
if [ -z "$PROBLEMS" ]; then
  [ -z "$PREVIOUS" ] || alert "Siena: recuperado. Antes: $PREVIOUS"
  : > "$STATE"
  [ -z "${SIENA_HEARTBEAT_URL:-}" ] || curl -fsS --max-time 10 -o /dev/null "$SIENA_HEARTBEAT_URL" || echo "no se pudo enviar el latido" >&2
  exit 0
fi
[ "$PROBLEMS" = "$PREVIOUS" ] || alert "Siena: PROBLEMA — $PROBLEMS"
printf '%s' "$PROBLEMS" > "$STATE"
exit 1
