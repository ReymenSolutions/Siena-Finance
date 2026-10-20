# Registro de remediación de la auditoría

Evidencia histórica intacta: los doce documentos originales (snapshot `cc818b0`) no se modifican. Aquí se registra, por ID, qué se corrigió, con qué prueba y qué límites quedan. **El dictamen NO-GO no cambia** hasta demostrar las condiciones de [11](11_PRODUCTION_READINESS.md). Nada de esto se aplicó a producción ni se desplegó.

Línea base (2026-10-19, sobre `2a91915` = auditoría + `cc818b0`): `pnpm typecheck`, `pnpm lint` y las suites de dominio, SQLite y relay en verde cuando se corren sin carga concurrente. Con otros procesos de Vitest corriendo a la vez, `apps/relay/test/security.test.ts` (bloqueo de IP/cuenta y alertas de seguridad, que usan hashing de contraseñas) agotó su tiempo en 2 casos; solo, pasa 16/16. Es contención de CPU, no una falla de lógica; no se subieron límites ni se redujo el costo del hashing.

## FIN-006 — precio anterior a un split (corregido en dominio)

- **Vigente:** sí. Reproducido con datos sintéticos (`FIN-T11`): compra 1 a 100, precio manual 100, split 2:1 → valor 200 y ganancia 100 sin evento económico.
- **Causa:** `currentPrice` elegía el snapshot más reciente sin considerar splits posteriores a la cotización.
- **Corrección:** `PositionState.splits` guarda los splits aplicados y `toCurrentBase` lleva el precio de una cotización anterior a la base actual (`× denominador / numerador` por cada split posterior a su fecha). Solo cambia el número: la fecha y el origen (`MANUAL`/`PROVIDER`) se conservan y no se reescribe ningún snapshot guardado. Un precio posterior al split no se ajusta. `packages/domain/src/investments/engine.ts`.
- **Pruebas** (`packages/domain/test/audit-fin-splits.test.ts`, fallaban antes): split 2:1 y reverse 1:10 con cotización anterior; varios splits encadenados; cotización posterior sin ajuste; compra posterior sin contaminar costo. Regresión: suites de dominio/SQLite/relay.
- **Límite:** la fecha del split es la de su operación; una cotización del proveedor del mismo día del split se ajusta solo si su hora es anterior a la del split registrado. Cotizaciones de proveedor en vivo del Agente (`quotes`) no se ajustan (son posteriores). No se probó con proveedor real.

## FIN-003 — residuo de un reverse split (corregido; política mínima, decisión contable pendiente)

- **Vigente:** sí (`FIN-T04`/`FIN-T05`): lote de 0.00000001 acciones, reverse 1:1000 → cantidad 0 con costo 100 minor, que después consumía una compra/venta nueva.
- **Política aplicada (sin inventar eventos):** (1) un split nuevo que dejaría un lote con costo y sin acciones **se rechaza** al registrarlo, con instrucción de registrar antes la venta de la fracción (cash-in-lieu) real del broker; no se crea ningún ingreso ni pérdida; (2) en historiales ya guardados, el costo de esos lotes se separa en `PositionState.residualCostMinor`: queda visible (aviso en la pantalla del activo), **no** se consume en ventas posteriores ni pasa a compras nuevas. `engine.ts`, `service.ts` (`insert`), `asset/[symbol].tsx`. El replay no lanza error con datos heredados (regla de AGENTS.md: no bloquear sync).
- **Pruebas** (`audit-fin-splits.test.ts`, 3 nuevas): rechazo sin cambios en el historial; reverse sin residuo aceptado conservando costo; historial heredado: costo aparte (100), ganancia de la venta posterior 100 (no 0), costo base 0.
- **Decisión (dueño, 2026-10-20): se confirma la política mínima.** El costo de la fracción se reconoce como pérdida/ganancia **solo cuando se registra la venta real de la fracción (cash-in-lieu)** del broker, antes del split (o borrando el split, registrando la venta y volviéndolo a registrar si el historial ya lo tenía). Nunca se estima ni se reconoce solo. Prueba que lo fija: `audit-fin-splits.test.ts` («política elegida…»: costo 1.00 − cobro 0.40 → −0.60 realizado, sin residuo).

## AUTH-002 — persistencia personal sin clave en producción (corregido en código; despliegue por verificar)

- **Vigente:** sí. `main.ts` solo abortaba sin `SIENA_SECRET_KEY` si `NODE_ENV=production` **y** `SIENA_AGENT_ENABLED=1`; con Agent apagado el relay arrancaba y `sealRow` guardaba filas como `p.<JSON>`.
- **Corrección:** `apps/relay/src/key-policy.ts` (`missingKeyInProduction`): en producción sin clave el relay **no arranca**, con Agent 0, 1 o sin definir. Desarrollo y pruebas conservan el fallback `p.`. La lectura de filas `p.` heredadas se mantiene (`openRow`). La clave existente no se cambia ni se genera nada.
- **Prueba:** `apps/relay/test/key-policy.test.ts` (matriz producción/desarrollo × clave × Agent; el mensaje no contiene claves).
- **Efecto operativo (sin aplicar):** un VPS en producción que hoy corriera **sin** `SIENA_SECRET_KEY` dejará de arrancar al actualizar. `deploy/siena/README.md` ya exige la clave; verifica que `deploy/siena/.env` la tenga antes de `update.sh` y **no** generes otra si ya hubo datos.
- **Pendiente (decisión/operación):** inventariar si existen filas `p.` en el VPS y recifrarlas de forma controlada. No se escribió ninguna migración de recifrado: exige respaldo previo, ventana y verificación con la clave real, que no tengo. Hasta entonces esas filas siguen legibles en claro en disco.

