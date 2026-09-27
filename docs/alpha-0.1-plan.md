# Siena Alpha 0.1 — Plan (Prompt Maestro V2, §239)

Este documento responde a los 20 puntos de §239 antes de implementar, y registra qué quedó dentro y fuera de Alpha 0.1.

## 1–3. Lectura y contradicciones resueltas

| Tensión | Resolución (el core local-first tiene prioridad) |
| --- | --- |
| Local-first vs. servidor/PWA/sync | En Alpha 0.1 la **fuente de verdad es el SQLite del dispositivo**. El servidor, la PWA y el sync son adaptadores futuros sobre el mismo dominio (`@siena/domain`). El esquema Postgres existe solo como contrato de aislamiento. |
| Single-user vs. multiusuario | El ledger pertenece a un *workspace* (ADR 0001). Hoy hay un usuario local con un workspace personal. |
| «IA para registrar» (§16) vs. Alpha 0.2 = IA | Alpha 0.1 trae un **intérprete determinista local** (reglas, sin red) para el registro rápido («340 gasolina», «NBIS 1 239»). Implementa la misma interfaz `AIProvider.parseTransaction` que usará la IA en 0.2, siempre con confirmación. |
| Menú `+` pide «Hablar» y «Escanear» | Se muestran **deshabilitados con la etiqueta «Alpha 0.2»**. No se simulan funciones inexistentes (§132). |
| «Más» incluye Metas, Deudas y Calendario (Alpha 0.3) | Aparecen en el menú marcados como «Próximamente». Las tarjetas de crédito, que sí son Alpha 0.1, tienen límite, corte y pago. |
| Dividendos, fees y splits (0.3) vs. inversiones de 0.1 | El motor soporta BUY, SELL, DIVIDEND, FEE y STOCK_SPLIT/REVERSE_SPLIT desde ya, porque cambiar el modelo de lotes después sería costoso. La UI de 0.1 expone compra, venta, dividendo y precio manual. |
| Multimoneda completa (0.3) vs. inversiones en USD (0.1) | Cada cuenta tiene su moneda. La conversión a moneda base usa **tipos de cambio manuales** con fecha; si falta un tipo, el valor se muestra aparte como «sin convertir» y nunca se inventa (§132). Cada movimiento en otra moneda guarda `exchangeRate` y `baseAmountMinor` al registrarse (§58). |

## 4–5. Arquitectura y stack

- **Expo SDK 57 + React Native 0.86 + TypeScript + Expo Router.** Cumple mobile-first en iOS y Android con un solo código, y `react-native-web` deja el camino abierto a la PWA (§172). No hay una alternativa claramente superior para este caso: Flutter duplicaría el dominio en Dart y lo alejaría de la API/PWA en TypeScript.
- **expo-sqlite** (API síncrona) como almacenamiento local, detrás del puerto `SqlDriver`, así que la lógica no depende de SQLite (§5).
- **Zod** para validar toda entrada (§17, §152).
- **Dominio puro compartido** (`packages/domain`): sin React ni I/O. Lo reutilizarán la API, la PWA y los Shortcuts (§205, §206).
- **Vitest** para tests del dominio y del adaptador SQLite (`node:sqlite`).

## 6. Estructura de carpetas

```
packages/domain/src
  shared/       ids, money, decimal, dates, errores, validación
  identity/     usuarios, workspaces, roles/scopes
  access/       principal, authorize, AccessContext
  ledger/       cuentas, categorías, etiquetas, movimientos, servicios
  budgets/      presupuestos (modelo, periodos, uso)
  recurring/    reglas recurrentes y ocurrencias
  settings/     ajustes del workspace, tipos de cambio
  investments/  activos, operaciones, motor de lotes FIFO, portafolio
  engine/       saldos, patrimonio, disponible para gastar, estadísticas, búsqueda
  quick-entry/  intérprete local + interfaz AIProvider
  export/       CSV
  testing/      store en memoria + suite de contrato
packages/storage-sqlite    migraciones + SqliteStore
apps/mobile/src
  app/          rutas (Expo Router)
  ui/           design system
  features/     componentes por dominio (movimientos, inversiones…)
  data/         arranque de la base de datos, servicios, contexto React
infra/postgres  esquema del servidor futuro con RLS
```

