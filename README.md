# Siena

Finanzas personales simples, inteligentes y privadas. Local-first, privacy-first y con lógica financiera determinista: *LLM para lenguaje, código para dinero*.

## Estado: Alpha 0.1

App móvil (iOS, Android y web) construida con Expo SDK 57, React Native y TypeScript. Los datos viven en SQLite en tu dispositivo.

**Incluye**
- Onboarding corto; cuentas (efectivo, débito, banco, ahorro, tarjeta de crédito con límite, corte y pago, brokerage, wallet).
- Movimientos: gasto, ingreso, transferencia (también entre monedas), reembolso y ajuste de saldo. Tienen edición, eliminación con Deshacer, duplicado, etiquetas y notas.
- Registro rápido offline («340 gasolina», «Gasté 250 de Uber y 430 cenando», «NBIS 1 239»), frecuentes, memoria de comercios y aviso de duplicados.
- Dashboard: patrimonio, liquidez, **Disponible para gastar** (hoy, semana, quincena, mes) con «¿Cómo se calculó?», resumen del mes, inversiones, presupuestos, próximos pagos y movimientos recientes.
- Presupuestos (global o por categorías; semanal, quincenal, mensual, trimestral, personalizado) con umbrales y proyección neutral.
- Recurrentes (incluye quincenas 15 y último día) y suscripciones con total mensual y anual.
- Inversiones manuales: compra y venta rápidas (por cantidad o monto), fracciones, lotes FIFO, costo promedio, ganancia realizada y no realizada, dividendos, comisiones, splits, precio manual, portafolio y distribución.
- Estadísticas: periodo, categorías, comercios, comparación y últimos 6 meses. Búsqueda global y filtros.
- Categorías y etiquetas editables, exportación CSV, modo claro y oscuro, privacidad de 3 niveles, bloqueo biométrico y deep links (`siena://expense/new`, `siena://investment/buy`, `siena://safe-to-spend`, …).
- Arquitectura lista para multiusuario, API y sync ([ADR 0001](docs/adr/0001-multi-user-readiness.md)).

Lo que queda fuera de 0.1 está en [docs/alpha-0.1-plan.md](docs/alpha-0.1-plan.md#estado).

## Estructura

```
packages/domain          reglas financieras, servicios, motores (TypeScript puro)
packages/storage-sqlite  migraciones + SqliteStore
apps/mobile              app Expo (Expo Router, expo-sqlite)
infra/postgres           esquema del servidor futuro con Row-Level Security
docs/                    arquitectura, modelo, motores, seguridad, decisiones
```

## Desarrollo

```sh
pnpm install
pnpm check                  # typecheck + lint + tests
cd apps/mobile && pnpm start
```

Más detalles en [docs/development.md](docs/development.md).

## Documentación

[Arquitectura](docs/architecture.md) · [Modelo de datos](docs/data-model.md) · [Financial Engine](docs/financial-engine.md) · [Investment Engine](docs/investment-engine.md) · [Local-first](docs/local-first.md) · [Seguridad](docs/security.md) · [Design System](docs/design-system.md) · [Siena AI](docs/ai-system.md) · [Market data](docs/market-data.md) · [Despliegue](docs/deployment.md) · [Plan Alpha 0.1](docs/alpha-0.1-plan.md) · [Registro de cambios](docs/CHANGELOG.md) · [Acciones y seguimiento](docs/acciones-seguimiento.md) · [Exportar a Excel](docs/exportar-excel.md) · [Comportamientos de la interfaz](docs/ui-comportamientos.md) · [Registros](docs/logging.md) · [Siena Agent](docs/siena-agent/UI.md)
