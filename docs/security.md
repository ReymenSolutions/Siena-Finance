# Seguridad

## Aislamiento entre usuarios

Ver [ADR 0001](adr/0001-multi-user-readiness.md). En resumen:

1. `authorize()` es el único camino de un `Principal` autenticado a un `AccessContext`.
2. Los repositorios solo existen ligados a un workspace (`store.forWorkspace(ctx)`).
3. Las FKs compuestas `(workspace_id, id)` impiden referencias cruzadas en la base de datos.
4. En el servidor, RLS de Postgres con el rol `siena_app` y `siena.workspace_id` por transacción.

### Reglas para quien escriba la API

- Nunca leer `userId`, `workspaceId` ni `ownerId` del body para decidir acceso. El `workspaceId` de la ruta solo se usa como *entrada* de `authorize()`.
- Cada request: autenticar → `authorize()` → abrir una transacción → `set_config('siena.workspace_id', ctx.workspaceId, true)` → invocar el servicio.
- Responder `NOT_FOUND` tanto si el recurso no existe como si pertenece a otro workspace.
- Las respuestas de error usan `DomainError.code` y un mensaje seguro. Nunca SQL, stack traces ni ids internos (§199).

## Tokens de dispositivo / Shortcuts

- Fijados a un usuario **y** a un workspace, con scopes de mínimo privilegio (§195).
- Scopes efectivos = scopes del rol ∩ scopes del token. Un token nunca obtiene más de lo que su usuario tiene.
- En el servidor solo se guarda el hash. Revocar, expirar o perder la membresía invalida el token.

## Verificación

- `pnpm test` ejecuta la suite de contrato de aislamiento contra los stores en memoria y SQLite.
- `infra/postgres/verify-isolation.sql` comprueba RLS y FKs compuestas contra un Postgres real.
