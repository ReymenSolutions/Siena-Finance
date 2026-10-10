# Acciones: gráfica, lectura guiada, seguimiento y estudio

Pantallas: detalle de una posición (`/asset/[symbol]`, solo acciones y ETF) y detalle de cualquier acción (`/stock/[symbol]`, tenga o no posición). La lista está en `/watchlist` («Acciones a monitorear», botón en Inversiones).

## Gráfica y estadísticas

- **Servidor:** `GET /api/market/v1/chart?symbol=&range=` (dispositivo emparejado). Rangos `1D 1W 1M 3M 1Y 5Y` (`CHART_RANGES`). Responde `{ chart: PriceChart }`; 404 si no hay serie; 400 si símbolo o rango no valen; 502 si falla el proveedor. Proveedor único: Yahoo (`YahooProvider.getChart`, `apps/relay/src/market.ts`), con caché de 1 minuto por símbolo y rango (`CachedMarket`). No requiere llave.
- **Cliente:** `features/stock-chart.tsx` (tarjeta, pestañas, carga) y `features/price-area.tsx` (gráfica). Si el dispositivo no está emparejado no se muestra; si el servidor no trae la serie dice «Gráfica no disponible». El cliente valida la respuesta (`valid()`): un servidor viejo no puede tumbar la pantalla.
- **Gráfica:** área con eje de precios a la derecha, marcas de hora/día/fecha/mes/año según el rango, línea punteada del cierre anterior en 1D. **Cursor:** arrastrar muestra el punto mientras el dedo está abajo; un toque lo deja fijo (otro toque en el mismo punto lo suelta; cambiar de rango lo quita). El precio y la variación de arriba siguen al cursor. En 1D la variación es contra el cierre anterior; en los demás rangos, contra el inicio del rango.
- **Ocultar:** «Ocultar ▲» esconde toda la tarjeta (precio, gráfica, estadísticas); se recuerda en el dispositivo (`siena.stock.chartOpen`).
- **Pestañas:** Resumen (cierre anterior, apertura, mínimo/máximo del día y de 52 semanas, volumen; salen del `meta` de Yahoo), Técnicos (`technicals()`, `packages/domain/src/market/technicals.ts`: promedios móviles 20/50/200, RSI 14, cambios 1m/3m/1a, volatilidad) y Lectura guiada.
- **Límites:** no hay «Fundamentales» (P/U, utilidad por acción, dividendo): exigen un proveedor con llave. El análisis fundamental de Siena Agent existe pero depende de FMP.

## Lectura guiada (educativa)

`packages/domain/src/investments/guided-reading.ts`. Describe el historial de un año en lenguaje sencillo: tendencia contra promedios, RSI, rendimiento, posición en el rango del año y volatilidad. Cada punto trae «¿Cómo se calculó?» con la fórmula y los números de esa acción, y el glosario «Cómo leer esta gráfica» (`CHART_GLOSSARY`). Es descriptiva: no recomienda comprar ni vender y lo dice. No usa IA.

## Acciones a monitorear

- **Modelo:** `WatchItem` (`packages/domain/src/investments/watchlist.ts`): símbolo, nombre, moneda, `buyBelow`, `sellAbove`, nota, `addedOn`, `notified`, `study`. Vive en `WorkspaceSettings.watchlist`, se sincroniza con la cuenta y entra en el respaldo (`backup/format.ts`). **Migraciones:** SQLite v22 (`watchlist`), Postgres `0016_watchlist.sql`. Máximo 60 acciones.
- **Servicio:** `WatchlistService` (`services.watchlist`): `list`, `add`, `update` (nuevos objetivos rearman el aviso), `remove`, `checkPrices`.
- **Alerta de precio:** `checkPrices` compara precios frescos con los objetivos y publica **una** notificación en la campana por objetivo alcanzado (`dedupeKey watch:<id>:<lado>:<objetivo>`); al salir de la zona se rearma. La notificación abre `/watchlist` (`hrefFor`, `relatedEntityType: 'watch_item'`). Se revisa al abrir la lista y en cada refresco de precios (`refreshMarket` llama `checkWatchlist`); **solo con la app abierta**: no hay aviso con la app cerrada (eso exigiría el monitoreo del servidor de Siena Agent, que depende de FMP).
- **Pantallas:** `/watchlist` (guía «Cómo elegir una acción», buscador, resumen por país/sector/tamaño, tarjetas con distancia a cada objetivo y botones Comprar/Vender cuando se alcanza) y `/stock/[symbol]` (gráfica, Comprar/Vender, «Mis precios objetivo», estudio). Si no hay precios, el aviso dice la razón.

## Estudio de la empresa

`STUDY_CRITERIA` (`watchlist.ts`): país, sector, capitalización (grande/mediana/pequeña), giro, crecimiento histórico y valor neto, cada uno con su pregunta y «¿Por qué importa?». Los llena la persona; Siena no inventa estos datos (exigen una fuente con llave). `studyProgress` cuenta los puntos y `followedMix` resume la lista por país, sector y tamaño.

## Pruebas

- Dominio: `packages/domain/test/watchlist.test.ts`, `technicals.test.ts`.
- Relay: `apps/relay/test/market.test.ts` (proveedor, caché, ruta `/chart` con forma `{ chart }`).
- Almacenamiento: `packages/storage-sqlite/test/*` (lista de migraciones hasta 22).
- Navegador: `apps/mobile/e2e/watchlist.mjs` (lista, estudio) y `e2e/stock-chart.mjs` (cursor, toque fijo, ocultar; necesita el servidor de pruebas `apps/relay/test/e2e-stack.ts`, que ya sirve una serie sintética por rango).
