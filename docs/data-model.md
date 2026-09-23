# Modelo de datos

Estado: Alpha 0.1, primera iteración. Solo incluye las entidades implementadas; las demás de §117 se añadirán en migraciones posteriores siguiendo las mismas reglas.

## Reglas generales

- **IDs:** UUIDv7 generados en el cliente (`packages/domain/src/shared/ids.ts`).
- **Dinero:** enteros en unidades menores (`bigint` / `INTEGER` / `bigint`). Nunca floats (§120).
- **Sync:** toda fila lleva `created_at`, `updated_at`, `version`, `deleted_at` (soft delete) y `origin_device_id` (§202).
- **Tenancy:** toda fila financiera lleva `workspace_id NOT NULL` y `created_by`, y las referencias usan FKs compuestas `(workspace_id, …)`. Ver [ADR 0001](adr/0001-multi-user-readiness.md).
- **Fuente de verdad:** los saldos no se almacenan; se derivan de `opening_balance_minor` + transacciones (§151).

## Identidad

| Tabla | Campos clave | Notas |
| --- | --- | --- |
| `users` | `id`, `display_name`, `identity_kind` (`LOCAL`/`LINKED`) | Identidad que se autentica. |
| `workspaces` | `id`, `kind` (`PERSONAL`/`SHARED`), `name`, `base_currency`, `created_by` | Dueño del ledger. |
| `workspace_members` | `workspace_id`, `user_id`, `role` (`OWNER`/`EDITOR`/`VIEWER`), `status` | `UNIQUE (workspace_id, user_id)`. |
| `api_tokens` *(solo servidor)* | `user_id`, `workspace_id`, `scopes[]`, `token_hash`, `expires_at`, `revoked_at` | Solo se guarda el hash. FK a la membresía. |

## Ledger

| Tabla | Campos clave |
| --- | --- |
| `accounts` | `type` (CASH, DEBIT, BANK, SAVINGS, CREDIT_CARD, BROKERAGE, INVESTMENT, DIGITAL_WALLET, OTHER), `currency`, `opening_balance_minor` (con signo: negativo = pasivo), `archived_at` |
| `categories` | `kind` (EXPENSE/INCOME), `parent_id` → FK `(workspace_id, parent_id)` |
| `transactions` | `type` (EXPENSE, INCOME, TRANSFER, REFUND, ADJUSTMENT), `amount_minor > 0`, `currency`, `account_id`, `destination_account_id` (solo TRANSFER), `category_id`, `adjustment_direction` (solo ADJUSTMENT), `merchant_name`, `note`, `occurred_at`, `source` (MANUAL, AI_TEXT, AI_VOICE, RECEIPT, RECURRING, SHORTCUT, IMPORT) |

## Efecto de cada tipo en el saldo

| Tipo | Cuenta origen | Cuenta destino |
| --- | --- | --- |
| EXPENSE | − monto | — |
| INCOME / REFUND | + monto | — |
| TRANSFER | − monto | + monto |
| ADJUSTMENT | ± según `adjustment_direction` | — |

El pago de una tarjeta de crédito es un `TRANSFER` desde la cuenta bancaria hacia la tarjeta, así que el gasto no se cuenta dos veces (§29).

## Migraciones

- SQLite (dispositivo): `packages/storage-sqlite/src/migrations.ts`, versionadas y append-only, registradas en `schema_migrations`.
- Postgres (servidor): `infra/postgres/migrations/*.sql`, con el mismo esquema más RLS.
