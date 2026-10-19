# Registro de cambios

Cada cambio de producto, servidor o despliegue se anota aquí (más reciente primero), con qué se tocó, cómo se probó y qué hay que hacer al desplegar. Los detalles viven en el documento enlazado. Siena Agent tiene además su propio historial en [siena-agent/CHANGELOG.md](siena-agent/CHANGELOG.md).

Despliegue (siempre): `cd /opt/siena && ./deploy/siena/update.sh`, y cerrar y volver a abrir la PWA en el iPhone.

## 2026-10-19

### Remediación de la auditoría (`docs/auditoria-siena/`, ver `REMEDIACION.md`)
- **DEP-001 (seguimiento):** `node-forge` y `braces` no tienen versión parcheada (solo en la herramienta de build de Expo, fuera de los bundles): se ignoran por ID en `pnpm.auditConfig` y nuevo script `pnpm audit:prod` (falla ante cualquier aviso nuevo de nivel alto). Sin cambios de dependencias ni de lockfile.
- **OPS-003:** nuevo vigilante `deploy/siena/watchdog.sh` (+ `install-watchdog-cron.sh`): avisa fuera del servidor si un contenedor no está sano, el respaldo es viejo o el disco se llena, y manda un latido. **Al desplegar:** instalarlo con `./deploy/siena/install-watchdog-cron.sh` y tus variables (guía en `docs/deployment.md`). Prueba: `watchdog-script.test.ts`.
- **AUTH-002 (herramienta):** `reseal.mjs` en la imagen del relay cifra las filas guardadas en claro (`p.`) con la clave existente, verificando cada una; informa sin cambiar nada por omisión. Procedimiento en `docs/deployment.md`. **Al desplegar:** reconstruir la imagen (`update.sh`); no hay migraciones. Prueba: `reseal.test.ts`.
- **FIN-002:** dos dispositivos que venden offline la misma acción ya no bloquean la sincronización: se conservan ambas ventas y la que sobra (la posterior en el orden canónico) queda «en conflicto» —no cuenta en posición ni efectivo— hasta que la eliminas o corriges desde Inversiones. Estado derivado: sin migraciones ni cambios de relay. Pruebas: `audit-fin-sync-conflict.test.ts`; e2e `investment-conflict.mjs`.
- **FIN-006:** una cotización anterior a un split se lleva a la base actual al valorar (`PositionState.splits`, `toCurrentBase`); un split por sí solo ya no cambia el valor ni crea ganancia. Prueba: `packages/domain/test/audit-fin-splits.test.ts`. Sin migraciones ni variables nuevas; no se reescriben cotizaciones guardadas. No cambia el dictamen NO-GO.
- **FIN-003:** un split que deja una fracción con costo y sin acciones se rechaza hasta registrar la venta real de la fracción; en historiales existentes ese costo se conserva aparte (`residualCostMinor`, aviso en el activo) y no contamina ventas posteriores. Política contable de reconocimiento: pendiente de decisión. Pruebas en `audit-fin-splits.test.ts`.
- **AUTH-002:** en producción el relay no arranca sin `SIENA_SECRET_KEY` (antes solo con Agent activo), para no guardar filas personales en claro (`apps/relay/src/key-policy.ts`, prueba `key-policy.test.ts`). **Al desplegar:** confirma que `deploy/siena/.env` tiene la clave existente; si faltaba, el relay se detendrá hasta ponerla (no generes otra si ya hay datos). Recifrado de filas `p.` heredadas: pendiente, sin ejecutar.
- **AI-001 (parcial):** todas las inferencias de Siena Agent suman su uso una vez al agregado de tokens de Administración (antes solo Chat); la cuota mensual de Agent sigue siendo una decisión pendiente. Prueba: `agent-enforcement.test.ts`. Sin migraciones.
- **DEP-001 (parcial):** `pnpm.overrides` para `source-map-js`, `decode-uri-component` y `shell-quote` (lockfile actualizado; install, export web, `pnpm -s check` y e2e verificados). `node-forge` y `braces` no tienen versión parcheada: excepción documentada en `REMEDIACION.md` (solo herramientas de build de Expo). **Al desplegar:** `pnpm install --frozen-lockfile`; sin migraciones.
- **OPS-002:** `deploy/siena/backup.sh` rechaza un volumen inexistente, un volumen sin `relay.db` o una base sin las tablas del relay antes de cifrar o borrar copias antiguas (ya no crea una base vacía). Prueba: `apps/relay/test/backup-script.test.ts`. Sin migraciones ni variables nuevas. **Al desplegar:** nada extra; el siguiente respaldo del cron ya valida. Sin probar con Docker real.
- **OPS-001 (sin cerrar):** la restauración integral desde copia externa y la custodia de `SIENA_SECRET_KEY`/llave age/`.env` requieren operador y VPS; checklist en `REMEDIACION.md`. No se mezcló la clave con el respaldo.
- **QAE-002:** la prueba de migración de suscripciones usa `os.tmpdir()` + `mkdtemp` (antes una ruta fija del agente). Solo pruebas.
- **FIN-004:** las mensualidades de una compra a meses suman el principal exacto: la última lleva el residuo (`installmentTotalMinor`, `occurrenceAmountMinor`). **Migraciones:** SQLite v27 (automática al abrir), Postgres `infra/postgres/migrations/0021_installment_total.sql` (columna nula, aplicar antes de desplegar si usas Postgres). Planes existentes no cambian. Pruebas: `audit-fin-installments.test.ts`, `account-sync-old-rows.test.ts`.
- **AUTH-001:** editar un usuario como administrador ya no deja cambios parciales si el servidor rechaza la petición (valida todo antes, aplica en una transacción y avisa por correo después). Prueba en `accounts.test.ts`. Sin migraciones.
- **AUTH-003:** los endpoints `thesis/*` con el módulo apagado responden 503 `agent_module_disabled` (antes 404). Prueba en `thesis.test.ts`. Sin migraciones; el cliente ya distingue 503 de 404.
- **OPS-004:** `GET /api/auth/v1/logs/export` pagina con `after`, `hasMore` y `nextAfter` (antes truncaba en 5000 sin aviso). **OPS-005:** cambios de rol/nombre, borrado de usuario y cambios de retención/holds/exportación registran actor y objetivo (seudónimos) y un diff mínimo en el log AUDIT, sin migración. **OPS-007:** borrar una cuenta borra sus comentarios (texto e imagen). **OPS-008:** el stdout del relay usa la ruta normalizada. Pruebas en `logs.test.ts` y `accounts.test.ts`. OPS-003 y OPS-006 siguen pendientes (operación y política), ver `REMEDIACION.md`.
- **AI-002:** con un módulo de Agent apagado, el Chat ya no prepara ni acepta acciones de ese módulo (503 `agent_module_disabled`; un preview previo se rechaza al aceptar). Lecturas del chat: decisión de política pendiente. **AI-003:** la reevaluación de tesis reúne un periodo por corrida Research retenida para las confirmaciones múltiples; dos descargas del mismo periodo cuentan una. **AI-004:** el uso de la IA legacy se registra con el modelo que respondió (y el pedido aparte). Pruebas: `agent-chat`, `thesis`, `ai`. Sin migraciones.
- **QAE-001:** el smoke usa el selector de categorías real. **UX-001:** los `Input` dentro de un `Field` toman su etiqueta visible como nombre accesible (y error/ayuda). **UX-002:** `textFaint` ≥ 4.5:1 en ambos temas (`apps/mobile/test/contrast.test.ts`, `pnpm --filter @siena/mobile test`). **UX-003:** Movimientos muestra «Mostrando N de M» y «Mostrar 300 más». **UX-004:** `useData` ofrece `reload`; Movimientos y formularios de movimiento muestran «No se pudo cargar» con «Reintentar». **UX-005 (parcial):** etiquetas en español en Scout y Avanzado. Sin migraciones. Probado en la PWA: `smoke`, `category-select`, `card-installments`, `budget-lifecycle`, `ux-accessibility`. **Sin ejecutar:** `advanced`, `opportunity-scout` y los flujos del Agent encadenados (ya estaban rotos por el cambio de chips a listas; ver `REMEDIACION.md`).
- **FIN-005:** la tarjeta de la cuenta muestra «N de M pagos registrados» según los movimientos ligados a cada mensualidad (`installmentStatus`); las vencidas sin pago se ven como vencidas y el plan no desaparece. **FIN-002:** sin cambio de código; prueba que fija el rechazo seguro y opciones documentadas (decisión pendiente). Pruebas: `audit-fin-installments`, `audit-fin-sync-conflict`; e2e `card-installments`. Sin migraciones.

