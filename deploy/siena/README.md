# Desplegar Siena en el VPS (siena.reymen.mx)

Siena web es la misma app de `apps/mobile` compilada para navegador. En el teléfono se abre en Safari o Chrome y se instala en la pantalla de inicio (PWA). Junto a ella corre `siena-relay`, la API para tus teléfonos y navegadores (sesiones, Atajos de iOS, sincronización cifrada, precios e IA).

- **Privacidad:** tus datos financieros viven en cada dispositivo. El servidor guarda solo lo necesario (sesiones y tokens en hash, compras pendientes de Atajos, copias **cifradas** de sincronización que no puede leer). Ver [docs/security.md](../../docs/security.md).
- **Acceso:** cada persona tiene su **propia cuenta** (correo y contraseña) y sus propios datos: nadie más en el servidor, ni el administrador, puede verlos. Página de inicio de sesión con mostrar/ocultar contraseña, «¿Olvidaste tu contraseña?», verificación en dos pasos opcional y bloqueo ante intentos fallidos. La sesión vive en una cookie `HttpOnly` que expira; las contraseñas solo se guardan como hash scrypt.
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
git checkout main
cp deploy/siena/.env.example deploy/siena/.env
chmod 600 deploy/siena/.env
```

Edita `deploy/siena/.env`:

1. `SIENA_PUBLIC_ORIGIN=https://siena.reymen.mx` (obligatorio para entrar con Face ID / llaves de acceso: su dominio es el de las passkeys).
2. `SIENA_SECRET_KEY=` (**obligatoria en producción**: sin ella el servidor no arranca) el resultado de `openssl rand -base64 32`. Cifra en reposo los datos de cada cuenta y las semillas de la verificación en dos pasos. **Guárdala también fuera del VPS**: sin ella, los datos guardados en el servidor no se pueden leer (docs/adr/0003).
3. Correo (recomendado, para «¿Olvidaste tu contraseña?», invitaciones y avisos): `SIENA_SMTP_URL=smtps://usuario:contraseña@smtp.tu-proveedor.com:465` y `SIENA_MAIL_FROM="Siena <no-reply@tu-dominio>"`. Sirve cualquier proveedor con SMTP (el de tu dominio, Gmail con contraseña de aplicación, Brevo, Amazon SES…). Sin correo, el administrador genera y comparte los enlaces desde la app.
4. Opcionales: `ANTHROPIC_API_KEY` (IA; ver «Activar la IA» abajo) y `SIENA_MARKET_FINNHUB_KEY` (precios en tiempo real).

**¿Ya tenías Siena con una sola contraseña?** Deja `SIENA_WEB_PASSWORD_HASH` como estaba y agrega `SIENA_ADMIN_EMAIL=tu@correo.com`. Al arrancar, esa contraseña pasa a ser la de tu cuenta de administrador (usuario: tu correo), con tus datos, tu copia cifrada y tus teléfonos de siempre. `SIENA_RELAY_PAIRING_CODE` ya no es necesario (los teléfonos inician sesión con correo); puedes dejarlo vacío.

El `.env` nunca entra a git (`.gitignore`) ni a las imágenes Docker (`.dockerignore`). El contenedor web no recibe ningún secreto; el relay recibe solo sus variables.

### Activar la IA

1. Crea una cuenta en https://console.anthropic.com, agrega saldo en *Billing* y crea una clave en *API keys*.
2. En el `.env`: `ANTHROPIC_API_KEY=sk-ant-…` (el modelo por defecto es `claude-sonnet-5-5`, económico; para más capacidad `SIENA_AI_MODEL=claude-opus-5-5` o `claude-opus-5`). Después `chmod 600 deploy/siena/.env`.
3. `./deploy/siena/update.sh`.
4. En la app: Administración → Inteligencia artificial → **Probar la IA**. Dice si la clave es válida, si hay saldo y si el modelo existe. Si la IA estaba pausada, desactiva «Pausar IA para todos». Ahí mismo ves el uso del mes (usos, quién más la usa, tokens y gasto estimado); el saldo real solo está en console.anthropic.com → Billing.

