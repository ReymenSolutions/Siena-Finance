# 07 — Logging, auditoría, observabilidad y gobierno de retención

Fecha: 2026-10-18 (America/Mexico_City). Base: `cc818b0`. Lectura estática y pruebas sintéticas en SQLite `:memory:`; sin VPS, tráfico externo, credenciales ni datos reales. No se modificó código/configuración ni se borraron registros reales.

## Sistemas existentes y diferencias

| Sistema | Propósito y evidencia | Retención / acceso | Límites |
|---|---|---|---|
| `log_events` | APPLICATION, API, SECURITY, AI_AGENT, AUTOMATION, AUDIT; `apps/relay/src/logs.ts:123` | 30/30/180/60/60 días; AUDIT null (`:26`); solo ADMIN (`app.ts:1293`) | Mismo SQLite/host que el servicio; no destino externo inmutable. |
| `audit` legado | Acciones de usuarios/dispositivos/seguridad; `store.ts:358`; `:1091` replica a log_events | Borra >365 días (`:1780`); alimenta avisos de seguridad/correos | No tiene la misma política que categoría AUDIT; sin actor/recurso separados. |
| stdout / Docker | HTTP método/ruta/estado/duración (`main.ts:250`); WARN+JSON (`logs.ts:294`) | Compose json-file 10 MB × 3 por contenedor (`docker-compose.yml:9`) | Límite por tamaño, no por plazo. Local; no sobrevive necesariamente al host. Ruta HTTP sin normalizar. |
| Auditoría local | Eventos del dominio y restore (`packages/domain/src/backup/service.ts:273`) | Separada de logs operativos | No asumir que toda auditoría local se centraliza o exporta en JSON de backup. |
| Memoria de inversiones | AgentRuns, propuestas, revisiones y evidencia cifrada | Datos del usuario; fuera de rotación de logs | No borrar como log temporal. El backup completo del relay sí la incluye. |
| Chat | Conversaciones/turnos; prune en acciones (`app.ts:981`) | Default 90 días configurables; AgentRun conserva evidencia aparte | No equivale a purga global exactamente al día 90 de cuentas inactivas. |
| Uso IA | Cuotas/usos/tokens (`main.ts:183`, `app.ts:1490`) | Mes y límites configurados | Costo estimado, no factura real; AI live no verificada. |

La separación entre registros financieros, memoria de decisión y logs técnicos existe. `log_events` no tiene FK hacia movimientos/tesis, por lo que su limpieza no causa borrados en cascada. `docs/logging.md` describe SQLite real, sin particiones PostgreSQL inexistentes.

## Controles y límites observados

- **Redacción:** `logs.ts:36–88` filtra claves sensibles, tokens reconocidos, JWT, tarjetas Luhn, correos y caracteres de control; limita profundidad/tamaño. `user_ref` usa HMAC y salt (`:260`). Reduce riesgo, sin certificar anonimización jurídica ni detección universal de finanzas en texto libre.
- **Correlación:** IDs validados de 8–64 caracteres, UUID y AsyncLocalStorage (`logs.ts:107–117`, `app.ts:1932`). Errores inesperados dan respuesta genérica con referencia (`:1938–1939`).
- **Integridad de logs:** triggers impiden UPDATE y protegen DELETE de SECURITY/AUDIT fuera de mantenimiento (`logs.ts:167–171`). Protegen contra código defectuoso, no contra quien controla SQLite/root. No se afirma resistencia forense ante compromiso del host.
- **Retención:** lotes acotados, candado 10 min y legal holds (`logs.ts:450–563`); timer 6 h e inicio 2 min (`main.ts:235–247`). Fuera de datos financieros y memoria Agent.
- **Fallos del logger:** buffer 500, reintento al siguiente log y WARN+stdout (`logs.ts:274–315`). No rompe operaciones, pero un fallo persistente/reinicio puede perder entradas. No es entrega durable exactamente una vez.
- **Cobertura HTTP:** registra >=500, lentas >2 s y todas las llamadas IA/Agent (`app.ts:1960–1975`). No registra en log_events cada éxito normal; no equivale a historial de toda acción.
- **Administración:** consultar/filtrar/stats/runs/mantenimiento/retención/holds/export/purga (`app.ts:1293–1357`). MEMBER no puede leer logs por diseño. Client-log requiere sesión y límites; ver `docs/logging.md:94` y suite existente.
- **Errores antes del relay:** el snippet proxy desactiva access log (`deploy/siena/relay-proxy.conf:13`); nginx 404/413/429 no necesariamente llegan a log_events. Los logs del proxy externo no fueron accesibles.
- **Health:** `/healthz` devuelve ok estático (`nginx.conf:31`). Health relay ejecuta purga periódica y lee ajustes (`app.ts:602–608`), por lo que sí puede detectar ciertos fallos de DB; no comprueba auth/sync/AI/cifrado/jobs/backup extremo a extremo.
- **Jobs:** Monitoring y Advanced tienen timers 60 s (`agent/monitoring-scheduler.ts:26`, `advanced-scheduler.ts:11`), guardas en proceso y trabajo SQLite. Persisten ciertos fallos por job, pero catch global puede silenciar un fallo del worker. No se identificó alerta operativa externa de ausencia de ticks.

