# ADR 0003 — Datos por cuenta: el servidor es la fuente de verdad

- **Estado:** Aceptada
- **Fecha:** 2026-09-28
- **Reemplaza en parte:** ADR 0002 para el espacio personal (los espacios compartidos siguen con sobres cifrados).

## Problema

Hasta ahora el libro contable vivía solo en cada dispositivo. En la web (PWA en iPhone) se guardaba en el almacenamiento privado del navegador (OPFS), que en Safari/WebKit se congelaba al desbloquear, fallaba con «InvalidStateError (0/7 files opened)» y solo lo podía abrir una pestaña a la vez. Si ese almacenamiento se perdía, se perdían los datos. Cerrar sesión e iniciar en otro iPhone mostraba una app vacía. La sincronización cifrada (ADR 0002) era opcional y pedía una frase aparte.

## Decisión

### 1. Cada registro pertenece a una cuenta en el servidor

`siena-relay` guarda las filas del espacio personal de cada cuenta en `account_rows (user_id, tbl, row_id, seq, updated_at, deleted, body)` con una secuencia por cuenta (`account_seq`).

- **Autorización en el servidor:** el `user_id` sale **siempre** de la sesión autenticada (cookie o credencial del teléfono → dispositivo → cuenta), nunca del cuerpo de la petición. Una credencial de invitado a un espacio compartido recibe 403. No hay ninguna ruta que acepte un `userId`.
- **Tablas:** las 13 del ledger (cuentas, movimientos, categorías, presupuestos, recurrentes, inversiones, deudas…), `settings`, `profile` (moneda base) y `frequents` (Frecuentes). Cada fila se valida con los mismos esquemas Zod del respaldo (`BACKUP_ROW_SCHEMAS`) antes de guardarse: máximo 2000 filas y 12 MB por envío, 64 KB por fila.
- **Cifrado en reposo:** cada cuerpo se sella con AES-256-GCM usando `SIENA_SECRET_KEY` (prefijo `v1.`). Sin esa clave se guarda en claro (`p.`) —solo para desarrollo—. A diferencia de ADR 0002, **esto no es extremo a extremo**: quien administre el servidor y tenga la clave puede leer los datos. Es el precio de que iniciar sesión baste para ver tus datos en cualquier dispositivo, sin otra frase.
- **API:** `GET /api/data/v1/status`, `GET /api/data/v1/rows?since=<cursor>` (páginas de 1000), `POST /api/data/v1/rows`, `POST /api/data/v1/verify` (qué ids de una lista existen).

### 2. Conflictos: por fila, gana el cambio más reciente

- Cada fila viaja con su id (UUIDv7, generado en el dispositivo) y su `updatedAt`. El servidor solo reemplaza una fila si el `updatedAt` entrante es **más reciente**; igual = sin cambio (reenviar es idempotente).
- Los borrados son lógicos y viajan como un cambio más.
- No hay conflictos de saldos: Siena no guarda saldos; se calculan de los movimientos. Dos gastos registrados en dos dispositivos son dos filas y ambos llegan.
- Al bajar, las filas se combinan con `BackupService.restoreBackup` (idempotente por id, misma regla).

### 3. Copia local y sin conexión

- El dispositivo conserva una copia completa que funciona sin red. En la web ahora es **SQLite en memoria (sql.js)** en el hilo de la página, guardada en IndexedDB 0,8 s después de cada cambio y al ocultar la página. No usa workers, memoria compartida ni archivos bloqueables: varias pestañas y varios dispositivos a la vez funcionan. En iPhone/Android nativo sigue expo-sqlite.
- **Enviar:** filas con `updatedAt` posterior a la marca `pushedAt` del último envío aceptado (la marca es el inicio de la recolección menos 1 ms, así no se pierde un cambio hecho durante el envío). Sin red, los cambios esperan y la marca no avanza.
- **Recibir:** desde el cursor guardado, por páginas.
- **Cuándo:** 2,5 s después de cada cambio, cada 45 s con la app abierta, al volver a primer plano y cuando regresa la conexión (`online`). «Sincronizar ahora» en Configuración → Tus datos.
- Las preferencias del dispositivo (kv) viven en `localStorage` por cuenta (`siena-kv-<cuenta>:`); nunca guardan tokens ni contraseñas (la sesión es una cookie HttpOnly).

### 4. Cerrar sesión, otro dispositivo, otra cuenta

- **Cerrar sesión** no borra nada en el servidor; la copia local de esa cuenta se queda en el dispositivo (separada por cuenta).
- **Dispositivo nuevo:** al iniciar sesión, si la cuenta ya tiene datos en el servidor, se descargan y se omite la bienvenida (`restoreFromAccount`). Si la cuenta está vacía y la persona empieza de cero, ese dispositivo queda ligado (`linkNewDevice`).
- **Otra cuenta en el mismo dispositivo** abre su propia base local y sus propias preferencias, y el servidor solo le entrega sus filas.

### 5. Migrar datos que solo están en un dispositivo

Un dispositivo queda **ligado** a la cuenta cuando se sabe que sus datos son de ella. Si no lo está y tiene datos:

1. Se pregunta: «Guarda tus datos en tu cuenta» (cuántas cuentas y movimientos; si la cuenta ya tiene datos, se avisa que se combinarán).
2. Se envían todas las filas (por ids: repetir no duplica).
3. Se verifica en el servidor que **todos** los ids existen (`/verify`).
4. Solo entonces se marca como ligado. **No se borra nada local**; si algo falla, se puede reintentar.

**Datos de la versión anterior en la web (OPFS):** antes de abrir la nueva copia se buscan los archivos del almacenamiento anterior, leyéndolos sin bloquearlos ni modificarlos (cada archivo del pool tiene una cabecera de 4 KB con su ruta y luego el SQLite íntegro). Se usan los de **esa** cuenta (`siena-<cuenta>.db`); el `siena.db` de antes de las cuentas solo se asigna sin preguntar a su dueño original; para cualquier otra cuenta se pregunta («Encontramos tus datos… Recuperar y guardar en mi cuenta / No, empezar sin ellos»). Los archivos antiguos no se borran.

## Face ID y llaves de acceso

- En la web, Face ID / huella / Windows Hello es una **llave de acceso (WebAuthn/passkey)** del servidor, no un bloqueo local: el servidor verifica la firma, exige verificación de usuario y que la llave pertenezca a la cuenta, y entonces crea la **misma sesión** que la contraseña. No es una identidad aparte: la llave se registra desde una sesión y con la contraseña actual.
- Se quitó el bloqueo local por WebAuthn de la web (desbloqueaba datos locales sin tocar la sesión). En la app nativa sigue el bloqueo con Face ID del sistema sobre la sesión guardada en el llavero.

## Alternativas descartadas

- **Mantener solo ADR 0002 (sobres E2E):** exige una frase aparte y combina el workspace completo en cada cambio; no resuelve «inicio sesión en otro iPhone y veo mis datos».
- **Cifrado de extremo a extremo por fila con una llave derivada de la contraseña:** se perdería todo al restablecer la contraseña y complica passkeys. Queda como mejora futura.
- **Seguir con OPFS en la web:** inestable en WebKit y exclusivo por pestaña.

## Riesgos y pendientes

- El servidor puede leer los datos si se tiene `SIENA_SECRET_KEY`; perder o cambiar esa clave deja ilegibles las filas guardadas (y los TOTP).
- La copia en IndexedDB es legible para quien use el mismo perfil del navegador.
- La app nativa no tiene aún inicio de sesión con passkey.
