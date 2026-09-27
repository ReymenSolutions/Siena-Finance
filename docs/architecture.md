# Arquitectura

Siena es **local-first**: en Alpha 0.1 la fuente de verdad es el SQLite del dispositivo. El dominio es TypeScript puro y compartido. La app, la futura API, la PWA y los Shortcuts son adaptadores sobre él (§205, §206, §238).

```
                   @siena/domain  (reglas, sin I/O)
   ┌────────────┬──────────────┬──────────────┬─────────────┐
 identity/     ledger/       investments/   engine/        quick-entry/
 access/       budgets/                     (saldos,       (AIProvider +
 (authorize)   recurring/                    patrimonio,    reglas locales)
               settings/                     disponible,
                                             estadísticas)
                              │
                     puertos de repositorio
                              │
   @siena/storage-sqlite (SqlDriver síncrono) ── futuro: Postgres (infra/postgres)
                              │
   apps/mobile  (Expo Router · expo-sqlite · iOS / Android / web)
```

## Paquetes

| Ruta | Responsabilidad |
| --- | --- |
| `packages/domain` | Modelo, validación (Zod), servicios de aplicación, motores deterministas, contrato de persistencia y store en memoria. |
| `packages/storage-sqlite` | Migraciones versionadas y `SqliteStore`. Funciona con cualquier `SqlDriver`: `node:sqlite` en tests (`@siena/storage-sqlite/node`) y expo-sqlite en la app. |
| `apps/mobile` | App Expo SDK 57 + React Native 0.86 + Expo Router. Contiene solo UI y adaptadores: toda regla financiera vive en el dominio. |
| `infra/postgres` | Esquema del servidor futuro con Row-Level Security por workspace. |

## Flujo de una operación

1. La pantalla llama a un servicio, por ejemplo `services.transactions.recordExpense(ctx, input)`.
2. El servicio exige el scope (`requireScope`), valida con Zod y resuelve las referencias con los repositorios ligados al workspace (`store.forWorkspace(ctx)`).
3. Construye la fila fuente de verdad y congela el monto en moneda base. Luego escribe la fila y un evento de auditoría.
4. La UI llama a `session.refresh()`. Las pantallas vuelven a leer con `FinanceService.snapshot()`, y los motores recalculan saldos, patrimonio, disponible, presupuestos y posiciones.

Una llamada futura desde la API o un Shortcut hará lo mismo: autenticar → `authorize()` → el mismo servicio. Así, el significado financiero no depende del canal (§238).

## Decisiones

- [ADR 0001 — Preparación multiusuario](adr/0001-multi-user-readiness.md)
- [Plan de Alpha 0.1](alpha-0.1-plan.md): stack, contradicciones resueltas y fases.
- En web, expo-sqlite corre en un worker con WebAssembly y requiere aislamiento de origen cruzado. Siena hace un «warm-up» asíncrono antes de usar la API síncrona e incluye un parche a expo-sqlite 57.0.3 (`patches/`) que corrige resultados síncronos truncados a más de 255 bytes y cambia el límite de espera de las operaciones síncronas por 30 segundos reales (el original contaba iteraciones de `Atomics.pause`, que en Chromium se agotaban en milisegundos bajo carga: «Sync operation timeout»).
