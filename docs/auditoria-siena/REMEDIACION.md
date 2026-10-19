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
- **Decisión pendiente (contable/producto):** si el costo residual debe reconocerse automáticamente como pérdida realizada (cash-in-lieu a 0), prorratearse o seguir esperando evidencia del broker. Hoy se conserva sin reconocer. Redondeos Fixed8 que no llegan a cero (p. ej. 3 acciones ÷ 7) mantienen el costo total y solo pierden resolución de cantidad < 1e-8.

## AUTH-002 — persistencia personal sin clave en producción (corregido en código; despliegue por verificar)

- **Vigente:** sí. `main.ts` solo abortaba sin `SIENA_SECRET_KEY` si `NODE_ENV=production` **y** `SIENA_AGENT_ENABLED=1`; con Agent apagado el relay arrancaba y `sealRow` guardaba filas como `p.<JSON>`.
- **Corrección:** `apps/relay/src/key-policy.ts` (`missingKeyInProduction`): en producción sin clave el relay **no arranca**, con Agent 0, 1 o sin definir. Desarrollo y pruebas conservan el fallback `p.`. La lectura de filas `p.` heredadas se mantiene (`openRow`). La clave existente no se cambia ni se genera nada.
- **Prueba:** `apps/relay/test/key-policy.test.ts` (matriz producción/desarrollo × clave × Agent; el mensaje no contiene claves).
- **Efecto operativo (sin aplicar):** un VPS en producción que hoy corriera **sin** `SIENA_SECRET_KEY` dejará de arrancar al actualizar. `deploy/siena/README.md` ya exige la clave; verifica que `deploy/siena/.env` la tenga antes de `update.sh` y **no** generes otra si ya hubo datos.
- **Pendiente (decisión/operación):** inventariar si existen filas `p.` en el VPS y recifrarlas de forma controlada. No se escribió ninguna migración de recifrado: exige respaldo previo, ventana y verificación con la clave real, que no tengo. Hasta entonces esas filas siguen legibles en claro en disco.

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
