# Gasto rápido y Atajos de iPhone

## Una sola lógica

`QuickExpenseService.record(ctx, input)` (en `@siena/domain`) es el único punto de entrada para registrar un gasto rápido. Lo usan la pantalla **Gasto rápido**, el enlace para Atajos y la futura API. No crea el movimiento por su cuenta: resuelve valores por defecto y llama a `TransactionService.recordExpense`, el mismo camino que el formulario normal. Por eso un gasto registrado desde un Atajo actualiza igual los saldos, el balance disponible, «Seguro para gastar», la proyección, los presupuestos y sus alertas.

| Campo | Obligatorio | Si falta |
| --- | --- | --- |
| `amount` | Sí | — (número, `250` o `250.5`; se guarda en centavos enteros) |
| `concept` | Sí | — («Gasolina», «Café», «Uber»…) |
| `account` | No | Cuenta predeterminada (Configuración) o la primera cuenta líquida. Acepta id o nombre. |
| `category` | No | Sugerida por el concepto: primero la última categoría usada con ese concepto y después las reglas de Siena (Starbucks → Cafetería, Uber → Transporte). Si no hay sugerencia, queda sin categoría. Se puede cambiar después. |
| `currency` | No | La de la cuenta. Si se envía y no coincide, se rechaza con un mensaje claro. |
| `date` | No | Hoy, con la hora actual (`AAAA-MM-DD`). |
| `note` | No | — |

Respuesta:

```json
{ "message": "Gasto registrado correctamente", "detail": "$250.00 MXN · Gasolina" }
```

## Hoy: enlace `siena://gasto-rapido`

Siena es local-first: tus datos viven en el teléfono y todavía no hay servidor. Por eso el Atajo abre la app con un enlace, y la app registra el gasto con la lógica de arriba:

```
siena://gasto-rapido?amount=250&concept=Gasolina
siena://gasto-rapido?amount=89&concept=Café&account=BBVA&category=Cafetería&note=Oficina
```

- Con `amount` y `concept`, se registra al abrir y se muestra «Gasto registrado correctamente · $250.00 MXN · Gasolina», con **Deshacer** y **Editar**.
- Con solo `amount`, la app abre directamente en «¿Qué compraste?».
- Si tienes activado el inicio de sesión con Face ID y Siena estaba cerrada (o más de 30 s en segundo plano), se pide antes de registrar nada. Siempre ves la confirmación con **Deshacer**, así que un enlace que no esperabas nunca pasa desapercibido.
- El movimiento queda con origen «Shortcut».

### Crear el Atajo

En la app **Atajos**, toca **+** y agrega estas acciones:

1. **Solicitar entrada**. Tipo: **Número**. Pregunta: «¿Cuánto gastaste?». Así iOS muestra el teclado numérico.
2. **Solicitar entrada**. Tipo: **Texto**. Pregunta: «¿Qué compraste?».
3. **Texto**: `siena://gasto-rapido?amount=` + *Entrada proporcionada (1)* + `&concept=` + *Entrada proporcionada (2)*.
4. **Codificar URL** del texto anterior (para acentos y espacios). Si tu versión de iOS no la ofrece, usa **URL** con el texto.
5. **Abrir URL**.

Nómbralo «Gasto rápido». Puedes lanzarlo con Siri, desde el botón de acción o desde un widget.

En Expo Go (desarrollo), el esquema es el del servidor: `exp://<host>/--/gasto-rapido?amount=250&concept=Gasolina`.

## Sin abrir la app: relay de Siena

La integración **Apple Pay y Atajos** (`docs/apple-pay-shortcuts.md`) ya envía compras por HTTPS a `POST /api/shortcuts/v1/transactions`, sin abrir Siena. Usa un token de atajo que solo sirve para eso. El mismo token sirve para el atajo manual «Gasto rápido», con `"paymentMethod": "MANUAL"`, y el enlace `siena://gasto-rapido` sigue disponible para quien no tenga servidor.

## Después: API sobre el ledger del servidor

Con el servidor de Alpha 0.5, el mismo servicio quedará detrás de un endpoint:

```
POST /v1/quick-expense
Authorization: Bearer <token del dispositivo>
{ "amount": 250, "concept": "Gasolina" }
→ 201 { "message": "Gasto registrado correctamente", "detail": "$250.00 MXN · Gasolina" }
```

El Atajo usará **Obtener contenido de URL** (POST JSON) y **Mostrar resultado** con `message` y `detail`.

La seguridad ya está resuelta en el dominio:

- **Token acotado:** es un token de API (`principalFromApiToken`) atado a un solo espacio y con el permiso `transactions:write` únicamente. Puede registrar gastos, pero no leer tus movimientos ni tus saldos (hay prueba de esto).
- **Revocable y con caducidad:** un token revocado, vencido o de un miembro dado de baja deja de funcionar.
- **Ningún secreto en el Atajo** más allá de ese token, que se genera y revoca desde Siena. El servidor guarda solo su hash.
- **Aislamiento en Postgres:** RLS por espacio (`infra/postgres`).

Una opción nativa (App Intents) también podrá llamar al mismo servicio cuando exista un development build.
