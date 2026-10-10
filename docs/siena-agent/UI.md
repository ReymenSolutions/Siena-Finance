# Siena Agent: interfaz

Rediseño de presentación del 2026-10-10. **No cambia** lógica, rutas, esquemas ni servidor. Entrada: el logo de Siena en Inicio (`ui/SienaAgentLauncher.tsx`, `openSienaAgent({ source: 'HOME' })`) sigue abriendo `/agent`; no lo modifiques.

## Chat (`/agent`)

- **Cabecera:** «Hablas sobre …» y la aclaración «Abrir esta pantalla no usa IA. Solo se usa cuando envías un mensaje.» (se mantiene la garantía de 0 tokens al abrir, recuperar o preparar un borrador). Cuentas de inversión como chips.
- **Mensajes:** burbujas (`features/agent-ui.tsx`, `Bubble`): tuyos a la derecha, de Siena a la izquierda con sus secciones, advertencias y una línea «Datos … · IA …». La evidencia queda plegada en «Ver de dónde salió».
- **Sugerencias:** chips que llenan el cuadro de texto y **nunca envían solos**; la que está en el cuadro de texto se marca en verde (seleccionada), igual que las cuentas; tras una respuesta se muestran sus `followUpSuggestions`.
- **Compositor fijo** abajo: `Mensaje para Siena` y `Enviar a Siena` conservan su nombre accesible (lo usan los e2e).
- **Acciones con confirmación** (alerta, guardar oportunidad, propuestas): siguen exigiendo vista previa y confirmación exacta. La tarjeta «Confirmar acción» queda visible; «Avisarme si el precio cambia» aparece cuando hay un activo y cuentas elegidas.
- **«Más opciones»** (plegable): Ver portafolio local, Investigar una acción, Conversaciones anteriores, Reintentar conexión, Eliminar conversación (con confirmación y aviso de que no toca tus datos ni la auditoría).
- **Etiquetas en español:** `DATA_QUALITY`, `AI_STATE`, `RECOMMENDATION` en `agent-ui.tsx` traducen los estados del esquema (`dataQualityState`, `aiState`, `recommendation`); los códigos no se muestran.

## Herramientas (`/investment/intelligence`)

Pantalla «Herramientas de inversión» (botón en Inversiones). Tres grupos por intención: *Revisar lo que tengo* (Mi portafolio, Mis tesis), *Encontrar y estudiar* (Investigar una acción, Buscar oportunidades) y *Vigilar y planear* (Alertas, Escenarios, Análisis avanzado, Historial de recomendaciones). «Preguntar a Siena» (antes «Ask Siena») está arriba y en cada pantalla de inversión.

## Nombres de pantallas

Portafolio → «Mi portafolio», Thesis → «Mi tesis / Mis tesis», Opportunities → «Oportunidades», Monitoring → «Alertas», Research → «Investigación» / «Investigación temática», Asset Research → «Investigar una acción».

## e2e

Selectores actualizados en `agent-chat.mjs`, `agent-availability.mjs`, `advanced.mjs`, `investment-thesis.mjs` y `portfolio-intelligence.mjs`: `IA no disponible`, `Preparar alerta`, `Reintentar conexión`, `Más opciones` (abrir antes de `Eliminar conversación` y `Ver portafolio local`), `Mi portafolio`, `Mis tesis`, `Análisis avanzado`, `Investigar una acción`, `Historial de revisiones`. Las cadenas completas **no se corrieron** tras el rediseño (duran más de 25 minutos): hay que correrlas antes de cerrar.

## Pendiente (segunda etapa)

Códigos en inglés visibles en Oportunidades, Alertas, Tesis y Portafolio detallado (`UNKNOWN`, `WATCHING`, `DISMISSED`, `PRICE_BELOW`, `USER_CREATED`, «0 tokens», «Evaluar LOCAL»…). Traducirlos exige actualizar los e2e que los comprueban (`opportunity-scout`, `monitoring`, `investment-thesis`, `advanced`) y correrlos completos.
