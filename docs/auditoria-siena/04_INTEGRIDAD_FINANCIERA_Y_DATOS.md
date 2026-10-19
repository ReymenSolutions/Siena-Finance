# Integridad financiera y datos

## Alcance y método

Revisión del árbol `cc818b0`, sin modificar aplicación, dependencias, migraciones ni datos existentes. Las ejecuciones de esta sección usaron bases **SQLite `:memory:` nuevas**, identidades y montos sintéticos, servicios reales del dominio y driver Node del repositorio. No se accedió a cuentas, operaciones ni secretos reales. Node observado: v24.19.0.

Se inspeccionaron dinero/decimales, saldos, transferencias, ajustes, presupuestos, recurrentes/MSI, replay FIFO, dividendos, comisiones, splits, FX, persistencia, autorización por repositorios, restore/merge y sincronización. Las pruebas del repositorio completas las coordina el documento general; aquí solo se reportan reproducciones puntuales ejecutadas por esta revisión. **Lectura estática no significa PASS.** No se certifican producción, iOS nativo, rendimiento, seguridad ni recuperación del VPS. El Deep Security Scan formal no pudo ejecutarse por falta de su herramienta; este análisis financiero no lo sustituye.

Evidencia reproducible temporal: `/tmp/siena-financial-audit.ts`, `/tmp/siena-financial-audit.mjs`, `/tmp/siena-financial-audit.log`. Al final se conserva el programa completo para no depender de `/tmp`.

## Controles encontrados y límites comprobados

| Área | Implementación real / evidencia | Resultado de esta revisión |
|---|---|---|
| Dinero | `packages/domain/src/shared/money.ts:53` parsea texto a `bigint`; `shared/decimal.ts:47` redondea half-even; cantidades/precios Fixed8 | Inspección, sin certificar todos los extremos. No existe una aritmética general de saldos en floats. |
| SQLite dinero | `packages/storage-sqlite/src/node-driver.ts:10` usa `setReadBigInts(true)`; `sqlite-store.ts:342` decodifica bigint | Reproducciones financieras con valores exactos en Node. |
| Adaptadores móvil/web | `apps/mobile/src/data/db.ts:10`, `db.web.ts:20` rechazan bigint fuera de `MAX_SAFE_INTEGER` antes de convertir a Number | Protección equivalente encontrada: no reportar pérdida silenciosa por mera presencia de `Number(value)`. Límite nativo menor que el del parser de dominio queda como diferencia documentable, sin prueba en dispositivo. |
| Saldo | `engine/balances.ts:10`, `:61` deriva opening + movimientos + cash de inversiones | Transferencia sintética 123 minor: origen −123, destino +123. PASS limitado. |
| Transferencia ACID | Una fila representa ambos lados; `ledger/transaction-service.ts:440` incluye save/audit/alertas en `atomically` | Trigger sintético hace fallar audit: transferencia rechazada, 0 filas y ambos saldos intactos. PASS limitado; no confundir con concurrencia arbitraria. |
| Integridad referencial | `storage-sqlite/src/migrations.ts:196` FK compuestas `(workspace_id, id)` y restricciones transferencia; driver activa FK | `PRAGMA foreign_key_check` devolvió 0 en transferencias y restore sintéticos; no equivale a revisar una DB real. |
| Exclusión de operaciones locales | `apps/mobile/src/data/session.tsx:100` aplica `serializeCalls`; `shared/serialize.ts:12` cola única de llamadas | Dos ventas de una acción a través del wrapper: fulfilled/rejected y 1 venta almacenada. PASS del control. |
| Sync en vuelo | `apps/mobile/src/features/account-sync.ts:220` deduplica ejecuciones `syncNow`; servicios recibidos vienen serializados | Inspección; reduce carreras del mismo proceso, no coordina dispositivos offline. |
| Presupuesto 50/75/90/100 | `budgets/service.ts:28` valores default; `budgets/alerts.ts:42` compara enteros; `migrations.ts:368` unique por workspace/recipient/key | Fronteras ejecutadas: 4999→ninguno; 5000→50; 7500→50,75; 9000→50,75,90; 10000→50,75,90,100; 10001 agrega EXCEEDED. PASS del cálculo puro. Entrega y dedupe concurrente multiusuario no ejecutadas aquí. |
| Recurrentes | `recurring/service.ts:230` usa unidad atómica; id determinista por regla/fecha y `migrations.ts:221` unique recurrence | Inspección de las protecciones. No declarar que todas las frecuencias/zona horaria estén probadas. |
| FIFO/fees | `investments/engine.ts:71` consume lotes; `:141` compra suma comisión; `:155` venta resta comisión; `:170` dividendo neto | Existen pruebas del repo y diseño determinista; reproducciones específicas de splits detectaron defectos abajo. |
| Precio/FX faltante | `engine/fx.ts:44` devuelve null sin tasa; `investments/engine.ts:221` usa snapshot o último trade y conserva origen/fecha | Inspección. Último trade es evidencia histórica, no precio de mercado live; el split tiene defecto FIN-006. |
| Soft delete | `account-service.ts:279` impide borrar cuenta con movimientos activos; `investments/service.ts:258` revalida replay al borrar compra | Inspección. No ejecutado borrar/restaurar una cuenta con todos los tipos de dependencia. |
| Restore | `backup/service.ts:241` valida referencias, `:258` replay y `:267` escribe atómicamente; reubica workspace local conservando autor válido | Cuenta12.34 exportada/restaurada: 1 escritura, segundo restore 0, saldo1234, FK0. PASS de ese caso; no prueba DR de relay/secretos/archivos. |

