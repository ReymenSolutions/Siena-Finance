# Registro de remediación de la auditoría

Evidencia histórica intacta: los doce documentos originales (snapshot `cc818b0`) no se modifican. Aquí se registra, por ID, qué se corrigió, con qué prueba y qué límites quedan. **El dictamen NO-GO no cambia** hasta demostrar las condiciones de [11](11_PRODUCTION_READINESS.md). Nada de esto se aplicó a producción ni se desplegó.

Línea base (2026-10-19, sobre `2a91915` = auditoría + `cc818b0`): `pnpm typecheck`, `pnpm lint` y las suites de dominio, SQLite y relay en verde cuando se corren sin carga concurrente. Con otros procesos de Vitest corriendo a la vez, `apps/relay/test/security.test.ts` (bloqueo de IP/cuenta y alertas de seguridad, que usan hashing de contraseñas) agotó su tiempo en 2 casos; solo, pasa 16/16. Es contención de CPU, no una falla de lógica; no se subieron límites ni se redujo el costo del hashing.

## FIN-006 — precio anterior a un split (corregido en dominio)

- **Vigente:** sí. Reproducido con datos sintéticos (`FIN-T11`): compra 1 a 100, precio manual 100, split 2:1 → valor 200 y ganancia 100 sin evento económico.
- **Causa:** `currentPrice` elegía el snapshot más reciente sin considerar splits posteriores a la cotización.
- **Corrección:** `PositionState.splits` guarda los splits aplicados y `toCurrentBase` lleva el precio de una cotización anterior a la base actual (`× denominador / numerador` por cada split posterior a su fecha). Solo cambia el número: la fecha y el origen (`MANUAL`/`PROVIDER`) se conservan y no se reescribe ningún snapshot guardado. Un precio posterior al split no se ajusta. `packages/domain/src/investments/engine.ts`.
- **Pruebas** (`packages/domain/test/audit-fin-splits.test.ts`, fallaban antes): split 2:1 y reverse 1:10 con cotización anterior; varios splits encadenados; cotización posterior sin ajuste; compra posterior sin contaminar costo. Regresión: suites de dominio/SQLite/relay.
- **Límite:** la fecha del split es la de su operación; una cotización del proveedor del mismo día del split se ajusta solo si su hora es anterior a la del split registrado. Cotizaciones de proveedor en vivo del Agente (`quotes`) no se ajustan (son posteriores). No se probó con proveedor real.
