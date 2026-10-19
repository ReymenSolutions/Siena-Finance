# Auditoría funcional y QA

Base inspeccionada: `cc818b0`. Fecha de corte: 2026-10-18, America/Mexico_City. Esta entrega es de auditoría: no corrige el producto, no cambia permisos ni datos reales y no ejecuta operaciones sobre producción.

## Alcance y límites de la evidencia

Se inspeccionaron los flujos de cuenta, sesiones, administración, sincronización, Atajos y acceso al agente. Los casos financieros, UI, IA y continuidad se amplían en los documentos 04–08; el inventario transversal está en 01 y la matriz consolidada en 09.

**Código presente no significa comportamiento verificado.** Las tablas siguientes distinguen revisión de contratos, reproducción puntual y ejecución de suites. Los tests existentes se citan como cobertura localizada, no como PASS automático. El registro de ejecución consolidado por el auditor coordinador determina qué suites terminaron satisfactoriamente. No se probó una sesión real de producción ni iPhone/Safari nativo.

Dos reproducciones pequeñas usaron código real, fixtures sintéticos y SQLite `:memory:`. Los programas se crearon exclusivamente en `/tmp`; no forman parte de la implementación ni usan claves reales. Una tentativa de escuchar en `127.0.0.1` recibió `EPERM`; se sustituyó exclusivamente para estos casos por invocación del handler con streams en memoria. Esto **no** valida red, proxy, TLS ni cookies del navegador.

## Roles reales y ámbitos

| Identidad | Fuente real | Puede hacer | No concede |
| --- | --- | --- | --- |
| Anónimo | Sin cookie ni secreto de dispositivo | Login, recuperación, invitaciones/registro según configuración, health y webhooks con su propia firma | Datos personales, gestión de usuarios o ejecución del agente |
| MEMBER | `apps/relay/src/store.ts:480` | Cuenta propia, dispositivos, datos propios, integraciones, facturación propia, agente según flags/cuotas | Gestión de otros usuarios, logs o configuración global |
| ADMIN | Mismo enum del relay | Lo anterior más usuarios, invitaciones, planes/cuotas, ventas, feedback y logs | Lectura directa del ledger ajeno mediante `/api/data/v1`; no hay rol de superusuario financiero en esa API |
| OWNER de workspace | `packages/domain/src/identity/scopes.ts`; relay `app.ts:1712` | Administrar su workspace, editar y leer | Administración global del servidor |
| EDITOR de workspace | `identity/scopes.ts`; membresía compartida | Leer/escribir según scopes; subir sobre compartido | Invitar o cambiar permisos de otros miembros en relay |
| VIEWER de workspace | Mismas fuentes | Lectura; descarga de sobre compartido | Escritura; el servidor rechaza PUT vault |
| Dispositivo invitado | `app.ts:718` y `app.ts:947` | Solo `/api/sync/v1/spaces/<su espacio>/…` con su membresía | Cuenta personal, IA, precios, Atajos o Agent |
| Token de Atajo | `app.ts:566` | Solo POST de eventos a su integración | Lectura de inbox, sync, gestión de integraciones o uso de IA |

`USER` no es un rol del relay actual: el equivalente funcional solicitado por el prompt es **MEMBER**. `OWNER` no equivale a ADMIN. La propiedad de filas personales procede del `user_id` autenticado; el `workspaceId` personal es un alias de dispositivo y **no debe utilizarse como frontera de autorización** (AGENTS.md, regla 1; `agent/account-data-source.ts`).

## Administración legítima y privacidad financiera

| Capacidad | MEMBER | ADMIN | Evidencia / condición |
| --- | --- | --- | --- |
| Leer/escribir ledger propio | Sí | Sí, el propio | `app.ts:1627`; `store.ts:1390` filtra `user_id` |
| Leer ledger de otra cuenta pasando `userId` | No | No por esta API | Owner sale de sesión; `account-data.test.ts:103` cubre aislamiento y extra `userId` |
| Invitar/promover/desactivar/eliminar usuarios | No | Sí | Gate `app.ts:1293`; `account-routes.ts:648` y `:730` |
| Quitar último administrador / desactivarse | No | Rechazado | `account-routes.ts:679`; defecto de atomicidad AUTH-001 en payload combinado |
| Generar enlace de recuperación ajeno | No | Sí | `account-routes.ts:710`; el token se devuelve al administrador incluso si se envía correo |
| Leer feedback y capturas enviados voluntariamente | No | Sí | `app.ts:1446` y `:1463`; las capturas pueden incluir finanzas |
| Ver ventas y clientes Siena+ | No | Sí | `app.ts:1361`; ingresos de la plataforma, distintos del ledger del cliente |
| Ver logs / cambiar retención | No | Sí | `app.ts:1295`; redactados, con políticas propias |
| Cambiar claves externas desde UI | No | No localizado | Son variables de entorno del relay; administración ofrece prueba/estado/cuotas, no editor general de secrets |
| Descifrar datos mediante acceso VPS y clave del servidor | No por rol app | Fuera de los roles de app | Acceso operativo separado; ADR 0003 reconoce cifrado servidor, no E2E personal |