## 2026-10-17

### Presupuestos: «Convertir en recurrente» (mensual, quincenal, personalizado)
Nuevo interruptor en el presupuesto y en «Recomendar presupuesto» (encendido por omisión): el presupuesto se renueva solo, sin crearlo de nuevo. Mensual, quincenal, semanal y trimestral se renuevan por calendario con el mismo monto. **Personalizado** (ahora con «Desde» y «Hasta» como fechas, ya no se escriben a mano; en Recomendar el monto se prorratea por días) se repite con la misma duración, uno tras otro: p. ej. 14–28 oct, luego 29 oct–12 nov… (de quincena a quincena). Apagado, cuenta solo ese periodo y al terminar pasa a «Finalizados» (`budgetEnded`). Cada tarjeta muestra siempre su rango actual. Datos: `Budget.recurring` (nulo = guardado antes: los periodos de calendario se repiten y el personalizado no; SQLite v26, Postgres `0020`, respaldo y `WIRE_DEFAULTS` con nulo). Los presupuestos personalizados ya terminados dejan de salir como activos y pasan a «Finalizados». Límite: el ciclo personalizado es de duración fija en días (15 días no coincide siempre con el día de pago de meses de 30 o 31). Pruebas: `budget-lifecycle.test.ts`, `account-sync-old-rows.test.ts`, e2e `budget-lifecycle.mjs`.