## 3. Arrancar

Requiere Docker con el plugin Compose.

```sh
docker compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml up -d --build
curl -s http://127.0.0.1:8090/healthz          # debe responder: ok
```

**Servidor nuevo: crea tu cuenta de administrador** (la contraseña se escribe sin eco y no queda en el historial; mínimo 12 caracteres):

```sh
read -rs P && printf "%s" "$P" | docker compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml run --rm -T relay node relay.mjs create-user tu@correo.com "Tu nombre" --admin; unset P
```

Después, en la app: **Configuración → Mi cuenta → Usuarios → Invitar a alguien**. Cada persona recibe un enlace (por correo o el que tú compartas) para elegir su nombre y contraseña.

Solo `siena-web` publica un puerto, y solo en `127.0.0.1:8090`: nada queda expuesto por sí mismo. Los contenedores corren sin root, con el sistema de archivos de solo lectura, sin capacidades de Linux y con `no-new-privileges`.

Si Docker Hub responde `429 Too Many Requests`, usa los mirrors:

```sh
docker compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml build \
  --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim \
  --build-arg NGINX_IMAGE=mirror.gcr.io/nginxinc/nginx-unprivileged:1.27-alpine
docker compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml up -d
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

### D) nginx-proxy + acme-companion (contenedores `nginxproxy/nginx-proxy`)

El proxy publica cada contenedor que tenga `VIRTUAL_HOST` y saca el certificado solo. Siena trae `docker-compose.nginx-proxy.yml` para eso.

1. Averigua la red del proxy y dónde guarda la configuración por dominio (`vhost.d`):

   ```sh
   docker inspect nginx-proxy -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{println}}{{end}}'
   docker inspect nginx-proxy -f '{{range .Mounts}}{{.Destination}} <- {{.Source}}{{println}}{{end}}' | grep vhost.d
   ```

2. En `deploy/siena/.env` agrega:

   ```sh
   SIENA_DOMAIN=siena.tu-dominio
   SIENA_LETSENCRYPT_EMAIL=tu@correo.com
   SIENA_PROXY_NETWORK=la-red-del-paso-1
   ```

3. Límites para Siena (sincronización de hasta 30 MB e IA de hasta 2 min). En la carpeta que apunta a `/etc/nginx/vhost.d` (paso 1), crea un archivo con el nombre exacto del dominio:

   ```sh
   sudo tee /RUTA/DE/vhost.d/siena.tu-dominio >/dev/null <<'CONF'
   client_max_body_size 30m;
   proxy_read_timeout 130s;
   proxy_send_timeout 130s;
   CONF
   ```

   Si `vhost.d` es un volumen de Docker sin carpeta visible, usa: `docker exec nginx-proxy sh -c 'printf "client_max_body_size 30m;\nproxy_read_timeout 130s;\nproxy_send_timeout 130s;\n" > /etc/nginx/vhost.d/siena.tu-dominio'`.

4. Arranca Siena con los dos archivos (en adelante, úsalos siempre juntos):

   ```sh
   docker compose --env-file deploy/siena/.env -f deploy/siena/docker-compose.yml -f deploy/siena/docker-compose.nginx-proxy.yml up -d --build
   ```

   En uno o dos minutos acme-companion obtiene el certificado. Revisa con `docker logs acme-companion --tail 30` y abre `https://siena.tu-dominio`.

### E) Nginx Proxy Manager, Coolify o Portainer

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

En el VPS (`sudo apt install age`), el script `install-backup-cron.sh` deja el cron diario (03:15) y hace un respaldo de prueba al instante. Recibe la llave **pública** (`age1…`); puedes volver a correrlo sin duplicar la línea:

