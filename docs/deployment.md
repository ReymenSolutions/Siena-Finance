# Despliegue (plan para Alpha 0.5)

Alpha 0.1 no tiene servidor: la app funciona sola en el dispositivo (perfil **Local Only**, §218). Esta es la ruta prevista, compatible con lo ya construido:

| Perfil | Componentes |
| --- | --- |
| Local Only (actual) | App + SQLite |
| Private Sync | App + Siena Server en VPS u homelab, accesible solo por Tailscale o WireGuard (§178, §179) |
| Public HTTPS | App/PWA + dominio propio con HTTPS, autenticación fuerte y rate limiting (§180, §181) |
| Hybrid | App local-first + sync privado + PWA |

Siena Server (futuro): API `/api/v1` sobre los mismos servicios de `@siena/domain`, Postgres con el esquema de `infra/postgres` (RLS por workspace), tokens de dispositivo con scopes e idempotency keys, y Docker Compose (reverse proxy + API + Postgres). No habrá dependencia obligatoria de Vercel, Firebase ni Supabase (§175).

La PWA es el build web de `apps/mobile`, servido con cabeceras COOP/COEP (ver `apps/mobile/scripts/serve-web.mjs` y `deploy/siena/nginx.conf`). Su service worker (`public/sw.js`) solo guarda el código, las fuentes y los iconos de la app, nunca datos financieros ni respuestas de `/api/` (§214); los datos viven en el almacenamiento del navegador. Las páginas se piden primero a la red, así que una actualización llega en cuanto hay conexión.


## Operación en el VPS

Ruta de instalación `/opt/siena`. Actualizar (hace `git pull --ff-only`, reconstruye web y relay y conserva los datos del volumen):

```sh
cd /opt/siena && ./deploy/siena/update.sh
```

Después hay que cerrar y volver a abrir la PWA instalada en el iPhone. Las migraciones de la app (SQLite en el dispositivo) y las de Postgres (`infra/postgres/migrations`) son aditivas; la última es la `0016_watchlist.sql` (SQLite v22).

### Variables del `.env` (`deploy/siena/.env`)

| Variable | Para qué |
| --- | --- |
| `SIENA_SECRET_KEY` | Llave de 32 bytes en base64 con la que el servidor cifra datos y los secretos de la verificación en dos pasos. **No es una clave de API.** No se cambia: invalida lo cifrado. |
| `ANTHROPIC_API_KEY`, `SIENA_AI_MODEL` | La IA de Siena (texto libre, recibos, asistente). Modelo por defecto `claude-sonnet-5-5`. |
| `SIENA_AGENT_AI_KEY`, `SIENA_AGENT_AI_MODEL`, `SIENA_AGENT_FAST_MODEL`, `SIENA_AGENT_REASONING_MODEL` | Siena Agent (otra clave y otros modelos que la IA de Siena). Sin ellas el agente no tiene IA. |
| `SIENA_AGENT_*_MODE` (p. ej. `SIENA_AGENT_MONITORING_MODE`) | Enciende módulos del agente en producción. Apagado: el servidor responde 503 `agent_module_disabled` y la app deja de consultarlo. |

Nunca pegues claves en chats ni capturas.

### Alertas fuera del servidor (OPS-003)

`deploy/siena/watchdog.sh` corre en el VPS cada 5 minutos y avisa **fuera** del servidor cuando: un contenedor (`siena-web`, `siena-relay`) no está sano, el último respaldo cifrado es más viejo de 30 h (o no hay), el disco pasa de 85 % (raíz y carpeta de respaldos) o, si lo configuras, la dirección pública no responde. Avisa **una vez por cambio** y otra al recuperarse; no guarda ni envía datos de Siena.

Lo que tú pones (opcional, nada se contrata desde el repositorio):

| Variable | Para qué |
| --- | --- |
| `SIENA_ALERT_CMD` | Comando que recibe el mensaje en `$1`. Ejemplos: `curl -fsS -d "$1" https://ntfy.sh/tu-tema-privado` (notificación al teléfono con la app ntfy; usa un tema largo y difícil de adivinar) o cualquier cliente de correo/Telegram que ya uses. |
| `SIENA_HEARTBEAT_URL` | URL a la que el vigilante hace un GET en cada corrida sana. Con un servicio de «latido» (por ejemplo Healthchecks) recibes aviso cuando **dejan de llegar** latidos: es lo único que detecta un VPS apagado o caído entero. |
| `SIENA_WATCHDOG_PUBLIC_URL` | Opcional: dirección pública a comprobar (un 200 no demuestra todo el servicio, por eso es un chequeo más y no el único). |

Instalar (seguro de repetir; hace una comprobación al terminar):

```sh
cd /opt/siena
SIENA_ALERT_CMD='curl -fsS -d "$1" https://ntfy.sh/TU-TEMA-PRIVADO' \
SIENA_HEARTBEAT_URL='https://hc-ping.com/TU-UUID' \
./deploy/siena/install-watchdog-cron.sh
```

Prueba de que funciona (en staging o en un momento tranquilo): `sudo docker stop siena-relay` → en ≤ 5 minutos debe llegarte «PROBLEMA — contenedor siena-relay…»; `sudo docker start siena-relay` → «recuperado». El registro queda en `/var/backups/siena/watchdog.log`. Responsable y a quién avisar: defínelo tú (no está en el repositorio).

