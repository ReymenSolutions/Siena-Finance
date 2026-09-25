#!/usr/bin/env bash
# Muestra qué publica sitios en este VPS, para elegir la guía correcta del README.
# Solo lee información; no cambia nada.
set -u
echo "== Puertos 80/443 =="
(ss -ltnp 2>/dev/null || netstat -ltnp 2>/dev/null) | grep -E ':(80|443)\s' || echo "nada escuchando en 80/443"
echo
echo "== Servicios web =="
for s in nginx caddy apache2 httpd traefik; do
  if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet "$s" 2>/dev/null; then echo "$s: activo (systemd)"; fi
done
echo
if command -v docker >/dev/null 2>&1; then
  echo "== Contenedores Docker =="
  docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}' 2>/dev/null || echo "docker instalado, sin permisos (usa sudo)"
  echo
  docker ps --format '{{.Image}}' 2>/dev/null | grep -iE 'traefik|caddy|nginx-proxy|jwilder|coolify|portainer|nginx-proxy-manager|jc21' \
    && echo "(arriba: proxy/gestor detectado)"
else
  echo "Docker no está instalado."
fi
echo
[ -d /etc/nginx/sites-enabled ] && { echo "== Sitios nginx =="; ls /etc/nginx/sites-enabled; }
[ -f /etc/caddy/Caddyfile ] && echo "== Caddyfile encontrado: /etc/caddy/Caddyfile =="
exit 0
