# ADR 0001 — Preparación multiusuario

- **Estado:** Aceptada
- **Fecha:** 2026-09-23
- **Contexto de la especificación:** Prompt Maestro V2 §117 (User), §150/§202 (IDs para sync), §194–§196 (tokens), §204 (autoridad local vs servidor), §207 (autorización server-side) y el requisito adicional *Multi-user readiness*.

## Requisito

> Siena será inicialmente single-user, pero el modelo de datos, autenticación, API y sincronización no deben asumir que existirá un único usuario para siempre. Las entidades financieras deben poder asociarse a una identidad propietaria. El acceso entre usuarios debe estar aislado server-side. En el futuro se podrán introducir espacios financieros privados y compartidos sin migrar o reconstruir el ledger principal.

## Decisión

### 1. El dueño del ledger es un *Workspace*, no un *User*

Separamos dos conceptos que en una app single-user suelen mezclarse:

| Concepto | Qué es | Responsabilidad |
| --- | --- | --- |
| `User` | Identidad que se autentica | Login, dispositivos, tokens |
| `Workspace` («espacio financiero») | Contenedor del ledger | Propiedad, aislamiento, sincronización |
| `WorkspaceMembership` | Relación user ↔ workspace con rol | Autorización |

Toda entidad financiera (`Account`, `Category`, `Transaction` y, después, presupuestos, inversiones, etc.) lleva:

- `workspaceId`: la **identidad propietaria**, o sea la frontera de aislamiento. Obligatoria e inmutable.
- `createdBy`: el usuario autor (auditoría y atribución en espacios compartidos).

Un workspace es `PERSONAL` (exactamente un miembro, `OWNER`) o `SHARED` (varios miembros con roles `OWNER` / `EDITOR` / `VIEWER`). **Ambos usan exactamente las mismas tablas.** Un espacio compartido es un workspace más con más membresías, así que introducirlo no toca ni una fila del ledger.

Alternativas descartadas:

- *`userId` en cada fila:* compartir exigiría migrar filas o duplicar datos, y transferir la propiedad obligaría a reescribir el ledger.
- *Una base de datos por usuario:* complica los espacios compartidos, las consultas agregadas del servidor y las migraciones.

### 2. Single-user hoy = un usuario local + un workspace personal

En el primer arranque, `WorkspaceService.createLocalOwner()` crea:

1. un `User` con `identityKind = 'LOCAL'` (sin cuenta en servidor),
2. su workspace `PERSONAL`,
3. una membresía `OWNER`.

La app guarda ambos ids en la configuración local. Todo el código (incluida la app offline) pasa por el mismo `authorize()`. No existe un «modo single-user» con atajos que luego haya que quitar.

### 3. Autorización: un solo punto de entrada, sin ids confiados del cliente

```
Adaptador de autenticación ─► Principal ─► authorize(identity, principal, workspaceId) ─► AccessContext
                                                                                             │
                     servicios de dominio ◄── store.forWorkspace(ctx) ◄───────────────────┘
```

- `Principal` solo lo construye un adaptador de autenticación: desbloqueo local, sesión verificada o token cuyo hash coincide. Nunca se arma con un `userId` del body (§207).
- `authorize()` comprueba que el usuario existe, que el workspace existe y que la membresía está `ACTIVE`. Los permisos resultantes son los del rol ∩ los scopes del token.
- `AccessContext` solo puede emitirlo `authorize()`. Los repositorios y servicios validan en runtime que el contexto sea genuino (`assertAccessContext`), así que un objeto falsificado con otro `workspaceId` se rechaza.
- Si no eres miembro, la respuesta es `NOT_FOUND`, no `FORBIDDEN`, para no revelar qué workspaces existen (anti-enumeración / IDOR).
- Los tokens de API/Shortcuts quedan fijados a **un** usuario y **un** workspace, y sus scopes solo pueden *reducir* los permisos del rol. Revocar la membresía invalida también los tokens en la siguiente petición.

### 4. Aislamiento en tres capas independientes

1. **Aplicación.** No hay API de repositorio que acepte un `workspaceId` suelto. `LedgerStore.forWorkspace(ctx)` devuelve repositorios ligados al workspace del contexto: toda lectura filtra por él, toda escritura verifica `entity.workspaceId === ctx.workspaceId`, y una fila de otro workspace es indistinguible de una inexistente.
2. **Integridad referencial.** Cada tabla del ledger declara `UNIQUE (workspace_id, id)` y cada referencia entre filas es una FK compuesta `(workspace_id, x_id)`. Una transacción del workspace B **no puede** apuntar a una cuenta del workspace A, ni siquiera con SQL crudo. Aplica tanto en SQLite como en Postgres.
3. **Row-Level Security (solo servidor).** La API se conecta con el rol `siena_app` (sin `BYPASSRLS`) y en cada transacción fija `siena.workspace_id` *después* de `authorize()`. Las políticas `workspace_isolation` ocultan y bloquean cualquier otra fila. Si nadie fija el workspace, no se ve ninguna fila.

### 5. Sincronización y enlace con servidor sin re-key

- Todos los ids son UUIDv7 generados en el cliente, y el `workspaceId` es la unidad de sincronización.
- Al vincular el dispositivo con un servidor, el usuario local se autentica y el servidor **adopta** el workspace con su id existente, creando la membresía `OWNER` para la identidad del servidor. El `User` local pasa a `identityKind = 'LINKED'` y conserva su id. Si ese id ya existiera en el servidor (muy improbable con UUIDv7), se registra un alias en una tabla `user_identity_links`, nunca reescribiendo filas del ledger.
- El protocolo de sync opera por workspace: un dispositivo solo recibe los cambios de los workspaces donde su usuario tiene membresía activa. El modelo de autoridad y reconciliación (§203–§204) se definirá en un ADR propio antes de implementar el sync.

## Consecuencias

- ✅ Pasar a espacios compartidos es una funcionalidad nueva, no una migración del ledger.
- ✅ Los mismos servicios de dominio sirven a app móvil, PWA, API y Shortcuts (§205).
- ✅ La misma suite de contrato (`runLedgerStoreContract`) valida el aislamiento en cada adaptador de persistencia.
- ⚠️ Cada consulta incluye `workspace_id`, así que los índices deben empezar por `workspace_id`.
- ⚠️ Las consultas que abarquen varios workspaces (p. ej. «patrimonio total entre mi espacio personal y el compartido») se resolverán autorizando cada workspace por separado y agregando en el servicio, nunca con una consulta sin filtro.
- ⚠️ Hoy el dispositivo solo tiene las filas `User` de los miembros que conoce, así que `created_by` no es FK en SQLite. En Postgres sí lo es.
