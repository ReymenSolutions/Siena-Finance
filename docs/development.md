# Desarrollo

Requisitos: Node ≥ 22.13 y pnpm 10. Para `e2e`, Playwright con Chromium.

```sh
pnpm install          # aplica también patches/expo-sqlite@57.0.3.patch
pnpm check            # typecheck de todos los paquetes + tests (dominio y SQLite)
```

## App

```sh
cd apps/mobile
pnpm start            # Expo dev server (Expo Go / development build)
pnpm ios | pnpm android
pnpm web              # el dev server ya envía las cabeceras COOP/COEP (metro.config.js)
```

Vista web estática y prueba de humo:

```sh
pnpm web:export && pnpm web:serve &   # http://localhost:8088
pnpm e2e                               # recorre onboarding, gastos, registro rápido, inversiones, presupuestos…
```

`expo-local-authentication` y `expo-haptics` requieren un development build o Expo Go en un dispositivo. En web, el bloqueo biométrico se muestra como no disponible.

## Postgres (servidor futuro)

```sh
createdb siena_verify
psql -d siena_verify -f infra/postgres/migrations/0001_identity_and_ledger.sql
psql -d siena_verify -f infra/postgres/migrations/0002_alpha_0_1.sql
psql -d siena_verify -f infra/postgres/verify-isolation.sql
```

## Convenciones

- Toda regla financiera vive en `packages/domain`, con tests. La UI no calcula dinero.
- Una migración publicada nunca se edita: se agrega otra.
- Un nuevo adaptador de persistencia debe pasar `runLedgerStoreContract`.
