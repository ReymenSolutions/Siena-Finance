#!/bin/sh
# Sets up the daily encrypted backup (backup.sh) in cron, once.
#
#   ./deploy/siena/install-backup-cron.sh age1…tu-llave-publica
#
# - The argument is the PUBLIC key (age1…, 62 characters): it is not secret and cannot decrypt
#   anything. The private key stays on your computer, never on the VPS.
#   No key yet? ./deploy/siena/install-backup-cron.sh --generate  makes one, shows the private
#   half once (copy it off the server) and installs the cron with the public half.
# - Safe to run again: it replaces its own line instead of adding another.
# - Runs every day at 03:15 and keeps 30 days (see README «Respaldos cifrados»).
# - If this user cannot reach Docker without sudo, the cron goes into root's crontab (it asks
#   for your sudo password now, once); the backup still reads the data as this user.
# - Off-site copy: set SIENA_BACKUP_OFFSITE_CMD when you run this and it is kept in the line.
# - It makes one backup now, so you see it works before trusting the cron.
set -eu
command -v age >/dev/null && command -v age-keygen >/dev/null || { echo "Instala age primero: sudo apt install age" >&2; exit 1; }

# --generate: makes the key pair here, so nobody retypes a 62-character key. The private key is shown
# once, to be copied OFF the server; this script deletes it from the server once you confirm.
if [ "${1:-}" = "--generate" ]; then
  # age-keygen will not overwrite a file, so the key goes into a private temporary folder.
  KEYDIR="$(mktemp -d)"
  trap 'rm -rf "$KEYDIR"' EXIT
  chmod 700 "$KEYDIR"
  KEYFILE="$KEYDIR/key.txt"
  age-keygen -o "$KEYFILE" >/dev/null 2>&1 || { echo "No pude crear la llave con age-keygen." >&2; exit 1; }
  RECIPIENT="$(age-keygen -y "$KEYFILE")"
  echo "=============================================================="
  echo "LLAVE PRIVADA — cópiala AHORA a tu gestor de contraseñas o a"
  echo "una nota protegida. NO la captures, NO la compartas con nadie."
  echo "Sin ella no podrás abrir ningún respaldo."
  echo "=============================================================="
  grep '^AGE-SECRET-KEY-' "$KEYFILE"
  echo "=============================================================="
  ANSWER=""
  while [ "$ANSWER" != "GUARDADA" ]; do
    printf 'Cuando ya la hayas guardado fuera del servidor, escribe GUARDADA y Enter: '
    # From the terminal even when the script is piped; plain stdin when there is no terminal.
    { read -r ANSWER < /dev/tty; } 2>/dev/null || read -r ANSWER || { echo >&2; echo 'No pude leer tu respuesta; no se instaló nada.' >&2; exit 1; }
  done
  rm -rf "$KEYDIR"
  # Clears the screen so the private key does not stay in the terminal's scroll.
  printf '\033c'
  echo "Llave privada borrada del servidor. La pública es: $RECIPIENT"
else
  RECIPIENT="$(printf '%s' "${1:-${SIENA_BACKUP_AGE_RECIPIENT:-}}" | tr -d '[:space:]')"
fi

# age public keys: «age1» + 58 characters (bech32), and it must be one age really accepts
# (a mistyped character fails the key's own checksum).
if ! printf '%s' "$RECIPIENT" | grep -Eq '^age1[02-9ac-hj-np-z]{58}$'; then
  echo "La llave no es válida. Una llave pública de age empieza con age1 y mide 62 caracteres," >&2
  echo "sin espacios (cuidado: el 1 no es la letra l). No uses el texto de ejemplo ni la llave privada." >&2
  echo "Para no teclearla, deja que el script la cree por ti:  ./deploy/siena/install-backup-cron.sh --generate" >&2
  exit 1
fi
if ! printf 'x' | age -r "$RECIPIENT" >/dev/null 2>&1; then
  echo "age no acepta esa llave: hay un carácter mal copiado. Cópiala y pégala (no la teclees)," >&2
  echo "o deja que el script cree una nueva:  ./deploy/siena/install-backup-cron.sh --generate" >&2
  exit 1
fi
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
