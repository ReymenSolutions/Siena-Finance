# Auditoría de ciberseguridad: controles inspeccionados y evidencia pendiente

Base de código: `cc818b0`. Fecha: 2026-10-18, America/Mexico_City. Este documento no certifica seguridad, cumplimiento OWASP ni resistencia frente a un atacante.

## Bloqueo del flujo formal de seguridad

La solicitud de auditoría profunda corresponde al skill `codex-security:deep-security-scan`. **El servidor/herramienta formal del scan multipasado no está disponible en este entorno. El flujo está BLOCKED: no se inició ni se sustituyó por un escaneo alternativo.** No hay resultados de pentest, análisis formal source-to-sink ni evaluación exhaustiva de vulnerabilidades.

Lo realizado aquí es revisión documental del modelo de confianza, contratos, controles de permisos y pruebas funcionales existentes. Se registran defectos funcionales de configuración y gobierno respaldados por lectura y dos fixtures locales del producto. No se ejecutó explotación, fuerza bruta, escaneo de puertos, carga agresiva, acceso a secretos ni tráfico contra producción.

OWASP ASVS / Top 10 / API Top 10 sirven como **índice de controles pendientes**, no como sello de conformidad. El análisis formal de inyección, SSRF, cadenas de ataque, supply chain e imágenes queda bloqueado o no ejecutado según la matriz siguiente.

## Modelo de confianza real

- La app Expo/PWA utiliza dominio y SQLite local. El relay es Node HTTP con SQLite `node:sqlite`; el PostgreSQL de `infra/postgres` no constituye el backend desplegado por Compose.
- Hay dos roles de servidor: ADMIN y MEMBER (`apps/relay/src/store.ts:480`). OWNER/EDITOR/VIEWER pertenecen al dominio/workspaces (`packages/domain/src/identity/scopes.ts`). Los permisos no se deducen de la visibilidad de botones.
- El servidor decide el propietario de datos personales a partir del dispositivo/sesión (`app.ts:1627`), nunca de un `userId` del payload. Las consultas incluyen `user_id` (`store.ts:1390`, `:1450`). Un workspaceId personal puede diferir entre dispositivos; no se recomienda filtrar por ese alias.
- Las filas personales y evidencia del agente se cifran con **una clave del servidor**, AES-256-GCM (`app.ts:475`, `accounts.ts:155`); no son E2E frente al operador que controla VPS y `.env` (ADR 0003).
- Los workspaces compartidos usan sobres E2E; el relay autoriza membresía y versión, sin conocer la clave del sobre. Un dispositivo invitado no puede acceder a los endpoints personales (`app.ts:947`).
- ADMIN controla identidades, recuperación, cuotas, configuración del producto y registros. Esto no crea una ruta de lectura directa de finanzas ajenas, pero sí un poder de recuperación que debe documentarse (AUTH-004).

## Inventario de superficies y autenticación

Las rutas siguientes se registran en `apps/relay/src/app.ts`; el inventario detallado de pantallas/acciones está en 01. El prefijo se concatena con cada sufijo, sin implicar wildcard público.

