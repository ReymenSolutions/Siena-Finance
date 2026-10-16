# Apple Pay y Atajos de iOS

Registro casi automático de compras hechas con Apple Pay, usando solo la app Atajos de iOS. No se conecta a bancos ni lee Wallet, y no guarda datos de la tarjeta.

## 1. Qué permite iOS (verificado, septiembre de 2026)

| Tema | Realidad |
| --- | --- |
| Disparador | Automatización personal **Transacción** (iOS 17 y 18), renombrada **Wallet** en iOS 26. Se activa al **acercar** una tarjeta o pase de Wallet a una terminal (NFC). |
| Filtros del disparador | Qué tarjetas, qué categorías de comercio y, opcionalmente, comercios concretos. |
| Datos que entrega (Entrada del atajo) | **Importe** (Amount), **Comercio** (Merchant), **Nombre** (Name) y **Tarjeta** (Card). Nada más. |
| Lo que **no** entrega | Número de tarjeta, token de Apple Pay, id de la transacción del banco, fecha exacta del cargo, categoría del banco ni historial de Wallet. No hay API pública para leer el historial. |
| Compras en línea o en apps | **No** disparan la automatización (solo pagos presenciales por NFC). |
| Datos incompletos | Según el banco y el país, el importe o el comercio pueden venir vacíos. Además, iOS espera la notificación del banco y, si tarda, la automatización puede agotar su tiempo. Está reportado con algunos emisores Mastercard, y también dispara con cargos **rechazados**. |
| Ejecutar sin preguntar | Sí: opción «Ejecutar inmediatamente», desde iOS 17. |
| Enviar a un servidor | Sí: la acción **Obtener contenido de la URL** hace un POST HTTPS con cabeceras y JSON, **sin abrir Siena**. |
| Ubicación | La acción **Obtener ubicación actual** (con permiso de Atajos) funciona al momento de pagar. No hay rastreo continuo. |
| Notificación que abre Siena | Una notificación **push remota** necesita un development build o la app instalada. **Expo Go no admite push remotas desde el SDK 53.** La acción «Mostrar notificación» del atajo abre Atajos, no Siena. |

Consecuencia de diseño: el backend acepta **información parcial**. Solo `eventId` es obligatorio, más un importe interpretable; todo lo demás puede faltar.

## 2. El problema de arquitectura: Siena es local-first

El ledger vive en el teléfono (SQLite) y no existe servidor con los datos. Un atajo que no abre Siena **no puede escribir** en ese SQLite. Por eso la integración tiene dos mitades:

```
Apple Pay ─► Automatización Wallet ─► Atajo ─► HTTPS POST ─► Relay de Siena (servidor propio)
                                                               │  valida, deduplica eventId,
                                                               │  guarda un evento mínimo
                                                               ▼
                           Siena (teléfono) ◄── descarga el buzón al abrirse o al recibir push
                           TransactionImportService crea el gasto en el ledger local
                           ─► notificación «Siena detectó un gasto de $349.90» ─► Revisar compra
```

- **Relay** (`apps/relay`): servidor pequeño, sin ledger.
  - Autentica los tokens de Atajos, limita la tasa de peticiones, valida con Zod, aplica idempotencia por `eventId` y guarda el evento mínimo hasta que el teléfono lo descarga. Después lo borra y conserva solo el `eventId` 30 días, contra repeticiones.
  - No guarda cuentas, saldos ni otros movimientos.
  - Se despliega junto a Siena en el VPS, detrás de HTTPS.
- **Teléfono**: descarga los eventos y los registra con la **misma lógica de dominio** que el resto de Siena. Los saldos, presupuestos, alertas, «Seguro para gastar» y proyecciones salen así de una sola fuente.

El relay es la pieza que hace posible «sin abrir Siena». Cuando llegue el servidor completo con sincronización (Alpha 0.5), el mismo endpoint escribirá directo al ledger del servidor, sin cambiar el atajo.

## 3. Componentes que se reutilizan