### Presupuesto: «Ver desglose»
Cada presupuesto (activos y finalizados) tiene «Ver desglose ›»: abre la lista de gastos que cuenta en su periodo, del más reciente al más antiguo, con fecha, comercio, cuenta y categoría; los reembolsos restan. `budgetMovements` (dominio) usa la misma regla que «Gastado», así que la lista siempre suma esa cifra. Reutiliza `PeriodBreakdownSheet`. Prueba: `apps/mobile/e2e/budget-lifecycle.mjs`.

### Comprar y vender acciones: listas en lugar de chips
En `features/trade-form.tsx` los chips de «Mis activos», «Coincidencias» (resultados de búsqueda del ticker) y «Tipo de activo» (Acción / ETF) pasan a `Select`; el campo de ticker sigue igual.

### Categorías: selector siempre visible
En los formularios con categoría, los «Frecuentes» siguen como atajos (ahora rotulados) y debajo está siempre el selector «Todas las categorías» (lista de categorías principales; si la elegida tiene subcategorías, abajo aparece «Subcategoría de …»). También pasan a lista: «Dentro de» al editar una categoría y las categorías del negocio en Recomendar presupuesto. `features/pickers.tsx`, `app/categories.tsx`, `app/budget/recommend.tsx`.

### Categorías con subcategoría visible, y listas en Inversiones
- **Categoría / Subcategoría:** al elegir una categoría que tiene subcategorías, debajo aparece el campo «Subcategoría de {categoría}» (opcional; «Solo {categoría}» la deja sin subcategoría). La lista de categorías dice cuántas subcategorías tiene cada una. `CategoryPicker`. Prueba: `apps/mobile/e2e/category-select.mjs`.
- **Inversiones:** los chips de listas pasan a `Select` / `MultiSelect` (ahora genéricos, con tipos): portafolio (tolerancia, cuentas, moneda), monitoreo (cuenta, activo, tipo de regla, tesis, referencia, política de riesgo, severidad; historial con severidad, estado y activo), investigación temática (tendencia, cuentas, activos, fuentes, activo del escenario), investigación, creación de tesis, Scout de oportunidades (cuentas, universo, activos, categorías, estrategia, unidad), editor de tesis (estrategia, unidad, estado, assessment, riesgos, condiciones, targets), dividendos (activo) y estudio de la acción (capitalización). Se dejan como botones los que son acciones (guardar el estado de una oportunidad, comparar revisiones) y «Acción / ETF». Administración no se tocó. **No se corrieron** los e2e largos de Siena Agent / inversiones: los que tocan esos chips por nombre (p. ej. Scout, tesis, monitoreo) deben abrir primero el campo; quedan por actualizar.

