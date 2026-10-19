#!/bin/sh
# Encrypted backup of the Siena relay database (devices and sessions as hashes,
# Shortcut integrations, pending purchases, encrypted sync envelopes, audit).
#
# Run on the VPS from cron/systemd (see README «Respaldos»):
#   SIENA_BACKUP_AGE_RECIPIENT=age1… SIENA_BACKUP_DIR=/var/backups/siena ./deploy/siena/backup.sh
#
# - Consistent snapshot with SQLite's VACUUM INTO (the relay keeps running).
# - Encrypted with age to a PUBLIC key; the private key lives off the VPS, so a
#   stolen server or backup disk cannot read the backups.
# - Keeps SIENA_BACKUP_KEEP_DAYS days (default 30).
# - Optional off-site copy: SIENA_BACKUP_OFFSITE_CMD is run with the file path
#   as $1 (e.g. 'rclone copy "$1" remoto:siena-backups').
set -eu
: "${SIENA_BACKUP_AGE_RECIPIENT:?define SIENA_BACKUP_AGE_RECIPIENT (llave pública age1…)}"
DIR="${SIENA_BACKUP_DIR:-/var/backups/siena}"
KEEP="${SIENA_BACKUP_KEEP_DAYS:-30}"
VOLUME="${SIENA_RELAY_VOLUME:-siena_siena-relay-data}"
IMAGE="${SIENA_RELAY_IMAGE:-siena-relay:latest}"
# Docker: directly, or with sudo when this user cannot reach the socket (the same rule as update.sh).
DOCKER=docker
docker info >/dev/null 2>&1 || DOCKER="sudo docker"
command -v age >/dev/null || { echo "Instala age (apt install age)" >&2; exit 1; }

umask 077
mkdir -p "$DIR"
WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

# The snapshot is made by a throwaway container that runs as the image's own user (the owner of the
# volume), offline and read-only, with a memory-backed /tmp. The finished copy leaves through stdout
# into the private temp folder, so no permission of a host folder can get in the way.
# OPS-002: the source is validated before anything is encrypted or any old copy is deleted: the volume
# must already exist (Docker would silently create an empty one), the database must exist (opened
# read-only: SQLite must not create an empty file) and it must hold the relay tables with the
# expected schema. Any failure stops the script (set -e) before the retention step.
$DOCKER volume inspect "$VOLUME" >/dev/null 2>&1 || { echo "El volumen '$VOLUME' no existe; no se respaldó nada ni se borró ninguna copia." >&2; exit 1; }
$DOCKER run --rm --network none --read-only --tmpfs "/tmp:size=${SIENA_BACKUP_TMP_SIZE:-2g}" --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$VOLUME:/data" "$IMAGE" \
  node --disable-warning=ExperimentalWarning -e "
    const fs = require('node:fs');
    const { DatabaseSync } = require('node:sqlite');
    const src = process.env.SIENA_SNAPSHOT_SRC || '/data/relay.db';
    const dst = process.env.SIENA_SNAPSHOT_DST || '/tmp/relay.db';
    if (!fs.existsSync(src)) { console.error('No existe ' + src + ' en el volumen; no es la base del relay.'); process.exit(1); }
    const live = new DatabaseSync(src, { readOnly: true });
    const have = new Set(live.prepare(\"SELECT name FROM sqlite_master WHERE type = 'table'\").all().map((t) => t.name));
    const required = ['devices', 'integrations', 'inbox', 'seen_events', 'vaults', 'spaces', 'space_members', 'audit'];
    const missing = required.filter((t) => !have.has(t));
    if (missing.length) { console.error('La base no parece la del relay; faltan tablas: ' + missing.join(', ')); process.exit(1); }
    live.close();
    const db = new DatabaseSync(src);
    db.exec(\"VACUUM INTO '\" + dst + \"'\");
    const ok = new DatabaseSync(dst, { readOnly: true }).prepare('PRAGMA integrity_check').get();
    if (Object.values(ok)[0] !== 'ok') { console.error('integrity_check falló'); process.exit(1); }
    fs.createReadStream(dst).pipe(process.stdout);
  " > "$WORK/relay.db"
[ -s "$WORK/relay.db" ] || { echo "El respaldo salió vacío; no se guardó nada." >&2; exit 1; }

OUT="$DIR/siena-relay-$STAMP.db.age"
age -r "$SIENA_BACKUP_AGE_RECIPIENT" -o "$OUT" "$WORK/relay.db"
chmod 600 "$OUT"
[ -z "${SIENA_BACKUP_RUN_AS:-}" ] || chown "$SIENA_BACKUP_RUN_AS" "$OUT"
echo "Respaldo cifrado: $OUT ($(wc -c < "$OUT") bytes)"

if [ -n "${SIENA_BACKUP_OFFSITE_CMD:-}" ]; then
  sh -c "$SIENA_BACKUP_OFFSITE_CMD" -- "$OUT"
fi

# Retention.
find "$DIR" -maxdepth 1 -name 'siena-relay-*.db.age' -type f -mtime "+$KEEP" -delete