```sh
cd /opt/siena && ./deploy/siena/install-backup-cron.sh age1…
```

¿Todavía no tienes llave? `./deploy/siena/install-backup-cron.sh --generate` la crea por ti, te muestra **una sola vez** la privada para que la copies a tu gestor de contraseñas (nunca la captures ni la compartas), la borra del servidor cuando escribes `GUARDADA` e instala el cron con la pública. Así no tecleas nada largo.

O a mano, un cron diario:

```sh
# crontab -e
15 3 * * * cd /opt/siena && SIENA_BACKUP_AGE_RECIPIENT=age1… SIENA_BACKUP_DIR=/var/backups/siena ./deploy/siena/backup.sh >> /var/log/siena-backup.log 2>&1
```

- En la app, **Administración → Estado del servidor** muestra el espacio libre en disco, las cuentas, los correos de las últimas 24 horas y lo que pesan las capturas de comentarios (se borran 7 días después de resolver el comentario, o a los 90 días).
- Retención: 30 días (`SIENA_BACKUP_KEEP_DAYS`).
- Copia fuera del VPS: `SIENA_BACKUP_OFFSITE_CMD='rclone copy "$1" remoto:siena-backups'` (o `scp`).
- **Prueba de restauración (mensual)**: en el VPS, `./deploy/siena/restore-check.sh --ask` abre el respaldo más reciente con tu llave **privada** (la pegas en un campo oculto; no queda guardada en ningún lado) y debe terminar con «RESTAURABLE: sí». También acepta el archivo: `restore-check.sh --ask siena-relay-….db.age`. Sin Node en la máquina usa la imagen de Docker del relay.

Tus datos financieros viven en tus dispositivos: respáldalos también desde la app (**Copia de seguridad** → Exportar) o con la sincronización cifrada.

## 6b. Cobros de Siena+ con tarjeta (Stripe)

**Tres formas de comprar Siena+** (la pantalla muestra solo las que tu servidor puede cobrar):
- **Suscripción** (tarjeta con Stripe): $49 al mes o $399 al año, **se renueva sola**.
- **Pago mensual**: **un mes** por un solo pago ($49), sin renovar (tarjeta con Stripe o Mercado Pago).
- **Pago único**: **un año** por un solo pago ($399) o **de por vida** si defines su precio con `SIENA_PRICE_LIFETIME` (por ejemplo `1499`; vacío: no se ofrece). Los pagos únicos se suman después del Siena+ que la persona ya tenga; «de por vida» deja Siena+ sin fecha de fin.

En **Administración → Ventas** ves el tablero: ingresos (netos de reembolsos) contra el periodo anterior, ingreso recurrente al mes, cuántas personas pagan, clientes y cuentas nuevas, reembolsos, bajas, conversión, gráficas por día, qué se vende, por dónde se paga y los últimos pagos. Cada cobro se guarda como una venta (monto y estado): lo que cobró el proveedor, **sin descontar comisiones ni impuestos**. El tablero empieza a contar desde que lo actualizas: lo anterior no se reconstruye.

Con Stripe, quien toca **Siena+ → Suscribirme con tarjeta** paga con tarjeta en la página de Stripe (Siena nunca ve la tarjeta) y, **cuando Stripe confirma el pago al servidor, su cuenta pasa sola a Siena+** hasta el final del periodo pagado; cada renovación lo extiende y, al cancelar, termina con el periodo. Sin las cuatro variables de abajo, todo sigue como antes (Siena+ solo con códigos o desde Usuarios).

**Empieza siempre en modo prueba** (el interruptor «Modo de prueba» del panel de Stripe): no se cobra dinero real y la tarjeta de prueba es `4242 4242 4242 4242` (cualquier fecha futura y CVC).