### Inicio: desglose de ingresos y gastos, y periodo «Personalizado» con Desde y Hasta
- **Desglose:** en la tarjeta de Balance, tocar «Ingresos» o «Gastos» abre la lista de movimientos que suman esa cifra (fecha, comercio o nota, cuenta, categoría, monto), del más reciente al más antiguo; en Gastos también salen los reembolsos y los pagos a créditos. `periodMovements` (dominio) usa las mismas reglas que la cifra, así siempre cuadran. `features/period-breakdown.tsx`.
- **Periodo:** se quita «Quincena»; queda «Mes» y **«Personalizado»** (antes «Desde fecha»). En «Cambiar» ahora hay «Desde» y «Hasta (opcional)»; sin «Hasta» el periodo llega hasta hoy. Se guardan por dispositivo (`siena.home.periodStart` / `periodEnd`). Un valor guardado «Quincena» pasa a «Mes». Dominio: `periodOverview(..., 'CUSTOM', customEnd)`.

### Campos con varias opciones: lista desplegable (Select)
Nuevo `ui/select.tsx` (`Select` y `MultiSelect`): el campo muestra lo elegido y, al tocarlo, abre la lista completa de opciones. Aplicado a: **Cuenta** (`AccountPicker`, usado en gastos, ingresos, transferencias, recurrentes y demás formularios), **Categoría** (`CategoryPicker`; los «frecuentes» siguen como atajos), filtros de **Movimientos** (periodo, tipo, cuenta, categoría, etiqueta), **Presupuesto** (periodo y categorías), **Exportar** (periodos y cuentas) y **tipo de cuenta**. Pendiente: otras pantallas que aún usan chips para listas largas (Siena Agent, administración, importar estado de cuenta, inversiones). Efecto en pruebas: los flujos e2e que tocaban chips de cuenta o tipo de cuenta ahora abren primero el campo; se actualizaron `auto-detected`, `credit-card`, `debts-cards`, `notif-liquidity` y `card-installments`. `credit-card.mjs` y `debts-cards.mjs` además estaban desactualizados por el rediseño del pago de tarjeta (leían el campo «Monto»); ya corren y pasan (`debts-cards` con el stack e2e, `credit-card` con la PWA servida).

### Inicio: los pagos a créditos cuentan como gastos
El cobro del crédito automotriz por nómina es una transferencia a una cuenta «Debo» y no se sumaba en «Gastos» (solo se veía en «Otros movimientos»). Ahora `expenseMinor` del resumen de Inicio incluye los pagos a cuentas «Debo» (`debtPaymentsMinor`, aparte en «¿Cómo se calculó?»). No cambia Estadísticas, presupuestos ni exportaciones, solo la tarjeta de Balance. Si el cobro aún no aparece, es porque el recurrente automático solo se registra cuando llega su fecha y se abre Siena. Prueba: `period-overview.test.ts`.

### Inicio y presupuesto desde la fecha de tu quincena
Caso real: la nómina cayó el 14 de oct, el presupuesto se creó el 16 y «Quincena» (1–15 / 16–31) mostraba ingresos $0. Cambios:
- Inicio: tercera opción **Desde fecha** (`PeriodGranularity` `CUSTOM`): cuenta ingresos, gastos y saldo anterior desde el día que elijas hasta hoy; sugiere «Último ingreso · 14 oct». Se recuerda por dispositivo (`siena.home.periodStart`). Sin proyección.
- Presupuesto: «Empieza a contar» ahora tiene **Desde otra fecha** (cualquier día, también pasado) y se puede cambiar al editar un presupuesto ya creado (`startsOn`). Para tu caso: edita el presupuesto → Desde otra fecha → 14 de octubre.
Pruebas: `period-overview.test.ts` (CUSTOM), e2e `card-installments.mjs` y `budget-lifecycle.mjs`.

## 2026-10-16

