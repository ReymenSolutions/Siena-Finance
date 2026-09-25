# Despliegue (plan para Alpha 0.5)

Alpha 0.1 no tiene servidor: la app funciona sola en el dispositivo (perfil **Local Only**, §218). Esta es la ruta prevista, compatible con lo ya construido:

| Perfil | Componentes |
| --- | --- |
| Local Only (actual) | App + SQLite |
| Private Sync | App + Siena Server en VPS u homelab, accesible solo por Tailscale o WireGuard (§178, §179) |
| Public HTTPS | App/PWA + dominio propio con HTTPS, autenticación fuerte y rate limiting (§180, §181) |
| Hybrid | App local-first + sync privado + PWA |

Siena Server (futuro): API `/api/v1` sobre los mismos servicios de `@siena/domain`, Postgres con el esquema de `infra/postgres` (RLS por workspace), tokens de dispositivo con scopes e idempotency keys, y Docker Compose (reverse proxy + API + Postgres). No habrá dependencia obligatoria de Vercel, Firebase ni Supabase (§175).

La PWA reutilizará el build web de `apps/mobile`, que ya exporta y corre en navegador. Deberá servirse con cabeceras COOP/COEP (ver `apps/mobile/scripts/serve-web.mjs`) y con una política de caché que no guarde datos financieros (§214).