## Hallazgos priorizados

| ID | Clasificación | Prioridad | Resumen |
|---|---|---|---|
| FIN-001 | Riesgo latente reproducido en contrato de bajo nivel; mitigado en el consumidor móvil actual | P2 | `SqliteStore.atomically` mezcla operaciones async concurrentes si se omite la cola externa. |
| FIN-002 | Confirmado en escenario sintético de dos dispositivos; HTTP/persistencia relay no ejecutados en esta reproducción | P1 | Dos ventas offline individualmente válidas producen historial conjunto inválido y restore bloqueado. |
| FIN-003 | Confirmado | P1 | Reverse split puede dejar lote con cantidad0 y costo no0, ocultarlo y cargar su costo a una venta posterior. |
| FIN-004 | Confirmado | P2 | MSI no distribuye residuo de redondeo entre mensualidades. |
| FIN-005 | Confirmado | P2 | Progreso MSI considera fechas transcurridas como pagos y oculta plan vencido sin movimientos de pago. |
| FIN-006 | Confirmado | P1 | Snapshot anterior a un split se aplica a cantidad posterior al split y genera valor/ganancia artificial. |

No se afirma incidente de pérdida real, explotación ni P0 observado en producción. FIN-001 no se agrega como defecto explotable de la UI actual: la protección equivalente existe y se probó.

### FIN-001 — Unidad atómica sin propiedad del contexto async

- **Evidencia:** `packages/storage-sqlite/src/sqlite-store.ts:480` tiene un boolean global `inAtomic`; `:488` permite a cualquier trabajo concurrente entrar como si fuera anidado; `:495` hace rollback de toda la conexión. El contrato se publica en `packages/domain/src/ledger/repositories.ts:107`.
- **Esperado:** una operación independiente no debe resolver éxito si sus cambios dependen del commit/rollback de otra operación independiente.
- **Observado:** primera `atomically` espera una barrera y después falla; segunda `atomically` crea una cuenta y resuelve éxito antes de liberar la barrera; el rollback de la primera elimina esa cuenta. Salida: `secondReportedSuccess:true, secondExistsAfterRollback:false`.
- **Protección equivalente:** la app actual envuelve servicios con `serializeCalls` (`session.tsx:100`), que documenta precisamente esta limitación. Control serializado ejecutado con dos ventas: solo una se acepta. El relay usa otro store, con transacciones síncronas y SAVEPOINT (`apps/relay/src/store.ts:1349`); no extrapolarle esta falla de SqliteStore.
- **Ruta/rol:** API interna `LedgerStore.atomically`, propietario sintético; no se encontró una entrada móvil actual que evite el wrapper para mutaciones concurrentes habituales. Las instancias sin wrapper en migración de snapshots (`account-sync.ts:348`, `:381`) se usan para lectura/importación específica, no constituyen evidencia de explotación concurrente.
- **Impacto/probabilidad:** pérdida de escrituras confirmadas si un consumidor futuro omite serialización; probabilidad reducida actualmente. No recomendar una refactorización masiva por un falso positivo de UI.
- **Recomendación:** formalizar el requisito de cola externa en contrato/tests o volver seguro el store mediante exclusión por conexión y anidación explícita; cualquier cambio debe evitar deadlock de servicios anidados. Esfuerzo M; depende de estrategia de concurrencia.
- **Aceptación:** repetir barrera con dos trabajos independientes; el segundo espera o conserva su commit tras rollback primero; llamadas anidadas legítimas no bloquean. Mantener test de wrapper.

