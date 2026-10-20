# Logs, auditoría, retención y limpieza automática

Estado: implementado en el relay (`apps/relay/src/logs.ts`) y en Administración → Registros.
Última actualización: 2026-10-09.

## 1. Auditoría de lo que ya existía (antes de escribir código)

| Qué había | Dónde | Qué hicimos |
|---|---|---|
| Tabla `audit` (acciones de dispositivos, usuarios, correo, seguridad) | `store.ts` → `RelayStore.audit()` | **Se conserva**: otras funciones leen de ella (avisos de seguridad `securityEvents`, contadores de correo). Cada entrada se **replica** en `log_events` con su categoría; el administrador ve una sola línea de tiempo. No se duplicó el punto de escritura: todo pasa por `audit()`. |
| `console.warn/error` sueltos (pagos, correo, mercado, atajos) | varios módulos | Se mantienen y además se registran con `opLog()` (singleton) sin pasar un logger por cada módulo. |
| Registro HTTP en `main.ts` (método, ruta, estado, ms en stdout) | `main.ts` | Se mantiene (stdout/docker); además `handle()` registra lo relevante en `log_events`. |
| El `catch` final de `handle()` devolvía `500 Error interno` **sin dejar rastro** | `app.ts` | Era el mayor hueco: ahora registra el error (redactado) con su Request ID. |
| `agent_runs` / `agent_proposals` (evidencia cifrada e inmutable de Siena Agent) | `store.ts`, `agent/*` | **No son logs**: son datos persistentes del usuario (análisis, propuestas). **Nunca entran en la rotación.** |
| `ai_usage` / `ai_tokens` (cuota mensual y tokens) | `store.ts` | Se conservan (alimentan límites y el costo estimado). El agente/IA añade además líneas técnicas a `log_events` (modelo, latencia, estado; nunca prompts). |
| Scheduler | `main.ts` usa `setInterval` en proceso (monitoreo, Advanced) | Se reutiliza el mismo patrón: un `setInterval` en `main.ts`; no se agregó otro scheduler ni cron. |
| Prisma | no existe | El repo usa SQLite (`node:sqlite`) en el relay; las migraciones de Postgres en `infra/postgres` son para un servidor futuro. |

**Consecuencia importante:** el prompt original asume PostgreSQL con `PARTITION BY RANGE`. En producción hoy el relay usa **SQLite**, que no tiene particionamiento. Ver §3.

## 2. Clasificación

| Categoría | Qué contiene | Retención inicial |
|---|---|---|
| `APPLICATION` | errores no controlados, advertencias, errores de la app web/PWA (enviados por el cliente) | 30 días |
| `API` | solicitudes con error (≥500), lentas (>2 s) | 30 días |
| `AI_AGENT` | llamadas a IA y al agente: ruta, estado, latencia, modelo, tokens, errores del proveedor | 60 días |
| `AUTOMATION` | correos, webhooks de pagos, precios de mercado, mantenimiento de logs, tareas programadas | 60 días |
| `SECURITY` | inicios de sesión fallidos o bloqueados, acceso denegado (401/403), límites excedidos, dispositivos, contraseñas, 2FA | 180 días |
| `AUDIT` | acciones sobre usuarios, planes, ajustes, espacios, decisiones del agente | **365 días** (fijo; la limpieza automática lo borra y lo registra como `audit.expired`; las retenciones legales lo conservan) |

Las retenciones son configurables (Administración → Registros, o `PUT /api/auth/v1/logs/retention`). Son valores de partida, no requisitos legales.

**Fuera de la rotación, siempre:** movimientos, cuentas, inversiones, historial financiero, análisis guardados, tesis, watchlists, decisiones y propuestas (`account_rows`, `agent_runs`, `agent_proposals`, `chat`, `monitoring`…). Las tablas de logs **no tienen llaves foráneas** hacia ninguna entidad persistente, así que borrar logs nunca provoca eliminaciones en cascada; solo guardan ids como texto.

## 3. Particionamiento: decisión

