# Desplegar Siena en el VPS (siena.reymen.mx)

Siena web es la misma app de `apps/mobile` compilada para navegador. En el teléfono se abre en Safari o Chrome y se instala en la pantalla de inicio (PWA). Junto a ella corre `siena-relay`, la API para tus teléfonos y navegadores (sesiones, Atajos de iOS, sincronización cifrada, precios e IA).

- **Privacidad:** tus datos financieros viven en cada dispositivo. El servidor guarda solo lo necesario (sesiones y tokens en hash, compras pendientes de Atajos, copias **cifradas** de sincronización que no puede leer). Ver [docs/security.md](../../docs/security.md).
- **Acceso:** página de inicio de sesión con contraseña; la sesión vive en una cookie `HttpOnly` que expira. La contraseña nunca se guarda: solo su hash scrypt en `.env`.
- **HTTPS obligatorio:** el relay rechaza HTTP plano y la app necesita un sitio seguro para su base de datos local. El HTTPS lo pone el proxy del VPS.

## 1. DNS

En el panel donde administras `reymen.mx`, crea un registro:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| A | `siena` | IP pública del VPS |

## 2. Código y secretos (en el VPS)

```sh
git clone https://github.com/ReymenSolutions/Siena-Finance.git /opt/siena
cd /opt/siena
git checkout claude/trusting-davinci-j35r40   # o main cuando se fusione
cp deploy/siena/.env.example deploy/siena/.env
chmod 600 deploy/siena/.env
```

Edita `deploy/siena/.env`:

1. `SIENA_PUBLIC_ORIGIN=https://siena.reymen.mx`
2. `SIENA_RELAY_PAIRING_CODE=` el resultado de `openssl rand -base64 24`.
3. `SIENA_WEB_PASSWORD_HASH`: construye primero el relay y genera el hash (la contraseña se escribe sin eco y no queda en el historial):

   ```sh
   docker compose -f deploy/siena/docker-compose.yml build relay
   read -rs P && printf "%s" "$P" | docker compose -f deploy/siena/docker-compose.yml run --rm -T relay node relay.mjs hash-password; unset P
   ```

   Pega el resultado **entre comillas simples**: `SIENA_WEB_PASSWORD_HASH='scrypt$131072$8$1$…'`. Usa una contraseña larga (una frase de 4 o más palabras) que no uses en otro sitio.
4. Opcionales: `ANTHROPIC_API_KEY` (IA) y `SIENA_MARKET_FINNHUB_KEY` (precios en tiempo real).

El `.env` nunca entra a git (`.gitignore`) ni a las imágenes Docker (`.dockerignore`). El contenedor web no recibe ningún secreto; el relay recibe solo sus variables.

## 3. Arrancar

Requiere Docker con el plugin Compose.

```sh
docker compose -f deploy/siena/docker-compose.yml up -d --build
curl -s http://127.0.0.1:8090/healthz          # debe responder: ok
```

Solo `siena-web` publica un puerto, y solo en `127.0.0.1:8090`: nada queda expuesto por sí mismo. Los contenedores corren sin root, con el sistema de archivos de solo lectura, sin capacidades de Linux y con `no-new-privileges`.

Si Docker Hub responde `429 Too Many Requests`, usa los mirrors:

```sh
docker compose -f deploy/siena/docker-compose.yml build \
  --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim \
  --build-arg NGINX_IMAGE=mirror.gcr.io/nginxinc/nginx-unprivileged:1.27-alpine
docker compose -f deploy/siena/docker-compose.yml up -d
```

## 4. Publicar `https://siena.reymen.mx`

Averigua qué usa el VPS para publicar sitios (`sudo ./deploy/siena/detect.sh`) y sigue **solo** la opción que corresponda. En todas, el proxy debe:

- redirigir HTTP → HTTPS;
- **sobrescribir** `X-Forwarded-Proto` con `https` y `X-Real-IP` con la IP real del cliente (el relay los usa para exigir HTTPS y limitar intentos por IP; si el proxy dejara pasar los del cliente, se podrían falsificar);
- permitir cuerpos de hasta 30 MB (sincronización) y esperas de hasta 120 s (IA);
- no quitar las cabeceras de seguridad que pone Siena (CSP, HSTS, `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy`). Sin las dos últimas la base de datos local no arranca.

### A) nginx instalado en el servidor

`/etc/nginx/sites-available/siena.reymen.mx`:

```nginx
server {
    listen 80;
    server_name siena.reymen.mx;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl http2;
    server_name siena.reymen.mx;
    # (certbot añade aquí ssl_certificate y ssl_certificate_key)
    server_tokens off;
    client_max_body_size 30m;
    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 130s;
    }
}
```

```sh
sudo ln -s /etc/nginx/sites-available/siena.reymen.mx /etc/nginx/sites-enabled/
sudo certbot --nginx -d siena.reymen.mx        # certificado HTTPS gratuito
sudo nginx -t && sudo systemctl reload nginx
```

### B) Caddy

Agrega a `/etc/caddy/Caddyfile` y recarga (`sudo systemctl reload caddy`). Caddy obtiene el certificado y redirige a HTTPS solo.

```caddy
siena.reymen.mx {
    request_body {
        max_size 30MB
    }
    reverse_proxy 127.0.0.1:8090 {
        header_up X-Forwarded-Proto https
        header_up X-Real-IP {remote_host}
        transport http {
            read_timeout 130s
        }
    }
}
```