| Prefijo / familia | Métodos y sufijos reales | Control efectivo |
| --- | --- | --- |
| `/api/auth/v1` acceso público | POST `login`, `devices/login`, `password/forgot`, `password/reset/check`, `password/reset`, `access-requests`, `join/check`, `signup`, `signup/verify`, `invites/check`, `invites/accept`, `passkeys/login/options`, `passkeys/login/verify`; GET `signup-status` | CSRF en flujos browser cuando corresponde, schemas, límites y tokens; login no acepta rol arbitrario |
| Auth check | GET `check`; GET `me` especial sin cuentas | Check usado por nginx auth_request; sin acceso a finanzas. `/check` omite CSRF intencionadamente para subrequest de solo autenticación (`app.ts:914`) |
| Auth cuenta propia | GET `me`, `sessions`, `events`; POST `logout`, `erase`, `sessions/current/rotate`, `account/password`, `account/2fa/setup`, `enable`, `disable`, `account/tour-done`, `account/redeem`, `client-log`, `feedback`; PATCH `account`; DELETE `sessions/:id` | Sesión/cookie o Device; ownership y validaciones; erase exige literal `ELIMINAR` |
| Auth passkeys propias | GET `passkeys`; POST `passkeys/register/options`, `passkeys/register/verify`; DELETE `passkeys/:id` | Cuenta propia; contraseña para options; challenge ligado a cuenta; borrado con user_id |
| Auth billing propio | GET `billing`; POST `billing/checkout`, `billing/portal` | Cuenta actual; proveedor crea checkout, cliente no concede plan |
| Auth users ADMIN | GET `users`; POST `users/invites`, `users/invites/cancel`, `users/requests/approve-all`, `users/requests/:id/(approve|reject)`, `users/:id/reset-link`; PATCH/DELETE `users/:id`; GET `users/:id/subscriptions` | Gate ADMIN `app.ts:1293`; Zod; último admin/self; revisar atomicidad AUTH-001 |
| Auth configuración ADMIN | GET/PUT `settings/signup`, `settings/mail`; PUT `settings/shortcut`, `settings/ai`, `settings/ai-pause`; GET `settings/ai-stats`, `server-status`; POST `settings/ai-test` | Gate ADMIN; no editor general de API keys; prueba IA puede consumir llamada explícita |
| Auth comercial ADMIN | GET/POST `promo-codes`, DELETE `promo-codes/:code`; GET/POST `group-invites`, DELETE `group-invites/:token`; GET `billing/sales` | Gate ADMIN; validación de fechas/cupos/precios/códigos según contrato |
| Auth feedback ADMIN | GET `feedback`, GET `feedback/:id/image`, PATCH/DELETE `feedback/:id` | Contenido enviado voluntariamente, ADMIN; capturas no equivalen a acceso general al ledger |
| Auth logs ADMIN | GET `logs`, `logs/stats`, `logs/runs`, `logs/export`; POST `logs/maintenance`, `logs/holds`, `logs/audit-purge`; PUT `logs/retention`; DELETE `logs/holds/:id` | Gate ADMIN; límites, dry-run por defecto, holds y literal de confirmación para purga |
| Webhooks billing | POST `billing/webhook`, `billing/mercadopago/webhook` | Fuera de sesión/CSRF, **firma propia** sobre payload/identificadores, tamaño acotado e idempotencia |
| `/api/shortcuts/v1` | POST `devices`, `transactions`, `integrations`, `integrations/:id/token`, `integrations/:id/test`, `inbox/ack`; GET `health`, `inbox`, `integrations/:id`; PATCH/DELETE `integrations/:id`; PUT `devices/push-token` | `devices` pairing code opcional; solo transactions acepta Bearer Shortcut; resto Device/cookie owner |
| `/api/data/v1` | GET `status`, `rows`; POST `rows`, `verify` | Usuario personal de sesión, allowlist tablas/capabilities, schemas, tamaños, transacción y cursor |
| `/api/sync/v1` | POST `join`, `spaces`, `spaces/:id/invites`; GET `spaces/:id/members`; PATCH/DELETE `spaces/:id/members/:deviceId`; GET/PUT `vault`, `spaces/:id/vault`; GET `vault/history`, `vault/history/:version` y equivalentes shared | Join token de un uso; membresía; creador administra; VIEWER no escribe; CAS de versión |
| `/api/market/v1` | GET `health`, `quotes`, `chart`, `search`, `fx` | Health público; datos requieren auth, símbolos allowlist y proveedor configurado |
| `/api/ai/v1` | GET `health`, `usage`; POST `parse`, `receipt`, `ask`, `statement` | Health público; resto auth, disponibilidad, consentimiento, cuotas y schemas; no endpoint shell |
| `/api/agent/v1` | POST `research/{preview,analyze,history}`, `portfolio/{preview,analyze,history,proposals}`, `thesis/{read,review,decision,associate,commit}`, `thematic/{preview,analyze}`, `opportunities/{preview,screen,analyze,enrich,history,handoff}` | Auth personal, global flag y módulo; input validado, owner+asset+account selection. Thesis off aún 404 (AUTH-003) |
| Agent chat/monitoring/advanced | POST `chat/{open,list,read,delete,cancel,prepare,confirm,turn}`, `monitoring/{rules,commit,check,history,event,action,preferences,explain}`, `advanced/{run,history,read,models,explain,link,daily}` | Mismo gate; acciones confirmadas/versionadas; permisos de herramientas y costos se detallan en 05 |
| Agent propuestas | GET `proposals`; POST `proposals/:id/decision` | Owner del repositorio; aceptar propuesta no ejecuta orden de broker |