## Hallazgos

### OPS-003 — P2 — Salud y fallos operativos sin alertamiento independiente

**Clasificación:** brecha operativa confirmada en repositorio; configuración externa VPS UNVERIFIED.

- **Esperado:** detectar caída, backup vencido, disco agotado, limpieza/jobs interrumpidos y errores repetidos; alertar fuera del host con responsable y runbook.
- **Observado:** health web estático, healthchecks Docker locales (`Dockerfile:26`, `Dockerfile.relay:20`), `restart: unless-stopped`; administración muestra disco/DB (`app.ts:1371`, `store.ts:945`). `docs/logging.md:104` declara que las alertas por errores graves no están incluidas. `backup.sh:52–56` imprime resultado/ejecuta hook; cron redirige a log local (`install-backup-cron.sh:88`). Docker no reinicia un proceso meramente unhealthy por tener `restart: unless-stopped`.
- **Capas equivalentes:** estado admin, logs y persistencia de jobs permiten diagnóstico manual. Las alertas de inversión de Monitoring no sustituyen monitoreo SRE del servicio. Puede existir monitor externo en VPS, no inspeccionado.
- **Impacto/probabilidad:** incidentes inadvertidos podrían exceder RPO/RTO; impacto medio/alto, probabilidad no medida, todos los usuarios. No hay caída actual observada.
- **Reproducción propuesta:** staging: detener relay, simular backup antiguo/disco casi lleno/fallo de worker, comprobar alarma independiente, dedup y recuperación. NOT RUN.
- **Remediación/esfuerzo:** reutilizar health/logs, monitor externo y sentinelas de vigencia de backup/job, sin otro scheduler de producto; 1–3 días más destino de alertas.
- **Aceptación:** alarma por fallo de salud o edad excesiva de backup/tick, receptor responsable y recuperación comprobada. Un curl 200 no demuestra todo el servicio.

### OPS-004 — P2 — Exportación de auditoría truncada sin cursor

**Clasificación:** defecto verificado del método y contrato de exportación; HTTP específico NOT RUN.

- **Esperado:** exportación íntegra paginada o truncamiento declarado, especialmente antes de depuración.
- **Observado:** `GET /api/auth/v1/logs/export` fija 5000 (`app.ts:1348–1352`), devuelve ok/category/events sin cursor ni truncated. `logs.ts:567–572` toma los más antiguos; repetir devuelve los mismos. `until` interno no sirve para avanzar y la API tampoco lo expone. Purga de auditoría >365 días existe (`:591–600`).
- **Prueba ejecutada:** Node24, `--experimental-transform-types`, import directo de `logs.ts`, SQLite `:memory:`. Insertar 5001 AUDIT sintéticos de 2020; mantenimiento de 2026; export 5000 y repetición. Resultado exacto: `{"storedAudit":5001,"exportedAudit":5000,"repeatedExportFirstId":1,"auditRetentionDays":null}`. Sin archivos temporales, datos reales o claves.
- **Protección equivalente:** `/logs` tiene consulta paginada `before`; un operador puede reconstruir registros con herramientas específicas. No hace completa la acción «Exportar» ni vincula purga con un archivo íntegro. No se observó pérdida actual de logs.
- **Impacto/probabilidad:** preservación/investigación incompleta al superar 5000 filas por categoría; probabilidad creciente con uso; alcance histórico administrativo.
- **Remediación/esfuerzo:** cursor estable y count/hasMore, exportación paginada o stream acotado y aviso UI; 0.5–1.5 días.
- **Aceptación:** exportar 5001/20001 filas exactamente una vez, con reintentos/nuevas entradas/legal holds; no presentar purga como archivo externo automático.