## AUTH-002 — seguimiento: herramienta para cifrar las filas `p.` heredadas

- **Hecho:** `apps/relay/src/reseal.ts` y `reseal-cli.ts` (se empaquetan como `reseal.mjs` en la imagen del relay): informan cuántas filas están legibles (`p.`) y, solo con `--apply --confirm-backup`, las cifran con `SIENA_SECRET_KEY` (formato `v1.`) en una sola transacción, reabriendo y comparando cada fila antes de confirmar. Solo reescribe `account_rows`, `agent_runs` y `agent_proposals`; cualquier otra columna que parezca `p.` se reporta como «revisar a mano». Es repetible. Procedimiento para el operador en `docs/deployment.md` («Cifrar filas guardadas en claro»).
- **Prueba:** `apps/relay/test/reseal.test.ts` con base sintética (conteo, cifrado y verificación, lo ajeno intacto, repetible, reversión ante fallo).
- **Límite:** **no se ejecutó contra el VPS real.** Los respaldos previos conservan los datos legibles dentro del archivo age.

## AI-001 — contabilidad de uso de Agent (parcial: telemetría corregida; entitlement/cuota mensual pendiente de decisión)

- **Vigente:** sí. Con cuota 0 y Research configurado: HTTP 200, `aiTokens=[]`.
- **Corregido (contabilidad):** `enforceAgentAI` (`apps/relay/src/agent/ai-enforcement.ts`) ahora suma al agregado administrativo (`ai_tokens`, por mes y modelo) **una vez** el uso devuelto por cada inferencia real de **cualquier** módulo Agent (Research, Portfolio, Thesis, Scout, Monitoring, Advanced, Chat). Se quitó el conteo propio de Chat (`chat-orchestrator.ts`) para no duplicarlo. Una llamada que falla no suma cero ni se reintenta aquí: queda como uso desconocido en el run de cada módulo; las respuestas de caché no llegan al proveedor y suman 0; opt-out/bloqueo/pausa siguen sin despachar. La cuota legacy por usuario (`ai_usage`) **no** se mezcla.
- **Prueba:** `apps/relay/test/agent-enforcement.test.ts` (nueva, fallaba antes): una inferencia suma 100/50 una vez; fallo no suma ni reintenta; pausa no despacha; `aiUsage` legacy sigue en 0. Suite relay completa 29 archivos / 382 pruebas en verde.
- **Pendiente — decisión de producto (no resuelta aquí):** ¿hay un límite mensual de Agent? Opciones: (A) mantener sin límite y mostrar el uso Agent aparte en Administración (hoy ya está en el agregado); (B) allowance mensual propia de Agent (nueva columna/política, reserva atómica antes de despachar y reglas para uso desconocido); (C) unificar con la cuota legacy (cambia lo que ya ven los usuarios; no se hizo en silencio). Tampoco hay tarifas verificables: el costo estimado sigue en `null` cuando no se conoce.

## DEP-001 — dependencias vulnerables (parcial: 3 de 5 avisos resueltos; 2 sin versión parcheada)

- **Vigente:** sí (`pnpm audit --prod`: source-map-js, decode-uri-component, shell-quote, node-forge, braces).
- **Corrección:** `pnpm.overrides` en el `package.json` raíz: `source-map-js >=1.2.2`, `decode-uri-component >=0.5.0`, `shell-quote >=1.11.0`; lockfile regenerado (0.5.0 / 1.12.0 / 1.2.2). Verificado: `pnpm install --frozen-lockfile`, `pnpm web:export`, `pnpm -s check` (exit 0) y e2e `category-select` y `budget-lifecycle` contra el export nuevo.
- **Sin versión parcheada (excepción documentada):** `node-forge` y `braces` (severidad alta). Solo aparecen en la cadena de herramientas de Expo CLI/metro (build/dev), no en el código que corre en el relay ni en el bundle de la PWA. No se añadió ningún proveedor ni se forzó una versión inexistente. Revisar de nuevo con `pnpm audit --prod` en cada actualización de Expo; mientras tanto el riesgo se acepta solo en entorno de build.
- **Límite:** no es un escaneo de seguridad formal; el dictamen NO-GO no cambia.

### DEP-001 — seguimiento: excepción acotada y vigilada