### Inicio: balance, ingresos y gastos por mes o por quincena
Interruptor «Mes / Quincena» sobre el selector de periodo de Inicio (se recuerda por dispositivo). Quincena = 1–15 y 16–fin de mes; las flechas avanzan de quincena en quincena y cada cifra (saldo anterior, balance, ingresos, gastos, % disponible) se calcula con ese rango. Por quincena no se muestra la proyección a fin de mes (es una estimación mensual); «Seguro para gastar» sigue siendo del mes. Dominio: `periodRange`, `PeriodGranularity`, `periodOverview(ctx, month, today, granularity)`. Prueba: `period-overview.test.ts` (cada mitad cuadra y suman el mes) y `apps/mobile/e2e/card-installments.mjs`.

### Tarjetas de crédito: compras a meses
Al registrar un gasto en una tarjeta aparece «Pagar a meses» (3, 6, 9, 12, 18, 24): se registra la compra completa en la tarjeta (es lo que se debe) y Siena programa las mensualidades como un recurrente de transferencia (cuenta de donde salen → tarjeta) que termina tras N pagos, con el primero cuando vence el corte que cobra la compra (`firstInstallmentOn`). Aparecen en Calendario / Próximos pagos / Seguro para gastar. La tarjeta muestra «Compras a meses» (pago k de N, siguiente fecha) y el «pago para no generar intereses» ya no incluye los pagos que aún no vencen (`deferredMinor`; el saldo al corte sí los incluye). Supuesto: sin intereses; si la compra es con intereses, ajusta el recurrente. Datos: `RecurringRule.installmentMonths` (SQLite v24, Postgres `0018`, respaldo con valor por defecto; no es `NOT NULL`). Pruebas: `packages/domain/test/card-installments.test.ts`, `account-sync-old-rows.test.ts`. Pendiente: cancelar un plan se hace desde Recurrentes (no hay botón propio) y los gastos a meses por Atajos / Gasto rápido no lo ofrecen.

### Apple Pay: «Registro automático»
Nuevo interruptor en Integraciones → Atajos de iOS (`ShortcutIntegration.autoRegister`, apagado por omisión = comportamiento anterior). Encendido, toda compra se registra sola con la mejor categoría que Siena encuentre (o sin categoría) y nunca pasa a «Revisar compra»; apagado, la compra se registra igual pero si Siena no reconoce el comercio pide confirmar su categoría. Datos: SQLite v25, Postgres `0019`, `WIRE_DEFAULTS` + respaldo. Prueba: `shortcut-auto-register.test.ts`. Nota: la confirmación que pide el propio iPhone («Preguntar antes de ejecutar» de la automatización de Wallet) se cambia en la app Atajos de iOS, no desde Siena.

### Acciones: precio fuera de horario (antes de la apertura / después del cierre)
La gráfica de una acción muestra, bajo el precio, «Después del cierre · 7:58 p. m. · 167.40 USD +1.14 (+0.69%)» (o «Antes de la apertura») cuando hubo operaciones fuera de la sesión regular, medido contra el último precio de la sesión. El servidor (`YahooProvider.getChart`) lo lee de la misma respuesta del día (`includePrePost`) y, para los otros rangos, con una petición ligera extra; `PriceChart.extended`. La línea de la gráfica sigue siendo solo la sesión regular. No aparece en la lista de seguimiento. Prueba: `apps/relay/test/market.test.ts`. Datos de Yahoo sin garantía; si no los trae, no se muestra nada.

### Presupuestos: empiezan en cero, se finalizan y quedan en el historial
Caso real: se creó un presupuesto mensual de $8,000 el día 16 y salía «excedido por $17,319» (todo lo gastado desde el día 1). Ahora un presupuesto nuevo tiene «Empieza a contar: Desde hoy» (por omisión; parte de cero) o «Inicio del periodo» (cuenta lo ya gastado). Nuevo botón **Finalizar presupuesto** (antes solo existía Eliminar): deja de contar y de avisar y queda en la sección «Finalizados» de Presupuesto con lo que se gastó dentro de su rango (del inicio al día que se finalizó); Eliminar sigue existiendo y ahora avisa que borra el historial. Modelo: `Budget.startsOn` y `Budget.closedOn` (nulos = comportamiento anterior; los presupuestos existentes no cambian). `budgetRange` recorta el periodo a esos días; `FinanceService.closedBudgetUsages`; `BudgetService.finishBudget`. Migraciones: SQLite v23 `budget-start-and-close`, Postgres `0017_budget_start_and_close.sql`; valores por defecto en `WIRE_DEFAULTS` y en el esquema del respaldo (filas viejas sin los campos). Pruebas: `packages/domain/test/budget-lifecycle.test.ts`, `apps/mobile/e2e/budget-lifecycle.mjs` (corrido en tema oscuro), `account-sync-old-rows.test.ts` (fila vieja de presupuesto), listas de migraciones actualizadas. Aviso para quien agregue métodos a `FinanceService`: los que son cálculo síncrono deben ir en `PURE_SERVICE_METHODS` (`packages/domain/src/services.ts`) o la app los recibe envueltos en una promesa (la prueba de dominio no lo detecta; lo detectó `apps/mobile/e2e/budget-lifecycle.mjs`). Limitación: un presupuesto recurrente (mensual, quincenal) guarda un solo historial al finalizarse, no uno por periodo.

