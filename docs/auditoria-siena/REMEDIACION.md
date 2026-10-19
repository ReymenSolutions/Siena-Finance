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