### OPS-005 — P2 — Auditoría crítica incompleta para actor, recurso y cambios de rol

**Clasificación:** brecha confirmada por lectura y reproducción del servicio en memoria; no implica bypass de permisos.

- **Evidencia/observado:** `account-routes.ts:683` actualiza role/name sin evento propio si solo cambian esos campos; plan/disabled registran target (`:692–705`), borrado registra solo admin (`:739`). `store.audit()` (`store.ts:1091–1096`) acepta userId/deviceId/integrationId sin campos independientes de actor/target/recurso/diff. `LOGS_RETENTION_CHANGED` y `LOGS_HOLD_RELEASED` (`app.ts:1328`, `:1345`) no conservan valores anteriores/nuevos o id del hold. Los éxitos HTTP normales no cubren esos detalles (`:1972–1975`).
- **Esperado:** actor autenticado, acción, recurso/target seudónimo, resultado y diff mínimo no sensible, correlacionados por Request ID.
- **Prueba ejecutada:** bundle esbuild en memoria, RelayStore efímero y createAccounts con 2 ADMIN y un MEMBER sintéticos; `accounts.updateUser(admin, member, {role: "ADMIN"}, at)`. Resultado: `{"newRole":"ADMIN","auditBefore":0,"auditAfter":0,"logEvents":0}`. Cambio legítimo aplicado sin ningún evento de auditoría. Reconstruir actor/target de borrado o cambios de retención desde HTTP queda NOT RUN.
- **Impacto/probabilidad:** reconstrucción incompleta de acciones privilegiadas; probabilidad condicionada a uso de esas acciones; alcance admin y usuarios afectados. No duplicar como vulnerabilidad de autorización.
- **Remediación/esfuerzo:** extender auditoría existente con actor/target y allowlist de metadatos por acción; no duplicar logger ni guardar montos/secrets; 1–2 días.
- **Aceptación:** cada caso genera evento con actor/target distintos, diff no sensible y resultado; MEMBER sigue 403 y logs no revelan finanzas privadas. Definir qué lecturas administrativas sensibles deben auditarse.

### OPS-006 — P2 — Privacidad contradice la retención efectiva de auditoría

**Clasificación:** inconsistencia confirmada y reproducida en memoria; no dictamen jurídico.

- **Esperado:** aviso coincide con retención, excepciones legales y copias, bajo revisión del responsable.
- **Observado:** `apps/mobile/src/app/legal/privacy.tsx:55` promete auditoría «hasta un año». Tabla `audit` sí se purga 365 días (`store.ts:1780`), pero replica a log_events (`:1096`) donde AUDIT retention null evita limpieza automática (`logs.ts:26`, `:532`). Purga requiere ADMIN, confirmación y mínimo 365 días (`app.ts:1354`); puede conservarse indefinidamente. Prueba OPS-004 retiene 5001 eventos de 2020 tras mantenimiento de 2026.
- **Capas equivalentes:** legal holds y purga autorizada son útiles, pero no cumplen por sí solos un máximo de 1 año. SECURITY 180 días es otra categoría.
- **Impacto/probabilidad:** información inexacta al usuario y retención mayor a la anunciada, probabilidad alta sin purga manual; requiere validación ARCO/LFPDPPP según operación real, sin afirmar infracción automática.
- **Remediación/esfuerzo:** acordar política por categoría/finalidad, actualizar aviso y controles con excepciones/backups, 1–2 días más revisión jurídica.
- **Aceptación:** matriz de recursos/plazos/finalidad aprobada y tests/política coincidentes; borrado contempla seudónimos vinculables y obligaciones de conservación.

### OPS-007 — P2 — Borrar usuario no elimina ni desvincula su feedback

**Clasificación:** defecto confirmado con SQLite efímero; no se leyeron comentarios reales.

