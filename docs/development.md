# Desarrollo

Requisitos: Node ≥ 22.13 y pnpm 10. Para `e2e`, Playwright con Chromium.

```sh
pnpm install          # aplica también patches/expo-sqlite@57.0.3.patch
pnpm check            # typecheck + ESLint + tests (dominio y SQLite)
pnpm lint:fix         # corrige lo automático (p. ej. imports de tipos)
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

Flujos que necesitan el servidor Siena (precios automáticos, `e2e/alpha-04.mjs`) usan una pila de prueba que sirve la app web y el relay con un proveedor de mercado simulado en el mismo origen:

```bash
npx esbuild apps/relay/test/e2e-stack.ts --bundle --platform=node --format=esm --outfile=/tmp/e2e-stack.mjs --external:node:sqlite
node /tmp/e2e-stack.mjs apps/mobile/dist-web 8090 codigo-de-prueba-e2e &
cd apps/mobile && SIENA_URL=http://localhost:8090 SIENA_RELAY_PAIRING_CODE=codigo-de-prueba-e2e node e2e/run.mjs e2e/alpha-04.mjs
```

Flujos del **Agent** (`investment-thesis`, `opportunity-scout`, `monitoring`, `agent-chat`, `advanced`, `agent-availability`; los últimos tres necesitan relay): corren contra el servidor de pruebas solo-loopback `apps/relay/test/chat-browser-server.ts` (sin proveedores reales), no contra `web:serve`:

```bash
pnpm --filter @siena/mobile web:export
pnpm --filter @siena/relay exec esbuild test/chat-browser-server.ts --bundle --platform=node --format=esm --target=node22 --outfile=/tmp/chat-browser-server.mjs --external:node:sqlite
NODE_ENV=test SIENA_CHAT_BROWSER_TEST=1 SIENA_CHAT_BROWSER_PORT=8919 node /tmp/chat-browser-server.mjs &
cd apps/mobile && SIENA_URL=http://127.0.0.1:8919 node e2e/run.mjs e2e/agent-availability.mjs   # encadena todos los anteriores
```

Los campos de lista (`Select`/`MultiSelect`) se manejan en los flujos abriendo el campo por su etiqueta (`getByLabel(/^Cuentas:/)`) y eligiendo la opción (`radio`/`checkbox`; en pantallas apiladas usa `.last()` porque la pantalla de abajo sigue en el DOM).

`expo-local-authentication` y `expo-haptics` requieren un development build o Expo Go en un dispositivo. En web, el bloqueo biométrico se muestra como no disponible.

## Postgres (servidor futuro)

```sh
createdb siena_verify
psql -d siena_verify -f infra/postgres/migrations/0001_identity_and_ledger.sql
psql -d siena_verify -f infra/postgres/migrations/0002_alpha_0_1.sql
psql -d siena_verify -f infra/postgres/migrations/0003_notifications.sql
psql -d siena_verify -f infra/postgres/migrations/0004_shortcut_imports.sql
psql -d siena_verify -f infra/postgres/migrations/0005_account_purposes.sql
psql -d siena_verify -f infra/postgres/verify-isolation.sql
```

## Convenciones

- Toda regla financiera vive en `packages/domain`, con tests. La UI no calcula dinero.
- Una migración publicada nunca se edita: se agrega otra.
- Un nuevo adaptador de persistencia debe pasar `runLedgerStoreContract`.

## Lint

`eslint.config.mjs` (raíz) cubre todo el monorepo: `typescript-eslint` con reglas que usan tipos para promesas sin `await` (`no-floating-promises`, `no-misused-promises`: una escritura perdida en el ledger es un bug), las reglas de hooks de React (`eslint-plugin-react-hooks`, incluidas las del React Compiler) en la app, e imports de tipos consistentes. `pnpm check` falla con cualquier error de lint.

Convención en formularios: los valores por defecto que dependen de datos cargados (cuenta por defecto, categoría sugerida, reserva guardada) se **derivan** (`elegido ?? porDefecto(data)`) en lugar de copiarse al estado con un `useEffect`. `e2e/form-defaults.mjs` lo cubre.