| Existente | Uso |
| --- | --- |
| `TransactionService.recordExpense` | Único camino de escritura. Dispara alertas de presupuesto y deja todo consistente. |
| `Transaction` (source `SHORTCUT`) | El gasto importado es un movimiento normal. **No** se cambia su esquema. |
| `rememberedCategory`, `LocalRuleProvider`, `suggestExpenseCategory` | Memoria de comercios y reglas por palabra clave para clasificar. |
| `NotificationService` / `publishNotification` | Notificación «Siena detectó un gasto…», enlazada a la revisión. |
| `ApiToken` + `principalFromApiToken` + scopes | Modelo de token con hash, revocación y permisos mínimos (scope nuevo `shortcuts:import`). |
| `recordAudit` / `audit_events` | Eventos `SHORTCUT_*`, sin secretos ni payloads. |
| `QuickExpenseService` | El atajo «Gasto rápido» manual usa el mismo relay y token. |
| Zod, `parseMoney`, `formatMoneyLabel` | Validación y montos exactos (centavos enteros). |
| Diseño: `Card`, `Toggle`, `Sheet`, `Button`, `MoneyInput`, tema | Pantallas nuevas con los mismos componentes. |

## 4. Archivos

Nuevos:

- `packages/domain/src/imports/`
  - `model.ts`: `TransactionImport`, `MerchantRule` y `ShortcutIntegration`.
  - `schemas.ts`: payload del atajo (Zod) e interpretación tolerante del importe.
  - `merchant.ts`: `MerchantNormalizationService` (`STARBUCKS STORE 12451` → Starbucks) y marcas del sistema.
  - `service.ts`: `TransactionImportService`, que incluye la deduplicación, la clasificación con confianza, AUTO_CONFIRMED / NEEDS_REVIEW, la ubicación y la revisión.
  - `integration-service.ts`: `ShortcutIntegrationService`, la configuración en el teléfono.
- `packages/storage-sqlite`: migración 4 (`transaction_imports`, `merchant_rules`, `shortcut_integrations`).
- `infra/postgres/migrations/0004_shortcut_imports.sql`: las mismas tablas con RLS.
- `apps/relay`: servidor HTTP (Node 22, `node:sqlite`, sin frameworks), su Dockerfile y sus pruebas.
- `apps/mobile/src/app/integrations/`: `index.tsx`, `ios-shortcuts.tsx` y `ios-shortcuts-guide.tsx`.
- `apps/mobile/src/app/review/[id].tsx`: «Revisar compra».
- `apps/mobile/src/features/shortcuts-relay.ts`: cliente del relay, sincronización del buzón y push.

Se modifican:

- `services.ts` e `index.ts`: se registran los servicios nuevos.
- `identity/scopes.ts`: scope `shortcuts:import`.
- `audit/model.ts`: acciones `SHORTCUT_*`.
- `notifications/model.ts`: tipo `TRANSACTION_IMPORTED`, más el CHECK de Postgres.
- `ledger/repositories.ts`, `in-memory-store.ts` y `sqlite-store.ts`: repositorios nuevos.
- `backup`: reglas de comercio e importaciones, ambas opcionales.
- App: Configuración (entrada «Integraciones»), tarjeta «Por revisar» en inicio y la etiqueta en la fila del movimiento.
- `deploy/siena`: servicio `relay` en docker-compose y `/api/shortcuts/` en nginx; no pasa por el inicio de sesión web porque usa su propio token.

## 5. Migraciones

`transaction_imports`: una fila por gasto importado. Es 1 a 1 con `transactions`, que no se toca.

- `transaction_id`, `integration_id`, `external_event_id` (**UNIQUE** por espacio + integración);
- `import_status` (`AUTO_CONFIRMED`, `NEEDS_REVIEW`), `reviewed_at`;
- `payment_method` (`APPLE_PAY`, `MANUAL`);
- `raw_merchant`, `suggested_category_id`, `category_confidence`;
- `latitude`, `longitude`, `location_accuracy` y `formatted_address`, todos opcionales y borrables;
- `received_at`.

`merchant_rules`:

- `pattern` (llave normalizada, UNIQUE por espacio);
- `normalized_merchant`, `category_id`;
- `created_by_kind` (`USER`, `SYSTEM`), `hits`.

`shortcut_integrations`, la configuración en el teléfono:

- `name`, `account_id`, `save_location` (**off**) y `notify`;
- `relay_url` y `remote_integration_id`;
- `token_preview`: los **últimos 4** caracteres, solo para reconocerlo;
- `last_event_at`, `last_test_at`, `connected_at` y `disconnected_at`.

Relay (su propia base SQLite):

- `devices` (hash del secreto del dispositivo, token push opcional);
- `integrations` (hash del token de atajo, `last_used_at`, `revoked_at`);
- `inbox` (evento mínimo, validado);
- `seen_events` (`integration_id` + `event_id` UNIQUE, con caducidad);
- `audit`.

