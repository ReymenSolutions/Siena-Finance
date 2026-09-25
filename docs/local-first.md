# Local-first

- La base de datos es SQLite en el dispositivo (expo-sqlite). Todo funciona sin Internet: registrar, editar, consultar, presupuestos, recurrentes, estadísticas e inversiones con el último precio conocido (§5, §149).
- No hay cuenta en la nube ni sincronización en Alpha 0.1, y ningún dato sale del dispositivo.
- El dominio no conoce SQLite: habla con puertos de repositorio. Cambiar de almacenamiento (Postgres en servidor, IndexedDB, etc.) consiste en implementar `LedgerStore` + `IdentityRepository` y pasar la suite de contrato.
- **Preparado para sync (§150, §201–§204):** UUIDv7 generados en el cliente, `version`, `updated_at`, `deleted_at`, `origin_device_id` y el workspace como unidad de sincronización. Antes de implementar el sync se escribirá un ADR con el modelo de autoridad y reconciliación. Ahí no se usará *last-write-wins* ciego para dinero.
- Preferencias del dispositivo (tema, privacidad, bloqueo, ids locales) en `expo-sqlite/kv-store`. No son datos financieros ni secretos.
