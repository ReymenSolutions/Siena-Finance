# Design System

Dirección: *fintech premium minimalista* (§106). Tokens en `apps/mobile/src/ui/theme.ts`.

| Token | Claro | Oscuro |
| --- | --- | --- |
| `bg` | `#F7F5F0` (crema) | `#0B0D0E` (carbón) |
| `surface` / `surface2` | `#FFFFFF` / `#EFECE6` | `#171A1C` / `#1F2325` |
| `border` | `#E7E2DA` | `#2A2E31` |
| `text` | `#1D2022` (antracita) | `#F4F4F2` |
| `accent` (relleno: botón principal, `+`, barras) | `#A7DF00` (lima) | `#AFFF2F` (lima neón) |
| `accentPressed` (estado presionado) | `#95C900` | `#9CE621` |
| `accentText` (texto sobre `accent`, siempre oscuro) | `#1D2022` | `#1D2022` |
| `accentSoft` (chips seleccionados) | `#EFF8D1` | `#223015` |
| `accentInk` (acento como texto, iconos, bordes) | `#587300` (5.0:1) | `#AFFF2F` (15.9:1) |
| `positive` (ganancias e ingresos, nunca el lima) | `#0F7A4B` (familia `#22C77A`, 4.9:1) | `#22C77A` |
| `highlight` (ícono de registro rápido) | `#F2B233` | `#F2B233` |
| `warning` / `negative` | ámbar / rojo suave | variantes claras |

Componentes (`ui/`): `Text`, `Screen`, `Card`, `Row`, `Button`, `IconButton`, `Field`, `Input`, `Chip`/`ChipGroup` (FilterChip), `Segmented`, `ProgressBar`, `ListItem`, `SectionTitle`, `EmptyState`, `Banner`, `Loading`, `Amount`, `MoneyInput`, `QuantityInput`, `Sheet` (BottomSheet), `ConfirmSheet`, `ToastProvider` (con Deshacer) e `Icon` (SVG propio). Filas de dominio (`features/rows.tsx`): `TransactionRow`, `InvestmentRow`, `BudgetCard`.

Reglas:
- El lima es para marca, navegación y acciones. En claro solo se usa como **relleno** con texto antracita (10.3:1): como texto sobre crema no se leería, así que texto, enlaces, iconos y pestaña activa usan `accentInk`.
- Lo financieramente positivo (ganancias, ingresos) usa `positive`, un verde convencional, para no confundirse con la marca.
- Todos los montos pasan por `Amount`, así el modo privacidad (§53) aplica en toda la app.
- El color nunca es la única señal: los flujos llevan signo y los estados llevan texto (§115, §166).
- Áreas táctiles de al menos 44 pt, roles y etiquetas de accesibilidad, `maxFontSizeMultiplier` para respetar el tamaño dinámico sin romper el layout.
- El teclado numérico se abre automáticamente en montos. No hace falta escribir el símbolo de moneda (§161).
