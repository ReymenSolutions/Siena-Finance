#!/bin/sh
# OPS-003: instala el vigilante (watchdog.sh) en cron, cada 5 minutos. Seguro de repetir: reemplaza su propia línea.
#
#   SIENA_ALERT_CMD='curl -fsS -d "$1" https://ntfy.sh/tu-tema-privado' \
#   SIENA_HEARTBEAT_URL='https://hc-ping.com/tu-uuid' \
#   ./deploy/siena/install-watchdog-cron.sh
#
# Sin variables solo escribe en $SIENA_BACKUP_DIR/watchdog.log. Variables opcionales: SIENA_WATCHDOG_PUBLIC_URL,
# SIENA_WATCHDOG_BACKUP_MAX_HOURS, SIENA_WATCHDOG_DISK_MAX_PCT, SIENA_BACKUP_DIR (ver watchdog.sh).
set -eu
command -v crontab >/dev/null || { echo "No encontré crontab (sudo apt install cron)" >&2; exit 1; }
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
mkdir -p "$DIR" 2>/dev/null || sudo mkdir -p "$DIR"
ENVS="SIENA_BACKUP_DIR=$DIR"
for v in SIENA_ALERT_CMD SIENA_HEARTBEAT_URL SIENA_WATCHDOG_PUBLIC_URL SIENA_WATCHDOG_BACKUP_MAX_HOURS SIENA_WATCHDOG_DISK_MAX_PCT; do
  eval "val=\${$v:-}"
  [ -z "$val" ] || ENVS="$ENVS $v='$(printf '%s' "$val" | sed "s/'/'\\\\''/g")'"
done
LINE="*/5 * * * * cd $ROOT && $ENVS ./deploy/siena/watchdog.sh >> $DIR/watchdog.log 2>&1"
( crontab -l 2>/dev/null | grep -v 'deploy/siena/watchdog.sh' || true; echo "$LINE" ) | crontab -
echo "Vigilante instalado (cada 5 minutos). Registro: $DIR/watchdog.log"
echo "Probándolo ahora…"
if ( cd "$ROOT" && env SIENA_BACKUP_DIR="$DIR" SIENA_WATCHDOG_STATE=/dev/null ./deploy/siena/watchdog.sh ); then echo "Todo en orden."; else echo "Hay un problema ahora mismo (ver arriba)."; fi
