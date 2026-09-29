# Seguridad de Siena

> Simple para el usuario, estricta por dentro. Este documento describe cómo se protege Siena y qué hacer si algo sale mal. Se actualiza con cada cambio de seguridad.

## 1. Modelo de amenazas

### Arquitectura real (lo que hay que proteger)

Desde ADR 0003, **el servidor es la fuente de verdad de los datos de cada cuenta**: guarda las filas de su espacio personal, cifradas en reposo con la clave del servidor (`SIENA_SECRET_KEY`, AES-256-GCM). Cada dispositivo conserva una copia que funciona sin conexión (SQLite en iPhone; en la web, SQLite en memoria guardado en IndexedDB) y se sincroniza por fila. Los espacios compartidos siguen como sobres cifrados de extremo a extremo (ADR 0002). Contiene:

| Componente | Qué guarda | Quién accede |
| --- | --- | --- |
| `siena-web` (nginx) | Solo el código de la app web (sin datos) | Quien inicie sesión |
| `siena-relay` (Node) | Dispositivos y sesiones (hash), integraciones de Atajos (token en hash), buzón de compras pendientes (≤30 días), filas del espacio personal de cada cuenta (cifradas con la clave del servidor), llaves de acceso (solo la llave pública), sobres cifrados de espacios compartidos (el servidor no tiene la llave), auditoría sin datos financieros | Dispositivos emparejados, sesiones web, tokens de Atajos (solo `POST` de compras) |
| Proveedores externos | Anthropic (IA, opcional), Finnhub/Yahoo Finance/Stooq/Frankfurter (precios) | Solo el relay, con claves del servidor |

`infra/postgres` es el esquema preparado para un futuro servidor multiusuario; **no se despliega hoy**.

### Activos

| Activo | Dónde vive | Impacto si se filtra |
| --- | --- | --- |
| Información financiera | Servidor (cifrada con `SIENA_SECRET_KEY`) y copia en cada dispositivo | Alto (privacidad) |
| `SIENA_SECRET_KEY` | `.env` del VPS, solo en el relay | Crítico: descifra los datos de todas las cuentas y los TOTP |
| Llaves de sincronización / secretos de espacios | Llavero del dispositivo | Alto: descifran los sobres |
| Sesiones web y credenciales de dispositivo | Cookie HttpOnly / llavero; hash en el servidor | Alto: acceso a IA, sync, buzón |
| Tokens de Atajos | Atajo del iPhone; hash en el servidor | Medio: solo pueden **crear** compras |
| Contraseña web y código de emparejamiento | `.env` del VPS (contraseña solo como hash scrypt) | Alto |
| Claves de proveedores (Anthropic, Finnhub) | `.env` del VPS, solo en el contenedor relay | Medio: costo / abuso |
| Base del relay y sus respaldos | Volumen Docker / respaldos cifrados con `age` | Medio: metadatos + sobres cifrados |
| Configuración del VPS | VPS | Crítico |

### Superficies de ataque y amenazas principales

| Superficie | Amenaza realista | Mitigación |
| --- | --- | --- |
| Login web | Fuerza bruta, bots que encuentran el dominio | Contraseña verificada con scrypt; límite por IP y global con bloqueo temporal; mensaje único «Credenciales incorrectas»; auditoría y alerta |
| Sesión web | Robo de cookie por XSS, fijación de sesión, reutilización | Cookie `__Host-` HttpOnly + Secure + SameSite=Strict; token nuevo en cada login; rotación diaria; expira por inactividad (7 días) y absoluta (30 días); cierre de sesión y cierre remoto |
| API del relay | Llamadas directas sin la app, IDOR (cambiar ids), CSRF, payloads maliciosos | Autenticación en cada ruta; recursos filtrados por dispositivo/miembro en la consulta; cabecera `X-Siena-Request` + Origin para cookies; Zod en cada body; límites de tamaño; errores genéricos |
| Endpoint de Atajos | Token filtrado, replay, spam | Token de 256 bits con prefijo, solo su hash; permiso único «crear compra»; revocar/regenerar; límites por minuto y día; `eventId` idempotente recordado 400 días |
| Espacios compartidos | Invitación reenviada, miembro que se vuelve hostil | Código de un solo uso, 7 días, solo hash; credencial limitada a ese espacio; permisos por persona aplicados por el servidor; quitar miembro revoca al instante |
| Frontend | XSS por textos del usuario | React/React Native escapan por defecto; sin `innerHTML`; el PDF escapa todo; CSP sin `unsafe-eval` ni scripts en línea |
| VPS / reverse proxy | Puertos expuestos, SSH débil, HTTP plano | Solo 80/443 públicos; SSH con llave; relay sin puertos publicados; HTTPS obligatorio con HSTS |
| Contenedores | Secretos en imágenes, escalada | `.dockerignore` excluye todos los `.env`; cada contenedor recibe solo sus variables; usuario no root; sistema de archivos de solo lectura; `no-new-privileges` |
| Dependencias | Paquete vulnerable o malicioso | `pnpm audit` revisado; lockfile congelado en builds; pocas dependencias conocidas |
| Respaldos | Robo del respaldo, respaldo que no restaura | Cifrado con `age` (la llave privada vive fuera del VPS), retención, verificación de restauración |