1. **Cuenta de Stripe** (stripe.com, México). Para cobrar de verdad tendrás que completar su verificación de negocio y cuenta bancaria; para probar no hace falta.
2. **Producto y precios** (Catálogo de productos → Agregar producto): «Siena+» con dos precios recurrentes en **MXN**, uno **mensual** ($49) y otro **anual** ($399). Copia el identificador de cada uno (`price_…`). La app muestra los precios que tenga Stripe; si un precio no es en MXN o no tiene el periodo correcto, ese plan no se ofrece y el servidor lo avisa en su registro.
3. **Llave de API** (Desarrolladores → Claves de API). Lo más seguro es una **clave restringida** (`rk_test_…`) con permiso de **escritura** en *Checkout Sessions* y *Customer portal*, y de **lectura** en *Subscriptions* y *Prices*; también sirve la clave secreta (`sk_test_…`). Es secreta: va solo en el `.env` del VPS (`chmod 600`), nunca en el repositorio, en capturas ni en mensajes.
4. **Webhook** (Desarrolladores → Webhooks → Agregar endpoint): URL `https://siena.reymen.mx/api/auth/v1/billing/webhook` y los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` y `charge.refunded` (los dos últimos alimentan el tablero de ventas y los reembolsos). Copia su **secreto de firma** (`whsec_…`): sin una firma válida, el servidor ignora cualquier llamada.
5. **Portal del cliente** (Configuración → Facturación → Portal del cliente → Activar): permite cambiar la tarjeta, ver facturas y **cancelar** (déjalo en «al final del periodo de facturación»).
6. En el `.env` del VPS agrega las cuatro variables (`.env.example` tiene la plantilla) y actualiza:

   ```sh
   cd /opt/siena && ./deploy/siena/update.sh
   docker logs --tail 20 siena-relay | grep Pagos    # «Pagos con Stripe activos (modo prueba)»
   ```
   En la app, **Administración → Estado del servidor** debe decir «Pagos con tarjeta: Activos con Stripe».
7. **Prueba** con una cuenta que no sea administradora: Siena+ → Suscribirse → paga con `4242…` → al volver verás «¡Gracias por suscribirte!» y el plan Siena+. En Stripe (Webhooks) cada evento debe salir con **200**. Prueba también Administrar suscripción → cancelar (Siena+ termina al final del periodo; si cancelas de inmediato desde el panel de Stripe, termina al instante).
8. **Pasar a real:** repite los pasos 2 a 4 con el interruptor en modo real (producto, clave y webhook son **distintos** en cada modo), cambia las cuatro variables y actualiza: el registro debe decir «modo REAL». Haz una compra tuya y cancélala/reembólsala desde el panel de Stripe.

Cómo se comporta:
- **Nada se concede al volver de la página de pago**: solo el aviso firmado de Stripe cambia el plan (la pantalla espera unos segundos a que llegue).
- Cada evento se procesa **una sola vez** y nunca hacia atrás en el tiempo; si algo falla a medias, Stripe reintenta durante días y el servidor lo procesa entonces.
- Si falla una renovación, la persona conserva Siena+ hasta que termina lo ya pagado; si Stripe se rinde, termina.
- Un **reembolso total** de un pago único (un mes, un año o de por vida) **quita sus días solo** y lo marca en Ventas; el de una **suscripción** solo se marca en Ventas: cancélala además en Stripe (eso envía `customer.subscription.deleted` y Siena+ termina). Una disputa no cancela nada sola.
- Desde Usuarios no puedes pasar a «Gratis» ni eliminar a alguien que **paga con tarjeta** (seguirían cobrándole): cancela primero su suscripción en Stripe. Los regalos del administrador y los códigos se suman a lo que paga.
- Siena guarda solo el identificador de cliente de Stripe y las fechas de la suscripción, y avisa por correo al activarse y al terminar.
- **Facturas y fiscal:** Siena no emite CFDI. Los impuestos y las obligaciones fiscales de cobrar son tuyos (revisa con tu contador, y las tarifas vigentes de Stripe México).
- Hoy es solo con **tarjeta y desde el navegador/PWA**. Si algún día se publica una app nativa en la App Store, las suscripciones digitales dentro de ella deberán usar las compras de Apple.

### Mercado Pago (un pago por periodo)

Es el complemento para quien no usa tarjeta o prefiere **OXXO, transferencia (SPEI) o saldo de Mercado Pago**. Cada pago compra **1 mes ($49), 1 año ($399) o de por vida** (si defines `SIENA_PRICE_LIFETIME`) de Siena+, **no se renueva solo** y se **suma después del Siena+ que la persona ya tenga**. Si activas también Stripe, la persona elige; si solo activas este, es la única opción. Mantén los precios de Stripe iguales a los de Siena (49 y 399) para que las dos opciones muestren lo mismo.

1. **Cuenta de Mercado Pago** (mercadopago.com.mx) y, en **Tus integraciones**, crea una **aplicación** de tipo «Pagos en línea / Checkout Pro».
2. **Credenciales** (en la aplicación): empieza con las de **prueba** (el access token empieza con `TEST-`); para cobrar de verdad, las de **producción** (`APP_USR-…`). Son secretas: solo en el `.env` del VPS.
3. **Webhooks** (en la aplicación → Webhooks): URL `https://siena.reymen.mx/api/auth/v1/billing/mercadopago/webhook`, evento **Pagos**. Copia la **clave secreta** que muestra (firma cada notificación). Configura el modo de prueba y el de producción por separado.
4. En el `.env` del VPS: `SIENA_MP_ACCESS_TOKEN=…` y `SIENA_MP_WEBHOOK_SECRET=…` (las dos), y actualiza (`./deploy/siena/update.sh`). El registro debe decir «Pagos con Mercado Pago activos (modo prueba)».
5. **Prueba** con una cuenta no administradora y los **usuarios y tarjetas de prueba** de Mercado Pago (su documentación los lista): Siena+ → «Pagar 1 mes con Mercado Pago» → paga → al volver, «Siena+ ya está activo». Un pago por OXXO o SPEI queda **pendiente** y se activa solo cuando Mercado Pago lo confirma.
6. **Pasar a real:** cambia a las credenciales y a la clave de webhooks de producción, actualiza y haz un pago tuyo (puedes reembolsarlo desde el panel de Mercado Pago).

