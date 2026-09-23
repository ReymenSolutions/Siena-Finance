# Siena

Finanzas personales simples, inteligentes y privadas. Local-first, privacy-first, con lógica financiera determinista.

## Estado

Fundación de **Alpha 0.1**:

- Dominio compartido (`@siena/domain`): identidad, workspaces, autorización, cuentas, categorías, movimientos (gasto, ingreso, transferencia) y motor de saldos.
- Persistencia local SQLite (`@siena/storage-sqlite`) con migraciones versionadas.
- Esquema de servidor Postgres con Row-Level Security (`infra/postgres`).
- **Listo para multiusuario:** el ledger pertenece a *workspaces*, no a usuarios. Ver [ADR 0001](docs/adr/0001-multi-user-readiness.md).

Todavía no hay app móvil ni API HTTP.

## Desarrollo

Requisitos: Node ≥ 22.13 (usa `node:sqlite`) y pnpm 10.

```sh
pnpm install
pnpm check      # typecheck + tests
```

Verificar el aislamiento en Postgres (base de datos desechable):

```sh
createdb siena_verify
psql -d siena_verify -f infra/postgres/migrations/0001_identity_and_ledger.sql
psql -d siena_verify -f infra/postgres/verify-isolation.sql
```

## Documentación

- [Arquitectura](docs/architecture.md)
- [Modelo de datos](docs/data-model.md)
- [Seguridad](docs/security.md)
- [ADR 0001 — Preparación multiusuario](docs/adr/0001-multi-user-readiness.md)
