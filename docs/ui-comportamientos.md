# Comportamientos de la interfaz (app / PWA)

Reglas que no deben romperse al cambiar pantallas. Los errores ya ocurridos en producción están en [`AGENTS.md`](../AGENTS.md).

## Barra inferior persistente

`features/app-tab-bar.tsx` (`AppTabBar`: Inicio, Movimientos, +, Presupuesto, Más). En las pestañas la dibuja el navegador de pestañas; en las **secciones** que se abren desde ellas (Inversiones, Herramientas, lista de seguimiento, acciones, activos, cuentas, deudas, metas, calendario, estadísticas, recurrentes, seguro para gastar) la dibuja `src/app/_layout.tsx` debajo del `Stack` (`SECTIONS` + `showsTabBar`). Los formularios (`/new`, `/edit`) y los modales no la llevan. Si agregas una sección nueva, añádela a `SECTIONS`. Mantén `cardStyle: { flex: 1, overflow: 'hidden' }` (ver `AGENTS.md`, error 2).

## Botón Inicio

Tocar «Inicio» estando en Inicio: si la pantalla está desplazada hacia abajo, sube al tope; si ya está arriba (o con un segundo toque), refresca. **Sin aviso ni texto**: solo la rueda verde de «desliza para actualizar» (`PullIndicator` solo dibuja un `ActivityIndicator`). Implementación: `ui/pull-refresh.tsx` (`usePullToRefresh(scrollRef)` registra un manejador con `atTop/toTop/refresh` y `tapActiveTab()` lo usa) y `app/(tabs)/_layout.tsx` (`press`).

## Avisos (toast)

`ui/feedback.tsx`, `ToastProvider({ aboveTabBar })`: pegado al borde inferior (24 px) y, si hay barra inferior, por encima de ella (96 px). `_layout.tsx` calcula `aboveTabBar` con la ruta. Un aviso no se ve si hay una hoja (`Sheet`) abierta encima: en esos casos confirma dentro de la hoja (ej. «Copiado al portapapeles» en Registros).

## Campos con varias opciones
Usa `Select` / `MultiSelect` (`ui/select.tsx`): campo cerrado + lista al tocar. No muestres listas largas de cuentas, categorías o filtros como chips.

## Campos de texto

`ui/primitives.tsx` (`Input`): de una línea se centra por su altura mínima; **de varias líneas** (`multiline`) lleva relleno vertical y alineación arriba. No agregues `paddingVertical: 0` a un `multiline`.

## Accesibilidad y estados de carga (auditoría UX-001…UX-005)
- **Campos:** un `Input` dentro de un `Field` toma la etiqueta del `Field` como nombre accesible (y el error/ayuda como descripción). Si un `Field` lleva varios `Input`, dale a cada uno su `accessibilityLabel`.
- **Contraste:** `textFaint` es solo para texto de apoyo con 4.5:1 mínimo (`apps/mobile/test/contrast.test.ts` lo comprueba); nada decorativo necesita bajar de ahí.
- **Movimientos:** muestra 300 filas y «Mostrar 300 más»; cambiar búsqueda o filtros vuelve a la primera página.
- **Errores de carga:** `useData` devuelve `reload`. Una pantalla que solo toma `data` se queda en el spinner si la consulta falla: usa `error` y `LoadFailed` (reintentar sin tocar datos). Hoy lo hacen todas las pantallas con carga (si agregas una, usa el mismo patrón: `error: dataError, reload: reloadData` + `<LoadFailed onRetry={reloadData} />`).
- **Códigos de inversión:** las etiquetas en español viven en `features/investment-labels.ts`; los códigos siguen en contratos y logs.

## Pago de tarjeta de crédito

`features/pay-card.tsx` (`PayCardSheet`, abierto desde `accounts/[id].tsx`): periodo (inicio, fin del periodo y «Debo pagar antes del») y «Elige el pago»: pago mínimo, pago para no generar intereses, saldo al corte, saldo actual u otra cantidad. El pago mínimo se captura en el formulario de la tarjeta (campo opcional «Pago mínimo del estado de cuenta», se guarda como `installment` de la cuenta). Cálculos: `creditCardStatement` en el dominio.