- **Verificado:** los últimos `node-forge` (1.4.0) y `braces` (3.0.3) publicados siguen dentro del rango vulnerable (`<=1.4.0` y `<=3.0.3`): **no existe versión parcheada** a la que subir. Ambos llegan solo por `expo > @expo/cli` (herramienta de build); no aparecen en el bundle web exportado ni en `apps/relay/dist/relay.mjs`.
- **Hecho:** las dos GHSA (`GHSA-86w9-cpqp-85rv`, `GHSA-vfj7-8cjw-p6xm`) quedan en `pnpm.auditConfig.ignoreGhsas` del `package.json` raíz y `pnpm audit:prod` (`--audit-level=high`) sale limpio, de modo que **cualquier aviso nuevo sí hará fallar** la revisión. La excepción no es silenciosa: el reporte sigue mostrando «2 ignored».
- **Mantenimiento:** al actualizar Expo (o cuando salga una versión parcheada de cualquiera de los dos), quita la GHSA correspondiente de `ignoreGhsas` y corre `pnpm audit:prod`. Mientras tanto no uses `expo` CLI con entradas no confiables (p. ej. sirviendo el dev server a una red pública).
- **Límite:** no es un escaneo de seguridad formal ni cubre dependencias de desarrollo.

## OPS-002 — el snapshot aceptaba una base vacía de un volumen equivocado (corregido)

- **Vigente:** sí por lectura de `backup.sh` (Docker crea un volumen inexistente; `DatabaseSync` creaba una base vacía que pasa `integrity_check`).
- **Corrección:** `deploy/siena/backup.sh` valida el origen antes de cifrar o aplicar retención: `docker volume inspect` (el volumen debe existir), `relay.db` debe existir (se abre en solo lectura, SQLite ya no crea nada) y debe contener las tablas del relay (`devices, integrations, inbox, seen_events, vaults, spaces, space_members, audit`). Con `set -eu`, cualquier fallo sale con código 1 **antes** de borrar copias antiguas.
- **Prueba:** `apps/relay/test/backup-script.test.ts` ejecuta el script real con un `docker` simulado y `age` real: volumen inexistente, volumen sin base, base ajena y caso correcto (cifra y aplica retención). Fallaba antes de la corrección.
- **Límite:** el simulado no sustituye una ejecución con Docker y el volumen real del VPS (sin evidencia aquí).

## OPS-001 — restauración integral y custodia externa de claves (sin cerrar: requiere operador)

- **Vigente:** sí. Es una brecha de evidencia operativa, no una pérdida observada.
- **Hecho:** el respaldo ya no puede salir de un origen vacío (OPS-002). `backup.sh` sigue cifrando solo `relay.db`; **no** se añadió `.env` ni `SIENA_SECRET_KEY` al mismo archivo, porque juntar base y clave anularía la separación que da el cifrado en reposo.
- **No se puede cerrar con fixtures:** la restauración completa desde una copia externa, la custodia fuera del VPS de `SIENA_SECRET_KEY`, la llave privada age y el `.env`, y los tiempos medidos (RTO/RPO) exigen un operador, un destino externo y el VPS real. No se tocó producción ni la clave.
- **Pendiente para el operador (checklist):** (1) definir `SIENA_BACKUP_OFFSITE_CMD` y confirmar que la copia llega; (2) guardar en un gestor de contraseñas, fuera del VPS: llave privada age, `SIENA_SECRET_KEY` y una copia del `.env`; (3) en staging, `restore-check.sh --ask` con la copia externa y levantar el relay con la clave guardada, entrar y leer datos; (4) anotar fecha, duración y resultado aquí. Sin ese registro, el criterio de salida de OPS-001 no está demostrado.

## QAE-002 — prueba de migración acoplada a un directorio del agente (corregido)

- **Vigente:** sí (`mp-payments.test.ts` usaba `/tmp/claude-0/…` sin crear el directorio).
- **Corrección:** `mkdtempSync(join(tmpdir(), 'siena-mp-migration-'))` y limpieza al final. Pasa en un entorno limpio sin ese directorio. Solo prueba; sin cambios de producto.

## FIN-004 — mensualidades que no conservan el total (corregido; reglas viejas sin cambio)

- **Vigente:** sí (10000 minor / 3 → 3333 × 3 = 9999).
- **Corrección:** nueva columna nula `RecurringRule.installmentTotalMinor` (principal). `splitInstallments` reparte el total: cuota redondeada y **última mensualidad = total − (n−1)·cuota** (si redondear hacia arriba dejara ≤ 0 en la última, se redondea hacia abajo); `occurrenceAmountMinor(rule, fecha)` (`recurring/engine.ts`) la usa el registro de la ocurrencia, el calendario, "seguro para gastar", el saldo diferido de la tarjeta y la notificación. Un total menor a 1 unidad menor por pago (0.01 en 3 meses) se rechaza con mensaje claro. Reglas guardadas antes (principal nulo) siguen cobrando la misma cuota: **no se reescriben ni se adivina su principal**.
- **Datos:** SQLite v27, Postgres `0021_installment_total.sql` (columna nula, sin backfill), respaldo `installmentTotalMinor` (default nulo), `WIRE_DEFAULTS` con nulo y prueba de fila vieja ampliada (`account-sync-old-rows.test.ts`).
- **Pruebas** (`packages/domain/test/audit-fin-installments.test.ts`, fallaban antes): 10000/3, 10000/6, 15/10, 3/3, 0.01/3 rechazado, 100/3 registrando los 3 pagos reales suma 100, JPY 100/6, regla heredada sin cambio.
- **Límite:** las mensualidades ya creadas conservan su comportamiento (hasta 1 centavo por mes de diferencia); para corregirlas habría que editar su monto final a mano o recrear el plan (decisión del usuario).

