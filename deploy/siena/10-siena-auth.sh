#!/bin/sh
# Builds the Basic Auth file from SIENA_USER / SIENA_PASSWORD at container start,
# so no credential is ever baked into the image or committed to git.
set -eu
if [ -z "${SIENA_USER:-}" ] || [ -z "${SIENA_PASSWORD:-}" ]; then
  echo "siena: SIENA_USER y SIENA_PASSWORD son obligatorios (ver deploy/siena/.env.example)" >&2
  exit 1
fi
# SHA-512 crypt via BusyBox (bundled in the nginx Alpine image; nginx verifies it with crypt()).
printf '%s:%s\n' "$SIENA_USER" "$(printf '%s' "$SIENA_PASSWORD" | cryptpw -m sha512)" > /etc/nginx/.htpasswd
chmod 640 /etc/nginx/.htpasswd
chown root:nginx /etc/nginx/.htpasswd