### Riesgos priorizados

1. **Crítico:** acceso web sin sesiones reales (Basic Auth) y credencial del dispositivo web legible desde JavaScript → reemplazado por login con sesiones en cookie HttpOnly.
2. **Crítico:** el contenedor web recibía todo el `.env` (incluida la clave de Anthropic) → cada servicio recibe solo sus variables.
3. **Alto:** sin Content-Security-Policy ni HSTS; credenciales de dispositivo sin expiración; notificaciones con montos; replay de Atajos después de 30 días.
4. **Medio:** alertas de seguridad, lista de sesiones activas, borrado completo de datos, respaldos verificados.

## 2. Autenticación

| Quién | Credencial | Dónde vive | Caducidad |
| --- | --- | --- | --- |
| Navegador (PWA) | Sesión `__Host-siena_session` (256 bits, prefijo `sws_`) | Cookie `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`; en el servidor solo su hash SHA-256 | 7 días sin uso, 30 días como máximo; token nuevo cada 24 h (el anterior vale 60 s más) |
| Teléfono (inicia sesión con la cuenta) | Secreto de dispositivo (`sdk_`, 256 bits) | Llavero de iOS (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`); hash en el servidor | 180 días sin uso; se puede renovar o cerrar |
| Invitado a un espacio | Secreto de dispositivo limitado a ese espacio | Llavero / navegador; hash en el servidor | Hasta que lo quiten o salga |
| Atajo de iOS | Token `sst_` (256 bits) | Dentro del Atajo; hash en el servidor | Hasta revocarlo o regenerarlo |

- **Cuentas por persona.** Cada usuario inicia sesión con su correo y su contraseña; todo lo que el servidor guarda queda ligado a su cuenta: sus sesiones y teléfonos, su espacio personal cifrado (cada cuenta tiene el suyo), sus integraciones, sus alertas. En el navegador y en el teléfono, **cada cuenta abre su propia base de datos local y sus propias preferencias** (`siena-<cuenta>.db`, `siena-kv-<cuenta>`): dos personas en el mismo equipo no ven los datos de la otra. Un administrador invita, desactiva o elimina cuentas y genera enlaces de restablecimiento; la app no le da ninguna forma de ver las finanzas de otra cuenta. Aun así, las filas guardadas en el servidor se cifran con la clave del servidor, **no de extremo a extremo**: quien controle el VPS y su `.env` podría leerlas (ADR 0003).
- **Datos por cuenta en el servidor (`/api/data/v1`).** La cuenta sale siempre de la sesión autenticada, nunca de un id enviado por la app; las credenciales de invitados a espacios compartidos reciben 403. Cada fila se valida con Zod, con límites de cantidad y tamaño; el servidor solo acepta un cambio más reciente que el guardado.
- **Contraseñas.** Solo su hash **scrypt** (N=2¹⁷, r=8, p=1, sal de 16 bytes), con verificación en tiempo constante y como máximo 4 en paralelo (una ráfaga no agota la memoria). Política según NIST SP 800-63B: al menos 12 caracteres, hasta 256, se aceptan frases y cualquier carácter; se rechazan contraseñas comunes o que contengan el correo o el nombre, y (opcional, activado por defecto) las que aparecen en filtraciones conocidas vía Have I Been Pwned con **k-anonimato** (solo salen 5 caracteres del SHA-1). Sin reglas de composición ni caducidad forzada.
- **Sin enumeración de cuentas.** Correo inexistente, contraseña incorrecta, cuenta desactivada o bloqueada: la misma respuesta («Correo o contraseña incorrectos.») tras el mismo trabajo scrypt. «¿Olvidaste tu contraseña?» responde siempre lo mismo.
- **Bloqueo por cuenta con retroceso:** 5 fallos (contraseña o código) → 15 min, y el doble en cada bloqueo siguiente hasta 24 h; se avisa por correo al titular. Se suma al bloqueo por IP (5 fallos → 15 min) y al freno global (30 fallos/hora → un intento cada 5 s). nginx limita a 10 por minuto por IP el inicio de sesión, el de teléfonos, los enlaces de restablecimiento y las invitaciones.
- **Verificación en dos pasos (TOTP, RFC 6238)** opcional por persona, con cualquier app de autenticación: la semilla se guarda cifrada con AES-256-GCM (`SIENA_SECRET_KEY`), cada código sirve una sola vez (protección contra repetición) y se entregan 10 **códigos de recuperación** de un solo uso (solo su hash en el servidor). Activarla o desactivarla pide contraseña y código, y avisa por correo.
- **Restablecer contraseña:** enlace de un solo uso con token de 256 bits (solo su hash en el servidor) que vence en 30 minutos (24 h si lo genera un administrador); pedir otro invalida el anterior. Va en el fragmento de la URL (`#reset=…`), que no llega a los registros del servidor, y la página lo quita de la barra de direcciones al leerlo. Al restablecer o cambiar la contraseña se **cierran todas las demás sesiones y teléfonos** y se avisa por correo.
- **Invitaciones:** solo un administrador invita; enlace de un solo uso que vence en 7 días, ligado al correo invitado. No hay registro abierto.
- **Solicitar acceso:** desde el inicio de sesión, alguien sin cuenta deja nombre, correo y un mensaje; no crea ninguna cuenta ni sesión. Cada administrador recibe una alerta (y un correo si hay SMTP) y en Mi cuenta → Usuarios la **aprueba** (se genera la invitación normal) o la **rechaza**. La respuesta es la misma si el correo ya tiene cuenta, ya fue invitado o se llegó al tope: no revela quién usa el servidor. Límite de 3 por IP por hora (más el de nginx) y como máximo 20 pendientes; las que nadie atiende dejan de mostrarse a los 30 días.
- **Avisos por correo** (SMTP con TLS obligatorio y certificado verificado): nuevo inicio de sesión desde un dispositivo desconocido, cuenta bloqueada, contraseña cambiada o restablecida, verificación en dos pasos activada o desactivada, uso de un código de recuperación.
- **Página de inicio de sesión:** botón para **mostrar u ocultar** la contraseña (se vuelve a ocultar al enviar, para que el gestor de contraseñas la reconozca), aviso de Bloq Mayús, `autocomplete` correcto (`username`, `current-password`, `new-password`, `one-time-code`) para gestores de contraseñas, medidor de fortaleza, sin scripts en línea (CSP estricta) y `Referrer-Policy: no-referrer`.
- **Migración:** un servidor con la contraseña única de antes convierte a su dueño en el primer administrador (`SIENA_ADMIN_EMAIL`), conservando su copia cifrada y sus teléfonos. Servidores nuevos: `node relay.mjs create-user correo "Nombre" --admin` (la contraseña por la entrada estándar).
- **Sin fijación de sesión:** cada inicio de sesión crea un token nuevo; se ignora cualquier cookie previa.
- Todo intento, bloqueo y cambio de cuenta queda en la auditoría (sin secretos) y aparece en las alertas de seguridad de su titular.
- **Cierre de sesión** invalida en el servidor y borra la cookie. **Sesiones activas** (Configuración) lista teléfonos y navegadores y permite cerrar cualquiera al instante.
- **Llaves de acceso (passkeys, WebAuthn):** en la misma pantalla que la contraseña, «Entrar con Face ID, huella o Windows Hello». El servidor emite un desafío de un solo uso (5 min), exige verificación de usuario y credencial *discoverable*, comprueba que el `userHandle` sea el dueño de la llave y el contador, y crea **la misma sesión** que la contraseña: Face ID desbloquea una credencial del servidor, no es una identidad aparte. Solo se guarda la llave pública. Registrar una llave exige sesión **y** la contraseña actual; se ven y se quitan en Mi cuenta. Mismo límite de intentos y mismo mensaje genérico que la contraseña; se audita y se avisa (`PASSKEY_ADDED`/`PASSKEY_REMOVED`). Relying party = dominio de `SIENA_PUBLIC_ORIGIN` (sin él, las rutas responden 503).
- **En el dispositivo:** bloqueo con Face ID / huella en iPhone y Android (nativo). En la web se quitó el bloqueo local por WebAuthn: ahora Face ID se usa para iniciar sesión con passkey. Modo privacidad sin cambios.

## 3. Autorización (sin IDOR)

- Cada ruta del relay autentica y luego filtra **por propietario en la propia consulta**: sesiones y alertas por cuenta, espacio personal por cuenta, integraciones por `device_id`, buzón por dispositivo dueño, bóvedas por espacio del que el dispositivo es miembro. La administración de usuarios exige rol de administrador en el servidor (no en la app). Un id ajeno responde 404 (no se distingue de uno inexistente).
- Los invitados a un espacio compartido solo alcanzan `/api/sync/v1/spaces/<su-espacio>/…`; todo lo demás responde 403.
- Los permisos por persona de un espacio (puede editar / solo ver) los aplica el servidor: una subida de un miembro de solo lectura recibe 403.
- El token de un Atajo solo sirve para `POST /api/shortcuts/v1/transactions` de su integración (privilegio mínimo): no lee cuentas, historial ni configuración.
- En el dispositivo, `authorize()` es el único camino a un `AccessContext` y los repositorios están ligados a un espacio (ADR 0001). La app **no confía** en ids del cliente: el servidor nunca recibe `userId` ni `workspaceId` del cuerpo.

## 4. Validación de entradas y errores

- Cada cuerpo se valida con **Zod** (tipos, longitudes, enums, UUID, fechas, monedas) antes de usarse, con límites de tamaño por ruta (nginx y relay).
- Montos: solo dígitos y punto, sin negativos, sin `NaN`/`Infinity`, como máximo 15 dígitos enteros (nunca desborda el entero de 64 bits de SQLite).
- Nombres y notas rechazan **números de tarjeta completos** (Luhn). Siena no pide ni guarda número completo, CVV, NIP ni credenciales bancarias; las cuentas nuevas ya no piden los últimos 4 dígitos.
- **Archivos:** hoy el único archivo que sube el cliente es la foto de un recibo para la IA: tipo declarado limitado a JPEG/PNG/WebP, **firma real de los bytes verificada**, máximo 4 MB, y nunca se escribe en disco (va a Anthropic y se descarta). Los respaldos JSON se leen en el propio dispositivo y se validan con Zod antes de tocar la base. Si algún día se guardan archivos en el servidor: nombre interno aleatorio (nunca el original), carpeta fuera de la raíz web, sin ejecución, tamaño y MIME real validados.
- Errores: el cliente recibe mensajes útiles y genéricos («Error interno», «Datos inválidos»); nunca stack traces, SQL ni rutas. El log del relay registra solo método, ruta sin query, estado y duración.

## 5. Protección del navegador

- **XSS:** React/React Native escapan todo texto; no hay `innerHTML` ni `dangerouslySetInnerHTML`; el PDF escapa cada valor del usuario.
- **CSP** estricta: `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (solo para compilar el WebAssembly de SQLite; nada de `eval` de JavaScript: Zod corre en modo *jitless*), `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'` (clickjacking), `upgrade-insecure-requests`. Los e2e corren con esta misma CSP.
- **CSRF:** las llamadas con cookie exigen la cabecera `X-Siena-Request: 1` (un sitio ajeno no puede enviarla sin CORS, y no hay CORS), `Sec-Fetch-Site: same-origin` y `Origin` igual a `SIENA_PUBLIC_ORIGIN`; además `SameSite=Strict`. El login también (evita *login CSRF*).
- **CORS:** deshabilitado (mismo origen). Ninguna ruta devuelve `Access-Control-Allow-Origin`.
- **HSTS** de un año, `Referrer-Policy: no-referrer`, `nosniff`, `Permissions-Policy` mínima (cámara solo para el propio sitio, para leer QR).
- El service worker guarda solo el código de la app, nunca respuestas de `/api/` ni la página de login.

## 6. Atajos de iOS (Gasto rápido y Apple Pay)

- Token aleatorio de 256 bits con prefijo reconocible (`sst_`), almacenado solo como hash, mostrado una vez; **revocar** y **regenerar** invalidan el anterior al instante.
- Límites: 30 compras por minuto y 500 por día por token; nginx 20 solicitudes/s por IP.
- **Idempotencia y replay:** cada compra lleva un `eventId`; el servidor recuerda los ya vistos **400 días**, así que una solicitud capturada no crea un segundo gasto aunque se reenvíe meses después. Las fechas futuras o de más de 7 días se ignoran (se usa la de recepción).
- Auditoría sin montos, comercios ni tokens.

## 7. Secretos

| Secreto | Dónde | Nunca en |
| --- | --- | --- |
| `SIENA_WEB_PASSWORD_HASH`, `SIENA_RELAY_PAIRING_CODE`, `ANTHROPIC_API_KEY`, `SIENA_MARKET_FINNHUB_KEY` | `deploy/siena/.env` del VPS (`chmod 600`), solo en el contenedor relay | Git (`.gitignore`), imágenes (`.dockerignore`), contenedor web, frontend, logs, respuestas |
| Llaves de sincronización / secretos de espacios | Llavero del dispositivo | Servidor, logs |
| Llave privada de respaldos (`age`) | Tu computadora + copia offline | VPS |

**Revisión del historial de git (2026-09-27):** no se encontró ningún secreto real. Solo existen valores de prueba (`codigo-de-prueba-e2e`, cadenas `sk-ant-secret` en pruebas) y el único `.env` versionado es `.env.example`, vacío. **No hace falta rotar nada.**

## 8. Base de datos

- **Ledger:** SQLite en cada dispositivo. Cada operación de la app corre en una transacción y **una a la vez** (`serializeCalls`): antes, una sincronización en segundo plano que fallaba podía deshacer en silencio un gasto recién guardado (corregido y cubierto por una prueba).
- **Relay:** SQLite en el volumen `siena-relay-data`, sin puertos (ni siquiera el contenedor publica uno). Consultas siempre parametrizadas; los nombres de columna dinámicos vienen de listas fijas.
- **PostgreSQL** (`infra/postgres`) no se despliega hoy. Cuando se use: solo en la red de Docker o `127.0.0.1`, nunca el 5432 público; rol `siena_app` sin privilegios de administrador; RLS en todas las tablas (ya en las migraciones) y contraseñas fuertes.

## 9. Respaldos

`deploy/siena/backup.sh` (diario por cron): instantánea consistente con `VACUUM INTO`, verificación `integrity_check`, cifrado **age** a una llave pública (la privada nunca está en el VPS), retención de 30 días y copia externa opcional. `restore-check.sh` prueba mensualmente que el último respaldo se puede restaurar. Los datos financieros se respaldan además en cada dispositivo (JSON exportable y sincronización cifrada con historial de 10 versiones).

## 10. Despliegue seguro

- Solo 80/443 públicos y SSH con llave; `siena-web` publica únicamente `127.0.0.1:8090` y el relay nada.
- nginx sin root (`nginx-unprivileged`), relay como usuario `node`; ambos con `read_only`, `cap_drop: ALL`, `no-new-privileges`, límites de memoria y procesos.
- Límites de tamaño, tiempo (cabeceras 10 s, cuerpo 15 s, lecturas del relay 15–120 s) y tasa; solo `GET/HEAD` en estáticos; `server_tokens off`; redirecciones relativas.
- El relay se niega a arrancar en producción con HTTP permitido, con un hash de contraseña mal formado o con un código de emparejamiento corto (<20).
- Todas las solicitudes salientes y del cliente tienen *timeout* (5 s push, 30 s por defecto, 90 s sync, 150 s IA).

## 11. Privacidad y minimización

- Notificaciones push **discretas por defecto** («Tienes un gasto nuevo para revisar»), sin montos ni comercios; se pueden desactivar en Ajustes.
- La IA recibe solo lo necesario (texto escrito, foto del recibo o un resumen) y nada se guarda.
- **Eliminar mis datos** (Configuración): en el dispositivo borra todas las filas y hace `VACUUM`, más llaves y preferencias; con «También el servidor» borra las filas de la cuenta (`account_rows`), copias cifradas, espacios creados, integraciones, buzón y todas las sesiones. La auditoría del servidor se conserva 1 año y no contiene datos financieros.
- Retención del relay: compras pendientes 30 días, ids de eventos 400 días, auditoría 1 año.

## 12. Auditoría y alertas

El relay registra (sin secretos ni montos): inicios y cierres de sesión, intentos fallidos y bloqueos, emparejamientos, dispositivos cerrados y credenciales renovadas, tokens de Atajos creados/revocados, compras recibidas/duplicadas/rechazadas, cambios en espacios, subidas de sincronización y borrados. No hay ninguna ruta para modificarlo. La app convierte en **alertas** del centro de notificaciones: nuevo dispositivo, nuevo inicio de sesión web, bloqueo por intentos fallidos y nuevo token de Atajos (nunca los eventos propios).

## 13. Respuesta ante incidentes

| Sospecha | Qué hacer |
| --- | --- |
| Alguien entró a la web | Configuración → Sesiones activas → cierra todo lo que no reconozcas; cambia la contraseña (README, «Cambiar la contraseña»). |
| Perdiste un teléfono | Desde otro dispositivo, Sesiones activas → cierra ese teléfono. Sus datos locales siguen protegidos por el bloqueo del teléfono y de Siena. |
| Token de Atajo filtrado | Integraciones → Regenerar token (o Desconectar). |
| `.env` o el VPS comprometidos | Rota todo: nueva contraseña (hash), código de emparejamiento, claves de Anthropic/Finnhub; cierra todas las sesiones; revisa `docker logs siena-relay` y la auditoría; restaura desde un respaldo verificado si hace falta. Las copias de sincronización siguen cifradas (el servidor no tiene las llaves). |
| Invitación reenviada a otra persona | Quita a ese miembro en el espacio (su acceso se revoca al instante). |

## 14. Riesgos residuales

- **Cifrado en el servidor, no de extremo a extremo:** quien tenga el VPS y `SIENA_SECRET_KEY` puede leer los datos de todas las cuentas. Si esa clave se pierde o se cambia, las filas guardadas y los TOTP quedan ilegibles (los dispositivos conservan su copia y la vuelven a subir al volver a ligarse).
- **Web en dispositivo compartido:** la copia local (IndexedDB) y las preferencias (localStorage) quedan en el perfil del navegador aunque se cierre sesión; alguien con ese perfil y las herramientas de desarrollador podría leerlas. Usa la web solo en equipos propios. Los archivos OPFS de la versión anterior tampoco se borran automáticamente.
- **Secretos de espacios compartidos en la web:** para descifrar, la llave de sincronización y la credencial de cada espacio viven en el almacenamiento del navegador (la CSP reduce el riesgo de XSS, pero no lo elimina).
- **Un miembro quitado de un espacio** conserva lo que ya descargó.
- **Dependencias:** `pnpm audit` reporta 1 moderada: `decode-uri-component` 0.2 en `expo-router` (bloqueo del navegador con un enlace manipulado; la versión corregida es solo ESM y rompería `query-string`; se resolverá al actualizar Expo). Ya se corrigieron vitest (→ 4) y `uuid` dentro de `xcode` (override a 11.1.1, misma API `v4()`).
- **IP del cliente:** los límites por IP dependen de que el proxy del VPS sobrescriba `X-Real-IP`.

## 15. Checklist de despliegue seguro

- [ ] DNS apunta al VPS y el proxy redirige HTTP → HTTPS con certificado válido.
- [ ] El proxy sobrescribe `X-Forwarded-Proto: https` y `X-Real-IP`, acepta 30 MB y 130 s.
- [ ] `.env` con `chmod 600`: `SIENA_SECRET_KEY` (32 bytes aleatorios, estable y respaldada fuera del VPS), `SIENA_PUBLIC_ORIGIN` (necesario para passkeys), `SIENA_WEB_PASSWORD_HASH` (entre comillas simples), `SIENA_RELAY_PAIRING_CODE` de 24+ bytes aleatorios.
- [ ] `docker compose ps`: ambos contenedores *healthy*; `ss -tlnp` sin puertos en `0.0.0.0` salvo 22/80/443.
- [ ] `ufw status`: solo OpenSSH, 80 y 443. SSH sin contraseña ni root.
- [ ] `curl -I https://siena.reymen.mx/` → 302 a `/login/`; la página de login trae `Content-Security-Policy` y `Strict-Transport-Security`.
- [ ] Inicio de sesión funciona; contraseña incorrecta 5 veces → bloqueo temporal.
- [ ] Cron de `backup.sh` activo y un `restore-check.sh` exitoso desde tu computadora.
- [ ] `unattended-upgrades` activo; actualizar Siena con `git pull` + `up -d --build` (web y relay juntos).

## 16. Pruebas de seguridad automatizadas

| Qué | Dónde |
| --- | --- |
| Sesiones: cookie segura, sin fijación, expiración, rotación, cierre, bloqueo por fuerza bruta, login desactivado sin hash | `apps/relay/test/security.test.ts` |
| CSRF (cabecera, Sec-Fetch-Site, Origin, login CSRF) | ídem |
| IDOR: un teléfono no ve ni cambia integraciones/buzón de otro; todas las rutas privadas → 401 sin credenciales; token de Atajo con privilegio mínimo; teléfono revocado o inactivo → 401 | ídem |
| Borrado de datos en el servidor | ídem |
| Espacios: invitación de un solo uso, credencial limitada, permisos de solo lectura, quitar miembro | `apps/relay/test/sync.test.ts` |
| Token de Atajo inválido/revocado no crea gastos; `eventId` duplicado no crea dos | `apps/relay/test/relay.test.ts` |
| Usuario A no abre el espacio de B; contexto de solo lectura | `packages/domain/test/access.test.ts`, contrato de aislamiento |
| Montos inválidos, números de tarjeta | `packages/domain/test/input-safety.test.ts` |
| Concurrencia (pérdida de escritura) y borrado local | `packages/storage-sqlite/test/concurrency.test.ts` |
| Login web real (nginx + relay), CSP en todos los flujos, borrado local | `apps/mobile/e2e/login.mjs`, `e2e-stack` con la CSP de producción, `e2e/erase.mjs` |

## Referencia previa

## En el dispositivo (Alpha 0.1)

- **Bloqueo** opcional con Face ID, Touch ID o biometría de Android (`expo-local-authentication`). Se pide al abrir y tras 30 s en segundo plano (§54).
- **Modo privacidad** de tres niveles (§53): normal, montos ocultos (`$****`) y completo (además oculta nombres de cuentas y porcentajes). Con privacidad o bloqueo activos, la app se cubre al pasar a segundo plano para no mostrar saldos en el selector de apps.
- **Sin datos sensibles innecesarios** (§26, §55): nunca se piden números completos de tarjeta, CVV, NIP ni contraseñas bancarias; solo se guardan los últimos 4 dígitos opcionales. No hay secretos en el código.
- **Confirmación** para acciones críticas (§158): eliminar cuentas, movimientos u operaciones de inversión. Los borrados son lógicos y se pueden deshacer.
- **Errores** con mensajes útiles y sin detalles técnicos (§159).
- **Auditoría** de altas, cambios, borrados y restauraciones (§126).

## Aislamiento entre usuarios (preparado para servidor)

Ver [ADR 0001](adr/0001-multi-user-readiness.md):

1. `authorize()` es el único camino de un `Principal` autenticado a un `AccessContext`.
2. Los repositorios solo existen ligados a un workspace (`store.forWorkspace(ctx)`).
3. Las FKs compuestas `(workspace_id, id)` impiden referencias cruzadas, en SQLite y en Postgres.
4. En el servidor, RLS de Postgres en **todas** las tablas del ledger, con el rol `siena_app` y `siena.workspace_id` por transacción. La auditoría es append-only para ese rol.

### Reglas para quien escriba la API

- Nunca decidir acceso con `userId`, `workspaceId` ni `ownerId` del body.
- Cada request: autenticar → `authorize()` → transacción con `set_config('siena.workspace_id', …, true)` → servicio.
- `NOT_FOUND` tanto para lo inexistente como para lo ajeno. Errores con `DomainError.code`, sin SQL ni stack traces (§199).
- Tokens de dispositivo ligados a usuario y workspace, con scopes de mínimo privilegio. Solo se guarda su hash (§194–§196). Idempotency keys por workspace (§197).

## Verificación

- `pnpm test`: la suite de contrato de aislamiento corre contra los stores en memoria y SQLite.
- `infra/postgres/verify-isolation.sql`: RLS, FKs compuestas y auditoría append-only contra un Postgres real.
