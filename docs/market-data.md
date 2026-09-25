# Market data (estado Alpha 0.1)

- Siena funciona **sin proveedor de precios** (§95). El precio actual es un `PriceSnapshot` manual que registras en el detalle del activo, o el precio de tu última operación si es más reciente. La fuente siempre se indica.
- Los tipos de cambio también son manuales (Configuración → Tipos de cambio) y tienen fecha de vigencia. Si falta uno, el valor se muestra aparte («sin tipo de cambio») en vez de estimarse.
- `PriceSnapshot.source` ya admite `PROVIDER`. Alpha 0.4 introducirá `MarketDataProvider` (`getQuote`, `getQuotes`, `searchSymbol`, `getHistoricalPrices`, `getExchangeRate`) sin acoplarse a un proveedor concreto (§96), con las API keys solo en el servidor (§221).
