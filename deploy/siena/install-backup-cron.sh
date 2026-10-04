#!/bin/sh
# Sets up the daily encrypted backup (backup.sh) in cron, once.
#
#   ./deploy/siena/install-backup-cron.sh age1…tu-llave-publica
#
# - The argument is the PUBLIC key (age1…, 62 characters): it is not secret and cannot decrypt
#   anything. The private key stays on your computer, never on the VPS.
# - Safe to run again: it replaces its own line instead of adding another.
# - Runs every day at 03:15 and keeps 30 days (see README «Respaldos cifrados»).
# - If this user cannot reach Docker without sudo, the cron goes into root's crontab (it asks
#   for your sudo password now, once); the backup still reads the data as this user.
# - Off-site copy: set SIENA_BACKUP_OFFSITE_CMD when you run this and it is kept in the line.
# - It makes one backup now, so you see it works before trusting the cron.
set -eu
RECIPIENT="${1:-${SIENA_BACKUP_AGE_RECIPIENT:-}}"
# age public keys: «age1» + 58 characters (bech32). The README's example text does not pass.
if ! printf '%s' "$RECIPIENT" | grep -Eq '^age1[02-9ac-hj-np-z]{58}$'; then
  echo "La llave no es válida. Pega tu llave PÚBLICA de age completa (empieza con age1 y mide 62 caracteres)," >&2
  echo "no el texto de ejemplo ni la llave privada (AGE-SECRET-KEY-…)." >&2
  echo "Uso: ./deploy/siena/install-backup-cron.sh age1…" >&2
  exit 1
fi
command -v age >/dev/null || { echo "Instala age primero: sudo apt install age" >&2; exit 1; }
command -v crontab >/dev/null || { echo "No encontré crontab (sudo apt install cron)" >&2; exit 1; }

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
ME="$(id -u):$(id -g)"
if ! mkdir -p "$DIR" 2>/dev/null || [ ! -w "$DIR" ]; then
  sudo mkdir -p "$DIR"
  sudo chown "$ME" "$DIR"
fi
chmod 700 "$DIR"

ENVS="SIENA_BACKUP_AGE_RECIPIENT=$RECIPIENT SIENA_BACKUP_DIR=$DIR"
if [ -n "${SIENA_BACKUP_OFFSITE_CMD:-}" ]; then ENVS="$ENVS SIENA_BACKUP_OFFSITE_CMD='$SIENA_BACKUP_OFFSITE_CMD'"; fi

# Docker without sudo? Then the cron lives in this user's crontab; if not, in root's.
if docker info >/dev/null 2>&1; then
  AS_ROOT=0
  CRON_READ="crontab -l"
  CRON_WRITE="crontab -"
else
  AS_ROOT=1
  ENVS="$ENVS SIENA_BACKUP_RUN_AS=$ME"
  CRON_READ="sudo crontab -l"
  CRON_WRITE="sudo crontab -"
fi
LINE="15 3 * * * cd $ROOT && $ENVS ./deploy/siena/backup.sh >> $DIR/backup.log 2>&1"

# Take out any earlier line of ours (also one left in this user's crontab by an older run).
if [ "$AS_ROOT" = 1 ]; then
  ( crontab -l 2>/dev/null | grep -v 'deploy/siena/backup.sh' || true ) | crontab - 2>/dev/null || true
fi
( $CRON_READ 2>/dev/null | grep -v 'deploy/siena/backup.sh' || true; echo "$LINE" ) | $CRON_WRITE
echo "Cron instalado (todos los días a las 03:15, $([ "$AS_ROOT" = 1 ] && echo 'en el crontab de root' || echo 'en tu crontab')):"
echo "  $LINE"
echo
echo "Haciendo un respaldo ahora para comprobar que funciona…"
if [ "$AS_ROOT" = 1 ]; then
  sudo env SIENA_BACKUP_AGE_RECIPIENT="$RECIPIENT" SIENA_BACKUP_DIR="$DIR" SIENA_BACKUP_RUN_AS="$ME" ${SIENA_BACKUP_OFFSITE_CMD:+SIENA_BACKUP_OFFSITE_CMD="$SIENA_BACKUP_OFFSITE_CMD"} "$ROOT/deploy/siena/backup.sh"
else
  env SIENA_BACKUP_AGE_RECIPIENT="$RECIPIENT" SIENA_BACKUP_DIR="$DIR" ${SIENA_BACKUP_OFFSITE_CMD:+SIENA_BACKUP_OFFSITE_CMD="$SIENA_BACKUP_OFFSITE_CMD"} "$ROOT/deploy/siena/backup.sh"
fi
echo
echo "Listo. Los respaldos quedan en $DIR y el registro en $DIR/backup.log."
echo "Para ver el cron: $CRON_READ"