Cómo se comporta:
- **Nada se concede al volver de la página de pago:** Mercado Pago avisa al servidor con una notificación firmada y el servidor **vuelve a leer el pago** a Mercado Pago; solo un pago **aprobado**, en **MXN**, por el **monto del plan** y creado desde Siena+ da días, y cada pago los da **una sola vez**.
- Un **reembolso o contracargo** quita los días de ese pago.
- No hay renovación automática: cuando termina, la persona vuelve a pagar desde Siena+.
- Mientras alguien paga con tarjeta (Stripe) o tiene Siena+ sin fecha de fin, no se le deja pagar con Mercado Pago, para no cobrarle de más.
- **Facturas y fiscal:** igual que con Stripe, Siena no emite CFDI.

## 7. En el teléfono

1. Abre `https://siena.reymen.mx` e inicia sesión.
2. **iPhone:** en Safari toca Compartir → «Agregar a pantalla de inicio». **Android:** en Chrome toca el menú ⋮ → «Instalar app».
3. En la app de iPhone: **Configuración → Servidor Siena**, escribe `https://siena.reymen.mx`, tu correo y tu contraseña.
4. Recomendado: **Configuración → Mi cuenta → Verificación en dos pasos**.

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
cd /opt/siena && ./deploy/siena/update.sh
```

El script hace `git pull` y `docker compose … up -d --build`, agrega `docker-compose.nginx-proxy.yml` si tu `.env` define `SIENA_DOMAIN` y usa `sudo` si tu usuario no está en el grupo `docker`. Tus datos (volumen `siena-relay-data`) se conservan. Actualiza siempre **web y relay juntos** (el formato de la sincronización cifrada cambia entre versiones).

## Cambiar la contraseña o rotar secretos

- **Tu contraseña:** en la app, **Mi cuenta → Contraseña** (se cierran tus demás sesiones). Si la olvidaste, «¿Olvidaste tu contraseña?» en la página de inicio de sesión, o pide a otro administrador un enlace desde **Usuarios**.
- **Sin acceso de ningún administrador:** crea otro con `create-user … --admin` (paso 3).
- **`SIENA_SECRET_KEY`:** no la cambies una vez que haya datos: las filas de cada cuenta guardadas en el servidor quedarían ilegibles y las verificaciones en dos pasos activas dejarían de funcionar (cada persona tendría que desactivarla con un código de recuperación y volver a activarla). Si se filtró, cámbiala **antes** de que se sincronicen datos o planea la migración (no hay rotación automática todavía).
- **Otro proxy delante:** `/api/data/` recibe envíos de hasta 12 MB (el nginx de `siena-web` permite 13 MB); si tu proxy limita el cuerpo, súbelo para esa ruta.
- **Claves de Anthropic o Finnhub:** rótalas en su consola, actualiza `.env` y reinicia.
- **Token de un Atajo:** en la app, Integraciones → Regenerar token (el anterior deja de servir al instante).

## Siena Agent: resolver rutas y disponibilidad (2026-10-09)

Las pantallas usan el mismo relay de la sesión/dispositivo: Agent abre `POST /api/agent/v1/chat/open` y recupera `chat/read`; Scenarios abre `POST /api/agent/v1/advanced/run` con `operation=DASHBOARD`; Asset Research abre `POST /api/agent/v1/research/preview`. Ninguna apertura consume tokens de IA. Las rutas ya estaban registradas en el relay, pero faltaba `location /api/agent/` en el nginx del contenedor web. El `location /api/` genérico devolvía 404 antes de autenticar. Además Compose no pasaba los modos de módulos y `update.sh` no le pasaba el archivo `.env` documentado.

El despliegue corregido conserva los módulos apagados por defecto. Para habilitar exclusivamente los módulos de las tres pantallas y sus dependencias, edita **el archivo existente** `deploy/siena/.env`:

```dotenv
SIENA_AGENT_ENABLED=1
SIENA_AGENT_RESEARCH_MODE=production
SIENA_AGENT_PORTFOLIO_MODE=production
SIENA_AGENT_CHAT_MODE=production
SIENA_AGENT_ADVANCED_MODE=production
SIENA_AGENT_MARKET_MODE=off
```

`production` es un opt-in distinto de `development`: el segundo sigue sin habilitar módulos en un relay de producción. Los demás módulos pueden habilitarse individualmente con su `SIENA_AGENT_*_MODE=production`; no se activan implícitamente. Monitoring y captura diaria siguen requiriendo los opt-ins de usuario existentes. **Conserva SIENA_SECRET_KEY sin cambiarla**; Agent requiere esa clave en producción para cifrar evidencia e historial. No regenerarla ni copiar otro `.env` encima del existente. Si anteriormente exportabas variables en la shell o usabas un `.env` en la raíz, reconcilia primero los valores con `deploy/siena/.env`, especialmente esa clave.

La IA es opcional: `SIENA_AGENT_AI_KEY` y `SIENA_AGENT_AI_MODEL` son independientes de `ANTHROPIC_API_KEY` y del asistente legacy. `SIENA_AGENT_REASONING_MODEL` puede quedar vacío para utilizar el modelo Agent explícito; FAST vacío sigue sin fallback a reasoning. No incluir claves en comandos, logs o frontend. La ausencia de IA deja disponible el contexto local y los cálculos deterministas.

**FMP Basic sigue limitado a desarrollo/testing y no se pasa al contenedor de producción.** Habilitar módulos no concede licencia comercial ni habilita datos financieros faltantes. Research exige identidad original y mapping verificado; ticker local o SIC no bastan. Sin proveedor habilitado, profile/EOD siguen no disponibles. Sin OHLCV ajustado suficiente, no se calculan indicadores; fundamentales/news/estimates ausentes tampoco se inventan.

Después de integrar estas correcciones en la rama desplegada:

```sh
cd /opt/siena
git switch main
./deploy/siena/update.sh
docker exec siena-web nginx -t
curl -fsS https://siena.reymen.mx/healthz
for route in chat/open advanced/run research/preview; do
  curl -sS -i -X POST "https://siena.reymen.mx/api/agent/v1/$route" \
    -H 'Content-Type: application/json' --data '{}'
