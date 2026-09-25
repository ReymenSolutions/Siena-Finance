# Investment Engine

`packages/domain/src/investments/engine.ts` (§73–§94, §123).

- **Fuente de verdad:** las operaciones. `replayPositions()` las ordena (fecha local, instante, creación, id) y reconstruye los lotes en cada lectura (§77, §78).
- **Método de costo:** FIFO (§74). La comisión de compra se suma al costo del lote y la de venta se resta del ingreso (§85). En ventas parciales, el costo del lote se prorratea con redondeo bancario. Al consumir el lote completo se retira todo su costo restante, así que no se acumula error.
- **Sin cortos:** vender más de lo que se tiene en cualquier punto del tiempo lanza `INSUFFICIENT_QUANTITY`. Esto incluye ventas fechadas antes de la compra (§152, §153).
- **Borrado histórico:** se rechaza borrar una compra de la que depende una venta posterior. Lo que sí se borra se puede restaurar.
- **Splits:** `STOCK_SPLIT` / `REVERSE_SPLIT` cambian la cantidad y conservan el costo total (§104, §105).
- **Dividendos:** son ingreso de inversión, separados del salario. Van al efectivo del broker, no a «Ingresos» (§84).
- **Precio actual:** `currentPrice()` usa el `PriceSnapshot` manual más reciente o el último precio de operación si es más nuevo, e indica la fuente. Nunca inventa precios (§95, §132).
- **Efectivo del broker:** es el saldo de la cuenta BROKERAGE. Un depósito es una transferencia desde el banco (§86). Una compra que dejaría el efectivo negativo pide confirmar (`INSUFFICIENT_BROKER_CASH`), útil para registrar posiciones previas.
- **Portafolio:** `summarizePortfolio()` da valor, capital, no realizado, realizado, dividendos, comisiones, efectivo y distribución por activo y por tipo. `monthlyContributions()` da las aportaciones del mes (§89).

## Caso de prueba §129 (verificado en `test/investments.test.ts`)

Compra 1 NBIS @ 195 y 1 @ 210 → cantidad 2, capital $405, costo promedio $202.50. Con precio $239: valor $478, no realizado $73, rendimiento 18.02469%. Venta 1 @ 247 → FIFO consume el lote de $195: realizado $52, queda 1 NBIS con costo $210.

Las ganancias se calculan con FIFO y no constituyen asesoría fiscal.