## AUTH-001 — PATCH administrativo rechazado dejaba cambios parciales (corregido)

- **Vigente:** sí. Un administrador único con `{email, role: 'MEMBER'}` recibía 400 `last_admin` pero el correo ya había cambiado.
- **Corrección:** `updateUser` (`apps/relay/src/account-routes.ts`) valida **todo** antes de escribir (correo en uso, último admin, auto-degradación, `admin_ai`, `pays_by_card`); luego aplica cambios y auditoría dentro de `store.atomic` (nuevo, `BEGIN IMMEDIATE`/`ROLLBACK`); el correo de aviso al correo anterior se envía **después** de confirmar.
- **Prueba:** `apps/relay/test/accounts.test.ts` («AUTH-001»; fallaba antes): payload combinado inválido conserva correo/rol/nombre/`ai_blocked`, no envía correo ni agrega auditoría; el payload válido se aplica completo y avisa una vez. Suite `accounts` 19/19.
- **Límite:** `store.atomic` no es reentrante (documentado); el aviso por correo puede fallar sin deshacer el cambio (comportamiento previo de `mail`).

## AUTH-003 — Thesis deshabilitado respondía 404 (corregido)

- **Vigente:** sí (`app.ts` guards de `thesis/*` y `thesis/commit`).
- **Corrección:** ambos guards responden `503 agent_module_disabled` como el resto de módulos. Un recurso ajeno con el módulo encendido sigue en 404; anónimo 401. No se borra caché local ni se ejecuta IA.
- **Prueba:** `apps/relay/test/thesis.test.ts` («AUTH-003»; fallaba antes con 404).

## OPS-004 — exportación de auditoría truncada sin cursor (corregido)

- **Vigente:** sí (5001 filas → 5000 exportadas; repetir devolvía las mismas).
- **Corrección:** `LogStore.export` acepta `after` (id ya recibido) y devuelve `{ events, hasMore, nextAfter }`; `GET /api/auth/v1/logs/export?category=…&after=<id>` valida el cursor (400 si es inválido) y la exportación queda en auditoría con categoría, cursor y filas. Quien exporta repite con `after=nextAfter` hasta `hasMore=false`.
- **Prueba** (`logs.test.ts`, fallaba antes): 5001 filas sintéticas, páginas hasta agotar, cada id exactamente una vez.
- **Límite:** la purga de auditoría **no** se vincula automáticamente a un archivo externo; no hay botón de exportación en la app (solo API). 20001 filas y legal holds no se probaron por separado.

## OPS-005 — auditoría crítica sin actor/objetivo/diff (corregido sin migración)

- **Vigente:** sí (cambiar rol no dejaba ningún evento).
- **Corrección:** `store.audit` acepta `actorId`, `targetId` y `detail` (solo cadenas cortas, números y booleanos); se escriben en el contexto del log AUDIT como seudónimos (`userRef`) junto al Request ID. Nuevas acciones `USER_ROLE_CHANGED` (de→a) y `USER_NAME_CHANGED` (sin el texto del nombre). `USER_DELETED`, `LOGS_RETENTION_CHANGED` (categoría, días anterior/nuevo), `LOGS_HOLD_CREATED/RELEASED` (id del hold) y `LOGS_EXPORTED` ahora llevan actor y detalle. La tabla `audit` no cambió.
- **Prueba** (`accounts.test.ts`, fallaba antes): rol MEMBER→ADMIN con actor ≠ objetivo, request id, sin correos, nombres ni ids crudos en el texto.
- **Pendiente (decisión):** qué lecturas administrativas sensibles deben auditarse (hoy solo cambios y exportación).

## OPS-007 — borrar usuario no borraba su feedback (corregido; política elegida)

- **Vigente:** sí.
- **Política aplicada:** al borrar la cuenta se **eliminan** sus comentarios (texto, vínculo e imagen), coherente con el aviso de privacidad. Alternativa no elegida: anonimizar (conservar el texto sin vínculo). Se eligió borrar porque el texto libre puede contener datos personales. **Requiere confirmación del responsable** si se prefiere conservar comentarios anónimos.
- **Prueba** (`accounts.test.ts`, fallaba antes): borra los de la persona y conserva los de otra.
- **Pendiente:** reaplicar el borrado tras restaurar un respaldo anterior (procedimiento operativo, no automatizado).

## OPS-008 — stdout con path crudo (corregido)

- **Corrección:** `accessLogLine` (`app.ts`) reutiliza `normalizePath` y `main.ts` la imprime; sin query, ids ni tokens.
- **Prueba:** `logs.test.ts` (UUID y `sst_…` → `:id`).

## OPS-003 — alertamiento independiente (herramienta entregada; falta tu destino de alertas y la prueba en el VPS)