## Controles de identidad inspeccionados

| Control | Implementación observada | Evidencia / límite |
| --- | --- | --- |
| Password hashing | scrypt N=131072/r=8/p=1, salt aleatorio 16 bytes, comparación constante, NFC | `web-auth.ts:13`; test security:72. No benchmarking ni cracking |
| Política y contraseñas filtradas | 12–256 caracteres, bloqueo patrones/contexto; HIBP k-anonymity, timeout 4 s y fail-open de ese control opcional | `accounts.ts:20`, `:57`; no se envió contraseña real |
| Cookie web | `__Host-`, HttpOnly, Secure según config, Path=/, SameSite=Strict; token aleatorio 256 bits hasheado en BD | `web-auth.ts:67`; `security.ts:6`; test security:83 |
| Sesión / revocación | Idle 7 días, máximo 30; rotación diaria y gracia 60 s; app idle 180 días; disabled/revoked rechaza | `app.ts:136`, `:530`; pruebas security:115/137/262 |
| CSRF | Header `x-siena-request:1`, Sec-Fetch-Site y Origin; token Device no usa cookie | `app.ts:503`; combinación con SameSite; no se detectó una ausencia general de CSRF |
| Login abuse | Límite IP, global y por cuenta, backoff hasta 24 h; máximo 4 verificaciones scrypt concurrentes en Accounts | `app.ts:736`; `account-routes.ts:145`; limits en memoria, no garantía multiproceso |
| Enumeración | Login/reset respuesta genérica, DUMMY_HASH para inválidos; signup con correo tiene respuesta opaca | `account-routes.ts:180`, `:265`; no ensayo de timing estadístico |
| TOTP | Semilla AES-GCM, step anterior/current/siguiente, rechazo replay, recovery codes hasheados; password y código para activar/desactivar | `accounts.ts:128`; `account-routes.ts:209`, `:524`; MFA opcional, no obligatoria para ADMIN |
| Passkey | RP/Origin configurados, challenge una vez/5min/máximo10000, UV requerida, counter y userHandle vinculados, password al registrar | `app.ts:483`, `:798`, `:1122`; happy path físico no probado |
| Recovery | Tokens 256 bits en hash, un uso, expiran, nueva solicitud invalida previa; sesiones revocadas; MFA se conserva | `account-routes.ts:264`, `:293`; `store.ts:1250`; ADMIN recibe enlaces24h |
| Ownership | Consultas parametrizadas con owner; ajeno/inexistente no revela recurso; dispositivos shared restringidos | `app.ts:580`, `:947`, `:1589`, `:1627`; Agent valida scope propio |

No se propone cambiar estos mecanismos por un cliente HTTP, proveedor de identidad o servicio duplicado. La cobertura existente no demuestra ausencia de vulnerabilidades en rutas no enumeradas por cada test; por ejemplo `security.test.ts:177` prueba una lista finita pese al título «every private endpoint».

## Payloads, uploads, pagos y perímetro

- `readJson` impone tamaño durante lectura, media type y parseo; cada ruta valida con schemas (`app.ts:321`). Sync limita 2000 filas, 12 MiB por request y 64 KiB por fila; tablas y capacidades allowlist; ownership no se toma de campos extra. Campos no estrictos filtrados por Zod no implican por sí solos mass assignment.
- Imágenes de feedback se reciben como base64 JPEG/PNG, con límite, regex y magic bytes (`app.ts:234`, `:255`, `:1229`); recibos/documentos AI tienen límites dedicados. No hay endpoint genérico de subida a un path proporcionado por usuario localizado. Magic bytes no equivalen a análisis completo de imagen malformada; ese ensayo no se ejecutó.
- Stripe valida HMAC reciente sobre body original, toma precio/customer server-side y reclama event ID antes de aplicar; libera el claim ante error. Mercado Pago valida firma, hace match URL/body y consulta el pago al API del proveedor, moneda/importe/reference y claim antes de conceder días (`payments.ts`; `mp-payments.ts:146`, `:224`).
- Mercado Pago no aplica ventana temporal por diseño (`mercadopago.ts:24`); **no se reporta replay financiero automático** solo por ello: la relectura del estado y el claim de payment ID son controles equivalentes. Se recomienda evaluar costo de replays válidos en staging, sin solicitudes agresivas.
- Atajos requieren token scope mínimo, revocación/rotación, eventId idempotente. Cuando falta eventId, el relay genera uno; la deduplicación secundaria está en `packages/domain/src/imports/service.ts:55` y `:128`. Por tanto no se afirma que todo reenvío sin eventId duplique contabilidad sin revisar ese control. El relay no integra de forma oficial con el historial bancario de Apple Wallet; recibe lo que envía Atajos.
- nginx allowlista familias `/api/…`, usa límites/timeouts, desactiva buffering para Agent SSE y no comprime API (`deploy/siena/nginx.conf`). CSP restringe scripts a self, sin inline/eval JS; wasm y estilos tienen excepciones explícitas (`security-headers.conf`). No se ejecutó bypass XSS/CSP.
- HTTPS y límites por IP confían en headers del proxy (`app.ts:610`, `relay-proxy.conf`). Compose no publica el relay y publica web en localhost; el proxy externo debe **sobrescribir** esos headers. No se certifica el VPS solo por ver ese comentario/configuración.