### Cuentas: la meta muestra lo ahorrado en sus cuentas ligadas
«Fondo de Emergencia» salía en $0 en Cuentas aunque su cuenta ligada (Nu Caja Turbo) tenía $300; Metas ya lo mostraba bien. La fila de la meta ahora muestra lo ahorrado (propio + cuentas ligadas) y dice «incluye Nu Caja Turbo». Solo presentación: el patrimonio no cuenta dos veces (la cuenta ligada conserva su saldo). `app/accounts/index.tsx`.

### Pregúntale a Siena: ahora ve el portafolio
El contexto que arma la app (`buildAssistantContext`) no traía las posiciones, por eso respondía que no tenía el portafolio. Ahora incluye `portafolio` (símbolo, nombre, tipo, cantidad, valor, costo, ganancia y peso por moneda; máx. 40) y el prompt del servidor (`ASK_SYSTEM`) le indica usarlo para concentración y diversificación sin nombrar valores para comprar. No hay pruebas unitarias de móvil para esta función (probada con typecheck; sin prueba de IA real). Al desplegar: el relay debe actualizarse (cambió el prompt).

## 2026-10-11

### Categorías repetidas: limpiar desde la app (secuela del iPad)
En Categorías aparece «Categorías repetidas» cuando hay copias del mismo nombre (mismo tipo y misma categoría padre) que no usa nada. «Revisar y limpiar» pide confirmación y las quita (borrado lógico, de las más profundas a las raíz). Reglas de seguridad: nunca se quita una copia con movimientos, presupuestos, reglas recurrentes o de comercio, ni de plan de negocio (incluidas las que solo tiene un movimiento borrado); entre copias se conserva la más usada, luego la que cuelga del padre conservado y luego la más antigua; un padre con subcategorías usadas no se quita. No cambia ningún movimiento. Lógica pura en `packages/domain/src/ledger/category-duplicates.ts`, servicio `CategoryService.duplicates/removeDuplicates`, pantalla `app/categories.tsx`. Pruebas: `packages/domain/test/category-duplicates.test.ts` y `apps/mobile/e2e/category-duplicates.mjs` (corrido, tema oscuro). Sin migraciones ni variables nuevas. Al desplegar: solo el comando de siempre; después, en cada dispositivo, Categorías → «Revisar y limpiar» una vez (la limpieza se sincroniza).

### Corrección: «NOT NULL constraint failed: accounts.lend_periods_charged» al descargar la cuenta (causa del iPad)
Un dispositivo nuevo con sesión descargaba las filas del servidor y las guardaba tal cual. Las filas que subió una versión anterior no traían los campos agregados después (intereses de préstamos, metas, interés de IVA, cuenta del gasto rápido, planes de imprevistos, lista de seguimiento…) y la base local los exige (`NOT NULL`), así que **toda la descarga fallaba**. Por eso el iPad mostraba la bienvenida como si fuera nuevo. `withWireDefaults` (`packages/domain/src/sync/account-rows.ts`) completa esos campos con los mismos valores por defecto del respaldo al armar el respaldo desde las filas (`backupFromRows`). Regresión: `packages/storage-sqlite/test/account-sync-old-rows.test.ts` (falla sin el arreglo, pasa con él). Regla nueva en [`AGENTS.md`](../AGENTS.md) (error 5).