La ausencia de endpoint de lectura financiera ajena **no impide** que un administrador con poder de recuperación cambie la contraseña de una cuenta sin MFA y se autentique como titular. Es un límite del modelo de confianza, no un IDOR demostrado. La MFA habilitada se conserva al restablecer la contraseña (`account-routes.ts:241` y `:293`); no se debe afirmar que el reset omite MFA. Las frases absolutas de privacidad requieren revisión, véase AUTH-004 en 03.

## Trazabilidad funcional de cuentas y permisos

| Módulo / pantalla | Acción visible o flujo | Cliente / contrato | API y validación | Persistencia | Prueba existente / estado de auditoría |
| --- | --- | --- | --- | --- | --- |
| Login | Entrar con contraseña; segundo factor | Login web y `shortcuts-relay.ts` | POST auth `login` / `devices/login`; credenciales Zod, scrypt, límites y TOTP | `users`, `devices`, auditoría | `accounts.test.ts`, `security.test.ts`; ejecución según 09 |
| Login | Face ID/passkey | `features/passkeys.ts`; `e2e/passkeys.mjs` | Login options/verify; RP, Origin, challenge de un uso, UV requerida | `user_passkeys`, sesión nueva | `account-data.test.ts:181`; E2E no ejecutado por esta revisión |
| Recuperación | Pedir enlace y cambiar contraseña | Login / enlaces en fragmento | `password/forgot`, `reset/check`, `reset`; token TTL y un uso | `user_tokens`; contraseña; revocación de sesiones | `accounts.test.ts:220` y `:237` |
| Registro | Invitación individual, grupo u abierto | Login, group-links, Usuarios | `invites/*`, `join/check`, `signup*`; cupo, fecha y confirmación por correo si disponible | `users`, tokens, group invites | `signup.test.ts`; no asumir que registro abierto está activado |
| Mi cuenta | Nombre y consentimiento IA | `authCall('/account')` | PATCH; solo campos permitidos | `users` | Contrato inspeccionado; UI completa pendiente |
| Mi cuenta | Activar/desactivar MFA | `/account/2fa/*` | Contraseña + código; secretos cifrados; recuperación en hash | `users` | `accounts.test.ts:279` |
| Mi cuenta | Contraseña y sesiones | `/account/password`, `/sessions*` | Contraseña actual; ownership de sesión; expiración | Hash de contraseña y secretos, revocaciones | `security.test.ts:115`, `:137`, `:262`; `accounts.test.ts:305` |
| Administración | Cambiar email/rol/plan | `admin.tsx`, Usuarios | PATCH `/users/:id`; gate ADMIN y esquema de campos | `users`, suscripciones, auditoría | AUTH-001: FAIL reproducido en caso combinado |
| Administración | Feedback/capturas | Feedback inbox | Crear autenticado; leer/cambiar/eliminar ADMIN | `feedback`; bytes JPEG/PNG y límites | `signup.test.ts:185`; no captura real enviada |
| Administración | Logs, retención, exportación, holds | `/logs` | ADMIN y validaciones específicas | `log_events`, políticas y maintenance | `logs.test.ts`; ver 07 para trazabilidad |
| Datos | Sync personal multi-device | `account-sync.ts`, `dataCall()` | Sesión propietaria, tablas allowlist, schema de filas, tamaño y capabilities | `account_rows` y cursor, transacción | `account-data.test.ts:103`, `:129`, `:149` |
| Compartidos | Crear, invitar, cambiar permiso, salir, sync | `syncCall()` | Membership por dispositivo; VIEWER no escribe; CAS de versión | Spaces/members/invites y sobres E2E | `sync.test.ts:36`, `:78`, `:119`, `:141` |
| Atajos Apple | Conectar, mostrar token una vez, rotar/revocar | Integraciones iOS; `shortcuts-relay.ts` | Device/cookie para gestión; Bearer para evento | `integrations`, inbox, event IDs | `relay.test.ts`, `security.test.ts:248`; no Apple Wallet real |
| Atajos Apple | Descargar, revisar, confirmar gasto | Inbox / revisión; TransactionImportService | Owner de inbox; ACK con IDs acotados; dominio autoriza import | Inbox + imports/transactions locales | `relay.test.ts:265`; dedup secundaria en dominio |
| Siena+ | Checkout y portal propios | `siena-plus` | Sesión propia; plan/método allowlist; provider server-side | Subscriptions, sales; eventos idempotentes | `payments.test.ts`, `mp-payments.test.ts`; providers mock, no cobros |
| Agent | Abrir / reintentar / analizar explícitamente | `siena-agent.ts`, pantallas de Intelligence | Mismo auth + cuenta personal + flag módulo + selección validada | Evidence, proposals, chat y versiones | Suites especializadas; AUTH-003 para Thesis deshabilitado |