## Hallazgos y límites de confianza

### AUTH-002 — Cifrado de filas personales no es fail-closed en toda producción

- **Tipo:** defecto de control/configuración confirmado en código y handler; **P1 condicionado a despliegue sin clave**. No se comprobó exposición de datos ni ausencia de clave en el VPS.
- **Esperado:** la excepción de texto plano de desarrollo de ADR 0003 no debe estar permitida en producción con persistencia personal.
- **Observado:** `main.ts:92` solo aborta por clave ausente cuando `NODE_ENV=production` **y** `SIENA_AGENT_ENABLED=1`. Con Agent apagado sigue con warning (`:96`). `app.ts:475` usa `p.<JSON>` cuando la key es null, para todas las filas sync, independientemente de NODE_ENV. El flujo `/api/data/v1/rows` aplica `sealRow` (`:1682`).
- **Evidencia local:** `/tmp/siena-auth-handler-review.log`: upload sintético status200, `stored p.prefix:true`, `encrypted v1.prefix:false`. Se invocó factory handler con clave null y SQLite en memoria; no se ejecutó el entrypoint de producción. El permiso de ese entrypoint con Agent off se determina por la condición leída, no por un despliegue real.
- **Protecciones equivalentes revisadas:** Agent producción sí falla sin key; Compose hardening y volumen privado reducen exposición; no hacen que `p.` sea cifrado. E2E shared no protege filas personales. Una key válida sí habilita AES-GCM; no se reporta AES roto.
- **Impacto / probabilidad:** si se despliega personal-sync en producción sin key y Agent off, copia de BD/backups puede contener finanzas en claro. Probabilidad depende de operación; sin evidencia del VPS no se asigna incidente ocurrido.
- **Corrección propuesta:** exigir key para persistencia personal en producción aun con Agent off; preservar compatibilidad de lectura y plan de recifrado validado para filas `p.` existentes, **sin rotar ni perder la clave actual**. No crear migración ni modificar configuración durante auditoría.
- **Aceptación:** entrypoint producción sin key, Agent0/1 → no inicia escritura; con key válida → filas `v1.`, backups restaurables; fixtures desarrollo explícitos y legacy controlados.

### AUTH-004 — Poder de recuperación ADMIN y promesas absolutas de privacidad

- **Tipo:** límite de confianza y deuda de gobierno/documentación, **P2**; no escalamiento horizontal demostrado.
- **Esperado:** informar que el aislamiento impide lectura directa entre cuentas, pero que recuperación privilegiada y operador del servidor son poderes diferentes.
- **Observado:** `adminResetLink` devuelve token válido incluso con envío por correo (`account-routes.ts:710`–`:727`). Un ADMIN puede restablecer la contraseña de cuenta sin MFA y entrar posteriormente como esa cuenta. La UI `apps/mobile/src/app/admin.tsx:169` y correos de invitación (`account-routes.ts:336`, `:346`) afirman de forma absoluta que quien administra no ve las finanzas. `docs/security.md` y ADR0003 describen mejor la confianza del operador; no explicitan ese poder de recuperación en la frase UI.
- **Protecciones equivalentes:** ADMIN requerido; token aleatorio, expiración, un uso, avisos y revocación de sesiones; reset no borra TOTP, por lo que MFA activa frena ese camino. No se envió un correo real ni se realizó takeover en producción.
- **Impacto / probabilidad:** usuarios pueden interpretar una garantía criptográfica inexistente. ADMIN comprometido/hostil tiene poder de recuperación en cuentas sin MFA. La recuperación manual puede ser una capacidad de producto deliberada; no se elimina sin decidir cómo se atienden servidores sin correo.
- **Propuesta:** documentar autoridad operativa explícita, revisar copy, evaluar step-up/reauth y MFA obligatoria para privilegios, limitar exposición de reset token si correo está disponible y registrar actor+target. Decisión de producto/jurídica requerida.
- **Aceptación:** matriz de recuperación/MFA y avisos reproducida en staging; UI/política refleja poderes efectivos, conservando recuperación legítima.