- SQLite **no** tiene `PARTITION BY RANGE`. Emularlo con una tabla por mes (`log_events_YYYYMM`) agregaría vistas, creación anticipada y borrado de tablas para un volumen que hoy es de cientos de líneas al día.
- Decisión: **una sola tabla** `log_events` con índices por `ts`, `(category, ts)`, `(severity, ts)` y `request_id`, y retención con **borrados acotados**: lotes de 1 000 filas por transacción (máx. 100 lotes por categoría y ejecución), siempre por rango de `ts` indexado. No hay `DELETE` masivo ni transacciones largas; el WAL se compacta con `wal_checkpoint`.
- Cuándo reconsiderarlo: si el servidor pasa a PostgreSQL o el volumen supera ~10 M de filas, `log_events` se migra a una tabla `PARTITION BY RANGE (ts)` mensual con creación anticipada de la partición siguiente y `DROP` de las vencidas. El esquema de columnas ya está pensado para eso (`ts` UTC ISO, sin FKs, sin updates). No se entrega SQL de Postgres sin poder probarlo.
- «Crear particiones futuras»: no aplica en SQLite; el mantenimiento registra su resultado igualmente.

## 4. Tablas (en `relay.db`, creadas con `CREATE TABLE IF NOT EXISTS`)

- `log_events(id, ts, category, severity, event, message, context, request_id, correlation_id, user_ref, status, duration_ms)` — JSON redactado en `context`; `user_ref` es un seudónimo (HMAC con una sal propia del servidor, nunca el id de la cuenta).
- `log_maintenance_runs` — cada ejecución: inicio, fin, disparador (programado/manual), `dry_run`, resultado (`OK`/`ERROR`/`SKIPPED`), filas por categoría, error, quién la pidió (seudónimo).
- `log_holds` — retenciones legales (rango de fechas, categoría opcional, motivo). Lo retenido no se borra.
- `log_lock` — candado de mantenimiento con caducidad (10 min): dos ejecuciones nunca se solapan, y uno que murió no bloquea para siempre.
- `log_guard` — interruptor interno para poder borrar seguridad/auditoría solo dentro de la transacción del mantenimiento.
- Políticas de retención y la sal: `server_settings` (`logs.retention`, `logs.salt`, `logs.next_run`).

Triggers: `log_events` **no se puede actualizar** (solo escritura) y las líneas `SECURITY` y `AUDIT` **no se pueden borrar** salvo que el mantenimiento (o la purga autorizada de auditoría) suba el interruptor dentro de su propia transacción. Protege contra código defectuoso; no contra quien tenga el archivo de la base de datos.

## 5. Seguridad y privacidad de lo que se escribe

- **Redacción automática** (`redact`, `sanitizeText`): claves como password/token/authorization/cookie/api key/secret/session/otp/cvv/card/clabe → `[oculto]`; tokens de Siena (`sst_`, `sdk_`, `sws_`…), claves `sk-…`, JWT, `Bearer …` y cadenas hexadecimales largas → `[secreto]`; números de tarjeta válidos (Luhn) → `****1234`; correos → `j***@dominio`.
- **Log injection:** saltos de línea y caracteres de control se reemplazan por espacios; mensajes ≤ 400 caracteres, contexto ≤ 4 KB, profundidad ≤ 4.
- **Logs estructurados** (JSON en stdout para WARN en adelante, además de la tabla), **Request ID** y **Correlation ID** (cabecera `x-request-id` aceptada si es válida, si no se genera; se devuelve en la respuesta).
- Los prompts y respuestas del agente **no se guardan**: solo ruta, estado, latencia, modelo y tokens.
- Los registros solo los lee un administrador. Un usuario normal no puede leer ninguna línea ni siquiera las suyas; no hay endpoint por usuario. Las respuestas 500 siguen siendo genéricas.
- Los errores que envía la app (PWA) se aceptan solo con sesión, con límite de frecuencia, tamaño acotado y redacción.

## 6. Mantenimiento automático

- `runMaintenance({dryRun, trigger})`: por categoría con retención, borra lo vencido en lotes, salta lo retenido por *legal hold*, nunca toca `AUDIT`. Idempotente: una segunda ejecución no encuentra nada.
- Programado: cada 6 h desde `main.ts` (y 2 min después de arrancar). Manual: solo administradores, por la app (Registros → «Simular» / «Ejecutar») o `POST /api/auth/v1/logs/maintenance`. `dryRun` es el valor por defecto.
- Fallos: cada lote es su propia transacción; si falla uno, lo anterior ya quedó confirmado, el interruptor vuelve a cerrarse, la ejecución queda registrada como `ERROR` y la siguiente reintenta. Un fallo del mantenimiento **nunca** borra de más.
- Pérdida de logs: si la base está ocupada o falla, la línea espera en un búfer en memoria (500 máx.) y se escribe con la siguiente; WARN en adelante también salen por stdout (copia en los logs de Docker).
- Si en el futuro hace falta un cron externo: bastaría `curl -X POST …/logs/maintenance` con una sesión de administrador; hoy no es necesario.

