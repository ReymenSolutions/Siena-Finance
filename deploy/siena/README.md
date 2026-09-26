# Desplegar Siena web en el VPS (siena.reymen.mx)

Siena web es la misma app de `apps/mobile` compilada para navegador. En el teléfono se abre en Safari o Chrome y se instala en la pantalla de inicio (PWA).

- **Privacidad:** el servidor solo entrega la app. Tus datos financieros se guardan en el navegador de cada dispositivo y nunca llegan al VPS.
- **Acceso:** protegido con usuario y contraseña (Basic Auth). Las credenciales viven solo en `deploy/siena/.env` del VPS.
- **HTTPS obligatorio:** el navegador solo habilita la base de datos local en un sitio seguro. El HTTPS lo pone el proxy que ya usa el VPS.

## 1. DNS

En el panel donde administras `reymen.mx`, crea un registro:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| A | `siena` | IP pública del VPS |

## 2. Código y credenciales (en el VPS)

```sh
git clone https://github.com/ReymenSolutions/Siena-Finance.git /opt/siena
cd /opt/siena
git checkout claude/trusting-davinci-j35r40   # o main cuando se fusione
cp deploy/siena/.env.example deploy/siena/.env
nano deploy/siena/.env                         # SIENA_USER y SIENA_PASSWORD
chmod 600 deploy/siena/.env
```

## 3. Arrancar el contenedor

Requiere Docker con el plugin Compose.

```sh
docker compose -f deploy/siena/docker-compose.yml up -d --build
curl -s http://127.0.0.1:8090/healthz          # debe responder: ok
```

El contenedor escucha solo en `127.0.0.1:8090`, así que no queda expuesto por sí mismo. La primera compilación tarda unos minutos.

Si Docker Hub responde `429 Too Many Requests`, usa el mirror de Google:

```sh
docker compose -f deploy/siena/docker-compose.yml build \
  --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim \
  --build-arg NGINX_IMAGE=mirror.gcr.io/library/nginx:1.27-alpine
docker compose -f deploy/siena/docker-compose.yml up -d
```

## 4. Publicar `https://siena.reymen.mx`

Primero averigua qué usa el VPS para publicar sitios:

```sh
sudo ./deploy/siena/detect.sh
```

Luego sigue **solo** la opción que corresponda.

### A) nginx instalado en el servidor

`/etc/nginx/sites-available/siena.reymen.mx`:

```nginx
server {
    listen 80;
    server_name siena.reymen.mx;
    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

```sh
sudo ln -s /etc/nginx/sites-available/siena.reymen.mx /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d siena.reymen.mx        # certificado HTTPS gratuito
```

### B) Caddy

Agrega a `/etc/caddy/Caddyfile` y recarga (`sudo systemctl reload caddy`). Caddy obtiene el certificado solo.

```caddy
siena.reymen.mx {
    reverse_proxy 127.0.0.1:8090
}
```

### C) Traefik (en Docker)

Crea `deploy/siena/docker-compose.override.yml`, ajustando la red y el `certresolver` a los que ya usa tu Traefik:

```yaml
services:
  siena:
    ports: !reset []
    networks: [proxy]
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

### D) Nginx Proxy Manager, Coolify o Portainer

Crea un *proxy host* para `siena.reymen.mx` hacia `http://127.0.0.1:8090` (o hacia el contenedor `siena-web`, puerto `8080`), con certificado Let's Encrypt y «Force SSL».

## 5. En el teléfono

1. Abre `https://siena.reymen.mx` e inicia sesión con el usuario y la contraseña.
2. **iPhone:** en Safari toca Compartir → «Agregar a pantalla de inicio». **Android:** en Chrome toca el menú ⋮ → «Instalar app».

## Atajos de iOS (Apple Pay)

El `docker-compose.yml` levanta también `siena-relay`, el buzón donde tus atajos de iPhone dejan las compras. Así se registran sin abrir Siena (ver `docs/apple-pay-shortcuts.md`).

1. En `deploy/siena/.env` define el código de emparejamiento:

   ```sh
   echo "SIENA_RELAY_PAIRING_CODE=$(openssl rand -base64 24)" >> deploy/siena/.env
   ```

2. `docker compose -f deploy/siena/docker-compose.yml up -d --build`.
3. El relay no publica puertos. Se llega a él por `https://siena.reymen.mx/api/shortcuts/`, sin Basic Auth, porque usa sus propios tokens.
4. **HTTPS es obligatorio**: el relay rechaza cualquier petición cuyo proxy no envíe `X-Forwarded-Proto: https`. Con las configuraciones de la sección 4 esto ya ocurre.
5. En Siena: **Configuración → Integraciones → iOS Shortcuts**. Escribe `https://siena.reymen.mx` y el código, elige la cuenta y copia el token (se muestra una sola vez).

Los datos del relay (dispositivos y tokens en hash, compras pendientes hasta que el teléfono las descarga) viven en el volumen `siena-relay-data`. Las compras entregadas se borran; los ids de evento se guardan 30 días para evitar duplicados.

## Precios, Siena IA y sincronización

El mismo relay atiende, solo para teléfonos emparejados (**Configuración → Servidor Siena**):

| Ruta | Qué hace | Variables en `deploy/siena/.env` |
| --- | --- | --- |
| `/api/market/` | Precios de acciones y tipos de cambio (ver `docs/market-data.md`) | Opcional: `SIENA_MARKET_FINNHUB_KEY`. Sin ella usa Stooq y Frankfurter. |
| `/api/ai/` | Registro con frase libre, lectura de recibos y «Pregúntale a Siena» (ver `docs/ai-system.md`) | `ANTHROPIC_API_KEY`. Sin ella la IA aparece como no disponible. |
| `/api/sync/` | Sincronización cifrada entre tus dispositivos y espacios compartidos con otras personas (ver `docs/adr/0002-encrypted-sync.md`) | Ninguna. El servidor solo guarda datos cifrados que no puede leer. Quien recibe una invitación no necesita tu código de emparejamiento y solo accede a ese espacio. |

Las claves se escriben directamente en el `.env` del servidor (nunca en la app ni en el repositorio) y se aplican con `docker compose -f deploy/siena/docker-compose.yml up -d`.

## Actualizar

```sh
cd /opt/siena && git pull
docker compose -f deploy/siena/docker-compose.yml up -d --build
```

Actualizar no toca los datos del teléfono.

## Importante

- Los datos viven en el navegador de cada dispositivo. Si borras los datos del sitio o desinstalas la app web, se pierden. El backup JSON está pendiente.
- Para cambiar la contraseña: edita `.env` y ejecuta `docker compose -f deploy/siena/docker-compose.yml up -d`.
- Cabeceras que el proxy **no debe quitar**: `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy`. Sin ellas la base de datos local no arranca y la app muestra «No pudimos abrir tus datos».