- **Evidencia:** feedback guarda user_id, mensaje e imagen sin FK (`store.ts:318–329`). `deleteUser():1228–1248` y `eraseUserData():1414–1446` no lo eliminan/desvinculan. Purga `:1785` elimina imagen a 90 días o antes bajo DONE antiguo, pero texto/vínculo permanecen. Borrado individual de feedback (`app.ts:1474`) no se invoca con borrado de usuario.
- **Esperado:** eliminación/desvinculación acorde con aviso `privacy.tsx:55`, con excepciones justificadas; no retener sin política capturas o mensajes que pueden incluir datos personales/financieros.
- **Prueba ejecutada:** esbuild ya instalado en raíz, bundle de `store.ts` con `write:false`, import de módulo en memoria; `RelayStore(':memory:')`, usuario/feedback/imagen sintéticos, `store.deleteUser`. Salida: `{"userDeleted":true,"feedbackRemaining":1,"feedbackStillLinked":true,"feedbackHasImage":true}`. No hubo archivos ni llamadas HTTP; borrado desde UI pendiente de integración.
- **Protección equivalente:** administración puede borrar feedback explícitamente y la purga limita imágenes; no existe cascada por usuario ni plazo general para texto. No se afirma que todo feedback contenga finanzas.
- **Impacto/probabilidad:** datos potencialmente personales siguen vinculados tras borrar usuario; condicionado a uso de feedback, alcance usuarios que lo enviaron.
- **Remediación/esfuerzo:** política por finalidad/plazo, purga o anonimización al borrar, excepciones documentadas y revisión jurídica; 0.5–1.5 días. Reaplicar solicitudes tras restore para no revivir datos borrados.
- **Aceptación:** pruebas de borrado de usuario/datos cubren texto, imagen, vínculo y restauración de backup, preservando únicamente excepciones aprobadas.

### OPS-008 — P3 — stdout no normaliza rutas como el logger central

**Clasificación:** recomendación de hardening; no fuga real demostrada.

- **Observado:** `main.ts:253–255` quita query pero imprime path crudo; `normalizePath` (`app.ts:1951–1956`) oculta IDs/tokens en log_events. Login usa correctamente fragmentos para enlaces reset/invite (`deploy/siena/login/login.js:3–4`); no llegan al servidor. No se identificó ruta normal que envíe secretos por path.
- **Riesgo/reproducción:** IDs o secretos pegados accidentalmente al path podrían quedar en Docker. Validar solo con token falso en un servidor de prueba; NOT RUN. No enviar secretos reales.
- **Remediación/aceptación:** reutilizar normalización/redacción en stdout sin logger nuevo y comprobar con entradas sintéticas; 0.25–0.5 día. No elevar a exposición confirmada.

## Operaciones, privacidad y dependencias por validar

No declarar cumplimiento por existir aviso/cifrado. La política identifica al administrador del servidor y contacto Instagram (`privacy.tsx:12`), finalidad/proveedores/ARCO. No se verificó entidad responsable, domicilio, canal/plazos formales, contratos con encargados/transferencias ni base jurídica según clientes/jurisdicción. Export JSON/CSV/PDF y borrado existen; no equivalen automáticamente a atender derechos sobre AgentRuns, evidencia, feedback, logs y backups.

No se observaron SLO/contratos de operación. Recomendación concreta: responsable/receptor, copia vigente, disco/WAL, último tick, errores/latencia por feature, cuotas/tokens y factura del proveedor. Conservar métricas/IDs acotados, sin prompts ni valores financieros. AI/FMP live y licencias requieren validación aparte; su ausencia no autoriza mocks visibles.

Los límites 128 MB web / 512 MB relay / 100 pids (`docker-compose.yml:26`, `:98`) son configuración, no capacidad medida. No prueban soporte para miles de usuarios ni HA. Imágenes por tags (`Dockerfile.relay:2`, `Dockerfile:7–8`) y builds latest requieren inventario de versiones/digests, rollback y escaneo de imágenes. Versiones ejecutadas, TLS, firewall, SSH y red externa VPS: UNVERIFIED, sin llamadas externas.

## Matriz de pruebas

| ID | Módulo / rol / acción | Precondición y procedimiento | Esperado | Observado / evidencia | Estado |
|---|---|---|---|---|---|
| OPS-T07 | Logs / interno / export | LogStore en memoria, 5001 AUDIT; export 5000 y repetir | Extracción íntegra o truncamiento declarado | 5000 y primer id 1 repetido; API fija 5000 sin metadatos | FAIL método/contrato; HTTP NOT RUN |
| OPS-T08 | Logs / sistema / retención | AUDIT 2020; mantenimiento de 2026 | Concordancia con aviso ≤1 año | 5001 retenidos, retention null | FAIL de reconciliación, no del diseño intencional de retención |
| OPS-T09 | Logs / ADMIN-MEMBER | Lectura/purga/holds/redacción/concurrencia | Permisos y guardas correctos | Suite `apps/relay/test/logs.test.ts` revisada; ejecución global en 09 | NOT RUN en esta subauditoría |
| OPS-T10 | Admin / cambio de rol | 2 ADMIN + MEMBER sintéticos, createAccounts en memoria | Evento completo actor/target | MEMBER pasa a ADMIN; audit0→0 y log_events0 | FAIL de servicio; HTTP NOT RUN |
| OPS-T11 | Privacidad / borrado usuario | Base efímera con feedback+imagen | Borrado/desvinculación según política | Usuario borrado, feedback/vínculo/imagen permanecen | FAIL de persistencia, UI/HTTP NOT RUN |
| OPS-T12 | Operaciones / incidentes | Staging y monitor independiente | Alarma/recovery con responsable | Sin acceso VPS/monitor; implementación repo insuficiente | BLOCKED en VPS; staging NOT RUN |

