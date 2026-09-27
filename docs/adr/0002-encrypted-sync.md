# ADR 0002 — Sincronización cifrada entre dispositivos

- **Estado:** Aceptada
- **Fecha:** 2026-09-26
- **Contexto de la especificación:** Prompt Maestro V2 §150 y §201–§204 (sync, autoridad), §178–§179 (servidor propio), §207 (autorización server-side) y ADR 0001.

## Requisito

El mismo espacio financiero en el iPhone, el iPad y el navegador, a través del servidor propio del usuario (deploy/siena), sin que ese servidor pueda leer los datos y sin romper el modelo local-first.

## Decisión

### 1. El servidor guarda sobres cifrados, no filas

La unidad de sincronización es el workspace completo, serializado con el mismo formato del backup (`siena-backup`, validado con Zod) y cifrado en el dispositivo:

- **Llave:** PBKDF2-SHA256 (310 000 iteraciones, sal aleatoria de 16 bytes) sobre una frase secreta de al menos 10 caracteres. El dispositivo guarda solo la llave derivada, en el llavero (SecureStore, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`). La frase nunca se guarda ni se envía.
- **Cifrado:** XChaCha20-Poly1305 (`@noble/ciphers`) con nonce aleatorio de 24 bytes y datos asociados `siena-vault-v1`. El sobre (`vaultEnvelopeSchema`) lleva la sal y las iteraciones, para que otro dispositivo derive la misma llave.
- **Servidor:** `/api/sync/v1/vault` solo para dispositivos emparejados. Guarda el sobre opaco, quién lo subió y cuándo; conserva las 10 versiones más recientes. Límite de 25 MB por sobre y 20 operaciones por minuto por dispositivo.

Un servidor comprometido obtiene ciphertext, tamaños y horas; no montos, cuentas ni nombres.

### 2. Concurrencia optimista

Cada subida declara `baseVersion` (la versión que el dispositivo descargó). Si otro dispositivo subió antes, el servidor responde **409** y el dispositivo repite el ciclo (hasta 3 veces): descargar → combinar → subir. Nunca se sobrescribe a ciegas una versión que el dispositivo no vio.

### 3. Combinación por fila con la misma lógica del backup

Descargar = `restoreBackup`: por cada fila (por id UUIDv7), gana la de `updatedAt` más reciente; los borrados viajan como borrado lógico. Esto **no** es *last-write-wins* sobre saldos, porque Siena no guarda saldos: los saldos, el patrimonio y el disponible se calculan siempre a partir de los movimientos. Dos movimientos registrados en dos dispositivos son dos filas distintas y ambos llegan; solo cuando se edita **el mismo** movimiento en dos dispositivos antes de sincronizar gana la edición más reciente (y las versiones anteriores quedan en el historial del servidor).

Al unir un dispositivo nuevo, sus categorías predeterminadas recién creadas (ids distintos) que coinciden por nombre y tipo con las del servidor y no están en uso se eliminan antes de combinar, para no duplicarlas.

### 4. Frecuencia

Al abrir Siena (cada 2 minutos como máximo) y con «Sincronizar ahora». Si los datos no cambiaron (hash del contenido) y el servidor sigue en la misma versión, no se sube nada.

## Alternativas descartadas

- **Postgres como autoridad con filas en claro** (infra/postgres): más potente para espacios compartidos y consultas en servidor, pero el servidor leería todo. Queda para cuando haya varios usuarios reales (ADR 0001); el esquema ya existe.
- **CRDT por campo:** exceso de complejidad para un ledger donde casi todo es inserción.
- **Recuperación de la frase:** imposible por diseño. Si se olvida, se desactiva y se vuelve a activar con otra; los datos locales no se pierden.

## Consecuencias

- El sobre crece con todo el historial: con 25 MB caben cientos de miles de movimientos. Si llega a ser un problema, se pasará a sobres por periodo.
- El tiempo real entre dispositivos no es inmediato (al abrir o manual). Push de «hay cambios» queda para cuando exista development build.

## Adenda — Espacios compartidos (2026-09-26)

Un espacio compartido (p. ej. «Casa» con tu pareja) es un workspace `SHARED` (ADR 0001) que se sincroniza por su propio canal:

- **Servidor:** `POST /api/sync/v1/spaces` crea el espacio; su bóveda vive en `/api/sync/v1/spaces/<id>/vault` con las mismas reglas (versiones optimistas, 10 versiones). Solo sus miembros (dispositivos) la alcanzan; los nombres de los espacios nunca llegan al servidor.
- **Llave:** un secreto aleatorio de 192 bits por espacio (no una frase), así que basta PBKDF2 con 100 000 iteraciones.
- **Invitación:** un mensaje `siena-inv:…` con la URL del servidor, un código de un solo uso válido 7 días (el servidor guarda solo su hash) y el secreto del espacio. Se manda por un canal privado.
- **Quien se une** no necesita el código de emparejamiento: `POST /api/sync/v1/join` le da una credencial que **solo** sirve para ese espacio (403 en el espacio personal, IA, precios y Atajos).
- **Quien lo creó** ve a los miembros y puede quitarlos; eso revoca al instante la credencial del dispositivo invitado. Los demás pueden salir.
- **Autoría:** el respaldo incluye `authors` (id y nombre de quien creó cada fila). Al sincronizar un espacio compartido se registran localmente, así que cada movimiento muestra «Registrado por …».

Límite conocido: todos los miembros pueden editar todo (no hay roles de solo lectura todavía), y lo que un miembro ya descargó sigue en su teléfono aunque se le quite del espacio.

## Adenda — Permisos, compresión y QR (2026-09-27)

- **Permisos por persona** en espacios compartidos: «puede editar» o «solo ver». El **servidor** rechaza con 403 la subida de un miembro de solo lectura (y que invite o cambie permisos); la app, además, abre ese espacio con un contexto de solo lectura (`authorize(..., { maxRole: 'VIEWER' })`) para avisar en vez de fallar al sincronizar. Solo quien creó el espacio invita y cambia permisos.
- **Compresión:** el contenido se comprime con DEFLATE (`fflate`) antes de cifrar; el sobre lleva `z: "deflate"` y ese indicador forma parte de los datos asociados del cifrado, así que no se puede quitar ni cambiar sin que falle la autenticación. Los sobres anteriores (sin `z`) se siguen abriendo. **El servidor y la app deben actualizarse juntos**: un servidor anterior descarta el campo `z` y los sobres nuevos no se podrían abrir.
- **Invitación por QR:** el mismo texto de invitación se muestra como código QR para escanearlo en persona desde «Unirme con una invitación» (cámara, solo mientras esa pantalla está abierta).
