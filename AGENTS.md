# Siena Finance — notas para agentes (Codex, Claude, etc.)

Monorepo pnpm: `apps/mobile` (Expo / PWA), `apps/relay` (servidor), `packages/domain`,
`packages/storage-sqlite`. Las reglas de la app móvil están en `apps/mobile/AGENTS.md`;
la documentación de Siena Agent, en `docs/siena-agent/`.

Antes de dar por terminado un cambio: `pnpm lint`, `pnpm typecheck` y las pruebas del
paquete que tocaste (`pnpm --filter @siena/relay test`, etc.). Si tocas pantallas,
navegación o sincronización, prueba la PWA real (`apps/mobile`: `pnpm web:export`,
`pnpm web:serve`, `node e2e/run.mjs <flujo>`).

## Logs y errores

Los errores del servidor y de la app llegan a `log_events` (relay) y se leen en Administración → Registros
(«Copiar errores recientes» arma un resumen redactado). Diseño, retención y operación: `docs/logging.md`.
Nunca registres contraseñas, tokens, prompts del agente ni datos financieros: usa `store.logs.record()` / `opLog()`,
que redactan solos. Los logs no son datos del usuario y no tienen llaves foráneas hacia ellos.

## Documentación: todo cambio queda en el repositorio

Quien cambie algo (Claude, Codex u otra persona) lo documenta **en el mismo commit**:

- Anota el cambio en [`docs/CHANGELOG.md`](docs/CHANGELOG.md) (y, si es de Siena Agent, también en `docs/siena-agent/CHANGELOG.md`): qué se tocó, cómo se probó, migraciones o variables nuevas y qué hacer al desplegar.
- Actualiza o crea el documento de la función: [acciones-seguimiento](docs/acciones-seguimiento.md), [exportar-excel](docs/exportar-excel.md), [ui-comportamientos](docs/ui-comportamientos.md), [siena-agent/UI](docs/siena-agent/UI.md), [logging](docs/logging.md), [deployment](docs/deployment.md#operación-en-el-vps).
- Si algo se probó solo en parte (por ejemplo, e2e largos sin correr) dilo ahí.
- Un error que ya pasó en producción va en «Errores que ya pasaron» más abajo.

## Calidad de código: SOLID (aplica a Claude, Codex y a quien edite)

Antes de entregar un cambio, revisa estos puntos y, si por rapidez dejas algo sin separar,
dilo en el mensaje final y anótalo en «Pendientes técnicos»:

- **Responsabilidad única:** una función o componente hace una cosa. Separa la lógica pura
  (reglas, cálculos) del servicio que guarda y de la pantalla que dibuja. Un componente que
  carga datos, maneja estado y pinta debe partirse.
- **Abierto/cerrado:** agregar una variante (otra hoja del Excel, otra regla, otro campo guardado)
  no debería obligar a editar una función larga ni cinco archivos. Prefiere una lista de
  piezas pequeñas a un bloque que crece.
- **Sustitución e interfaces pequeñas:** depende de contratos mínimos (por ejemplo
  `MarketDataProvider`), no de implementaciones concretas, y no obligues a implementar lo que no se usa.
- **Inversión de dependencias:** el dominio no conoce pantallas, red ni almacenamiento; un módulo
  de precios no debe llamar directamente a la lista de seguimiento (usa un evento o un
  parámetro). No dupliques helpers: reutiliza o extrae.
- **Pruebas:** cada pieza nueva con su prueba sin interfaz. Un cambio de estructura no cambia el comportamiento.

### Pendientes técnicos (refactor sin cambio de comportamiento)

Pendiente por decisión del dueño del proyecto (2026-10-10). No mezclar con cambios de producto.

- [ ] `packages/domain/src/export/workbook.ts`: partir `workspaceToXlsx` en una función por hoja
      (Resumen, Movimientos, Cuentas, Posiciones, Operaciones) y componerlas en una lista.
- [ ] `WatchlistService.blank()` y `ContingencyService.blank()` están duplicados: extraer un
      único «ajustes vacíos» del dominio de ajustes (`settings`).
- [ ] `apps/mobile/src/features/market.ts` llama a `checkWatchlist`: desacoplar (callback o evento
      tras refrescar precios) para que «precios de mercado» no conozca la lista de seguimiento.
- [ ] `apps/mobile/src/features/stock-chart.tsx`: separar la carga de datos (hook) de la
      presentación (tarjeta, pestañas, tabla), como ya se separó `price-area.tsx`.
- [ ] `WorkspaceSettings` acumula campos sincronizados (quickAccounts, contingencyPlans,
      watchlist): evaluar una tabla propia por tipo para no tocar modelo, servicio, respaldo,
      SQLite y migración con cada campo nuevo.
- Verificar con: `pnpm -s check`, `packages/domain/test/workbook.test.ts`,
  `packages/domain/test/watchlist.test.ts`, `apps/mobile/e2e/watchlist.mjs` y `stock-chart.mjs`.

## Errores que ya pasaron en producción — no repetirlos

### 1. Nunca rechazar ni filtrar datos personales por `workspaceId` (2026-10-09)

**Qué pasó:** Siena Agent agregó en `applyRows` (`apps/mobile/src/features/account-sync.ts`)
un `throw` cuando las filas del servidor traían más de un `workspaceId`. Pero en una cuenta
usada en varios dispositivos eso es lo normal: cada dispositivo crea su espacio local con
su propio id, y las filas que sincronizaba antes del agente llevan ese id. Además, el
cambio de capacidad de sync (v6) fuerza una descarga completa, así que el error salía en
**cada** sincronización: la app mostraba «No se pudo sincronizar» y nunca terminaba.

**Regla:**
- En la sincronización de cuenta, el `workspaceId` de una fila es un identificador local
  del dispositivo que la creó, **no** autorización ni un dato que deba coincidir. La
  pertenencia la da el usuario autenticado del relay. Cada dispositivo re-ubica en su
  espacio las filas que recibe (`BackupService.restoreBackup`).
- Nunca lances un error que bloquee toda la sincronización por una inconsistencia que no
  pone en riesgo los datos; un fallo así deja al usuario sin sincronizar para siempre.
- El id que usa Siena Agent se elige en `accountScope()` y se guarda como alias en
  `apps/mobile/src/features/agent-workspace.ts` (`agentWorkspaceBody` traduce local → servidor).
- En el relay pasa lo mismo: las filas personales del dueño se re-ubican en el espacio
  seleccionado con `inPersonalScope()` (`apps/relay/src/agent/account-data-source.ts`) en vez
  de filtrarse por `workspaceId`. La autorización es el dueño autenticado más `accountIds`,
  activo y moneda. No vuelvas a filtrar ni rechazar filas personales por `workspaceId`
  (aprobado por el dueño del proyecto el 2026-10-09; prueba en `apps/relay/test/research.test.ts`).

### 2. El stack JS de expo-router en web necesita `flex: 1` + `overflow: 'hidden'` (2026-10-09)

**Qué pasó:** al cambiar `Stack` de `expo-router` por `expo-router/js-stack` (para las
transiciones), en la PWA del iPhone ninguna pantalla se podía desplazar hacia abajo; solo
funcionaba «desliza para actualizar». En web, el stack JS entra en «modo página» cuando
ocupa todo el `<body>`: cada pantalla crece al alto de su contenido y deja el scroll al
`<body>`, pero `body` tiene `overflow: hidden`, así que nada se movía. En Chromium de
escritorio no se nota porque normalmente no entra en ese modo.

**Regla:**
- Mantén `cardStyle: { flex: 1, overflow: 'hidden', ... }` en el `Stack` de
  `apps/mobile/src/app/_layout.tsx`. Cada pantalla desplaza su propio `ScrollView`.
- Si cambias el navegador, las transiciones o el layout raíz, verifica el scroll con
  **toques** (no con la rueda del mouse) en una ventana móvil (`hasTouch`, `isMobile`),
  incluido el caso en que el stack llena la página.

### 3. Comprimir el código de la PWA (2026-10-09)

**Qué pasó:** con Siena Agent el bundle web pasó a ~3.3 MB y nginx no comprimía nada. En
el teléfono la descarga tardaba más de 10 s y aparecía «Siena está tardando en abrir»
(`apps/mobile/public/boot.js`).

**Regla:**
- `deploy/siena/nginx.conf` activa gzip solo en `location ~ ^/(_expo|assets)/` (~0.9 MB).
  No actives gzip en `/api/`: sus respuestas llevan datos personales y tokens (BREACH).
- Si agregas una dependencia grande o mucho código, revisa el tamaño de
  `dist-web/_expo/static/js/web/entry-*.js` (sin y con gzip) antes de subirlo.


### 4. Disponibilidad de Siena Agent: proxy, env y flags (2026-10-09)

La plantilla nginx omitía `/api/agent/`: sus rutas caían en el 404 genérico aunque
existieran en el relay. `update.sh` tampoco pasaba `deploy/siena/.env` a Compose,
Compose omitía los modos de módulos y las factories bloqueaban toda producción.
La corrección se reproduce localmente; el estado efectivo del VPS debe verificarse.

- Mantén `/api/agent/` en el proxy existente con auth en el relay, límites y SSE sin buffering.
- Usa `--env-file deploy/siena/.env`, pasa los flags solo al relay y conserva la clave
  `SIENA_SECRET_KEY` existente. Global enabled + modo explícito `production` habilitan
  módulos en producción; `development` nunca los habilita allí.
- Esto **no** habilita FMP Basic en producción ni concede licencia comercial de datos.
- Feature deshabilitada: 503 con `agent_disabled` / `agent_module_disabled`; recurso
  inexistente o ajeno: 404. No borres historial/borradores por un 404 del proxy.
- Diagnósticos: reutiliza `diag`, `reportClientError` y Request ID; registra solo
  ruta conocida, status/código y referencia segura, nunca secretos ni datos financieros.
- Regresión: `apps/mobile/e2e/agent-availability.mjs` y tests `agent-availability` /
  `agent-deployment` del relay. Abrir o reintentar no ejecuta IA.


### 5. Columnas nuevas `NOT NULL` deben tener su valor por defecto también al descargar la cuenta (2026-10-11)

**Qué pasó:** un iPad nuevo con sesión no pudo descargar los datos de la cuenta: «NOT NULL constraint failed:
accounts.lend_periods_charged». Las filas que subió una versión anterior no traen los campos agregados después
y la sincronización (`backupFromRows`) no pasa por el esquema del respaldo, que es quien pone los valores por defecto.
La descarga completa fallaba y la app arrancaba como si fuera nueva (y, al darle «Continuar», duplicó categorías).

**Regla:**
- Si agregas una columna `NOT NULL DEFAULT …` a una tabla que se sincroniza (`accounts`, `settings`, `recurringRules`,
  `shortcutIntegrations`…), agrega su valor por defecto en `WIRE_DEFAULTS` de `packages/domain/src/sync/account-rows.ts`
  (y en `NEVER_NULL` si no puede ser null), además de en el esquema del respaldo (`backup/format.ts`).
- Añade o amplía `packages/storage-sqlite/test/account-sync-old-rows.test.ts` con la fila «vieja» sin ese campo.
- Un fallo al descargar nunca debe llevar a «empezar de cero» sin avisar (`app/onboarding.tsx`, `unverified`).