### Lo que no se ejecutó ni debe certificarse

- Recorrido de **todos** los botones, formularios, diálogos y acciones de la app con datos sintéticos en navegador real. No se certifica cobertura visual integral.
- Inicio de sesión/rotación/revocación real en iPhone y sincronización simultánea Safari/iPad/Android.
- Cobros, reembolsos y webhooks contra proveedores reales. No se realizó transacción real alguna.
- Conexión live Anthropic/FMP, caducidad real de credenciales, configuración efectiva del VPS o planes/licencias.
- Notificaciones push/Apple Wallet/Atajos instalados y ejecutados en dispositivo físico.
- Auditoría formal multipasada de seguridad ni pentest; véase 03.

## Defectos y reproducciones funcionales

### AUTH-001 — PATCH administrativo rechazado deja cambios parciales

- **Severidad:** P2, defecto confirmado. Actor: ADMIN autenticado. Endpoint: PATCH `/api/auth/v1/users/:id`.
- **Esperado:** si el servidor rechaza un cambio de permisos/plan, ninguna parte del payload debe persistir; no debe enviarse notificación de un cambio cancelado.
- **Observado:** `updateUser` actualiza email y registra/notifica el cambio en `account-routes.ts:668` antes de comprobar último admin/self/admin_ai en `:679`; actualiza role/name en `:683` antes de rechazar un cambio de plan de una suscripción Stripe en `:685`. No hay transacción global ni guard previo en la ruta (`app.ts:1563`).
- **Reproducción ejecutada:** SQLite en memoria, un único administrador sintético; llamar `createAccounts(...).updateUser(admin, admin.id, {email: <otro email sintético>, role: 'MEMBER'}, at)`. Devuelve excepción 400 `last_admin`; el email queda cambiado y el rol sigue ADMIN.
- **Evidencia de ejecución:** `/tmp/siena-auth-review.ts`, bundle `/tmp/siena-auth-review.mjs`, salida `/tmp/siena-auth-review.log`: `expected email unchanged: false`, `observed email changed despite rejection: true`. El programa imprime booleanos/código, no secretos ni datos financieros.
- **Protecciones equivalentes revisadas:** Zod, gate ADMIN, validación de email único y último administrador están presentes; ninguna revierte el primer UPDATE. El método de store hace UPDATE inmediato.
- **Impacto / probabilidad:** edición administrativa combinada puede cambiar acceso/nombre pese a mostrar un error; probabilidad media en clientes que envían varios campos. No permite que MEMBER adquiera rol.
- **Remediación propuesta:** validar el conjunto completo antes de mutar, aplicar cambios y auditoría en transacción, correo después de commit. Prueba de aceptación: payload combinado inválido conserva todos los valores originales y no genera correo de cambio; cubrir last_admin, self, admin_ai y pays_by_card.

### AUTH-003 — Thesis deshabilitado aún responde 404