## 7. Auditoría crítica

- Vence a los **365 días** (OPS-006), igual que el aviso de privacidad; no se acorta ni se alarga: para conservar un periodo concreto usa una retención legal (*legal hold*). Estadísticas: `auditExpiringSoon` cuenta lo que vence en 30 días, para exportarlo antes si quieres una copia. Exportable por páginas (`GET /logs/export?category=AUDIT&after=<id>`: repite con `nextAfter` mientras `hasMore` sea true). Los cambios privilegiados llevan actor, objetivo (seudónimos) y un diff mínimo en el contexto. `POST /logs/audit-purge` (administrador, confirmación escrita `ELIMINAR AUDITORÍA`) sigue disponible para adelantar una purga de líneas ya vencidas; toda expiración o purga queda en la auditoría y respeta *legal holds*.

## 8. Operación y recuperación

- Ver y filtrar: Administración → **Registros**. «Copiar errores recientes» genera un resumen redactado listo para pegar al revisar un fallo.
- Respaldos: `backup.sh` ya copia `relay.db` completo, incluidos los logs; los logs no son necesarios para restaurar Siena. Al restaurar, el mantenimiento los vuelve a ajustar a la retención.
- Si el mantenimiento se queda «en curso» tras un reinicio, el candado caduca solo a los 10 min.
- Migración / rollback: las tablas son nuevas (`IF NOT EXISTS`) y no modifican ninguna tabla existente; revertir = no usar el módulo (`DROP TABLE log_*` es seguro: nada depende de ellas).

## 9. API (solo administradores, salvo `client-log`)

| Ruta | Para qué |
|---|---|
| `GET /api/auth/v1/logs?category=&severity=&q=&since=&request=&before=&limit=` | leer y filtrar |
| `GET /logs/stats` | conteos, tamaño aproximado, retención, retenciones legales, última y próxima limpieza |
| `GET /logs/runs` | historial del mantenimiento |
| `POST /logs/maintenance {dryRun}` | limpieza manual (simulada por defecto) |
| `PUT /logs/retention {category, days}` | cambiar la retención (no aplica a `AUDIT`) |
| `POST /logs/holds`, `DELETE /logs/holds/:id` | retenciones legales |
| `GET /logs/export?category=&after=` | exportar (p. ej. auditoría) |
| `POST /logs/audit-purge` | eliminación autorizada de auditoría (>365 días, confirmación escrita) |
| `POST /api/auth/v1/client-log` | errores de la app; cualquier sesión, 30 por 10 min, redactado |

## 10. Pruebas

`apps/relay/test/logs.test.ts` (20 pruebas): redacción y log injection, seudónimos, inmutabilidad, búfer ante fallos de escritura, retención por categoría, simulación vs. ejecución, idempotencia, retenciones legales, protección de seguridad/auditoría, candado de concurrencia, fallo a mitad de la limpieza sin pérdida ni guardia abierta, lotes grandes, purga de auditoría, reabrir la base (migración/recuperación), Request ID, error inesperado con causa redactada y respuesta genérica, acceso solo de administradores (aislamiento), reportes de la app con límite. E2E del navegador: `apps/mobile/e2e/logs.mjs` (necesita el stack con `SIENA_E2E_ADMIN_PASSWORD`).

## 11. Pendientes conocidos

- La tabla legada `audit` no se rota (es pequeña y otras funciones la leen).
- Particionamiento de PostgreSQL: diseñado, no implementado (§3).
- Alertas push/correo por errores graves: no incluidas.


## 2026-10-09 — Diagnóstico de disponibilidad Agent

Las solicitudes Agent conservan los logs AI_AGENT existentes y x-request-id. El cliente
retiene status/error code y un Request ID validado, y reutiliza diag + reportClientError
para fallos manejados (incluidos 404 del proxy) en PWA; native conserva el diagnóstico
de consola existente. Solo se registra módulo/acción conocidos, status/código y
referencia segura: sin host, parámetros, cuerpos, identificadores financieros ni secrets.
Los fallos al enviar client-log no se vuelven a reportar (sin recursión); se conservan
el best-effort, deduplicación y límites del reporter actual. La UI usa mensajes españoles
sin HTTP crudo, distingue sesión/permisos/deshabilitación/caída y ofrece reintento
sin ejecutar IA. Administración → Registros permite correlacionar el Request ID.