### Cifrar filas guardadas en claro (AUTH-002)

Si el servidor alguna vez corrió **sin** `SIENA_SECRET_KEY`, las filas de tus cuentas quedaron como JSON legible (prefijo `p.`). Desde esta versión el servidor ya no arranca así en producción, pero las filas viejas siguen ahí hasta que las cifres. Pasos (nada se cambia hasta el paso 3; la clave **nunca** se imprime ni se genera):

1. **Revisa** (no cambia nada; puede correr con el servidor encendido):

   ```sh
   sudo docker exec siena-relay node reseal.mjs
   ```

   Dice cuántas filas hay legibles (`p.`) y cuántas ya cifradas (`v1.`), y avisa con «REVISAR A MANO» si hay otra columna con filas parecidas (esas no las toca).
2. **Respaldo** antes de cambiar: `SIENA_BACKUP_AGE_RECIPIENT=age1… ./deploy/siena/backup.sh` y confirma que `restore-check.sh` abre la copia.
3. **Cifra** con el servidor detenido unos segundos y la **misma** clave que ya usa (si cambia, perderías lo ya cifrado):

   ```sh
   sudo docker stop siena-relay
   grep '^SIENA_SECRET_KEY=' deploy/siena/.env > /dev/shm/siena-key.env
   sudo docker run --rm --network none --user node --env-file /dev/shm/siena-key.env -v siena_siena-relay-data:/data siena-relay:latest node reseal.mjs --apply --confirm-backup
   rm -f /dev/shm/siena-key.env
   sudo docker start siena-relay
   ```

   Cada fila se cifra, se vuelve a abrir con la clave y se compara con el original antes de confirmar; si algo no coincide no se guarda nada. Repetirlo es seguro (ya no encuentra filas).
4. **Vuelve a revisar** (paso 1): debe decir `0 legibles`. Los respaldos **anteriores** a este paso siguen conteniendo los datos legibles dentro del archivo cifrado con age; consérvalos según tu política de retención.

Prueba sintética: `apps/relay/test/reseal.test.ts`. Sin ejecutar contra el VPS real.

### Listar los modelos de Anthropic disponibles (Termius)

Una sola línea, sin heredoc (los bloques de varias líneas se rompen al pegarlos). No imprime la clave. Si la clave no está ligada a un workspace, Anthropic responde 400 («must include the anthropic-workspace-id header»): agrega el encabezado con el ID de tu workspace (consola de Anthropic → Settings → Workspaces, empieza con `wrkspc_`).

```sh
sudo docker exec -e WS='wrkspc_TU_ID' siena-relay node -e 'const k=process.env.ANTHROPIC_API_KEY;if(!k){console.error("ANTHROPIC_API_KEY ausente en el contenedor.");process.exit(1)}fetch("https://api.anthropic.com/v1/models?limit=100",{headers:{"x-api-key":k,"anthropic-version":"2023-06-01","anthropic-workspace-id":process.env.WS}}).then(async r=>{const t=await r.text();if(!r.ok){console.error("Anthropic HTTP "+r.status+": "+t.slice(0,400));process.exit(1)}JSON.parse(t).data.forEach(m=>console.log(m.id))}).catch(e=>{console.error("Fallo: "+e.message);process.exit(1)})'
```

El relay **no** manda el encabezado de workspace en sus llamadas a Anthropic: si «Probar la IA» (Administración) falla con ese mensaje, hay que usar una clave ligada a un workspace o agregar el encabezado al relay.

### Atajo de Apple Pay: «There was a problem running the automation»

Es un error genérico de iOS. Causas, de más a menos probable: el servidor se reinició o actualizaba en ese momento; el token se regeneró o desconectó (401); iOS agotó el tiempo esperando la notificación del banco o el cargo fue rechazado ([apple-pay-shortcuts.md](apple-pay-shortcuts.md)); sin conexión. Diagnóstico: Administración → Registros (si no hay nada de esa hora, la petición no llegó), el botón de prueba en Configuración → Integraciones → iOS Shortcuts y correr el atajo a mano en la app Atajos.

### Contar qué datos de cada cuenta tiene el servidor (solo lectura)

Útil cuando un dispositivo nuevo no descarga datos. Imprime, por usuario (solo los primeros 8 caracteres de su id), tabla, número de filas vivas y la última modificación; no muestra montos ni nombres. No modifica nada.

```sh
sudo docker exec siena-relay node -e 'const {DatabaseSync}=require("node:sqlite");const db=new DatabaseSync("/data/relay.db",{readOnly:true});for(const r of db.prepare("SELECT user_id u, tbl, count(*) n, max(updated_at) ultimo FROM account_rows WHERE deleted=0 GROUP BY user_id, tbl ORDER BY user_id, tbl").all())console.log(r.u.slice(0,8),r.tbl,r.n,r.ultimo)'
```

Si el usuario tiene cuentas, movimientos, etc., los datos están a salvo en el servidor. En un dispositivo nuevo, `siena.reymen.mx/diag.html` muestra el registro paso a paso del arranque («consultando tu cuenta», «registros en tu cuenta N», «descargando tus datos» o el error). Después de iniciar sesión, Configuración → «Tus datos» muestra la última sincronización o el error, con «Sincronizar ahora».