### C) Traefik (en Docker)

Crea `deploy/siena/docker-compose.override.yml`, ajustando la red y el `certresolver` a los que ya usa tu Traefik (Traefik ya envía `X-Forwarded-Proto` y `X-Real-Ip` correctos):

```yaml
services:
  siena:
    ports: !reset []
    networks: [default, proxy]
    labels:
      - traefik.enable=true
      - traefik.http.routers.siena.rule=Host(`siena.reymen.mx`)
      - traefik.http.routers.siena.entrypoints=websecure
      - traefik.http.routers.siena.tls.certresolver=letsencrypt
      - traefik.http.services.siena.loadbalancer.server.port=8080
networks:
  proxy:
    external: true
```

Y en el entrypoint `web` de Traefik, la redirección a `websecure`.

### D) Nginx Proxy Manager, Coolify o Portainer

Crea un *proxy host* para `siena.reymen.mx` hacia `http://127.0.0.1:8090` (o hacia el contenedor `siena-web`, puerto `8080`), con certificado Let's Encrypt, «Force SSL» y HSTS.

## 5. Firewall y SSH (una vez)

Solo deben quedar abiertos 80, 443 y SSH. Con `ufw`:

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw enable
sudo ss -tlnp        # comprueba: nada escuchando en 0.0.0.0 salvo 22, 80 y 443
```

Docker publica puertos por su cuenta (salta `ufw`); por eso el compose solo publica en `127.0.0.1`. No agregues `ports:` al relay.

SSH con llave y sin contraseña ni root (primero comprueba que entras con tu llave desde otra terminal):

```sh
# /etc/ssh/sshd_config.d/siena.conf
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers tu-usuario
```

```sh
sudo sshd -t && sudo systemctl reload ssh
sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades
```

## 6. Respaldos cifrados

El relay guarda sesiones (en hash), integraciones, compras pendientes y las copias cifradas de sincronización. Se respalda con `backup.sh`, cifrado con [age](https://age-encryption.org) a una **llave pública**: la privada vive fuera del VPS.

En **tu computadora** (no en el VPS):

```sh
age-keygen -o ~/.config/siena/backup-key.txt    # guarda también una copia offline
grep 'public key' ~/.config/siena/backup-key.txt
```

En el VPS (`sudo apt install age`), un cron diario:

```sh
# crontab -e
15 3 * * * cd /opt/siena && SIENA_BACKUP_AGE_RECIPIENT=age1… SIENA_BACKUP_DIR=/var/backups/siena ./deploy/siena/backup.sh >> /var/log/siena-backup.log 2>&1
```

- Retención: 30 días (`SIENA_BACKUP_KEEP_DAYS`).
- Copia fuera del VPS: `SIENA_BACKUP_OFFSITE_CMD='rclone copy "$1" remoto:siena-backups'` (o `scp`).
- **Prueba de restauración (mensual)**: descarga el último respaldo a tu computadora y ejecuta `./deploy/siena/restore-check.sh ~/.config/siena/backup-key.txt siena-relay-….db.age`. Debe terminar con «RESTAURABLE: sí».

Tus datos financieros viven en tus dispositivos: respáldalos también desde la app (**Copia de seguridad** → Exportar) o con la sincronización cifrada.

## 7. En el teléfono

1. Abre `https://siena.reymen.mx` e inicia sesión.
2. **iPhone:** en Safari toca Compartir → «Agregar a pantalla de inicio». **Android:** en Chrome toca el menú ⋮ → «Instalar app».
3. En la app de iPhone: **Configuración → Servidor Siena**, escribe `https://siena.reymen.mx` y el código de emparejamiento.

## Rutas del relay

| Ruta | Qué hace | Autenticación |
| --- | --- | --- |
| `/api/auth/` | Inicio y cierre de sesión web, sesiones activas, alertas, borrado de datos | Contraseña / sesión / teléfono emparejado |
| `/api/shortcuts/` | Atajos de iOS (compras con Apple Pay) e integraciones | Token del Atajo (solo crear compras) / teléfono |
| `/api/sync/` | Sincronización cifrada y espacios compartidos | Sesión / teléfono / invitación a un espacio |
| `/api/market/` | Precios y tipos de cambio | Sesión / teléfono |
| `/api/ai/` | Siena IA | Sesión / teléfono |

## Actualizar

```sh
cd /opt/siena && git pull
docker compose -f deploy/siena/docker-compose.yml up -d --build
```

Actualiza siempre **web y relay juntos** (el formato de la sincronización cifrada cambia entre versiones).

## Cambiar la contraseña o rotar secretos

- **Contraseña web:** genera un hash nuevo (paso 2.3), reemplázalo en `.env` y `docker compose -f deploy/siena/docker-compose.yml up -d`. Después cierra las demás sesiones en **Configuración → Sesiones activas**.
- **Código de emparejamiento:** reemplázalo en `.env` y reinicia. Los teléfonos ya emparejados siguen funcionando; revoca los que no reconozcas en Sesiones activas.
- **Claves de Anthropic o Finnhub:** rótalas en su consola, actualiza `.env` y reinicia.
- **Token de un Atajo:** en la app, Integraciones → Regenerar token (el anterior deja de servir al instante).