### FIN-002 — Conflicto de ventas offline entre dispositivos impide reconciliar

- **Evidencia:** `investments/service.ts:362` carga historial y `:368` valida solo historial local; `backup/service.ts:258` rechaza replay combinado inválido. `apps/relay/src/app.ts:1679` valida fila y `:1684` escribe filas; `store.ts:1362` resuelve por ID/timestamp, sin validar cantidad agregada entre IDs distintos. `account-sync.ts:241` aplica filas con restore y `:249` conserva estado error al fallar.
- **Ruta/rol:** dos dispositivos del **mismo propietario**, Inversiones → vender, luego `/api/data/v1/rows` (`apps/relay/src/app.ts:170`); no acceso ajeno. Los IDs workspace personales son aliases del dispositivo, no autorización; no corregir agregando filtro por workspace.
- **Esperado:** ambos dispositivos terminan sincronizados o reciben un conflicto de dominio recuperable que permite elegir operación/reversión sin bloquear toda la cuenta.
- **Reproducción ejecutada:** crear SQLiteA con 1 acción, backup a SQLiteB; A vende1 y B vende1 offline, ambas ventas aceptadas; intentar restaurar backupB en A.
- **Observado:** cada dispositivo tiene 1 venta válida local; merge falla: `El backup contiene ventas de inversiones sin compras suficientes. No se restauró nada.` El restore evita corrupción local; queda sin mecanismo automático de reconciliación del conflicto. No se ejecutó push HTTP al relay ni UI de dos navegadores en esta reproducción.
- **Capas descartadas:** la cola local y lock de sync no coordinarán dos dispositivos offline; unique por transactionID/recurrence tampoco porque son dos ventas manuales distintas. Replay de backup **sí protege** contra saldo de acciones negativo local: reportar bloqueo/reconciliación, no bypass de esa protección.
- **Impacto/probabilidad:** cuenta de inversión sin reconciliar y descarga rechazada hasta resolver operación; posible en uso multidispositivo offline. El servidor puede conservar ambas filas por diseño genérico, conclusión de inspección pendiente de prueba HTTP.
- **Recomendación:** detectar conflicto de historial al integrar y ofrecer resolución explícita a nivel operación; conservar ambos intents/audit y permitir sincronizar datos no afectados con garantías. No borrar ni ajustar operaciones automáticamente. Esfuerzo L; depende de política de conflicto offline aprobada.
- **Aceptación:** dos dispositivos parten del mismo lote, venden offline y sincronizan en ambos órdenes; conflicto explicado, no se acepta short involuntario, no se pierde ningún intent ni se bloquea indefinidamente la cuenta; pruebas HTTP/sync y UI incluidas.

### FIN-003 — Residuo de reverse split genera costo huérfano

- **Evidencia:** `investments/engine.ts:180` redondea cada lote Fixed8 sin resolver residuos; `:80` consume costo entero de lote cantidad0; `:312` omite holdings cantidad0. `finance-service.ts:127` también los omite. `investments/service.ts:231` acepta split sin política de cash-in-lieu.
- **Ruta/rol:** propietario, compra fraccionaria → reverse split → inversiones/venta. No requiere IA/proveedor.
- **Esperado:** representar o rechazar explícitamente fracción no representable, preservar valor/costo conciliable, nunca ocultar costo ni adjudicarlo a compra posterior sin evento.
- **Reproducción:** comprar0.00000001 a100000000 USD (costo100 minor); reverse split1:1000; después comprar1 a1USD y vender1 a2USD.
- **Observado:** tras split, quantity0 y cost100 con lote activo; después compra/venta nueva, realized0 en vez del margen100 del lote nuevo, porque consume costo100 huérfano. No existe ingreso de cash-in-lieu registrado. El resultado no es error binario de floats: es pérdida de resolución y asignación de costo.
- **Capas descartadas:** el servicio reproduce el historial, pero replay no rechaza lotes costo>0/cantidad0; schemas/FK no representan la política de residuo. UI puede ocultar posición, no corregir costo.
- **Impacto/probabilidad:** P&L/costo de adquisición incorrectos, patrimonio incompleto; borde de precisión poco frecuente pero reproducible con entradas válidas.
- **Recomendación:** política explícita de fracciones/cash-in-lieu o exigir ajuste manual respaldado por broker; preservar exactitud racional o rechazar una transformación incompatible antes de persistir. Esfuerzo M.
- **Aceptación:** splits y reverse splits con fracciones no representables, múltiples lotes y roundtrips; total de costo permanece reconciliable, nunca existe costo oculto ni se hereda sin trazabilidad a nueva compra.