Nunca se guardan tokens en claro, cabeceras `Authorization` ni datos de tarjeta.

## 6. Cómo funciona la automatización

**Atajo 1: «Siena · Compra con Apple Pay»**. Es una automatización Wallet/Transacción, con «Ejecutar inmediatamente»:

1. Recibe la *Entrada del atajo*: Importe, Comercio y Tarjeta.
2. *(Opcional, si activaste la ubicación)* **Obtener ubicación actual**.
3. **Obtener contenido de la URL**:
   - `POST https://siena.tu-dominio/api/shortcuts/v1/transactions`;
   - cabecera `Authorization: Bearer <token>`;
   - JSON `{ eventId: <UUID nuevo>, amount: Importe, merchant: Comercio, transactionDate: Fecha actual, paymentMethod: "APPLE_PAY", location: … }`.
4. **Mostrar notificación** con la respuesta: «Siena recibió $349.90 · Costco».

**Atajo 2: «Gasto rápido»**, manual: pregunta la cantidad (teclado numérico) y el concepto, y envía `{ eventId, amount, merchant: concepto, paymentMethod: "MANUAL" }` con el **mismo token**.

En el teléfono, al abrir Siena (o al tocar la push, con un development build):

- se descarga el buzón;
- cada evento se registra en la cuenta asignada a la integración;
- se clasifica:
  1. regla del usuario (0.99);
  2. memoria del comercio (0.95);
  3. marca conocida del sistema (0.92);
  4. palabra clave genérica (0.6).
- Con un umbral de 0.85, el gasto queda como `AUTO_CONFIRMED`. Por debajo, o si falta el comercio, queda como `NEEDS_REVIEW` y la categoría se guarda solo como sugerencia.
- Con **Registro automático** (Integraciones → Atajos de iOS) toda compra se registra sola con la mejor categoría y no pasa a revisión; apagado, las que Siena no reconoce esperan tu confirmación.
- Se genera la notificación «Siena detectó un gasto de $349.90 · Costco · Tarjeta BBVA», que abre **Revisar compra**; ahí se confirma con un toque.
- Si corriges la categoría, Siena crea o actualiza una `MerchantRule` del usuario para la próxima vez.

Casos especiales:

- **Evento repetido** (mismo `eventId`): el relay responde con el evento ya recibido y el teléfono no crea otro gasto.
- **Deduplicación secundaria**: mismo monto y mismo comercio normalizado en la misma integración, a menos de 2 minutos, se toma como el mismo gasto.
- **Moneda distinta a la de la cuenta asignada**: no se inventa conversión. Siena avisa que no pudo registrarlo y ofrece capturarlo a mano.
- **Evento de prueba** (`isTest: true`): recorre todo el camino, pero nunca crea un movimiento ni afecta las cifras.

## 7. Seguridad

- **Tokens**: 256 bits aleatorios, formato `sst_…`. El relay guarda solo su SHA-256, el secreto se muestra una sola vez y se puede regenerar o revocar.
- **Permisos mínimos**: el token solo puede llamar a `POST /transactions`. Cualquier otro endpoint responde 401, y el token no lee nada.
- **Dispositivo**: se empareja con un **código de emparejamiento** que configura quien administra el servidor. A partir de ahí usa su propio secreto, guardado en el llavero del teléfono (SecureStore).
- **Límites de uso**: por token, 30 compras por minuto y 500 por día; por IP, en los intentos fallidos. Cuerpo máximo de 4 KB.
- **Validación Zod**: importe positivo y con tope, ISO 4217, textos acotados y sin caracteres de control, coordenadas en rango y `eventId` con formato seguro.
- **Transporte y errores**: HTTPS obligatorio (TLS en nginx; el relay rechaza HTTP sin `X-Forwarded-Proto: https`). Los errores se sanean y no se registran cabeceras ni cuerpos.
- **Aislamiento**: el token de A pertenece a la integración de A y el buzón de A solo lo descarga el dispositivo de A. Hay pruebas de que A no puede escribir en B.
- **Ubicación**: apagada por defecto. Si está apagada, el relay la descarta antes de guardar. Se puede borrar de un movimiento o por completo.

## 8. Estado de la implementación