- **Hecho:** `deploy/siena/watchdog.sh` + `install-watchdog-cron.sh` (cron cada 5 min): salud de `siena-web`/`siena-relay`, edad del último respaldo, disco, URL pública opcional; avisa por el comando que tú configures (`SIENA_ALERT_CMD`) una vez por cambio y al recuperarse, y manda un latido (`SIENA_HEARTBEAT_URL`) que permite a un servicio externo detectar un VPS caído. No añade proveedores ni guarda datos de Siena. Guía y ejemplos en `docs/deployment.md` («Alertas fuera del servidor»).
- **Prueba:** `apps/relay/test/watchdog-script.test.ts` (Docker simulado, df/date/stat reales): sin problemas manda latido y no avisa; respaldo viejo avisa una vez y avisa la recuperación; relay no sano + sin respaldos + disco lleno se reportan juntos.
- **Pendiente (tuyo):** elegir dónde recibir los avisos y ejecutar el instalador en el VPS; probar parando el relay. **No se ejecutó en el VPS.**

## OPS-006 — privacidad vs. retención de auditoría (corregido: la auditoría vence a los 365 días)

- **Decisión (dueño, 2026-10-20):** hacer cierto el aviso («hasta un año») en lugar de cambiarlo.
- **Corrección:** `logs.ts`: la categoría AUDIT tiene retención fija de 365 días en el mantenimiento automático (no se acorta ni se alarga); respeta las retenciones legales (*legal holds*); cada expiración queda registrada como `audit.expired` (con quién la corrió). `stats()` expone `auditExpiringSoon` (líneas que vencen en 30 días) para exportarlas antes con `GET /logs/export` si se quiere copia. `docs/logging.md` actualizado; el aviso de privacidad ya decía «hasta un año».
- **Pruebas** (`logs.test.ts`): retención fija de 365; expira lo viejo, no lo retenido ni lo reciente, registra `audit.expired`, es repetible y avisa lo próximo a vencer.
- **Límite / efecto al desplegar:** la primera corrida del mantenimiento **borrará la auditoría de más de un año** que exista (en el VPS actual, probablemente poca o ninguna). Si necesitas conservar algo, exporta antes (`/logs/export`) o crea una retención legal. Los respaldos antiguos conservan lo que ya contenían. Esto no es asesoría jurídica.

## AI-002 — apagar un módulo no contenía su acción dentro del chat (corregido para escrituras; lecturas = decisión)

- **Vigente:** sí. Chat ON + Monitoring OFF: `/chat/prepare` → 200 y `/chat/confirm` creaba la regla.
- **Corrección:** `ChatActions` recibe qué módulos corren (`ChatActionModules`, derivado en `app.ts` de las mismas opciones que protegen las rutas directas). `prepare` **y** `decide` exigen el módulo de la acción (`CREATE_ALERT`/`CREATE_MONITORING_RULE`→monitoring, `CREATE_PROPOSAL`→portfolio, `SAVE_OPPORTUNITY`→scout, `UPDATE_THESIS`→thesis); si está apagado responde `503 agent_module_disabled`. Un preview creado antes de apagar se rechaza al aceptar (no escribe, queda pendiente) y, al reactivar el módulo, puede aceptarse.
- **Prueba** (`agent-chat.test.ts`, fallaba antes con 200): 503 por HTTP, preview previo rechazado, reactivar conserva.
- **Decisión (dueño, 2026-10-20): los flags son un interruptor de apagado del dominio; también se bloquean las lecturas.** Hecho: `ChatTools` mapea cada herramienta de lectura a su módulo (portafolio, Research, tesis, Scout, alertas); apagado el módulo la herramienta responde «no disponible» sin gastar llamada de herramienta, y las analizar/explicar del chat que delegan en un orquestador apagado no se ejecutan. Prueba (`agent-chat.test.ts`, «AI-002 (reads)», falla sin el cambio). Antes de la decisión se había dejado así: ¿los flags de módulo solo ocultan endpoints o son kill-switch de todo el dominio? Las **lecturas** de Chat (ChatTools/ChatOrchestrator delegan a otros módulos) no se bloquearon: cambiaría qué responde el chat educativo/local. El chat educativo y las lecturas locales siguen disponibles.

## AI-003 — reevaluación de tesis no reunía confirmaciones múltiples (corregido)

- **Vigente:** sí. Con `confirmations=2` y dos corridas Research retenidas el resultado era `UNAVAILABLE` (el orquestador usaba solo la primera corrida).
- **Corrección:** `thesis-orchestrator.ts` suma, sin `researchRunId` explícito, las corridas más recientes del mismo activo (máx. 12, solo las métricas de las condiciones y hasta 100 evidencias); con `researchRunId` sigue usando solo esa corrida. `thesis-engine.ts`: una confirmación por **periodo** (dos descargas del mismo periodo cuentan una; se conserva la más reciente), y las métricas sin periodo (técnicas) se distinguen por fecha efectiva. El motor no se relajó: sigue exigiendo N observaciones únicas frescas y compatibles; ninguna evaluación modifica la tesis.
- **Pruebas** (`thesis.test.ts`, fallaban antes): 2 periodos distintos → `TRIGGERED` (1 corrida → `UNAVAILABLE`); 2 descargas del mismo periodo → `UNAVAILABLE`. Dominio 449/449.
- **Límite:** monitoring recorre el mismo `review` (no se probó por separado); no hay prueba de null/stale/future/listado distinto más allá de las ya existentes del motor.