### FIN-004 — Mensualidades no conservan el total

- **Evidencia:** `engine/credit-cards.ts:174` redondea una mensualidad; `recurring/service.ts:120` solo persiste ese importe y número de meses; `:126` fija fecha final; no conserva principal original ni importe distinto del último pago. `credit-cards.ts:160` multiplica la cuota homogénea para deuda diferida.
- **Ruta/rol:** propietario, plan de compra a meses, recurrentes/estado de tarjeta.
- **Esperado:** suma de N mensualidades = monto de compra, en minor units.
- **Observado:** 10000minor/3 → cuota3333 y suma9999; para otros totales puede sobrar. La función y la estructura creada se inspeccionaron; no se registraron pagos reales.
- **Capas descartadas:** `recordOccurrence` utiliza `rule.amountMinor` por defecto (`transaction-service.ts:279`), no hay ajuste del último período. Override manual permite corregirlo, pero no garantiza total.
- **Impacto/probabilidad:** diferencias pequeñas recurrentes, deuda residual o sobrepago planificado. P2; no calificar como corrupción de saldos, que sí reflejan pagos realmente guardados.
- **Recomendación:** guardar total principal/calendario o distribuir residuo de forma determinista en última cuota. Esfuerzo M; requiere compatibilidad con reglas existentes.
- **Aceptación:** 0.01/3, 100/3, 100/6 y monedas JPY/USD; suma exacta y última cuota explícita, export/sync/restore conserva calendario.

### FIN-005 — «Pagado» deducido solo del calendario

- **Evidencia:** `credit-cards.ts:166` calcula paid contando fechas≤today sin leer transactions. `apps/mobile/src/features/card-statement.tsx:64` usa resultado y `:65` oculta cuando remaining0; etiqueta «Pago X de N» en `:75`. La función no recibe movimientos y no puede distinguir pago cancelado/no realizado.
- **Ruta/rol:** propietario, tarjeta → Compras a meses.
- **Reproducción:** crear plan3mensualidades enero-marzo; no registrar movimientos; consultar progreso en septiembre.
- **Observado:** `recordedTransactions:0`, `paid:3`, `remaining:0`, `nextOn:null`. UI filtra el plan completo según ese resultado.
- **Esperado:** distinguir mensualidades programadas/transcurridas de efectivamente pagadas; plan vencido sin pago no debe parecer liquidado.
- **Capas descartadas:** el saldo real de tarjeta se calcula del ledger y no se vuelve cero por esta función; por eso el alcance es seguimiento/presentación del plan y no desaparición de deuda contable. Texto «Se programan en Recurrentes» no sustituye estado de pago verificable.
- **Recomendación:** si producto solo muestra avance temporal, renombrar a cuotas programadas y mostrar vencidas; si muestra paid, enlazar occurrences/movimientos válidos y sus reversiones. Esfuerzo S/M según decisión.
- **Aceptación:** cero pagos, pago parcial, pago tardío, borrado/restauración y fuera de secuencia; interfaz diferencia programado/pagado/vencido y mantiene plan pendiente visible.

### FIN-006 — Precio anterior al split usado con cantidad posterior

