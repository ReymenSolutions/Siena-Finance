# Financial Engine

Funciones puras en `packages/domain/src/engine` (§19, §122): sin I/O, sin floats y sin IA. La IA futura solo explicará resultados que vengan de aquí.

| Función | Archivo | Qué calcula |
| --- | --- | --- |
| `calculateAccountBalance` | `balances.ts` | Saldo inicial + efectos de movimientos y operaciones de broker. |
| `calculateNetWorth` / `calculateLiquidCash` | `networth.ts` | Activos − pasivos en moneda base, agrupados en Liquidez, Ahorro, Inversiones, Otros y Deudas. Las cuentas sin tipo de cambio quedan en `unconverted`, nunca se estiman. |
| `calculateSafeToSpend` | `safe-to-spend.ts` | Disponible para gastar (fórmula abajo) con desglose línea por línea. |
| `calculateBudgetUsage` | `budgets/engine.ts` | Gastado − reembolsos por periodo, umbral alcanzado y fecha estimada de rebase al ritmo actual. |
| `pendingOccurrences`, `occurrencesBetween`, `monthlyAmountMinor` | `recurring/engine.ts` | Calendario de recurrentes (15 y último día, fin de mes, bisiestos), pendientes y costo de suscripciones. |
| `calculatePeriodSummary`, `monthlySeries` | `stats.ts` | Ingresos, gastos, neto, por categoría (agrupada en la categoría padre), por comercio, promedio diario y comparación con el periodo anterior. |
| `filterTransactions`, `findPossibleDuplicates`, `frequentTemplates`, `rememberedCategory` | `search.ts` | Búsqueda y filtros (§45–§46), duplicados (§157), frecuentes (§38) y memoria de comercios (§24). |
| `toBase`, `convertMinor` | `fx.ts` | Conversión con tipos manuales vigentes a una fecha. |

## Disponible para gastar (§11)

```
LiquidCash    = Σ cuentas con include_in_liquidity
ProtectedCash = pagos recurrentes pendientes hasta fin de mes (desde cuentas líquidas)
              + transferencias programadas a ahorro/inversión
              + saldo utilizado de tarjetas de crédito
              + reserva protegida
CashCapacity  = LiquidCash − ProtectedCash
Mes           = max(0, min(CashCapacity, restante del presupuesto GLOBAL))
Hoy / Semana / Quincena = Mes × días del horizonte ÷ días restantes del mes
```

Es conservador a propósito: no suma ingresos futuros e ignora el valor de las inversiones (§13). Los pagos recurrentes a una tarjeta no se restan dos veces, porque la deuda de la tarjeta ya cuenta.

## Reglas contables

- Una transferencia no es ingreso ni gasto (§27). Pagar la tarjeta es una transferencia hacia ella, así que el gasto se cuenta una sola vez (§29).
- Un reembolso resta al gasto de su categoría. Un ajuste de saldo registra la diferencia y nunca reescribe el historial.
- Las compras de inversión convierten efectivo en posición: no son gasto y no reducen el patrimonio (§60).
- Cada movimiento en otra moneda guarda el tipo de cambio y el monto base del día en que se registra; cambios posteriores del tipo no lo alteran (§58).

## Tests

`packages/domain/test/ledger-features.test.ts`, `dates-decimal.test.ts` y la suite de contrato cubren: transferencias, tarjetas, reembolsos, ajustes, fin de mes, bisiestos, quincenas, multimoneda, presupuestos, disponible y estadísticas.

## Inicio por periodo (`calculatePeriodOverview`)

`FinanceService.periodOverview(ctx, mes, hoy)` alimenta la pantalla de inicio. Reutiliza los mismos motores que el resto de Siena: resumen del periodo, liquidez y seguro para gastar. No tiene reglas propias.

| Cifra | Definición |
| --- | --- |
| Saldo anterior | Dinero líquido al cierre del mes anterior. |
| Balance disponible | Dinero líquido al cierre del mes, incluidos los movimientos ya registrados con fecha futura dentro del mes. |
| Ingresos / Gastos | `calculatePeriodSummary`: montos en moneda base congelados al registrar; gastos netos de reembolsos, incluidos los de tarjeta. Transferencias e inversiones no son gastos. |
| Otros movimientos | `Balance − (Saldo anterior + Ingresos − Gastos)`: tarjetas aún no pagadas, transferencias a ahorro o inversión, ajustes y saldos iniciales. Se muestra en «¿Cómo se calculó?», nunca se oculta. |
| Disponible % | `Balance ÷ (Saldo anterior + Ingresos)`, acotado a 0–100 %. |
| Seguro para gastar | `calculateSafeToSpend` (solo en el mes en curso): liquidez − pagos recurrentes pendientes − ahorro programado − deuda de tarjetas − reserva protegida, acotado por el presupuesto global. Diario = mensual ÷ días restantes, contando hoy. Un recurrente ya registrado deja de estar pendiente: nunca se descuenta dos veces. |
| Proyección | Balance con lo ya registrado + ingresos recurrentes por llegar − pagos recurrentes pendientes − ahorro programado − ritmo diario variable × días después de hoy. El ritmo variable excluye los recurrentes. Siempre se etiqueta como estimación. |
| Patrimonio neto | `calculateNetWorth`: activos − pasivos, con inversiones, deudas y tipos de cambio. Es una cifra aparte que no se mezcla con las anteriores. |

## Alertas de presupuesto y notificaciones

`evaluateBudgetAlerts` corre dentro de cada escritura que puede cambiar lo que cuenta un presupuesto:

- crear, editar, eliminar o restaurar gastos y reembolsos;
- crear o editar presupuestos.

Evalúa los periodos que contienen las fechas afectadas; si editas la fecha de un movimiento, evalúa el periodo anterior y el nuevo.

- **Umbrales alcanzados:** cada umbral activo con `gastado × 100 ≥ monto × umbral` genera una notificación. Si un solo movimiento cruza varios (de 40 % a 80 %), se registran todos. Si el gasto supera el 100 %, se agrega además «excedido».
- **Una vez por periodo:** cada evento tiene la llave `budget:<id>:<inicio del periodo>:<umbral>`, con índice único por destinatario. Repetirse es imposible a nivel de base de datos. Un periodo nuevo tiene llaves nuevas, así que las alertas vuelven a empezar.
- **Bajar el gasto no retracta nada:** editar o eliminar a la baja no borra alertas enviadas (quedan en el historial) ni permite que el mismo umbral se repita en el periodo.
- **Atómico:** el movimiento y su alerta se confirman juntos o no se guarda ninguno.
