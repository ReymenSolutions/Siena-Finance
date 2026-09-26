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
