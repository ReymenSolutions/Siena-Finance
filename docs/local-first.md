# Local-first

- La base de datos es SQLite en el dispositivo (expo-sqlite). Todo funciona sin Internet: registrar, editar, consultar, presupuestos, recurrentes, estadísticas e inversiones con el último precio conocido (§5, §149).
- No hay cuenta en la nube. Desde Alpha 0.5 existe sincronización opcional **cifrada de extremo a extremo** con tu propio servidor: ver [ADR 0002](adr/0002-encrypted-sync.md). Si no la activas, ningún dato financiero sale del dispositivo.
- El dominio no conoce SQLite: habla con puertos de repositorio. Cambiar de almacenamiento (Postgres en servidor, IndexedDB, etc.) consiste en implementar `LedgerStore` + `IdentityRepository` y pasar la suite de contrato.
- **Preparado para sync (§150, §201–§204):** UUIDv7 generados en el cliente, `version`, `updated_at`, `deleted_at`, `origin_device_id` y el workspace como unidad de sincronización. El modelo de autoridad y reconciliación está en [ADR 0002](adr/0002-encrypted-sync.md): los saldos nunca se guardan (se calculan de los movimientos), así que combinar filas no puede corromper un saldo.
- Preferencias del dispositivo (tema, privacidad, bloqueo, ids locales) en `expo-sqlite/kv-store`. No son datos financieros ni secretos.

## Copia de seguridad (§56)

- **Formato:** `siena-backup`, archivo JSON versionado (`formatVersion`, `schemaVersion`). Los montos y las cantidades se guardan como `{"$bigint": "…"}` para no perder precisión. Incluye los registros borrados (borrado lógico), para que las eliminaciones también viajen.
- **Validación:** `parseBackup` valida con Zod cada entidad antes de tocar la base, y rechaza archivos de otra app, de una versión más nueva de Siena o manipulados.
- **Restauración:** `BackupService.restoreBackup` combina por id dentro del espacio actual:
  - nunca duplica;
  - si un registro existe en los dos lados, gana el de `updatedAt` más reciente;
  - lo que solo existe en el dispositivo se conserva.
  Antes de escribir verifica las referencias y el historial de inversiones. Todo ocurre en una sola transacción (`LedgerStore.atomically`): o se restaura completo o no cambia nada. Exige la misma moneda principal.
- **App:** en Más → Copia de seguridad se exporta y se restaura. En un teléfono o navegador nuevo, el onboarding ofrece «Restaurar desde un backup». Inicio recuerda hacer backup si pasaron más de 30 días.
- **Prueba:** `apps/mobile/e2e/backup.mjs` exporta en un perfil de navegador, restaura en otro limpio, compara el patrimonio y confirma que restaurar dos veces no duplica.
