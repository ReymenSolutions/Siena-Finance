# Datos de mercado (Alpha 0.4)

Siena funciona sin proveedor de precios (§95): si no hay servidor conectado, el precio actual es el último manual o el de tu última operación, y los tipos de cambio son los que registras.

## Con tu servidor Siena conectado

```
Teléfono ──(credencial de dispositivo)──▶ Servidor Siena /api/market/v1 ──▶ proveedores
                                          (claves solo aquí, caché, límites)
```

- **App → Configuración → Servidor Siena**: se empareja una vez con el código `SIENA_RELAY_PAIRING_CODE` (el mismo emparejamiento sirve para Apple Pay/Atajos). La credencial vive en el llavero.
- Al abrir el inicio o Inversiones (como máximo cada 15 minutos, o con «Actualizar») se consultan:
  - precios de tus posiciones abiertas y favoritos → `PriceSnapshot` con `source: 'PROVIDER'`, **uno por activo por día** (las actualizaciones del mismo día lo sobrescriben);
  - tipos de cambio de las monedas que usan tus cuentas, activos y recurrentes → `ExchangeRate` con `source: 'PROVIDER'`, uno por moneda por día.
- Se rechaza una cotización en otra moneda que la del activo. Si el proveedor falla, se conservan los últimos valores (`UNAVAILABLE`).
- Formulario de compra: busca por nombre de la empresa y ofrece «Usar» el precio de mercado.
- Un tipo de cambio manual registrado el mismo día después del automático tiene prioridad ese día.

## Servidor (`apps/relay/src/market.ts`)

| Dato | Proveedor | Clave |
| --- | --- | --- |
| Cotizaciones y búsqueda | Finnhub (`SIENA_MARKET_FINNHUB_KEY`), si hay clave | gratuita en finnhub.io |
| Cotizaciones y búsqueda sin clave | Yahoo Finance (endpoints públicos `chart` y `search`; EE. UU., BMV con `.MX`, ETF) | no |
| Respaldo sin clave | Stooq (cierre diario, EE. UU.; sin búsqueda) | no |
| Tipos de cambio | Frankfurter (referencia del BCE) | no |

Endpoints (solo con `Authorization: Device …`, 30 consultas por minuto por teléfono): `GET /api/market/v1/quotes?symbols=META,MSFT`, `/search?q=meta`, `/fx?base=MXN&currencies=USD,EUR`. Caché: cotizaciones 60 s, búsquedas 1 h, tipos de cambio 6 h. Se consultan en ese orden: lo que un proveedor no encuentra (o todo, si falla) se pide al siguiente, y cada falla queda en el log del relay (`docker logs siena-relay | grep market`) sin URL ni clave. Si ninguno responde, la app recibe `502` sin detalles. `SIENA_MARKET_ENABLED=0` lo desactiva.

Interfaz en el dominio: `MarketDataProvider` (`getQuotes`, `searchSymbol`, `getExchangeRates`, `getHistoricalPrices` opcional) y `MarketService` (`refreshQuotes`, `refreshRates`, `search`). Cambiar de proveedor no toca la app (§96).

Los adaptadores se probaron con respuestas simuladas con el formato documentado de cada proveedor; este entorno no tiene salida a esos servicios. Yahoo y Stooq no son APIs oficiales: pueden cambiar sin aviso, por eso van en cadena y con log.