- **Evidencia:** `investments/engine.ts:185` ajusta último trade por split, pero conserva `lastTradeAt`; `:222` elige snapshot más reciente por asOf sin base de ajuste corporativo. `investments/service.ts:238` registra solo split; no invalida/normaliza snapshots. `finance-service.ts:128` usa directamente `currentPrice` para patrimonio.
- **Ruta/rol:** propietario, precios manuales o cacheados → split → Inversiones/patrimonio. Proveedor no es necesario.
- **Reproducción ejecutada:** compra1 a100USD día1; snapshot manual100USD día2; split2:1 día3; valuar sin nuevo precio.
- **Observado:** cantidad2, costo100USD y lastTradePrice50USD ajustado, pero gana snapshot100USD anterior al split. Resultado marketValue200USD, unrealizedGain100USD y ratio1, aunque el único evento económico fue split. Esperado100USD si se normaliza base, o unavailable/partial si no es demostrable; no duplicar valor.
- **Capas descartadas:** replay de cantidad y coste está bien en este caso; la falla está en combinación con precios. El engine no recibe un calendario de splits para snapshots. Una actualización futura de mercado puede ocultar el efecto, pero no protege operación offline/manual.
- **Impacto/probabilidad:** patrimonio y ganancias materialmente incorrectos después de acción corporativa, especialmente con cache o cotizaciones manuales; P1. No se realizó caso proveedor live.
- **Recomendación:** conservar base corporativa de cada cotización y normalizar contra splits posteriores comparables; alternativamente invalidar snapshot incompatible y mostrar evidencia parcial, sin reescribir cotizaciones históricas. Esfuerzo M.
- **Aceptación:** split2:1 y reverse1:10, snapshot antes/después, varias fechas y cotizaciones, compra y venta posteriores; valor no cambia artificialmente por split y fuentes/fechas conservan significado.

## Riesgos adicionales y trabajo pendiente sin afirmar defectos

- **LWW por reloj cliente:** `backup/service.ts:228` y `relay/store.ts:1364` comparan timestamps, empate se considera unchanged sin comparar contenido. Es política explícita actual; relojes adelantados y ediciones simultáneas pueden perder intención. No hubo reproducción HTTP de relojes alterados; se recomienda prueba de conflicto y mecanismo de recuperación, no declarar vulnerabilidad por lectura.
- **Libro mutable:** movimientos pueden editarse/soft-delete (`transaction-service.ts:294`, `:365`); se guarda AuditEvent pero no un ledger contable de doble entrada inmutable completo. Ajustes sí son compensatorios. Evaluar correcciones por reversión para trazabilidad fuerte según requisitos, sin imponer migración masiva durante esta auditoría.
- **FX histórico faltante:** presupuestos/recurrentes pueden usar tasa más reciente si no existe histórica (`budgets/engine.ts:111`, `transaction-service.ts:265`). Comportamiento explícito, no inventa tasa, pero hay que diferenciar estimación retrospectiva de FX ejecutado real. No se verificó UI de esa distinción en todos los informes.
- **SIC y representaciones:** identidad interna+listing+moneda existe; servicio impide mezclar divisas de cuenta/activo (`investments/service.ts:469`) y ticker ambiguo. No se comprobó broker/ISIN/corporate actions SIC reales; evitar fusionar AAPL-US y representaciónSIC por ticker.
- **Zonas horarias:** calendario usa LocalDate y resolveWhen local; no se corrió matriz TZ/DST en esta sección. Ejecución Node de muestra no valida Safari/iOS ni registros cercanos a medianoche en MX.
- **Sync/restore parcial:** validación de referencias/replay protege cliente. Batches HTTP, paginación, tombstones, duplicados de importación y versiones antiguas necesitan resultados de suite coordinada y pruebas multidispositivo. No asumir que un restore simple equivale a restaurar relay cifrado, AgentRuns, claves o infraestructura.
- **Rango monetario:** el parser admite15 dígitos enteros; SQLite nativo/web restringe binds a enteros JS seguros. Falla explícitamente en lugar de redondear, pero conviene un contrato de máximos uniforme. Sin prueba en dispositivo no se califica como pérdida de precisión observada.
- **No se verificaron** reconciliación con estados bancarios reales, saldos de usuarios existentes, administración forense, rendimiento≥10kfilas, múltiples procesos escribiendo SQLite, ni producción.

## Matriz puntual ejecutada

