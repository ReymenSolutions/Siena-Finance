#!/bin/sh
# Proves a backup can be restored: that your age PRIVATE key (the one you saved off the server)
# opens the encrypted backup and that the database inside is intact.
#
#   ./deploy/siena/restore-check.sh --ask            (newest backup in /var/backups/siena)
#   ./deploy/siena/restore-check.sh --ask siena-relay-20260927T030000Z.db.age
#   ./deploy/siena/restore-check.sh ~/.config/siena/backup-key.txt siena-relay-….db.age
#
# - «--ask» asks for the private key with a hidden prompt (paste it from your password manager):
#   it is never written anywhere except a private temp folder that is deleted at the end, and
#   it does not stay in the shell history.
# - Without Node.js on this machine it uses the relay's Docker image (the VPS case).
# - Decrypts to a private temp dir, checks SQLite integrity and that the expected tables are
#   there, prints a summary without any secret or content, and deletes the decrypted copy.
#   It never touches the running server.
set -eu
KEY="${1:?uso: restore-check.sh --ask [respaldo.db.age]   (o: <llave-privada-age> <respaldo.db.age>)}"
command -v age >/dev/null || { echo "Instala age (sudo apt install age)" >&2; exit 1; }
umask 077
WORK="$(mktemp -d)"
trap 'stty echo 2>/dev/null || true; rm -rf "$WORK"' EXIT

# The backup: the one named, or the newest in the backup folder.
FILE="${2:-}"
if [ -z "$FILE" ]; then
  DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
  FILE="$(ls -1t "$DIR"/siena-relay-*.db.age 2>/dev/null | head -n 1 || true)"
  [ -n "$FILE" ] || { echo "No encontré respaldos en $DIR. Indica el archivo .db.age." >&2; exit 1; }
fi
[ -f "$FILE" ] || { echo "No existe el respaldo: $FILE" >&2; exit 1; }
echo "Respaldo: $FILE"

if [ "$KEY" = "--ask" ]; then
  KEYFILE="$WORK/key.txt"
  printf 'Pega tu llave PRIVADA (AGE-SECRET-KEY-…; no se verá al pegar) y Enter: '
  stty -echo 2>/dev/null || true
  { read -r SECRET < /dev/tty; } 2>/dev/null || read -r SECRET
  stty echo 2>/dev/null || true
  echo
  # Copying from a terminal that wrapped the line leaves spaces or breaks inside the key: drop them.
  SECRET="$(printf '%s' "$SECRET" | tr -d '[:space:]')"
  case "$SECRET" in AGE-SECRET-KEY-*) ;; *) echo "Eso no parece una llave privada de age (empieza con AGE-SECRET-KEY-)." >&2; exit 1 ;; esac
  # A private key is AGE-SECRET-KEY- plus 59 characters (74 in all); less means the paste was cut.
  if [ "${#SECRET}" -ne 74 ]; then
    echo "La llave mide ${#SECRET} caracteres y debe medir 74: quedó cortada o con de más. Cópiala completa de tu gestor de contraseñas." >&2
    exit 1
  fi
  printf '%s\n' "$SECRET" > "$KEYFILE"
  SECRET=""
  KEY="$KEYFILE"
fi

age -d -i "$KEY" -o "$WORK/relay.db" "$FILE" || { echo "No se pudo abrir el respaldo con esa llave. ¿Es la llave que se creó junto con el cron?" >&2; exit 1; }

CHECK='
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.argv[1], { readOnly: true });
  const integrity = Object.values(db.prepare("PRAGMA integrity_check").get())[0];
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = \u0027table\u0027").all().map((t) => t.name));
  const required = ["devices", "integrations", "inbox", "seen_events", "vaults", "spaces", "space_members", "audit"];
  const missing = required.filter((t) => !tables.has(t));
  const count = (t) => db.prepare("SELECT COUNT(*) AS n FROM " + t).get().n;
  console.log("integridad:", integrity);
  console.log("tablas faltantes:", missing.length ? missing.join(", ") : "ninguna");
  console.log("dispositivos activos:", db.prepare("SELECT COUNT(*) AS n FROM devices WHERE revoked_at IS NULL").get().n);
  console.log("cuentas:", tables.has("users") ? count("users") : 0, "· versiones de sincronización:", count("vaults"), "· espacios:", count("spaces"), "· eventos de auditoría:", count("audit"));
  if (integrity !== "ok" || missing.length) process.exit(1);
  console.log("RESTAURABLE: sí");
'
if command -v node >/dev/null 2>&1; then
  node --disable-warning=ExperimentalWarning -e "$CHECK" "$WORK/relay.db"
else
  # No Node here (the VPS): the relay's own image reads the decrypted copy, read-only and offline.
  DOCKER=docker
  docker info >/dev/null 2>&1 || DOCKER="sudo docker"
  IMAGE="${SIENA_RELAY_IMAGE:-siena-relay:latest}"
  $DOCKER run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
    --user "$(id -u):$(id -g)" -v "$WORK:/check:ro" "$IMAGE" \
    node --disable-warning=ExperimentalWarning -e "$CHECK" /check/relay.db
fi
