# Seguridad

## En el dispositivo (Alpha 0.1)

- **Bloqueo** opcional con Face ID, Touch ID o biometría de Android (`expo-local-authentication`). Se pide al abrir y tras 30 s en segundo plano (§54).
- **Modo privacidad** de tres niveles (§53): normal, montos ocultos (`$****`) y completo (además oculta nombres de cuentas y porcentajes). Con privacidad o bloqueo activos, la app se cubre al pasar a segundo plano para no mostrar saldos en el selector de apps.
- **Sin datos sensibles innecesarios** (§26, §55): nunca se piden números completos de tarjeta, CVV, NIP ni contraseñas bancarias; solo se guardan los últimos 4 dígitos opcionales. No hay secretos en el código.
- **Confirmación** para acciones críticas (§158): eliminar cuentas, movimientos u operaciones de inversión. Los borrados son lógicos y se pueden deshacer.
- **Errores** con mensajes útiles y sin detalles técnicos (§159).
- **Auditoría** de altas, cambios, borrados y restauraciones (§126).

## Aislamiento entre usuarios (preparado para servidor)

Ver [ADR 0001](adr/0001-multi-user-readiness.md):

1. `authorize()` es el único camino de un `Principal` autenticado a un `AccessContext`.
2. Los repositorios solo existen ligados a un workspace (`store.forWorkspace(ctx)`).
3. Las FKs compuestas `(workspace_id, id)` impiden referencias cruzadas, en SQLite y en Postgres.
4. En el servidor, RLS de Postgres en **todas** las tablas del ledger, con el rol `siena_app` y `siena.workspace_id` por transacción. La auditoría es append-only para ese rol.

### Reglas para quien escriba la API

- Nunca decidir acceso con `userId`, `workspaceId` ni `ownerId` del body.
- Cada request: autenticar → `authorize()` → transacción con `set_config('siena.workspace_id', …, true)` → servicio.
- `NOT_FOUND` tanto para lo inexistente como para lo ajeno. Errores con `DomainError.code`, sin SQL ni stack traces (§199).
- Tokens de dispositivo ligados a usuario y workspace, con scopes de mínimo privilegio. Solo se guarda su hash (§194–§196). Idempotency keys por workspace (§197).

## Verificación

- `pnpm test`: la suite de contrato de aislamiento corre contra los stores en memoria y SQLite.
- `infra/postgres/verify-isolation.sql`: RLS, FKs compuestas y auditoría append-only contra un Postgres real.
