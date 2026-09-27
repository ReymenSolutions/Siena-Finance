# Alpha 0.3 — Deudas, Metas y Calendario

## Modelo: cuentas con propósito

«Me deben», «Debo» y «Metas» son **cuentas con `purpose`** (`RECEIVABLE`, `LOAN`, `GOAL`), no tablas aparte. El dinero se mueve con los mismos movimientos de siempre, así que balances, patrimonio neto, historial, respaldo y el esquema de Postgres (RLS, llaves compuestas) funcionan sin casos especiales.

| Acción | Movimiento |
| --- | --- |
| Le presté a Juan | Transferencia BBVA → Juan |
| Juan me pagó | Transferencia Juan → BBVA |
| Juan me debe por algo que pagué antes | Ajuste que sube lo que te debe (`ObligationService.addOwed`) |
| Condonar | Ajuste que baja lo que te debe (`writeOff`); baja el patrimonio |
| Me depositaron un préstamo | Transferencia Préstamo → BBVA (la deuda queda negativa) |
| Pago de la deuda | Transferencia BBVA → Préstamo |
| Interés o cargo | Ajuste que sube la deuda (`addOwed`) |
| Aportar / retirar de una meta | Transferencia BBVA ↔ Meta |

Campos nuevos en `accounts` (SQLite v5, Postgres 0005): `purpose`, `target_minor` (meta u original del préstamo), `due_on` (fecha de meta, fecha prometida o fin del préstamo) e `installment_minor` (pago mensual). El día de pago reutiliza `payment_due_day`. Una cuenta con propósito **nunca** cuenta como liquidez (validado en dominio y con un `CHECK` en Postgres), así que no infla «Seguro para gastar».

Patrimonio neto: «Me deben» es su propio grupo de activos (`RECEIVABLES`), las deudas van a `DEBT` y las metas a `SAVINGS`.

## Motor (`engine/obligations.ts`, `engine/calendar.ts`)

- `summarizeReceivables`: lo que falta, prestado, pagado, condonado, fecha prometida y vencido.
- `summarizeLoans`: lo que debes, original, pagado, intereses y cargos, avance, pagos restantes al monto mensual y próximo pago.
- `summarizeGoals`: ahorrado, faltante, avance y cuánto apartar al mes para llegar a la fecha.
- `calendarEvents`: recurrentes (registrados, pendientes o vencidos), cortes y pagos de tarjetas, pagos de deudas (sin duplicar si ya hay una transferencia recurrente a esa deuda), fechas prometidas por deudores, fin de préstamos y fechas de metas.

## App

- **Más → Deudas**, con pestañas «Me deben» y «Debo»; **Más → Metas**; **Más → Calendario**.
- El menú `+` incluye «Me deben».
- En el inicio, «Tu dinero» muestra Me deben, Debo, Metas y Calendario cuando aplican.
- Cada deuda y meta tiene su detalle con acciones, historial, edición y archivado. Una deuda con pago mensual puede «Programar pago mensual» como transferencia recurrente.

Pruebas: `packages/domain/test/obligations.test.ts` y `apps/mobile/e2e/alpha-03.mjs`.
