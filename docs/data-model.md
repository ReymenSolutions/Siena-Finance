# Modelo de datos

## Reglas generales

- **IDs:** UUIDv7 monótonos generados en el cliente (`shared/ids.ts`), ordenados en el tiempo y estables para sincronizar (§202).
- **Dinero:** `bigint` en unidades menores (`INTEGER` en SQLite y `bigint` en Postgres). Nunca floats (§120).
- **Cantidades y precios de activos:** punto fijo con 8 decimales (`Fixed8`). En SQLite se guardan como TEXT para que ningún driver JS pierda precisión (§121).
- **Fechas:** `occurredAt` es el instante UTC; `occurredOn` es la fecha local del usuario. Los periodos se calculan sobre `occurredOn` (§154).
- **Sync:** `created_at`, `updated_at`, `version`, `deleted_at` (borrado lógico) y `origin_device_id` (§150, §155).
- **Tenancy:** `workspace_id NOT NULL` en todo el ledger. Toda referencia entre filas es una FK compuesta `(workspace_id, x_id)` ([ADR 0001](adr/0001-multi-user-readiness.md)).
- **Fuente de verdad:** `transactions` e `investment_transactions`. Saldos, posiciones, lotes, costo promedio, patrimonio, presupuestos y disponible se **derivan** siempre (§151, §78).

## Identidad

`users`, `workspaces` (PERSONAL | SHARED), `workspace_members` (OWNER | EDITOR | VIEWER), `api_tokens` (solo servidor, con hash).

## Ledger

| Tabla | Campos clave |
| --- | --- |
| `accounts` | tipo (efectivo, débito, banco, ahorro, SOFIPO / rendimiento, tarjeta, brokerage, inversión, wallet, otro), moneda, `opening_balance_minor` (con signo), `include_in_liquidity`, institución, `last4`, límite, día de corte, día de pago; `purpose` (RECEIVABLE «Me deben», LOAN «Debo», GOAL «Meta»), `target_minor`, `due_on`, `installment_minor` (Alpha 0.3, ver [alpha-0.3.md](alpha-0.3.md)); `yield_tiers` (rendimiento por tramos: `[{"upToMinor":"2500000","rateBps":1300},{"upToMinor":null,"rateBps":680}]` = 13% hasta $25,000 y 6.8% sobre el resto) y `yield_rates_on` (cuándo se capturaron las tasas) |
| `categories` | EXPENSE / INCOME, `parent_id` (un nivel), icono, color, orden |
| `tags` + `transaction_tags` | etiquetas independientes, relación N:M con FKs compuestas |
| `transactions` | EXPENSE, INCOME, TRANSFER, REFUND, ADJUSTMENT; `amount_minor > 0` en la moneda de la cuenta; `destination_amount_minor` (transferencias, incluso entre monedas); `adjustment_direction`; comercio; nota; `source`; `exchange_rate` y `base_amount_minor` congelados; `recurring_rule_id` + `recurrence_on` (único por ocurrencia) |
| `recurring_rules` | EXPENSE / INCOME / TRANSFER, frecuencia (diaria, semanal, mensual, anual, quincenal 15/último), intervalo, `day_of_month` (1–31 o LAST), suscripción, activa |
| `budgets` | GLOBAL o por categorías (incluye subcategorías), periodo (semanal, quincenal, mensual, trimestral, personalizado), umbrales de alerta |
| `exchange_rates` | tipo manual `1 moneda = rate base`, vigente desde una fecha |
| `workspace_settings` | reserva protegida, cuenta predeterminada |
| `audit_events` | creado, modificado, eliminado y restaurado, con actor y tipo de principal (§126) |

## Inversiones

| Tabla | Campos clave |
| --- | --- |
| `assets` | símbolo (único por workspace), nombre, tipo (STOCK, ETF, CRYPTO, FUND, BOND, OTHER), moneda, favorito |
| `investment_transactions` | BUY, SELL, DIVIDEND, FEE, STOCK_SPLIT, REVERSE_SPLIT; cantidad y precio (`Fixed8`), bruto, comisiones o retención, proporción del split, moneda, fechas |
| `price_snapshots` | precio manual (o, más adelante, de un proveedor) con fecha (§95, §97) |

Los lotes (`InvestmentLot`, §75) **no se guardan**: se reconstruyen reproduciendo las operaciones. Así, editar o borrar historial nunca deja posiciones inconsistentes.

## Efecto en saldos

| Operación | Cuenta origen | Cuenta destino |
| --- | --- | --- |
| EXPENSE | − monto | — |
| INCOME / REFUND | + monto | — |
| TRANSFER | − monto | + monto recibido |
| ADJUSTMENT | ± según dirección | — |
| BUY (broker) | − (bruto + comisión) | — |
| SELL (broker) | + (bruto − comisión) | — |
| DIVIDEND (broker) | + (bruto − retención) | — |
| FEE (broker) | − comisión | — |

## Migraciones

- SQLite: `packages/storage-sqlite/src/migrations.ts`. Versionadas, append-only y registradas en `schema_migrations`. La migración 2 reconstruye `transactions` y conserva los datos (hay un test que actualiza de v1 a v2). La migración 9 reconstruye `accounts` (SQLite no permite cambiar un CHECK) con las llaves foráneas apagadas solo durante esa migración y `PRAGMA foreign_key_check` antes de confirmar: si quedara una referencia rota, no se aplica nada (pruebas de v8 a v9 por los dos caminos, síncrono y asíncrono).
- Postgres: `infra/postgres/migrations/0001…`, `0002…` con RLS. Se verifican con `verify-isolation.sql`.

## Notificaciones

Tabla `notifications` (SQLite v3, Postgres `0003_notifications.sql`). Es un modelo genérico, no exclusivo de presupuestos:

- `id`, `workspace_id`, `created_by`;
- `recipient_user_id`: un registro por destinatario;
- `type`: `BUDGET_THRESHOLD`, `BUDGET_EXCEEDED`, `RECURRING_DUE`, `PAYMENT_OVERDUE`, `SAVINGS_GOAL`, `LARGE_TRANSACTION`, `INVESTMENT`, `NET_WORTH`, `REMINDER` o `SYSTEM`;
- `title`, `message`, `read_at`;
- `related_entity_type` y `related_entity_id`, para abrir la pantalla relacionada;
- `metadata` (JSON), `dedupe_key` y los metadatos de sincronización.

Reglas:

- **Leído / no leído:** `isRead` se deriva de `read_at`. El contador de la campana es un `COUNT` sobre las filas no leídas y nunca se guarda aparte.
- **Duplicados:** el índice único `(workspace_id, recipient_user_id, dedupe_key)` garantiza que un evento se notifique una sola vez.
- **Aislamiento en Postgres:** política RLS por espacio más una política restrictiva por destinatario (`siena.user_id`). En un espacio compartido, cada miembro ve y marca como leídas solo sus notificaciones.
- **Backup:** las notificaciones viajan en el backup (campo opcional, compatible con archivos anteriores). Al restaurar, se asignan a quien restaura y los eventos ya notificados no se duplican.

`publishNotification(deps, ctx, repos, input)` es la forma de publicar desde cualquier módulo.
