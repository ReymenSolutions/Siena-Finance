#!/bin/sh
# Sets up the daily encrypted backup (backup.sh) in this user's crontab, once.
#
#   ./deploy/siena/install-backup-cron.sh age1…tu-llave-publica
#
# - The argument is the PUBLIC key (age1…): it is not secret and cannot decrypt anything.
#   The private key stays on your computer, never on the VPS.
# - Safe to run again: it replaces its own line instead of adding another.
# - Runs every day at 03:15 and keeps 30 days (see README «Respaldos cifrados»).
# - Off-site copy: set SIENA_BACKUP_OFFSITE_CMD when you run this and it is kept in the line.
# - It makes one backup now, so you see it works before trusting the cron.
set -eu
RECIPIENT="${1:-${SIENA_BACKUP_AGE_RECIPIENT:-}}"
case "$RECIPIENT" in
  age1*) ;;
  *) echo "Uso: ./deploy/siena/install-backup-cron.sh age1…  (la llave PÚBLICA de age, no la privada)" >&2; exit 1 ;;
esac
command -v age >/dev/null || { echo "Instala age primero: sudo apt install age" >&2; exit 1; }
command -v crontab >/dev/null || { echo "No encontré crontab (sudo apt install cron)" >&2; exit 1; }

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
if ! mkdir -p "$DIR" 2>/dev/null || [ ! -w "$DIR" ]; then
  sudo mkdir -p "$DIR"
  sudo chown "$(id -u):$(id -g)" "$DIR"
fi
chmod 700 "$DIR"

ENVS="SIENA_BACKUP_AGE_RECIPIENT=$RECIPIENT SIENA_BACKUP_DIR=$DIR"
if [ -n "${SIENA_BACKUP_OFFSITE_CMD:-}" ]; then ENVS="$ENVS SIENA_BACKUP_OFFSITE_CMD='$SIENA_BACKUP_OFFSITE_CMD'"; fi
LINE="15 3 * * * cd $ROOT && $ENVS ./deploy/siena/backup.sh >> $DIR/backup.log 2>&1"

( crontab -l 2>/dev/null | grep -v 'deploy/siena/backup.sh' || true; echo "$LINE" ) | crontab -
echo "Cron instalado (todos los días a las 03:15):"
echo "  $LINE"
echo
echo "Haciendo un respaldo ahora para comprobar que funciona…"
env SIENA_BACKUP_AGE_RECIPIENT="$RECIPIENT" SIENA_BACKUP_DIR="$DIR" ${SIENA_BACKUP_OFFSITE_CMD:+SIENA_BACKUP_OFFSITE_CMD="$SIENA_BACKUP_OFFSITE_CMD"} "$ROOT/deploy/siena/backup.sh"
echo
echo "Listo. Los respaldos quedan en $DIR y el registro en $DIR/backup.log."
echo "Para ver el cron: crontab -l"