## Administración: usuarios

- `app/users.tsx`: lista paginada (25 por página, «Ver más (x de y)»), buscador cuando hay más de 8 usuarios, filtros Todos / Activos / Inactivos / Siena+ (`?filter=plus`).
- `app/admin.tsx`: el recuento de Siena+ cuenta todo usuario activo con plan `PLUS` (administradores incluidos), igual que la lista; la tarjeta y «Usuarios con Siena+» llevan a `/users?filter=plus`.

## Registros

`app/logs.tsx` (solo administradores): búsqueda por una palabra, filtros por categoría y gravedad, hoja de detalle con «Copiar este registro» y «Copiar errores recientes». Diseño y retención: [logging.md](logging.md).

## Inicio por mes o periodo personalizado
Interruptor «Mes / Personalizado» (Desde, Hasta opcional; tocar Ingresos o Gastos abre su desglose) (`app/(tabs)/index.tsx`, `features/home-summary.tsx`: `PeriodSelector`, `periodLabel`, `shiftPeriod`). Se guarda en `siena.home.period`. Por quincena no hay proyección.

## Tarjeta: compras a meses y Apple Pay
Gasto en tarjeta → «Pagar a meses» (`features/transaction-form.tsx`). En la cuenta de la tarjeta: «Compras a meses» (`CardInstallmentsCard`). Integraciones → Atajos de iOS → «Registro automático». Prueba: `apps/mobile/e2e/card-installments.mjs`.

## Presupuestos
Nuevo presupuesto: «Empieza a contar» (Desde hoy / Inicio del periodo). Al editar uno: «Finalizar presupuesto» (queda en «Finalizados» de la pestaña Presupuesto) o «Eliminar» (borra también el historial). Cada tarjeta muestra el rango que cuenta («Del 16 oct al 31 oct»). Detalle en [CHANGELOG](CHANGELOG.md) (2026-10-16).

## Categorías repetidas
Categorías muestra la tarjeta «Categorías repetidas» solo si hay copias sin uso del mismo nombre. «Revisar y limpiar» → hoja de confirmación con los nombres (×n) → quita solo las que nada usa; nunca borra la que ya se usa. Detalle en [CHANGELOG](CHANGELOG.md). Prueba: `apps/mobile/e2e/category-duplicates.mjs`.

## Pruebas de navegador relacionadas

`apps/mobile/e2e/home-tab.mjs` (footer en secciones, botón Inicio, descarga del Excel), `gestures.mjs`, `transitions.mjs`, `quick-plans.mjs`, `logs.mjs`. Las cadenas largas de Siena Agent se corren aparte.

## Inversiones: ventas en conflicto (FIN-002)
Si dos dispositivos venden offline más acciones de las que hay, `Inversiones` muestra «N venta(s) en conflicto». Esa venta no cuenta en la posición ni en el efectivo del broker hasta que la elimines (si es la misma repetida) o corrijas su cantidad (toca la fila). Se decide por el orden canónico de las operaciones (`packages/domain/src/investments/conflicts.ts`); nada se borra solo.

## Autocompletado de tickers
`features/ticker-suggestions.tsx` (`TickerSuggestions`): lista visible bajo el campo de ticker en Comprar acción y en Acciones a monitorear. Muestra tus activos primero, luego el buscador de mercado, y siempre un renglón de estado (buscando / N coincidencias / sin resultados / error / sin servidor). No la reemplaces por un `Select` cerrado: el usuario debe ver lo encontrado mientras escribe. En e2e, usa `getByLabel('Ticker', { exact: true })` (la tarjeta de sugerencias también lleva «tickers» en su etiqueta).

En `trade-form.tsx` el selector «Mis activos» cambia su texto de apoyo (`ownedHint`) cuando el ticker escrito no está en el portafolio: «Este activo aún no está en tu portafolio» (compra) o «No tienes este activo en tu portafolio» (venta).