done
```

Sin sesión ni credencial, las tres rutas deben responder **401 JSON del relay**, no 404 HTML de nginx. Eso verifica enrutamiento y autenticación, no la ejecución autenticada ni las integraciones FMP/AI. Un 503 JSON `agent_disabled` o `agent_module_disabled` con sesión indica configuración apagada; un 404 de recurso personal conserva aislamiento. Si hay 502/504, revisar salud/conectividad del contenedor relay. El script ya usa `--env-file deploy/siena/.env` y añade el override nginx-proxy cuando corresponde, reconstruyendo web y relay juntos sin borrar el volumen.

Comprobar flags sin imprimir claves:

```sh
docker exec siena-relay node -e 'for (const k of ["SIENA_AGENT_ENABLED","SIENA_AGENT_RESEARCH_MODE","SIENA_AGENT_PORTFOLIO_MODE","SIENA_AGENT_CHAT_MODE","SIENA_AGENT_ADVANCED_MODE"]) console.log(k + "=" + (process.env[k] || "off"))'
```

En iOS/PWA: cerrar y volver a abrir Siena, comprobar el servidor configurado, entrar en la sesión vigente, sincronizar las cuentas personales, y reintentar las tres pantallas. La app nativa requiere un build o actualización OTA compatible que incluya las correcciones de UI; actualizar el VPS solo cambia relay/web. No activar ninguna integración live sin validarla por separado.


### Scout, tesis, monitoreo y configuración de IA

El bloque mínimo Research/Portfolio/Chat/Advanced no activa los demás módulos. Para habilitarlos explícitamente, agrega o actualiza en el `.env` existente (sin duplicados):

```ini
SIENA_AGENT_SCOUT_MODE=production
SIENA_AGENT_THESIS_MODE=production
SIENA_AGENT_MONITORING_MODE=production
```

Conserva la clave de cifrado y las demás variables. Monitoring mantiene las activaciones de usuario/regla; no implica AI automática. Aplica con el script existente `./deploy/siena/update.sh`, que reconstruye web y relay.

Para IA, configura de forma segura `SIENA_AGENT_AI_KEY` y `SIENA_AGENT_AI_MODEL`; `SIENA_AGENT_REASONING_MODEL` es un override opcional y `SIENA_AGENT_FAST_MODEL` debe configurarse explícitamente para las tareas FAST del chat. No hay herencia desde el asistente legacy. No sustituyas modelos por nombres no verificados, no muestres claves en logs/comandos compartidos y conserva el consentimiento IA en la nube de cada cuenta.

Salud `ok` y probes sin credenciales `401` JSON prueban enrutamiento y auth gates, no una sesión del iPhone ni IA live. Para Ask Siena, reintenta recuperar conversación y revisa el error autenticado/Request ID antes de asumir falta de key o conectividad.

Research y Opportunities permiten registrar candidatas sin compras desde el catálogo local. El registro declara bolsa/ticker/moneda originales, sin precios ni provider mapping verificado; sync es necesario antes de usar relay. Selecciona MANUAL/KNOWN_ASSETS; HOLDINGS corresponde a posiciones. Global discovery permanece NO DISPONIBLE por falta de proveedor y licencia adecuados. Mantén market mode off; FMP Basic no se habilita para producción ni por activar Scout.