## 7–8. Modelo de datos y entidades

Ver [data-model.md](data-model.md). Principios:
- **Fuente de verdad:** los movimientos (`transactions`) y las operaciones de inversión (`investment_transactions`). Saldos, posiciones, lotes, costo promedio, patrimonio y disponible se **derivan siempre** (§151, §78).
- Dinero en unidades menores (`bigint`). Cantidades y precios de activos en decimal de punto fijo con **8 decimales** (§121).
- Fechas: `occurredAt` (instante UTC) + `occurredOn` (fecha local del usuario, `YYYY-MM-DD`). Los periodos (mes, quincena, semana) se calculan sobre la fecha local, así un gasto de las 23:30 no cae en otro mes por el huso horario (§154).

## 9. Financial Engine (funciones puras)

`calculateAccountBalance`, `calculateNetWorth`, `calculateLiquidCash`, `calculateSafeToSpend` (con desglose explicable), `calculatePeriodSummary` (ingresos, gastos, neto, por categoría y por comercio, promedio diario, comparación con el periodo anterior), `calculateBudgetUsage`, `upcomingOccurrences` (recurrentes y suscripciones), `searchTransactions`, `findPossibleDuplicates`.

**Disponible para gastar (§11):**
```
LiquidCash    = Σ saldos de cuentas marcadas como líquidas (en moneda base)
ProtectedCash = pagos recurrentes pendientes hasta fin de mes
              + ahorro programado (transferencias recurrentes a cuentas no líquidas)
              + saldo pendiente de tarjetas de crédito
              + reserva protegida (ajuste)
CashCapacity  = LiquidCash − ProtectedCash
BudgetCapacity= restante del presupuesto GLOBAL del periodo (si existe)
Mes           = max(0, min(CashCapacity, BudgetCapacity))
Hoy / Semana / Quincena = Mes × días del horizonte ÷ días restantes del mes
```
Los ingresos futuros **no** se suman: es una cifra conservadora. Las inversiones nunca se incluyen (§13).

## 10. Investment Engine

Las operaciones se reproducen por cuenta y activo, en orden cronológico:
- **BUY** crea un lote. Costo = bruto + comisión (§85).
- **SELL** consume lotes en **FIFO** (§74). Ganancia realizada = (bruto − comisión) − costo de los lotes consumidos. No se permite vender más de lo que se tiene (§152, §153).
- **DIVIDEND** es ingreso de inversión, separado del salario (§84). **FEE** es una comisión suelta.
- **STOCK_SPLIT / REVERSE_SPLIT** ajustan la cantidad sin cambiar el costo total (§104, §105).
- La posición, el costo promedio, el valor y la ganancia no realizada se calculan con el último **precio manual** (`MarketPriceSnapshot`, §95) o, a falta de uno, con el último precio de operación, indicando la fuente.
- El efectivo del broker es el saldo de la cuenta BROKERAGE. Un depósito es una transferencia desde el banco (§86): comprar no reduce el patrimonio, solo convierte efectivo en posición (§60).

## 11–12. Persistencia local y repositorios

`LedgerStore.forWorkspace(ctx)` devuelve un repositorio por entidad, ligado al workspace. `SqliteStore` implementa todos los repositorios con migraciones versionadas (append-only). La misma suite de contrato valida el store en memoria y el de SQLite.

## 13–14. Sync futuro y reutilización desde la API

Todos los registros tienen UUIDv7, `version`, `updatedAt`, `deletedAt` y `originDeviceId`. Los servicios reciben un `AccessContext`, sin importar si la llamada viene de la app, de la API o de un Shortcut. Un endpoint futuro será: autenticar → `authorize()` → servicio. `source = SHORTCUT` ya existe en el modelo.

## 15. Navegación