| ID | Rol / precondición | Procedimiento | Esperado | Observado | Estado |
|---|---|---|---|---|---|
| FIN-T01 | Propietario sintético; SqliteStore sin wrapper | Barrera en transacciónA, escrituraB resuelve, rollbackA | B aislada o espera | B se pierde tras éxito | FAIL contrato bajo nivel; riesgo mitigado consumidor |
| FIN-T02 | Propietario; 1acción; sin wrapper | Promise.all de2SELL1 | Solo1 venta | Ambas guardadas; replay falla | FAIL contrato bajo nivel; control FIN-T10 |
| FIN-T03 | Propietario; cash1000; sin wrapper | Promise.all de2BUY700 | Solo1 o override explícito | Cash−400 sin override | FAIL contrato bajo nivel; no demostración UI |
| FIN-T04 | Propietario; lote microscópico | Reverse1:1000 | Residuo conciliable | Qty0 cost100 | FAIL FIN-003 |
| FIN-T05 | Mismo lote + recompra | BUY1@1 y SELL1@2 | P&L del nuevo lote separado | Gain0 por costo huérfano | FAIL FIN-003 |
| FIN-T06 | MSI100/3 | Cuota×meses | 10000minor | 9999minor | FAIL FIN-004 |
| FIN-T07 | MSI finalizado sin pagos | Leer progreso septiembre | No declarar pagado | paid3 con0movimientos | FAIL FIN-005 |
| FIN-T08 | Budget100 | Fronteras4999/5000/7500/9000/10000/10001 | Umbrales exactos | Coinciden | PASS cálculo puro |
| FIN-T09 | Dos cuentasMXN | Transfer1.23 | −123/+123, FK0 | Coinciden | PASS caso simple |
| FIN-T10 | Wrapper real sesión; 1acción | Promise.all2SELL1 | 1aceptada1rechazada | Coinciden | PASS control equivalente |
| FIN-T11 | BUY1@100 + snapshot100 antes split | Split2:1 y valuar | Valor100 o unavailable | Valor200, ganancia100 | FAIL FIN-006 |
| FIN-T12 | Dos SQLite inicializadas mismo backup | Cada unaSELL1; merge | Conflicto recuperable | Restore completo rechazado | FAIL FIN-002; HTTP NOT RUN |
| FIN-T13 | Trigger auditfail en DB efímera | Transfer10 | Rollback ambos saldos | Origen100, destino0, filas0 | PASS rollback aislado |
| FIN-T14 | Cuenta12.34, DB destino vacía | Backup→restore→restore | Valor exacto/idempotencia | 1234; writes1 y0; FK0 | PASS caso limitado |

## Orden de remediación financiera recomendado

1. FIN-006: impedir precio/cantidad en bases corporativas incompatibles; prueba de conservación de valor.
2. FIN-003: política explícita para residuos de reverse split; no ocultar costo.
3. FIN-002: decisión y flujo de reconciliación de conflictos offline; cubrir relay+dosclientes sin romper aliases de workspace personal.
4. FIN-004 y FIN-005: conservación de principal y distinción calendario/pago efectivo.
5. FIN-001: mantener wrapper actual, cubrir contrato y decidir hardening del store solo si se habilitan consumidores concurrentes.

No se aplicó ninguna remediación.

## Reproducción autocontenida

Guardar el bloque siguiente **solo en `/tmp/siena-financial-audit.ts`**, desde el checkout auditado. Los importes/identidades son sintéticos y todas las DB se crean `:memory:`. Compilar con herramientas ya instaladas, sin instalar dependencias:

```bash
cd /workspace/Siena-Finance
./node_modules/.bin/esbuild /tmp/siena-financial-audit.ts --bundle --platform=node --format=esm --outfile=/tmp/siena-financial-audit.mjs
node /tmp/siena-financial-audit.mjs
```

El proceso imprime observaciones y **no convierte exit0 en PASS**: las aserciones esperadas/observadas están en la matriz. Las rutas de import absolutos deben ajustarse si el checkout cambia de ubicación.