- **Severidad:** P2, defecto confirmado de disponibilidad. No es bypass de autorización.
- **Esperado:** módulo deshabilitado responde 503 `agent_module_disabled`, según AGENTS.md regla 4; un recurso ajeno/inexistente sigue 404.
- **Observado:** guards de Thesis en `app.ts:1035` y `:1058` lanzan 404 `not_found`; los demás módulos, por ejemplo Research (`:1083`), usan 503 específico.
- **Reproducción ejecutada:** `createRelay`, usuario/dispositivo sintéticos, Agent global activo y `options.thesis` ausente; POST `thesis/read` a handler en memoria devuelve `404 not_found`; control Research deshabilitado devuelve `503 agent_module_disabled`. No intervienen navegador, nginx ni provider.
- **Evidencia:** `/tmp/siena-auth-handler-review.ts`, `/tmp/siena-auth-handler-review.log`.
- **Protecciones equivalentes revisadas:** autenticación y gate de cuenta personal ocurren antes; frontend maneja 404 de recurso/ruta y 503 de módulo de manera diferente. El guard backend impide distinguir la causa.
- **Remediación propuesta:** uniformar los dos guards sin cambiar contratos de recursos. Aceptación: módulo off →503 tipado; recurso ajeno autenticado →404; anónimo →401; no se borra cache local ni se ejecuta IA al reintentar.

## Casos pendientes y casos puntuales ejecutados

| ID | Módulo / rol | Precondición y procedimiento seguro | Esperado | Observado / evidencia | Estado |
| --- | --- | --- | --- | --- | --- |
| QA-AUTH-01 | Admin / ADMIN | Base sintética, único admin; combinar email nuevo y democión propia | 400 sin mutaciones | 400 con email alterado; `/tmp/siena-auth-review.log`; AUTH-001 | FAIL |
| QA-AUTH-02 | Disponibilidad / MEMBER o ADMIN personal | Agent activo, Thesis off; invocar handler read | 503 de módulo | 404; Research control 503; `/tmp/siena-auth-handler-review.log`; AUTH-003 | FAIL |
| QA-AUTH-03 | Cifrado / cuenta personal | Arrancar entrypoint producción con Agent off y sin key, en staging sintético; intentar sync | Inicio/escritura rechazados sin cifrado | Solo handler en memoria ejecutado: 200 y prefijo `p.`. Condición permisiva de main leída, entrypoint producción no ejecutado; ver AUTH-002 en 03 | NOT RUN para garantía del entrypoint; fallback local reproducido |
| QA-AUTH-04 | Sesión / MEMBER | Browser staging; login, expirar 7/30 días, rotar cookie y revocar otro dispositivo | Cookie segura; antiguo secreto expira; solo owner revoca | Casos presentes en security.test; navegador no ejecutado por esta revisión | NOT RUN |
| QA-AUTH-05 | Passkey / MEMBER | Autenticador virtual en staging; registrar/login/UV/replay/userHandle ajeno | Success válido; rechazos sin enumeración | Script `e2e/passkeys.mjs` existente; físico iPhone sin acceso | NOT RUN |
| QA-AUTH-06 | MFA / MEMBER | Fixture setup, password/código inválido, replay, recovery code repetido, disable | Un solo uso y contraseña requerida | Pruebas existentes accounts.test; remitir ejecución consolidada | NOT RUN |
| QA-AUTH-07 | BOLA / MEMBER y ADMIN | Dos cuentas; cambiar IDs de integration/inbox/session/data/Agent; extra userId | Ninguna lectura ni cambio ajeno; owner preservado | Suite security/account-data y Agent existente; sin manipular producción | NOT RUN |
| QA-AUTH-08 | Permisos / MEMBER | Invocar cada ruta admin directa con sesión MEMBER | 403, cero cambios | Gate real localizado; ampliar tabla de rutas exhaustiva | NOT RUN |
| QA-AUTH-09 | Shared / VIEWER-EDITOR-OWNER | Invitar una vez, expirar, cambiar rol/revocar; PUT/GET vault | VIEWER no escribe; editor no administra; revocado no accede | Casos sync.test; no ensayo dispositivo físico | NOT RUN |
| QA-AUTH-10 | Atajos / token | Mismo eventId antes/después de ACK; token revocado; payload inválido | Idempotencia, 401/422 y ninguna mutación financiera automática indebida | relay/security tests y dedup dominio localizados | NOT RUN |
| QA-AUTH-11 | Pagos / MEMBER | Stripe/MP mock aislado, firma vieja/incorrecta, replay, ID de otro cliente | Ninguna concesión indebida; retry recuperable | payments/mp-payments tests; no proveedores reales | NOT RUN |
| QA-AUTH-12 | Privacidad / ADMIN | Cuenta fixture sin MFA; emitir reset y verificar capacidades; revisar consentimiento | Modelo y copy no prometen imposibilidad criptográfica de acceso admin | Flujo de recuperación leído; no takeover ni envío de emails reales | NOT RUN |
| QA-AUTH-13 | Auditoría / ADMIN | Promoción/desactivación/reset de fixture; reconstruir actor y target | Actor, objetivo, antes/después y Request ID | Revisión señala límites en store.audit; ver 07 | NOT RUN |
| QA-AUTH-14 | Producción / operación | Verificar key presente y volumen restaurable sin exponer valor | No producción plaintext; conservar SIENA_SECRET_KEY | VPS/env no inspeccionados | BLOCKED |