Tabs: **Inicio · Movimientos · (+) · Presupuesto · Más**.
- `+` abre una hoja con: Gasto, Ingreso, Transferencia, Compra de acción, Venta de acción, Registro rápido (texto), Frecuentes, y Hablar/Escanear (deshabilitados, 0.2).
- **Más:** Inversiones, Estadísticas, Cuentas, Recurrentes y suscripciones, Categorías, Etiquetas, Exportar, Configuración, y Metas/Deudas/Calendario marcados como «Próximamente».
- **Deep links** (§192): `siena://expense/new`, `siena://income/new`, `siena://investment/buy`, `siena://transaction/{id}`, `siena://asset/{SYMBOL}`, `siena://safe-to-spend`. Ninguno ejecuta acciones destructivas; solo abren pantallas.

## 16. Design System

Tokens de color claro y oscuro (§107, §108): fondo cálido, superficies blancas, texto grafito y acento jade. El modo oscuro usa carbón y grafito con dos niveles de superficie y bordes discretos. Componentes: `Screen`, `Card`, `Amount` (respeta el modo privacidad), `MoneyInput` (teclado numérico), `QuantityInput`, `Button`, `ProgressBar`, `TransactionRow`, `InvestmentRow`, `AccountCard`, `BudgetCard`, `MetricCard`, `EmptyState`, `Sheet`, `Toast` (con Deshacer), `SearchInput`, `FilterChip`, `SegmentedControl`, `ListItem`. Los montos siempre llevan signo o texto además del color (§166, §115).

## 17. Seguridad local

- Bloqueo con Face ID, Touch ID o biometría de Android (`expo-local-authentication`), opcional, con relock al volver del background.
- Modo privacidad en tres niveles (§53): el monto se oculta en el componente `Amount`, así que aplica en todas las pantallas.
- Sin credenciales bancarias, CVV ni PIN (§26). Solo los últimos 4 dígitos, opcionales.
- Preferencias sensibles (bloqueo) en SecureStore/Keychain.

## 18. Seguridad remota futura

Ver [security.md](security.md) y el [ADR 0001](adr/0001-multi-user-readiness.md): tokens con scopes ligados a un workspace, RLS, idempotency keys por workspace, rate limiting.

## 19. Estrategia de tests

- Dominio: dinero, decimales, fechas (fin de mes, bisiesto, quincenas), transferencias, tarjetas, reembolsos, ajustes, presupuestos, recurrentes (día 15 y último día), disponible para gastar, patrimonio multimoneda, FIFO con el caso de prueba de §129, splits, ventas parciales, venta mayor a la posición, edición y borrado históricos, intérprete de registro rápido, CSV.
- Persistencia: suite de contrato contra memoria y SQLite, incluido el aislamiento entre usuarios.
- App: typecheck, export web y recorrido con Playwright.

## 20. Fases de Alpha 0.1

1. Dominio del ledger: cuentas extendidas, categorías por defecto, etiquetas, edición, reembolsos, ajustes, fecha local.
2. Presupuestos, recurrentes, ajustes y tipos de cambio.
3. Motores: patrimonio, disponible para gastar, estadísticas, búsqueda, duplicados, CSV.
4. Inversiones: activos, operaciones, FIFO, portafolio y precios manuales.
5. SQLite: migración 2 y repositorios.
6. App: onboarding, tabs, formularios rápidos, dashboard.
7. App: movimientos (búsqueda y filtros), presupuestos, recurrentes, cuentas, categorías, etiquetas.
8. App: inversiones, estadísticas, exportación, configuración, privacidad, bloqueo y deep links.
9. Verificación: tests, typecheck, export web y recorrido en navegador.

## Estado

Verificación: 49 tests de dominio y 14 de SQLite (incluida la suite de aislamiento en ambos stores), typecheck estricto en todos los paquetes, migraciones de Postgres con RLS verificadas en Postgres 16, y un recorrido e2e en navegador (`apps/mobile/e2e/smoke.mjs`) sin errores de consola.

### Hecho en Alpha 0.1

