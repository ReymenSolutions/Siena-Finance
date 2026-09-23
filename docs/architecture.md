# Arquitectura (estado actual)

```
packages/
  domain/          Reglas puras en TypeScript: identidad, autorización, ledger, motor de saldos.
                   Sin I/O ni dependencias de plataforma; se reutiliza desde app, PWA, API y Shortcuts.
    src/shared/    ids (UUIDv7), money (bigint), errores, metadatos de sync, validación (Zod)
    src/identity/  User, Workspace, Membership, ApiToken, roles/scopes, WorkspaceService
    src/access/    Principal, AccessContext, authorize()
    src/ledger/    Account, Category, Transaction, puertos de repositorio, servicios
    src/engine/    cálculos deterministas (saldos)
    src/testing/   InMemoryStore + suite de contrato de persistencia
  storage-sqlite/  Adaptador SQLite (migraciones + SqliteStore) sobre un puerto SqlDriver síncrono
                   (node:sqlite en tests; expo-sqlite en la app móvil)
infra/postgres/    Esquema del futuro Siena Server con RLS
docs/              Decisiones y modelo
```

Principio: *la red, interfaz o dispositivo desde donde se origina una operación nunca cambia su significado financiero* (§238). Los adaptadores (UI, API, sync) solo autentican, llaman a `authorize()` e invocan servicios del dominio.

Siguientes piezas de Alpha 0.1 (pendientes): app Expo/React Native, pantallas, presupuestos, recurrentes, inversiones, exportación CSV.
