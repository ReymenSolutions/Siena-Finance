# Design System

Dirección: *fintech premium minimalista* (§106). Tokens en `apps/mobile/src/ui/theme.ts`.

| Token | Claro | Oscuro |
| --- | --- | --- |
| `bg` | `#F7F6F3` (blanco cálido) | `#0C0D0E` (carbón) |
| `surface` / `surface2` | `#FFFFFF` / `#F0EEE9` | `#16181A` / `#1E2124` (dos niveles de profundidad) |
| `text` | `#1D2125` (grafito) | `#F1F1EE` |
| `accent` | `#0F766E` (jade) | `#2DD4BF` (jade luminoso) |
| `positive` / `warning` / `negative` | verde / ámbar / rojo suave | variantes claras |

Componentes (`ui/`): `Text`, `Screen`, `Card`, `Row`, `Button`, `IconButton`, `Field`, `Input`, `Chip`/`ChipGroup` (FilterChip), `Segmented`, `ProgressBar`, `ListItem`, `SectionTitle`, `EmptyState`, `Banner`, `Loading`, `Amount`, `MoneyInput`, `QuantityInput`, `Sheet` (BottomSheet), `ConfirmSheet`, `ToastProvider` (con Deshacer) e `Icon` (SVG propio). Filas de dominio (`features/rows.tsx`): `TransactionRow`, `InvestmentRow`, `BudgetCard`.

Reglas:
- Todos los montos pasan por `Amount`, así el modo privacidad (§53) aplica en toda la app.
- El color nunca es la única señal: los flujos llevan signo y los estados llevan texto (§115, §166).
- Áreas táctiles de al menos 44 pt, roles y etiquetas de accesibilidad, `maxFontSizeMultiplier` para respetar el tamaño dinámico sin romper el layout.
- El teclado numérico se abre automáticamente en montos. No hace falta escribir el símbolo de moneda (§161).