Todas las funciones de «SIENA ALPHA 0.1 — CORE» (§133): onboarding, dashboard, cuentas, efectivo, movimientos, gastos, ingresos, transferencias, categorías, etiquetas, búsqueda, registro rápido, presupuestos, recurrentes, estadísticas básicas, Disponible para gastar, local-first, modo oscuro y claro, seguridad básica, exportación CSV, tests financieros. De inversiones manuales: cuentas brokerage, activos, BUY, SELL, fracciones, lotes, costo promedio, posición, ganancia realizada y no realizada, registro rápido de compra y venta, precio manual e integración al patrimonio.

Gestos (§112): en las listas de movimientos, deslizar a la izquierda elimina (con Deshacer), deslizar a la derecha edita y mantener presionado abre acciones rápidas. Las mismas acciones están disponibles para lectores de pantalla.

Resumen financiero en PDF (§57): Exportar → «Generar PDF» (mes, mes anterior o año). En el teléfono genera y comparte un PDF; en la web abre el diálogo de impresión con «Guardar como PDF».

Backup JSON y restauración (§56): ver [local-first.md](local-first.md#copia-de-seguridad-56).

Convertir en recurrente: desde el detalle de un gasto, ingreso o transferencia se crea la regla con los datos del movimiento, y ese movimiento queda vinculado como la ocurrencia de su fecha (misma transacción atómica), así que no aparece como pendiente ni se descuenta dos veces del disponible. El menú `+` se personaliza en Configuración → Menú + (orden y acciones visibles).

Adelantado de fases posteriores porque el modelo lo requería: dividendos, comisiones, splits, suscripciones, multimoneda con tipos manuales, auditoría y detección de duplicados.

### Pendiente o fuera de alcance de 0.1

| Tema | Estado |
| --- | --- |
| IA (texto libre, voz, OCR de recibos, asistente, insights) | Hechos con el servidor Siena: ver [ai-system.md](ai-system.md). |
| Metas, deudas, calendario, proyección de fin de mes | Hechos: ver [alpha-0.3.md](alpha-0.3.md). La proyección de fin de mes se adelantó al inicio. |
| Precios y tipos de cambio en línea | Hechos con el servidor Siena: ver [market-data.md](market-data.md). |
| Sincronización entre dispositivos | Hecha, cifrada de extremo a extremo con el servidor Siena: ver [ADR 0002](adr/0002-encrypted-sync.md). |
| Guía de Atajos con imágenes | Hecha con ilustraciones de cada pantalla de Atajos dentro de la app (no hay capturas reales de iOS en este entorno). |
| Espacios compartidos | Hechos: crear un espacio, invitar con un mensaje de un solo uso, ver quién registró cada movimiento, quitar miembros o salir. Ver la adenda de [ADR 0002](adr/0002-encrypted-sync.md). |
| PWA instalable sin conexión | Hecha: service worker (`apps/mobile/public/sw.js`) que guarda la app al abrirla; después abre y registra sin Internet. Configuración muestra cómo instalarla. |
| Notificaciones push del sistema, widgets, App Intents | Requieren un development build o build de producción (no funcionan en Expo Go). Ya existen: el centro de notificaciones dentro de la app; el relay HTTPS para Atajos de iOS, que registra compras de Apple Pay sin abrir Siena ([apple-pay-shortcuts.md](apple-pay-shortcuts.md)); y Gasto rápido ([shortcuts.md](shortcuts.md)). Las push remotas necesitan un development build. El proyecto ya está listo para compilarlo con EAS (perfiles, ícono, pantalla de arranque, `expo-dev-client`): ver [native-build.md](native-build.md). |
| Bloqueo biométrico en la web | Hecho con WebAuthn (Face ID, huella o Windows Hello del equipo). |
| Probado en dispositivo físico iOS/Android | No en este entorno. Se verificó el build web; los módulos nativos (biometría, haptics, compartir) necesitan un development build. |
| Recurrentes y presupuestos entre monedas distintas | Hechos. Los presupuestos convierten gastos en otra moneda con el tipo de cambio del día (o el último conocido si se agregó después). Las transferencias recurrentes entre monedas calculan lo que llega con el tipo de cambio de ese día; si no hay tipo de cambio, piden agregarlo. |