## AI-004 — el fallback legacy registraba el modelo configurado (corregido)

- **Vigente:** sí (reproducido con cliente simulado).
- **Corrección:** `ClaudeAi.report` usa `response.model` (el que respondió); `onUsage` entrega `model` y `requestedModel`; `main.ts` suma tokens por el modelo que respondió y registra ambos en el log técnico. Una tarifa desconocida sigue dando costo estimado `null` (no se inventa).
- **Prueba** (`ai.test.ts`, fallaba antes): distinto, igual, sin modelo en la respuesta, tarifa desconocida. Sin llamadas pagadas.
- **Límite:** no se desglosan tokens de caché; reconciliación con factura real pendiente de staging autorizado.

## QAE-001 — smoke desactualizado respecto del selector de categorías (corregido en el smoke)

- **Corrección:** `apps/mobile/e2e/smoke.mjs` abre el campo «Categorías», marca «Comida» y cierra con «Listo» (flujo real) en lugar de pulsar un chip; las aserciones contables y los estados no se tocaron. Falla antes (timeout esperando el botón «Comida») y pasa después contra el export actual.
- **No hecho:** declarar en el harness administrativo el resultado esperado de módulos opcionales apagados (ruta/código precisos). Queda pendiente; no se suprimió ningún 5xx.
- **Hallazgo adicional (regresión propia previa, ya reparada):** al convertir chips de Inversiones a listas desplegables quedaron obsoletos los flujos e2e del Agent. Se actualizaron `investment-thesis`, `opportunity-scout`, `monitoring`, `agent-chat`, `advanced` y `agent-availability` y **todos pasan** contra el servidor de pruebas loopback (`docs/development.md`).

## UX-001 — etiquetas de `Field` sin asociación con `Input` (corregido en web; lector real sin probar)

- **Corrección:** `Field` publica su etiqueta, ayuda y error en un contexto; `Input` lo usa como `accessibilityLabel` (si el consumidor no puso uno), `aria-invalid` cuando hay error y `accessibilityHint` con el error/ayuda. Un `accessibilityLabel` explícito sigue ganando. `apps/mobile/src/ui/primitives.tsx`.
- **Prueba** (`e2e/ux-accessibility.mjs`, falla antes con «ningún campo de texto se llama Nombre»): `/accounts/new` → textbox «Nombre»; `/expense/new` → «Comercio o descripción» y «Notas».
- **Límite:** VoiceOver/TalkBack **NOT RUN**. Un `Field` con varios `Input` los nombra igual salvo que cada uno pase su propio `accessibilityLabel`.

## UX-002 — `textFaint` bajo 4.5:1 (corregido)

- **Corrección:** `textFaint` claro `#8E949B → #646A71` (≥ 4.5:1 sobre bg, surface y surface2) y oscuro `#72787F → #868C93`; sigue más tenue que `textMuted`. No se subieron otros colores.
- **Prueba:** `apps/mobile/test/contrast.test.ts` (nuevo; el script `test` de la app ya no es un `echo`): `textMuted`/`textFaint` ≥ 4.5 sobre bg, surface y surface2 en ambos temas; acento/positivo/negativo/aviso sobre bg y surface. Falla antes para `textFaint`.
- **Límite:** capturas/zoom de la UI renderizada en ambos temas y el contraste de overlays no se midieron. `negative`/`warning` claros sobre `surface2` quedan en 4.3–4.4:1 (no se tocaron: fuera de lo auditado).

## UX-003 — Movimientos recortado a 300 sin aviso (corregido)

- **Corrección:** ventana creciente explícita: se dibujan 300 y aparece «Mostrando N de M movimientos» con el botón «Mostrar 300 más»; cambiar búsqueda o filtros vuelve a la primera página. `apps/mobile/src/app/(tabs)/movements.tsx`.
- **Límite:** **no se probó en navegador con 301+ filas** (la lógica es una ventana sobre la lista ya filtrada); falta la prueba de 3000 filas sin bloqueo.

## UX-004 — pantallas con spinner eterno ante un error de carga (corregido en toda la app)

- **Corrección:** `useData` devuelve `reload`; `LoadFailed` muestra «No se pudo cargar» con «Reintentar» (sin tocar datos guardados) y, con datos previos, avisa que pueden estar desactualizados. Aplicado en Movimientos, formularios de movimiento y **todas las pantallas** que bloqueaban en `if (!data) return <Loading/>` o `{!data ? <Loading/> …}` (≈ 45 pantallas; las que ya leían `error` reutilizan su variable). Se mantienen sin cambio las que no tienen un estado de carga (p. ej. `liquidity`, `notifications` interno, `account` de passkeys).
- **Límite:** **sin inyección de fallo en runtime** (no hay gancho de pruebas y no se añadió código solo para pruebas); verificado por tipos, lint y los e2e existentes sobre las pantallas modificadas.

