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
# The container reads the volume as this user (a root cron passes the owner in SIENA_BACKUP_RUN_AS).
RUN_AS="${SIENA_BACKUP_RUN_AS:-$(id -u):$(id -g)}"
command -v age >/dev/null || { echo "Instala age (apt install age)" >&2; exit 1; }

umask 077
mkdir -p "$DIR"
WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

# The snapshot is written by a throwaway container that can only see the volume and the temp dir.
$DOCKER run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  --user "$RUN_AS" -v "$VOLUME:/data" -v "$WORK:/out" "$IMAGE" \
  node --disable-warning=ExperimentalWarning -e "
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync('/data/relay.db');
    db.exec(\"VACUUM INTO '/out/relay.db'\");
    const ok = new DatabaseSync('/out/relay.db', { readOnly: true }).prepare('PRAGMA integrity_check').get();
    if (Object.values(ok)[0] !== 'ok') { console.error('integrity_check falló'); process.exit(1); }
  "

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
