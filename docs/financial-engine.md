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