Los NOT RUN anteriores son casos de aceptación completos (API+navegador/operación), no una afirmación de que la suite automatizada relacionada falló. No se suman como PASS por compartir nombre con un test. En QA-AUTH-03 se reprodujo el fallback del handler y se inspeccionó el riesgo de configuración permitido por el entrypoint; no se ejecutó ese entrypoint ni se afirma que el VPS actual guarde datos sin cifrar.

## Orden recomendado de corrección y revalidación

1. Cerrar los bloqueos de evidencia y la configuración segura de persistencia de AUTH-002 (03), sin rotar la clave existente.
2. Corregir atomicidad administrativa AUTH-001 y añadir regresiones combinadas; mantener control de último administrador.
3. Unificar disponibilidad Thesis AUTH-003 y probar recuperación conservando cache.
4. Decidir y documentar poderes de recuperación administrativa y MFA (AUTH-004); evitar promesas absolutas.
5. Ejecutar matriz de roles completa en staging con datos sintéticos, navegador real y dispositivos Apple; completar cobertura y evidencia de todas las acciones, no solo los happy paths existentes.


## Consolidación ejecutada por coordinación

Snapshot cc818b0. Los resultados individuales y comandos completos están en09. Lint y tipos PASS; builds relay/web PASS. Suites consolidadas890casos:887PASS/3FAIL; persisten timeouts5000ms en cuotas/Stripe/lockout, no se atribuyen a vulnerabilidades ni se falsea un pnpmcheckPASS. Primera ejecución tuvo contención; el retake acotado pasó dominio434/434 ySQLite80/80. No se cambiaron aserciones ni límites de tiempo.

- Browser alerts.mjs dark:PASS de umbrales/deduplicación/historia.
- Browser backup.mjs:PASS, patrimonio sintético47,650idéntico y segunda restauración0nuevos/0actualizados/30sin cambios.
- smoke.mjs:FAIL al buscar botónComida; el presupuesto actual usa un selector plegado. No prueba que falle crear presupuesto, sí que la regresión no llega al final.
- admin-panel.mjs:aserciones impresas adminpanelok; runnerFAIL por cinco503. Repetición con un fixture nuevo y observador que solo registra método/ruta/status/código: todos fueron POST/api/agent/v1/monitoring/rules→503agent_disabled. El fixture e2e-stack no habilitaAgent; MonitoringForegroundAgent maneja el estado degradado y deja de consultar hasta reinicio (features/monitoring-foreground.tsx:9). No se reporta como falla de auth ni ausencia de permisos admin. El origen localhost exacto es necesario; primer127 causó403CSRF legítimo. No se ignoraron errores del runner para marcarPASS. Evidencia:/tmp/siena-audit-admin-http.ndjson, admin-trace.log.
- UX labels:FAILDOM/AX; touchscroll, Sheet y ausencia de pageerrors:PASS parcialesChromium móvil/escritorio. Lector/Safari/hardwareNOTRUN.

### QAE-001 — P2 — Smoke desactualizado respecto del selector de categorías

Evidencia apps/mobile/e2e/smoke.mjs:65espera getByRole(button,Comida), mientras el formulario actual muestra Select cerrado Elegircategorías. Captura/tmp/siena-audit-smoke/failure.png y timeout30000ms. Actualizar la prueba en una implementación posterior usando el flujo real, preservando assertions contables y estados. También declarar en el harness administrativo el resultado esperado de módulos opcionales apagados, con ruta/código precisos, sin suprimir5xx genéricos. No se cambió ningún test durante esta auditoría.

### QAE-002 — P3 — Prueba de migración acoplada a un directorio del agente

Evidencia apps/relay/test/mp-payments.test.ts:244–246: construye /tmp/claude-0/mp-migration-<random>.dbsin crear el directorio. En entorno limpio falló unabletoopendatabasefile; después de crear únicamente ese directorio temporal, el caso pasó en la repetición dirigida. Esto no es una migración productiva fallida. Futurofix:os.tmpdir()+mkdtemp, cleanup e independencia del nombre del agente; aceptar con test que pase en entorno limpio. No se modificó el archivo de prueba.