| Parte | Estado |
| --- | --- |
| Dominio (validación, comercios, clasificación, importación, revisión, reglas aprendidas, ubicación, integración) | Hecho, con pruebas contra memoria y SQLite |
| Persistencia | SQLite v4 y Postgres 0004 con RLS (verificado en Postgres 16). Backup compatible |
| Relay (`apps/relay`) | Hecho: 13 pruebas HTTP. Verificado en Docker con el nginx real de `deploy/siena` |
| App | Configuración → Integraciones → iOS Shortcuts, guía de 7 pasos con una ilustración de cada pantalla de Atajos, panel de estado, token visible una vez, prueba, regenerar y desconectar, «Revisar compra», tarjeta «Por revisar» y descarga del buzón al abrir, al volver y cada minuto |
| Push remota «Siena detectó un gasto» | Implementada (relay → Expo push → `siena://review/event/<id>`). **Solo funciona con development build o la app instalada; Expo Go no admite push remotas.** Sin push, el gasto aparece al abrir Siena, con popup y campana |
| Pruebas e2e | `apps/mobile/e2e/ios-shortcuts.mjs` recorre el flujo completo contra el relay real |
| Pendiente de ti | Desplegar en el VPS (`deploy/siena/README.md`), crear el atajo en tu iPhone y, para las push, generar un development build |

### Cómo se cubren las pruebas obligatorias

| # | Caso | Dónde |
| --- | --- | --- |
| 1 | Transacción válida | relay 1; contrato «valid Apple Pay purchase»; e2e |
| 2 | Token inválido | relay 2; e2e |
| 3 | Token revocado | relay 3; e2e (regenerar y desconectar) |
| 4 | Importe inválido | relay 4–5; contrato «rejects invalid…»; unitarias de importes |
| 5 | Payload incompleto | relay 4–5; contrato |
| 6 | Evento duplicado | relay 6 (incluida la repetición tras la entrega); contrato; e2e |
| 7 | Ubicación ausente | relay 7–8; contrato «location» |
| 8 | Ubicación inválida | relay 7–8; contrato; unitarias |
| 9 | Clasificación automática | contrato (marca, memoria, regla aprendida); unitarias de comercios |
| 10 | NEEDS_REVIEW | contrato; e2e («Por revisar» → Confirmar) |
| 11 | AUTO_CONFIRMED | contrato; e2e (regla aprendida) |
| 12 | Rate limit | relay 12 (por token, por IP con fallos, emparejamiento) |
| 13 | Aislamiento entre usuarios | relay 13; contrato «user A's token or integration…» |
| 14 | Token sin acceso a otros endpoints | relay 14; contrato «a Shortcut token can import… and do nothing else» |

## 7. Tarjeta → cuenta y atajo instalable

- **Tarjeta.** El atajo puede mandar `card` con el nombre de la tarjeta en Wallet (la propiedad «Tarjeta o pase» / *Card or Pass* de la entrada; nunca su número). En **Configuración → Integraciones → iOS Shortcuts → Tarjetas de Wallet** cada tarjeta vista se asigna a una cuenta; al asignarla, sus compras ya registradas se mueven. Sin `card`, o con una tarjeta sin asignar, la compra va a la cuenta predeterminada. Se compara sin mayúsculas, acentos ni espacios repetidos.
- **`eventId` es opcional.** Si el atajo no lo manda, el relay le pone uno (`srv-…`); la deduplicación secundaria (mismo monto y comercio en 2 min) evita el doble registro de una ejecución repetida.
- **Atajo instalable.** Un administrador crea en su iPhone el atajo «Siena · Apple Pay» (atajo normal, que recibe la transacción), marca el encabezado `Authorization` como *pregunta de importación* y lo comparte con «Copiar enlace de iCloud» (iOS quita el valor del token al compartir). Pega el enlace en la misma pantalla, sección «Compartir el atajo (administrador)»; se guarda en el relay (`server_settings`, `PUT /api/auth/v1/settings/shortcut`, solo `https://www.icloud.com/shortcuts/<32 hex>`) y se publica en `GET /api/shortcuts/v1/health`. Al conectar o regenerar el token, Siena ofrece «Copiar token e instalar atajo». La automatización Wallet no se puede importar y un atajo normal no recibe el tipo «transacción»: cada persona crea la automatización con «Diccionario» (amount, merchant, card de la Entrada del atajo) + «Ejecutar atajo» con ese diccionario como entrada.
