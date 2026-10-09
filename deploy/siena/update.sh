#!/bin/sh
# Updates Siena on the VPS: pulls the latest code and rebuilds web + relay together.
#
#   cd /opt/siena && ./deploy/siena/update.sh
#
# - Data lives in the siena-relay-data volume and is kept.
# - Only siena-web and siena-relay are touched; other projects on the VPS are not.
# - Adds docker-compose.nginx-proxy.yml when .env sets SIENA_DOMAIN (README, option D).
# - Uses sudo for docker when the current user cannot reach the docker socket.
set -eu
cd "$(dirname "$0")/../.."

ENV_FILE=deploy/siena/.env
[ -f "$ENV_FILE" ] || { echo "Falta $ENV_FILE (cópialo de deploy/siena/.env.example)." >&2; exit 1; }

set -- --env-file "$ENV_FILE" -f deploy/siena/docker-compose.yml
if grep -Eq '^SIENA_DOMAIN=.+' "$ENV_FILE"; then
  set -- "$@" -f deploy/siena/docker-compose.nginx-proxy.yml
fi

DOCKER=docker
docker info >/dev/null 2>&1 || DOCKER="sudo docker"

echo "→ Bajando cambios…"
git pull --ff-only

echo "→ Construyendo y reiniciando Siena (web + relay)…"
$DOCKER compose "$@" up -d --build

$DOCKER compose "$@" ps
echo "✓ Siena actualizado a $(git log -1 --format='%h %s')"