### Dispositivo nuevo con cuenta: no ofrecer «empezar de cero» si no se pudo revisar la cuenta
Caso real (iPad): al abrir Siena con la cuenta, la app no descargó los datos y mostró la bienvenida normal; «Continuar» creó 26 categorías nuevas y las subió a la cuenta (duplicadas). Ahora, si la revisión de la cuenta (`serverStatus`) o la descarga (`restoreFromAccount`) falla, la bienvenida avisa y ofrece primero «Reintentar descargar mis datos»; «Empezar de cero de todos modos» queda como opción secundaria. `app/onboarding.tsx` (`unverified`). El flujo normal (cuenta con datos → descarga automática) sigue igual y lo cubre `e2e/account-sync.mjs`. Causa de fondo del fallo en el iPad: sin determinar (ver diagnóstico en [deployment.md](deployment.md#operación-en-el-vps)).

## 2026-10-10

### Siena Agent: sugerencias seleccionadas
«Puedes preguntar»: la sugerencia que está en el cuadro de texto se resalta en verde (`Suggestions` recibe `current`); al editar el texto o enviar, deja de estar seleccionada. Solo presentación.

### Siena Agent: interfaz simple y en español
Solo presentación; el logo de Inicio sigue abriendo `/agent`. Chat con burbujas, sugerencias en chips, compositor fijo, evidencia plegada, «Más opciones», hub «Herramientas de inversión» (`/investment/intelligence`) y «Preguntar a Siena» en todas las pantallas. Detalle y selectores de e2e: [siena-agent/UI.md](siena-agent/UI.md). Pendiente: traducir los códigos en inglés de Oportunidades, Alertas, Tesis y Portafolio (exige actualizar sus e2e).

### Registros (Administración)
- Barra de búsqueda por una palabra (mensaje, evento, contexto o Request ID); `LogStore.query({ q })` ahora también compara `request_id`.
- «Copiar este registro» confirma con «Copiado al portapapeles» dentro de la hoja; un registro suelto se titula «Siena — registro» (la lista, «errores recientes»).
- Monitoreo en primer plano (`features/monitoring-foreground.tsx`): si el servidor responde `agent_disabled` / `agent_module_disabled` deja de consultar cada minuto (evita ráfagas de 503 en Registros).
- Pruebas: `apps/relay/test/logs.test.ts` (búsqueda), `apps/mobile/e2e/logs.mjs`. Diseño general: [logging.md](logging.md).

### Excel: ingresos y «Por cuenta»
Los ingresos en la moneda base cuentan aunque no tengan monto base guardado; la hoja Resumen trae la tabla «Por cuenta» (ingresos, otras entradas, gastos, otras salidas, saldo). Ver [exportar-excel.md](exportar-excel.md).

### Gráfica de acciones, lista de seguimiento y estudio
Cursor (arrastrar y toque fijo), ejes de precio y hora, ocultar la tarjeta, lectura guiada, «Acciones a monitorear» con alertas de precio y «Estudio de la empresa». **Migración nueva: SQLite v22 y Postgres 0016** (`watchlist` en `workspace_settings`). Ver [acciones-seguimiento.md](acciones-seguimiento.md).

### Interfaz
Avisos (toast) pegados al borde inferior cuando no hay barra de pestañas; campos de varias líneas con relleno vertical (también el de Siena Agent). Ver [ui-comportamientos.md](ui-comportamientos.md).

### Administración: usuarios con Siena+
El panel cuenta como Siena+ a todo usuario activo con plan `PLUS` (administradores incluidos), igual que la lista; lista paginada con búsqueda y filtro «Siena+». Ver [ui-comportamientos.md](ui-comportamientos.md#administración-usuarios).

### Operación
Comandos de Termius, variables y diagnóstico del atajo de Apple Pay: [deployment.md](deployment.md#operación-en-el-vps).

### Calidad de código
Reglas SOLID para Claude y Codex y lista de pendientes técnicos en [`AGENTS.md`](../AGENTS.md).

## 2026-10-09

Barra inferior persistente en las secciones, pago de tarjeta estilo banco, «Inicio» sube al tope y luego actualiza, gráfica por rangos y endpoint `/api/market/v1/chart`, Excel con formato Siena, sistema de Registros. Ver [ui-comportamientos.md](ui-comportamientos.md), [acciones-seguimiento.md](acciones-seguimiento.md), [exportar-excel.md](exportar-excel.md) y [logging.md](logging.md).