## UX-005 — español/inglés/enums en inversiones (corregido en Scout, Tesis, Alertas y Avanzado)

- **Corrección:** `features/investment-labels.ts` (mapas de presentación; los códigos siguen en contratos, requests y logs). Scout: universo, estrategia, categorías, operadores, estados guardados, resultados de filtros y textos de resultados. Tesis (`ThesisEditor`): estrategia, unidades, estado, evaluación, tipo de condición, operadores, objetivos, estados. Investigación temática: tipo de tendencia. Alertas: tipo de regla, alcance, severidad, estado. Avanzado: títulos de módulos, «no disponible» en lugar de `UNAVAILABLE`, etiquetas de campos, textos de escenarios, atribución, historial y vínculo de ejecución.
- **Pruebas:** e2e `ux-accessibility.mjs` y los flujos del Agent (`opportunity-scout`, `monitoring`, `advanced`, `agent-availability`) actualizados a los textos nuevos y **ejecutados en verde**.
- **Pendiente:** algunos campos técnicos que son datos (`PRICE_RETURN`, `payerAssetId`, claves de métricas, códigos de procedencia) se muestran tal cual; falta un glosario de unidades en pantalla.

## FIN-005 — «Pagado» deducido solo del calendario (corregido: el estado sale del libro)

- **Vigente:** sí (3 mensualidades enero–marzo, cero movimientos, consulta en septiembre: `paid:3, remaining:0`, y la tarjeta ocultaba el plan).
- **Corrección:** `installmentStatus(rule, hoy, movimientos)` (`engine/credit-cards.ts`): una mensualidad cuenta como **pagada** solo si hay un movimiento no borrado ligado a esa ocurrencia (`recurringRuleId` + `recurrenceOn`); las fechas pasadas sin movimiento son **vencidas** (nunca pagadas); borrar el movimiento la devuelve a pendiente. La tarjeta de la cuenta (`CardInstallmentsCard`) muestra «N de M pagos registrados», el siguiente pago y «K mensualidades vencieron sin registrar pago», y el plan **sigue visible** mientras falte algo por pagar. `installmentProgress` queda como avance por calendario (documentado), sin uso en la UI.
- **Pruebas** (`audit-fin-installments.test.ts`): cero pagos (vencidas ≠ pagadas), parcial, tardío y fuera de secuencia, borrado → pendiente; e2e `card-installments.mjs` («0 de 12 pagos registrados»).
- **Decisión de producto tomada (revisable):** se eligió la lectura contable (pagado = movimiento registrado) frente a renombrar a «cuotas programadas». No hay conciliación con el estado de cuenta del banco: un pago hecho fuera de Siena sin registrarlo aparece como vencido.
- **Límite:** restauración de respaldo y sync no se probaron aparte (la fuente son las mismas filas de movimientos); el saldo real de la tarjeta nunca dependió de esto.

## FIN-002 — ventas offline en dos dispositivos (corregido; política elegida por el dueño: «marcar en conflicto, no borrar»)

- **Vigente:** sí. Dos dispositivos del mismo dueño venden 1 cada uno offline; juntos dejarían la posición negativa y la integración se rechazaba completa («No se restauró nada»), dejando la cuenta sin sincronizar.
- **Decisión (dueño, 2026-10-19):** implementar la opción recomendada: conservar ambas operaciones y marcar la que sobra como «en conflicto», sin borrar ni ajustar nada.
- **Diseño:** el conflicto es **estado derivado**, no un campo guardado. `resolveInvestmentConflicts` (`packages/domain/src/investments/conflicts.ts`) lee el historial en su orden canónico (fecha, hora, creación, id: igual en todos los dispositivos) y aparta la venta que dejaría la posición corta. Como solo depende de las filas, todos los dispositivos convergen sin coordinarse y **no hay migración ni cambio de relay**. La venta apartada no cuenta ni en la posición ni en el efectivo del broker (`WorkspaceSnapshot.investmentTransactions` es lo efectivo; `conflictedInvestmentTransactions` lo apartado). Aplica también a valuación de mercado, análisis de portafolio y Avanzado.
- **Qué cambió:** `restoreBackup` ya no lanza por ventas sin compras suficientes (cumple la regla de AGENTS.md: nunca bloquear la sincronización por una inconsistencia que no pone en riesgo los datos). Las escrituras nuevas siguen siendo estrictas: una venta que dejaría la posición corta se rechaza, y borrar o corregir una compra de la que depende una venta efectiva sigue prohibido; borrar el duplicado o corregir su cantidad siempre es posible.
- **UI:** Inversiones muestra «N venta(s) en conflicto» con la explicación y las filas; al tocar una se abre la hoja existente con *Corregir operación* / *Eliminar operación*.
- **Pruebas:** `packages/domain/test/audit-fin-sync-conflict.test.ts` (ambos órdenes de sincronización, convergencia de operaciones y efectivo, resolver borrando, venta corta sigue rechazada, compra necesaria no se puede borrar); e2e `investment-conflict.mjs` con dos dispositivos (aviso, resolver, desaparece). Suites de dominio, SQLite y relay en verde.
- **Límite / criterio visible:** la venta «que sobra» es la **posterior en el orden canónico**, no necesariamente la que el usuario hizo primero en la vida real; por eso nada se borra y la persona decide. Mientras exista el conflicto, el efectivo del broker excluye esa venta. No se probó por HTTP real contra el relay con dos navegadores (la lógica no depende del relay) ni en iPhone.

