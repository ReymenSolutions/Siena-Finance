# Seguridad de Siena

> Simple para el usuario, estricta por dentro. Este documento describe cómo se protege Siena y qué hacer si algo sale mal. Se actualiza con cada cambio de seguridad.

## 1. Modelo de amenazas

### Arquitectura real (lo que hay que proteger)

Siena es **local-first**: el libro contable completo vive en el dispositivo (SQLite en iPhone; en la web, SQLite sobre el almacenamiento privado del navegador). El servidor propio (`deploy/siena`) **no guarda el ledger en claro**. Contiene:

| Componente | Qué guarda | Quién accede |
| --- | --- | --- |
| `siena-web` (nginx) | Solo el código de la app web (sin datos) | Quien inicie sesión |
| `siena-relay` (Node) | Dispositivos y sesiones (hash), integraciones de Atajos (token en hash), buzón de compras pendientes (≤30 días), sobres cifrados de sincronización (el servidor no tiene la llave), auditoría sin datos financieros | Dispositivos emparejados, sesiones web, tokens de Atajos (solo `POST` de compras) |
| Proveedores externos | Anthropic (IA, opcional), Finnhub/Stooq/Frankfurter (precios) | Solo el relay, con claves del servidor |

`infra/postgres` es el esquema preparado para un futuro servidor multiusuario; **no se despliega hoy**.

### Activos

| Activo | Dónde vive | Impacto si se filtra |
| --- | --- | --- |
| Información financiera | Dispositivos; cifrada en el servidor | Alto (privacidad) |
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
