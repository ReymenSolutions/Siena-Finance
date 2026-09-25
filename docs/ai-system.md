# Siena AI (estado Alpha 0.1)

Principio: **LLM para lenguaje, código para dinero** (§19).

- `quick-entry/ai-provider.ts` define `AIProvider` y los esquemas Zod de salida (`ParseResult` con `confidence`, `needsReview` y `reasons`). Nada se guarda desde texto libre de un modelo (§17, §23).
- Alpha 0.1 incluye solo `LocalRuleProvider`: un intérprete **determinista y offline**, no IA. Reconoce frases en español como «340 gasolina», «Recibí 18 mil de nómina», «Ayer gasté 780 en HEB», «Gasté 250 de Uber y 430 cenando», «NBIS 1 239», «Compré una NBIS a 239 dólares» o «Compré $200 de META a 700».
- Lo incierto se marca para revisión y nunca se registra solo: categoría desconocida, activo por nombre, precio pendiente, «¿$500 o 500 acciones?» (§68, §100). La UI siempre muestra una vista previa y pide confirmación (§99).
- La memoria de comercios (§24) usa la categoría usada por última vez con ese comercio; tiene prioridad sobre las palabras clave predeterminadas.
- Alpha 0.2 añadirá proveedores remotos (Anthropic, OpenAI, local…) detrás de la misma interfaz, con el ajuste «Procesamiento IA en nube» y envío mínimo de datos (§124).