```typescript
import { createTestEnv } from '/workspace/Siena-Finance/packages/domain/src/testing/env.ts';
import { replayPositions, parseFixed8, installmentAmountMinor } from '/workspace/Siena-Finance/packages/domain/src/index.ts';
import { SqliteStore } from '/workspace/Siena-Finance/packages/storage-sqlite/src/sqlite-store.ts';
import { migrate } from '/workspace/Siena-Finance/packages/storage-sqlite/src/migrations.ts';
import { openNodeSqlite } from '/workspace/Siena-Finance/packages/storage-sqlite/src/node-driver.ts';
const log=(name:string,v:any)=>console.log(name,JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x));
async function fresh(){const db=openNodeSqlite();migrate(db);const store=new SqliteStore(db);return {db,store,env:await createTestEnv({harness:{store,identity:store}})};}
{
const {db,store,env:e}=await fresh();
let release!:()=>void; const gate=new Promise<void>(r=>release=r);
let entered!:()=>void; const enteredGate=new Promise<void>(r=>entered=r);
const first=store.atomically(async()=>{entered();await gate;throw new Error('first rollback')});
await enteredGate;
const second=await store.atomically(()=>e.services.accounts.createAccount(e.ctx,{name:'Confirmed before rollback',type:'DEBIT',currency:'MXN',openingBalance:'100'}));
release();await first.catch(()=>{});
log('ATOMIC_CONCURRENT_ROLLBACK',{secondReportedSuccess:!!second,secondExistsAfterRollback:!!await store.forWorkspace(e.ctx).accounts.get(second.id)});db.close();
}
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'100'});
const results=await Promise.allSettled([1,2].map(()=>e.services.investments.recordSell(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'110'})));
let replay='OK';try{await e.services.investments.positions(e.ctx)}catch(x){replay=(x as Error).message}
log('CONCURRENT_SALES',{results:results.map(r=>r.status),storedSales:(await e.services.investments.listTransactions(e.ctx)).filter(t=>t.type==='SELL').length,replay});db.close();
}
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.upsertAsset(e.ctx,{symbol:'TEST',currency:'USD'});
const results=await Promise.allSettled([1,2].map(()=>e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'700'})));
log('CONCURRENT_BUYS',{results:results.map(r=>r.status),cash:(await e.services.accounts.getBalance(e.ctx,a.id)).amountMinor});db.close();
}
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'0.00000001',unitPrice:'100000000'});
await e.services.investments.recordSplit(e.ctx,{accountId:a.id,symbol:'TEST',numerator:1,denominator:1000});
log('REVERSE_SPLIT_DUST',[...(await e.services.investments.positions(e.ctx)).values()].map(p=>({quantity:p.quantity,cost:p.costBasisMinor,lots:p.lots})));
try{await e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'1'});await e.services.investments.recordSell(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'2'});log('DUST_NEXT_SALE',[...(await e.services.investments.positions(e.ctx)).values()].map(p=>({quantity:p.quantity,cost:p.costBasisMinor,realized:p.realizedGainMinor})));}catch(x){log('DUST_ERR',(x as Error).message)}db.close();
}
log('INSTALLMENT_ROUNDING',{total:10000n,months:3,monthly:installmentAmountMinor(10000n,3),sum:installmentAmountMinor(10000n,3)*3n});
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'bank',type:'DEBIT',currency:'MXN',openingBalance:'1000'});
const card=await e.services.accounts.createAccount(e.ctx,{name:'card',type:'CREDIT_CARD',currency:'MXN',openingBalance:'100',statementDay:10,paymentDueDay:25});
const rule=await e.services.recurring.createInstallmentPlan(e.ctx,{name:'MSI',cardAccountId:card.id,fromAccountId:a.id,amount:'100',months:3,purchaseOn:'2026-01-01'});
const {installmentProgress}=await import('/workspace/Siena-Finance/packages/domain/src/engine/credit-cards.ts');
log('INSTALLMENT_NO_PAYMENTS_PROGRESS',{ruleStart:rule.startOn,ruleEnd:rule.endOn,recordedTransactions:(await e.services.transactions.listTransactions(e.ctx)).length,progress:installmentProgress(rule,'2026-09-15')});
const {reachedBudgetAlerts,budgetRange}=await import('/workspace/Siena-Finance/packages/domain/src/index.ts');
const b=await e.services.budgets.createBudget(e.ctx,{name:'budget',scope:'GLOBAL',amount:'100',period:'MONTHLY'});
log('BUDGET_BOUNDARIES',[4999n,5000n,7500n,9000n,10000n,10001n].map(spent=>({spent,thresholds:reachedBudgetAlerts(b,budgetRange(b,'2026-09-15'),spent).map(x=>x.threshold)})));
const dest=await e.services.accounts.createAccount(e.ctx,{name:'destination',type:'DEBIT',currency:'MXN',openingBalance:'0'});
const before=(await e.services.accounts.getBalance(e.ctx,a.id)).amountMinor;
await e.services.transactions.recordTransfer(e.ctx,{fromAccountId:a.id,toAccountId:dest.id,amount:'1.23'});
log('TRANSFER_CONSERVATION',{sourceDelta:(await e.services.accounts.getBalance(e.ctx,a.id)).amountMinor-before,destination:(await e.services.accounts.getBalance(e.ctx,dest.id)).amountMinor,foreignKeyViolations:db.all('PRAGMA foreign_key_check').length});db.close();
}
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'SPLT',quantity:'1',unitPrice:'100',occurredOn:'2026-01-01'});
await e.services.investments.setPrice(e.ctx,'SPLT','100','2026-01-02T18:00:00Z');
await e.services.investments.recordSplit(e.ctx,{accountId:a.id,symbol:'SPLT',numerator:2,denominator:1,occurredOn:'2026-01-03'});
const {currentPrice,valuePosition}=await import('/workspace/Siena-Finance/packages/domain/src/investments/engine.ts');
const p=[...(await e.services.investments.positions(e.ctx)).values()][0]!;const price=currentPrice(p,await e.services.investments.listPriceSnapshots(e.ctx));
log('PRE_SPLIT_SNAPSHOT',{quantity:p.quantity,lastTradePrice:p.lastTradePrice,price,valuation:valuePosition(p,price)});db.close();
}
{
const one=await fresh(),two=await fresh();const e=one.env,f=two.env;
const a=await e.services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'100',occurredOn:'2026-09-01'});
await f.services.backup.restoreBackup(f.ctx,await e.services.backup.createBackup(e.ctx));
await e.services.investments.recordSell(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'110',occurredOn:'2026-09-02'});
await f.services.investments.recordSell(f.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'110',occurredOn:'2026-09-03'});
let result='accepted';try{await e.services.backup.restoreBackup(e.ctx,await f.services.backup.createBackup(f.ctx))}catch(x){result=(x as Error).message}
log('TWO_DEVICES_SELL',{device1Sales:(await e.services.investments.listTransactions(e.ctx)).filter(t=>t.type==='SELL').length,device2Sales:(await f.services.investments.listTransactions(f.ctx)).filter(t=>t.type==='SELL').length,merge:result});one.db.close();two.db.close();
}
{
const {db,env:e}=await fresh();const {serializeCalls,PURE_SERVICE_METHODS}=await import('/workspace/Siena-Finance/packages/domain/src/index.ts');const services=serializeCalls(e.services,PURE_SERVICE_METHODS);
const a=await services.accounts.createAccount(e.ctx,{name:'broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await services.investments.recordBuy(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'100'});
const result=await Promise.allSettled([1,2].map(()=>services.investments.recordSell(e.ctx,{accountId:a.id,symbol:'TEST',quantity:'1',unitPrice:'110'})));
log('SERIALIZED_CONTROL',{results:result.map(r=>r.status),sales:(await services.investments.listTransactions(e.ctx)).filter(t=>t.type==='SELL').length});db.close();
}
{
const {db,env:e}=await fresh();const a=await e.services.accounts.createAccount(e.ctx,{name:'from',type:'DEBIT',currency:'MXN',openingBalance:'100'}),b=await e.services.accounts.createAccount(e.ctx,{name:'to',type:'DEBIT',currency:'MXN',openingBalance:'0'});
db.exec("CREATE TRIGGER audit_test_fail BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'audit failure test'); END;");
let rejected=false;try{await e.services.transactions.recordTransfer(e.ctx,{fromAccountId:a.id,toAccountId:b.id,amount:'10'})}catch{rejected=true}
log('TRANSFER_FAILURE_ROLLBACK',{rejected,source:(await e.services.accounts.getBalance(e.ctx,a.id)).amountMinor,destination:(await e.services.accounts.getBalance(e.ctx,b.id)).amountMinor,rows:(await e.services.transactions.listTransactions(e.ctx)).length});db.close();
}
{
const a=await fresh();await a.env.services.accounts.createAccount(a.env.ctx,{name:'restore',type:'DEBIT',currency:'MXN',openingBalance:'12.34'});const backup=await a.env.services.backup.createBackup(a.env.ctx);const b=await fresh();const first=await b.env.services.backup.restoreBackup(b.env.ctx,backup),second=await b.env.services.backup.restoreBackup(b.env.ctx,backup);log('BACKUP_ROUNDTRIP',{firstWrites:first.totalWritten,secondWrites:second.totalWritten,restoredBalance:(await b.env.services.accounts.listAccounts(b.env.ctx))[0]!.openingBalanceMinor,foreignKeyViolations:b.db.all('PRAGMA foreign_key_check').length});a.db.close();b.db.close();
}
```