Primer intento Node strip-only falló por parameter properties TS; rerun con `--experimental-transform-types` pasó las reproducciones 07/08. Primer intento de import esbuild usó ruta de paquete no existente; se resolvió importando la dependencia instalada en raíz, sin instalar nada. No confundir errores de tooling con bugs del producto.

Suites y builds se consolidan por coordinación en 09; no se heredan PASS de documentación histórica. Deep Security Scan formal bloqueado por herramienta ausente; esta revisión no sustituye su workflow ni un dictamen de seguridad.


## Reproducción segura de OPS-004/005/006/007

Desde la raíz del repositorio, con las dependencias ya instaladas y Node24. Usa únicamente datos sintéticos y SQLite en memoria. esbuild no escribe bundles (`write:false`). No hay servidor HTTP ni llamadas a proveedores.

```bash
node --input-type=module - <<'JS'
import { build } from 'esbuild';
const bundle = await build({
  stdin: {
    contents: "export {RelayStore} from './apps/relay/src/store.ts'; export {createAccounts} from './apps/relay/src/account-routes.ts'; export {LogStore} from './apps/relay/src/logs.ts';",
    resolveDir: process.cwd()
  },
  bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent'
});
const { RelayStore, createAccounts } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);
const store = new RelayStore(':memory:');
const at = '2026-10-18T00:00:00Z';
for (const [id, role] of [['admin-one', 'ADMIN'], ['admin-two', 'ADMIN'], ['member', 'MEMBER']]) {
  store.insertUser({id, email: id + '@example.invalid', name: 'Synthetic',
    passwordHash: 'synthetic-not-credential', role, personalSpace: id, at});
}
const accounts = createAccounts({store, limiter: {allow: () => true},
  now: () => new Date(at), publicOrigin: undefined, sendMail: undefined,
  secretKey: null, breachCheck: false});
accounts.updateUser(store.user('admin-one'), 'member', {role: 'ADMIN'}, at);
console.log('ROLE', {newRole: store.user('member').role,
  auditCount: store.auditTrail().length, logCount: store.logs.query({}).length});
store.insertFeedback({id: 'synthetic-feedback', userId: 'member', kind: 'BUG',
  message: 'Synthetic note', screen: '/home', appVersion: null, platform: 'web',
  image: 'synthetic-image', imageType: 'image/png', at});
store.deleteUser('member', at);
console.log('FEEDBACK', {userDeleted: !store.user('member'),
  remaining: store.feedbackList().length,
  linked: store.feedbackList()[0]?.user_id === 'member',
  image: !!store.feedbackList()[0]?.has_image});
store.close();
JS
```

Para export/retención, el procedimiento exacto ejecutado fue:

```bash
node --experimental-transform-types --input-type=module - <<'JS'
import { DatabaseSync } from 'node:sqlite';
import { LogStore } from './apps/relay/src/logs.ts';
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE server_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)');
let clock = new Date('2020-01-01T00:00:00Z');
const logs = new LogStore(db, () => clock);
for (let i = 0; i < 5001; i++) logs.record({category: 'AUDIT', severity: 'INFO',
  event: 'audit.synthetic', message: 'synthetic'});
clock = new Date('2026-10-18T00:00:00Z');
logs.runMaintenance({dryRun: false, trigger: 'MANUAL'});
console.log({storedAudit: db.prepare("SELECT count(*) n FROM log_events WHERE category='AUDIT'").get().n,
  exportedAudit: logs.export('AUDIT', {limit: 5000}).length,
  repeatedExportFirstId: logs.export('AUDIT', {limit: 5000})[0].id,
  auditRetentionDays: logs.retention().AUDIT});
db.close();
JS
```