## AUTH-004 — poder de recuperación ADMIN y promesas absolutas de privacidad (parcial: trazabilidad; copy y MFA = decisión)

- **Vigente:** sí (`adminResetLink` devuelve el enlace aun cuando se envía por correo; el copy de `admin.tsx` e invitaciones afirma que quien administra no ve las finanzas).
- **Hecho:** el restablecimiento por un administrador queda auditado con actor y objetivo (seudónimos, sin token): `account-routes.ts`, prueba en `accounts.test.ts`.
- **No se cambió (decisión de producto/jurídica):** el texto de privacidad de la UI y los correos, ni se obligó MFA o reautenticación para administradores, ni se ocultó el enlace cuando hay correo. Opciones:
  1. **Corregir el copy** para decir lo que es cierto: el aislamiento entre cuentas impide la lectura directa, pero un administrador puede restablecer una contraseña y el operador del servidor controla la infraestructura (ADR 0003 ya lo dice). Costo: texto menos rotundo; sin cambio técnico.
  2. **No devolver el enlace cuando se envió por correo** (solo «enviado»); se mantiene para servidores sin correo. Reduce el uso del token por el administrador; no impide que cambie antes el correo de la cuenta (otro poder administrativo, ahora auditado).
  3. **Exigir MFA/reautenticación** al administrador antes de restablecer o cambiar correos, y/o notificar a la persona afectada con aviso de recuperación administrativa. Más seguro; cambia la operación diaria y la recuperación en servidores sin correo.
- **Pendiente:** elegir; hasta entonces el copy absoluto sigue vigente (riesgo de expectativa, no de explotación).

---

## Estado general al cierre de esta implementación

| ID | Estado | Nota |
|---|---|---|
| FIN-001 | Mitigado (no se tocó) | Mitigación existente; no es defecto demostrado de la UI. |
| FIN-002 | Corregido | Marcado derivado «en conflicto»; resolución manual desde Inversiones. |
| FIN-003 | Corregido (política confirmada) | La fracción se reconoce al registrar su venta (cash-in-lieu); no se estima. |
| FIN-004 | Corregido | SQLite v27 / Postgres 0021; planes viejos sin cambio. |
| FIN-005 | Corregido | Estado desde el libro. |
| FIN-006 | Corregido | |
| AUTH-001 | Corregido | |
| AUTH-002 | Corregido en código | Verificar `SIENA_SECRET_KEY` en el VPS; recifrar filas `p.` heredadas: pendiente. |
| AUTH-003 | Corregido | |
| AUTH-004 | Parcial | Trazabilidad hecha; copy/MFA = decisión. |
| DEP-001 | Resuelto con excepción vigilada | 3 de 5 corregidos; 2 sin versión parcheada, ignorados por ID y acotados a herramientas de build. |
| AI-001 | Parcial | Contabilidad corregida; cuota mensual de Agent = decisión. |
| AI-002 | Corregido | Escrituras y lecturas del chat respetan el interruptor de cada módulo. |
| AI-003 | Corregido | |
| AI-004 | Corregido | |
| OPS-001 | **Abierto** (operador) | Restore externo y custodia de claves requieren VPS/operador. |
| OPS-002 | Corregido | |
| OPS-003 | Herramienta entregada | Falta instalar en el VPS con tu destino de alertas y probar. |
| OPS-004 | Corregido | |
| OPS-005 | Corregido | |
| OPS-006 | Corregido | La auditoría vence a los 365 días (con holds y registro de expiración). |
| OPS-007 | Corregido (política confirmada) | Se borra el feedback con la cuenta (decisión del dueño, 2026-10-20). |
| OPS-008 | Corregido | |
| UX-001 | Corregido en web | Lector real sin probar. |
| UX-002 | Corregido | |
| UX-003 | Corregido | Sin prueba con 301+ filas en navegador. |
| UX-004 | Corregido | Reintento en toda la app; sin inyección de fallo en runtime. |
| UX-005 | Corregido | Scout, tesis, alertas y Avanzado; quedan campos técnicos que son datos. |
| QAE-001 | Parcial | Smoke corregido; harness admin pendiente. |
| QAE-002 | Corregido | |

**Dictamen:** se mantiene **NO-GO**. Quedan abiertas las condiciones que requieren evidencia real (restauración desde copia externa, VPS, proveedores en vivo, hardware móvil, revisión jurídica) y decisiones de política (FIN-002, FIN-003, AI-001, AUTH-004, OPS-006). Ninguna de esas se cierra con datos sintéticos.

### Pendientes técnicos propios de esta implementación
- Sin ejecutar: suites e2e largas completas, Docker real, Postgres real, lector de pantalla, dispositivo móvil.
