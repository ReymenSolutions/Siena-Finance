# Siena IA (Alpha 0.2)

- **Sin IA sigue funcionando todo**: el registro rápido usa el intérprete local determinista (`LocalRuleProvider`), sin red.
- **IA en la nube es opcional y está apagada por defecto.** Se activa en Configuración → Servidor Siena, con el teléfono emparejado a tu servidor. La clave de Anthropic (`ANTHROPIC_API_KEY`) vive **solo en el servidor**; el teléfono nunca la ve.
- **Nada se registra solo** (§23, §99): toda salida del modelo se valida con los esquemas de Siena en el servidor y otra vez en el teléfono, y el usuario confirma antes de guardar.

## Funciones

| Función | Qué se envía | Endpoint |
| --- | --- | --- |
| Registro por frase («Interpretar con IA») | el texto, la fecha de hoy, la moneda y los nombres de tus categorías y activos | `POST /api/ai/v1/parse` → `ParseResult` |
| Dictar a Siena | lo mismo: se dicta con el micrófono del teclado y se interpreta igual | — |
| Escanear recibo | la foto (JPEG/PNG/WebP, ≤ 3 MB) y los nombres de tus categorías de gasto | `POST /api/ai/v1/receipt` → gasto sugerido + artículos |
| Pregúntale a Siena | la pregunta, la conversación en pantalla y un **resumen** calculado en el teléfono (totales del mes y del anterior, categorías, comercios principales, patrimonio por grupo, presupuestos, pagos pendientes, metas y deudas). Nunca movimientos uno por uno, notas ni números de cuenta; el usuario puede ver exactamente qué se envía | `POST /api/ai/v1/ask` → respuesta |

Nada se guarda en el servidor ni se registra en sus logs (solo método, ruta y estado). Límites: 10 consultas por minuto y 300 por día por teléfono; cuerpos de 16 KB (texto), 32 KB (preguntas) y 4 MB (recibos).

## Servidor (`apps/relay/src/ai.ts`)

- SDK oficial `@anthropic-ai/sdk`, modelo `claude-opus-5` (configurable con `SIENA_AI_MODEL`), salidas estructuradas (`messages.parse` + `betaZodOutputFormat`) y *fallback* del lado del servidor (`fallbacks: "default"`) cuando el modelo declina; un rechazo final llega a la app como `422`.
- La salida del modelo pasa por `toParseResult` / `toReceiptResult`: montos decimales, fechas válidas (un recibo con fecha futura usa hoy), categorías solo de tu lista y del tipo correcto, confianza acotada; lo que no valida va a «no entendido». Un recibo siempre requiere revisión.
- Las instrucciones escritas dentro de una imagen se ignoran: solo se extraen datos, y el resultado sigue pasando por la confirmación del usuario.
- `AiEngine` es la interfaz; las pruebas y la pila e2e usan un motor simulado (`apps/relay/test/ai.test.ts`, `apps/mobile/e2e/alpha-02.mjs`).

El asistente no da asesoría de inversión personalizada ni recomienda comprar o vender valores.