AUTH-001 (atomicidad de cambios admin) y AUTH-003 (disponibilidad Thesis) se documentan una sola vez como defectos funcionales en 02; no se cuentan aquí como dos vulnerabilidades adicionales. Auditoría actor/target y retención se consolidan en 07.

### DEP-001 — Cinco advisories en el grafo de dependencias de producción

- **Tipo:** riesgo SCA confirmado por registro y lockfile; **P1 de proyecto para triage/remediación**, no prueba de explotación de Siena. Un advisory critical no se convierte automáticamente en P0 de esta aplicación.
- **Ejecución real:** el auditor coordinador ejecutó `pnpm audit --prod --json`. Artefacto `/tmp/siena-audit-dependencies.json`, leído durante esta revisión: 671 dependencias en el grafo, 1 advisory critical, 3 high, 1 moderate. La respuesta del registro es evidencia de versiones señaladas, no de alcance explotable ni de una intrusión.

| Paquete / versión lockfile | Severidad del advisory | Identificador / comportamiento reportado | Cadena presente / superficie a confirmar | Corrección indicada por registro |
| --- | --- | --- | --- | --- |
| `decode-uri-component@0.2.2`, `pnpm-lock.yaml:2085` | moderate | [GHSA-vcc3-ghjq-m6fr](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr), DoS al decodificar entrada percent-encoded malformada | mobile → expo-router → query-string; ruta potencial de runtime, accesibilidad desde input remoto aún no demostrada | `>=0.5.0`; validar compatibilidad con Expo/router |
| `node-forge@1.4.0`, `pnpm-lock.yaml:3243` | high | [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv), aceptación de firma RSA PKCS#1 v1.5 con DigestAlgorithm anidado extra | mobile → expo → @expo/cli; herramienta/build, no equivale al verificador WebAuthn del relay | Sin versión parcheada indicada (`<0.0.0` en advisory); seguimiento upstream |
| `braces@3.0.3`, `pnpm-lock.yaml:1903` | high | [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm), agotamiento de stack por patrones anidados | Expo CLI → metro-file-map → micromatch; build/entorno de desarrollo | Sin versión parcheada indicada; mitigación/actualización upstream pendiente |
| `source-map-js@1.2.1`, `pnpm-lock.yaml:3694` | high | [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), DoS de event loop por offsets de source maps indexados | Expo → metro-config → postcss; pipeline de compilación | `>=1.2.2`; probar export/bundles |
| `shell-quote@1.10.0`, `pnpm-lock.yaml:3671` | critical | [GHSA-pqg4-j6r4-53mv](https://github.com/advisories/GHSA-pqg4-j6r4-53mv), inyección en `quote()` con terminador de línea tras token comment | react-native → react-devtools-core; confirmar si se ejecuta con input atacante en build/devtools; no inferir shell endpoint público | `>=1.11.0`; probar herramientas y builds |

- **Esperado:** ninguna dependencia señalada sin triage documentado, mitigación o excepción justificada y con vencimiento; lockfile/build reproducible y semántica de app conservados.
- **Protecciones equivalentes revisadas:** lockfile y `--frozen-lockfile` reducen drift, pero fijan también versiones vulnerables; CSP/no shell API no sustituyen triage de build/devtools. Que `pnpm audit --prod` incluya Expo CLI no convierte toda esa cadena en runtime del relay.
- **Impacto / probabilidad:** distintos según ruta runtime, build y devtools. No se ejecutaron payloads de explotación y el scan formal profundo continúa bloqueado. No se atribuye acceso a finanzas ni RCE en producción sin prueba de la cadena.
- **Propuesta:** triage por paquete/alcance, actualizar vía versiones compatibles del árbol Expo/RN y fixes transitivos cuando proceda, aislar CI y entradas no confiables, excepciones explícitas donde no haya parche. No aplicar `audit fix --force`, no cambiar dependencias durante esta auditoría.
- **Aceptación:** nuevo SCA sin esos advisories o excepciones justificadas; lint/typecheck/tests, relay build, export web/iOS y E2E clave pasan con el lockfile actualizado; documentar superficie efectiva. La corrección se realiza en trabajo posterior aprobado.

## Cobertura y trabajo que permanece pendiente

| Área / referencia | Evidencia disponible | Estado de esta revisión |
| --- | --- | --- |
| Auth/session/CSRF/ownership | Implementación, pruebas security/accounts/account-data/sync | Revisado documentalmente; ejecución de suites según 09; no pentest |
| QA atomicidad y disponibilidad | Reproducciones locales AUTH-001/003 | FAIL contra comportamiento esperado; sin red |
| Producción sin key | Condición main + fixture handler AUTH-002 | Control incompleto confirmado; VPS no verificable |
| ADMIN vs finanzas / recovery | Gates, consultas owner, función reset y copy | Límite de confianza documentado; no prueba de takeover real |
| SQL injection / XSS / SSRF / traversal / command injection | Validadores/consultas/CSP localizados; ausencia de scan formal | BLOCKED para scan profundo; no conclusión de invulnerabilidad |
| Dependencias vulnerables / SBOM | `pnpm audit --prod --json` real, 5 advisories; manifiestos/lockfile; DEP-001 | SCA ejecutado; triage de explotabilidad y SBOM completo pendientes; scan formal no realizado |
| Historial completo Git de secretos | No se imprimieron ni inspeccionaron valores secretos | NOT RUN; requiere proceso redactado que no exponga hallazgos |
| Imágenes Docker / CVEs / firmas / provenance | Dockerfiles y Compose; etiquetas no equivalen a digest escaneado | NOT RUN; ver 11 readiness y 06 operación |
| TLS/DNS/firewall/SSH/puertos del VPS | Solo plantillas del repositorio y reportes históricos de usuario | BLOCKED: sin acceso operativo verificado en esta auditoría |
| Rate-limit distribuidos y memoria | Limiter de proceso, nginx y límites | NOT RUN capacidad; no ataque/carga realizada |
| Chrome virtual authenticator / iOS hardware | Tests y E2E existentes | NOT RUN por esta revisión; no certificación Apple |
| Pagos y webhooks live | Tests con mocks de proveedores | BLOCKED para live; no transacciones reales autorizadas |
| Escaneo formal multipasado | Skill requerido, servidor ausente | BLOCKED, sin sustitución |

## Siguiente validación segura

1. Conservar y revisar los resultados automatizados locales de 09; no confundirlos con ensayo adversarial.
2. Revisar AUTH-002 en un contenedor de staging sin datos reales; verificar fail-closed y recuperación con key existente respaldada fuera del servidor.
3. Aplicar después de aprobación remediaciones funcionales de 02; añadir pruebas negativas combinadas y actor/target.
4. Habilitar el servidor del skill formal y ejecutar su flujo en un entorno preparado, sin reemplazarlo por un escáner improvisado.
5. En staging sintético, cubrir BOLA/BFLA de cada familia, CSRF cross-origin, passkey UV/RP/replay, MFA recovery, sesión expirada, revocación concurrente, payloads malformados, uploads y webhook replay. Registrar expected/observed por caso.
6. Verificar operativamente proxy y headers confiables, `.env`/key y copias, permisos/secretos, imagen exacta, CVEs y políticas de acceso. No declarar cumplimiento normativo sin revisión jurídica.


## Evidencia de ejecución consolidada

El registro09 contiene cada assertion de suites existentes, su rol de fixture y último resultado. En890casos consolidados hay887PASS/3FAIL; los3 son timeouts5000ms todavía no cerrados en cuota/Stripe/lockout. No declarar segura una ruta por lectura ni afirmar pnpmcheckverde. Los tres defectos AUTH fueron reproducidos en fixtures separados como se describe arriba; la clave/configuración del VPS y la recuperación real siguen sin inspección. SCA se ejecutó de verdad contra el registro; el scan profundo formal no se ejecutó.
