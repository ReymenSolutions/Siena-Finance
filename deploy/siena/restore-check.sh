#!/bin/sh
# Proves a backup can be restored. Run it where the age PRIVATE key lives (your
# computer, not the VPS), e.g. monthly:
#   ./deploy/siena/restore-check.sh ~/.config/siena/backup-key.txt siena-relay-20260927T030000Z.db.age
#
# Decrypts to a private temp dir, checks SQLite integrity and that the expected
# tables are there, prints a summary without any secret or content, and deletes
# the decrypted copy. It never touches the running server.
set -eu
KEY="${1:?uso: restore-check.sh <llave-privada-age> <respaldo.db.age>}"
FILE="${2:?uso: restore-check.sh <llave-privada-age> <respaldo.db.age>}"
command -v age >/dev/null || { echo "Instala age" >&2; exit 1; }
command -v node >/dev/null || { echo "Necesitas Node.js 22+" >&2; exit 1; }
umask 077
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
age -d -i "$KEY" -o "$WORK/relay.db" "$FILE"
node --disable-warning=ExperimentalWarning -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(process.argv[1], { readOnly: true });
  const integrity = Object.values(db.prepare('PRAGMA integrity_check').get())[0];
  const tables = new Set(db.prepare(\"SELECT name FROM sqlite_master WHERE type = 'table'\").all().map((t) => t.name));
  const required = ['devices', 'integrations', 'inbox', 'seen_events', 'vaults', 'spaces', 'space_members', 'audit'];
  const missing = required.filter((t) => !tables.has(t));
  const count = (t) => db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n;
  console.log('integridad:', integrity);
  console.log('tablas faltantes:', missing.length ? missing.join(', ') : 'ninguna');
  console.log('dispositivos activos:', db.prepare('SELECT COUNT(*) AS n FROM devices WHERE revoked_at IS NULL').get().n);
  console.log('versiones de sincronización:', count('vaults'), '· espacios:', count('spaces'), '· eventos de auditoría:', count('audit'));
  if (integrity !== 'ok' || missing.length) process.exit(1);
  console.log('RESTAURABLE: sí');
" "$WORK/relay.db"
