# Inventario funcional de Siena

Auditoría de solo lectura sobre commit cc818b0. Inventario estático generado por lectura AST de TypeScript/TSX y revisión manual de navegación. No es certificación funcional. Los resultados ejecutados se registran en 02 y 09; aquí 'NOT RUN' significa que esta fila no tiene prueba individual ejecutada por este inventario.

## Alcance y reglas

- Se incluyen todos los archivos de rutas Expo Router (96, incluyendo layouts y fallback; `_layout` y `+not-found` son archivos especiales, no URLs públicas independientes), y todos los puntos de interacción declarados en app, features y UI. Una instancia bajo map/condición representa una familia dinámica, no un número fijo de botones.
- Campos, acciones de Sheet, callbacks de componentes y opciones dinámicas figuran por archivo/línea. Texto '… [ver fuente]' significa expresión extensa, no handler inferido.
- Una referencia a un E2E es **prueba existente candidata**, no PASS. Ningún control se declara operativo solo por tener callback.
- El inventario no puede enumerar instancias de datos reales de usuarios; no se consultaron.
- API financiera local no equivale a relay: servicios domain → repositorios SQLite, sincronización de cuenta posterior; AI/market/sync son superficies separadas.

## Arquitectura y dependencias de interacción

Expo57/React19.2/RN0.86/Expo Router57; cuatro tabs: Inicio, Movimientos, Presupuesto y Más, botón central registrar; stack JS para formularios; SQLite/sql.js+OPFS en web y SQLite nativo. Proveedor real de tema: usePalette basado en preferencias de SessionProvider, sin proveedor theme duplicado. UI común: Screen, Card, Button, IconButton, Field, Input, Chip, Select, Sheet, ConfirmSheet, Amount. Login web independiente en deploy/siena/login.

- Navegación raíz: [apps/mobile/src/app/_layout.tsx:30](../../apps/mobile/src/app/_layout.tsx#L30); gate loading/signedOut/error/onboarding y LockGate; agentes sync/recurring/monitoring ya registrados.
- Tabs y menú registrar: [apps/mobile/src/features/app-tab-bar.tsx:13](../../apps/mobile/src/features/app-tab-bar.tsx#L13); navegación Más [apps/mobile/src/app/(tabs)/more.tsx:14](../../apps/mobile/src/app/(tabs)/more.tsx#L14).
- Componentes no son rutas: features y ui permanecen fuera de src/app. Parámetros [id]/[assetId]/[symbol]/[eventId]/[thesisId] son dinámicos y requieren validar ownership, esquema e identidad real.

## Roles reales: no inventar OWNER/ADMIN/USER globales

- Relay tiene roles globales `ADMIN` y `MEMBER` (`store.ts:22`, `shortcuts-relay.ts:41–45`). `useIsAdmin` deriva de `me.user.role === ADMIN` (`shortcuts-relay.ts:540`). No existe un rol global `USER`/`OWNER` equivalente. Uso administrativo requiere validación servidor; ocultar el botón no autoriza.
- Workspace tiene roles `OWNER`, `EDITOR`, `VIEWER` y scopes (`identity/scopes.ts:33–46`); no equivalen al administrador global del SaaS. Ver identity/model.ts y access/authorize.ts.
- 'Dueño' de datos personales proviene de la sesión relay; workspaceId es alias local por dispositivo (AGENTS.md).
- Administración visible desde Más únicamente si useIsAdmin; acceso directo a ruta y endpoints también debe probarse como no-admin.

## Matriz de rutas y trazabilidad

Para cada ruta: componente/acción se desglosa en el catálogo siguiente; servicio/API son llamadas observadas en ruta o features importadas hasta tres niveles; las abstracciones y bindings dinámicos requieren seguir fuente. 'Validación/persistencia' indica la capa a inspeccionar, no confirma autorización ni atomicidad.

| Módulo | Ruta / pantalla | Componente y acciones | API / servicio observado | Validación → persistencia | Prueba existente candidata | Clasificación / resultado |
|---|---|---|---|---|---|---|
| Finanzas / utilidades | Layout `/_layout` [apps/mobile/src/app/(tabs)/_layout.tsx:1](../../apps/mobile/src/app/(tabs)/_layout.tsx#L1) | app-tab-bar.tsx; (sin etiqueta propia; texto/hijos o consumidor) | services.shortcutIntegrations.list; services.imports.import; authCall('/account/tour-done', { method: 'POST' }); authCall&lt;{ user: { tourDone?: boolean } \| null }&gt;('/me'); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); request&lt;T&gt;('${creds.relayUrl}/api/market… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Presupuestos | `/budget` [apps/mobile/src/app/(tabs)/budget.tsx:1](../../apps/mobile/src/app/(tabs)/budget.tsx#L1) | lookups.ts; rows.tsx; period-breakdown.tsx; "Sin presupuestos"; "Crear a mano"; (sin etiqueta propia; texto/hijos o consumidor); "Recomendar presupuesto"; "Plan de imprevistos"; "Nuevo presupuesto"; {'Desglose · ${detail.budget.na… [ver fuente] | s.services.finance.snapshot; s.services.finance.budgetUsages; s.services.finance.closedBudgetUsages; [...usages, ...s.services.finance.closedBudgetUsages(snapshot, day)].map; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | alerts.mjs, budget-breakdown.mjs, budget-lifecycle.mjs, budget-recommend.mjs, budget-seller.mjs, home-layout.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/` [apps/mobile/src/app/(tabs)/index.tsx:1](../../apps/mobile/src/app/(tabs)/index.tsx#L1) | pickers.tsx; shortcuts-relay.ts; backup.ts; lookups.ts; home-summary.tsx; period-breakdown.tsx; market.ts; notifications.tsx; tour.tsx; rows.tsx; {it.title}; "Mis cuentas"; {hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.acco… [ver fuente] | s.services.finance.overview; s.services.finance.periodOverview; s.services.finance.snapshot; s.services.imports.pendingReviews; services.shortcutIntegrations.list; services.imports.import; session.services.backup.createBackup; session.services.accounts.updateAccount; (await s.services.finance.snapshot(s.ctx)).accounts.filter; services.market.refreshRates; se… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/more` [apps/mobile/src/app/(tabs)/more.tsx:1](../../apps/mobile/src/app/(tabs)/more.tsx#L1) | legal.tsx; tour.tsx; ai-lock.tsx; ai-status.ts; shortcuts-relay.ts; "Administración"; {item.label}; "Enviar comentario"; "Conoce Siena"; "Términos de servicio"; "Política de privacidad"; "Connect with the Dev: Instagram @reynol_1" | services.shortcutIntegrations.list; services.imports.import; authCall('/account/tour-done', { method: 'POST' }); authCall&lt;{ user: { tourDone?: boolean } \| null }&gt;('/me'); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); request&lt;T&gt;('${creds.relayUrl}/api/market… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | admin-panel.mjs, ai-pause.mjs, beta-signup.mjs, legal-dev.mjs, session-blip.mjs, siena-plus.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/movements` [apps/mobile/src/app/(tabs)/movements.tsx:1](../../apps/mobile/src/app/(tabs)/movements.tsx#L1) | lookups.ts; rows.tsx; saved-filters.tsx; "Buscar movimientos"; {activeFilters ? 'Filtros · ${activeFilters}' : 'Filtros'}; (sin etiqueta propia; texto/hijos o consumidor); "Periodo"; "Tipo"; "Cuenta"; "Categoría"; "Etiqueta"; "Lim… [ver fuente] | s.services.finance.snapshot; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | alerts.mjs, auto-detected.mjs, backup.mjs, erase.mjs, gestures.mjs, ios-shortcuts.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/+not-found` [apps/mobile/src/app/+not-found.tsx:1](../../apps/mobile/src/app/+not-found.tsx#L1) | "Ir al inicio" | Sin llamada directa; ver catálogo e imports | Navegación/UI o feature delegada; seguir imports | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | Layout `/_layout` [apps/mobile/src/app/_layout.tsx:1](../../apps/mobile/src/app/_layout.tsx#L1) | monitoring-foreground.tsx; app-tab-bar.tsx; lock.tsx; auto-post.tsx; inbox-sync.tsx; pwa.ts; diag.ts; sync.ts; account-sync-agent.tsx; app-refresh.tsx; notifications.tsx; offline.tsx; tour.tsx; "Iniciar sesión"; "Reintentar"; (sin… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.backup.restoreBackup; services.investmentIntelligence.saveMonitoringRule; services.finance.snapshot; services.investmentIntelligence.listStrategies; services.investmentIntelligence.listTheses; services.investmentIntelligence.listRiskPolicies; sessionRef.curren… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/account` [apps/mobile/src/app/account.tsx:1](../../apps/mobile/src/app/account.tsx#L1) | shortcuts-relay.ts; passkeys.ts; "Sin conexión con el servidor"; "Sin cuenta en este dispositivo"; "Cambiar nombre"; "Contraseña"; "Verificación en dos pasos"; "Sesiones activas"; "Administración"; "Cerrar sesión"; (sin etiqueta p… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; authCall('/account', { method: 'PATCH', body: { name: name.trim() } }); authCall&lt;{ message: string }&gt;('/account/password', { method: 'POST', body: { current, next } }); authCall&lt;{ secret: string; uri: string }&gt;('/account/2fa/setup', { method: 'POST' }); authCall&lt;{ recoveryCodes: string[] }&gt;('/accou… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | account-sync.mjs, accounts-shared-browser.mjs, accounts.mjs, add-menu-shortcuts.mjs, alpha-03.mjs, alpha-04.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/accounts/[id]` [apps/mobile/src/app/accounts/[id].tsx:1](../../apps/mobile/src/app/accounts/[id].tsx#L1) | navigation.ts; auto-contributions.tsx; card-statement.tsx; pay-card.tsx; liquidity.tsx; account-form.tsx; lookups.ts; obligations.ts; rows.tsx; yield-tiers.tsx; (sin etiqueta propia; texto/hijos o consumidor); "Pagar tarjeta"; "De… [ver fuente] | s.services.finance.snapshot; session.services.transactions.recordAdjustment; session.services.accounts.setArchived; session.services.accounts.deleteAccount; session.services.transactions.recordTransfer; session.services.accounts.updateAccount; (await s.services.finance.snapshot(s.ctx)).accounts.filter; session.services.accounts.createAccount; s.services.acco… [ver fuente] | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/accounts` [apps/mobile/src/app/accounts/index.tsx:1](../../apps/mobile/src/app/accounts/index.tsx#L1) | lookups.ts; obligations.ts; {hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name}; (sin etiqueta propia; texto/hijos o consumidor); "Sin cuentas"; {v.account.name}; "Agregar tipo de cambio"; "Agregar cuenta" | s.services.finance.overview; s.services.finance.snapshot | Servicios domain y ctx → repositorios SQLite; sync aparte | account-sync.mjs, accounts.mjs, add-menu-shortcuts.mjs, alpha-03.mjs, alpha-04.mjs, alpha-05.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/accounts/new` [apps/mobile/src/app/accounts/new.tsx:1](../../apps/mobile/src/app/accounts/new.tsx#L1) | account-form.tsx | session.services.accounts.updateAccount; session.services.accounts.createAccount; s.services.accounts.listAccounts | Servicios domain y ctx → repositorios SQLite; sync aparte | alpha-04.mjs, auto-detected.mjs, broker-cash.mjs, card-installments.mjs, credit-card.mjs, debts-cards.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/add-menu-settings` [apps/mobile/src/app/add-menu-settings.tsx:1](../../apps/mobile/src/app/add-menu-settings.tsx#L1) | add-menu.tsx; (sin etiqueta propia; texto/hijos o consumidor); {'Subir ${a.label}'}; {'Bajar ${a.label}'}; {'Mostrar ${a.label}'}; "Restablecer" | Sin llamada directa; ver catálogo e imports | Navegación/UI o feature delegada; seguir imports | add-menu-shortcuts.mjs, ai-pause.mjs, debts-summary.mjs, recurring-menu.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/admin` [apps/mobile/src/app/admin.tsx:1](../../apps/mobile/src/app/admin.tsx#L1) | admin.tsx; ai-status.ts; shortcuts-relay.ts; "Reintentar"; (sin etiqueta propia; texto/hijos o consumidor); "Cuentas activas"; "Solicitudes"; "Siena+"; "Usuarios"; "Usuarios con Siena+"; "Solicitudes de acceso"; "Invitaciones"; "E… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; authCall&lt;AdminData&gt;('/users'); authCall&lt;{ items: { status: string }[] }&gt;('/feedback'); authCall('/settings/ai-pause', { method: 'PUT', body: { paused: next } }); authCall&lt;{ ok: boolean; message: string }&gt;('/settings/ai-test', { method: 'POST' }); authCall&lt;AiStats&gt;('/settings/ai-stats'); authCall&lt;Ma… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | ai-pause.mjs, beta-signup.mjs, payments-mp.mjs, payments.mjs, sales.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/agent` [apps/mobile/src/app/agent.tsx:1](../../apps/mobile/src/app/agent.tsx#L1) | relay-error.ts; agent-ui.tsx; shortcuts-relay.ts; siena-agent.ts; "Cancelar consulta"; "Mensaje para Siena"; "Enviar a Siena"; {a.name}; {a.label}; "Confirmar exactamente esta acción"; "Rechazar acción"; (sin etiqueta propia; text… [ver fuente] | session.services.finance.snapshot; services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{reports:PortfolioReport[]}&gt;('/portfolio/history',{selection:thread.conversation.context.selection}); agentCall&lt;{conversation:AgentConversation}&gt;('/chat/open',context); agentCall&lt;AgentThread&gt;('/chat/read',{conversationId}); agentCall('/chat/cancel',{conv… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | advanced.mjs, agent-availability.mjs, agent-chat.mjs, investment-thesis.mjs, portfolio-intelligence.mjs, research-candidates.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/ai-usage` [apps/mobile/src/app/ai-usage.tsx:1](../../apps/mobile/src/app/ai-usage.tsx#L1) | shortcuts-relay.ts; "Conocer Siena+" | services.shortcutIntegrations.list; services.imports.import; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); request&lt;T&gt;('${creds.relayUrl}/api/market/v1${path}', authFor(creds)); request&lt;T&gt;('${creds.relayUrl}/api/ai/v1${path}', { method: 'POST', body: JSON.st… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | ai-pause.mjs, ai-usage.mjs, payments.mjs, siena-plus.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/asset/[symbol]` [apps/mobile/src/app/asset/[symbol].tsx:1](../../apps/mobile/src/app/asset/[symbol].tsx#L1) | siena-agent.ts; lookups.ts; market.ts; stock-chart.tsx; rows.tsx; {asset.isFavorite ? 'Quitar de favoritos' : 'Agregar a favoritos'}; "Preguntar a Siena"; "Comprar"; "Vender"; "Precio actual"; "Guardar"; "Acciones nuevas del split… [ver fuente] | s.services.finance.snapshot; session.services.investments.setPrice; session.services.investments.setFavorite(session.ctx, asset.id, !asset.isFavorite).then; session.services.investments.setFavorite; session.services.investments.recordSplit; session.services.investments.deleteTransaction; session.services.investments.restoreTransaction(session.ctx, id).then; … [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/assistant` [apps/mobile/src/app/assistant.tsx:1](../../apps/mobile/src/app/assistant.tsx#L1) | ai.ts; ai-lock.tsx; ai-status.ts; lookups.ts; (sin etiqueta propia; texto/hijos o consumidor); "Ir a Servidor Siena"; "Pregunta"; "Enviar" | session.services.finance.snapshot; session.services.finance.valuations; services.shortcutIntegrations.list; services.imports.import; authCall('/account', { method: 'PATCH', body: { aiCloud: on } }); aiCall&lt;unknown&gt;('/parse', { text: text.slice(0, 1000), today: input.today, baseCurrency: input.baseCurrency, categories: input.categories.map((c) =&gt; ({ id: c.id,… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | admin-panel.mjs, ai-pause.mjs, alpha-02.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Portabilidad | `/backup` [apps/mobile/src/app/backup.tsx:1](../../apps/mobile/src/app/backup.tsx#L1) | backup.ts; pick-file.ts; "Exportar backup"; "Elegir archivo de backup"; "Sincronización cifrada" | session.services.backup.restoreBackup; session.services.backup.createBackup | Servicios domain y ctx → repositorios SQLite; sync aparte | agent-chat.mjs, backup.mjs, research-candidates.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Presupuestos | `/budget/[id]` [apps/mobile/src/app/budget/[id].tsx:1](../../apps/mobile/src/app/budget/[id].tsx#L1) | budget-form.tsx | (await s.services.budgets.listBudgets(s.ctx)).find; s.services.budgets.listBudgets; s.services.categories.listCategories; session.services.budgets.updateBudget; session.services.budgets.createBudget; session.services.budgets.finishBudget; session.services.budgets.deleteBudget | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Presupuestos | `/budget/new` [apps/mobile/src/app/budget/new.tsx:1](../../apps/mobile/src/app/budget/new.tsx#L1) | budget-form.tsx | s.services.categories.listCategories; session.services.budgets.updateBudget; session.services.budgets.createBudget; session.services.budgets.finishBudget; session.services.budgets.deleteBudget | Servicios domain y ctx → repositorios SQLite; sync aparte | alerts.mjs, budget-breakdown.mjs, budget-lifecycle.mjs, home-layout.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Presupuestos | `/budget/recommend` [apps/mobile/src/app/budget/recommend.tsx:1](../../apps/mobile/src/app/budget/recommend.tsx#L1) | lookups.ts; pickers.tsx; "Crear presupuesto"; (sin etiqueta propia; texto/hijos o consumidor); {'${label}${r.variableIncome && v === 'LOWEST' ? ' (recomendado)' : ''}'}; {'${v}%'}; "Porcentaje de ahorro"; {'Restar ${c.label}'}; "C… [ver fuente] | s.services.finance.snapshot; s.services.settings.getSettings; session.services.settings.updateSettings(session.ctx, { budgetPlan: { mode: merged.mode, savingsBps: merged.savingsBps, excluded: [...merged.excluded] } }).catch; session.services.settings.updateSettings; session.services.budgets.createBudget | Servicios domain y ctx → repositorios SQLite; sync aparte | budget-seller.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/calendar` [apps/mobile/src/app/calendar.tsx:1](../../apps/mobile/src/app/calendar.tsx#L1) | lookups.ts; obligations.ts; {e.title}; "Mes anterior"; "Mes siguiente"; {'${formatLongDate(d)}${evs.length ? ', ${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}' : ''}'} | s.services.finance.snapshot | Servicios domain y ctx → repositorios SQLite; sync aparte | alpha-03.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/categories` [apps/mobile/src/app/categories.tsx:1](../../apps/mobile/src/app/categories.tsx#L1) | (sin etiqueta propia; texto/hijos o consumidor); {'${c.icon} ${c.name}'}; {'${s.icon} ${s.name}'}; "Revisar y limpiar"; "Nueva categoría"; {'Color ${c}'}; "Dentro de"; "Guardar"; "Eliminar"; "Reglas de categorización" | s.services.categories.listCategories; s.services.categories.duplicates; session.services.categories.createCategory; session.services.categories.updateCategory; session.services.categories.deleteCategory; session.services.categories.removeDuplicates | Servicios domain y ctx → repositorios SQLite; sync aparte | alpha-05.mjs, category-duplicates.mjs, category-select.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Deudas | `/debts/[id]` [apps/mobile/src/app/debts/[id].tsx:1](../../apps/mobile/src/app/debts/[id].tsx#L1) | auto-contributions.tsx; budget-plan.tsx; lend-interest.tsx; loan-rate.tsx; lookups.ts; move-money.tsx; navigation.ts; pickers.tsx; rows.tsx; "Me pagó"; "Le presté más"; "Me debe más"; "Condonar"; "Registrar pago"; "Interés o cargo… [ver fuente] | s.services.finance.snapshot; session.services.accounts.updateAccount; session.services.settings.getSettings(session.ctx).then; session.services.settings.getSettings; session.services.settings.updateSettings; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transaction… [ver fuente] | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Deudas | `/debts` [apps/mobile/src/app/debts/index.tsx:1](../../apps/mobile/src/app/debts/index.tsx#L1) | lookups.ts; obligations.ts; (sin etiqueta propia; texto/hijos o consumidor); {r.account.name}; "Registrar a alguien que me debe"; {'${l.account.name}. Ver detalle'}; {c.account.name}; {l.account.name}; "Agregar deuda o crédito"; "… [ver fuente] | s.services.finance.snapshot; s.services.finance
        .valuations(snap)
        .filter((v) =&gt; v.account.type === 'CREDIT_CARD' && v.account.archivedAt === null && v.totalMinor &lt; 0n)
        .map; s.services.finance
        .valuations(snap)
        .filter; s.services.finance
        .valuations | Servicios domain y ctx → repositorios SQLite; sync aparte | add-menu-shortcuts.mjs, alpha-03.mjs, auto-contributions.mjs, debts-cards.mjs, debts-summary.mjs, home-tab.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Deudas | `/debts/new` [apps/mobile/src/app/debts/new.tsx:1](../../apps/mobile/src/app/debts/new.tsx#L1) | lookups.ts; lend-interest.tsx; loan-rate.tsx; pickers.tsx; "Guardar"; {kind === 'RECEIVABLE' ? 'Nombre de la persona' : 'Nombre de la deuda'}; "Acreedor"; (sin etiqueta propia; texto/hijos o consumidor); "Pago mensual"; "Día de pa… [ver fuente] | (await s.services.finance.snapshot(s.ctx)).accounts.filter; s.services.finance.snapshot | Servicios domain y ctx → repositorios SQLite; sync aparte | debts-summary.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/erase` [apps/mobile/src/app/erase.tsx:1](../../apps/mobile/src/app/erase.tsx#L1) | erase.ts; shortcuts-relay.ts; "Eliminar definitivamente"; (sin etiqueta propia; texto/hijos o consumidor); "Confirmación" | services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.categories.deleteCategory(ctx, c.id).catch; services.categories.deleteCategory; services.backup.restoreBackup; authCall('/erase', { method: 'POST', body: { confirm: 'ELIMINAR' } }); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(i… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | erase.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/expense/new` [apps/mobile/src/app/expense/new.tsx:1](../../apps/mobile/src/app/expense/new.tsx#L1) | params.ts; transaction-form.tsx | s.services.finance.snapshot; s.services.settings.getSettings; session.services.recurring.createInstallmentPlan | Servicios domain y ctx → repositorios SQLite; sync aparte | account-sync.mjs, alpha-05.mjs, backup.mjs, budget-breakdown.mjs, card-installments.mjs, category-select.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Portabilidad | `/export` [apps/mobile/src/app/export.tsx:1](../../apps/mobile/src/app/export.tsx#L1) | lookups.ts; pdf-report.ts; share-file.ts; share-pdf.ts; "Periodo"; "Cuentas"; "Exportar a Excel"; "Exportar movimientos"; "Exportar inversiones"; "Periodo del PDF"; "Generar PDF" | s.services.finance.snapshot; session.services.finance.overview; session.services.finance.snapshot; session.services.finance.subscriptions | Servicios domain y ctx → repositorios SQLite; sync aparte | home-tab.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/feedback-inbox` [apps/mobile/src/app/feedback-inbox.tsx:1](../../apps/mobile/src/app/feedback-inbox.tsx#L1) | feedback.ts; shortcuts-relay.ts; (sin etiqueta propia; texto/hijos o consumidor); "Ver captura"; "Marcar resuelto"; "Reabrir"; "Marcar leído"; "Eliminar" | services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ items: FeedbackItem[] }&gt;('/feedback'); authCall('/feedback/${f.id}', { method: 'PATCH', body: { status } }); authCall&lt;{ type: string; data: string }&gt;('/feedback/${f.id}/image'); authCall('/feedback/${f.id}', { method: 'DELETE' }); authCall&lt;{ id: string }&gt;('/feedback', { method: 'POST', b… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/feedback` [apps/mobile/src/app/feedback.tsx:1](../../apps/mobile/src/app/feedback.tsx#L1) | feedback.ts; "Volver"; "Enviar otro"; "Enviar"; (sin etiqueta propia; texto/hijos o consumidor); "Comentario"; "Pantalla"; "Cambiar"; "Quitar"; "Subir evidencia (captura)" | services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ id: string }&gt;('/feedback', { method: 'POST', body: { kind: input.kind, message: input.message.trim(), ...(input.screen?.trim() ? { screen: input.screen.trim().slice(0, 120) } : {}), appVersion: appVersion(), platform: platformLabel().slice(0, 60), ...(input.image ? { image: { type: input… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/frequent-edit` [apps/mobile/src/app/frequent-edit.tsx:1](../../apps/mobile/src/app/frequent-edit.tsx#L1) | navigation.ts; pickers.tsx; "Guardar frecuente"; (sin etiqueta propia; texto/hijos o consumidor); "Nombre del frecuente" | s.services.finance.snapshot | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/frequent` [apps/mobile/src/app/frequent.tsx:1](../../apps/mobile/src/app/frequent.tsx#L1) | lookups.ts; "Agregar frecuente"; {'Registrar ${r.title} por ${formatMoney(r.amountMinor, r.currency)}'}; {'Opciones de ${r.title}'}; "Registrar con otro monto"; "Editar frecuente"; "Quitar de frecuentes" | s.services.finance.snapshot; session.services.transactions.recordIncome; session.services.transactions.recordExpense; session.services.transactions.deleteTransaction(session.ctx, tx.id).then; session.services.transactions.deleteTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | frequent.mjs, portfolio-fixes.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/gasto-rapido` [apps/mobile/src/app/gasto-rapido.tsx:1](../../apps/mobile/src/app/gasto-rapido.tsx#L1) | lookups.ts; quick-account.tsx; transaction-actions.ts; "Listo"; "Editar"; "Deshacer"; "Continuar"; "¿Cuánto gastaste?"; "¿Con qué cuenta?"; "Guardar gasto"; "¿Qué compraste?"; {'Cambiar monto (${amount \|\| '0'})'} | s.services.quickExpense.defaultAccount; s.services.finance.snapshot; session.services.quickExpense.record; session.services.settings.updateSettings; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | alerts.mjs, budget-seller.mjs, quick-plans.mjs, saved-filters.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Metas | `/goals/[id]` [apps/mobile/src/app/goals/[id].tsx:1](../../apps/mobile/src/app/goals/[id].tsx#L1) | auto-contributions.tsx; lookups.ts; move-money.tsx; navigation.ts; pickers.tsx; rows.tsx; "Aportar"; "Retirar"; (sin etiqueta propia; texto/hijos o consumidor); "Editar meta"; {a.archivedAt ? 'Reactivar meta' : 'Archivar meta'}; "… [ver fuente] | s.services.finance.snapshot; session.services.accounts.updateAccount; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Metas | `/goals` [apps/mobile/src/app/goals/index.tsx:1](../../apps/mobile/src/app/goals/index.tsx#L1) | lookups.ts; "Nueva meta"; {'Meta ${g.account.name}. Ver detalle'}; {'Meta lograda ${g.account.name}'} | s.services.finance.snapshot | Servicios domain y ctx → repositorios SQLite; sync aparte | alpha-03.mjs, goal-accounts.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Metas | `/goals/new` [apps/mobile/src/app/goals/new.tsx:1](../../apps/mobile/src/app/goals/new.tsx#L1) | lookups.ts; pickers.tsx; "Crear meta"; "Nombre de la meta"; "Monto objetivo"; (sin etiqueta propia; texto/hijos o consumidor); "Primera aportación" | (await s.services.finance.snapshot(s.ctx)).accounts.filter; s.services.finance.snapshot; session.services.accounts.createAccount; session.services.transactions.recordTransfer; session.services.accounts.deleteAccount(session.ctx, goal.id).catch; session.services.accounts.deleteAccount | Servicios domain y ctx → repositorios SQLite; sync aparte | alpha-03.mjs, goal-accounts.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/group-links` [apps/mobile/src/app/group-links.tsx:1](../../apps/mobile/src/app/group-links.tsx#L1) | shortcuts-relay.ts; "Crear enlace"; "Compartir…"; "Desactivar"; (sin etiqueta propia; texto/hijos o consumidor); "Nombre del enlace"; "Cupo de cuentas"; {'${d} días'}; "Usos de IA al mes" | services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ links: GroupLink[]; mail: boolean }&gt;('/group-invites'); authCall('/group-invites/${g.token}', { method: 'DELETE' }); authCall('/group-invites', { method: 'POST', body: { note: note.trim() \|\| null, maxUses: Number(maxUses), days, aiQuota: aiQuota.trim() === '' ? null : Number(aiQuota) } }… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Portabilidad | `/import-statement` [apps/mobile/src/app/import-statement.tsx:1](../../apps/mobile/src/app/import-statement.tsx#L1) | navigation.ts; pickers.tsx; ai.ts; ai-lock.tsx; ai-status.ts; lookups.ts; pick-file.ts; "Ninguna"; {h \|\| 'Columna ${i + 1}'}; {included.size === 0 ? 'Nada que importar' : 'Importar ${included.size} ${included.size === 1 ? 'movimie… [ver fuente] | s.services.finance.snapshot; session.services.statements.preview; session.services.statements.commit; services.shortcutIntegrations.list; services.imports.import; authCall('/account', { method: 'PATCH', body: { aiCloud: on } }); aiCall&lt;unknown&gt;('/parse', { text: text.slice(0, 1000), today: input.today, baseCurrency: input.baseCurrency, categories: input.cate… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | import-pdf.mjs, import-statement.mjs, large-data.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/imprevistos` [apps/mobile/src/app/imprevistos.tsx:1](../../apps/mobile/src/app/imprevistos.tsx#L1) | "Aplicar plan"; {p.label}; "Monto del imprevisto"; "Qué fue el imprevisto"; (sin etiqueta propia; texto/hijos o consumidor); {'${n}'}; {'Ajustar ${b.name}'}; "Ver mis presupuestos" | s.services.contingency.list; s.services.contingency.preview; (await s.services.budgets.listBudgets(s.ctx)).map; s.services.budgets.listBudgets; session.services.contingency.apply; session.services.contingency.cancel | Servicios domain y ctx → repositorios SQLite; sync aparte | quick-plans.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/income/new` [apps/mobile/src/app/income/new.tsx:1](../../apps/mobile/src/app/income/new.tsx#L1) | params.ts; transaction-form.tsx | s.services.finance.snapshot; s.services.settings.getSettings; session.services.recurring.createInstallmentPlan | Servicios domain y ctx → repositorios SQLite; sync aparte | budget-seller.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/ingreso-rapido` [apps/mobile/src/app/ingreso-rapido.tsx:1](../../apps/mobile/src/app/ingreso-rapido.tsx#L1) | quick-account.tsx; transaction-actions.ts; "Listo"; "Editar"; "Deshacer"; "Continuar"; "¿Cuánto recibiste?"; "¿A qué cuenta llegó?"; "Guardar ingreso"; "¿De dónde viene?"; {'Cambiar monto (${amount \|\| '0'})'} | s.services.quickIncome.defaultAccount; s.services.finance.snapshot; session.services.quickIncome.record; session.services.settings.updateSettings; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | quick-plans.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/integrations` [apps/mobile/src/app/integrations/index.tsx:1](../../apps/mobile/src/app/integrations/index.tsx#L1) | "iOS Shortcuts · Apple Pay & Atajos" | s.services.shortcutIntegrations.active | Servicios domain y ctx → repositorios SQLite; sync aparte | auto-detected.mjs, card-installments.mjs, ios-shortcuts.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/integrations/ios-shortcuts-guide` [apps/mobile/src/app/integrations/ios-shortcuts-guide.tsx:1](../../apps/mobile/src/app/integrations/ios-shortcuts-guide.tsx#L1) | shortcut-illustrations.tsx; shortcuts-relay.ts; "Ir a probar" | services.shortcutIntegrations.list; services.imports.import; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); request&lt;T&gt;('${creds.relayUrl}/api/market/v1${path}', authFor(creds)); request&lt;T&gt;('${creds.relayUrl}/api/ai/v1${path}', { method: 'POST', body: JSON.st… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/integrations/ios-shortcuts` [apps/mobile/src/app/integrations/ios-shortcuts.tsx:1](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L1) | pickers.tsx; shortcuts-relay.ts; "Configurar automatización"; (sin etiqueta propia; texto/hijos o consumidor); "https://siena.tu-dominio"; "Código"; "Conectar y generar token"; "Guardar ubicación de compras"; "Notificaciones de co… [ver fuente] | s.services.shortcutIntegrations.active; s.services.accounts.listAccounts; s.services.shortcutIntegrations.detectedCards; session.services.shortcutIntegrations.update; session.services.shortcutIntegrations.assignCard; session.services.shortcutIntegrations.connect; session.services.shortcutIntegrations.tokenRotated; session.services.shortcutIntegrations.discon… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | auto-detected.mjs, card-installments.mjs, ios-shortcuts.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/advanced` [apps/mobile/src/app/investment/advanced.tsx:1](../../apps/mobile/src/app/investment/advanced.tsx#L1) | AdvancedScreen.tsx | session.services.finance.snapshot; session.services.investmentIntelligence.listStrategies; session.services.investmentIntelligence.listTheses; services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{run?:unknown;snapshot?:unknown}&gt;('/advanced/run',{selection,operation,...parameters}); agentCall&lt;{report:unknown;nav:{snapshots:unknown[];next:{b… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/buy` [apps/mobile/src/app/investment/buy.tsx:1](../../apps/mobile/src/app/investment/buy.tsx#L1) | params.ts; trade-form.tsx | s.services.finance.snapshot; session.services.investments.recordBuy; session.services.investments.recordSell; session.services.investments.deleteTransaction(session.ctx, tx.id).then; session.services.investments.deleteTransaction; services.market.refreshRates; services.market.refreshQuotes; services.shortcutIntegrations.list; services.imports.import; service… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | alpha-04.mjs, broker-cash.mjs, investment-thesis.mjs, portfolio-fixes.mjs, portfolio-intelligence.mjs, research-candidates.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/dividend` [apps/mobile/src/app/investment/dividend.tsx:1](../../apps/mobile/src/app/investment/dividend.tsx#L1) | lookups.ts; pickers.tsx; "Registrar dividendo"; "Dividendo bruto"; "Activo"; "Retención"; (sin etiqueta propia; texto/hijos o consumidor) | s.services.finance.snapshot; session.services.investments.recordDividend | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/intelligence` [apps/mobile/src/app/investment/intelligence.tsx:1](../../apps/mobile/src/app/investment/intelligence.tsx#L1) | siena-agent.ts; "Preguntar a Siena"; {t.title} | services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{conversation:AgentConversation}&gt;('/chat/open',context); agentCall&lt;AgentThread&gt;('/chat/read',{conversationId}); agentCall('/chat/cancel',{conversationId,turnId}); agentCall('/chat/prepare',{conversationId:thread.conversation.id,expectedVersion:thread.conversation.version,action}); agentCa… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | advanced.mjs, investment-thesis.mjs, portfolio-intelligence.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/monitoring/edit` [apps/mobile/src/app/investment/monitoring/edit.tsx:1](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L1) | investment-monitoring.ts; "Cuenta de inversión"; "Activo"; "Tipo de regla"; "Threshold"; "Listing original"; "Moneda"; "Ventana días"; "Fecha revisión ISO UTC"; "Tesis"; "Referencia"; "RiskPolicy check"; "Severity"; "Cooldown hora… [ver fuente] | x.services.finance.snapshot; x.services.investmentIntelligence.listMonitoringRules; x.services.investmentIntelligence.listTheses; x.services.investmentIntelligence.listSavedOpportunities; services.backup.createBackup; services.backup.restoreBackup; services.investmentIntelligence.saveMonitoringRule; services.finance.snapshot; services.investmentIntelligence.… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/monitoring/event/[eventId]` [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:1](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L1) | siena-agent.ts; shortcuts-relay.ts; investment-monitoring.ts; "Preguntar a Siena"; {v==='RESOLVED'?'Resolver manualmente (no declara condición falsa)':v}; "Explicar por qué importa"; "Investigar una acción"; "Reevaluar tesis con S… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.backup.restoreBackup; services.investmentIntelligence.saveMonitoringRule; services.finance.snapshot; services.investmentIntelligence.listStrategies; services.investmentIntelligence.listTheses; services.investmentIntelligence.listRiskPolicies; agentCall&lt;{event:… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/monitoring` [apps/mobile/src/app/investment/monitoring/index.tsx:1](../../apps/mobile/src/app/investment/monitoring/index.tsx#L1) | shortcuts-relay.ts; investment-monitoring.ts; "Crear alerta"; "Actualizar historial sin AI"; "Evaluar sin AI"; "Evaluar LOCAL"; "Editar regla"; {r.enabled?'Pausar regla':'Activar regla'}; {r.muted?'Unmute regla':'Mute regla'}; "Sn… [ver fuente] | x.services.investmentIntelligence.listMonitoringRules; x.services.finance.snapshot; services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.backup.restoreBackup; services.investmentIntelligence.saveMonitoringRule; services.finance.snapshot; services.investmentIntelligence.listStrategies; services.investmentIntellig… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | monitoring.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/opportunities` [apps/mobile/src/app/investment/opportunities.tsx:1](../../apps/mobile/src/app/investment/opportunities.tsx#L1) | siena-agent.ts; ResearchCandidateForm.tsx; investment-scout.ts; (sin etiqueta propia; texto/hijos o consumidor); "Acciones a monitorear"; "Descubrir oportunidades en el mercado"; "Cuentas"; "Universo"; "Activos"; "Categorías"; "Es… [ver fuente] | s.services.finance.snapshot; s.services.investmentIntelligence.listStrategies; s.services.investmentIntelligence.listTheses; s.services.investmentIntelligence.listRiskPolicies; s.services.investmentIntelligence.listSavedOpportunities; session.services.investmentIntelligence.selectPortfolio; session.services.investmentIntelligence.saveOpportunity; services.sh… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado; descubrimiento global explícitamente no implementado | opportunity-scout.mjs, research-candidates.mjs | Implementada parcialmente; discovery no implementado; NOT RUN |
| Inversiones / Agent | `/investment/portfolio` [apps/mobile/src/app/investment/portfolio.tsx:1](../../apps/mobile/src/app/investment/portfolio.tsx#L1) | siena-agent.ts; investment-portfolio.ts; "Máximo por posición (%)"; "Máximo por sector (%)"; "Máximo alto riesgo (%)"; "Reserva cash (%)"; "Tolerancia al riesgo"; "Guardar política"; "Preguntar a Siena"; "Crear alerta"; "Cuentas B… [ver fuente] | session.services.investmentIntelligence.saveRiskPolicy; s.services.finance.snapshot; s.services.investmentIntelligence.selectPortfolio; s.services.investmentIntelligence.listStrategies; s.services.investmentIntelligence.listTheses; s.services.investmentIntelligence.listRiskPolicies; services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{conv… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | portfolio-intelligence.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/recommendation-history` [apps/mobile/src/app/investment/recommendation-history.tsx:1](../../apps/mobile/src/app/investment/recommendation-history.tsx#L1) | AdvancedScreen.tsx | session.services.finance.snapshot; session.services.investmentIntelligence.listStrategies; session.services.investmentIntelligence.listTheses; services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{run?:unknown;snapshot?:unknown}&gt;('/advanced/run',{selection,operation,...parameters}); agentCall&lt;{report:unknown;nav:{snapshots:unknown[];next:{b… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/research/[assetId]` [apps/mobile/src/app/investment/research/[assetId].tsx:1](../../apps/mobile/src/app/investment/research/[assetId].tsx#L1) | relay-error.ts; siena-agent.ts; investment-research.ts; "Consultar Siena"; "Crear alerta"; "Crear tesis de inversión"; {'Tesis ${t.thesisDetails?.content.lifecycleStatus??t.status}'}; "Tesis de inversión"; "Reintentar datos de inv… [ver fuente] | s.services.finance.snapshot; s.services.investmentIntelligence.selectPortfolio; (await s.services.investmentIntelligence.listStrategies(s.ctx)).filter; s.services.investmentIntelligence.listStrategies; (await s.services.investmentIntelligence.listTheses(s.ctx)).filter; s.services.investmentIntelligence.listTheses; services.shortcutIntegrations.list; services… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/research` [apps/mobile/src/app/investment/research/index.tsx:1](../../apps/mobile/src/app/investment/research/index.tsx#L1) | ResearchCandidateForm.tsx; "Investigación temática"; (sin etiqueta propia; texto/hijos o consumidor); "Acciones a monitorear"; "Cuentas de inversión"; "Buscar activo registrado"; {'Research ${a.symbol} ${a.identity?.originalMarket… [ver fuente] | s.services.finance.snapshot; (await session.services.investments.listAssets(session.ctx)).find; session.services.investments.listAssets; session.services.investments.upsertAsset | Servicios domain y ctx → repositorios SQLite; sync aparte | agent-availability.mjs, investment-thesis.mjs, research-candidates.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/research/thematic` [apps/mobile/src/app/investment/research/thematic.tsx:1](../../apps/mobile/src/app/investment/research/thematic.tsx#L1) | shortcuts-relay.ts; investment-thesis.ts; "Fuentes"; "Tendencia"; "Horizonte temático"; "Tipo de tendencia"; "Drivers (uno por línea)"; "Riesgos de reversión (uno por línea)"; "Cuentas de contexto"; "Activos e identidad"; "Título … [ver fuente] | s.services.finance.snapshot; s.services.investmentIntelligence.listTheses; services.shortcutIntegrations.list; services.imports.import; services.investmentIntelligence.commitThesis; services.backup.createBackup; services.backup.restoreBackup; agentCall&lt;{report:unknown}&gt;(useAI?'/thematic/analyze':'/thematic/preview',{selection:{workspaceId:session.workspace.i… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | investment-thesis.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/scenarios` [apps/mobile/src/app/investment/scenarios.tsx:1](../../apps/mobile/src/app/investment/scenarios.tsx#L1) | AdvancedScreen.tsx | session.services.finance.snapshot; session.services.investmentIntelligence.listStrategies; session.services.investmentIntelligence.listTheses; services.shortcutIntegrations.list; services.imports.import; agentCall&lt;{run?:unknown;snapshot?:unknown}&gt;('/advanced/run',{selection,operation,...parameters}); agentCall&lt;{report:unknown;nav:{snapshots:unknown[];next:{b… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | agent-availability.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/sell` [apps/mobile/src/app/investment/sell.tsx:1](../../apps/mobile/src/app/investment/sell.tsx#L1) | params.ts; trade-form.tsx | s.services.finance.snapshot; session.services.investments.recordBuy; session.services.investments.recordSell; session.services.investments.deleteTransaction(session.ctx, tx.id).then; session.services.investments.deleteTransaction; services.market.refreshRates; services.market.refreshQuotes; services.shortcutIntegrations.list; services.imports.import; service… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | broker-cash.mjs, portfolio-fixes.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/thesis/[thesisId]` [apps/mobile/src/app/investment/thesis/[thesisId].tsx:1](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L1) | siena-agent.ts; ThesisEditor.tsx; investment-thesis.ts; shortcuts-relay.ts; "Preguntar a Siena"; "Crear alerta"; "Importar baseline LEGACY_IMPORT"; "Asociar como tesis efectiva"; "Desasociar tesis"; "Editar tesis"; (sin etiqueta p… [ver fuente] | (await s.services.investmentIntelligence.listTheses(s.ctx)).find; s.services.investmentIntelligence.listTheses; s.services.investmentIntelligence.thesisHistory; s.services.investmentIntelligence.listStrategies; session.services.investmentIntelligence.importLegacyThesis; session.services.investmentIntelligence.associateThesis; session.services.backup.createBa… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/thesis/edit` [apps/mobile/src/app/investment/thesis/edit.tsx:1](../../apps/mobile/src/app/investment/thesis/edit.tsx#L1) | ThesisEditor.tsx; "Cuenta BROKERAGE"; (sin etiqueta propia; texto/hijos o consumidor) | s.services.finance.snapshot; s.services.investmentIntelligence.listStrategies; session.services.investmentIntelligence.saveStrategy; session.services.investmentIntelligence.createThesis | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investment/thesis` [apps/mobile/src/app/investment/thesis/index.tsx:1](../../apps/mobile/src/app/investment/thesis/index.tsx#L1) | "Abrir tesis"; {'Crear tesis ${a.symbol}'} | s.services.investmentIntelligence.listTheses; s.services.investmentIntelligence.listStrategies; s.services.investments.listAssets | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/investments` [apps/mobile/src/app/investments.tsx:1](../../apps/mobile/src/app/investments.tsx#L1) | siena-agent.ts; lookups.ts; market.ts; shortcuts-relay.ts; rows.tsx; "Preguntar a Siena"; "Acciones a monitorear"; "Herramientas de inversión"; "Comprar"; "Vender"; "Dividendo"; "Actualizar"; "Conectar servidor para precios automá… [ver fuente] | s.services.finance.snapshot; s.services.finance.valuations; s.services.finance.investments; session.services.investments.deleteTransaction; services.shortcutIntegrations.list; services.imports.import; services.market.refreshRates; services.market.refreshQuotes; services.watchlist.list; services.watchlist.checkPrices; session.services.transactions.deleteTrans… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | add-menu-shortcuts.mjs, alpha-04.mjs, broker-cash.mjs, home-tab.mjs, portfolio-fixes.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/legal/privacy` [apps/mobile/src/app/legal/privacy.tsx:1](../../apps/mobile/src/app/legal/privacy.tsx#L1) | legal.tsx | Sin llamada directa; ver catálogo e imports | Navegación/UI o feature delegada; seguir imports | legal-dev.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/legal/terms` [apps/mobile/src/app/legal/terms.tsx:1](../../apps/mobile/src/app/legal/terms.tsx#L1) | legal.tsx | Sin llamada directa; ver catálogo e imports | Navegación/UI o feature delegada; seguir imports | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/logs` [apps/mobile/src/app/logs.tsx:1](../../apps/mobile/src/app/logs.tsx#L1) | logs-admin.ts; {copied === 'errors' ? 'Copiado al portapapeles' : 'Copiar errores recientes'}; "Buscar en los registros"; "Todas"; {CATEGORY_LABELS[c]}; "Todo"; "Avisos y errores"; "Solo errores"; {l.message}; "Ver más"; "Simular … [ver fuente] | services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ events: LogLine[] }&gt;('/logs?${q.toString()}'); authCall&lt;LogStats&gt;('/logs/stats'); authCall&lt;MaintenanceOutcome&gt;('/logs/maintenance', { method: 'POST', body: { dryRun } }); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \|… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | logs.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/notifications` [apps/mobile/src/app/notifications.tsx:1](../../apps/mobile/src/app/notifications.tsx#L1) | notifications.tsx; saved-filters.tsx; (sin etiqueta propia; texto/hijos o consumidor); "Leídas"; "No leídas"; "Eliminar"; "Marcar todas como leídas"; "Borrar leídas"; "Todas"; {'No leídas${data.unread &gt; 0 ? ' (${data.unread})' : '… [ver fuente] | s.services.notifications.list; s.services.notifications.unreadCount; session.services.notifications.markAllRead; session.services.notifications.setReadMany; session.services.notifications.remove; session.services.notifications.markRead; session.services.notifications.markUnread; session.services.notifications.markAllRead(session.ctx).then; session.services.n… [ver fuente] | Servicios domain y ctx → repositorios SQLite; sync aparte | alerts.mjs, auto-contributions.mjs, credit-card.mjs, saved-filters.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/onboarding` [apps/mobile/src/app/onboarding.tsx:1](../../apps/mobile/src/app/onboarding.tsx#L1) | lock.tsx; pick-file.ts; shortcuts-relay.ts; account-sync.ts; legacy-web-data.ts; diag.ts; tour.tsx; "Recuperar y guardar en mi cuenta"; "No, empezar sin ellos"; "Reintentar descargar mis datos"; "Empezar de cero de todos modos"; "… [ver fuente] | session.services.backup.restoreBackup; session.services.categories.seedDefaults; services.shortcutIntegrations.list; services.imports.import; s.services.backup.createBackup; services.backup.restoreBackup; authCall('/client-log', { method: 'POST', body: { kind, message, ...(stack ? { stack } : {}), ...(path ? { route: path } : {}) } }); request&lt;T&gt;('${creds.re… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/promo-codes` [apps/mobile/src/app/promo-codes.tsx:1](../../apps/mobile/src/app/promo-codes.tsx#L1) | shortcuts-relay.ts; "Crear código"; "Desactivar"; (sin etiqueta propia; texto/hijos o consumidor); {d === 365 ? '1 año' : '${d} días'}; "Días de Siena+"; "Usos máximos"; "Vence"; "Código propio"; "Nota" | services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ codes: PromoCode[] }&gt;('/promo-codes'); authCall('/promo-codes/${code}', { method: 'DELETE' }); authCall&lt;{ promo: PromoCode }&gt;('/promo-codes', { method: 'POST', body: { days: Number(days), maxUses: maxUses.trim() ? Number(maxUses) : null, expiresOn: expiresOn.trim() \|\| null, note: note.tr… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | siena-plus.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/quick` [apps/mobile/src/app/quick.tsx:1](../../apps/mobile/src/app/quick.tsx#L1) | navigation.ts; ai.ts; ai-status.ts; lookups.ts; pickers.tsx; {flows.length &gt; 1 ? 'Registrar ${flows.length} movimientos' : 'Registrar'}; "Escribe tu movimiento"; "Interpretar con IA · en pausa"; "Interpretar con IA"; (sin etiqueta… [ver fuente] | s.services.finance.snapshot; s.services.settings.getSettings; session.services.transactions.recordIncome; session.services.transactions.recordExpense; Promise.all(ids.map((id) =&gt; session.services.transactions.deleteTransaction(session.ctx, id as never))).then; session.services.transactions.deleteTransaction; services.shortcutIntegrations.list; services.impor… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | agent-chat.mjs, alpha-02.mjs, backup.mjs, charts.mjs, gestures.mjs, home-layout.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/receipt` [apps/mobile/src/app/receipt.tsx:1](../../apps/mobile/src/app/receipt.tsx#L1) | ai.ts; ai-lock.tsx; ai-status.ts; lookups.ts; (sin etiqueta propia; texto/hijos o consumidor); "Ir a Servidor Siena"; "Tomar foto"; "Elegir de fotos"; "Revisar y guardar" | s.services.finance.snapshot; services.shortcutIntegrations.list; services.imports.import; authCall('/account', { method: 'PATCH', body: { aiCloud: on } }); aiCall&lt;unknown&gt;('/parse', { text: text.slice(0, 1000), today: input.today, baseCurrency: input.baseCurrency, categories: input.categories.map((c) =&gt; ({ id: c.id, name: c.name, kind: c.kind })), assets: in… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | ai-cloud.mjs, ai-pause.mjs, alpha-02.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/recurring/[id]` [apps/mobile/src/app/recurring/[id].tsx:1](../../apps/mobile/src/app/recurring/[id].tsx#L1) | recurring-form.tsx | (await s.services.recurring.listRules(s.ctx)).find; s.services.recurring.listRules; s.services.finance.snapshot; session.services.recurring.updateRule; session.services.recurring.createRule; session.services.recurring.deleteRule | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/recurring` [apps/mobile/src/app/recurring/index.tsx:1](../../apps/mobile/src/app/recurring/index.tsx#L1) | lookups.ts; "Nuevo"; "Sin recurrentes"; {'Registrar ${o.rule.name}'}; {s.rule.name}; {r.name} | s.services.finance.snapshot; s.services.finance.subscriptions; session.services.transactions.recordOccurrence; session.services.transactions.deleteTransaction(session.ctx, tx.id).then; session.services.transactions.deleteTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | budget-recommend.mjs, charts.mjs, home-layout.mjs, recurring-menu.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/recurring/new` [apps/mobile/src/app/recurring/new.tsx:1](../../apps/mobile/src/app/recurring/new.tsx#L1) | recurring-form.tsx | s.services.transactions.getTransaction; s.services.finance.snapshot; session.services.recurring.updateRule; session.services.recurring.createRule; session.services.recurring.deleteRule | Servicios domain y ctx → repositorios SQLite; sync aparte | budget-recommend.mjs, charts.mjs, home-layout.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/review/[id]` [apps/mobile/src/app/review/[id].tsx:1](../../apps/mobile/src/app/review/[id].tsx#L1) | lookups.ts; pickers.tsx; "Editar"; {reviewed ? 'Guardar' : 'Confirmar'}; "¿Dónde compraste?"; (sin etiqueta propia; texto/hijos o consumidor); "Quitar" | s.services.transactions.getTransaction; s.services.imports.forTransaction; s.services.categories.listCategories; s.services.accounts.listAccounts; session.services.imports.confirm; session.services.imports.clearLocation(session.ctx, tx.id).then; session.services.imports.clearLocation | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/review/event/[eventId]` [apps/mobile/src/app/review/event/[eventId].tsx:1](../../apps/mobile/src/app/review/event/[eventId].tsx#L1) | shortcuts-relay.ts | (async () =&gt; {
      try {
        const r = await syncInbox(session.services, session.ctx);
        if (r.created &gt; 0) session.refresh();
      } catch {
        // Offline: maybe it was already imported.
      }
      const record = await session.services.imports.forEvent(session.ctx, eventId);
      if (!cancelled) setTarget(record?.transactionId ?? null)… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/rules` [apps/mobile/src/app/rules.tsx:1](../../apps/mobile/src/app/rules.tsx#L1) | pickers.tsx; "Sin reglas"; {r.normalizedMerchant}; "Nueva regla"; "Comercio"; (sin etiqueta propia; texto/hijos o consumidor); "Aplicar a gastos anteriores"; "Guardar"; "Eliminar regla" | s.services.imports.merchantRules; s.services.categories.listCategories; session.services.imports.saveMerchantRule; session.services.imports.deleteMerchantRule | Servicios domain y ctx → repositorios SQLite; sync aparte | agent-chat.mjs, import-statement.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/safe-to-spend` [apps/mobile/src/app/safe-to-spend.tsx:1](../../apps/mobile/src/app/safe-to-spend.tsx#L1) | lookups.ts | s.services.finance.overview | Servicios domain y ctx → repositorios SQLite; sync aparte | smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/sales` [apps/mobile/src/app/sales.tsx:1](../../apps/mobile/src/app/sales.tsx#L1) | sales.ts; "Reintentar"; (sin etiqueta propia; texto/hijos o consumidor); "Actualizar" | services.shortcutIntegrations.list; services.imports.import; authCall&lt;SalesDashboard&gt;('/billing/sales?days=${days}'); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); request&lt;T&gt;('${creds.relayUrl}/api/market/v1${path}', authFor(creds)); request&lt;T&gt;('${creds.rel… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/server` [apps/mobile/src/app/server.tsx:1](../../apps/mobile/src/app/server.tsx#L1) | ai-cloud.tsx; market.ts; shortcuts-relay.ts; "Actualizar precios automáticamente"; "Actualizar ahora"; "Abrir sincronización"; "Desconectar este teléfono"; "Dirección del servidor"; "Correo"; "Contraseña"; "Código de verificación"… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; services.market.refreshRates; services.market.refreshQuotes; services.watchlist.list; services.watchlist.checkPrices; authCall('/account', { method: 'PATCH', body: { aiCloud: on } }); aiCall&lt;unknown&gt;('/parse', { text: text.slice(0, 1000), today: input.today, baseCurrency: input.baseCurrency, catego… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | alpha-02.mjs, alpha-04.mjs, alpha-05.mjs, spaces.mjs, stock-chart.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/sessions` [apps/mobile/src/app/sessions.tsx:1](../../apps/mobile/src/app/sessions.tsx#L1) | security.ts; shortcuts-relay.ts; "Ir a Servidor Siena"; "Cerrar"; "Cerrar sesión en este navegador"; "Renovar credencial de este teléfono" | services.notifications.securityAlert; services.shortcutIntegrations.list; services.imports.import; authCall&lt;{ sessions: ActiveSession[] }&gt;('/sessions'); authCall('/sessions/${id}', { method: 'DELETE' }); authCall&lt;{ events: SecurityEvent[]; cursor: number }&gt;('/events${cursor ? '?after=${cursor}' : ''}'); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init,… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | login.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/settings` [apps/mobile/src/app/settings.tsx:1](../../apps/mobile/src/app/settings.tsx#L1) | account-sync-status.tsx; lock.tsx; pickers.tsx; shortcuts-relay.ts; pwa.ts; ai-cloud.tsx; (sin etiqueta propia; texto/hijos o consumidor); "Menú +"; {session.account ? session.account.name : 'Mi cuenta'}; "Entrar con Face ID, huel… [ver fuente] | s.services.settings.getSettings; s.services.settings.listRates; s.services.accounts.listAccounts; session.services.settings.updateSettings; session.services.settings.addRate; s.services.backup.createBackup; services.backup.restoreBackup; session.services.backup.restoreBackup; services.shortcutIntegrations.list; services.imports.import; agentCall('/thesis/com… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | ai-cloud.mjs, alpha-04.mjs, broker-cash.mjs, form-defaults.mjs, ios-shortcuts.mjs, portfolio-fixes.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/siena-plus` [apps/mobile/src/app/siena-plus.tsx:1](../../apps/mobile/src/app/siena-plus.tsx#L1) | billing.ts; siena-plus-purchase.tsx; shortcuts-relay.ts; ai-status.ts; (sin etiqueta propia; texto/hijos o consumidor); {billing.paying ? 'Administrar suscripción' : 'Ver mis pagos y facturas'}; "Tengo un código promocional"; "Cód… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; authCall&lt;BillingInfo&gt;('/billing'); authCall&lt;{ url: string }&gt;('/billing/checkout', { method: 'POST', body: { interval, method, renew } }); authCall&lt;{ url: string }&gt;('/billing/portal', { method: 'POST' }); request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Re… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | payments-mp.mjs, payments.mjs, sales.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/spaces/[id]` [apps/mobile/src/app/spaces/[id].tsx:1](../../apps/mobile/src/app/spaces/[id].tsx#L1) | spaces.ts; sync.ts; "Abrir este espacio"; "Quitar"; {m.role === 'VIEWER' ? 'Permitir editar' : 'Hacer solo lectura'}; (sin etiqueta propia; texto/hijos o consumidor); "Crear invitación"; "Salir del espacio" | session.services.categories.seedDefaults; services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.categories.deleteCategory(ctx, c.id).catch; services.categories.deleteCategory; services.backup.restoreBackup; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string,… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/spaces` [apps/mobile/src/app/spaces/index.tsx:1](../../apps/mobile/src/app/spaces/index.tsx#L1) | {w.name}; "Detalles"; "Crear espacio compartido"; "Unirme con una invitación" | Sin llamada directa; ver catálogo e imports | Navegación/UI o feature delegada; seguir imports | spaces.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/spaces/join` [apps/mobile/src/app/spaces/join.tsx:1](../../apps/mobile/src/app/spaces/join.tsx#L1) | QrScanner.tsx; spaces.ts; "Unirme"; (sin etiqueta propia; texto/hijos o consumidor); "Escanear código QR"; "Invitación"; "Tu nombre en el espacio" | session.services.categories.seedDefaults; services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.categories.deleteCategory(ctx, c.id).catch; services.categories.deleteCategory; services.backup.restoreBackup; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string,… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | spaces.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/spaces/new` [apps/mobile/src/app/spaces/new.tsx:1](../../apps/mobile/src/app/spaces/new.tsx#L1) | spaces.ts; "Crear espacio"; "Nombre del espacio" | session.services.categories.seedDefaults; services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.categories.deleteCategory(ctx, c.id).catch; services.categories.deleteCategory; services.backup.restoreBackup; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string,… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | spaces.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/stats` [apps/mobile/src/app/stats.tsx:1](../../apps/mobile/src/app/stats.tsx#L1) | lookups.ts; (sin etiqueta propia; texto/hijos o consumidor); "‹ Anterior"; "Siguiente ›" | s.services.finance.statistics; s.services.finance.periodOverview | Servicios domain y ctx → repositorios SQLite; sync aparte | charts.mjs, smoke.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/stock/[symbol]` [apps/mobile/src/app/stock/[symbol].tsx:1](../../apps/mobile/src/app/stock/[symbol].tsx#L1) | market.ts; stock-chart.tsx; stock-study.tsx; "Comprar"; "Vender"; "Precio de compra"; "Precio de venta"; "Nota"; {item ? 'Guardar objetivos' : 'Agregar a monitorear'}; "Quitar de mi lista" | (await s.services.watchlist.list(s.ctx)).find; s.services.watchlist.list; session.services.watchlist.update; session.services.watchlist.add; session.services.watchlist.remove; services.market.refreshRates; services.market.refreshQuotes; services.shortcutIntegrations.list; services.imports.import; services.watchlist.list; services.watchlist.checkPrices; marke… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Identidad / configuración | `/sync` [apps/mobile/src/app/sync.tsx:1](../../apps/mobile/src/app/sync.tsx#L1) | share-file.ts; shortcuts-relay.ts; sync.ts; "Ver el espacio"; "Ir a Servidor Siena"; "Frase secreta"; "Repite la frase"; {joining ? 'Unir y sincronizar' : 'Activar sincronización'}; "Sincronizar ahora"; {'Versión ${v.version} · ${… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; services.backup.createBackup; services.categories.deleteCategory(ctx, c.id).catch; services.categories.deleteCategory; services.backup.restoreBackup; request&lt;T&gt;('${creds.relayUrl}${API}${path}', { ...init, ...a, headers: { ...(init.headers as Record&lt;string, string&gt; \| undefined), ...a.headers } }); … [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | alpha-05.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/tags` [apps/mobile/src/app/tags.tsx:1](../../apps/mobile/src/app/tags.tsx#L1) | "Sin etiquetas"; {'#${tag.name}'}; (sin etiqueta propia; texto/hijos o consumidor); "Guardar"; "Eliminar etiqueta" | s.services.finance.snapshot; session.services.tags.renameTag; session.services.tags.deleteTag | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/transaction/[id]` [apps/mobile/src/app/transaction/[id].tsx:1](../../apps/mobile/src/app/transaction/[id].tsx#L1) | navigation.ts; lookups.ts; transaction-actions.ts; transaction-form.tsx; "Editar"; "Duplicar"; "Convertir en recurrente"; "Ver recurrente"; "Eliminar" | s.services.finance.snapshot; s.services.imports.forTransaction; session.services.transactions.deleteTransaction; session.services.transactions.restoreTransaction(session.ctx, tx.id).then; session.services.transactions.restoreTransaction; s.services.settings.getSettings; session.services.recurring.createInstallmentPlan | Servicios domain y ctx → repositorios SQLite; sync aparte | Sin coincidencia literal de ruta; ver09 | No verificable funcionalmente por inventario estático; NOT RUN |
| Finanzas / utilidades | `/transfer/new` [apps/mobile/src/app/transfer/new.tsx:1](../../apps/mobile/src/app/transfer/new.tsx#L1) | lookups.ts; navigation.ts; pickers.tsx; "Guardar"; (sin etiqueta propia; texto/hijos o consumidor); "Monto recibido"; "Opcional" | s.services.finance.snapshot; session.services.transactions.recordTransfer; session.services.transactions.deleteTransaction(session.ctx, tx.id).then; session.services.transactions.deleteTransaction | Servicios domain y ctx → repositorios SQLite; sync aparte | form-defaults.mjs, portfolio-fixes.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Administración | `/users` [apps/mobile/src/app/users.tsx:1](../../apps/mobile/src/app/users.tsx#L1) | saved-filters.tsx; shortcuts-relay.ts; admin.tsx; (sin etiqueta propia; texto/hijos o consumidor); {'Todos (${data.users.length})'}; {'Siena+ (${plus.length})'}; {'Activos (${active.length})'}; {'Inactivos (${data.users.length - a… [ver fuente] | services.shortcutIntegrations.list; services.imports.import; authCall&lt;UsersResponse&gt;('/users'); authCall&lt;{ user: RemoteUser \| null }&gt;('/me'); authCall&lt;{ approved: { email: string; link: string; emailed: boolean }[] }&gt;('/users/requests/approve-all', { method: 'POST' }); authCall&lt;{ link: string; emailed: boolean; email: string }&gt;('/users/requests/${id}/approve… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | access-request.mjs, account-sync.mjs, accounts-shared-browser.mjs, accounts.mjs, admin-panel.mjs, ai-usage.mjs | No verificable funcionalmente por inventario estático; NOT RUN |
| Inversiones / Agent | `/watchlist` [apps/mobile/src/app/watchlist.tsx:1](../../apps/mobile/src/app/watchlist.tsx#L1) | watchlist.ts; market.ts; stock-study.tsx; "Símbolo de la acción"; {'${m.symbol} · ${m.name ?? ''}'}; {'Abrir ${symbol}'}; (sin etiqueta propia; texto/hijos o consumidor); {'${item.symbol}, ${p === null ? 'sin precio' : fmt(p)}'}; … [ver fuente] | s.services.watchlist.list; services.watchlist.list; services.watchlist.checkPrices; services.shortcutIntegrations.list; services.imports.import; services.market.refreshRates; services.market.refreshQuotes; session.services.watchlist.update; marketCall&lt;{ quotes: MarketQuote[] }&gt;('/quotes?symbols=${encodeURIComponent(symbols.slice(i, i + 50).join(','))}'); req… [ver fuente] | Schemas Zod, selección, auth relay → AgentStore/SQLite cifrado | watchlist.mjs | No verificable funcionalmente por inventario estático; NOT RUN |

## Cadenas críticas completas: validación y persistencia explícitas

Esta tabla complementa las llamadas extraídas en la matriz de cada ruta. Las pruebas citadas existen; su ejecución de esta auditoría se informa en09. `NOT RUN individual` evita convertir una validación de schema presente en una prueba funcional aprobada.

| Módulo | Pantalla | Componente | Acción | API / servicio real | Validación | Persistencia | Prueba candidata | Resultado individual |
|---|---|---|---|---|---|---|---|---|
| Cuentas | /accounts/new, /accounts/[id] | AccountForm | Guardar, archivar, eliminar | services.accounts.createAccount/updateAccount/setArchived/deleteAccount | [account-service.ts:104](../../packages/domain/src/ledger/account-service.ts#L104), ctx/scopes | SqliteStore, accounts y transacciones relacionadas; sync cuenta aparte | domain/ledger-features, storage/sqlite-store, e2e/accounts | NOT RUN individual |
| Ingreso/gasto/reembolso | /expense/new,/income/new,/transaction/[id] | TransactionForm | Guardar/Registrar otro/Deshacer | TransactionService.recordExpense/recordIncome/recordRefund/updateTransaction/deleteTransaction | [transaction-service.ts:126](../../packages/domain/src/ledger/transaction-service.ts#L126), parseInput/scopes, valores minor | transactions, repos del workspace y auditoría domain | domain/ledger-features, money/input-safety, e2e/form-defaults | NOT RUN individual |
| Transferencia | /transfer/new | formulario de ruta | Guardar transferencia | TransactionService.recordTransfer y formulario | transferInput y autorización de cuentas; ver04 | transacciones con vínculo de transferencia; SqliteStore | domain/multi-currency, storage/concurrency | NOT RUN individual |
| Presupuesto | /budget/new,/budget/[id], tab/budget | BudgetForm, period breakdown | Crear/editar/finalizar/eliminar | BudgetService [44](../../packages/domain/src/budgets/service.ts#L44) | budgetInput, permisos y validación categorías/cuentas | budgets, settings/notificaciones según servicio | domain/budget-lifecycle, e2e/budget-lifecycle, alerts | NOT RUN individual |
| Recurrentes | /recurring/new,/recurring/[id] | RecurringForm, AutoPostAgent | Crear/editar/registrar/pausar | RecurringService y transaction service | reglas de fecha/moneda/ctx | recurringRules y transactions | domain/auto-post, card-installments; e2e/recurring-menu | NOT RUN individual |
| Deudas y metas | /debts/*,/goals/* | pantallas + move-money | Crear/abonar/editar/archivar | AccountService/ObligationService/TransactionService según acción | accountFields, restricciones de tipo, scope | accounts/obligations/transactions | domain/obligations, loan-interest; e2e/debts-cards,goal-accounts | NOT RUN individual |
| Compra/venta/dividendo/split | /investment/buy,/sell,/dividend, /stock/[symbol] | TradeForm/stock page | Registrar operación, split, eliminar | [InvestmentService:173](../../packages/domain/src/investments/service.ts#L173) recordBuy/Sell/Dividend/Fee/Split | tradeInput/dividendInput/splitInput, posición/fecha/cuenta BROKERAGE | assets, investmentTransactions, priceSnapshots, transactions efectivo según acción | domain/investments; e2e/broker-cash,portfolio-fixes | NOT RUN individual |
| Candidata sin compra | /investment/research,/opportunities | ResearchCandidateForm | Registrar para investigar | InvestmentService.upsertAsset [111](../../packages/domain/src/investments/service.ts#L111) | asset identity y mapping; no crea compra ficticia | assets; sin posición obligatoria | e2e/research-candidates; domain/investments | NOT RUN individual |
| Watchlist | /watchlist, /stock/[symbol] | pantalla y callbacks watchlist | Agregar/quitar, umbrales, refresh | WatchlistService, features/watchlist y market | schemas de watchlist, ctx | WorkspaceSettings.watchlist y notificaciones | domain/watchlist; e2e/watchlist | NOT RUN individual |
| Research | /investment/research/[assetId] | AssetResearch y loadAssetResearch | Preview al abrir, analizar explícito | POST /api/agent/v1/research/preview, /analyze | selection + asset schema, owner/account/asset, provider capabilities | evidence AgentStore, ResearchReport, AgentRun; fallback local read-only | relay/research; domain/research-analysis | NOT RUN individual |
| Portfolio | /investment/portfolio | Portfolio screen + features/investment-portfolio | Preview/analyze/propuesta/decisión | /portfolio/preview,/analyze,/proposals; /proposals/:id/decision | selection, risk gates, ownership, idempotency | PortfolioRun/AgentRun/Proposal en AgentStore | relay/portfolio; e2e/portfolio-intelligence | NOT RUN individual |
| Thesis | /investment/thesis/* | ThesisEditor, detail | Crear/editar/revisar/aceptar/rechazar | local InvestmentIntelligenceService + /thesis/commit,/review,/decision | thesis schema, expectedHeadRevisionId, user confirmation | investmentTheses, immutable revisions, reviews y decisiones | domain/thesis, relay/thesis, e2e/investment-thesis | NOT RUN individual |
| Scout | /investment/opportunities | Opportunities | screen/enrich/analyze/handoff, guardar candidata | /opportunities/screen,/enrich,/analyze,/handoff; /portfolio/proposals | request/schema, owner/selección, evidencia elegible, top candidates | ScoutReport/AgentRun/SavedOpportunity/Proposal | relay/scout, domain/scout, e2e/opportunity-scout | NOT RUN individual; discovery global no implementado |
| Monitoring | /investment/monitoring/* | editor/evento/historia, foreground | Crear regla/check/ack/snooze | /monitoring/* + InvestmentIntelligenceService.saveMonitoringRule | schema version/owner/user opt-in, confirmación | monitoringRules, eventos/userstate store | relay/monitoring, domain/monitoring, e2e/monitoring | NOT RUN individual |
| Agent Chat | /agent | Agent, Bubble, Collapsible | Open/read/send/cancel/prepare/confirm/delete | /chat/open,/read,/turn,/cancel,/prepare,/confirm,/delete | contextSchema, propietario, turnID/idempotency, previewHash | conversations/messages/actions/audit; draft caché local | relay/agent-chat, e2e/agent-chat,agent-availability | NOT RUN individual |
| Advanced | /investment/advanced,/scenarios,/recommendation-history | AdvancedScreen | Dashboard/scenario/correlation/optimization/explain/link | /advanced/run,/history,/models,/explain,/daily,/link | selection, schemas específicos, evidencia y confirmación de link | AdvancedRun/NAV/outcome/executionLink store; no trading broker | relay/advanced, domain/advanced, e2e/advanced | NOT RUN individual |
| IA anterior | /assistant,/quick,/receipt,/import-statement | assistant/quick entry/statement UI | Preguntar/interpretar/revisar import | /api/ai/v1/ask,/parse,/receipt,/statement según acción | límites tamaño, autenticación/cuota, esquemas salida | borrador/review; ledger solo al confirmar | relay/ai, e2e/ai-cloud,ai-pause,import-statement | NOT RUN individual |
| Importación/exportación | /import-statement,/export | import review / export panel | Leer archivo/revisar/importar/exportar | StatementImportService, workbook/xlsx/PDF local; AI opt-in para formatos que lo requieren | parser/schema/duplicate handling/ctx | ledger en import; archivo descargado en export | domain/statement-import,workbook; e2e/import-statement | NOT RUN individual |
| Backup | /backup | backup panel | Crear/restaurar/cifrar/descifrar archivo | BackupService.createBackup/restoreBackup [67](../../packages/domain/src/backup/service.ts#L67), features/backup | backup schema, versions, ctx/rehome y atomically | archivo usuario y SqliteStore tras restaurar local; no restauración producción | domain/backup-format, storage/agent-persistence; e2e/backup | NOT RUN individual |
| Sync cuenta / shared | /sync,/spaces/*,/onboarding | AccountSyncAgent / spaces UI | Sincronizar/descargar/unir/revocar | /api/data/v1/status,/rows,/verify; /api/sync/v1/spaces/* | auth propietario, capabilities/defaults, roles shared; workspace personal es alias | account_rows/snapshots relay y SQLite local | relay/account-data,sync; storage/account-sync-old-rows; e2e/account-sync | NOT RUN individual |
| Cuenta/sesiones | /account,/sessions | account/security/passkeys | Credenciales/TOTP/passkey/revocar | /api/auth/v1/account/*,/passkeys/*,/sessions/* | sesión usuario, reauth y schemas específicos | users/sessions/passkeys/totp relay | relay/accounts/security; e2e/passkeys,signout-privacy | NOT RUN individual |
| Administración | /admin,/users,/logs,/sales | admin feature + pantallas | Personas/cuotas/logs/ventas | /api/auth/v1/users/*,/settings/*,/logs/*,/billing/sales | ADMIN requerido en servidor; schemas/cotas | users/tokens/settings/log_events/pagos relay; no ledger ajeno | relay/accounts,logs,sales; e2e/admin-panel,logs | NOT RUN individual |

Los endpoints con `*` son familias, no rutas exactas. El registro de guards y los callbacks individuales más abajo permiten resolver cada miembro sin inventar módulos. Para catálogos exhaustivos del API y controles de autorización, consultar03/05/07 y la matriz09; no se confunden roles globales con roles de workspace.

## Catálogo de cada declaración interactiva

La columna 'acción/eventos' contiene el callback literal. Los estados guard/busy/selected son declaraciones de UI: no garantizan idempotencia server-side. Input sin label propio debe revisarse con el Field padre; Field no crea asociación programática (UX-001). Un control repetido bajo map se conserva una vez con su expresión dinámica. Los wrappers públicos con props se inventarían aquí además de cada consumidor.

### apps/mobile/src/app/(tabs)/_layout.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/(tabs)/_layout.tsx:14](../../apps/mobile/src/app/(tabs)/_layout.tsx#L14) AppTabBar | (sin etiqueta propia; texto/hijos o consumidor) | onSelect={press} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/(tabs)/budget.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/(tabs)/budget.tsx:44](../../apps/mobile/src/app/(tabs)/budget.tsx#L44) EmptyState | "Sin presupuestos" | action={{ label: 'Recomendar presupuesto', onPress: () =&gt; router.push('/budget/recommend' as never) }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:49](../../apps/mobile/src/app/(tabs)/budget.tsx#L49) Button | "Crear a mano" | onPress={() =&gt; router.push('/budget/new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:54](../../apps/mobile/src/app/(tabs)/budget.tsx#L54) BudgetCard | (sin etiqueta propia; texto/hijos o consumidor) | onBreakdown={() =&gt; setDetail(u)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:57](../../apps/mobile/src/app/(tabs)/budget.tsx#L57) Button | "Recomendar presupuesto" | onPress={() =&gt; router.push('/budget/recommend' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:58](../../apps/mobile/src/app/(tabs)/budget.tsx#L58) Button | "Plan de imprevistos" | onPress={() =&gt; router.push('/imprevistos' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:59](../../apps/mobile/src/app/(tabs)/budget.tsx#L59) Button | "Nuevo presupuesto" | onPress={() =&gt; router.push('/budget/new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:67](../../apps/mobile/src/app/(tabs)/budget.tsx#L67) BudgetCard | (sin etiqueta propia; texto/hijos o consumidor) | onBreakdown={() =&gt; setDetail(u)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:72](../../apps/mobile/src/app/(tabs)/budget.tsx#L72) PeriodBreakdownSheet | {'Desglose · ${detail.budget.name}'} | onClose={() =&gt; setDetail(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/budget.tsx:122](../../apps/mobile/src/app/(tabs)/budget.tsx#L122) Chip | {u.budget.name} | onPress={() =&gt; setPicked(u.budget.id)} | selected={u.budget.id === usage.budget.id} | NOT RUN |

### apps/mobile/src/app/(tabs)/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/(tabs)/index.tsx:62](../../apps/mobile/src/app/(tabs)/index.tsx#L62) ListItem | {it.title} | onPress={() =&gt; router.push(it.href as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:80](../../apps/mobile/src/app/(tabs)/index.tsx#L80) SectionTitle | "Mis cuentas" | action={{ label: everyday.length &gt; shown.length ? 'Ver todas (${valuations.length})' : 'Ver todas', onPress: () =&gt; router.push('/accounts') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:85](../../apps/mobile/src/app/(tabs)/index.tsx#L85) ListItem | {hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name} | onPress={() =&gt; router.push('/accounts/${v.account.id}' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:93](../../apps/mobile/src/app/(tabs)/index.tsx#L93) ListItem | "Ver todas mis cuentas" | onPress={() =&gt; router.push('/accounts')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:189](../../apps/mobile/src/app/(tabs)/index.tsx#L189) Pressable | {'Espacio compartido ${session.workspace.name}. Cambiar de espacio'} | onPress={() =&gt; router.push('/spaces')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:200](../../apps/mobile/src/app/(tabs)/index.tsx#L200) IconButton | {'Privacidad: ${privacy === 'normal' ? 'normal' : privacy === 'amounts' ? 'montos ocultos' : 'completa'}. Cambiar'} | onPress={() =&gt; session.setPref('privacy', NEXT_PRIVACY[privacy])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:206](../../apps/mobile/src/app/(tabs)/index.tsx#L206) IconButton | "Configuración" | onPress={() =&gt; router.push('/settings')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:214](../../apps/mobile/src/app/(tabs)/index.tsx#L214) EmptyState | "Agrega tu primera cuenta" | action={{ label: 'Agregar cuenta', onPress: () =&gt; router.push('/accounts/new') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:221](../../apps/mobile/src/app/(tabs)/index.tsx#L221) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | onChange={chooseGranularity}; options={[ { value: 'MONTH', label: 'Mes' }, { value: 'CUSTOM', label: 'Personalizado' }, ]} | value={granularity} | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:232](../../apps/mobile/src/app/(tabs)/index.tsx#L232) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setPicking(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:237](../../apps/mobile/src/app/(tabs)/index.tsx#L237) PeriodSelector | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAnchor} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:239](../../apps/mobile/src/app/(tabs)/index.tsx#L239) Sheet | "¿Desde qué día?" | onClose={() =&gt; setPicking(false)} | visible={picking} | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:242](../../apps/mobile/src/app/(tabs)/index.tsx#L242) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={chooseStart} | value={customStart as never} | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:249](../../apps/mobile/src/app/(tabs)/index.tsx#L249) OptionalDatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(d) =&gt; chooseEnd(d)} | value={customEnd as never} | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:250](../../apps/mobile/src/app/(tabs)/index.tsx#L250) Button | "Listo" | onPress={() =&gt; setPicking(false)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:253](../../apps/mobile/src/app/(tabs)/index.tsx#L253) BalanceCard | (sin etiqueta propia; texto/hijos o consumidor) | onBreakdown={setBreakdown} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:255](../../apps/mobile/src/app/(tabs)/index.tsx#L255) PeriodBreakdownSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setBreakdown(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:286](../../apps/mobile/src/app/(tabs)/index.tsx#L286) SectionTitle | "Últimos movimientos" | action={{ label: 'Ver todos', onPress: () =&gt; router.push('/movements') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:288](../../apps/mobile/src/app/(tabs)/index.tsx#L288) EmptyState | "Todavía no tienes movimientos." | action={{ label: 'Registrar mi primer gasto', onPress: () =&gt; router.push('/gasto-rapido') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:302](../../apps/mobile/src/app/(tabs)/index.tsx#L302) ListItem | "Patrimonio neto" | onPress={() =&gt; router.push('/accounts')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:311](../../apps/mobile/src/app/(tabs)/index.tsx#L311) ListItem | "Inversiones" | onPress={() =&gt; router.push('/investments')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:323](../../apps/mobile/src/app/(tabs)/index.tsx#L323) ListItem | "Presupuestos" | onPress={() =&gt; router.push('/budget')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:334](../../apps/mobile/src/app/(tabs)/index.tsx#L334) ListItem | "Próximos pagos" | onPress={() =&gt; router.push('/recurring')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:345](../../apps/mobile/src/app/(tabs)/index.tsx#L345) ListItem | "Me deben" | onPress={() =&gt; router.push('/debts')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:356](../../apps/mobile/src/app/(tabs)/index.tsx#L356) ListItem | "Debo" | onPress={() =&gt; router.push({ pathname: '/debts', params: { tab: 'owe' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:367](../../apps/mobile/src/app/(tabs)/index.tsx#L367) ListItem | "Metas" | onPress={() =&gt; router.push('/goals')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:375](../../apps/mobile/src/app/(tabs)/index.tsx#L375) ListItem | "Calendario" | onPress={() =&gt; router.push('/calendar')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:377](../../apps/mobile/src/app/(tabs)/index.tsx#L377) ListItem | "Estadísticas y gráficas" | onPress={() =&gt; router.push('/stats')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/index.tsx:391](../../apps/mobile/src/app/(tabs)/index.tsx#L391) ListItem | "Inversiones" | onPress={() =&gt; router.push('/investments')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/(tabs)/more.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/(tabs)/more.tsx:45](../../apps/mobile/src/app/(tabs)/more.tsx#L45) ListItem | "Administración" | onPress={() =&gt; router.push('/admin' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:60](../../apps/mobile/src/app/(tabs)/more.tsx#L60) ListItem | {item.label} | onPress={locked ? () =&gt; toast({ message: aiLockMessage() }) : item.href ? () =&gt; router.push(item.href as never) : undefined} | disabled={!!item.soon} | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:73](../../apps/mobile/src/app/(tabs)/more.tsx#L73) ListItem | "Enviar comentario" | onPress={() =&gt; router.push('/feedback' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:80](../../apps/mobile/src/app/(tabs)/more.tsx#L80) ListItem | "Conoce Siena" | onPress={() =&gt; { router.navigate('/' as never); tour?.replay(); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:92](../../apps/mobile/src/app/(tabs)/more.tsx#L92) ListItem | "Términos de servicio" | onPress={() =&gt; router.push('/legal/terms' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:94](../../apps/mobile/src/app/(tabs)/more.tsx#L94) ListItem | "Política de privacidad" | onPress={() =&gt; router.push('/legal/privacy' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/more.tsx:97](../../apps/mobile/src/app/(tabs)/more.tsx#L97) ListItem | "Connect with the Dev: Instagram @reynol_1" | onPress={() =&gt; void Linking.openURL(DEV_INSTAGRAM)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/(tabs)/movements.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/(tabs)/movements.tsx:152](../../apps/mobile/src/app/(tabs)/movements.tsx#L152) Input | "Buscar movimientos" | onChangeText={setText} | value={text} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:154](../../apps/mobile/src/app/(tabs)/movements.tsx#L154) Chip | {activeFilters ? 'Filtros · ${activeFilters}' : 'Filtros'} | onPress={() =&gt; setShowFilters((v) =&gt; !v)} | selected={showFilters \|\| activeFilters &gt; 0} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:156](../../apps/mobile/src/app/(tabs)/movements.tsx#L156) SavedFiltersBar | (sin etiqueta propia; texto/hijos o consumidor) | onApply={(f) =&gt; (f.id === activeSaved?.id ? (setText(''), clear()) : apply(f.value))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:166](../../apps/mobile/src/app/(tabs)/movements.tsx#L166) Select | "Periodo" | onChange={(v) =&gt; v && setPeriod(v as Period)}; options={PERIODS.map((x) =&gt; ({ id: x.value, label: x.label }))} | value={period} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:168](../../apps/mobile/src/app/(tabs)/movements.tsx#L168) MultiSelect | "Tipo" | onChange={(ids) =&gt; setTypes(ids as typeof types)}; options={TYPES.map((t) =&gt; ({ id: t.value, label: t.label }))} | value={types} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:170](../../apps/mobile/src/app/(tabs)/movements.tsx#L170) MultiSelect | "Cuenta" | onChange={setAccountIds}; options={data.accounts.map((a) =&gt; ({ id: a.id, label: a.name }))} | value={accountIds} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:172](../../apps/mobile/src/app/(tabs)/movements.tsx#L172) MultiSelect | "Categoría" | onChange={setCategoryIds}; options={data.categories.filter((c) =&gt; c.parentId === null).map((c) =&gt; ({ id: c.id, label: c.name, icon: c.icon }))} | value={categoryIds} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:176](../../apps/mobile/src/app/(tabs)/movements.tsx#L176) MultiSelect | "Etiqueta" | onChange={setTagIds}; options={data.tags.map((t) =&gt; ({ id: t.id, label: '#${t.name}' }))} | value={tagIds} | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:180](../../apps/mobile/src/app/(tabs)/movements.tsx#L180) Chip | "Limpiar filtros" | onPress={clear} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/(tabs)/movements.tsx:190](../../apps/mobile/src/app/(tabs)/movements.tsx#L190) EmptyState | "Todavía no tienes movimientos." | action={{ label: 'Registrar mi primer gasto', onPress: () =&gt; router.push('/expense/new') }} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/+not-found.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/+not-found.tsx:8](../../apps/mobile/src/app/+not-found.tsx#L8) Button | "Ir al inicio" | onPress={() =&gt; router.replace('/')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/_layout.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/_layout.tsx:58](../../apps/mobile/src/app/_layout.tsx#L58) Button | "Iniciar sesión" | onPress={() =&gt; window.location.replace("/login/")} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/_layout.tsx:62](../../apps/mobile/src/app/_layout.tsx#L62) Button | "Reintentar" | onPress={() =&gt; session.restart()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/_layout.tsx:88](../../apps/mobile/src/app/_layout.tsx#L88) Button | "Reintentar" | onPress={() =&gt; session.restart()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/_layout.tsx:118](../../apps/mobile/src/app/_layout.tsx#L118) Stack.Screen | (sin etiqueta propia; texto/hijos o consumidor) | options={{ gestureEnabled: false, animation: "fade" }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/_layout.tsx:135](../../apps/mobile/src/app/_layout.tsx#L135) Stack.Screen | (sin etiqueta propia; texto/hijos o consumidor) | options={{ presentation: "modal", animation: Platform.OS === "web" ? "none" : "slide_from_bottom" }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/_layout.tsx:143](../../apps/mobile/src/app/_layout.tsx#L143) AppTabBar | (sin etiqueta propia; texto/hijos o consumidor) | onSelect={(name) =&gt; router.navigate(TAB_PATHS[name] as never)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/account.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/account.tsx:36](../../apps/mobile/src/app/account.tsx#L36) EmptyState | "Sin conexión con el servidor" | action={{ label: 'Reintentar', onPress: () =&gt; setVersion((v) =&gt; v + 1) }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:47](../../apps/mobile/src/app/account.tsx#L47) EmptyState | "Sin cuenta en este dispositivo" | action={{ label: 'Iniciar sesión', onPress: () =&gt; router.push('/server') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:73](../../apps/mobile/src/app/account.tsx#L73) Button | "Cambiar nombre" | onPress={() =&gt; setSheet('name')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:78](../../apps/mobile/src/app/account.tsx#L78) ListItem | "Contraseña" | onPress={() =&gt; setSheet('password')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:80](../../apps/mobile/src/app/account.tsx#L80) ListItem | "Verificación en dos pasos" | onPress={data?.twoFactorAvailable \|\| me.twoFactor ? () =&gt; setSheet(me.twoFactor ? 'totp-off' : 'totp') : undefined} | disabled={!data?.twoFactorAvailable && !me.twoFactor} | NOT RUN |
| [apps/mobile/src/app/account.tsx:87](../../apps/mobile/src/app/account.tsx#L87) ListItem | "Sesiones activas" | onPress={() =&gt; router.push('/sessions')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:92](../../apps/mobile/src/app/account.tsx#L92) ListItem | "Administración" | onPress={() =&gt; router.push('/admin' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:99](../../apps/mobile/src/app/account.tsx#L99) Button | "Cerrar sesión" | onPress={() =&gt; setConfirmOut(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:101](../../apps/mobile/src/app/account.tsx#L101) NameSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setSheet(null)}; onDone={() =&gt; (setSheet(null), setVersion((v) =&gt; v + 1), toast({ message: 'Nombre actualizado' }))} | visible={sheet === 'name'} | NOT RUN |
| [apps/mobile/src/app/account.tsx:102](../../apps/mobile/src/app/account.tsx#L102) PasswordSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setSheet(null)}; onDone={(m) =&gt; (setSheet(null), toast({ message: m }))} | visible={sheet === 'password'} | NOT RUN |
| [apps/mobile/src/app/account.tsx:103](../../apps/mobile/src/app/account.tsx#L103) TotpSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; (setSheet(null), setVersion((v) =&gt; v + 1))} | visible={sheet === 'totp'} | NOT RUN |
| [apps/mobile/src/app/account.tsx:104](../../apps/mobile/src/app/account.tsx#L104) TotpOffSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setSheet(null)}; onDone={() =&gt; (setSheet(null), setVersion((v) =&gt; v + 1), toast({ message: 'Verificación en dos pasos desactivada' }))} | visible={sheet === 'totp-off'} | NOT RUN |
| [apps/mobile/src/app/account.tsx:105](../../apps/mobile/src/app/account.tsx#L105) ConfirmSheet | "¿Cerrar sesión?" | onClose={() =&gt; setConfirmOut(false)}; onConfirm={() =&gt; void signOut()} | visible={confirmOut} | NOT RUN |
| [apps/mobile/src/app/account.tsx:143](../../apps/mobile/src/app/account.tsx#L143) Button | "Quitar" | onPress={() =&gt; setRemoving(p)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:146](../../apps/mobile/src/app/account.tsx#L146) Button | "Agregar este dispositivo" | onPress={() =&gt; setAdding(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:148](../../apps/mobile/src/app/account.tsx#L148) AddPasskeySheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setAdding(false)}; onDone={() =&gt; (setAdding(false), setVersion((v) =&gt; v + 1), toast({ message: 'Llave de acceso agregada' }))} | visible={adding} | NOT RUN |
| [apps/mobile/src/app/account.tsx:149](../../apps/mobile/src/app/account.tsx#L149) ConfirmSheet | "¿Quitar esta llave de acceso?" | onClose={() =&gt; setRemoving(null)}; onConfirm={() =&gt; { const p = removing; setRemoving(null); if (p) void removePasskey(p.id).then(() =&gt; (setVersion((v) =&gt; v + 1), toast({ message: 'Llave de acceso quitada' }))); }} | visible={removing !== null} | NOT RUN |
| [apps/mobile/src/app/account.tsx:185](../../apps/mobile/src/app/account.tsx#L185) Sheet | "Entrar con Face ID" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/account.tsx:188](../../apps/mobile/src/app/account.tsx#L188) PasswordInput | "Contraseña" | onChangeText={setPassword} | value={password} | NOT RUN |
| [apps/mobile/src/app/account.tsx:191](../../apps/mobile/src/app/account.tsx#L191) Input | "Nombre de la llave de acceso" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/account.tsx:194](../../apps/mobile/src/app/account.tsx#L194) Button | "Continuar" | onPress={() =&gt; void add()} | disabled={!password}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/account.tsx:204](../../apps/mobile/src/app/account.tsx#L204) Sheet | "Tu nombre" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/account.tsx:206](../../apps/mobile/src/app/account.tsx#L206) Input | "Nombre" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/account.tsx:209](../../apps/mobile/src/app/account.tsx#L209) Button | "Guardar" | onPress={() =&gt; void authCall('/account', { method: 'PATCH', body: { name: name.trim() } }) // The greeting on this device too, not only the account. .then(() =&gt; session.renameMe(name.trim())) .then(onDone) .catch((e: unknown) =&gt; setError(er… [ver fuente] | disabled={!name.trim()} | NOT RUN |
| [apps/mobile/src/app/account.tsx:259](../../apps/mobile/src/app/account.tsx#L259) Sheet | "Cambiar contraseña" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/account.tsx:261](../../apps/mobile/src/app/account.tsx#L261) Input | (sin etiqueta propia; texto/hijos o consumidor) | Sin callback explícito; delegado | value={email} | NOT RUN |
| [apps/mobile/src/app/account.tsx:263](../../apps/mobile/src/app/account.tsx#L263) PasswordInput | "Contraseña actual" | onChangeText={setCurrent} | value={current} | NOT RUN |
| [apps/mobile/src/app/account.tsx:266](../../apps/mobile/src/app/account.tsx#L266) PasswordInput | "Contraseña nueva" | onChangeText={setNext} | value={next} | NOT RUN |
| [apps/mobile/src/app/account.tsx:270](../../apps/mobile/src/app/account.tsx#L270) PasswordInput | "Repite la contraseña nueva" | onChangeText={setConfirm}; onSubmitEditing={() =&gt; void save()} | value={confirm} | NOT RUN |
| [apps/mobile/src/app/account.tsx:273](../../apps/mobile/src/app/account.tsx#L273) Button | "Cambiar contraseña" | onPress={() =&gt; void save()} | disabled={!current \|\| !next \|\| !confirm}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/account.tsx:318](../../apps/mobile/src/app/account.tsx#L318) Sheet | "Verificación en dos pasos" | onClose={close} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/account.tsx:329](../../apps/mobile/src/app/account.tsx#L329) Button | "Ya los guardé" | onPress={close} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/account.tsx:340](../../apps/mobile/src/app/account.tsx#L340) Input | "Código de verificación" | onChangeText={setCode} | value={code} | NOT RUN |
| [apps/mobile/src/app/account.tsx:343](../../apps/mobile/src/app/account.tsx#L343) PasswordInput | "Contraseña" | onChangeText={setPassword} | value={password} | NOT RUN |
| [apps/mobile/src/app/account.tsx:346](../../apps/mobile/src/app/account.tsx#L346) Button | "Activar" | onPress={() =&gt; void enable()} | disabled={code.length !== 6 \|\| !password}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/account.tsx:352](../../apps/mobile/src/app/account.tsx#L352) Button | "Empezar" | onPress={() =&gt; void start()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/account.tsx:379](../../apps/mobile/src/app/account.tsx#L379) Sheet | "Desactivar verificación en dos pasos" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/account.tsx:382](../../apps/mobile/src/app/account.tsx#L382) PasswordInput | "Contraseña" | onChangeText={setPassword} | value={password} | NOT RUN |
| [apps/mobile/src/app/account.tsx:385](../../apps/mobile/src/app/account.tsx#L385) Input | "Código de verificación" | onChangeText={setCode} | value={code} | NOT RUN |
| [apps/mobile/src/app/account.tsx:388](../../apps/mobile/src/app/account.tsx#L388) Button | "Desactivar" | onPress={() =&gt; void off()} | disabled={!password \|\| !code}; busy={busy} | NOT RUN |

### apps/mobile/src/app/accounts/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/accounts/[id].tsx:107](../../apps/mobile/src/app/accounts/[id].tsx#L107) YieldCard | (sin etiqueta propia; texto/hijos o consumidor) | onEdit={() =&gt; setEditing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:111](../../apps/mobile/src/app/accounts/[id].tsx#L111) Button | "Pagar tarjeta" | onPress={() =&gt; setPaying(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:117](../../apps/mobile/src/app/accounts/[id].tsx#L117) Button | "Depositar" | onPress={() =&gt; router.push({ pathname: '/transfer/new', params: { to: account.id } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:118](../../apps/mobile/src/app/accounts/[id].tsx#L118) Button | "Ajustar saldo" | onPress={() =&gt; (setNewBalance(formatMinor(isCard ? used : data.balance, account.currency)), setAdjusting(true))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:122](../../apps/mobile/src/app/accounts/[id].tsx#L122) Button | "Importar estado de cuenta (CSV)" | onPress={() =&gt; router.push({ pathname: '/import-statement', params: { account: account.id } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:139](../../apps/mobile/src/app/accounts/[id].tsx#L139) Button | "Editar cuenta" | onPress={() =&gt; setEditing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:140](../../apps/mobile/src/app/accounts/[id].tsx#L140) Button | {account.archivedAt ? 'Reactivar cuenta' : 'Archivar cuenta'} | onPress={() =&gt; setConfirm('archive')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:141](../../apps/mobile/src/app/accounts/[id].tsx#L141) Button | "Eliminar cuenta" | onPress={() =&gt; setConfirm('delete')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:143](../../apps/mobile/src/app/accounts/[id].tsx#L143) PayCardSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setPaying(false)} | visible={paying} | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:144](../../apps/mobile/src/app/accounts/[id].tsx#L144) Sheet | "Ajustar saldo" | onClose={() =&gt; setAdjusting(false)} | visible={adjusting} | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:146](../../apps/mobile/src/app/accounts/[id].tsx#L146) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setNewBalance} | value={newBalance} | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:147](../../apps/mobile/src/app/accounts/[id].tsx#L147) Button | "Guardar ajuste" | onPress={adjust} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/[id].tsx:149](../../apps/mobile/src/app/accounts/[id].tsx#L149) ConfirmSheet | {confirm === 'delete' ? '¿Eliminar cuenta?' : account.archivedAt ? '¿Reactivar cuenta?' : '¿Archivar cuenta?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; void run(confirm!)} | visible={confirm !== null} | NOT RUN |

### apps/mobile/src/app/accounts/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/accounts/index.tsx:63](../../apps/mobile/src/app/accounts/index.tsx#L63) ListItem | {hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name} | onPress={() =&gt; router.push(routeForAccount(v.account) as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:82](../../apps/mobile/src/app/accounts/index.tsx#L82) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | onChange={choose}; options={[ { value: 'type', label: 'Por tipo' }, { value: 'currency', label: 'Por moneda' }, ]} | value={view} | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:92](../../apps/mobile/src/app/accounts/index.tsx#L92) EmptyState | "Sin cuentas" | action={{ label: 'Agregar cuenta', onPress: () =&gt; router.push('/accounts/new') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:135](../../apps/mobile/src/app/accounts/index.tsx#L135) ListItem | {hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name} | onPress={() =&gt; router.push(routeForAccount(v.account) as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:152](../../apps/mobile/src/app/accounts/index.tsx#L152) ListItem | {v.account.name} | onPress={() =&gt; router.push('/accounts/${v.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:154](../../apps/mobile/src/app/accounts/index.tsx#L154) Button | "Agregar tipo de cambio" | onPress={() =&gt; router.push('/settings')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/accounts/index.tsx:158](../../apps/mobile/src/app/accounts/index.tsx#L158) Button | "Agregar cuenta" | onPress={() =&gt; router.push('/accounts/new')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/add-menu-settings.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/add-menu-settings.tsx:26](../../apps/mobile/src/app/add-menu-settings.tsx#L26) ReorderList | (sin etiqueta propia; texto/hijos o consumidor) | onMove={(from, to) =&gt; { const next = order.filter((id) =&gt; ADD_ACTIONS.some((a) =&gt; a.id === id)); const [moved] = next.splice(from, 1); next.splice(to, 0, moved!); save(next); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/add-menu-settings.tsx:44](../../apps/mobile/src/app/add-menu-settings.tsx#L44) IconButton | {'Subir ${a.label}'} | onPress={() =&gt; move(id, -1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/add-menu-settings.tsx:45](../../apps/mobile/src/app/add-menu-settings.tsx#L45) IconButton | {'Bajar ${a.label}'} | onPress={() =&gt; move(id, 1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/add-menu-settings.tsx:46](../../apps/mobile/src/app/add-menu-settings.tsx#L46) Toggle | {'Mostrar ${a.label}'} | onValueChange={() =&gt; save(order.filter((x) =&gt; x !== id))} | disabled={order.length &lt;= 1}; value=true | NOT RUN |
| [apps/mobile/src/app/add-menu-settings.tsx:58](../../apps/mobile/src/app/add-menu-settings.tsx#L58) Toggle | {'Mostrar ${a.label}'} | onValueChange={() =&gt; save([...order, a.id])} | value={false} | NOT RUN |
| [apps/mobile/src/app/add-menu-settings.tsx:63](../../apps/mobile/src/app/add-menu-settings.tsx#L63) Button | "Restablecer" | onPress={() =&gt; session.setPref('addMenu', null)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/admin.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/admin.tsx:59](../../apps/mobile/src/app/admin.tsx#L59) Button | "Reintentar" | onPress={() =&gt; setVersion((v) =&gt; v + 1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:77](../../apps/mobile/src/app/admin.tsx#L77) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; users('requests')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:86](../../apps/mobile/src/app/admin.tsx#L86) Stat | "Cuentas activas" | onPress={() =&gt; users()} | value={String(active.length)} | NOT RUN |
| [apps/mobile/src/app/admin.tsx:87](../../apps/mobile/src/app/admin.tsx#L87) Stat | "Solicitudes" | onPress={() =&gt; users('requests')} | value={String(requests)} | NOT RUN |
| [apps/mobile/src/app/admin.tsx:89](../../apps/mobile/src/app/admin.tsx#L89) Stat | "Siena+" | onPress={() =&gt; router.push('/users?filter=plus' as never)} | value={String(plus)} | NOT RUN |
| [apps/mobile/src/app/admin.tsx:94](../../apps/mobile/src/app/admin.tsx#L94) ListItem | "Usuarios" | onPress={() =&gt; users()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:96](../../apps/mobile/src/app/admin.tsx#L96) ListItem | "Usuarios con Siena+" | onPress={() =&gt; router.push('/users?filter=plus' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:98](../../apps/mobile/src/app/admin.tsx#L98) ListItem | "Solicitudes de acceso" | onPress={() =&gt; users('requests')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:105](../../apps/mobile/src/app/admin.tsx#L105) ListItem | "Invitaciones" | onPress={() =&gt; users('invites')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:112](../../apps/mobile/src/app/admin.tsx#L112) ListItem | "Enlaces de invitación" | onPress={() =&gt; router.push('/group-links' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:124](../../apps/mobile/src/app/admin.tsx#L124) ListItem | "Fallos y sugerencias" | onPress={() =&gt; router.push('/feedback-inbox' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:140](../../apps/mobile/src/app/admin.tsx#L140) ListItem | "Límites de IA" | onPress={() =&gt; (data.aiQuotas ? setQuotas(true) : undefined)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:147](../../apps/mobile/src/app/admin.tsx#L147) ListItem | "IA por cuenta" | onPress={() =&gt; users()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:158](../../apps/mobile/src/app/admin.tsx#L158) ListItem | "Registros" | onPress={() =&gt; router.push('/logs' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:163](../../apps/mobile/src/app/admin.tsx#L163) ListItem | "Ventas" | onPress={() =&gt; router.push('/sales' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:165](../../apps/mobile/src/app/admin.tsx#L165) ListItem | "Códigos promocionales" | onPress={() =&gt; router.push('/promo-codes' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:167](../../apps/mobile/src/app/admin.tsx#L167) ListItem | "Cómo lo ven los usuarios" | onPress={() =&gt; router.push('/siena-plus' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:172](../../apps/mobile/src/app/admin.tsx#L172) QuotasSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setQuotas(false)}; onDone={() =&gt; { setQuotas(false); setVersion((v) =&gt; v + 1); toast({ message: 'Límites de IA actualizados' }); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/admin.tsx:189](../../apps/mobile/src/app/admin.tsx#L189) Pressable | {'${label}: ${value}. ${detail}'} | onPress={onPress} | disabled={!onPress} | NOT RUN |

### apps/mobile/src/app/agent.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/agent.tsx:56](../../apps/mobile/src/app/agent.tsx#L56) Button | "Cancelar consulta" | onPress={()=&gt;void cancel()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:58](../../apps/mobile/src/app/agent.tsx#L58) Input | "Mensaje para Siena" | onChangeText={edit} | value={draft} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:59](../../apps/mobile/src/app/agent.tsx#L59) Button | "Enviar a Siena" | onPress={()=&gt;void send()} | disabled={!thread\|\|!online\|\|!draft.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:66](../../apps/mobile/src/app/agent.tsx#L66) Chip | {a.name} | onPress={()=&gt;{if(!busy){const next=accounts.includes(a.id)?accounts.filter(x=&gt;x!==a.id):[...accounts,a.id];setAccounts(next);router.setParams({entry:JSON.stringify({...entry,workspaceId:s.workspace.id,accountIds:next})});setProposalReport(n… [ver fuente] | selected={accounts.includes(a.id)} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:72](../../apps/mobile/src/app/agent.tsx#L72) Chip | {a.label} | onPress={()=&gt;navigate(a.destination)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:72](../../apps/mobile/src/app/agent.tsx#L72) Chip | {a.label} | onPress={()=&gt;edit(a.text)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:73](../../apps/mobile/src/app/agent.tsx#L73) Button | "Confirmar exactamente esta acción" | onPress={()=&gt;void work(async()=&gt;{await decideAgentAction(p,'ACCEPTED');setThread(await readAgentThread(thread.conversation.id));s.refresh();})} | disabled={!online\|\|busy\|\|hidden} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:73](../../apps/mobile/src/app/agent.tsx#L73) Button | "Rechazar acción" | onPress={()=&gt;void work(async()=&gt;{await decideAgentAction(p,'REJECTED');setThread(await readAgentThread(thread.conversation.id));})} | disabled={!online\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:74](../../apps/mobile/src/app/agent.tsx#L74) Suggestions | (sin etiqueta propia; texto/hijos o consumidor) | onPick={edit} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:74](../../apps/mobile/src/app/agent.tsx#L74) Suggestions | (sin etiqueta propia; texto/hijos o consumidor) | onPick={edit} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:75](../../apps/mobile/src/app/agent.tsx#L75) Chip | {v==='PRICE_BELOW'?'Si baja de':'Si sube de'} | onPress={()=&gt;setDirection(v)} | selected={direction===v} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:75](../../apps/mobile/src/app/agent.tsx#L75) Input | "Precio de alerta" | onChangeText={setThreshold} | value={threshold} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:75](../../apps/mobile/src/app/agent.tsx#L75) Button | "Preparar alerta" | onPress={()=&gt;void work(async()=&gt;{const a=data?.assets.find(a=&gt;a.id===entry.assetId);if(!a?.identity\|\|!thread)throw new Error('Este activo no tiene su mercado de origen registrado.');setThread(await prepareAgentAction(thread,{type:'CREATE_AL… [ver fuente] | disabled={!online\|\|!thread\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:75](../../apps/mobile/src/app/agent.tsx#L75) Button | "Configurar otra regla" | onPress={()=&gt;router.push('/investment/monitoring/edit')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:76](../../apps/mobile/src/app/agent.tsx#L76) Button | "Guardar esta oportunidad" | onPress={()=&gt;void work(async()=&gt;{if(thread)setThread(await prepareAgentAction(thread,{type:'SAVE_OPPORTUNITY',note:''}));})} | disabled={!online\|\|!thread\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:77](../../apps/mobile/src/app/agent.tsx#L77) Button | "Ver acciones disponibles" | onPress={()=&gt;void work(async()=&gt;{const r=await agentCall&lt;{reports:PortfolioReport[]}&gt;('/portfolio/history',{selection:thread.conversation.context.selection});setProposalReport(r.reports[0]??null);if(!r.reports.length)setMessage('Primero píd… [ver fuente] | disabled={!online\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:77](../../apps/mobile/src/app/agent.tsx#L77) Button | {'Preparar propuesta: ${a.action}'} | onPress={()=&gt;void work(async()=&gt;setThread(await prepareAgentAction(thread,{type:'CREATE_PROPOSAL',runId:proposalReport.id,assetId:a.assetId,accountId:a.accountId})))} | disabled={!online\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:79](../../apps/mobile/src/app/agent.tsx#L79) Button | "Ver portafolio local" | onPress={()=&gt;router.push('/investment/portfolio')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:80](../../apps/mobile/src/app/agent.tsx#L80) Button | "Investigar una acción" | onPress={()=&gt;router.push('/investment/research')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:81](../../apps/mobile/src/app/agent.tsx#L81) Button | "Conversaciones anteriores" | onPress={()=&gt;void work(async()=&gt;setHistory(await agentConversations()))} | disabled={!online\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:82](../../apps/mobile/src/app/agent.tsx#L82) Button | {'${modeLabels[c.context.entry.mode]} · ${new Date(c.updatedAt).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}'} | onPress={()=&gt;{if(busy)return;router.replace({pathname:'/agent',params:{entry:JSON.stringify(c.context.entry),conversationId:c.id}});setAccounts(c.context.selection?.accountIds??[]);}} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/agent.tsx:83](../../apps/mobile/src/app/agent.tsx#L83) Button | "Reintentar conexión" | onPress={()=&gt;setRetry(v=&gt;v+1)} | disabled={busy\|\|connecting} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:84](../../apps/mobile/src/app/agent.tsx#L84) Button | "Eliminar conversación" | onPress={()=&gt;setDeletePreview(true)} | disabled={!online\|\|busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:84](../../apps/mobile/src/app/agent.tsx#L84) Button | "Confirmar eliminación del historial" | onPress={()=&gt;void work(async()=&gt;{await deleteAgentThread(thread);setThread(null);setDeletePreview(false);attempt.current=null;setMessage('Historial eliminado. Puedes abrir una conversación nueva.');})} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/agent.tsx:84](../../apps/mobile/src/app/agent.tsx#L84) Button | "Conservar historial" | onPress={()=&gt;setDeletePreview(false)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/ai-usage.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/ai-usage.tsx:96](../../apps/mobile/src/app/ai-usage.tsx#L96) Button | "Conocer Siena+" | onPress={() =&gt; router.push('/siena-plus' as never)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/asset/[symbol].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/asset/[symbol].tsx:59](../../apps/mobile/src/app/asset/[symbol].tsx#L59) IconButton | {asset.isFavorite ? 'Quitar de favoritos' : 'Agregar a favoritos'} | onPress={() =&gt; void session.services.investments.setFavorite(session.ctx, asset.id, !asset.isFavorite).then(session.refresh)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:61](../../apps/mobile/src/app/asset/[symbol].tsx#L61) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"ASSET",mode:"ASSET_RESEARCH",workspaceId:session.workspace.id,assetId:asset.id})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:113](../../apps/mobile/src/app/asset/[symbol].tsx#L113) Button | "Comprar" | onPress={() =&gt; router.push({ pathname: '/investment/buy', params: { symbol: asset.symbol } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:114](../../apps/mobile/src/app/asset/[symbol].tsx#L114) Button | "Vender" | onPress={() =&gt; router.push({ pathname: '/investment/sell', params: { symbol: asset.symbol } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:121](../../apps/mobile/src/app/asset/[symbol].tsx#L121) QuantityInput | "Precio actual" | onChange={setPrice} | value={price} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:123](../../apps/mobile/src/app/asset/[symbol].tsx#L123) Button | "Guardar" | onPress={savePrice} | disabled={!price} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:134](../../apps/mobile/src/app/asset/[symbol].tsx#L134) Input | "Acciones nuevas del split" | onChangeText={setSplitNew} | value={splitNew} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:138](../../apps/mobile/src/app/asset/[symbol].tsx#L138) Input | "Acciones anteriores del split" | onChangeText={setSplitOld} | value={splitOld} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:140](../../apps/mobile/src/app/asset/[symbol].tsx#L140) Button | "Registrar" | onPress={() =&gt; setConfirmSplit(true)} | disabled={!/^\d+$/.test(splitNew) \|\| !/^\d+$/.test(splitOld)} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:152](../../apps/mobile/src/app/asset/[symbol].tsx#L152) InvestmentRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setToDelete(tx.id)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:156](../../apps/mobile/src/app/asset/[symbol].tsx#L156) ConfirmSheet | {'¿Registrar split ${splitNew}:${splitOld} de ${asset.symbol}?'} | onClose={() =&gt; setConfirmSplit(false)}; onConfirm={async () =&gt; { setConfirmSplit(false); try { for (const position of positions) { await session.services.investments.recordSplit(session.ctx, { accountId: position.accountId, symbol: asset.sy… [ver fuente] | visible={confirmSplit} | NOT RUN |
| [apps/mobile/src/app/asset/[symbol].tsx:177](../../apps/mobile/src/app/asset/[symbol].tsx#L177) ConfirmSheet | "¿Eliminar esta operación?" | onClose={() =&gt; setToDelete(null)}; onConfirm={async () =&gt; { const id = toDelete as InvestmentTransactionId; setToDelete(null); try { await session.services.investments.deleteTransaction(session.ctx, id); toast({ message: 'Operación eliminad… [ver fuente] | visible={toDelete !== null} | NOT RUN |

### apps/mobile/src/app/assistant.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/assistant.tsx:39](../../apps/mobile/src/app/assistant.tsx#L39) AiPausedCard | (sin etiqueta propia; texto/hijos o consumidor) | onBack={() =&gt; (router.canGoBack() ? router.back() : router.replace('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:49](../../apps/mobile/src/app/assistant.tsx#L49) Button | "Ir a Servidor Siena" | onPress={() =&gt; router.replace('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:89](../../apps/mobile/src/app/assistant.tsx#L89) Input | "Pregunta" | onChangeText={setQuestion}; onSubmitEditing={() =&gt; void ask(question)} | value={question} | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:91](../../apps/mobile/src/app/assistant.tsx#L91) Button | "Enviar" | onPress={() =&gt; void ask(question)} | disabled={!question.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:100](../../apps/mobile/src/app/assistant.tsx#L100) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; void ask(s)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:125](../../apps/mobile/src/app/assistant.tsx#L125) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; void context().then((c) =&gt; setShowContext(JSON.stringify(c, null, 2)))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/assistant.tsx:130](../../apps/mobile/src/app/assistant.tsx#L130) Sheet | "Lo que se envía con cada pregunta" | onClose={() =&gt; setShowContext(null)} | visible={showContext !== null} | NOT RUN |

### apps/mobile/src/app/backup.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/backup.tsx:82](../../apps/mobile/src/app/backup.tsx#L82) Button | "Exportar backup" | onPress={doExport} | busy={busy === 'export'} | NOT RUN |
| [apps/mobile/src/app/backup.tsx:91](../../apps/mobile/src/app/backup.tsx#L91) Button | "Elegir archivo de backup" | onPress={choose} | busy={busy === 'import'} | NOT RUN |
| [apps/mobile/src/app/backup.tsx:94](../../apps/mobile/src/app/backup.tsx#L94) ListItem | "Sincronización cifrada" | onPress={() =&gt; router.push('/sync')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/backup.tsx:105](../../apps/mobile/src/app/backup.tsx#L105) ConfirmSheet | "¿Restaurar este backup?" | onClose={() =&gt; setPending(null)}; onConfirm={() =&gt; void restore()} | visible={pending !== null} | NOT RUN |

### apps/mobile/src/app/budget/recommend.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/budget/recommend.tsx:100](../../apps/mobile/src/app/budget/recommend.tsx#L100) Button | "Crear presupuesto" | onPress={() =&gt; void create()} | disabled={r.freeMinor &lt;= 0n}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:103](../../apps/mobile/src/app/budget/recommend.tsx#L103) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'FULL', label: 'Completo' }, { value: 'INCOME_ONLY', label: 'Solo ingresos' }, ]}; onChange={(v) =&gt; change({ mode: v as BudgetPlanPrefs['mode'] })} | value={plan.mode} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:142](../../apps/mobile/src/app/budget/recommend.tsx#L142) Chip | {'${label}${r.variableIncome && v === 'LOWEST' ? ' (recomendado)' : ''}'} | onPress={() =&gt; change({ incomeBasis: v })} | selected={r.basis === v} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:172](../../apps/mobile/src/app/budget/recommend.tsx#L172) Chip | {'${v}%'} | onPress={() =&gt; (setCustomPct(''), change({ savingsBps: v * 100 }))} | selected={pct === v} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:175](../../apps/mobile/src/app/budget/recommend.tsx#L175) Input | "Porcentaje de ahorro" | onChangeText={(t) =&gt; { const clean = t.replace(/[^\d.]/g, '').slice(0, 4); setCustomPct(clean); const n = Number(clean); if (clean && Number.isFinite(n) && n &gt;= 0 && n &lt;= 90) change({ savingsBps: Math.round(n * 100) }); }} | value={customPct} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:206](../../apps/mobile/src/app/budget/recommend.tsx#L206) Toggle | {'Restar ${c.label}'} | onValueChange={(v) =&gt; toggle(c.key, v)} | disabled={plan.mode !== 'FULL'}; value={c.included} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:219](../../apps/mobile/src/app/budget/recommend.tsx#L219) MultiSelect | "Categorías del negocio" | onChange={(ids) =&gt; change({ businessCategoryIds: ids })}; options={expenseCategories.map((c) =&gt; ({ id: c.id, label: c.name, icon: c.icon }))} | value={plan.businessCategoryIds} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:264](../../apps/mobile/src/app/budget/recommend.tsx#L264) Chip | {'${x.label}${x.value === r.suggestedPeriod ? ' (sugerido)' : ''}'} | onPress={() =&gt; setPeriod(x.value)} | selected={period === x.value} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:269](../../apps/mobile/src/app/budget/recommend.tsx#L269) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setFrom} | value={from} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:271](../../apps/mobile/src/app/budget/recommend.tsx#L271) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setUntil} | value={until} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:276](../../apps/mobile/src/app/budget/recommend.tsx#L276) Toggle | "Convertir en recurrente" | onValueChange={setRecurring} | value={recurring} | NOT RUN |
| [apps/mobile/src/app/budget/recommend.tsx:280](../../apps/mobile/src/app/budget/recommend.tsx#L280) Toggle | "Crear también presupuestos por categoría" | onValueChange={setPerCategory} | disabled={r.categories.length === 0}; value={perCategory} | NOT RUN |

### apps/mobile/src/app/calendar.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/calendar.tsx:66](../../apps/mobile/src/app/calendar.tsx#L66) ListItem | {e.title} | onPress={() =&gt; open(e)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/calendar.tsx:83](../../apps/mobile/src/app/calendar.tsx#L83) IconButton | "Mes anterior" | onPress={() =&gt; (setMonth(addMonths(month, -1)), setSelected(null))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/calendar.tsx:85](../../apps/mobile/src/app/calendar.tsx#L85) IconButton | "Mes siguiente" | onPress={() =&gt; (setMonth(addMonths(month, 1)), setSelected(null))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/calendar.tsx:101](../../apps/mobile/src/app/calendar.tsx#L101) Pressable | {'${formatLongDate(d)}${evs.length ? ', ${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}' : ''}'} | onPress={() =&gt; setSelected(d)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/categories.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/categories.tsx:56](../../apps/mobile/src/app/categories.tsx#L56) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'EXPENSE', label: 'Gastos' }, { value: 'INCOME', label: 'Ingresos' }]}; onChange={setKind} | value={kind} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:61](../../apps/mobile/src/app/categories.tsx#L61) ListItem | {'${c.icon} ${c.name}'} | onPress={() =&gt; open(c)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:64](../../apps/mobile/src/app/categories.tsx#L64) ListItem | {'${s.icon} ${s.name}'} | onPress={() =&gt; open(s)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:74](../../apps/mobile/src/app/categories.tsx#L74) Button | "Revisar y limpiar" | onPress={() =&gt; setCleaning(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:77](../../apps/mobile/src/app/categories.tsx#L77) Button | "Nueva categoría" | onPress={() =&gt; open('new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:78](../../apps/mobile/src/app/categories.tsx#L78) Sheet | {editing === 'new' ? 'Nueva categoría' : 'Editar categoría'} | onClose={() =&gt; setEditing(null)} | visible={editing !== null} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:79](../../apps/mobile/src/app/categories.tsx#L79) Input | (sin etiqueta propia; texto/hijos o consumidor) | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:80](../../apps/mobile/src/app/categories.tsx#L80) Input | (sin etiqueta propia; texto/hijos o consumidor) | onChangeText={(t) =&gt; setIcon(t.slice(0, 4) \|\| '•')} | value={icon} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:84](../../apps/mobile/src/app/categories.tsx#L84) Pressable | {'Color ${c}'} | onPress={() =&gt; setColor(c)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:96](../../apps/mobile/src/app/categories.tsx#L96) Select | "Dentro de" | onChange={setParentId}; options={roots.filter((r) =&gt; editing === 'new' \|\| r.id !== editing?.id).map((r) =&gt; ({ id: r.id, label: r.name, icon: r.icon }))} | value={parentId} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:99](../../apps/mobile/src/app/categories.tsx#L99) Button | "Guardar" | onPress={save} | disabled={!name.trim()} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:100](../../apps/mobile/src/app/categories.tsx#L100) Button | "Eliminar" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/categories.tsx:102](../../apps/mobile/src/app/categories.tsx#L102) ConfirmSheet | "¿Eliminar categoría?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); if (editing && editing !== 'new') await session.services.categories.deleteCategory(session.ctx, editing.id); setEditing(null); session.refresh(); }} | visible={confirm} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:115](../../apps/mobile/src/app/categories.tsx#L115) ConfirmSheet | "¿Quitar las categorías repetidas?" | onClose={() =&gt; setCleaning(false)}; onConfirm={async () =&gt; { setCleaning(false); try { await session.services.categories.removeDuplicates(session.ctx); } catch (e) { setError(errorMessage(e)); } session.refresh(); }} | visible={cleaning} | NOT RUN |
| [apps/mobile/src/app/categories.tsx:132](../../apps/mobile/src/app/categories.tsx#L132) Button | "Reglas de categorización" | onPress={() =&gt; router.push('/rules')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/debts/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/debts/[id].tsx:129](../../apps/mobile/src/app/debts/[id].tsx#L129) Button | "Me pagó" | onPress={() =&gt; setAction('repaid')} | disabled={r.settled} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:130](../../apps/mobile/src/app/debts/[id].tsx#L130) Button | "Le presté más" | onPress={() =&gt; setAction('lend')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:133](../../apps/mobile/src/app/debts/[id].tsx#L133) Button | "Me debe más" | onPress={() =&gt; setAction('owesMore')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:134](../../apps/mobile/src/app/debts/[id].tsx#L134) Button | "Condonar" | onPress={() =&gt; setAction('forgive')} | disabled={r.settled} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:140](../../apps/mobile/src/app/debts/[id].tsx#L140) Button | "Registrar pago" | onPress={() =&gt; setAction('pay')} | disabled={l.paidOff} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:141](../../apps/mobile/src/app/debts/[id].tsx#L141) Button | "Interés o cargo" | onPress={() =&gt; setAction('charge')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:144](../../apps/mobile/src/app/debts/[id].tsx#L144) Button | "Igualar al saldo de mi banco" | onPress={() =&gt; setAction('bank')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:164](../../apps/mobile/src/app/debts/[id].tsx#L164) Button | "Editar" | onPress={() =&gt; setEditing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:165](../../apps/mobile/src/app/debts/[id].tsx#L165) Button | {account.archivedAt ? 'Reactivar' : 'Archivar'} | onPress={() =&gt; setConfirm('archive')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:166](../../apps/mobile/src/app/debts/[id].tsx#L166) Button | "Eliminar" | onPress={() =&gt; setConfirm('delete')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:169](../../apps/mobile/src/app/debts/[id].tsx#L169) MoveMoneySheet | {'${account.name} te pagó'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await transfer(account.id, v.accountId!, v, 'Pago recibido'), done('Pago registrado'))} | visible={action === 'repaid'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:182](../../apps/mobile/src/app/debts/[id].tsx#L182) MoveMoneySheet | {'Prestar más a ${account.name}'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await transfer(v.accountId!, account.id, v, 'Préstamo'), done('Préstamo registrado'))} | visible={action === 'lend'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:192](../../apps/mobile/src/app/debts/[id].tsx#L192) MoveMoneySheet | {'${account.name} te debe más'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await s.obligations.addOwed(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note }), done('Actualizado'))} | visible={action === 'owesMore'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:201](../../apps/mobile/src/app/debts/[id].tsx#L201) MoveMoneySheet | "Condonar" | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await s.obligations.writeOff(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note }), done('Condonado'))} | visible={action === 'forgive'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:211](../../apps/mobile/src/app/debts/[id].tsx#L211) MoveMoneySheet | {'Pago a ${account.name}'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await transfer(v.accountId!, account.id, v, 'Pago de deuda'), done('Pago registrado'))} | visible={action === 'pay'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:222](../../apps/mobile/src/app/debts/[id].tsx#L222) MoveMoneySheet | "Interés o cargo" | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await s.obligations.addOwed(session.ctx, { accountId: account.id, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Intereses' }), done('Cargo agregado'))} | visible={action === 'charge'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:231](../../apps/mobile/src/app/debts/[id].tsx#L231) MoveMoneySheet | "Saldo según tu banco" | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; { const tx = await s.transactions.recordAdjustment(session.ctx, { accountId: account.id, newBalance: '-${v.amount}', occurredOn: v.date, note: v.note ?? 'Saldo según el banco' }); done… [ver fuente] | visible={action === 'bank'} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:244](../../apps/mobile/src/app/debts/[id].tsx#L244) EditDebtSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setEditing(false)}; onSaved={() =&gt; done('Guardado')} | visible={editing} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:245](../../apps/mobile/src/app/debts/[id].tsx#L245) ConfirmSheet | {confirm === 'delete' ? '¿Eliminar?' : account.archivedAt ? '¿Reactivar?' : '¿Archivar?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; void run(confirm!)} | visible={confirm !== null} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:289](../../apps/mobile/src/app/debts/[id].tsx#L289) Sheet | "Editar" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:291](../../apps/mobile/src/app/debts/[id].tsx#L291) Input | "Nombre" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:296](../../apps/mobile/src/app/debts/[id].tsx#L296) Input | "Acreedor" | onChangeText={setInstitution} | value={institution} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:299](../../apps/mobile/src/app/debts/[id].tsx#L299) MoneyInput | "Pago mensual" | onChange={setInstallment} | value={installment} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:301](../../apps/mobile/src/app/debts/[id].tsx#L301) LoanRateFields | (sin etiqueta propia; texto/hijos o consumidor) | onRate={setRate}; onVat={setVat}; onVatRate={setVatRate} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:303](../../apps/mobile/src/app/debts/[id].tsx#L303) Input | "Día de pago" | onChangeText={(t) =&gt; setPayDay(t.replace(/\D/g, '').slice(0, 2))} | value={payDay} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:307](../../apps/mobile/src/app/debts/[id].tsx#L307) LendInterestFields | (sin etiqueta propia; texto/hijos o consumidor) | onPeriod={setLendPeriod}; onRate={setLendRate} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:309](../../apps/mobile/src/app/debts/[id].tsx#L309) OptionalDatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDueOn} | value={dueOn} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:312](../../apps/mobile/src/app/debts/[id].tsx#L312) Input | "Nota" | onChangeText={setNotes} | value={notes} | NOT RUN |
| [apps/mobile/src/app/debts/[id].tsx:315](../../apps/mobile/src/app/debts/[id].tsx#L315) Button | "Guardar" | onPress={() =&gt; void save()} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/debts/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/debts/index.tsx:75](../../apps/mobile/src/app/debts/index.tsx#L75) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'owed', label: 'Me deben' }, { value: 'owe', label: 'Debo' }, { value: 'summary', label: 'Resumen' }, ]}; onChange={setTab} | value={tab} | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:91](../../apps/mobile/src/app/debts/index.tsx#L91) Summary | (sin etiqueta propia; texto/hijos o consumidor) | onTab={setTab} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:128](../../apps/mobile/src/app/debts/index.tsx#L128) ListItem | {r.account.name} | onPress={() =&gt; router.push('/debts/${r.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:146](../../apps/mobile/src/app/debts/index.tsx#L146) ListItem | {r.account.name} | onPress={() =&gt; router.push('/debts/${r.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:152](../../apps/mobile/src/app/debts/index.tsx#L152) Button | "Registrar a alguien que me debe" | onPress={() =&gt; router.push({ pathname: '/debts/new', params: { kind: 'RECEIVABLE' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:176](../../apps/mobile/src/app/debts/index.tsx#L176) Card | {'${l.account.name}. Ver detalle'} | onPress={() =&gt; router.push('/debts/${l.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:199](../../apps/mobile/src/app/debts/index.tsx#L199) ListItem | {c.account.name} | onPress={() =&gt; router.push('/accounts/${c.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:217](../../apps/mobile/src/app/debts/index.tsx#L217) ListItem | {l.account.name} | onPress={() =&gt; router.push('/debts/${l.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:223](../../apps/mobile/src/app/debts/index.tsx#L223) Button | "Agregar deuda o crédito" | onPress={() =&gt; router.push({ pathname: '/debts/new', params: { kind: 'LOAN' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:297](../../apps/mobile/src/app/debts/index.tsx#L297) DonutPages | (sin etiqueta propia; texto/hijos o consumidor) | onTab={onTab} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:319](../../apps/mobile/src/app/debts/index.tsx#L319) SectionTitle | "Lo que debes" | action={{ label: 'Ver lista', onPress: () =&gt; onTab('owe') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:370](../../apps/mobile/src/app/debts/index.tsx#L370) SectionTitle | {current.title} | action={{ label: 'Ver lista', onPress: () =&gt; onTab(current.key) }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:372](../../apps/mobile/src/app/debts/index.tsx#L372) View | (sin etiqueta propia; texto/hijos o consumidor) | onLayout={(e) =&gt; setWidth(e.nativeEvent.layout.width)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:374](../../apps/mobile/src/app/debts/index.tsx#L374) ScrollView | (sin etiqueta propia; texto/hijos o consumidor) | onScroll={(e) =&gt; { const next = Math.round(e.nativeEvent.contentOffset.x / width); if (next !== index) setIndex(next); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/index.tsx:397](../../apps/mobile/src/app/debts/index.tsx#L397) Pressable | {'Ver ${page.title.toLowerCase()}'} | onPress={() =&gt; { scroller?.scrollTo({ x: i * width, animated: true }); setIndex(i); }} | accessibilityState={{ selected: i === index }} | NOT RUN |

### apps/mobile/src/app/debts/new.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/debts/new.tsx:114](../../apps/mobile/src/app/debts/new.tsx#L114) Button | "Guardar" | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:116](../../apps/mobile/src/app/debts/new.tsx#L116) Input | {kind === 'RECEIVABLE' ? 'Nombre de la persona' : 'Nombre de la deuda'} | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:120](../../apps/mobile/src/app/debts/new.tsx#L120) Input | "Acreedor" | onChangeText={setInstitution} | value={institution} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:124](../../apps/mobile/src/app/debts/new.tsx#L124) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:127](../../apps/mobile/src/app/debts/new.tsx#L127) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={ kind === 'RECEIVABLE' ? [ { value: 'yes', label: 'Sí, le presté' }, { value: 'no', label: 'No, me debe por otra cosa' }, ] : [ { value: 'no', label: 'Ya lo debía' }, { value: 'yes', label: 'Sí, me depositaron' }, ] }; onChange={(v… [ver fuente] | value={moved} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:154](../../apps/mobile/src/app/debts/new.tsx#L154) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccount} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:158](../../apps/mobile/src/app/debts/new.tsx#L158) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:163](../../apps/mobile/src/app/debts/new.tsx#L163) MoneyInput | "Pago mensual" | onChange={setInstallment} | value={installment} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:166](../../apps/mobile/src/app/debts/new.tsx#L166) Input | "Día de pago" | onChangeText={(t) =&gt; setPayDay(t.replace(/\D/g, '').slice(0, 2))} | value={payDay} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:168](../../apps/mobile/src/app/debts/new.tsx#L168) LoanRateFields | (sin etiqueta propia; texto/hijos o consumidor) | onRate={setRate}; onVat={setVat}; onVatRate={setVatRate} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:170](../../apps/mobile/src/app/debts/new.tsx#L170) MoneyInput | "Monto original" | onChange={setOriginal} | value={original} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:175](../../apps/mobile/src/app/debts/new.tsx#L175) LendInterestFields | (sin etiqueta propia; texto/hijos o consumidor) | onPeriod={setLendPeriod}; onRate={setLendRate} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:178](../../apps/mobile/src/app/debts/new.tsx#L178) OptionalDatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDueOn} | value={dueOn} | NOT RUN |
| [apps/mobile/src/app/debts/new.tsx:186](../../apps/mobile/src/app/debts/new.tsx#L186) Input | {kind === 'RECEIVABLE' ? 'Ej. Boletos del concierto' : 'Opcional'} | onChangeText={setNotes} | value={notes} | NOT RUN |

### apps/mobile/src/app/erase.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/erase.tsx:31](../../apps/mobile/src/app/erase.tsx#L31) Button | "Eliminar definitivamente" | onPress={() =&gt; void run()} | disabled={confirm.trim().toUpperCase() !== 'ELIMINAR'}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/erase.tsx:34](../../apps/mobile/src/app/erase.tsx#L34) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'device', label: 'Solo este dispositivo' }, { value: 'all', label: 'También el servidor' }]}; onChange={setScope} | value={scope} | NOT RUN |
| [apps/mobile/src/app/erase.tsx:55](../../apps/mobile/src/app/erase.tsx#L55) Input | "Confirmación" | onChangeText={setConfirm} | value={confirm} | NOT RUN |

### apps/mobile/src/app/export.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/export.tsx:99](../../apps/mobile/src/app/export.tsx#L99) Select | "Periodo" | onChange={(v) =&gt; v && setRange(v as typeof range)}; options={[{ id: 'month', label: 'Este mes' }, { id: '3m', label: 'Últimos 3 meses' }, { id: 'year', label: 'Este año' }, { id: 'all', label: 'Todo' }]} | value={range} | NOT RUN |
| [apps/mobile/src/app/export.tsx:102](../../apps/mobile/src/app/export.tsx#L102) MultiSelect | "Cuentas" | onChange={setAccountIds}; options={data.accounts.map((a) =&gt; ({ id: a.id, label: a.name }))} | value={accountIds} | NOT RUN |
| [apps/mobile/src/app/export.tsx:107](../../apps/mobile/src/app/export.tsx#L107) Button | "Exportar a Excel" | onPress={() =&gt; void makeXlsx()} | busy={xlsxBusy} | NOT RUN |
| [apps/mobile/src/app/export.tsx:112](../../apps/mobile/src/app/export.tsx#L112) Button | "Exportar movimientos" | onPress={() =&gt; void run('tx')} | disabled={txs.length === 0} | NOT RUN |
| [apps/mobile/src/app/export.tsx:117](../../apps/mobile/src/app/export.tsx#L117) Button | "Exportar inversiones" | onPress={() =&gt; void run('inv')} | disabled={inv.length === 0} | NOT RUN |
| [apps/mobile/src/app/export.tsx:122](../../apps/mobile/src/app/export.tsx#L122) Select | "Periodo del PDF" | onChange={(v) =&gt; v && setPdfPeriod(v as typeof pdfPeriod)}; options={[{ id: 'month', label: 'Este mes' }, { id: 'last', label: 'Mes anterior' }, { id: 'year', label: 'Este año' }]} | value={pdfPeriod} | NOT RUN |
| [apps/mobile/src/app/export.tsx:124](../../apps/mobile/src/app/export.tsx#L124) Button | "Generar PDF" | onPress={() =&gt; void makePdf()} | busy={pdfBusy} | NOT RUN |

### apps/mobile/src/app/feedback-inbox.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/feedback-inbox.tsx:56](../../apps/mobile/src/app/feedback-inbox.tsx#L56) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'open', label: 'Pendientes (${open.length})' }, { value: 'all', label: 'Todos (${data.length})' }, ]}; onChange={setFilter} | value={filter} | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:83](../../apps/mobile/src/app/feedback-inbox.tsx#L83) Button | "Ver captura" | onPress={() =&gt; void showImage(f)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:85](../../apps/mobile/src/app/feedback-inbox.tsx#L85) Button | "Marcar resuelto" | onPress={() =&gt; void setStatus(f, 'DONE', 'Marcado como resuelto')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:87](../../apps/mobile/src/app/feedback-inbox.tsx#L87) Button | "Reabrir" | onPress={() =&gt; void setStatus(f, 'READ')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:89](../../apps/mobile/src/app/feedback-inbox.tsx#L89) Button | "Marcar leído" | onPress={() =&gt; void setStatus(f, 'READ')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:90](../../apps/mobile/src/app/feedback-inbox.tsx#L90) Button | "Eliminar" | onPress={() =&gt; setDeleting(f)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:96](../../apps/mobile/src/app/feedback-inbox.tsx#L96) Sheet | "Captura" | onClose={() =&gt; setImage(null)} | visible={image !== null} | NOT RUN |
| [apps/mobile/src/app/feedback-inbox.tsx:103](../../apps/mobile/src/app/feedback-inbox.tsx#L103) ConfirmSheet | "¿Eliminar comentario?" | onClose={() =&gt; setDeleting(null)}; onConfirm={() =&gt; { const f = deleting!; setDeleting(null); void authCall('/feedback/${f.id}', { method: 'DELETE' }) .then(() =&gt; (toast({ message: 'Comentario eliminado' }), reload())) .catch((e: unknown) =… [ver fuente] | visible={deleting !== null} | NOT RUN |

### apps/mobile/src/app/feedback.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/feedback.tsx:62](../../apps/mobile/src/app/feedback.tsx#L62) Button | "Volver" | onPress={() =&gt; (router.canGoBack() ? router.back() : router.replace('/more' as never))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:63](../../apps/mobile/src/app/feedback.tsx#L63) Button | "Enviar otro" | onPress={() =&gt; (setSent(false), setMessage(''), setImage(null))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:72](../../apps/mobile/src/app/feedback.tsx#L72) Button | "Enviar" | onPress={() =&gt; void send()} | disabled={message.trim().length &lt; 3 \|\| busy}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:74](../../apps/mobile/src/app/feedback.tsx#L74) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'BUG', label: 'Fallo' }, { value: 'IDEA', label: 'Sugerencia' }, { value: 'OTHER', label: 'Otro' }, ]}; onChange={setKind} | value={kind} | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:84](../../apps/mobile/src/app/feedback.tsx#L84) Input | "Comentario" | onChangeText={setMessage} | value={message} | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:88](../../apps/mobile/src/app/feedback.tsx#L88) Input | "Pantalla" | onChangeText={setScreen} | value={screen} | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:103](../../apps/mobile/src/app/feedback.tsx#L103) Button | "Cambiar" | onPress={() =&gt; void attach()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:104](../../apps/mobile/src/app/feedback.tsx#L104) Button | "Quitar" | onPress={() =&gt; setImage(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/feedback.tsx:108](../../apps/mobile/src/app/feedback.tsx#L108) Button | "Subir evidencia (captura)" | onPress={() =&gt; void attach()} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/frequent-edit.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/frequent-edit.tsx:66](../../apps/mobile/src/app/frequent-edit.tsx#L66) Button | "Guardar frecuente" | onPress={submit} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent-edit.tsx:67](../../apps/mobile/src/app/frequent-edit.tsx#L67) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'EXPENSE', label: 'Gasto' }, { value: 'INCOME', label: 'Ingreso' }, ]}; onChange={(v) =&gt; (setType(v), setCategory(null))} | value={type} | NOT RUN |
| [apps/mobile/src/app/frequent-edit.tsx:76](../../apps/mobile/src/app/frequent-edit.tsx#L76) Input | "Nombre del frecuente" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/frequent-edit.tsx:79](../../apps/mobile/src/app/frequent-edit.tsx#L79) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/frequent-edit.tsx:82](../../apps/mobile/src/app/frequent-edit.tsx#L82) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccount} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/frequent-edit.tsx:85](../../apps/mobile/src/app/frequent-edit.tsx#L85) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setCategory} | value={categoryId} | NOT RUN |

### apps/mobile/src/app/frequent.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/frequent.tsx:101](../../apps/mobile/src/app/frequent.tsx#L101) Button | "Agregar frecuente" | onPress={() =&gt; router.push('/frequent-edit')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:111](../../apps/mobile/src/app/frequent.tsx#L111) ListItem | {'Registrar ${r.title} por ${formatMoney(r.amountMinor, r.currency)}'} | onLongPress={() =&gt; setMenu(r)}; onPress={() =&gt; void register(r)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:120](../../apps/mobile/src/app/frequent.tsx#L120) IconButton | {'Opciones de ${r.title}'} | onPress={() =&gt; setMenu(r)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:127](../../apps/mobile/src/app/frequent.tsx#L127) Sheet | {menu?.title} | onClose={() =&gt; setMenu(null)} | visible={menu !== null} | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:130](../../apps/mobile/src/app/frequent.tsx#L130) Button | "Registrar con otro monto" | onPress={() =&gt; (setMenu(null), otherAmount(menu))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:131](../../apps/mobile/src/app/frequent.tsx#L131) Button | "Editar frecuente" | onPress={() =&gt; (setMenu(null), edit(menu))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/frequent.tsx:132](../../apps/mobile/src/app/frequent.tsx#L132) Button | "Quitar de frecuentes" | onPress={() =&gt; (setMenu(null), remove(menu))} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/gasto-rapido.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/gasto-rapido.tsx:96](../../apps/mobile/src/app/gasto-rapido.tsx#L96) Button | "Listo" | onPress={() =&gt; (router.canGoBack() ? router.back() : router.replace('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:107](../../apps/mobile/src/app/gasto-rapido.tsx#L107) Button | "Editar" | onPress={() =&gt; router.replace({ pathname: '/transaction/[id]', params: { id: done.transaction.id, edit: '1' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:108](../../apps/mobile/src/app/gasto-rapido.tsx#L108) Button | "Deshacer" | onPress={() =&gt; { void deleteWithUndo(session, toast, done.transaction); if (router.canGoBack()) router.back(); else router.replace('/'); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:128](../../apps/mobile/src/app/gasto-rapido.tsx#L128) Button | "Continuar" | onPress={() =&gt; setStep('concept')} | disabled={!validAmount(amount)} | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:131](../../apps/mobile/src/app/gasto-rapido.tsx#L131) MoneyInput | "¿Cuánto gastaste?" | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:134](../../apps/mobile/src/app/gasto-rapido.tsx#L134) QuickAccountChooser | "¿Con qué cuenta?" | onChange={setPickedAccount}; onAlways={setAlways} | value={pickedAccount} | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:160](../../apps/mobile/src/app/gasto-rapido.tsx#L160) Button | "Guardar gasto" | onPress={save} | disabled={!concept.trim() \|\| !validAmount(amount)}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:163](../../apps/mobile/src/app/gasto-rapido.tsx#L163) Input | "¿Qué compraste?" | onChangeText={setConcept}; onSubmitEditing={() =&gt; concept.trim() && save()} | value={concept} | NOT RUN |
| [apps/mobile/src/app/gasto-rapido.tsx:182](../../apps/mobile/src/app/gasto-rapido.tsx#L182) Button | {'Cambiar monto (${amount \|\| '0'})'} | onPress={() =&gt; setStep('amount')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/goals/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/goals/[id].tsx:82](../../apps/mobile/src/app/goals/[id].tsx#L82) Button | "Aportar" | onPress={() =&gt; setAction('add')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:83](../../apps/mobile/src/app/goals/[id].tsx#L83) Button | "Retirar" | onPress={() =&gt; setAction('take')} | disabled={g.ownMinor &lt;= 0n} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:86](../../apps/mobile/src/app/goals/[id].tsx#L86) GoalAccounts | (sin etiqueta propia; texto/hijos o consumidor) | onChanged={() =&gt; session.refresh()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:103](../../apps/mobile/src/app/goals/[id].tsx#L103) Button | "Editar meta" | onPress={() =&gt; setEditing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:104](../../apps/mobile/src/app/goals/[id].tsx#L104) Button | {a.archivedAt ? 'Reactivar meta' : 'Archivar meta'} | onPress={() =&gt; setConfirm('archive')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:105](../../apps/mobile/src/app/goals/[id].tsx#L105) Button | "Eliminar meta" | onPress={() =&gt; setConfirm('delete')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:107](../../apps/mobile/src/app/goals/[id].tsx#L107) MoveMoneySheet | {'Aportar a ${a.name}'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await s.transactions.recordTransfer(session.ctx, { fromAccountId: v.accountId!, toAccountId: a.id, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Aportación a meta' }), done('… [ver fuente] | visible={action === 'add'} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:118](../../apps/mobile/src/app/goals/[id].tsx#L118) MoveMoneySheet | {'Retirar de ${a.name}'} | onClose={() =&gt; setAction(null)}; onSubmit={async (v) =&gt; (await s.transactions.recordTransfer(session.ctx, { fromAccountId: a.id, toAccountId: v.accountId!, amount: v.amount, occurredOn: v.date, note: v.note ?? 'Retiro de meta' }), done('Ret… [ver fuente] | visible={action === 'take'} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:128](../../apps/mobile/src/app/goals/[id].tsx#L128) EditGoalSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setEditing(false)}; onSaved={() =&gt; done('Meta actualizada')} | visible={editing} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:129](../../apps/mobile/src/app/goals/[id].tsx#L129) ConfirmSheet | {confirm === 'delete' ? '¿Eliminar meta?' : a.archivedAt ? '¿Reactivar meta?' : '¿Archivar meta?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; void run(confirm!)} | visible={confirm !== null} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:199](../../apps/mobile/src/app/goals/[id].tsx#L199) Toggle | {'Contar ${x.name} para ${goal.name}'} | onValueChange={(v) =&gt; void change(x, v)} | value={on} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:231](../../apps/mobile/src/app/goals/[id].tsx#L231) Sheet | "Editar meta" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:233](../../apps/mobile/src/app/goals/[id].tsx#L233) Input | "Nombre de la meta" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:236](../../apps/mobile/src/app/goals/[id].tsx#L236) MoneyInput | "Monto objetivo" | onChange={setTarget} | value={target} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:239](../../apps/mobile/src/app/goals/[id].tsx#L239) OptionalDatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDueOn} | value={dueOn} | NOT RUN |
| [apps/mobile/src/app/goals/[id].tsx:242](../../apps/mobile/src/app/goals/[id].tsx#L242) Button | "Guardar" | onPress={() =&gt; void save()} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/goals/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/goals/index.tsx:21](../../apps/mobile/src/app/goals/index.tsx#L21) Button | "Nueva meta" | onPress={() =&gt; router.push('/goals/new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/index.tsx:26](../../apps/mobile/src/app/goals/index.tsx#L26) Card | {'Meta ${g.account.name}. Ver detalle'} | onPress={() =&gt; router.push('/goals/${g.account.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/goals/index.tsx:58](../../apps/mobile/src/app/goals/index.tsx#L58) Card | {'Meta lograda ${g.account.name}'} | onPress={() =&gt; router.push('/goals/${g.account.id}')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/goals/new.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/goals/new.tsx:58](../../apps/mobile/src/app/goals/new.tsx#L58) Button | "Crear meta" | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/goals/new.tsx:60](../../apps/mobile/src/app/goals/new.tsx#L60) Input | "Nombre de la meta" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/goals/new.tsx:63](../../apps/mobile/src/app/goals/new.tsx#L63) MoneyInput | "Monto objetivo" | onChange={setTarget} | value={target} | NOT RUN |
| [apps/mobile/src/app/goals/new.tsx:66](../../apps/mobile/src/app/goals/new.tsx#L66) OptionalDatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDueOn} | value={dueOn} | NOT RUN |
| [apps/mobile/src/app/goals/new.tsx:78](../../apps/mobile/src/app/goals/new.tsx#L78) MoneyInput | "Primera aportación" | onChange={setFirst} | value={first} | NOT RUN |
| [apps/mobile/src/app/goals/new.tsx:82](../../apps/mobile/src/app/goals/new.tsx#L82) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setPicked} | value={fromId} | NOT RUN |

### apps/mobile/src/app/group-links.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/group-links.tsx:52](../../apps/mobile/src/app/group-links.tsx#L52) Button | "Crear enlace" | onPress={() =&gt; setCreating(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:79](../../apps/mobile/src/app/group-links.tsx#L79) Button | "Compartir…" | onPress={() =&gt; void Share.share({ message: 'Prueba Siena, una app para llevar tus finanzas. Crea tu cuenta aquí: ${g.link}' }).catch(() =&gt; undefined)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:81](../../apps/mobile/src/app/group-links.tsx#L81) Button | "Desactivar" | onPress={() =&gt; setDisabling(g)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:89](../../apps/mobile/src/app/group-links.tsx#L89) CreateSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setCreating(false)}; onDone={() =&gt; { setCreating(false); reload(); toast({ message: 'Enlace creado: cópialo y compártelo' }); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:98](../../apps/mobile/src/app/group-links.tsx#L98) ConfirmSheet | "¿Desactivar el enlace?" | onClose={() =&gt; setDisabling(null)}; onConfirm={() =&gt; { const g = disabling!; setDisabling(null); void authCall('/group-invites/${g.token}', { method: 'DELETE' }) .then(() =&gt; (toast({ message: 'Enlace desactivado' }), reload())) .catch((e: u… [ver fuente] | visible={disabling !== null} | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:137](../../apps/mobile/src/app/group-links.tsx#L137) Sheet | "Crear enlace" | onClose={onClose} | visible=true | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:139](../../apps/mobile/src/app/group-links.tsx#L139) Input | "Nombre del enlace" | onChangeText={setNote} | value={note} | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:142](../../apps/mobile/src/app/group-links.tsx#L142) Input | "Cupo de cuentas" | onChangeText={setMaxUses} | value={maxUses} | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:147](../../apps/mobile/src/app/group-links.tsx#L147) Chip | {'${d} días'} | onPress={() =&gt; setDays(d)} | selected={days === d} | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:152](../../apps/mobile/src/app/group-links.tsx#L152) Input | "Usos de IA al mes" | onChangeText={setAiQuota} | value={aiQuota} | NOT RUN |
| [apps/mobile/src/app/group-links.tsx:156](../../apps/mobile/src/app/group-links.tsx#L156) Button | "Crear enlace" | onPress={() =&gt; void create()} | disabled={!valid \|\| busy}; busy={busy} | NOT RUN |

### apps/mobile/src/app/import-statement.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/import-statement.tsx:171](../../apps/mobile/src/app/import-statement.tsx#L171) Chip | "Ninguna" | onPress={() =&gt; setMapping({ ...mapping, [key]: null })} | selected={mapping[key] === null} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:173](../../apps/mobile/src/app/import-statement.tsx#L173) Chip | {h \|\| 'Columna ${i + 1}'} | onPress={() =&gt; (setMapping({ ...mapping, [key]: i }), setPreview(null))} | selected={mapping[key] === i} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:208](../../apps/mobile/src/app/import-statement.tsx#L208) Button | {included.size === 0 ? 'Nada que importar' : 'Importar ${included.size} ${included.size === 1 ? 'movimiento' : 'movimientos'}'} | onPress={save} | disabled={included.size === 0}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:210](../../apps/mobile/src/app/import-statement.tsx#L210) Button | {busy ? 'Leyendo el PDF…' : 'Leer PDF con IA'} | onPress={() =&gt; void readPdf()} | disabled={aiPaused \|\| aiAvailable !== true}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:218](../../apps/mobile/src/app/import-statement.tsx#L218) Button | "Revisar movimientos" | onPress={review} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:226](../../apps/mobile/src/app/import-statement.tsx#L226) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; (setAccountId(id), setPreview(null))} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:228](../../apps/mobile/src/app/import-statement.tsx#L228) Button | {file \|\| pdf ? 'Archivo: ${(file ?? pdf)!.name}' : 'Elegir archivo'} | onPress={choose} | disabled={!account \|\| busy} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:245](../../apps/mobile/src/app/import-statement.tsx#L245) Button | "Ir a Servidor Siena" | onPress={() =&gt; router.push('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:262](../../apps/mobile/src/app/import-statement.tsx#L262) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'one', label: 'Una columna de monto' }, { value: 'two', label: 'Cargo y abono' }]}; onChange={(v) =&gt; setMapping(v === 'one' ? { ...mapping, amount: mapping.debit ?? mapping.credit ?? 0, debit: null, credit: null } : { ...… [ver fuente] | value={mapping.amount !== null ? 'one' : 'two'} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:275](../../apps/mobile/src/app/import-statement.tsx#L275) Toggle | "Los gastos vienen en positivo" | onValueChange={(v) =&gt; setMapping({ ...mapping, positiveIsExpense: v })} | value={mapping.positiveIsExpense} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:285](../../apps/mobile/src/app/import-statement.tsx#L285) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'DMY', label: 'Día/mes/año' }, { value: 'MDY', label: 'Mes/día/año' }, { value: 'YMD', label: 'Año-mes-día' }]}; onChange={(v) =&gt; setMapping({ ...mapping, dateOrder: v })} | value={mapping.dateOrder} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:293](../../apps/mobile/src/app/import-statement.tsx#L293) Toggle | "Decimales con coma" | onValueChange={(v) =&gt; setMapping({ ...mapping, decimalComma: v })} | value={mapping.decimalComma} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:313](../../apps/mobile/src/app/import-statement.tsx#L313) Button | "Marcar todo" | onPress={() =&gt; setIncluded(new Set(preview.items.filter((i) =&gt; i.status !== 'IMPORTED').map((i) =&gt; i.id)))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:314](../../apps/mobile/src/app/import-statement.tsx#L314) Button | "Desmarcar todo" | onPress={() =&gt; setIncluded(new Set())} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:323](../../apps/mobile/src/app/import-statement.tsx#L323) Pressable | {'Importar ${i.row.description}'} | onPress={() =&gt; toggle(i)} | accessibilityState={{ checked: on, disabled: i.status === 'IMPORTED' }} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:333](../../apps/mobile/src/app/import-statement.tsx#L333) Pressable | {'Categoría de ${i.row.description}'} | onPress={() =&gt; setEditing(i)} | disabled={i.type !== 'EXPENSE' \|\| i.status === 'IMPORTED'} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:346](../../apps/mobile/src/app/import-statement.tsx#L346) Button | "Cambiar columnas" | onPress={() =&gt; setPreview(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:350](../../apps/mobile/src/app/import-statement.tsx#L350) Sheet | {editing ? editing.row.description : ''} | onClose={() =&gt; setEditing(null)} | visible={editing !== null} | NOT RUN |
| [apps/mobile/src/app/import-statement.tsx:352](../../apps/mobile/src/app/import-statement.tsx#L352) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; { setCategories(new Map(categories).set(editing.id, id)); setEditing(null); }} | value={categories.get(editing.id) ?? null} | NOT RUN |

### apps/mobile/src/app/imprevistos.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/imprevistos.tsx:83](../../apps/mobile/src/app/imprevistos.tsx#L83) Button | "Aplicar plan" | onPress={() =&gt; void apply()} | disabled={!preview.feasible \|\| !label.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:98](../../apps/mobile/src/app/imprevistos.tsx#L98) ListItem | {p.label} | onPress={() =&gt; setToCancel(p)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:113](../../apps/mobile/src/app/imprevistos.tsx#L113) MoneyInput | "Monto del imprevisto" | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:116](../../apps/mobile/src/app/imprevistos.tsx#L116) Input | "Qué fue el imprevisto" | onChangeText={setLabel} | value={label} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:119](../../apps/mobile/src/app/imprevistos.tsx#L119) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(v) =&gt; { setKind(v); setCount(COUNTS[v].includes(count) ? count : COUNTS[v][1]!); }}; options={[ { value: 'BIWEEKLY', label: 'Quincenas' }, { value: 'MONTHLY', label: 'Meses' }, ]} | value={kind} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:134](../../apps/mobile/src/app/imprevistos.tsx#L134) Chip | {'${n}'} | onPress={() =&gt; setCount(n)} | selected={count === n} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:178](../../apps/mobile/src/app/imprevistos.tsx#L178) Toggle | {'Ajustar ${b.name}'} | onValueChange={(v) =&gt; toggle(b.id, !v)} | value={!effectiveProtected.includes(b.id)} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:188](../../apps/mobile/src/app/imprevistos.tsx#L188) ConfirmSheet | "¿Cancelar este plan?" | onClose={() =&gt; setToCancel(null)}; onConfirm={async () =&gt; { const plan = toCancel; setToCancel(null); if (!plan) return; try { await session.services.contingency.cancel(session.ctx, plan.id); toast({ message: 'Plan cancelado' }); session.re… [ver fuente] | visible={toCancel !== null} | NOT RUN |
| [apps/mobile/src/app/imprevistos.tsx:207](../../apps/mobile/src/app/imprevistos.tsx#L207) Button | "Ver mis presupuestos" | onPress={() =&gt; router.push('/budget')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/ingreso-rapido.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/ingreso-rapido.tsx:63](../../apps/mobile/src/app/ingreso-rapido.tsx#L63) Button | "Listo" | onPress={() =&gt; (router.canGoBack() ? router.back() : router.replace('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:74](../../apps/mobile/src/app/ingreso-rapido.tsx#L74) Button | "Editar" | onPress={() =&gt; router.replace({ pathname: '/transaction/[id]', params: { id: done.transaction.id, edit: '1' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:75](../../apps/mobile/src/app/ingreso-rapido.tsx#L75) Button | "Deshacer" | onPress={() =&gt; { void deleteWithUndo(session, toast, done.transaction); if (router.canGoBack()) router.back(); else router.replace('/'); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:92](../../apps/mobile/src/app/ingreso-rapido.tsx#L92) Button | "Continuar" | onPress={() =&gt; setStep('concept')} | disabled={!validAmount(amount) \|\| !target} | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:94](../../apps/mobile/src/app/ingreso-rapido.tsx#L94) MoneyInput | "¿Cuánto recibiste?" | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:97](../../apps/mobile/src/app/ingreso-rapido.tsx#L97) QuickAccountChooser | "¿A qué cuenta llegó?" | onChange={setPickedAccount}; onAlways={setAlways} | value={pickedAccount} | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:104](../../apps/mobile/src/app/ingreso-rapido.tsx#L104) Button | "Guardar ingreso" | onPress={() =&gt; void save()} | disabled={!concept.trim() \|\| !validAmount(amount)}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:106](../../apps/mobile/src/app/ingreso-rapido.tsx#L106) Input | "¿De dónde viene?" | onChangeText={setConcept}; onSubmitEditing={() =&gt; concept.trim() && void save()} | value={concept} | NOT RUN |
| [apps/mobile/src/app/ingreso-rapido.tsx:118](../../apps/mobile/src/app/ingreso-rapido.tsx#L118) Button | {'Cambiar monto (${amount \|\| '0'})'} | onPress={() =&gt; setStep('amount')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/integrations/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/integrations/index.tsx:13](../../apps/mobile/src/app/integrations/index.tsx#L13) ListItem | "iOS Shortcuts · Apple Pay & Atajos" | onPress={() =&gt; router.push('/integrations/ios-shortcuts')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/integrations/ios-shortcuts-guide.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/integrations/ios-shortcuts-guide.tsx:111](../../apps/mobile/src/app/integrations/ios-shortcuts-guide.tsx#L111) Button | "Ir a probar" | onPress={() =&gt; router.back()} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/integrations/ios-shortcuts.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:108](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L108) Button | "Configurar automatización" | onPress={() =&gt; router.push('/integrations/ios-shortcuts-guide')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:114](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L114) Connected | (sin etiqueta propia; texto/hijos o consumidor) | onTest={() =&gt; run('test', async () =&gt; { setTestResult(null); await sendRemoteTest(integration.remoteIntegrationId!); const r = await syncInbox(session.services, session.ctx); session.refresh(); setTestResult(r.tests &gt; 0 ? 'ok' : 'waiting');… [ver fuente] | busy={busy} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:154](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L154) Setup | (sin etiqueta propia; texto/hijos o consumidor) | onConnect={(input) =&gt; run('connect', async () =&gt; { if (!data.paired) await pairDevice(input.relayUrl, input.pairingCode, 'iPhone'); const remote = await createRemoteIntegration({ name: 'Apple Pay', saveLocation: input.saveLocation, notify: … [ver fuente] | busy={busy === 'connect'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:183](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L183) ShareShortcut | (sin etiqueta propia; texto/hijos o consumidor) | onSaved={session.refresh} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:185](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L185) TokenSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setIssued(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:187](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L187) ConfirmSheet | "¿Regenerar token?" | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; { setConfirm(null); void run('rotate', async () =&gt; { const next = await rotateRemoteToken(integration!.remoteIntegrationId!); await session.services.shortcutIntegrations.tokenRotated(sessio… [ver fuente] | visible={confirm === 'rotate'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:203](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L203) ConfirmSheet | "¿Desconectar iOS Shortcuts?" | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; { setConfirm(null); void run('disconnect', async () =&gt; { if (integration!.remoteIntegrationId) await revokeRemote(integration!.remoteIntegrationId).catch(() =&gt; undefined); await session.ser… [ver fuente] | visible={confirm === 'disconnect'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:219](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L219) ConfirmSheet | "¿Borrar ubicaciones?" | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; { setConfirm(null); void run('locations', async () =&gt; { const n = await session.services.imports.clearAllLocations(session.ctx); toast({ message: n === 1 ? 'Se borró 1 ubicación' : 'Se borr… [ver fuente] | visible={confirm === 'locations'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:263](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L263) Input | "https://siena.tu-dominio" | onChangeText={setUrl} | value={url} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:266](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L266) Input | "Código" | onChangeText={setCode} | value={code} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:271](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L271) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:273](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L273) PrivacyToggles | (sin etiqueta propia; texto/hijos o consumidor) | onSaveLocation={setSaveLocation}; onNotify={setNotify} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:274](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L274) Button | "Conectar y generar token" | onPress={() =&gt; accountId && onConnect({ relayUrl: url, pairingCode: code, accountId, saveLocation, notify })} | disabled={!accountId \|\| (!paired && (!url.trim() \|\| code.trim().length &lt; 12))}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:295](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L295) Toggle | "Guardar ubicación de compras" | onValueChange={onSaveLocation} | value={saveLocation} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:302](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L302) Toggle | "Notificaciones de compras" | onValueChange={onNotify} | value={notify} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:369](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L369) Button | "Enviar gasto de prueba" | onPress={onTest} | busy={busy === 'test'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:381](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L381) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(accountId) =&gt; onChange({ accountId })} | value={integration.accountId} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:383](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L383) PrivacyToggles | (sin etiqueta propia; texto/hijos o consumidor) | onSaveLocation={(saveLocation) =&gt; onChange({ saveLocation })}; onNotify={(notify) =&gt; onChange({ notify })} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:398](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L398) Toggle | "Registro automático de compras" | onValueChange={(autoRegister) =&gt; onChange({ autoRegister })} | value={integration.autoRegister} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:400](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L400) Button | "Borrar ubicaciones guardadas" | onPress={onClearLocations} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:425](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L425) Button | {'Registrar en ${suggested.name}'} | onPress={() =&gt; onAssignCard(c.card, suggested.id)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:427](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L427) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(accountId) =&gt; accountId !== c.accountId && onAssignCard(c.card, accountId)} | value={c.accountId} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:436](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L436) Button | "Ver guía" | onPress={() =&gt; router.push('/integrations/ios-shortcuts-guide')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:437](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L437) Button | "Regenerar token" | onPress={onRotate} | busy={busy === 'rotate'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:438](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L438) Button | "Desconectar" | onPress={onDisconnect} | busy={busy === 'disconnect'} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:457](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L457) Sheet | "Tu token para Atajos" | onClose={onClose} | visible={!!issued} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:464](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L464) Button | "Copiar token e instalar atajo" | onPress={() =&gt; { if (!issued) return; // Both inside the tap: browsers only allow clipboard and opening a page from a gesture. void copy(issued.token, 'Token'); void Linking.openURL(installUrl); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:489](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L489) Button | "Ya lo guardé · Ver guía" | onPress={() =&gt; { onClose(); router.push('/integrations/ios-shortcuts-guide'); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:535](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L535) Input | "Enlace de iCloud del atajo" | onChangeText={setUrl} | value={url} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:538](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L538) Button | "Guardar enlace" | onPress={() =&gt; void save(clean)} | disabled={!ICLOUD_SHORTCUT.test(clean) \|\| clean === installUrl}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/integrations/ios-shortcuts.tsx:539](../../apps/mobile/src/app/integrations/ios-shortcuts.tsx#L539) Button | "Quitar enlace" | onPress={() =&gt; void save(null)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/dividend.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/dividend.tsx:46](../../apps/mobile/src/app/investment/dividend.tsx#L46) Button | "Registrar dividendo" | onPress={save} | disabled={!symbol \|\| !amount}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/dividend.tsx:47](../../apps/mobile/src/app/investment/dividend.tsx#L47) MoneyInput | "Dividendo bruto" | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/investment/dividend.tsx:49](../../apps/mobile/src/app/investment/dividend.tsx#L49) Select | "Activo" | onChange={(v) =&gt; v && setSymbol(v)}; options={data.assets.map((a) =&gt; ({ id: a.symbol, label: a.symbol }))} | value={symbol} | NOT RUN |
| [apps/mobile/src/app/investment/dividend.tsx:53](../../apps/mobile/src/app/investment/dividend.tsx#L53) MoneyInput | "Retención" | onChange={setTax} | value={tax} | NOT RUN |
| [apps/mobile/src/app/investment/dividend.tsx:57](../../apps/mobile/src/app/investment/dividend.tsx#L57) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/investment/dividend.tsx:61](../../apps/mobile/src/app/investment/dividend.tsx#L61) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |

### apps/mobile/src/app/investment/intelligence.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/intelligence.tsx:60](../../apps/mobile/src/app/investment/intelligence.tsx#L60) Button | "Preguntar a Siena" | onPress={() =&gt; openSienaAgent({ source: 'INVESTMENTS', workspaceId: session.workspace.id })} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/intelligence.tsx:67](../../apps/mobile/src/app/investment/intelligence.tsx#L67) ListItem | {t.title} | onPress={() =&gt; router.push(t.path as never)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/monitoring/edit.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/monitoring/edit.tsx:22](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L22) Select | "Cuenta de inversión" | onChange={(v)=&gt;v&&change({accountId:v})}; options={data.snapshot.accounts.filter(a=&gt;a.type==='BROKERAGE'&&!a.archivedAt&&!a.deletedAt).map(a=&gt;({id:a.id,label:'${a.name} · ${a.currency}'}))} | value={accountId} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:23](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L23) Select | "Activo" | onChange={(v)=&gt;v&&(()=&gt;{const a=data.snapshot.assets.find(x=&gt;x.id===v);if(a)change({assetId:a.id,config:{...config,currency:a.identity?.underlyingCurrency??a.currency,listing:a.identity?.originalMarket??null}});})()}; options={data.snapshot… [ver fuente] | value={assetId} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:24](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L24) Select | "Tipo de regla" | onChange={(v)=&gt;v&&change({ruleType:v as typeof ruleType,config:{...config,referenceId:null}})}; options={MONITORING_RULE_TYPES.map((v)=&gt;({id:v,label:v}))} | value={ruleType} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:25](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L25) Input | "Threshold" | onChangeText={v=&gt;configure({threshold:v.trim()?Number(v):null})} | value={config.threshold===null?'':String(config.threshold)} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:25](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L25) Input | "Listing original" | onChangeText={v=&gt;configure({listing:v.trim()\|\|null})} | value={config.listing??''} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:25](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L25) Input | "Moneda" | onChangeText={v=&gt;configure({currency:v.trim()\|\|null})} | value={config.currency??''} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:25](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L25) Input | "Ventana días" | onChangeText={v=&gt;configure({windowDays:Number(v)})} | value={String(config.windowDays)} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:25](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L25) Input | "Fecha revisión ISO UTC" | onChangeText={v=&gt;configure({dueAt:v\|\|null})} | value={config.dueAt??''} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:26](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L26) Select | "Tesis" | onChange={(v)=&gt;v&&(()=&gt;{const t=data.theses.find(x=&gt;x.id===v);if(t)change({thesisId:t.id,assetId:t.assetId,accountId:t.accountId??accountId});})()}; options={data.theses.filter(t=&gt;!assetId\|\|t.assetId===assetId).map(t=&gt;({id:t.id,label:'Tesis… [ver fuente] | value={thesisId} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:26](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L26) Select | "Referencia" | onChange={(v)=&gt;v&&configure({referenceId:v})}; options={(refs??[]).map(r=&gt;({id:r.id,label:r.label}))} | value={config.referenceId} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:27](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L27) Select | "RiskPolicy check" | onChange={(v)=&gt;v&&configure({riskCheck:v as typeof config.riskCheck,threshold:null})}; options={(['ALL','POSITION','SECTOR','HIGH_RISK','RESERVE'] as const).map(v=&gt;({id:v,label:v}))} | value={config.riskCheck} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:28](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L28) Select | "Severity" | onChange={(v)=&gt;v&&change({severity:v as 'INFO'\|'WATCH'\|'IMPORTANT'\|'CRITICAL'})}; options={(['INFO','WATCH','IMPORTANT','CRITICAL'] as const).map(v=&gt;({id:v,label:v}))} | value={(draft.severity??existing?.severity??'WATCH')} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:28](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L28) Input | "Cooldown horas" | onChangeText={v=&gt;change({cooldownSeconds:Number(v)*3600})} | value={String((draft.cooldownSeconds??existing?.cooldownSeconds??86400)/3600)} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:28](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L28) Input | "Freshness días" | onChangeText={v=&gt;change({freshnessRequirements:{maxAgeSeconds:Number(v)*86400}})} | value={String((draft.freshnessRequirements??existing?.freshnessRequirements??{maxAgeSeconds:345600}).maxAgeSeconds/86400)} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:29](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L29) Button | "Guardar borrador" | onPress={()=&gt;{kv.setItemSync(key,JSON.stringify({...draft,ruleType,assetId,accountId,thesisId,config}));setMessage('Borrador local conservado; no crea eventos globales');}} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:29](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L29) Button | "Confirmar crear alerta" | onPress={()=&gt;{setSaveAsNew(false);setConfirm(true);}} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:29](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L29) Button | "Crear como regla nueva (restaurada / conflicto)" | onPress={()=&gt;{setSaveAsNew(true);setConfirm(true);}} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/edit.tsx:29](../../apps/mobile/src/app/investment/monitoring/edit.tsx#L29) ConfirmSheet | "¿Confirmar regla de Monitoring?" | onClose={()=&gt;setConfirm(false)}; onConfirm={()=&gt;void save()} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/investment/monitoring/event/[eventId].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:16](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L16) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"MONITORING_EVENT",mode:"MONITORING",workspaceId:s.workspace.id,monitoringEventId:eventId,assetId:event.assetId??undefined,thesisId:event.thesisId??undefined,accountIds:event.selection.accountIds})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:18](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L18) Button | {v==='RESOLVED'?'Resolver manualmente (no declara condición falsa)':v} | onPress={()=&gt;void action(async()=&gt;{const result=await agentCall&lt;{userState:unknown}&gt;('/monitoring/action',{eventId,action:v,expectedVersion:userState.version});setRecord({...record,userState:monitoringEventStateSchema.parse(result.userState… [ver fuente] | disabled={!s.account}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:19](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L19) Button | "Explicar por qué importa" | onPress={()=&gt;void action(async()=&gt;{const result=await agentCall&lt;{run:unknown}&gt;('/monitoring/explain',{eventId}),run=monitoringInterpretationRunSchema.parse(result.run);setMessage(run.validatedOutput?'${run.validatedOutput.summary} ${run.val… [ver fuente] | disabled={!s.account}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:20](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L20) Button | "Investigar una acción" | onPress={()=&gt;router.push({pathname:'/investment/research/[assetId]',params:{assetId:event.assetId!}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:20](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L20) Button | "Reevaluar tesis con Siena" | onPress={()=&gt;router.push({pathname:'/investment/thesis/[thesisId]',params:{thesisId:event.thesisId!}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:20](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L20) Button | "Analizar impacto en el portafolio" | onPress={()=&gt;router.push('/investment/portfolio')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/event/[eventId].tsx:20](../../apps/mobile/src/app/investment/monitoring/event/[eventId].tsx#L20) Button | "Buscar oportunidades" | onPress={()=&gt;router.push('/investment/opportunities')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/monitoring/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/monitoring/index.tsx:21](../../apps/mobile/src/app/investment/monitoring/index.tsx#L21) Button | "Crear alerta" | onPress={()=&gt;router.push('/investment/monitoring/edit')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:21](../../apps/mobile/src/app/investment/monitoring/index.tsx#L21) Button | "Actualizar historial sin AI" | onPress={()=&gt;void action(refresh)} | disabled={!s.account}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | "Evaluar sin AI" | onPress={()=&gt;void action(async()=&gt;{const result=await checkMonitoring(s.services,s.ctx,r,!!s.account,'MANUAL_REFRESH',true);setMessage(monitoringResultMessage(result));if(s.account){await refresh();s.refresh();}})} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | "Evaluar LOCAL" | onPress={()=&gt;void action(async()=&gt;setMessage(monitoringResultMessage(await checkMonitoring(s.services,s.ctx,r,false))))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | "Editar regla" | onPress={()=&gt;router.push({pathname:'/investment/monitoring/edit',params:{ruleId:r.id}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | {r.enabled?'Pausar regla':'Activar regla'} | onPress={()=&gt;void action(()=&gt;update(r,{enabled:!r.enabled}))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | {r.muted?'Unmute regla':'Mute regla'} | onPress={()=&gt;void action(()=&gt;update(r,{muted:!r.muted}))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | "Snooze 24h" | onPress={()=&gt;void action(()=&gt;update(r,{snoozedUntil:new Date(Date.now()+86400000).toISOString()}))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:22](../../apps/mobile/src/app/investment/monitoring/index.tsx#L22) Button | "Mute asset" | onPress={()=&gt;void action(async()=&gt;{const current=await agentCall&lt;{preferences:{mutedAssets:string[];push:boolean}}&gt;('/monitoring/rules',{});await agentCall('/monitoring/preferences',{...current.preferences,mutedAssets:[...new Set([...curren… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:23](../../apps/mobile/src/app/investment/monitoring/index.tsx#L23) Select | "Severidad" | onChange={(v)=&gt;v&&setSeverity(v)}; options={['ALL','INFO','WATCH','IMPORTANT','CRITICAL'].map(v=&gt;({id:v,label:v}))} | value={severity} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:23](../../apps/mobile/src/app/investment/monitoring/index.tsx#L23) Select | "Estado" | onChange={(v)=&gt;v&&setStatus(v)}; options={['ALL','NEW','SEEN','ACKNOWLEDGED','RESOLVED','DISMISSED','EXPIRED'].map(v=&gt;({id:v,label:v}))} | value={status} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:23](../../apps/mobile/src/app/investment/monitoring/index.tsx#L23) Select | "Activo" | onChange={(v)=&gt;setAssetFilter(v)}; options={data.assets.filter(a=&gt;history.some(h=&gt;h.event.assetId===a.id)).map(a=&gt;({id:a.id,label:a.symbol}))} | value={assetFilter} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:25](../../apps/mobile/src/app/investment/monitoring/index.tsx#L25) Button | "Ver evento y evidencia" | onPress={()=&gt;router.push({pathname:'/investment/monitoring/event/[eventId]',params:{eventId:h.event.eventId}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:26](../../apps/mobile/src/app/investment/monitoring/index.tsx#L26) Button | "Cargar eventos anteriores" | onPress={()=&gt;void action(async()=&gt;setHistory(await monitoringHistory(s.workspace.id,history.at(-1))))} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:27](../../apps/mobile/src/app/investment/monitoring/index.tsx#L27) Button | {push?'Desactivar push opcional':'Activar push opcional'} | onPress={()=&gt;void action(async()=&gt;{const current=await agentCall&lt;{preferences:{mutedAssets:string[];push:boolean}}&gt;('/monitoring/rules',{});await agentCall('/monitoring/preferences',{...current.preferences,push:!current.preferences.push});s… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/monitoring/index.tsx:27](../../apps/mobile/src/app/investment/monitoring/index.tsx#L27) Button | "Unmute todos los assets" | onPress={()=&gt;void action(async()=&gt;{const current=await agentCall&lt;{preferences:{mutedAssets:string[];push:boolean}}&gt;('/monitoring/rules',{});await agentCall('/monitoring/preferences',{...current.preferences,mutedAssets:[]});setMessage('Asset… [ver fuente] | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/opportunities.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/opportunities.tsx:47](../../apps/mobile/src/app/investment/opportunities.tsx#L47) ResearchCandidateForm | (sin etiqueta propia; texto/hijos o consumidor) | onRegistered={id=&gt;{setSource('MANUAL');setAssetIds(ids=&gt;[...new Set([...ids,id])]);}} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:48](../../apps/mobile/src/app/investment/opportunities.tsx#L48) Button | "Acciones a monitorear" | onPress={()=&gt;router.push('/watchlist')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:50](../../apps/mobile/src/app/investment/opportunities.tsx#L50) Button | "Descubrir oportunidades en el mercado" | onPress={()=&gt;undefined} | disabled=true | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:52](../../apps/mobile/src/app/investment/opportunities.tsx#L52) MultiSelect | "Cuentas" | onChange={setAccounts}; options={brokers.map(a=&gt;({id:a.id,label:'${a.name} · ${a.currency}'}))} | value={accounts} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:53](../../apps/mobile/src/app/investment/opportunities.tsx#L53) Select | "Universo" | onChange={(v)=&gt;v&&selectSource(v as typeof source)}; options={(['MANUAL','KNOWN_ASSETS','HOLDINGS','WATCHLIST','THEMATIC'] as const).map(s=&gt;({id:s,label:s}))} | value={source} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:55](../../apps/mobile/src/app/investment/opportunities.tsx#L55) MultiSelect | "Activos" | onChange={setAssetIds}; options={assets.map(a=&gt;({id:a.id,label:'${a.symbol} · ${a.identity?.originalMarket??'Sin listing'} · ${a.currency}'}))} | value={assetIds} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:56](../../apps/mobile/src/app/investment/opportunities.tsx#L56) MultiSelect | "Categorías" | onChange={(v)=&gt;setCategories(v as ScoutCategory[])}; options={SCOUT_CATEGORIES.map(c=&gt;({id:c,label:c}))} | value={categories} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:57](../../apps/mobile/src/app/investment/opportunities.tsx#L57) Select | "Estrategia" | onChange={(v)=&gt;v&&setStrategy(v as typeof strategy)}; options={(['LONG_TERM','SWING','POSITION_TRADE','CORE','DIVIDEND','SPECULATIVE','WATCHLIST'] as const).map(s=&gt;({id:s,label:s}))} | value={strategy} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:57](../../apps/mobile/src/app/investment/opportunities.tsx#L57) Input | "Horizonte Scout" | onChangeText={setHorizon} | value={horizon} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:57](../../apps/mobile/src/app/investment/opportunities.tsx#L57) Select | "Unidad del horizonte" | onChange={(v)=&gt;v&&setHorizonUnit(v as typeof horizonUnit)}; options={(['DAYS','WEEKS','MONTHS','YEARS'] as const).map(u=&gt;({id:u,label:u}))} | value={horizonUnit} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Input | {'Métrica filtro ${i+1}'} | onChangeText={metric=&gt;setFilters(filters.map((v,j)=&gt;j===i?{...v,metric}:v))} | value={f.metric} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Input | {'Unidad filtro ${i+1}'} | onChangeText={unit=&gt;setFilters(filters.map((v,j)=&gt;j===i?{...v,unit}:v))} | value={f.unit} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Input | {'Umbral filtro ${i+1}'} | onChangeText={value=&gt;setFilters(filters.map((v,j)=&gt;j===i?{...v,threshold:Number(value.trim()\|\|'NaN')}:v))} | value={String(f.threshold)} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Chip | {op} | onPress={()=&gt;setFilters(filters.map((v,j)=&gt;j===i?{...v,operator:op}:v))} | selected={f.operator===op} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Button | {f.required?'Obligatorio':'Opcional'} | onPress={()=&gt;setFilters(filters.map((v,j)=&gt;j===i?{...v,required:!v.required}:v))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:59](../../apps/mobile/src/app/investment/opportunities.tsx#L59) Button | "Eliminar filtro" | onPress={()=&gt;setFilters(filters.filter((_,j)=&gt;j!==i))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:60](../../apps/mobile/src/app/investment/opportunities.tsx#L60) Button | "Añadir filtro" | onPress={()=&gt;setFilters([...filters,{id:'f${Date.now()}',metric:'revenueGrowthYoYPct',unit:'pct',threshold:10,operator:'GTE',required:true}])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:62](../../apps/mobile/src/app/investment/opportunities.tsx#L62) Input | {'${field} dimensión ${i+1}'} | onChangeText={value=&gt;setDimensions(dimensions.map((v,j)=&gt;j===i?{...v,[field]:field==='metric'\|\|field==='unit'?value:Number(value.trim()\|\|'NaN')}:v))} | value={String(d[field])} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:62](../../apps/mobile/src/app/investment/opportunities.tsx#L62) Button | {d.direction} | onPress={()=&gt;setDimensions(dimensions.map((v,j)=&gt;j===i?{...v,direction:v.direction==='HIGHER'?'LOWER':'HIGHER'}:v))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:62](../../apps/mobile/src/app/investment/opportunities.tsx#L62) Button | "Eliminar dimensión" | onPress={()=&gt;setDimensions(dimensions.filter((_,j)=&gt;j!==i))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:62](../../apps/mobile/src/app/investment/opportunities.tsx#L62) Button | "Añadir dimensión" | onPress={()=&gt;setDimensions([...dimensions,{id:'d${Date.now()}',metric:'revenueGrowthYoYPct',unit:'pct',lower:0,upper:30,direction:'HIGHER',weight:1,required:true}])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:63](../../apps/mobile/src/app/investment/opportunities.tsx#L63) Input | {key} | onChangeText={v=&gt;setLimits({...limits,[key]:Number(v.trim()\|\|'NaN')})} | value={String(value)} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:66](../../apps/mobile/src/app/investment/opportunities.tsx#L66) Button | "Ejecutar screening sin AI" | onPress={()=&gt;void action('screen')} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:66](../../apps/mobile/src/app/investment/opportunities.tsx#L66) Button | "Enriquecer candidatas con datos disponibles" | onPress={()=&gt;void action('enrich')} | disabled={!session.account\|\|!current\|\|busy} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:66](../../apps/mobile/src/app/investment/opportunities.tsx#L66) Button | "Analizar con Siena" | onPress={()=&gt;void action('analyze')} | disabled={!session.account\|\|!current\|\|busy\|\|!report?.topCandidateIds.length} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:68](../../apps/mobile/src/app/investment/opportunities.tsx#L68) Button | {showExcluded?'Ocultar descartadas/excluidas':'Mostrar descartadas/excluidas'} | onPress={()=&gt;setShowExcluded(!showExcluded)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:68](../../apps/mobile/src/app/investment/opportunities.tsx#L68) Input | "Snooze hasta ISO UTC" | onChangeText={setSnooze} | value={snooze} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:75](../../apps/mobile/src/app/investment/opportunities.tsx#L75) Button | "Crear alerta" | onPress={()=&gt;router.push({pathname:'/investment/monitoring/edit',params:{assetId:c.assetId,...(accounts[0]?{accountId:accounts[0]}:{}),...(data.saved.find(s=&gt;s.assetId===c.assetId&&s.category===c.category)?{savedId:data.saved.find(s=&gt;s.asse… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:76](../../apps/mobile/src/app/investment/opportunities.tsx#L76) Chip | {state} | onPress={()=&gt;void save(c,state)} | selected={data.saved.some(s=&gt;s.assetId===c.assetId&&s.category===c.category&&s.state===state)} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:77](../../apps/mobile/src/app/investment/opportunities.tsx#L77) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"OPPORTUNITY",mode:"OPPORTUNITIES",workspaceId:session.workspace.id,assetId:c.assetId,opportunityId:c.opportunityId,opportunityRunId:report!.id,accountIds:accounts})} | disabled={!session.account} | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:77](../../apps/mobile/src/app/investment/opportunities.tsx#L77) Button | "Investigar una acción" | onPress={()=&gt;router.push({pathname:'/investment/research/[assetId]',params:{assetId:c.assetId,accounts:JSON.stringify(accounts)}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:77](../../apps/mobile/src/app/investment/opportunities.tsx#L77) Button | "Mi tesis" | onPress={()=&gt;router.push('/investment/thesis')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:78](../../apps/mobile/src/app/investment/opportunities.tsx#L78) Button | {'Validar propuesta · ${brokers.find(b=&gt;b.id===id)?.name??id}'} | onPress={()=&gt;void validateProposal(c,id)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/opportunities.tsx:80](../../apps/mobile/src/app/investment/opportunities.tsx#L80) Button | "Confirmar Crear propuesta" | onPress={()=&gt;{setBusy(true);void createScoutProposal(report,handoff).then(()=&gt;{setNotice('Propuesta de intención creada; ninguna operación ejecutada.');setHandoff(null);}).catch(e=&gt;setError(errorMessage(e))).finally(()=&gt;setBusy(false));}} | disabled={!current}; busy={busy} | NOT RUN |

### apps/mobile/src/app/investment/portfolio.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/portfolio.tsx:27](../../apps/mobile/src/app/investment/portfolio.tsx#L27) Input | "Máximo por posición (%)" | onChangeText={setSingle} | value={single} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:27](../../apps/mobile/src/app/investment/portfolio.tsx#L27) Input | "Máximo por sector (%)" | onChangeText={setSector} | value={sector} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:27](../../apps/mobile/src/app/investment/portfolio.tsx#L27) Input | "Máximo alto riesgo (%)" | onChangeText={setHigh} | value={high} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:27](../../apps/mobile/src/app/investment/portfolio.tsx#L27) Input | "Reserva cash (%)" | onChangeText={setReserve} | value={reserve} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:28](../../apps/mobile/src/app/investment/portfolio.tsx#L28) Select | "Tolerancia al riesgo" | onChange={(v)=&gt;v&&setTolerance(v as typeof tolerance)}; options={(['LOW','MODERATE','HIGH'] as const).map((r)=&gt;({id:r,label:r}))} | value={tolerance} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:29](../../apps/mobile/src/app/investment/portfolio.tsx#L29) Button | "Guardar política" | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:62](../../apps/mobile/src/app/investment/portfolio.tsx#L62) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"PORTFOLIO",mode:"PORTFOLIO",workspaceId:session.workspace.id,accountIds:accounts})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:62](../../apps/mobile/src/app/investment/portfolio.tsx#L62) Button | "Crear alerta" | onPress={()=&gt;router.push('/investment/monitoring/edit')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:64](../../apps/mobile/src/app/investment/portfolio.tsx#L64) MultiSelect | "Cuentas BROKERAGE" | onChange={setAccounts}; options={brokers.map((a)=&gt;({id:a.id,label:'${a.name} · ${a.currency}'}))} | value={accounts} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:65](../../apps/mobile/src/app/investment/portfolio.tsx#L65) Select | "Moneda de valoración" | onChange={(v)=&gt;v&&setBase(v)}; options={[...new Set([session.workspace.baseCurrency,'USD','MXN'])].map((c)=&gt;({id:c,label:c}))} | value={base} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:74](../../apps/mobile/src/app/investment/portfolio.tsx#L74) Button | "Mi tesis" | onPress={()=&gt;router.push({pathname:"/investment/thesis/[thesisId]",params:{thesisId:p.thesisId!}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:74](../../apps/mobile/src/app/investment/portfolio.tsx#L74) Button | "Investigar una acción" | onPress={() =&gt; router.push({ pathname: '/investment/research/[assetId]', params: { assetId: p.assetId, accounts: JSON.stringify(report.selection.accountIds) } })} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:75](../../apps/mobile/src/app/investment/portfolio.tsx#L75) Button | "Analizar portafolio con Siena" | onPress={() =&gt; void action(async () =&gt; { const r = await loadPortfolio(report.selection, true); setRemote({ key, report: r, proposals: remote.proposals, error: null }); })} | disabled={!(remote.key === key && remote.report)}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:75](../../apps/mobile/src/app/investment/portfolio.tsx#L75) Button | {'Crear propuesta ${a.action}'} | onPress={() =&gt; void action(async () =&gt; { await createPortfolioProposal(report, a.assetId, a.accountId); const proposals = await portfolioProposals(report.selection); setRemote((r) =&gt; ({ ...r, proposals })); })} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:76](../../apps/mobile/src/app/investment/portfolio.tsx#L76) Button | "Aceptar intención" | onPress={() =&gt; void action(async () =&gt; { await decidePortfolioProposal(p.id, 'ACCEPTED'); const proposals = await portfolioProposals(report.selection); setRemote((r) =&gt; ({ ...r, proposals })); })} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/investment/portfolio.tsx:76](../../apps/mobile/src/app/investment/portfolio.tsx#L76) Button | "Rechazar" | onPress={() =&gt; void action(async () =&gt; { await decidePortfolioProposal(p.id, 'REJECTED'); const proposals = await portfolioProposals(report.selection); setRemote((r) =&gt; ({ ...r, proposals })); })} | disabled={busy} | NOT RUN |

### apps/mobile/src/app/investment/research/[assetId].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/research/[assetId].tsx:82](../../apps/mobile/src/app/investment/research/[assetId].tsx#L82) Button | "Consultar Siena" | onPress={()=&gt;openSienaAgent({source:"RESEARCH",mode:"ASSET_RESEARCH",workspaceId:session.workspace.id,assetId,accountIds:local.selection.accountIds})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:83](../../apps/mobile/src/app/investment/research/[assetId].tsx#L83) Button | "Crear alerta" | onPress={()=&gt;router.push({pathname:'/investment/monitoring/edit',params:{assetId}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:84](../../apps/mobile/src/app/investment/research/[assetId].tsx#L84) Button | "Crear tesis de inversión" | onPress={()=&gt;router.push({pathname:"/investment/thesis/edit",params:{assetId}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:85](../../apps/mobile/src/app/investment/research/[assetId].tsx#L85) Button | {'Tesis ${t.thesisDetails?.content.lifecycleStatus??t.status}'} | onPress={()=&gt;router.push({pathname:"/investment/thesis/[thesisId]",params:{thesisId:t.id}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:86](../../apps/mobile/src/app/investment/research/[assetId].tsx#L86) Button | "Tesis de inversión" | onPress={()=&gt;router.push('/investment/thesis')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:89](../../apps/mobile/src/app/investment/research/[assetId].tsx#L89) Button | "Reintentar datos de investigación" | onPress={()=&gt;setRetry(v=&gt;v+1)} | disabled={busyKey!==null\|\|loadingKey===key}; busy={loadingKey===key} | NOT RUN |
| [apps/mobile/src/app/investment/research/[assetId].tsx:116](../../apps/mobile/src/app/investment/research/[assetId].tsx#L116) Button | "Analizar con Siena" | onPress={() =&gt; void analyze()} | disabled={!report}; busy={busyKey === key} | NOT RUN |

### apps/mobile/src/app/investment/research/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/research/index.tsx:22](../../apps/mobile/src/app/investment/research/index.tsx#L22) Button | "Investigación temática" | onPress={()=&gt;router.push("/investment/research/thematic")} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/index.tsx:23](../../apps/mobile/src/app/investment/research/index.tsx#L23) ResearchCandidateForm | (sin etiqueta propia; texto/hijos o consumidor) | onRegistered={() =&gt; setQuery('')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/index.tsx:24](../../apps/mobile/src/app/investment/research/index.tsx#L24) Button | "Acciones a monitorear" | onPress={() =&gt; router.push('/watchlist')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/index.tsx:26](../../apps/mobile/src/app/investment/research/index.tsx#L26) MultiSelect | "Cuentas de inversión" | onChange={setAccounts}; options={brokers.map((a)=&gt;({id:a.id,label:'${a.name} · ${a.currency}'}))} | value={selected} | NOT RUN |
| [apps/mobile/src/app/investment/research/index.tsx:28](../../apps/mobile/src/app/investment/research/index.tsx#L28) Input | "Buscar activo registrado" | onChangeText={setQuery} | value={query} | NOT RUN |
| [apps/mobile/src/app/investment/research/index.tsx:31](../../apps/mobile/src/app/investment/research/index.tsx#L31) Card | {'Research ${a.symbol} ${a.identity?.originalMarket ?? a.exchange ?? 'listing sin resolver'} ${a.currency}'} | onPress={selected.length ? () =&gt; router.push({ pathname: '/investment/research/[assetId]', params: { assetId: a.id, accounts: JSON.stringify(selected) } }) : undefined} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/research/thematic.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/research/thematic.tsx:31](../../apps/mobile/src/app/investment/research/thematic.tsx#L31) MultiSelect | "Fuentes" | onChange={change}; options={input.sources.map((s)=&gt;({id:s.id,label:s.title\|\|'Fuente'}))} | value={ids} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:34](../../apps/mobile/src/app/investment/research/thematic.tsx#L34) Input | "Tendencia" | onChangeText={(v)=&gt;patch('trend',v)} | value={input.trend} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:34](../../apps/mobile/src/app/investment/research/thematic.tsx#L34) Input | "Horizonte temático" | onChangeText={(v)=&gt;patch('horizon',v)} | value={input.horizon} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:35](../../apps/mobile/src/app/investment/research/thematic.tsx#L35) Select | "Tipo de tendencia" | onChange={(v)=&gt;v&&patch('trendType',v as typeof input.trendType)}; options={(['STRUCTURAL','CYCLICAL','SPECULATIVE','UNKNOWN'] as const).map((v)=&gt;({id:v,label:v}))} | value={input.trendType} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:36](../../apps/mobile/src/app/investment/research/thematic.tsx#L36) Input | "Drivers (uno por línea)" | onChangeText={(v)=&gt;patch('drivers',v.split('\n'))} | value={input.drivers.join('\n')} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:36](../../apps/mobile/src/app/investment/research/thematic.tsx#L36) Input | "Riesgos de reversión (uno por línea)" | onChangeText={(v)=&gt;patch('reversalRisks',v.split('\n'))} | value={input.reversalRisks.join('\n')} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:37](../../apps/mobile/src/app/investment/research/thematic.tsx#L37) MultiSelect | "Cuentas de contexto" | onChange={setAccounts}; options={brokers.map((a)=&gt;({id:a.id,label:a.name}))} | value={accounts} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:38](../../apps/mobile/src/app/investment/research/thematic.tsx#L38) MultiSelect | "Activos e identidad" | onChange={(ids)=&gt;patch('assetIds',ids)}; options={assets.map((a)=&gt;({id:a.id,label:'${a.symbol} · ${a.identity?.originalMarket??a.exchange??'Sin listing'} · ${a.currency}'}))} | value={input.assetIds} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Input | "Título de fuente" | onChangeText={(title)=&gt;update({title})} | value={s.title} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Input | "URL de fuente" | onChangeText={(url)=&gt;update({url:url\|\|null})} | value={s.url??''} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Input | "Fecha del dato ISO UTC" | onChangeText={(dataAt)=&gt;update({dataAt:dataAt\|\|null})} | value={s.dataAt??''} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Input | "Evidencia textual (no instrucciones)" | onChangeText={(evidenceExcerpt)=&gt;update({evidenceExcerpt})} | value={s.evidenceExcerpt} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Chip | {v} | onPress={()=&gt;update({kind:v})} | selected={s.kind===v} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:39](../../apps/mobile/src/app/investment/research/thematic.tsx#L39) Button | "Eliminar fuente" | onPress={()=&gt;patch('sources',input.sources.filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:40](../../apps/mobile/src/app/investment/research/thematic.tsx#L40) Button | "Añadir fuente" | onPress={()=&gt;patch('sources',[...input.sources,{id:uuidv7Generator.next(),url:null,title:'Fuente aportada',kind:'USER_NOTE',dataAt:null,consultedAt:new Date().toISOString(),evidenceExcerpt:'Evidencia pendiente',verification:'USER_REPORTED',… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Input | {k} | onChangeText={(v)=&gt;update({[k]:v})} | value={r[k]} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Chip | {'${k==='payerAssetId'?'Paga':'Recibe'} ${assetName(id)}'} | onPress={()=&gt;update({[k]:r[k]===id?null:id})} | selected={r[k]===id} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Chip | {v} | onPress={()=&gt;update({order:v})} | selected={r.order===v} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Chip | {v} | onPress={()=&gt;update({benefit:v})} | selected={r.benefit===v} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Input | "Supuestos (uno por línea)" | onChangeText={(v)=&gt;update({assumptions:v.split('\n')})} | value={r.assumptions.join('\n')} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:41](../../apps/mobile/src/app/investment/research/thematic.tsx#L41) Button | "Eliminar relación" | onPress={()=&gt;patch('relations',input.relations.filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:42](../../apps/mobile/src/app/investment/research/thematic.tsx#L42) Button | "Añadir relación causal" | onPress={()=&gt;patch('relations',[...input.relations,{id:uuidv7Generator.next(),fromAssetId:null,toAssetId:null,stageFrom:'Demanda',stageTo:'Proveedor',payerAssetId:null,payeeAssetId:null,mechanism:'Mecanismo por verificar',order:'SECOND',cla… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:43](../../apps/mobile/src/app/investment/research/thematic.tsx#L43) Input | {k} | onChangeText={(v)=&gt;update({[k]:v})} | value={b[k]} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:43](../../apps/mobile/src/app/investment/research/thematic.tsx#L43) Input | "Alternativas (una por línea)" | onChangeText={(v)=&gt;update({alternatives:v.split('\n')})} | value={b.alternatives.join('\n')} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:43](../../apps/mobile/src/app/investment/research/thematic.tsx#L43) Chip | {assetName(id)} | onPress={()=&gt;update({assetIds:b.assetIds.includes(id)?b.assetIds.filter((v)=&gt;v!==id):[...b.assetIds,id]})} | selected={b.assetIds.includes(id)} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:43](../../apps/mobile/src/app/investment/research/thematic.tsx#L43) Chip | {v} | onPress={()=&gt;update({status:v})} | selected={b.status===v} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:44](../../apps/mobile/src/app/investment/research/thematic.tsx#L44) Button | "Añadir cuello de botella" | onPress={()=&gt;patch('bottlenecks',[...input.bottlenecks,{id:uuidv7Generator.next(),description:'Restricción por verificar',assetIds:[],sourceIds:[],scarcity:'Desconocida',capacity:'Desconocida',expansionLeadTime:'Desconocido',barriers:'Desco… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:45](../../apps/mobile/src/app/investment/research/thematic.tsx#L45) Input | "Catalizador y evidencia" | onChangeText={(description)=&gt;patch('catalysts',input.catalysts.map((old,j)=&gt;i===j?{...old,description}:old))} | value={c.description} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:45](../../apps/mobile/src/app/investment/research/thematic.tsx#L45) Button | "Añadir catalizador" | onPress={()=&gt;patch('catalysts',[...input.catalysts,{id:uuidv7Generator.next(),description:'Catalizador pendiente de evidencia',status:'PENDING',evidenceRefs:[]}])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:46](../../apps/mobile/src/app/investment/research/thematic.tsx#L46) Input | "Condición cualitativa" | onChangeText={(description)=&gt;patch('conditions',input.conditions.map((old,j)=&gt;i===j?{...old,description}:old))} | value={c.description} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:46](../../apps/mobile/src/app/investment/research/thematic.tsx#L46) Button | "Añadir invalidación temática" | onPress={()=&gt;patch('conditions',[...input.conditions,{id:uuidv7Generator.next(),kind:'QUALITATIVE',description:'Condición por verificar',critical:true,metric:null,operator:null,threshold:null,currency:null,unit:null,period:null,listing:null… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:47](../../apps/mobile/src/app/investment/research/thematic.tsx#L47) Select | "Activo del escenario" | onChange={(v)=&gt;v&&update({assetId:v})}; options={input.assetIds.map((id)=&gt;({id,label:assetName(id)}))} | value={v.assetId} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:47](../../apps/mobile/src/app/investment/research/thematic.tsx#L47) Input | "EPS bull supuesto" | onChangeText={(s)=&gt;update({bullEps:Number(s)})} | value={String(v.bullEps)} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:47](../../apps/mobile/src/app/investment/research/thematic.tsx#L47) Input | "P/E bull supuesto" | onChangeText={(s)=&gt;update({bullPe:Number(s)})} | value={String(v.bullPe)} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:47](../../apps/mobile/src/app/investment/research/thematic.tsx#L47) Input | {k} | onChangeText={(s)=&gt;update({[k]:s})} | value={v[k]} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:47](../../apps/mobile/src/app/investment/research/thematic.tsx#L47) Button | "Eliminar escenario" | onPress={()=&gt;patch("valuationScenarios",input.valuationScenarios.filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:48](../../apps/mobile/src/app/investment/research/thematic.tsx#L48) Button | "Añadir escenario manual" | onPress={()=&gt;patch('valuationScenarios',[...input.valuationScenarios,{assetId:input.assetIds[0]!,currency:'USD',listing:'NASDAQ',bullEps:1,bullPe:1,sourceIds:[],assumption:'Supuesto explícito del usuario, por verificar'}])} | disabled={!input.assetIds.length} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:49](../../apps/mobile/src/app/investment/research/thematic.tsx#L49) Button | "Preparar investigación sin IA" | onPress={()=&gt;void action(()=&gt;analyze(false))} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:49](../../apps/mobile/src/app/investment/research/thematic.tsx#L49) Button | "Analizar temática con Siena" | onPress={()=&gt;void action(()=&gt;analyze(true))} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:51](../../apps/mobile/src/app/investment/research/thematic.tsx#L51) Button | {'Crear tesis temática ${assetName(c.assetId)}'} | onPress={()=&gt;router.push({pathname:'/investment/thesis/edit',params:{assetId:c.assetId,thematicKey:key}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:51](../../apps/mobile/src/app/investment/research/thematic.tsx#L51) Button | {'Revisar evidencia para tesis ${t.id.slice(0,8)}'} | onPress={()=&gt;setAttachId(t.id)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:52](../../apps/mobile/src/app/investment/research/thematic.tsx#L52) Button | "Confirmar adjuntar evidencia y crear revisión" | onPress={()=&gt;void action(async()=&gt;{const fields=compareThematicEvidence(t.thesisDetails!.content.thematicResearch,report).map((d)=&gt;d.field).join(', ');await saveThesisContent(session.services,session.ctx,t,{...t.thesisDetails!.content,thema… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/research/thematic.tsx:52](../../apps/mobile/src/app/investment/research/thematic.tsx#L52) Button | "Cancelar adjunto" | onPress={()=&gt;setAttachId(null)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/thesis/[thesisId].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:17](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L17) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"THESIS",mode:"THESIS",workspaceId:session.workspace.id,assetId:thesis.assetId,thesisId:thesis.id,accountIds:selection.accountIds})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:17](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L17) Button | "Crear alerta" | onPress={()=&gt;router.push({pathname:'/investment/monitoring/edit',params:{assetId:thesis.assetId,thesisId:thesis.id,...(thesis.accountId?{accountId:thesis.accountId}:{})}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:18](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L18) Button | "Importar baseline LEGACY_IMPORT" | onPress={()=&gt;void action(async()=&gt;{await session.services.investmentIntelligence.importLegacyThesis(session.ctx,thesis.id);session.refresh();})} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:20](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L20) Button | "Asociar como tesis efectiva" | onPress={()=&gt;void action(async()=&gt;{if(session.account&&await isPaired())await agentCall('/thesis/associate',{selection,strategyId:thesis.strategyId,thesisId:thesis.id,expectedThesisId:strategy?.effectiveThesisId??null});await session.servic… [ver fuente] | disabled={content.lifecycleStatus==='CLOSED'} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:20](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L20) Button | "Desasociar tesis" | onPress={()=&gt;void action(async()=&gt;{if(session.account&&await isPaired())await agentCall('/thesis/associate',{selection,strategyId:thesis.strategyId,thesisId:null,expectedThesisId:strategy?.effectiveThesisId??null});await session.services.in… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:24](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L24) Button | "Editar tesis" | onPress={()=&gt;setEditing(!editing)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:24](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L24) ThesisEditor | (sin etiqueta propia; texto/hijos o consumidor) | onSave={async(next,reason,reactivate)=&gt;{await saveThesisContent(session.services,session.ctx,thesis,next,reason,reactivate,session.account!==null);setEditing(false);session.refresh();}} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:25](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L25) Button | "Refrescar head y comparar" | onPress={()=&gt;void action(async()=&gt;{const result=await agentCall&lt;{thesis:InvestmentThesis}&gt;('/thesis/read',{selection,thesisId:thesis.id});setCanonical(result.thesis);})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:25](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L25) Button | "Adoptar head remoto para reconciliar" | onPress={()=&gt;void action(async()=&gt;{const result=await agentCall&lt;{thesis:InvestmentThesis;revisions:typeof data.history}&gt;('/thesis/read',{selection,thesisId:thesis.id});const backup=await session.services.backup.createBackup(session.ctx);awa… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:26](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L26) Button | "Evaluar condiciones sin AI" | onPress={()=&gt;void action(async()=&gt;{if(session.account&&await isPaired()){setRun(await reviewThesis(thesis,false));return;}const result=evaluateThesis(content,[],thesis.assetId,new Date().toISOString());setMessage('${result.evaluationState}:… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:27](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L27) Button | "Reevaluar tesis con Siena" | onPress={()=&gt;void action(async()=&gt;{setRun(await reviewThesis(thesis,true));})} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:27](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L27) Button | "Sugerir actualización" | onPress={()=&gt;void action(async()=&gt;{setRun(await reviewThesis(thesis,true,'SUGGEST'));})} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:29](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L29) Chip | "Comparar desde" | onPress={()=&gt;setCompare([i,compare[1]])} | selected={compare[0]===i} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:29](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L29) Chip | "Comparar hasta" | onPress={()=&gt;setCompare([compare[0],i])} | selected={compare[1]===i} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:29](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L29) Button | "Resumen AI de comparación" | onPress={()=&gt;void action(async()=&gt;{setRun(await reviewThesis(thesis,true,'COMPARE',a&&b?[a.id,b.id]:undefined));})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:30](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L30) Button | "Confirmar y aceptar cambios sugeridos" | onPress={()=&gt;void action(async()=&gt;{await decideThesis(thesis,run.id,'ACCEPTED','Usuario confirma diff de redacción');const result=await agentCall&lt;{thesis:InvestmentThesis;revisions:typeof data.history}&gt;('/thesis/read',{selection,thesisId:th… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/[thesisId].tsx:30](../../apps/mobile/src/app/investment/thesis/[thesisId].tsx#L30) Button | "Rechazar sugerencia" | onPress={()=&gt;void action(async()=&gt;{await decideThesis(thesis,run.id,'REJECTED','Usuario rechaza sugerencia');setRun(null);})} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/thesis/edit.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/thesis/edit.tsx:15](../../apps/mobile/src/app/investment/thesis/edit.tsx#L15) Select | "Cuenta BROKERAGE" | onChange={(v)=&gt;v&&setAccount(v)}; options={brokers.map((a)=&gt;({id:a.id,label:a.name}))} | value={account} | NOT RUN |
| [apps/mobile/src/app/investment/thesis/edit.tsx:15](../../apps/mobile/src/app/investment/thesis/edit.tsx#L15) ThesisEditor | (sin etiqueta propia; texto/hijos o consumidor) | onSave={async(content,reason)=&gt;{if(session.workspace.kind!=='PERSONAL')throw new Error('Solo PERSONAL');const selected=strategy??await session.services.investmentIntelligence.saveStrategy(session.ctx,{accountId:account,assetId:asset.id,stra… [ver fuente] | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investment/thesis/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investment/thesis/index.tsx:8](../../apps/mobile/src/app/investment/thesis/index.tsx#L8) Button | "Abrir tesis" | onPress={()=&gt;router.push({pathname:'/investment/thesis/[thesisId]',params:{thesisId:t.id}})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investment/thesis/index.tsx:9](../../apps/mobile/src/app/investment/thesis/index.tsx#L9) Button | {'Crear tesis ${a.symbol}'} | onPress={()=&gt;router.push({pathname:'/investment/thesis/edit',params:{assetId:a.id}})} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/investments.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/investments.tsx:41](../../apps/mobile/src/app/investments.tsx#L41) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"INVESTMENTS",workspaceId:session.workspace.id})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:49](../../apps/mobile/src/app/investments.tsx#L49) Button | "Preguntar a Siena" | onPress={()=&gt;openSienaAgent({source:"INVESTMENTS",workspaceId:session.workspace.id})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:50](../../apps/mobile/src/app/investments.tsx#L50) Button | "Acciones a monitorear" | onPress={() =&gt; router.push('/watchlist' as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:51](../../apps/mobile/src/app/investments.tsx#L51) Button | "Herramientas de inversión" | onPress={() =&gt; router.push('/investment/intelligence')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:53](../../apps/mobile/src/app/investments.tsx#L53) Button | "Comprar" | onPress={() =&gt; router.push('/investment/buy')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:54](../../apps/mobile/src/app/investments.tsx#L54) Button | "Vender" | onPress={() =&gt; router.push('/investment/sell')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:55](../../apps/mobile/src/app/investments.tsx#L55) Button | "Dividendo" | onPress={() =&gt; router.push('/investment/dividend')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:63](../../apps/mobile/src/app/investments.tsx#L63) Button | "Actualizar" | onPress={() =&gt; void market.run()} | busy={market.busy} | NOT RUN |
| [apps/mobile/src/app/investments.tsx:66](../../apps/mobile/src/app/investments.tsx#L66) Card | "Conectar servidor para precios automáticos" | onPress={() =&gt; router.push('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:83](../../apps/mobile/src/app/investments.tsx#L83) EmptyState | "Todavía no tienes inversiones registradas." | action={{ label: 'Registrar primera compra', onPress: () =&gt; router.push('/investment/buy') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:146](../../apps/mobile/src/app/investments.tsx#L146) InvestmentRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setOpenTx(tx)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:152](../../apps/mobile/src/app/investments.tsx#L152) OperationSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setOpenTx(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:182](../../apps/mobile/src/app/investments.tsx#L182) Button | "Depositar" | onPress={() =&gt; router.push({ pathname: '/transfer/new', params: { to: broker.id } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:183](../../apps/mobile/src/app/investments.tsx#L183) Button | "Retirar" | onPress={() =&gt; router.push({ pathname: '/transfer/new', params: { from: broker.id } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:185](../../apps/mobile/src/app/investments.tsx#L185) Button | "Ajustar efectivo del broker" | onPress={() =&gt; router.push('/accounts/${broker.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:217](../../apps/mobile/src/app/investments.tsx#L217) Pressable | {'${asset.symbol}, ${formatQuantity(position.quantity)} acciones. Ver detalle'} | onPress={() =&gt; router.push('/asset/${asset.symbol}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:292](../../apps/mobile/src/app/investments.tsx#L292) Sheet | {'${label} · ${asset?.symbol ?? 'Cuenta'}'} | onClose={close} | visible={!confirm} | NOT RUN |
| [apps/mobile/src/app/investments.tsx:303](../../apps/mobile/src/app/investments.tsx#L303) Button | "Corregir operación" | onPress={correct} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:304](../../apps/mobile/src/app/investments.tsx#L304) Button | "Eliminar operación" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/investments.tsx:306](../../apps/mobile/src/app/investments.tsx#L306) ConfirmSheet | "¿Eliminar operación?" | onClose={() =&gt; setConfirm(false)}; onConfirm={() =&gt; void remove()} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/logs.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/logs.tsx:111](../../apps/mobile/src/app/logs.tsx#L111) Button | {copied === 'errors' ? 'Copiado al portapapeles' : 'Copiar errores recientes'} | onPress={() =&gt; void copyErrors()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/logs.tsx:115](../../apps/mobile/src/app/logs.tsx#L115) Input | "Buscar en los registros" | onChangeText={setText} | value={text} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:118](../../apps/mobile/src/app/logs.tsx#L118) Chip | "Todas" | onPress={() =&gt; (setCategory(null), setExtra([]))} | selected={category === null} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:120](../../apps/mobile/src/app/logs.tsx#L120) Chip | {CATEGORY_LABELS[c]} | onPress={() =&gt; (setCategory(c), setExtra([]))} | selected={category === c} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:124](../../apps/mobile/src/app/logs.tsx#L124) Chip | "Todo" | onPress={() =&gt; (setSeverity(null), setExtra([]))} | selected={severity === null} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:125](../../apps/mobile/src/app/logs.tsx#L125) Chip | "Avisos y errores" | onPress={() =&gt; (setSeverity('WARN'), setExtra([]))} | selected={severity === 'WARN'} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:126](../../apps/mobile/src/app/logs.tsx#L126) Chip | "Solo errores" | onPress={() =&gt; (setSeverity('ERROR'), setExtra([]))} | selected={severity === 'ERROR'} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:134](../../apps/mobile/src/app/logs.tsx#L134) ListItem | {l.message} | onPress={() =&gt; setOpen(l)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/logs.tsx:143](../../apps/mobile/src/app/logs.tsx#L143) Button | "Ver más" | onPress={() =&gt; void more()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/logs.tsx:162](../../apps/mobile/src/app/logs.tsx#L162) Button | "Simular limpieza" | onPress={() =&gt; void maintenance(true)} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:163](../../apps/mobile/src/app/logs.tsx#L163) Button | "Ejecutar limpieza ahora" | onPress={() =&gt; setConfirm(true)} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:176](../../apps/mobile/src/app/logs.tsx#L176) Sheet | {open ? '${SEVERITY_LABEL[open.severity]} · ${CATEGORY_LABELS[open.category]}' : undefined} | onClose={() =&gt; setOpen(null)} | visible={open !== null} | NOT RUN |
| [apps/mobile/src/app/logs.tsx:184](../../apps/mobile/src/app/logs.tsx#L184) Button | {copied === 'record' ? 'Copiado al portapapeles' : 'Copiar este registro'} | onPress={() =&gt; void Clipboard.setStringAsync(digest([open])).then(() =&gt; flashCopied('record'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/logs.tsx:188](../../apps/mobile/src/app/logs.tsx#L188) ConfirmSheet | "¿Ejecutar la limpieza?" | onClose={() =&gt; setConfirm(false)}; onConfirm={() =&gt; { setConfirm(false); void maintenance(false); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/notifications.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/notifications.tsx:74](../../apps/mobile/src/app/notifications.tsx#L74) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setSelected(selected ? null : new Set())} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:92](../../apps/mobile/src/app/notifications.tsx#L92) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setSelected(allShownPicked ? new Set() : new Set(shown.map((n) =&gt; n.id)))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:97](../../apps/mobile/src/app/notifications.tsx#L97) Button | "Leídas" | onPress={() =&gt; void markSelected(true)} | disabled={picked === 0} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:98](../../apps/mobile/src/app/notifications.tsx#L98) Button | "No leídas" | onPress={() =&gt; void markSelected(false)} | disabled={picked === 0} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:99](../../apps/mobile/src/app/notifications.tsx#L99) Button | "Eliminar" | onPress={() =&gt; setConfirm('selected')} | disabled={picked === 0} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:108](../../apps/mobile/src/app/notifications.tsx#L108) Button | "Marcar todas como leídas" | onPress={() =&gt; void markAll()} | disabled={data.unread === 0} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:109](../../apps/mobile/src/app/notifications.tsx#L109) Button | "Borrar leídas" | onPress={() =&gt; setConfirm('read')} | disabled={readCount === 0} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:113](../../apps/mobile/src/app/notifications.tsx#L113) Chip | "Todas" | onPress={() =&gt; setOnlyUnread(false)} | selected={!onlyUnread} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:114](../../apps/mobile/src/app/notifications.tsx#L114) Chip | {'No leídas${data.unread &gt; 0 ? ' (${data.unread})' : ''}'} | onPress={() =&gt; setOnlyUnread(true)} | selected={onlyUnread} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:117](../../apps/mobile/src/app/notifications.tsx#L117) Chip | {k.label} | onPress={() =&gt; setKind(k.value)} | selected={kind === k.value} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:119](../../apps/mobile/src/app/notifications.tsx#L119) SavedFiltersBar | (sin etiqueta propia; texto/hijos o consumidor) | onApply={(f) =&gt; (f.id === activeSaved?.id ? (setOnlyUnread(false), setKind('all')) : (setOnlyUnread(!!f.value.onlyUnread), setKind(f.value.kind ?? 'all')))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:139](../../apps/mobile/src/app/notifications.tsx#L139) NotificationRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; { if (!selected) return void openNotification(session, n); const next = new Set(selected); if (next.has(n.id)) next.delete(n.id); else next.add(n.id); setSelected(next); }} | selected={selected ? selected.has(n.id) : undefined} | NOT RUN |
| [apps/mobile/src/app/notifications.tsx:161](../../apps/mobile/src/app/notifications.tsx#L161) ConfirmSheet | {confirm === 'read' ? '¿Borrar las leídas?' : picked === 1 ? '¿Eliminar 1 notificación?' : '¿Eliminar ${picked} notificaciones?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; void removeNow()} | visible={confirm !== null} | NOT RUN |

### apps/mobile/src/app/onboarding.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/onboarding.tsx:197](../../apps/mobile/src/app/onboarding.tsx#L197) Button | "Recuperar y guardar en mi cuenta" | onPress={() =&gt; void recoverLegacy()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:198](../../apps/mobile/src/app/onboarding.tsx#L198) Button | "No, empezar sin ellos" | onPress={() =&gt; void restoreServer()} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:224](../../apps/mobile/src/app/onboarding.tsx#L224) Button | "Reintentar descargar mis datos" | onPress={() =&gt; { setError(null); setOffline(false); setUnverified(false); setPhase('checking'); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:225](../../apps/mobile/src/app/onboarding.tsx#L225) Button | "Empezar de cero de todos modos" | onPress={() =&gt; setStep(1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:228](../../apps/mobile/src/app/onboarding.tsx#L228) Button | "Continuar" | onPress={() =&gt; setStep(1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:230](../../apps/mobile/src/app/onboarding.tsx#L230) Button | "Restaurar desde un backup" | onPress={() =&gt; void restoreFromBackup()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:232](../../apps/mobile/src/app/onboarding.tsx#L232) Button | {'No soy ${session.account.name} · Cerrar sesión'} | onPress={() =&gt; void forgetDevice().then(() =&gt; window.location.replace('/login/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:242](../../apps/mobile/src/app/onboarding.tsx#L242) Input | "Tu nombre" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:247](../../apps/mobile/src/app/onboarding.tsx#L247) Chip | {c} | onPress={() =&gt; setCurrency(c)} | selected={currency === c} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:252](../../apps/mobile/src/app/onboarding.tsx#L252) Input | "Ej. Cuenta de Ahorros" | onChangeText={setAccountName} | value={accountName} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:255](../../apps/mobile/src/app/onboarding.tsx#L255) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setBalance} | value={balance} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:258](../../apps/mobile/src/app/onboarding.tsx#L258) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setCash} | value={cash} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:266](../../apps/mobile/src/app/onboarding.tsx#L266) Toggle | {'Iniciar sesión con ${lockLabel}'} | onValueChange={setLock} | value={lockOn} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:270](../../apps/mobile/src/app/onboarding.tsx#L270) Button | "Empezar" | onPress={() =&gt; void start(true)} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/onboarding.tsx:271](../../apps/mobile/src/app/onboarding.tsx#L271) Button | "Configurar después" | onPress={() =&gt; void start(false)} | disabled={busy} | NOT RUN |

### apps/mobile/src/app/promo-codes.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/promo-codes.tsx:34](../../apps/mobile/src/app/promo-codes.tsx#L34) Button | "Crear código" | onPress={() =&gt; setCreating(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:57](../../apps/mobile/src/app/promo-codes.tsx#L57) Button | "Desactivar" | onPress={() =&gt; setDisabling(c)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:66](../../apps/mobile/src/app/promo-codes.tsx#L66) CreateSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setCreating(false)}; onDone={(promo) =&gt; { setCreating(false); setCreated(promo); setVersion((v) =&gt; v + 1); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:75](../../apps/mobile/src/app/promo-codes.tsx#L75) Sheet | "Código creado" | onClose={() =&gt; setCreated(null)} | visible={created !== null} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:82](../../apps/mobile/src/app/promo-codes.tsx#L82) ConfirmSheet | {'¿Desactivar ${disabling?.code ?? ''}?'} | onClose={() =&gt; setDisabling(null)}; onConfirm={() =&gt; { const code = disabling!.code; setDisabling(null); void authCall('/promo-codes/${code}', { method: 'DELETE' }) .then(() =&gt; (setVersion((v) =&gt; v + 1), toast({ message: 'Código desactivado… [ver fuente] | visible={disabling !== null} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:134](../../apps/mobile/src/app/promo-codes.tsx#L134) Sheet | "Crear código" | onClose={onClose} | visible=true | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:138](../../apps/mobile/src/app/promo-codes.tsx#L138) Chip | {d === 365 ? '1 año' : '${d} días'} | onPress={() =&gt; setDays(String(d))} | selected={days === String(d)} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:141](../../apps/mobile/src/app/promo-codes.tsx#L141) Input | "Días de Siena+" | onChangeText={setDays} | value={days} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:144](../../apps/mobile/src/app/promo-codes.tsx#L144) Input | "Usos máximos" | onChangeText={setMaxUses} | value={maxUses} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:147](../../apps/mobile/src/app/promo-codes.tsx#L147) Input | "Vence" | onChangeText={setExpiresOn} | value={expiresOn} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:150](../../apps/mobile/src/app/promo-codes.tsx#L150) Input | "Código propio" | onChangeText={(t) =&gt; setCode(t.toUpperCase())} | value={code} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:153](../../apps/mobile/src/app/promo-codes.tsx#L153) Input | "Nota" | onChangeText={setNote} | value={note} | NOT RUN |
| [apps/mobile/src/app/promo-codes.tsx:156](../../apps/mobile/src/app/promo-codes.tsx#L156) Button | "Crear código" | onPress={() =&gt; void create()} | disabled={!daysOk \|\| !usesOk \|\| !dateOk \|\| !codeOk \|\| busy}; busy={busy} | NOT RUN |

### apps/mobile/src/app/quick.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/quick.tsx:123](../../apps/mobile/src/app/quick.tsx#L123) Button | {flows.length &gt; 1 ? 'Registrar ${flows.length} movimientos' : 'Registrar'} | onPress={saveAll} | disabled={!ready}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/quick.tsx:125](../../apps/mobile/src/app/quick.tsx#L125) Input | "Escribe tu movimiento" | onChangeText={setText} | value={text} | NOT RUN |
| [apps/mobile/src/app/quick.tsx:131](../../apps/mobile/src/app/quick.tsx#L131) Button | "Interpretar con IA · en pausa" | onPress={() =&gt; undefined} | disabled=true | NOT RUN |
| [apps/mobile/src/app/quick.tsx:135](../../apps/mobile/src/app/quick.tsx#L135) Button | "Interpretar con IA" | onPress={() =&gt; void interpretWithAi()} | busy={aiBusy} | NOT RUN |
| [apps/mobile/src/app/quick.tsx:143](../../apps/mobile/src/app/quick.tsx#L143) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setText(ex)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/quick.tsx:165](../../apps/mobile/src/app/quick.tsx#L165) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; setOverrides((o) =&gt; ({ ...o, [i]: id }))} | value={null} | NOT RUN |
| [apps/mobile/src/app/quick.tsx:181](../../apps/mobile/src/app/quick.tsx#L181) Button | "Revisar y confirmar" | onPress={() =&gt; router.push({ pathname: e.operation === 'BUY' ? '/investment/buy' : '/investment/sell', params: { symbol: e.symbol, quantity: e.quantity ?? '', price: e.unitPrice ?? '', amount: e.amountToInvest ?? '' }, } as never) } | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/quick.tsx:196](../../apps/mobile/src/app/quick.tsx#L196) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={defaultAccount} | NOT RUN |

### apps/mobile/src/app/receipt.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/receipt.tsx:40](../../apps/mobile/src/app/receipt.tsx#L40) AiPausedCard | (sin etiqueta propia; texto/hijos o consumidor) | onBack={() =&gt; (router.canGoBack() ? router.back() : router.replace('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/receipt.tsx:50](../../apps/mobile/src/app/receipt.tsx#L50) Button | "Ir a Servidor Siena" | onPress={() =&gt; router.replace('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/receipt.tsx:107](../../apps/mobile/src/app/receipt.tsx#L107) Button | "Tomar foto" | onPress={() =&gt; void pick('camera')} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/receipt.tsx:108](../../apps/mobile/src/app/receipt.tsx#L108) Button | "Elegir de fotos" | onPress={() =&gt; void pick('library')} | disabled={busy} | NOT RUN |
| [apps/mobile/src/app/receipt.tsx:134](../../apps/mobile/src/app/receipt.tsx#L134) Button | "Revisar y guardar" | onPress={review} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/recurring/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/recurring/index.tsx:44](../../apps/mobile/src/app/recurring/index.tsx#L44) Button | "Nuevo" | onPress={() =&gt; router.push('/recurring/new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/recurring/index.tsx:46](../../apps/mobile/src/app/recurring/index.tsx#L46) EmptyState | "Sin recurrentes" | action={{ label: 'Crear recurrente', onPress: () =&gt; router.push('/recurring/new') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/recurring/index.tsx:63](../../apps/mobile/src/app/recurring/index.tsx#L63) Pressable | {'Registrar ${o.rule.name}'} | onPress={() =&gt; void register(o.rule.id, o.date)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/recurring/index.tsx:84](../../apps/mobile/src/app/recurring/index.tsx#L84) ListItem | {s.rule.name} | onPress={() =&gt; router.push('/recurring/${s.rule.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/recurring/index.tsx:107](../../apps/mobile/src/app/recurring/index.tsx#L107) ListItem | {r.name} | onPress={() =&gt; router.push('/recurring/${r.id}')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/review/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/review/[id].tsx:72](../../apps/mobile/src/app/review/[id].tsx#L72) Button | "Editar" | onPress={() =&gt; router.push({ pathname: '/transaction/[id]', params: { id: tx.id, edit: '1' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/review/[id].tsx:73](../../apps/mobile/src/app/review/[id].tsx#L73) Button | {reviewed ? 'Guardar' : 'Confirmar'} | onPress={() =&gt; void confirm()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/review/[id].tsx:87](../../apps/mobile/src/app/review/[id].tsx#L87) Input | "¿Dónde compraste?" | onChangeText={setMerchant} | value={merchant} | NOT RUN |
| [apps/mobile/src/app/review/[id].tsx:90](../../apps/mobile/src/app/review/[id].tsx#L90) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setCategory} | value={categoryId} | NOT RUN |
| [apps/mobile/src/app/review/[id].tsx:106](../../apps/mobile/src/app/review/[id].tsx#L106) Button | "Quitar" | onPress={() =&gt; void session.services.imports.clearLocation(session.ctx, tx.id).then(() =&gt; { toast({ message: 'Ubicación eliminada' }); session.refresh(); }) } | Sin guard propio | NOT RUN |

### apps/mobile/src/app/rules.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/rules.tsx:63](../../apps/mobile/src/app/rules.tsx#L63) EmptyState | "Sin reglas" | action={{ label: 'Crear regla', onPress: () =&gt; open('new') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/rules.tsx:71](../../apps/mobile/src/app/rules.tsx#L71) ListItem | {r.normalizedMerchant} | onPress={() =&gt; open(r)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/rules.tsx:75](../../apps/mobile/src/app/rules.tsx#L75) Button | "Nueva regla" | onPress={() =&gt; open('new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/rules.tsx:79](../../apps/mobile/src/app/rules.tsx#L79) Sheet | {editing === 'new' ? 'Nueva regla' : 'Editar regla'} | onClose={() =&gt; setEditing(null)} | visible={editing !== null} | NOT RUN |
| [apps/mobile/src/app/rules.tsx:81](../../apps/mobile/src/app/rules.tsx#L81) Input | "Comercio" | onChangeText={setMerchant} | value={merchant} | NOT RUN |
| [apps/mobile/src/app/rules.tsx:84](../../apps/mobile/src/app/rules.tsx#L84) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setCategoryId} | value={categoryId} | NOT RUN |
| [apps/mobile/src/app/rules.tsx:91](../../apps/mobile/src/app/rules.tsx#L91) Toggle | "Aplicar a gastos anteriores" | onValueChange={setApplyToExisting} | value={applyToExisting} | NOT RUN |
| [apps/mobile/src/app/rules.tsx:94](../../apps/mobile/src/app/rules.tsx#L94) Button | "Guardar" | onPress={save} | disabled={!merchant.trim() \|\| !categoryId}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/rules.tsx:95](../../apps/mobile/src/app/rules.tsx#L95) Button | "Eliminar regla" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/rules.tsx:97](../../apps/mobile/src/app/rules.tsx#L97) ConfirmSheet | "¿Eliminar regla?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); try { if (editing && editing !== 'new') await session.services.imports.deleteMerchantRule(session.ctx, editing.id); setEditing(null); session.refresh(); } catch … [ver fuente] | visible={confirm} | NOT RUN |

### apps/mobile/src/app/sales.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/sales.tsx:65](../../apps/mobile/src/app/sales.tsx#L65) Button | "Reintentar" | onPress={() =&gt; setVersion((v) =&gt; v + 1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sales.tsx:109](../../apps/mobile/src/app/sales.tsx#L109) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={RANGES}; onChange={setRange} | value={range} | NOT RUN |
| [apps/mobile/src/app/sales.tsx:303](../../apps/mobile/src/app/sales.tsx#L303) Button | "Actualizar" | onPress={() =&gt; setVersion((v) =&gt; v + 1)} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/server.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/server.tsx:99](../../apps/mobile/src/app/server.tsx#L99) Toggle | "Actualizar precios automáticamente" | onValueChange={(v) =&gt; (setAuto(v), setMarketAuto(v))} | value={auto} | NOT RUN |
| [apps/mobile/src/app/server.tsx:106](../../apps/mobile/src/app/server.tsx#L106) Button | "Actualizar ahora" | onPress={() =&gt; void refresh.run()} | busy={refresh.busy} | NOT RUN |
| [apps/mobile/src/app/server.tsx:113](../../apps/mobile/src/app/server.tsx#L113) Card | "Abrir sincronización" | onPress={() =&gt; router.push('/sync')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/server.tsx:117](../../apps/mobile/src/app/server.tsx#L117) Button | "Desconectar este teléfono" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/server.tsx:125](../../apps/mobile/src/app/server.tsx#L125) Input | "Dirección del servidor" | onChangeText={setInput} | value={input} | NOT RUN |
| [apps/mobile/src/app/server.tsx:128](../../apps/mobile/src/app/server.tsx#L128) Input | "Correo" | onChangeText={setEmail} | value={email} | NOT RUN |
| [apps/mobile/src/app/server.tsx:131](../../apps/mobile/src/app/server.tsx#L131) PasswordInput | "Contraseña" | onChangeText={setPassword}; onSubmitEditing={() =&gt; void signIn()} | value={password} | NOT RUN |
| [apps/mobile/src/app/server.tsx:135](../../apps/mobile/src/app/server.tsx#L135) Input | "Código de verificación" | onChangeText={setOtp} | value={otp} | NOT RUN |
| [apps/mobile/src/app/server.tsx:139](../../apps/mobile/src/app/server.tsx#L139) Button | "Iniciar sesión" | onPress={() =&gt; void signIn()} | disabled={!input \|\| !email \|\| !password \|\| (needsCode && !otp)}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/server.tsx:144](../../apps/mobile/src/app/server.tsx#L144) Input | "Código de emparejamiento" | onChangeText={setCode} | value={code} | NOT RUN |
| [apps/mobile/src/app/server.tsx:146](../../apps/mobile/src/app/server.tsx#L146) Button | "Conectar con código" | onPress={() =&gt; void connect()} | disabled={!input \|\| !code}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/server.tsx:149](../../apps/mobile/src/app/server.tsx#L149) Button | "Usar código de emparejamiento" | onPress={() =&gt; setLegacy(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/server.tsx:153](../../apps/mobile/src/app/server.tsx#L153) ConfirmSheet | "¿Desconectar este teléfono?" | onClose={() =&gt; setConfirm(false)}; onConfirm={() =&gt; { setConfirm(false); void forgetDevice().then(() =&gt; setVersion((v) =&gt; v + 1)); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/sessions.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/sessions.tsx:30](../../apps/mobile/src/app/sessions.tsx#L30) Button | "Ir a Servidor Siena" | onPress={() =&gt; router.replace('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sessions.tsx:61](../../apps/mobile/src/app/sessions.tsx#L61) Button | "Cerrar" | onPress={() =&gt; setConfirm(s)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sessions.tsx:68](../../apps/mobile/src/app/sessions.tsx#L68) Button | "Cerrar sesión en este navegador" | onPress={() =&gt; setConfirm('logout')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sessions.tsx:72](../../apps/mobile/src/app/sessions.tsx#L72) Button | "Renovar credencial de este teléfono" | onPress={() =&gt; void rotate()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/sessions.tsx:76](../../apps/mobile/src/app/sessions.tsx#L76) ConfirmSheet | {confirm === 'logout' ? '¿Cerrar sesión?' : '¿Cerrar ${confirm?.name ?? ''}?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={async () =&gt; { const c = confirm; setConfirm(null); try { if (c === 'logout') { await forgetDevice(); window.location.replace('/login/'); } else if (c) { await closeSession(c.id); setVersion((v) =… [ver fuente] | visible={confirm !== null} | NOT RUN |

### apps/mobile/src/app/settings.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/settings.tsx:53](../../apps/mobile/src/app/settings.tsx#L53) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'system', label: 'Sistema' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]}; onChange={(v) =&gt; session.setPref('theme', v)} | value={session.prefs.theme} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:59](../../apps/mobile/src/app/settings.tsx#L59) ListItem | "Menú +" | onPress={() =&gt; router.push('/add-menu-settings')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:63](../../apps/mobile/src/app/settings.tsx#L63) ListItem | {session.account ? session.account.name : 'Mi cuenta'} | onPress={() =&gt; router.push(session.account ? '/account' : '/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:74](../../apps/mobile/src/app/settings.tsx#L74) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'normal', label: 'Normal' }, { value: 'amounts', label: 'Ocultar montos' }, { value: 'full', label: 'Completa' }]}; onChange={(v) =&gt; session.setPref('privacy', v)} | value={session.prefs.privacy} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:85](../../apps/mobile/src/app/settings.tsx#L85) ListItem | "Entrar con Face ID, huella o Windows Hello" | onPress={session.account ? () =&gt; router.push('/account') : undefined} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:98](../../apps/mobile/src/app/settings.tsx#L98) Toggle | "Bloqueo biométrico" | onValueChange={async (v) =&gt; { if (v && !(await authenticate()).ok) return; session.setPref('lockEnabled', v); }} | disabled={!bio}; value={session.prefs.lockEnabled} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:117](../../apps/mobile/src/app/settings.tsx#L117) Toggle | "Notificaciones discretas" | onValueChange={(v) =&gt; (setDiscreet(v), void setPushDiscreet(v).catch(() =&gt; undefined))} | value={discreet} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:126](../../apps/mobile/src/app/settings.tsx#L126) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: '0', label: 'Siempre' }, { value: '1', label: '1 min' }, { value: '5', label: '5 min' }, { value: '15', label: '15 min' }, { value: 'launch', label: 'Al abrir' }]}; onChange={(v) =&gt; session.setPref('lockTimeout', v)} | value={session.prefs.lockTimeout} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:141](../../apps/mobile/src/app/settings.tsx#L141) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setReserve} | value={reserve} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:143](../../apps/mobile/src/app/settings.tsx#L143) Button | "Guardar reserva" | onPress={() =&gt; void update(() =&gt; session.services.settings.updateSettings(session.ctx, { protectedReserve: reserve \|\| '0' }), 'Reserva actualizada')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:145](../../apps/mobile/src/app/settings.tsx#L145) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; void update(() =&gt; session.services.settings.updateSettings(session.ctx, { defaultAccountId: id }), 'Cuenta predeterminada actualizada')} | value={data.settings.defaultAccountId} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:152](../../apps/mobile/src/app/settings.tsx#L152) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; void update(() =&gt; session.services.settings.updateSettings(session.ctx, { quickAccounts: { expenseAccountId: id } }), 'Cuenta del gasto rápido actualizada')} | value={data.settings.quickAccounts.expenseAccountId} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:159](../../apps/mobile/src/app/settings.tsx#L159) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; void update(() =&gt; session.services.settings.updateSettings(session.ctx, { quickAccounts: { incomeAccountId: id } }), 'Cuenta del ingreso rápido actualizada')} | value={data.settings.quickAccounts.incomeAccountId} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:181](../../apps/mobile/src/app/settings.tsx#L181) Chip | {c} | onPress={() =&gt; setRateCurrency(c)} | selected={rateCurrency === c} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:185](../../apps/mobile/src/app/settings.tsx#L185) Input | "18.20" | onChangeText={(t) =&gt; setRate(t.replace(/[^0-9.]/g, ''))} | value={rate} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:187](../../apps/mobile/src/app/settings.tsx#L187) Button | "Agregar tipo de cambio" | onPress={() =&gt; void update(async () =&gt; { await session.services.settings.addRate(session.ctx, { currency: rateCurrency, rate }); setRate(''); }, 'Tipo de cambio guardado')} | disabled={!rate} | NOT RUN |
| [apps/mobile/src/app/settings.tsx:204](../../apps/mobile/src/app/settings.tsx#L204) ListItem | "Copia de seguridad" | onPress={() =&gt; router.push('/backup')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:205](../../apps/mobile/src/app/settings.tsx#L205) ListItem | "Servidor Siena" | onPress={() =&gt; router.push('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:206](../../apps/mobile/src/app/settings.tsx#L206) ListItem | "Sincronización" | onPress={() =&gt; router.push('/sync')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:207](../../apps/mobile/src/app/settings.tsx#L207) ListItem | "Espacios" | onPress={() =&gt; router.push('/spaces')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:208](../../apps/mobile/src/app/settings.tsx#L208) ListItem | "Sesiones activas" | onPress={() =&gt; router.push('/sessions')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:209](../../apps/mobile/src/app/settings.tsx#L209) ListItem | "Eliminar mis datos" | onPress={() =&gt; router.push('/erase')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/settings.tsx:210](../../apps/mobile/src/app/settings.tsx#L210) ListItem | "Integraciones" | onPress={() =&gt; router.push('/integrations')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/siena-plus.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/siena-plus.tsx:125](../../apps/mobile/src/app/siena-plus.tsx#L125) PurchaseOptions | (sin etiqueta propia; texto/hijos o consumidor) | onPay={(choice) =&gt; void pay(choice)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:128](../../apps/mobile/src/app/siena-plus.tsx#L128) PurchaseOptions | (sin etiqueta propia; texto/hijos o consumidor) | onPay={() =&gt; undefined} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:134](../../apps/mobile/src/app/siena-plus.tsx#L134) Button | {billing.paying ? 'Administrar suscripción' : 'Ver mis pagos y facturas'} | onPress={() =&gt; void manage()} | disabled={paying !== null}; busy={paying === 'portal'} | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:135](../../apps/mobile/src/app/siena-plus.tsx#L135) Button | "Tengo un código promocional" | onPress={() =&gt; setRedeeming(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:142](../../apps/mobile/src/app/siena-plus.tsx#L142) RedeemSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setRedeeming(false)}; onDone={(until) =&gt; { setRedeeming(false); setVersion((v) =&gt; v + 1); void refreshAiStatus(true); toast({ message: until ? '¡Listo! Tienes Siena+ hasta el ${formatShortDate(until)}' : '¡Listo! Tienes Siena… [ver fuente] | visible={redeeming} | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:174](../../apps/mobile/src/app/siena-plus.tsx#L174) Sheet | "Código promocional" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:177](../../apps/mobile/src/app/siena-plus.tsx#L177) Input | "Código promocional" | onChangeText={(t) =&gt; setCode(t.toUpperCase())} | value={code} | NOT RUN |
| [apps/mobile/src/app/siena-plus.tsx:180](../../apps/mobile/src/app/siena-plus.tsx#L180) Button | "Canjear" | onPress={() =&gt; void redeem()} | disabled={code.trim().length &lt; 4 \|\| busy}; busy={busy} | NOT RUN |

### apps/mobile/src/app/spaces/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/spaces/[id].tsx:65](../../apps/mobile/src/app/spaces/[id].tsx#L65) Button | "Abrir este espacio" | onPress={() =&gt; void session.switchWorkspace(w.id).then(() =&gt; router.dismissTo('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:77](../../apps/mobile/src/app/spaces/[id].tsx#L77) Button | "Quitar" | onPress={() =&gt; setConfirm({ kind: 'remove', member: m })} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:81](../../apps/mobile/src/app/spaces/[id].tsx#L81) Button | {m.role === 'VIEWER' ? 'Permitir editar' : 'Hacer solo lectura'} | onPress={() =&gt; void setMemberRole(w.id, m.deviceId, m.role === 'VIEWER' ? 'EDITOR' : 'VIEWER').then(() =&gt; setVersion((v) =&gt; v + 1), (e: unknown) =&gt; setError(errorMessage(e)))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:96](../../apps/mobile/src/app/spaces/[id].tsx#L96) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'EDITOR', label: 'Puede editar' }, { value: 'VIEWER', label: 'Solo ver' }]}; onChange={setInviteRole} | value={inviteRole} | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:97](../../apps/mobile/src/app/spaces/[id].tsx#L97) Button | "Crear invitación" | onPress={() =&gt; void makeInvite()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:109](../../apps/mobile/src/app/spaces/[id].tsx#L109) Button | "Salir del espacio" | onPress={() =&gt; setConfirm({ kind: 'leave' })} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/[id].tsx:111](../../apps/mobile/src/app/spaces/[id].tsx#L111) ConfirmSheet | {confirm?.kind === 'remove' ? '¿Quitar a ${confirm.member.name}?' : '¿Salir del espacio?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={async () =&gt; { const c = confirm; setConfirm(null); try { if (c?.kind === 'remove') { await removeMember(w.id, c.member.deviceId); setVersion((v) =&gt; v + 1); } else if (c?.kind === 'leave') { await… [ver fuente] | visible={confirm !== null} | NOT RUN |

### apps/mobile/src/app/spaces/index.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/spaces/index.tsx:33](../../apps/mobile/src/app/spaces/index.tsx#L33) ListItem | {w.name} | onPress={() =&gt; void open(w.id)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/index.tsx:37](../../apps/mobile/src/app/spaces/index.tsx#L37) Button | "Detalles" | onPress={() =&gt; router.push('/spaces/${w.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/index.tsx:43](../../apps/mobile/src/app/spaces/index.tsx#L43) Button | "Crear espacio compartido" | onPress={() =&gt; router.push('/spaces/new')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/index.tsx:44](../../apps/mobile/src/app/spaces/index.tsx#L44) Button | "Unirme con una invitación" | onPress={() =&gt; router.push('/spaces/join')} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/spaces/join.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/spaces/join.tsx:41](../../apps/mobile/src/app/spaces/join.tsx#L41) Button | "Unirme" | onPress={() =&gt; void join()} | disabled={!text.trim() \|\| !name.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/spaces/join.tsx:43](../../apps/mobile/src/app/spaces/join.tsx#L43) QrScanner | (sin etiqueta propia; texto/hijos o consumidor) | onScan={(data) =&gt; { setText(data); setScanning(false); }}; onCancel={() =&gt; setScanning(false)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/join.tsx:52](../../apps/mobile/src/app/spaces/join.tsx#L52) Button | "Escanear código QR" | onPress={() =&gt; setScanning(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/spaces/join.tsx:55](../../apps/mobile/src/app/spaces/join.tsx#L55) Input | "Invitación" | onChangeText={setText} | value={text} | NOT RUN |
| [apps/mobile/src/app/spaces/join.tsx:64](../../apps/mobile/src/app/spaces/join.tsx#L64) Input | "Tu nombre en el espacio" | onChangeText={setName} | value={name} | NOT RUN |

### apps/mobile/src/app/spaces/new.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/spaces/new.tsx:32](../../apps/mobile/src/app/spaces/new.tsx#L32) Button | "Crear espacio" | onPress={() =&gt; void create()} | disabled={!name.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/spaces/new.tsx:34](../../apps/mobile/src/app/spaces/new.tsx#L34) Input | "Nombre del espacio" | onChangeText={setName} | value={name} | NOT RUN |

### apps/mobile/src/app/stats.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/stats.tsx:42](../../apps/mobile/src/app/stats.tsx#L42) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'quarter', label: 'Trimestre' }, { value: 'year', label: 'Año' }]}; onChange={(v) =&gt; (setPeriod(v), setOffset(0))} | value={period} | NOT RUN |
| [apps/mobile/src/app/stats.tsx:49](../../apps/mobile/src/app/stats.tsx#L49) Chip | "‹ Anterior" | onPress={() =&gt; setOffset((o) =&gt; o - 1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/stats.tsx:51](../../apps/mobile/src/app/stats.tsx#L51) Chip | "Siguiente ›" | onPress={() =&gt; setOffset((o) =&gt; Math.min(0, o + 1))} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/stock/[symbol].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/stock/[symbol].tsx:75](../../apps/mobile/src/app/stock/[symbol].tsx#L75) Button | "Comprar" | onPress={() =&gt; router.push({ pathname: '/investment/buy', params: { symbol } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:76](../../apps/mobile/src/app/stock/[symbol].tsx#L76) Button | "Vender" | onPress={() =&gt; router.push({ pathname: '/investment/sell', params: { symbol } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:82](../../apps/mobile/src/app/stock/[symbol].tsx#L82) QuantityInput | "Precio de compra" | onChange={setBuy} | value={buy} | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:85](../../apps/mobile/src/app/stock/[symbol].tsx#L85) QuantityInput | "Precio de venta" | onChange={setSell} | value={sell} | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:88](../../apps/mobile/src/app/stock/[symbol].tsx#L88) Input | "Nota" | onChangeText={setNote} | value={note} | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:91](../../apps/mobile/src/app/stock/[symbol].tsx#L91) Button | {item ? 'Guardar objetivos' : 'Agregar a monitorear'} | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/app/stock/[symbol].tsx:92](../../apps/mobile/src/app/stock/[symbol].tsx#L92) Button | "Quitar de mi lista" | onPress={() =&gt; void remove()} | Sin guard propio | NOT RUN |

### apps/mobile/src/app/sync.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/sync.tsx:54](../../apps/mobile/src/app/sync.tsx#L54) Button | "Ver el espacio" | onPress={() =&gt; router.replace('/spaces/${session.workspace.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sync.tsx:66](../../apps/mobile/src/app/sync.tsx#L66) Button | "Ir a Servidor Siena" | onPress={() =&gt; router.replace('/server')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sync.tsx:123](../../apps/mobile/src/app/sync.tsx#L123) Input | "Frase secreta" | onChangeText={setPass} | value={pass} | NOT RUN |
| [apps/mobile/src/app/sync.tsx:127](../../apps/mobile/src/app/sync.tsx#L127) Input | "Repite la frase" | onChangeText={setPass2} | value={pass2} | NOT RUN |
| [apps/mobile/src/app/sync.tsx:135](../../apps/mobile/src/app/sync.tsx#L135) Button | {joining ? 'Unir y sincronizar' : 'Activar sincronización'} | onPress={() =&gt; void run('setup')} | disabled={pass.length &lt; 10 \|\| (!joining && pass !== pass2)}; busy={busy === 'setup'} | NOT RUN |
| [apps/mobile/src/app/sync.tsx:161](../../apps/mobile/src/app/sync.tsx#L161) Button | "Sincronizar ahora" | onPress={() =&gt; void run('sync')} | busy={busy === 'sync'} | NOT RUN |
| [apps/mobile/src/app/sync.tsx:169](../../apps/mobile/src/app/sync.tsx#L169) ListItem | {'Versión ${v.version} · ${v.deviceName}'} | onPress={() =&gt; void saveVersion(v)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sync.tsx:179](../../apps/mobile/src/app/sync.tsx#L179) Button | "Desactivar en este dispositivo" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/sync.tsx:180](../../apps/mobile/src/app/sync.tsx#L180) ConfirmSheet | "¿Desactivar la sincronización?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); await disableSync(session.ctx.workspaceId); setResult(null); setVersion((v) =&gt; v + 1); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/tags.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/tags.tsx:25](../../apps/mobile/src/app/tags.tsx#L25) EmptyState | "Sin etiquetas" | action={{ label: 'Registrar gasto', onPress: () =&gt; router.push('/expense/new') }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/tags.tsx:31](../../apps/mobile/src/app/tags.tsx#L31) ListItem | {'#${tag.name}'} | onPress={() =&gt; (setEditing(tag), setName(tag.name), setError(null))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/tags.tsx:36](../../apps/mobile/src/app/tags.tsx#L36) Sheet | "Editar etiqueta" | onClose={() =&gt; setEditing(null)} | visible={editing !== null} | NOT RUN |
| [apps/mobile/src/app/tags.tsx:37](../../apps/mobile/src/app/tags.tsx#L37) Input | (sin etiqueta propia; texto/hijos o consumidor) | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/tags.tsx:39](../../apps/mobile/src/app/tags.tsx#L39) Button | "Guardar" | onPress={async () =&gt; { try { await session.services.tags.renameTag(session.ctx, editing!.id, name); setEditing(null); session.refresh(); } catch (e) { setError(errorMessage(e)); } }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/tags.tsx:51](../../apps/mobile/src/app/tags.tsx#L51) Button | "Eliminar etiqueta" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/tags.tsx:53](../../apps/mobile/src/app/tags.tsx#L53) ConfirmSheet | "¿Eliminar etiqueta?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); await session.services.tags.deleteTag(session.ctx, editing!.id); setEditing(null); session.refresh(); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/transaction/[id].tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/transaction/[id].tsx:99](../../apps/mobile/src/app/transaction/[id].tsx#L99) Button | "Editar" | onPress={() =&gt; setEditing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/transaction/[id].tsx:101](../../apps/mobile/src/app/transaction/[id].tsx#L101) Button | "Duplicar" | onPress={() =&gt; router.push({ pathname: tx.type === 'INCOME' ? '/income/new' : '/expense/new', params: { amount: formatMinor(tx.amountMinor, tx.currency), merchant: tx.merchantName ?? '', categoryId: tx.categoryId ?? '', accountId: tx.accoun… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/transaction/[id].tsx:112](../../apps/mobile/src/app/transaction/[id].tsx#L112) Button | "Convertir en recurrente" | onPress={() =&gt; openMakeRecurring(tx)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/transaction/[id].tsx:113](../../apps/mobile/src/app/transaction/[id].tsx#L113) Button | "Ver recurrente" | onPress={() =&gt; router.push('/recurring/${tx.recurringRuleId}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/transaction/[id].tsx:115](../../apps/mobile/src/app/transaction/[id].tsx#L115) Button | "Eliminar" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/transaction/[id].tsx:116](../../apps/mobile/src/app/transaction/[id].tsx#L116) ConfirmSheet | "¿Eliminar movimiento?" | onConfirm={remove}; onClose={() =&gt; setConfirm(false)} | visible={confirm} | NOT RUN |

### apps/mobile/src/app/transfer/new.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/transfer/new.tsx:86](../../apps/mobile/src/app/transfer/new.tsx#L86) Button | "Guardar" | onPress={save} | disabled={!amount \|\| !from \|\| !to \|\| missingReceived}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:87](../../apps/mobile/src/app/transfer/new.tsx#L87) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:89](../../apps/mobile/src/app/transfer/new.tsx#L89) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setFrom} | value={from} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:93](../../apps/mobile/src/app/transfer/new.tsx#L93) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setTo} | value={to} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:106](../../apps/mobile/src/app/transfer/new.tsx#L106) MoneyInput | "Monto recibido" | onChange={setReceived} | value={receivedText} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:110](../../apps/mobile/src/app/transfer/new.tsx#L110) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |
| [apps/mobile/src/app/transfer/new.tsx:113](../../apps/mobile/src/app/transfer/new.tsx#L113) Input | "Opcional" | onChangeText={setNote} | value={note} | NOT RUN |

### apps/mobile/src/app/users.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/users.tsx:121](../../apps/mobile/src/app/users.tsx#L121) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'users', label: 'Usuarios (${data.users.length})' }, { value: 'requests', label: 'Solicitudes${requests.length ? ' (${requests.length})' : ''}' }, { value: 'invites', label: 'Invitaciones${data.invites.length ? ' (${data… [ver fuente] | value={tab} | NOT RUN |
| [apps/mobile/src/app/users.tsx:135](../../apps/mobile/src/app/users.tsx#L135) Chip | {'Todos (${data.users.length})'} | onPress={() =&gt; setFilter('all')} | selected={filter === 'all'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:136](../../apps/mobile/src/app/users.tsx#L136) Chip | {'Siena+ (${plus.length})'} | onPress={() =&gt; setFilter('plus')} | selected={filter === 'plus'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:137](../../apps/mobile/src/app/users.tsx#L137) Chip | {'Activos (${active.length})'} | onPress={() =&gt; setFilter('active')} | selected={filter === 'active'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:138](../../apps/mobile/src/app/users.tsx#L138) Chip | {'Inactivos (${data.users.length - active.length})'} | onPress={() =&gt; setFilter('inactive')} | selected={filter === 'inactive'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:140](../../apps/mobile/src/app/users.tsx#L140) Input | "Buscar usuarios" | onChangeText={setQuery} | value={query} | NOT RUN |
| [apps/mobile/src/app/users.tsx:141](../../apps/mobile/src/app/users.tsx#L141) SavedFiltersBar | (sin etiqueta propia; texto/hijos o consumidor) | onApply={(f) =&gt; (f.id === activeSaved?.id ? (setFilter('all'), setQuery('')) : (setFilter(f.value.filter ?? 'all'), setQuery(f.value.query ?? '')))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:155](../../apps/mobile/src/app/users.tsx#L155) UserRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setSelected(u)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:161](../../apps/mobile/src/app/users.tsx#L161) Button | {'Ver más (${shown.length} de ${matching.length})'} | onPress={() =&gt; setPages((n) =&gt; n + 1)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:165](../../apps/mobile/src/app/users.tsx#L165) Button | "Invitar a alguien" | onPress={() =&gt; setInviting(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:168](../../apps/mobile/src/app/users.tsx#L168) ListItem | "Límites de IA" | onPress={() =&gt; setEditingQuotas(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:185](../../apps/mobile/src/app/users.tsx#L185) Button | {'Aprobar todas (${requests.length})'} | onPress={() =&gt; setConfirmAll(true)} | disabled={deciding !== null}; busy={deciding === 'all'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:194](../../apps/mobile/src/app/users.tsx#L194) Button | "Aprobar" | onPress={() =&gt; void decide(r.id, r.name, 'approve')} | disabled={deciding !== null}; busy={deciding === r.id} | NOT RUN |
| [apps/mobile/src/app/users.tsx:195](../../apps/mobile/src/app/users.tsx#L195) Button | "Rechazar" | onPress={() =&gt; void decide(r.id, r.name, 'reject')} | disabled={deciding !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:215](../../apps/mobile/src/app/users.tsx#L215) Button | "Cancelar" | onPress={() =&gt; void authCall('/users/invites/cancel', { method: 'POST', body: { email: inv.email } }).then(reload)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:221](../../apps/mobile/src/app/users.tsx#L221) Button | "Invitar a alguien" | onPress={() =&gt; setInviting(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:225](../../apps/mobile/src/app/users.tsx#L225) InviteSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setInviting(false)}; onDone={(r, email) =&gt; { setInviting(false); reload(); setLink({ title: 'Invitación para ${email}', url: r.link, emailed: r.emailed }); }} | visible={inviting} | NOT RUN |
| [apps/mobile/src/app/users.tsx:235](../../apps/mobile/src/app/users.tsx#L235) UserSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setSelected(null)}; onChanged={(message) =&gt; { setSelected(null); reload(); if (message) toast({ message }); }}; onLink={(url, emailed) =&gt; { setSelected(null); setLink({ title: 'Restablecer contraseña de ${selected.name}', url… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:251](../../apps/mobile/src/app/users.tsx#L251) QuotasSheet | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setEditingQuotas(false)}; onDone={() =&gt; { setEditingQuotas(false); reload(); toast({ message: 'Límites de IA actualizados' }); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:261](../../apps/mobile/src/app/users.tsx#L261) ConfirmSheet | {'¿Aprobar las ${requests.length} solicitudes?'} | onClose={() =&gt; setConfirmAll(false)}; onConfirm={() =&gt; void approveAll()} | visible={confirmAll} | NOT RUN |
| [apps/mobile/src/app/users.tsx:269](../../apps/mobile/src/app/users.tsx#L269) Sheet | "Invitaciones creadas" | onClose={() =&gt; setBulk(null)} | visible={bulk !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:278](../../apps/mobile/src/app/users.tsx#L278) Sheet | {link?.title ?? ''} | onClose={() =&gt; setLink(null)} | visible={link !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:285](../../apps/mobile/src/app/users.tsx#L285) Button | "Compartir…" | onPress={() =&gt; void Share.share({ message: link?.url ?? '' }).catch(() =&gt; undefined)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:296](../../apps/mobile/src/app/users.tsx#L296) ListItem | {'${u.name}, ${status}. Editar'} | onPress={onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/users.tsx:340](../../apps/mobile/src/app/users.tsx#L340) Sheet | "Invitar a alguien" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/app/users.tsx:342](../../apps/mobile/src/app/users.tsx#L342) Input | "Correo" | onChangeText={setEmail} | value={email} | NOT RUN |
| [apps/mobile/src/app/users.tsx:346](../../apps/mobile/src/app/users.tsx#L346) Chip | "Miembro" | onPress={() =&gt; setRole('MEMBER')} | selected={role === 'MEMBER'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:347](../../apps/mobile/src/app/users.tsx#L347) Chip | "Administrador" | onPress={() =&gt; setRole('ADMIN')} | selected={role === 'ADMIN'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:352](../../apps/mobile/src/app/users.tsx#L352) Button | "Crear invitación" | onPress={() =&gt; void send()} | disabled={!email.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/app/users.tsx:404](../../apps/mobile/src/app/users.tsx#L404) Sheet | {isMe ? '${user.name} (tú)' : user.name} | onClose={onClose} | visible=true | NOT RUN |
| [apps/mobile/src/app/users.tsx:412](../../apps/mobile/src/app/users.tsx#L412) Input | "Nombre del usuario" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/app/users.tsx:415](../../apps/mobile/src/app/users.tsx#L415) Input | "Correo del usuario" | onChangeText={setEmail} | value={email} | NOT RUN |
| [apps/mobile/src/app/users.tsx:420](../../apps/mobile/src/app/users.tsx#L420) Chip | "Miembro" | onPress={() =&gt; setRole('MEMBER')} | selected={role === 'MEMBER'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:421](../../apps/mobile/src/app/users.tsx#L421) Chip | "Administrador" | onPress={() =&gt; setRole('ADMIN')} | selected={role === 'ADMIN'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:427](../../apps/mobile/src/app/users.tsx#L427) Chip | "Gratis" | onPress={() =&gt; setPlan('FREE')} | selected={plan === 'FREE'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:428](../../apps/mobile/src/app/users.tsx#L428) Chip | "Siena+" | onPress={() =&gt; setPlan('PLUS')} | selected={plan === 'PLUS'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:433](../../apps/mobile/src/app/users.tsx#L433) Input | "Siena+ hasta" | onChangeText={setPlanUntil} | value={planUntil} | NOT RUN |
| [apps/mobile/src/app/users.tsx:454](../../apps/mobile/src/app/users.tsx#L454) Toggle | "Puede usar la IA" | onValueChange={(v) =&gt; setAiBlocked(!v)} | value={!aiBlocked} | NOT RUN |
| [apps/mobile/src/app/users.tsx:459](../../apps/mobile/src/app/users.tsx#L459) Input | "Límite de IA propio" | onChangeText={setAiQuota} | value={aiQuota} | NOT RUN |
| [apps/mobile/src/app/users.tsx:463](../../apps/mobile/src/app/users.tsx#L463) Button | "Guardar cambios" | onPress={() =&gt; act('save', () =&gt; authCall('/users/${user.id}', { method: 'PATCH', body: changes }), 'Cambios guardados')} | disabled={!dirty \|\| quotaInvalid \|\| untilInvalid \|\| busy !== null}; busy={busy === 'save'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:468](../../apps/mobile/src/app/users.tsx#L468) Button | "Enlace para restablecer contraseña" | onPress={() =&gt; void authCall&lt;{ link: string; emailed: boolean }&gt;('/users/${user.id}/reset-link', { method: 'POST' }) .then((r) =&gt; onLink(r.link, r.emailed)) .catch((e: unknown) =&gt; setError(errorMessage(e))) } | disabled={user.disabled \|\| busy !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:480](../../apps/mobile/src/app/users.tsx#L480) Button | "Reactivar" | onPress={() =&gt; act('enable', () =&gt; authCall('/users/${user.id}', { method: 'PATCH', body: { disabled: false } }), '${user.name} puede volver a entrar')} | disabled={busy !== null}; busy={busy === 'enable'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:488](../../apps/mobile/src/app/users.tsx#L488) Button | "Inactivar" | onPress={() =&gt; setConfirm('disable')} | disabled={busy !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:490](../../apps/mobile/src/app/users.tsx#L490) Button | "Eliminar" | onPress={() =&gt; setConfirm('delete')} | disabled={busy !== null} | NOT RUN |
| [apps/mobile/src/app/users.tsx:494](../../apps/mobile/src/app/users.tsx#L494) ConfirmSheet | {'¿Inactivar a ${user.name}?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; { setConfirm(null); act('disable', () =&gt; authCall('/users/${user.id}', { method: 'PATCH', body: { disabled: true } }), 'Cuenta inactivada y sesiones cerradas'); }} | visible={confirm === 'disable'} | NOT RUN |
| [apps/mobile/src/app/users.tsx:505](../../apps/mobile/src/app/users.tsx#L505) ConfirmSheet | {'¿Eliminar la cuenta de ${user.name}?'} | onClose={() =&gt; setConfirm(null)}; onConfirm={() =&gt; { setConfirm(null); act('delete', () =&gt; authCall('/users/${user.id}', { method: 'DELETE' }), 'Cuenta eliminada'); }} | visible={confirm === 'delete'} | NOT RUN |

### apps/mobile/src/app/watchlist.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/app/watchlist.tsx:51](../../apps/mobile/src/app/watchlist.tsx#L51) Input | "Símbolo de la acción" | onChangeText={(t) =&gt; setSymbol(t.toUpperCase().replace(/[^A-Z0-9.\-^=]/g, ''))} | value={symbol} | NOT RUN |
| [apps/mobile/src/app/watchlist.tsx:54](../../apps/mobile/src/app/watchlist.tsx#L54) Button | {'${m.symbol} · ${m.name ?? ''}'} | onPress={() =&gt; open(m.symbol)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/watchlist.tsx:56](../../apps/mobile/src/app/watchlist.tsx#L56) Button | {'Abrir ${symbol}'} | onPress={() =&gt; open(symbol)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/watchlist.tsx:66](../../apps/mobile/src/app/watchlist.tsx#L66) WatchRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; open(i.symbol)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/watchlist.tsx:77](../../apps/mobile/src/app/watchlist.tsx#L77) Card | {'${item.symbol}, ${p === null ? 'sin precio' : fmt(p)}'} | onPress={onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/app/watchlist.tsx:98](../../apps/mobile/src/app/watchlist.tsx#L98) Button | {status === 'BUY_ZONE' ? 'Comprar' : 'Vender'} | onPress={() =&gt; router.push({ pathname: status === 'BUY_ZONE' ? '/investment/buy' : '/investment/sell', params: { symbol: item.symbol } } as never)} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/QrScanner.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/QrScanner.tsx:16](../../apps/mobile/src/features/QrScanner.tsx#L16) Button | "Permitir cámara" | onPress={() =&gt; void requestPermission()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/QrScanner.tsx:17](../../apps/mobile/src/features/QrScanner.tsx#L17) Button | "Cancelar" | onPress={onCancel} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/QrScanner.tsx:24](../../apps/mobile/src/features/QrScanner.tsx#L24) CameraView | (sin etiqueta propia; texto/hijos o consumidor) | onBarcodeScanned={(result) =&gt; { if (done.current \|\| !accept(result.data)) return; done.current = true; onScan(result.data); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/QrScanner.tsx:36](../../apps/mobile/src/features/QrScanner.tsx#L36) Button | "Cancelar" | onPress={onCancel} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/ResearchCandidateForm.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/ResearchCandidateForm.tsx:55](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L55) Button | "Añadir candidata sin compra" | onPress={() =&gt; { setMessage(null); setOpen(true); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:56](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L56) Input | "Ticker de candidata" | onChangeText={setSymbol} | value={symbol} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:57](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L57) Input | "Nombre de candidata" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:58](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L58) Input | "Bolsa original de candidata" | onChangeText={setMarket} | value={market} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:60](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L60) Input | "Moneda de candidata" | onChangeText={setCurrency} | value={currency} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:61](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L61) Input | "ISIN de candidata" | onChangeText={setIsin} | value={isin} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:62](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L62) Chip | {type === 'STOCK' ? 'Acción' : 'ETF'} | onPress={() =&gt; { if (!busy) setAssetType(type); }} | selected={assetType === type} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:63](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L63) Button | "Confirmar registro de candidata" | onPress={() =&gt; void register()} | disabled={!symbol.trim() \|\| !market.trim() \|\| !currency.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/ResearchCandidateForm.tsx:64](../../apps/mobile/src/features/ResearchCandidateForm.tsx#L64) Button | "Cancelar registro" | onPress={() =&gt; setOpen(false)} | disabled={busy} | NOT RUN |

### apps/mobile/src/features/account-form.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/account-form.tsx:76](../../apps/mobile/src/features/account-form.tsx#L76) Button | "Guardar" | onPress={save} | disabled={!name.trim()}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:79](../../apps/mobile/src/features/account-form.tsx#L79) Select | "Tipo de cuenta" | onChange={(v) =&gt; { if (!v) return; const t = v as AccountType; setType(t); if (!liquidTouched) setLiquid(isLiquidByDefault(t)); // SOFIPOs and digital savings: start with a tier to fill in. if (t === 'HIGH_YIELD' && tiers.length === 0) setT… [ver fuente] | value={type} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:95](../../apps/mobile/src/features/account-form.tsx#L95) Input | {isCard ? 'American Express' : type === 'BROKERAGE' ? 'Interactive Brokers' : type === 'HIGH_YIELD' ? 'Nu Cajita' : 'BBVA Débito'} | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:101](../../apps/mobile/src/features/account-form.tsx#L101) Chip | {c} | onPress={() =&gt; setCurrency(c)} | selected={currency === c} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:105](../../apps/mobile/src/features/account-form.tsx#L105) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setOpening} | value={opening} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:109](../../apps/mobile/src/features/account-form.tsx#L109) InstitutionPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setInstitution} | value={institution} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:113](../../apps/mobile/src/features/account-form.tsx#L113) Input | "1234" | onChangeText={(t) =&gt; setLast4(t.replace(/\D/g, '').slice(0, 4))} | value={last4} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:119](../../apps/mobile/src/features/account-form.tsx#L119) MoneyInput | "Límite de crédito" | onChange={setLimit} | value={limit} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:123](../../apps/mobile/src/features/account-form.tsx#L123) Input | "Día de corte" | onChangeText={(t) =&gt; setStatementDay(t.replace(/\D/g, '').slice(0, 2))} | value={statementDay} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:126](../../apps/mobile/src/features/account-form.tsx#L126) Input | "Día límite de pago" | onChangeText={(t) =&gt; setDueDay(t.replace(/\D/g, '').slice(0, 2))} | value={dueDay} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:130](../../apps/mobile/src/features/account-form.tsx#L130) MoneyInput | "Pago mínimo" | onChange={setMinPayment} | value={minPayment} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:140](../../apps/mobile/src/features/account-form.tsx#L140) Toggle | "Incluir en Balance disponible" | onValueChange={(v) =&gt; (setLiquid(v), setLiquidTouched(true))} | value={liquid} | NOT RUN |
| [apps/mobile/src/features/account-form.tsx:144](../../apps/mobile/src/features/account-form.tsx#L144) YieldTiersEditor | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setTiers} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/account-sync-agent.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/account-sync-agent.tsx:114](../../apps/mobile/src/features/account-sync-agent.tsx#L114) Sheet | "Guarda tus datos en tu cuenta" | onClose={() =&gt; setAsk(null)} | visible=true | NOT RUN |
| [apps/mobile/src/features/account-sync-agent.tsx:125](../../apps/mobile/src/features/account-sync-agent.tsx#L125) Button | "Guardar en mi cuenta" | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/account-sync-agent.tsx:126](../../apps/mobile/src/features/account-sync-agent.tsx#L126) Button | "Ahora no" | onPress={() =&gt; setAsk(null)} | disabled={busy} | NOT RUN |

### apps/mobile/src/features/account-sync-status.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/account-sync-status.tsx:25](../../apps/mobile/src/features/account-sync-status.tsx#L25) Button | "Sincronizar ahora" | onPress={() =&gt; { if (session.status !== 'ready' \|\| !session.syncCtx \|\| !session.workspace) return; void syncNow({ services: session.services, syncCtx: session.syncCtx, workspace: session.workspace, user: session.user }).then((n) =&gt; n &gt; 0 &&… [ver fuente] | busy={status.state === 'syncing'} | NOT RUN |

### apps/mobile/src/features/add-menu.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/add-menu.tsx:89](../../apps/mobile/src/features/add-menu.tsx#L89) Sheet | "Registrar" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/features/add-menu.tsx:94](../../apps/mobile/src/features/add-menu.tsx#L94) Pressable | {a.soon ? '${a.label}, disponible en ${a.soon}' : locked ? '${a.label}, en pausa' : a.label} | onPress={() =&gt; { onClose(); if (locked) return toast({ message: aiLockMessage() }); if (a.href) router.push(a.href as never); }} | disabled={!!a.soon}; accessibilityState={{ disabled: !!a.soon \|\| locked }} | NOT RUN |
| [apps/mobile/src/features/add-menu.tsx:144](../../apps/mobile/src/features/add-menu.tsx#L144) Button | "Personalizar" | onPress={() =&gt; { onClose(); router.push('/add-menu-settings'); }} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/admin.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/admin.tsx:35](../../apps/mobile/src/features/admin.tsx#L35) Toggle | "Pausar IA para todos" | onValueChange={(v) =&gt; void change(v)} | disabled={busy}; value={paused} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:61](../../apps/mobile/src/features/admin.tsx#L61) ListItem | {busy ? 'Probando la IA…' : 'Probar la IA'} | onPress={() =&gt; void run()} | disabled={busy} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:111](../../apps/mobile/src/features/admin.tsx#L111) ListItem | "No se pudo cargar el uso de IA" | onPress={load} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/admin.tsx:116](../../apps/mobile/src/features/admin.tsx#L116) ListItem | {busy ? 'Actualizando…' : 'Uso de IA este mes'} | onPress={load} | disabled={busy} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:178](../../apps/mobile/src/features/admin.tsx#L178) Toggle | "Enviar invitaciones por correo" | onValueChange={(v) =&gt; void change({ invites: v }, () =&gt; (v ? 'Las invitaciones se enviarán por correo' : 'Tú compartirás los enlaces de invitación'))} | disabled={busy \|\| !state.available}; value={state.invites} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:195](../../apps/mobile/src/features/admin.tsx#L195) Toggle | "Aprobar solicitudes solas" | onValueChange={(v) =&gt; void change({ autoApprove: v }, (r) =&gt; v ? 'Las solicitudes se aprobarán solas${r.approved ? ' · ${r.approved} pendientes aprobadas' : ''}' : 'Revisarás cada solicitud', ) } | disabled={busy}; value={state.autoApprove} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:258](../../apps/mobile/src/features/admin.tsx#L258) Toggle | "Registro abierto" | onValueChange={(v) =&gt; void save(v, v ? 'Registro abierto' : 'Registro cerrado')} | disabled={busy}; value={state.open} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:262](../../apps/mobile/src/features/admin.tsx#L262) Input | "Usos de IA al mes del registro abierto" | onChangeText={setQuota} | value={quota} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:265](../../apps/mobile/src/features/admin.tsx#L265) Button | "Guardar límite" | onPress={() =&gt; void save(true, 'Límite guardado')} | disabled={!/^\d{0,5}$/.test(quota.trim())}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:290](../../apps/mobile/src/features/admin.tsx#L290) Sheet | "Límites de IA" | onClose={onClose} | visible=true | NOT RUN |
| [apps/mobile/src/features/admin.tsx:295](../../apps/mobile/src/features/admin.tsx#L295) Input | "Usos al mes del plan gratis" | onChangeText={setFree} | value={free} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:298](../../apps/mobile/src/features/admin.tsx#L298) Input | "Usos al mes de Siena+" | onChangeText={setPlus} | value={plus} | NOT RUN |
| [apps/mobile/src/features/admin.tsx:301](../../apps/mobile/src/features/admin.tsx#L301) Button | "Guardar" | onPress={() =&gt; void save()} | disabled={!valid \|\| busy}; busy={busy} | NOT RUN |

### apps/mobile/src/features/advanced/AdvancedScreen.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:40](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L40) Chip | {'${a.name} · ${a.currency}'} | onPress={()=&gt;{if(busy)return;setAccounts(v=&gt;v.includes(a.id)?v.filter(id=&gt;id!==a.id):[...v,a.id]);}} | selected={accounts.includes(a.id)} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:41](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L41) Chip | {c} | onPress={()=&gt;{if(!busy)setBase(c);}} | selected={base===c} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:42](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L42) Chip | {moduleLabels[m]} | onPress={()=&gt;{setModule(m);setResult(null);setSelectedHistory(null);}} | selected={module===m} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:44](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L44) Button | "Reintentar snapshot" | onPress={()=&gt;setRetry(v=&gt;v+1)} | disabled={busy\|\|loading}; busy={loading} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:44](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L44) Button | "Ver portafolio local" | onPress={()=&gt;router.push('/investment/portfolio')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:45](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L45) Button | "Capturar NAV ahora" | onPress={()=&gt;void run('CAPTURE_NAV')} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:45](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L45) Button | "Activar captura diaria NAV" | onPress={()=&gt;void work(async()=&gt;{await dailyNav(selection,true);setExplanation('Captura diaria activada explícitamente. Usa datos existentes; sin backfill ni AI.');})} | disabled={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:45](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L45) Button | "Desactivar captura diaria NAV" | onPress={()=&gt;void work(async()=&gt;{await dailyNav(selection,false);setExplanation('Captura diaria desactivada.');})} | disabled={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:46](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L46) Chip | {a.symbol} | onPress={()=&gt;setBenchmarkId(v=&gt;v===a.id?'':a.id)} | selected={benchmarkId===a.id} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:46](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L46) Button | "Calcular correlación" | onPress={()=&gt;void work(async()=&gt;{const b=local.snapshot.assets.find(a=&gt;a.id===benchmarkId);if(b&&!b.identity)throw new Error('Benchmark requiere identidad/listado explícito');const p=b?.identity?.providerMappings.find(m=&gt;m.representation===… [ver fuente] | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Chip | {p.name} | onPress={()=&gt;setPreset(i)} | selected={preset===i} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Button | "Ejecutar escenario" | onPress={()=&gt;void run('SCENARIO',{scenario:SCENARIO_PRESETS[preset]})} | disabled={SCENARIO_PRESETS[preset]?.name.startsWith('USD/MXN')&&base!=='MXN'}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Chip | {k} | onPress={()=&gt;{setShockKind(k);setShockKey('');}} | selected={shockKind===k} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Chip | {v.label} | onPress={()=&gt;setShockKey(v.key)} | selected={shockKey===v.key} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Input | "Shock (%)" | onChangeText={setShock} | value={shock} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:48](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L48) Button | "Ejecutar shock personalizado" | onPress={()=&gt;void work(async()=&gt;{const r=await runAdvanced(selection,'SCENARIO',{scenario:{name:'Custom',type:'SCENARIO',shocks:[{kind:shockKind,key:shockKey,bps:percent(shock)}]}});setComparison(result);setResult(r.run);})} | disabled={!shockKey}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Chip | {p.symbol} | onPress={()=&gt;setShockKey('${p.accountId}:${p.assetId}')} | selected={shockKey==='${p.accountId}:${p.assetId}'} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Input | "Allocation target (%)" | onChangeText={setTarget} | value={target} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Input | "Allocation minimum (%)" | onChangeText={setMinimum} | value={minimum} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Input | "Allocation maximum (%)" | onChangeText={setMaximum} | value={maximum} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Input | "Turnover máximo (%)" | onChangeText={setTurnover} | value={turnover} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Chip | "Congelar posición" | onPress={()=&gt;setFrozen(v=&gt;!v)} | selected={frozen} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:49](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L49) Button | "Calcular asignación" | onPress={()=&gt;void work(async()=&gt;{const p=positions.find(p=&gt;'${p.accountId}:${p.assetId}'===shockKey)!;const r=await runAdvanced(selection,'OPTIMIZATION',{optimization:{targets:[{assetId:p.assetId,accountId:p.accountId,targetBps:percent(targ… [ver fuente] | disabled={!positions.some(p=&gt;'${p.accountId}:${p.assetId}'===shockKey)}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:50](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L50) Button | "Calcular atribución" | onPress={()=&gt;void run('ATTRIBUTION')} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:50](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L50) Button | {'¿Y si no vendía ${local.snapshot.assets.find(a=&gt;a.id===t.assetId)?.symbol??'activo'}?'} | onPress={()=&gt;void run('COUNTERFACTUAL',{saleId:t.id})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "Filtrar historial" | onChangeText={setFilter} | value={filter} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History model" | onChangeText={setModel} | value={model} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History prompt" | onChangeText={setPrompt} | value={prompt} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History action" | onChangeText={setActionFilter} | value={actionFilter} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History asset" | onChangeText={setAssetFilter} | value={assetFilter} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History outcome" | onChangeText={setOutcomeFilter} | value={outcomeFilter} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History from" | onChangeText={setDateFrom} | value={dateFrom} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Input | "History to" | onChangeText={setDateTo} | value={dateTo} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Button | "Filtrar historial del servidor" | onPress={()=&gt;void work(async()=&gt;{setRuns(await advancedHistory(selection,historyFilters()));})} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Button | "Ver evidencia y outcome" | onPress={()=&gt;{setSelectedHistory(record(r));const a=advancedRunSchema.safeParse(r);setResult(a.success?a.data:null);}} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:51](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L51) Button | "Cargar más historial" | onPress={()=&gt;void work(async()=&gt;{const h=await advancedHistory(selection,{...(runs?.next??{}),...historyFilters()});setRuns(old=&gt;({...h,runs:[...(old?.runs??[]),...h.runs.filter(r=&gt;!old?.runs.some(o=&gt;o.id===r.id))]}));})} | disabled={!runs?.next&&runs?.indexing.complete!==false}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:52](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L52) Button | "Comparar modelos y prompts" | onPress={()=&gt;void work(async()=&gt;setModels(await advancedModels(selection)))} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:52](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L52) Button | "Más muestra de modelos" | onPress={()=&gt;void work(async()=&gt;{const m=await advancedModels(selection,models.next??{});setModels(old=&gt;({...m,rows:[...(old?.rows??[]),...m.rows.filter(r=&gt;!old?.rows.some(o=&gt;o.id===r.id&&o.operation===r.operation))]}));})} | disabled={!models.next&&models.indexing.complete} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:53](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L53) Button | "Revisar desvinculación" | onPress={()=&gt;setPendingLink({proposalId:String(e.proposalId),transactionId:String(e.transactionId),quantity:String(e.quantity),expectedVersion:Number(e.transactionVersion),event:'UNLINK',previousEventId:String(e.id),confirmationId:uuidv7()}… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:54](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L54) Button | "Explicar con Siena" | onPress={()=&gt;void work(async()=&gt;{const r=await explainAdvanced(result);setExplanation(r.state==='AI_UNAVAILABLE'?'AI_UNAVAILABLE: métricas deterministas disponibles.':String(record(r.run?.validatedOutput.explanation).summary??r.state));})} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Button | {'Evaluar tesis ${local.snapshot.assets.find(a=&gt;a.id===t.assetId)?.symbol??'activo'}'} | onPress={()=&gt;void run('THESIS_OUTCOME',{thesisId:t.id})} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Button | "Evaluar outcome de intención" | onPress={()=&gt;void run('EVALUATE',{proposalId:linkProposal})} | disabled={!linkProposal} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Chip | {'${p.output.action} · ${p.status} · ${local.snapshot.assets.find(a=&gt;a.id===p.assetId)?.symbol??'activo'}'} | onPress={()=&gt;setLinkProposal(p.id)} | selected={linkProposal===p.id} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Chip | {'${t.type} · ${local.snapshot.assets.find(a=&gt;a.id===t.assetId)?.symbol??'activo'} · ${t.occurredOn}'} | onPress={()=&gt;setTransactionId(t.id)} | selected={transactionId===t.id} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Input | "Cantidad vinculada" | onChangeText={setLinkQuantity} | value={linkQuantity} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Button | "Revisar vínculo" | onPress={()=&gt;{const t=local.snapshot.investmentTransactions.find(t=&gt;t.id===transactionId)!;setPendingLink({proposalId:linkProposal,transactionId,quantity:linkQuantity,expectedVersion:t.version,event:'LINK',previousEventId:null,confirmationI… [ver fuente] | disabled={!linkProposal\|\|!transactionId\|\|s.prefs.privacy!=='normal'} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Button | "Confirmar vínculo explícitamente" | onPress={()=&gt;void work(async()=&gt;{await linkExecution(selection,pendingLink);setPendingLink(null);setExplanation('Vínculo registrado; ledger sin cambios.');})} | disabled={busy\|\|s.prefs.privacy!=='normal'} | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L55) Button | "Cancelar vínculo" | onPress={()=&gt;setPendingLink(null)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/advanced/AdvancedScreen.tsx:56](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L56) Button | "Portfolio Intelligence" | onPress={()=&gt;router.push('/investment/portfolio')} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/agent-ui.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/agent-ui.tsx:39](../../apps/mobile/src/features/agent-ui.tsx#L39) Pressable | {title} | onPress={() =&gt; setOpen((v) =&gt; !v)} | accessibilityState={{ expanded: open }} | NOT RUN |
| [apps/mobile/src/features/agent-ui.tsx:60](../../apps/mobile/src/features/agent-ui.tsx#L60) Chip | {t} | onPress={() =&gt; (disabled ? undefined : onPick(t))} | selected={current !== undefined && current.trim() === t} | NOT RUN |
| [apps/mobile/src/features/agent-ui.tsx:114](../../apps/mobile/src/features/agent-ui.tsx#L114) Pressable | "Ver de dónde salió esta respuesta" | onPress={() =&gt; setOpen((v) =&gt; !v)} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/ai-cloud.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/ai-cloud.tsx:40](../../apps/mobile/src/features/ai-cloud.tsx#L40) Toggle | "IA en la nube" | onValueChange={change} | value={on} | NOT RUN |

### apps/mobile/src/features/ai-lock.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/ai-lock.tsx:35](../../apps/mobile/src/features/ai-lock.tsx#L35) Button | "Volver" | onPress={onBack} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/app-tab-bar.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/app-tab-bar.tsx:33](../../apps/mobile/src/features/app-tab-bar.tsx#L33) Pressable | {tab.label} | onPress={() =&gt; onSelect(name, focused)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/app-tab-bar.tsx:52](../../apps/mobile/src/features/app-tab-bar.tsx#L52) Pressable | "Registrar movimiento" | onPress={() =&gt; setMenu(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/app-tab-bar.tsx:94](../../apps/mobile/src/features/app-tab-bar.tsx#L94) AddMenu | (sin etiqueta propia; texto/hijos o consumidor) | onClose={() =&gt; setMenu(false)} | visible={menu} | NOT RUN |

### apps/mobile/src/features/auto-contributions.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/auto-contributions.tsx:46](../../apps/mobile/src/features/auto-contributions.tsx#L46) ListItem | {r.name} | onPress={() =&gt; router.push('/recurring/${r.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/auto-contributions.tsx:54](../../apps/mobile/src/features/auto-contributions.tsx#L54) Button | {kind === 'goal' ? 'Agregar aportación automática' : 'Agregar pago automático'} | onPress={() =&gt; router.push({ pathname: '/recurring/new', params: { type: 'TRANSFER', name: '${noun} ${account.name}', destinationId: account.id, frequency: kind === 'card' ? 'MONTHLY' : 'SEMI_MONTHLY', auto: '1', ...(startOn ? { startOn } :… [ver fuente] | Sin guard propio | NOT RUN |

### apps/mobile/src/features/budget-form.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/budget-form.tsx:74](../../apps/mobile/src/features/budget-form.tsx#L74) Button | "Guardar" | onPress={save} | disabled={!amount}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:75](../../apps/mobile/src/features/budget-form.tsx#L75) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:76](../../apps/mobile/src/features/budget-form.tsx#L76) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'CATEGORIES', label: 'Por categorías' }, { value: 'GLOBAL', label: 'Global' }]}; onChange={setScope} | value={scope} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:79](../../apps/mobile/src/features/budget-form.tsx#L79) MultiSelect | "Categorías" | onChange={setSelected}; options={roots.map((c) =&gt; ({ id: c.id, label: c.name, icon: c.icon }))} | value={selected} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:83](../../apps/mobile/src/features/budget-form.tsx#L83) Select | "Periodo" | onChange={(v) =&gt; v && setPeriod(v as BudgetPeriod)}; options={BUDGET_PERIODS.map((x) =&gt; ({ id: x, label: BUDGET_PERIOD_LABELS[x] }))} | value={period} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:87](../../apps/mobile/src/features/budget-form.tsx#L87) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setStart} | value={start} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:88](../../apps/mobile/src/features/budget-form.tsx#L88) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setEnd} | value={end} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:94](../../apps/mobile/src/features/budget-form.tsx#L94) Chip | "Desde hoy" | onPress={() =&gt; setStartMode('today')} | selected={startMode === 'today'} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:95](../../apps/mobile/src/features/budget-form.tsx#L95) Chip | "Inicio del periodo" | onPress={() =&gt; setStartMode('period')} | selected={startMode === 'period'} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:96](../../apps/mobile/src/features/budget-form.tsx#L96) Chip | "Desde otra fecha" | onPress={() =&gt; setStartMode('date')} | selected={startMode === 'date'} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:98](../../apps/mobile/src/features/budget-form.tsx#L98) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setStartDate} | value={startDate} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:112](../../apps/mobile/src/features/budget-form.tsx#L112) Toggle | "Convertir en recurrente" | onValueChange={setRecurring} | value={recurring} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:116](../../apps/mobile/src/features/budget-form.tsx#L116) Input | "Restaurantes" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:121](../../apps/mobile/src/features/budget-form.tsx#L121) Chip | {'${t}%'} | onPress={() =&gt; setAlerts((a) =&gt; (a.includes(t) ? a.filter((x) =&gt; x !== t) : [...a, t]))} | selected={alerts.includes(t)} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:126](../../apps/mobile/src/features/budget-form.tsx#L126) Button | "Finalizar presupuesto" | onPress={() =&gt; setFinishing(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:127](../../apps/mobile/src/features/budget-form.tsx#L127) Button | "Eliminar presupuesto" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:128](../../apps/mobile/src/features/budget-form.tsx#L128) ConfirmSheet | "¿Finalizar este presupuesto?" | onClose={() =&gt; setFinishing(false)}; onConfirm={async () =&gt; { setFinishing(false); await session.services.budgets.finishBudget(session.ctx, existing!.id); hapticSuccess(); toast({ message: 'Presupuesto finalizado' }); session.refresh(); goB… [ver fuente] | visible={finishing} | NOT RUN |
| [apps/mobile/src/features/budget-form.tsx:143](../../apps/mobile/src/features/budget-form.tsx#L143) ConfirmSheet | "¿Eliminar presupuesto?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); await session.services.budgets.deleteBudget(session.ctx, existing!.id); session.refresh(); goBack(); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/features/budget-plan.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/budget-plan.tsx:39](../../apps/mobile/src/features/budget-plan.tsx#L39) Toggle | {'Considerar ${name} en presupuestos'} | onValueChange={(v) =&gt; void change(v)} | value={on} | NOT RUN |

### apps/mobile/src/features/home-summary.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/home-summary.tsx:48](../../apps/mobile/src/features/home-summary.tsx#L48) IconButton | {granularity === 'FORTNIGHT' ? 'Quincena anterior' : 'Mes anterior'} | onPress={() =&gt; onChange(prev)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:54](../../apps/mobile/src/features/home-summary.tsx#L54) IconButton | {granularity === 'FORTNIGHT' ? 'Quincena siguiente' : 'Mes siguiente'} | onPress={() =&gt; onChange(next)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:90](../../apps/mobile/src/features/home-summary.tsx#L90) HeroSurface | "Balance disponible. Ver cómo se calculó" | onPress={() =&gt; setExplain(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:117](../../apps/mobile/src/features/home-summary.tsx#L117) Pressable | "Ver el desglose de los ingresos" | onPress={() =&gt; onBreakdown?.('income')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:127](../../apps/mobile/src/features/home-summary.tsx#L127) Pressable | "Ver el desglose de los gastos" | onPress={() =&gt; onBreakdown?.('expense')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:144](../../apps/mobile/src/features/home-summary.tsx#L144) Sheet | "¿Cómo se calculó?" | onClose={() =&gt; setExplain(false)} | visible={explain} | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:184](../../apps/mobile/src/features/home-summary.tsx#L184) PremiumCard | "Seguro para gastar. Ver cálculo" | onPress={() =&gt; router.push('/safe-to-spend')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:196](../../apps/mobile/src/features/home-summary.tsx#L196) Pressable | "Ver proyección del fin de mes" | onPress={() =&gt; setShowProjection(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:225](../../apps/mobile/src/features/home-summary.tsx#L225) Sheet | "Proyección al fin de mes" | onClose={() =&gt; setShowProjection(false)} | visible={showProjection} | NOT RUN |
| [apps/mobile/src/features/home-summary.tsx:260](../../apps/mobile/src/features/home-summary.tsx#L260) Card | "Patrimonio neto. Ver cuentas" | onPress={() =&gt; router.push('/accounts')} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/institutions.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/institutions.tsx:46](../../apps/mobile/src/features/institutions.tsx#L46) Chip | {n} | onPress={() =&gt; (setOther(false), onChange(key(n) === key(current) ? '' : n))} | selected={!other && key(n) === key(current)} | NOT RUN |
| [apps/mobile/src/features/institutions.tsx:48](../../apps/mobile/src/features/institutions.tsx#L48) Chip | "Otra…" | onPress={() =&gt; (setOther(true), onChange(isOption ? '' : current))} | selected={other} | NOT RUN |
| [apps/mobile/src/features/institutions.tsx:50](../../apps/mobile/src/features/institutions.tsx#L50) Input | "Nombre de la institución" | onChangeText={onChange} | value={value} | NOT RUN |

### apps/mobile/src/features/lend-interest.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/lend-interest.tsx:35](../../apps/mobile/src/features/lend-interest.tsx#L35) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | onChange={onPeriod}; options={[ { value: 'NONE', label: 'Sin interés' }, { value: 'BIWEEKLY', label: 'Quincenal' }, { value: 'MONTHLY', label: 'Mensual' }, ]} | value={period} | NOT RUN |
| [apps/mobile/src/features/lend-interest.tsx:47](../../apps/mobile/src/features/lend-interest.tsx#L47) Input | "Interés por periodo" | onChangeText={(t) =&gt; onRate(t.replace(/[^\d.]/g, '').slice(0, 5))} | value={rate} | NOT RUN |

### apps/mobile/src/features/liquidity.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/liquidity.tsx:36](../../apps/mobile/src/features/liquidity.tsx#L36) Toggle | {'Incluir ${account.name} en Balance disponible'} | onValueChange={(v) =&gt; void change(v)} | value={value} | NOT RUN |

### apps/mobile/src/features/loan-rate.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/loan-rate.tsx:23](../../apps/mobile/src/features/loan-rate.tsx#L23) Input | "Tasa de interés anual" | onChangeText={(t) =&gt; onRate(t.replace(/[^\d.]/g, '').slice(0, 6))} | value={rate} | NOT RUN |
| [apps/mobile/src/features/loan-rate.tsx:31](../../apps/mobile/src/features/loan-rate.tsx#L31) Toggle | "Cobra IVA sobre intereses" | onValueChange={onVat} | value={vat} | NOT RUN |
| [apps/mobile/src/features/loan-rate.tsx:36](../../apps/mobile/src/features/loan-rate.tsx#L36) Input | "IVA efectivo sobre el interés" | onChangeText={(t) =&gt; onVatRate(t.replace(/[^\d.]/g, '').slice(0, 5))} | value={vatRate} | NOT RUN |

### apps/mobile/src/features/lock.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/lock.tsx:187](../../apps/mobile/src/features/lock.tsx#L187) LoginScreen | (sin etiqueta propia; texto/hijos o consumidor) | onUnlock={unlock} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/lock.tsx:231](../../apps/mobile/src/features/lock.tsx#L231) Button | {biometric ? 'Iniciar con ${method.label}' : 'Iniciar con código del teléfono'} | onPress={() =&gt; void onUnlock(biometric ? 'biometric' : 'device')} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/lock.tsx:237](../../apps/mobile/src/features/lock.tsx#L237) Button | "Usar código del teléfono" | onPress={() =&gt; void onUnlock('device')} | disabled={busy} | NOT RUN |

### apps/mobile/src/features/move-money.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/move-money.tsx:82](../../apps/mobile/src/features/move-money.tsx#L82) Sheet | {title} | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/features/move-money.tsx:84](../../apps/mobile/src/features/move-money.tsx#L84) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/features/move-money.tsx:88](../../apps/mobile/src/features/move-money.tsx#L88) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setPicked} | value={accountId} | NOT RUN |
| [apps/mobile/src/features/move-money.tsx:95](../../apps/mobile/src/features/move-money.tsx#L95) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |
| [apps/mobile/src/features/move-money.tsx:97](../../apps/mobile/src/features/move-money.tsx#L97) Input | "Nota" | onChangeText={setNote} | value={note} | NOT RUN |
| [apps/mobile/src/features/move-money.tsx:99](../../apps/mobile/src/features/move-money.tsx#L99) Button | {confirmLabel} | onPress={() =&gt; void submit()} | disabled={!amount \|\| (needsAccount && !accountId)}; busy={busy} | NOT RUN |

### apps/mobile/src/features/notifications.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/notifications.tsx:91](../../apps/mobile/src/features/notifications.tsx#L91) Pressable | {'${unread ? 'No leída. ' : ''}${n.title}. ${message}. ${when}'} | accessibilityActions={selected === undefined ? [{ name: 'toggle', label: unread ? 'Marcar como leída' : 'Marcar como no leída' }] : undefined}; onAccessibilityAction={selected === undefined ? () =&gt; void toggleRead(session, n) : undefined}; … [ver fuente] | accessibilityState={selected === undefined ? undefined : { checked: selected }} | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:181](../../apps/mobile/src/features/notifications.tsx#L181) IconButton | {unread &gt; 0 ? 'Notificaciones: ${unread} sin leer' : 'Notificaciones'} | onPress={openPanel} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:187](../../apps/mobile/src/features/notifications.tsx#L187) Modal | (sin etiqueta propia; texto/hijos o consumidor) | onRequestClose={() =&gt; setOpen(false)} | visible={open} | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:188](../../apps/mobile/src/features/notifications.tsx#L188) Pressable | "Cerrar notificaciones" | onPress={() =&gt; setOpen(false)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:223](../../apps/mobile/src/features/notifications.tsx#L223) NotificationRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; { setOpen(false); void openNotification(session, n); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:235](../../apps/mobile/src/features/notifications.tsx#L235) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; { setOpen(false); router.push('/notifications'); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:338](../../apps/mobile/src/features/notifications.tsx#L338) Pressable | {'${popup.n.title}. ${notificationMessage(popup.n, session.prefs.privacy)}. Abrir'} | onPress={() =&gt; { const n = popup.n; close(); void openNotification(session, n); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/notifications.tsx:361](../../apps/mobile/src/features/notifications.tsx#L361) IconButton | "Cerrar alerta" | onPress={close} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/pay-card.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/pay-card.tsx:75](../../apps/mobile/src/features/pay-card.tsx#L75) Sheet | "Pago de tarjeta" | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/features/pay-card.tsx:92](../../apps/mobile/src/features/pay-card.tsx#L92) Pressable | {'${o.label}${o.amount !== null ? ' ${formatMinor(o.amount, c)}' : ''}'} | onPress={() =&gt; setPicked(o.id)} | disabled={o.disabled}; accessibilityState={{ selected: on, disabled: !!o.disabled }} | NOT RUN |
| [apps/mobile/src/features/pay-card.tsx:109](../../apps/mobile/src/features/pay-card.tsx#L109) MoneyInput | "Otra cantidad" | onChange={setOther} | value={other} | NOT RUN |
| [apps/mobile/src/features/pay-card.tsx:111](../../apps/mobile/src/features/pay-card.tsx#L111) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setFrom} | value={source} | NOT RUN |
| [apps/mobile/src/features/pay-card.tsx:115](../../apps/mobile/src/features/pay-card.tsx#L115) Button | {valid && amountMinor ? 'Registrar pago de ${formatMinor(amountMinor, c)}' : 'Registrar pago'} | onPress={() =&gt; void pay()} | disabled={!valid}; busy={busy} | NOT RUN |

### apps/mobile/src/features/period-breakdown.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/period-breakdown.tsx:45](../../apps/mobile/src/features/period-breakdown.tsx#L45) Sheet | {title ?? (income ? 'Ingresos del periodo' : 'Gastos del periodo')} | onClose={onClose} | visible={kind !== null} | NOT RUN |

### apps/mobile/src/features/pickers.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/pickers.tsx:27](../../apps/mobile/src/features/pickers.tsx#L27) Select | "Cuenta" | onChange={(id) =&gt; id && onChange(id)}; options={list.map((a) =&gt; ({ id: a.id, label: '${a.name}${a.last4 ? ' ·${a.last4}' : ''}', subtitle: '${ACCOUNT_TYPE_LABELS[a.type]} · ${a.currency}' }))} | value={value} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:69](../../apps/mobile/src/features/pickers.tsx#L69) Chip | {c.name} | onPress={() =&gt; onChange(value === c.id ? null : c.id)} | selected={value === c.id} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:75](../../apps/mobile/src/features/pickers.tsx#L75) Select | "Categoría" | onChange={(id) =&gt; onChange(id)}; options={roots.map((c) =&gt; { const n = ofKind.filter((x) =&gt; x.parentId === c.id).length; return { id: c.id, label: c.name, icon: c.icon, ...(n &gt; 0 ? { subtitle: '${n} ${n === 1 ? 'subcategoría' : 'subcategorí… [ver fuente] | value={root?.id ?? null} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:91](../../apps/mobile/src/features/pickers.tsx#L91) Select | {'Subcategoría de ${root.name}'} | onChange={(id) =&gt; onChange(id ?? root.id)}; options={children.map((c) =&gt; ({ id: c.id, label: c.name, icon: c.icon }))} | value={selected && selected.parentId === root.id ? selected.id : null} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:113](../../apps/mobile/src/features/pickers.tsx#L113) Chip | "Hoy" | onPress={() =&gt; (setCustom(false), onChange(today))} | selected={!custom && value === today} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:114](../../apps/mobile/src/features/pickers.tsx#L114) Chip | "Ayer" | onPress={() =&gt; (setCustom(false), onChange(yesterday))} | selected={!custom && value === yesterday} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:116](../../apps/mobile/src/features/pickers.tsx#L116) Chip | {x.label} | onPress={() =&gt; (setCustom(false), onChange(x.date))} | selected={!custom && value === x.date} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:118](../../apps/mobile/src/features/pickers.tsx#L118) Chip | "Otra fecha" | onPress={() =&gt; setCustom(true)} | selected={custom} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:122](../../apps/mobile/src/features/pickers.tsx#L122) Input | "Fecha (AAAA-MM-DD)" | onChangeText={(t) =&gt; { setText(t); if (isLocalDate(t)) onChange(t); }} | value={text} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:153](../../apps/mobile/src/features/pickers.tsx#L153) Chip | {emptyLabel} | onPress={() =&gt; (setCustom(false), onChange(null))} | selected={value === null && !custom} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:155](../../apps/mobile/src/features/pickers.tsx#L155) Chip | {p.label} | onPress={() =&gt; (setCustom(false), onChange(p.date))} | selected={!custom && value === p.date} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:157](../../apps/mobile/src/features/pickers.tsx#L157) Chip | "Otra fecha" | onPress={() =&gt; setCustom(true)} | selected={custom} | NOT RUN |
| [apps/mobile/src/features/pickers.tsx:161](../../apps/mobile/src/features/pickers.tsx#L161) Input | "Fecha (AAAA-MM-DD)" | onChangeText={(t) =&gt; { setText(t); onChange(isLocalDate(t) ? t : null); }} | value={text} | NOT RUN |

### apps/mobile/src/features/price-area.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/price-area.tsx:101](../../apps/mobile/src/features/price-area.tsx#L101) View | "Gráfica de precio. Desliza el dedo para ver el precio exacto de cada momento." | onLayout={(e: LayoutChangeEvent) =&gt; setWidth(e.nativeEvent.layout.width)}; onStartShouldSetResponder={() =&gt; true}; onMoveShouldSetResponder={() =&gt; true}; onResponderTerminationRequest={() =&gt; false}; onResponderGrant={grant}; onResponderMove… [ver fuente] | Sin guard propio | NOT RUN |

### apps/mobile/src/features/quick-account.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/quick-account.tsx:30](../../apps/mobile/src/features/quick-account.tsx#L30) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={onChange} | value={chosen} | NOT RUN |
| [apps/mobile/src/features/quick-account.tsx:34](../../apps/mobile/src/features/quick-account.tsx#L34) Toggle | "Usar siempre esta cuenta" | onValueChange={onAlways} | value={always} | NOT RUN |

### apps/mobile/src/features/recurring-form.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/recurring-form.tsx:92](../../apps/mobile/src/features/recurring-form.tsx#L92) Button | "Guardar" | onPress={save} | disabled={!name.trim() \|\| !amount}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:98](../../apps/mobile/src/features/recurring-form.tsx#L98) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[{ value: 'EXPENSE', label: 'Pago' }, { value: 'INCOME', label: 'Ingreso' }, { value: 'TRANSFER', label: 'Transferencia' }]}; onChange={setType} | value={type} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:101](../../apps/mobile/src/features/recurring-form.tsx#L101) Input | {type === 'INCOME' ? 'Nómina' : type === 'TRANSFER' ? 'Ahorro mensual' : 'Netflix, renta, internet…'} | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:104](../../apps/mobile/src/features/recurring-form.tsx#L104) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:108](../../apps/mobile/src/features/recurring-form.tsx#L108) Chip | {FREQUENCY_LABELS[f]} | onPress={() =&gt; setFrequency(f)} | selected={frequency === f} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:113](../../apps/mobile/src/features/recurring-form.tsx#L113) Input | (sin etiqueta propia; texto/hijos o consumidor) | onChangeText={(t) =&gt; setIntervalValue(t.replace(/\D/g, ''))} | value={interval} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:119](../../apps/mobile/src/features/recurring-form.tsx#L119) Toggle | "Último día de cada mes" | onValueChange={setLastDay} | value={lastDay} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:123](../../apps/mobile/src/features/recurring-form.tsx#L123) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setStartOn} | value={startOn} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:127](../../apps/mobile/src/features/recurring-form.tsx#L127) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={accountId} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:131](../../apps/mobile/src/features/recurring-form.tsx#L131) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDestinationId} | value={destinationId} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:135](../../apps/mobile/src/features/recurring-form.tsx#L135) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setCategoryId} | value={categoryId} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:144](../../apps/mobile/src/features/recurring-form.tsx#L144) Toggle | "Es una suscripción" | onValueChange={setSubscription} | value={subscription} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:156](../../apps/mobile/src/features/recurring-form.tsx#L156) Toggle | "Registrar automáticamente" | onValueChange={setAutoPost} | value={autoPost} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:161](../../apps/mobile/src/features/recurring-form.tsx#L161) Toggle | "Activo" | onValueChange={setActive} | value={active} | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:165](../../apps/mobile/src/features/recurring-form.tsx#L165) Button | "Eliminar recurrente" | onPress={() =&gt; setConfirm(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/recurring-form.tsx:166](../../apps/mobile/src/features/recurring-form.tsx#L166) ConfirmSheet | "¿Eliminar recurrente?" | onClose={() =&gt; setConfirm(false)}; onConfirm={async () =&gt; { setConfirm(false); await session.services.recurring.deleteRule(session.ctx, existing!.id); session.refresh(); goBack(); }} | visible={confirm} | NOT RUN |

### apps/mobile/src/features/rows.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/rows.tsx:89](../../apps/mobile/src/features/rows.tsx#L89) Swipeable | (sin etiqueta propia; texto/hijos o consumidor) | onSwipeLeft={() =&gt; run('delete')}; onSwipeRight={() =&gt; run('edit')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/rows.tsx:90](../../apps/mobile/src/features/rows.tsx#L90) ListItem | {title} | onPress={() =&gt; router.push('/transaction/${tx.id}')}; onLongPress={() =&gt; setMenu(true)}; accessibilityActions={actions}; onAccessibilityAction={run} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/rows.tsx:110](../../apps/mobile/src/features/rows.tsx#L110) Sheet | {title} | onClose={() =&gt; setMenu(false)} | visible=true | NOT RUN |
| [apps/mobile/src/features/rows.tsx:112](../../apps/mobile/src/features/rows.tsx#L112) Button | {a.label} | onPress={() =&gt; run(a.name)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/rows.tsx:141](../../apps/mobile/src/features/rows.tsx#L141) ListItem | {'${INV_LABELS[tx.type]} · ${asset?.symbol ?? 'Cuenta'}'} | onPress={onPress ?? (asset ? () =&gt; router.push('/asset/${asset.symbol}') : undefined)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/rows.tsx:155](../../apps/mobile/src/features/rows.tsx#L155) Card | {'Presupuesto ${usage.budget.name}'} | onPress={() =&gt; router.push('/budget/${usage.budget.id}')} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/rows.tsx:178](../../apps/mobile/src/features/rows.tsx#L178) Pressable | {'Ver el desglose de ${usage.budget.name}'} | onPress={onBreakdown} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/saved-filters.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/saved-filters.tsx:87](../../apps/mobile/src/features/saved-filters.tsx#L87) Pressable | {'Aplicar filtro ${f.name}'} | onPress={() =&gt; onApply(f)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/saved-filters.tsx:93](../../apps/mobile/src/features/saved-filters.tsx#L93) Pressable | {'Borrar filtro ${f.name}'} | onPress={() =&gt; { saved.remove(f.id); toast({ message: 'Filtro «${f.name}» borrado' }); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/saved-filters.tsx:109](../../apps/mobile/src/features/saved-filters.tsx#L109) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; { setName(suggestName ?? ''); setNaming(true); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/saved-filters.tsx:121](../../apps/mobile/src/features/saved-filters.tsx#L121) Sheet | "Guardar filtro" | onClose={() =&gt; setNaming(false)} | visible={naming} | NOT RUN |
| [apps/mobile/src/features/saved-filters.tsx:124](../../apps/mobile/src/features/saved-filters.tsx#L124) Input | "Nombre del filtro" | onChangeText={setName} | value={name} | NOT RUN |
| [apps/mobile/src/features/saved-filters.tsx:126](../../apps/mobile/src/features/saved-filters.tsx#L126) Button | "Guardar" | onPress={() =&gt; { if (current === null) return; saved.save(name.trim(), current); setNaming(false); toast({ message: 'Filtro «${name.trim()}» guardado' }); }} | disabled={!name.trim() \|\| current === null} | NOT RUN |

### apps/mobile/src/features/siena-plus-purchase.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/siena-plus-purchase.tsx:106](../../apps/mobile/src/features/siena-plus-purchase.tsx#L106) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={kinds.map((k) =&gt; ({ value: k, label: kindLabel[k] }))}; onChange={setChosen} | value={kind} | NOT RUN |
| [apps/mobile/src/features/siena-plus-purchase.tsx:113](../../apps/mobile/src/features/siena-plus-purchase.tsx#L113) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: "monthly", label: "Mensual" }, { value: "annual", label: 'Anual −${discount}%' }, ]}; onChange={setPeriod} | value={period} | NOT RUN |
| [apps/mobile/src/features/siena-plus-purchase.tsx:123](../../apps/mobile/src/features/siena-plus-purchase.tsx#L123) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: "annual", label: "1 año" }, { value: "lifetime", label: "De por vida" }, ]}; onChange={setOnceTerm} | value={onceTerm} | NOT RUN |
| [apps/mobile/src/features/siena-plus-purchase.tsx:146](../../apps/mobile/src/features/siena-plus-purchase.tsx#L146) Button | {preview ? "Suscribirse" : "Suscribirme con tarjeta"} | onPress={() =&gt; onPay({ interval, method: "card", renew: true })} | disabled={preview \|\| busy \|\| amount === null}; busy={paying === "card"} | NOT RUN |
| [apps/mobile/src/features/siena-plus-purchase.tsx:155](../../apps/mobile/src/features/siena-plus-purchase.tsx#L155) Button | "Pagar con tarjeta" | onPress={() =&gt; onPay({ interval, method: "card", renew: false })} | disabled={busy}; busy={paying === "card"} | NOT RUN |
| [apps/mobile/src/features/siena-plus-purchase.tsx:163](../../apps/mobile/src/features/siena-plus-purchase.tsx#L163) Button | "Pagar con Mercado Pago" | onPress={() =&gt; onPay({ interval, method: "mercadopago", renew: false }) } | disabled={busy}; busy={paying === "mercadopago"} | NOT RUN |

### apps/mobile/src/features/stock-chart.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/stock-chart.tsx:36](../../apps/mobile/src/features/stock-chart.tsx#L36) Pressable | {'¿Cómo se calculó ${point.title}?'} | onPress={() =&gt; setOpen((v) =&gt; !v)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:55](../../apps/mobile/src/features/stock-chart.tsx#L55) Pressable | "Cómo leer esta gráfica" | onPress={() =&gt; setHelp((v) =&gt; !v)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:166](../../apps/mobile/src/features/stock-chart.tsx#L166) Pressable | {showChart ? 'Ocultar la gráfica y las estadísticas' : 'Mostrar la gráfica y las estadísticas'} | onPress={toggleChart} | accessibilityState={{ expanded: showChart }} | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:184](../../apps/mobile/src/features/stock-chart.tsx#L184) PriceArea | (sin etiqueta propia; texto/hijos o consumidor) | onScrub={setScrub} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:192](../../apps/mobile/src/features/stock-chart.tsx#L192) Chip | {RANGE_LABELS[r]} | onPress={() =&gt; (setRange(r), setScrub(null))} | selected={range === r} | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:195](../../apps/mobile/src/features/stock-chart.tsx#L195) Chip | "Resumen" | onPress={() =&gt; setTab('summary')} | selected={tab === 'summary'} | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:196](../../apps/mobile/src/features/stock-chart.tsx#L196) Chip | "Técnicos" | onPress={() =&gt; setTab('technicals')} | selected={tab === 'technicals'} | NOT RUN |
| [apps/mobile/src/features/stock-chart.tsx:197](../../apps/mobile/src/features/stock-chart.tsx#L197) Chip | "Lectura guiada" | onPress={() =&gt; setTab('guide')} | selected={tab === 'guide'} | NOT RUN |

### apps/mobile/src/features/stock-study.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/stock-study.tsx:45](../../apps/mobile/src/features/stock-study.tsx#L45) Select | "Capitalización" | onChange={(v) =&gt; set('capTier', v ?? '')}; options={CAP_TIERS.map((t) =&gt; ({ id: t, label: CAP_TIER_LABELS[t] }))} | value={study.capTier \|\| null} | NOT RUN |
| [apps/mobile/src/features/stock-study.tsx:47](../../apps/mobile/src/features/stock-study.tsx#L47) Input | {c.label} | onChangeText={(t) =&gt; set(c.key, t)} | value={study[c.key]} | NOT RUN |
| [apps/mobile/src/features/stock-study.tsx:49](../../apps/mobile/src/features/stock-study.tsx#L49) Pressable | {'¿Por qué importa ${c.label}?'} | onPress={() =&gt; setWhy(why === c.key ? null : c.key)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/stock-study.tsx:56](../../apps/mobile/src/features/stock-study.tsx#L56) Button | "Guardar estudio" | onPress={() =&gt; void save()} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/stock-study.tsx:66](../../apps/mobile/src/features/stock-study.tsx#L66) Pressable | "Cómo elegir una acción" | onPress={() =&gt; setOpen((v) =&gt; !v)} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/thesis/ThesisEditor.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:13](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L13) Input | {key} | onChangeText={(v)=&gt;patch(key,v)} | value={content[key]} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:14](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L14) Select | "Estrategia" | onChange={(v)=&gt;v&&patch('strategy',v as typeof content.strategy)}; options={(['LONG_TERM','SWING','POSITION_TRADE','CORE','DIVIDEND','SPECULATIVE','WATCHLIST'] as const).map((v)=&gt;({id:v,label:v}))} | value={content.strategy} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:15](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L15) Input | "Horizonte" | onChangeText={(v)=&gt;patch('timeHorizon',{...content.timeHorizon,value:Number(v)})} | value={String(content.timeHorizon.value)} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:15](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L15) Select | "Unidad del horizonte" | onChange={(v)=&gt;v&&patch('timeHorizon',{...content.timeHorizon,unit:v as typeof content.timeHorizon.unit})}; options={(['DAYS','WEEKS','MONTHS','YEARS'] as const).map((v)=&gt;({id:v,label:v}))} | value={content.timeHorizon.unit} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:16](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L16) Select | "Estado confirmado" | onChange={(v)=&gt;v&&patch('lifecycleStatus',v as typeof content.lifecycleStatus)}; options={(['ACTIVE','UNDER_REVIEW','WEAKENING','INVALIDATED','CLOSED'] as const).map((v)=&gt;({id:v,label:v}))} | value={content.lifecycleStatus} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:17](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L17) Select | "Assessment aceptado" | onChange={(v)=&gt;patch('lastAcceptedAssessment',v)}; options={(['THESIS_STRONGER','UNCHANGED','WEAKENING','INVALIDATED'] as const).map((v)=&gt;({id:v,label:v}))} | value={content.lastAcceptedAssessment} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:18](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L18) Input | "Próxima revisión ISO UTC (opcional)" | onChangeText={(v)=&gt;patch('nextReviewAt',v\|\|null)} | value={content.nextReviewAt??''} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:19](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L19) Input | (sin etiqueta propia; texto/hijos o consumidor) | onChangeText={(description)=&gt;edit(key,i,{description})} | value={r.description} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:19](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L19) Select | "Estado" | onChange={(v)=&gt;v&&edit(key,i,{status:v})}; options={(['PENDING','MATERIALIZED','CANCELLED'] as const).map((v)=&gt;({id:v,label:v}))} | value={r.status} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:19](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L19) Button | "Eliminar" | onPress={()=&gt;patch(key,content[key].filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:19](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L19) Button | {'Añadir ${key}'} | onPress={()=&gt;patch(key,[...content[key],{id:'${key}-${Date.now()}',description:'Nuevo elemento',status:'PENDING',evidenceRefs:[]}])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:20](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L20) Input | "Descripción condición" | onChangeText={(description)=&gt;edit('conditions',i,{description})} | value={c.description} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:20](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L20) Select | "Tipo de condición" | onChange={(v)=&gt;v&&edit('conditions',i,{kind:v})}; options={(['QUALITATIVE','FUNDAMENTAL','VALUATION','TECHNICAL','CATALYST','GUIDANCE','MANAGEMENT'] as const).map((v)=&gt;({id:v,label:v}))} | value={c.kind} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:20](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L20) Chip | {c.critical?'Crítica':'No crítica'} | onPress={()=&gt;edit('conditions',i,{critical:!c.critical})} | selected={c.critical} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:21](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L21) Input | {key} | onChangeText={(v)=&gt;edit('conditions',i,{[key]:v\|\|null})} | value={c[key]??''} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:21](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L21) Input | "Umbral" | onChangeText={(v)=&gt;edit('conditions',i,{threshold:v===''?null:Number(v)})} | value={c.threshold===null?'':String(c.threshold)} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:21](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L21) Select | "Opción" | onChange={(v)=&gt;v&&edit('conditions',i,{operator:v})}; options={(['LT','LTE','GT','GTE','EQ'] as const).map((v)=&gt;({id:v,label:v}))} | value={c.operator} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:21](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L21) Input | "Confirmaciones" | onChangeText={(v)=&gt;edit('conditions',i,{confirmations:Number(v)})} | value={String(c.confirmations)} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:21](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L21) Button | "Eliminar condición" | onPress={()=&gt;patch('conditions',content.conditions.filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:22](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L22) Button | "Añadir condición" | onPress={()=&gt;patch('conditions',[...content.conditions,{id:'condition-${Date.now()}',kind:'QUALITATIVE',description:'Condición definida por usuario',critical:true,metric:null,operator:null,threshold:null,currency:null,unit:null,period:null,… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:23](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L23) Select | "Tipo de target" | onChange={(v)=&gt;v&&edit('targets',i,{type:v})}; options={(['PRICE','VALUATION','FUNDAMENTAL','MILESTONE','TIME_BASED'] as const).map((v)=&gt;({id:v,label:v}))} | value={t.type} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:23](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L23) Input | {key} | onChangeText={(v)=&gt;edit('targets',i,{[key]:v\|\|null})} | value={t[key]??''} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:23](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L23) Select | "Estado del target" | onChange={(v)=&gt;v&&edit('targets',i,{status:v})}; options={(['PENDING','ACHIEVED','MISSED','CANCELLED'] as const).map((v)=&gt;({id:v,label:v}))} | value={t.status} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:23](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L23) Button | "Eliminar target" | onPress={()=&gt;patch('targets',content.targets.filter((_,j)=&gt;i!==j))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:24](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L24) Button | "Añadir target" | onPress={()=&gt;patch('targets',[...content.targets,{id:'target-${Date.now()}',type:'MILESTONE',value:'Hito definido por usuario',currency:null,unit:null,listing:null,deadline:null,source:'USER_DEFINED',createdAt:new Date().toISOString(),statu… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:25](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L25) Input | "Razón del cambio" | onChangeText={setReason} | value={reason} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:25](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L25) Chip | "Reactivación explícita especial" | onPress={()=&gt;setReactivate(!reactivate)} | selected={reactivate} | NOT RUN |
| [apps/mobile/src/features/thesis/ThesisEditor.tsx:26](../../apps/mobile/src/features/thesis/ThesisEditor.tsx#L26) Button | "Confirmar cambios y crear revisión" | onPress={()=&gt;{setBusy(true);void Promise.resolve().then(()=&gt;onSave(thesisContentSchema.parse(content),reason,reactivate)).catch((e)=&gt;setError(e instanceof Error?e.message:'Cambio rechazado')).finally(()=&gt;setBusy(false));}} | busy={busy} | NOT RUN |

### apps/mobile/src/features/tour.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/tour.tsx:238](../../apps/mobile/src/features/tour.tsx#L238) TourOverlay | (sin etiqueta propia; texto/hijos o consumidor) | onNext={() =&gt; (index + 1 &lt; steps.length ? setIndex(index + 1) : close())}; onSkip={close} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/tour.tsx:274](../../apps/mobile/src/features/tour.tsx#L274) Modal | (sin etiqueta propia; texto/hijos o consumidor) | onRequestClose={onSkip} | visible=true | NOT RUN |
| [apps/mobile/src/features/tour.tsx:358](../../apps/mobile/src/features/tour.tsx#L358) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={onSkip} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/tour.tsx:364](../../apps/mobile/src/features/tour.tsx#L364) Button | {last ? '¡Listo!' : 'Siguiente'} | onPress={onNext} | Sin guard propio | NOT RUN |

### apps/mobile/src/features/trade-form.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/trade-form.tsx:132](../../apps/mobile/src/features/trade-form.tsx#L132) Button | "Crear cuenta de brokerage" | onPress={() =&gt; router.replace({ pathname: '/accounts/new', params: { type: 'BROKERAGE' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:150](../../apps/mobile/src/features/trade-form.tsx#L150) Button | "Registrar de todos modos" | onPress={() =&gt; void save(true)} | busy={busy} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:151](../../apps/mobile/src/features/trade-form.tsx#L151) Button | "Registrar depósito primero" | onPress={() =&gt; router.push({ pathname: '/transfer/new', params: { to: accountId ?? '' } } as never)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:154](../../apps/mobile/src/features/trade-form.tsx#L154) Button | {replaces ? 'Guardar corrección' : side === 'BUY' ? 'Registrar compra' : 'Registrar venta'} | onPress={() =&gt; void save()} | disabled={!symbol \|\| !price \|\| (!quantity && !amount)}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:159](../../apps/mobile/src/features/trade-form.tsx#L159) Input | "Ticker" | onChangeText={(t) =&gt; (setSymbol(t.toUpperCase()), setAssetName(null))} | value={symbol} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:162](../../apps/mobile/src/features/trade-form.tsx#L162) Select | "Mis activos" | onChange={(v) =&gt; v && setSymbol(v)}; options={suggestions.map((a) =&gt; ({ id: a!.symbol, label: '${a!.isFavorite ? '★ ' : ''}${a!.symbol}', subtitle: a!.name }))} | value={suggestions.some((a) =&gt; a!.symbol === symbol) ? symbol : null} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:167](../../apps/mobile/src/features/trade-form.tsx#L167) Select | "Coincidencias" | onChange={(v) =&gt; { const m = lookup.matches.find((x) =&gt; x.symbol === v); if (!m) return; setSymbol(m.symbol); setAssetName(m.name); if (m.type && /ETF\|ETP/i.test(m.type)) setAssetType('ETF'); }}; options={lookup.matches.filter((m) =&gt; m.symb… [ver fuente] | value={null} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:189](../../apps/mobile/src/features/trade-form.tsx#L189) Chip | "Usar" | onPress={() =&gt; setPrice(lookup.quote!.price)} | selected={price === lookup.quote.price} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:194](../../apps/mobile/src/features/trade-form.tsx#L194) Select | "Tipo de activo" | onChange={(v) =&gt; v && setAssetType(v)}; options={[{ id: 'STOCK' as const, label: 'Acción' }, { id: 'ETF' as const, label: 'ETF' }]} | value={assetType} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:201](../../apps/mobile/src/features/trade-form.tsx#L201) Segmented | (sin etiqueta propia; texto/hijos o consumidor) | options={[ { value: 'quantity', label: 'Por cantidad' }, { value: 'amount', label: 'Por monto' }, ]}; onChange={setMode} | value={mode} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:214](../../apps/mobile/src/features/trade-form.tsx#L214) QuantityInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setQuantity} | value={quantity} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:218](../../apps/mobile/src/features/trade-form.tsx#L218) QuantityInput | "Monto a invertir" | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:224](../../apps/mobile/src/features/trade-form.tsx#L224) QuantityInput | "Precio por acción" | onChange={setPrice} | value={price} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:229](../../apps/mobile/src/features/trade-form.tsx#L229) Button | {'Vender todo (${formatQuantity(position.quantity)})'} | onPress={() =&gt; setQuantity(formatQuantity(position.quantity).replace(/,/g, ''))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:231](../../apps/mobile/src/features/trade-form.tsx#L231) MoneyInput | "Comisión" | onChange={setFees} | value={fees} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:235](../../apps/mobile/src/features/trade-form.tsx#L235) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={accountId} | NOT RUN |
| [apps/mobile/src/features/trade-form.tsx:239](../../apps/mobile/src/features/trade-form.tsx#L239) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |

### apps/mobile/src/features/transaction-form.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/transaction-form.tsx:191](../../apps/mobile/src/features/transaction-form.tsx#L191) Button | "Es el mismo" | onPress={() =&gt; (router.canGoBack() ? router.back() : router.replace('/'))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:192](../../apps/mobile/src/features/transaction-form.tsx#L192) Button | "Registrar otro" | onPress={save} | disabled={!amount}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:196](../../apps/mobile/src/features/transaction-form.tsx#L196) Button | "Guardar" | onPress={save} | disabled={!amount}; busy={busy} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:200](../../apps/mobile/src/features/transaction-form.tsx#L200) MoneyInput | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAmount} | value={amount} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:203](../../apps/mobile/src/features/transaction-form.tsx#L203) Chip | "Gasto" | onPress={() =&gt; setRefund(false)} | selected={!refund} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:204](../../apps/mobile/src/features/transaction-form.tsx#L204) Chip | "Reembolso" | onPress={() =&gt; setRefund(true)} | selected={refund} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:208](../../apps/mobile/src/features/transaction-form.tsx#L208) Input | {kind === 'INCOME' ? 'Nómina, cliente…' : 'Costco, Uber, Starbucks…'} | onChangeText={setMerchant} | value={merchant} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:211](../../apps/mobile/src/features/transaction-form.tsx#L211) CategoryPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={(id) =&gt; { setCategoryTouched(true); setCategoryId(id); }} | value={categoryId} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:223](../../apps/mobile/src/features/transaction-form.tsx#L223) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setAccountId} | value={accountId} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:228](../../apps/mobile/src/features/transaction-form.tsx#L228) Chip | "De contado" | onPress={() =&gt; setMonths(null)} | selected={months === null} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:230](../../apps/mobile/src/features/transaction-form.tsx#L230) Chip | {'${m} meses'} | onPress={() =&gt; setMonths(m)} | selected={months === m} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:237](../../apps/mobile/src/features/transaction-form.tsx#L237) AccountPicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setPayFrom} | value={payer} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:241](../../apps/mobile/src/features/transaction-form.tsx#L241) DatePicker | (sin etiqueta propia; texto/hijos o consumidor) | onChange={setDate} | value={date} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:244](../../apps/mobile/src/features/transaction-form.tsx#L244) Input | "#Etiqueta" | onChangeText={setTags} | value={tags} | NOT RUN |
| [apps/mobile/src/features/transaction-form.tsx:247](../../apps/mobile/src/features/transaction-form.tsx#L247) Input | "Opcional" | onChangeText={setNote} | value={note} | NOT RUN |

### apps/mobile/src/features/yield-tiers.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/features/yield-tiers.tsx:48](../../apps/mobile/src/features/yield-tiers.tsx#L48) IconButton | {'Quitar tramo ${i + 1}'} | onPress={() =&gt; onChange(drafts.filter((_, j) =&gt; j !== i))} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/yield-tiers.tsx:51](../../apps/mobile/src/features/yield-tiers.tsx#L51) MoneyInput | {'Hasta, tramo ${i + 1}'} | onChange={(v) =&gt; set(i, { upTo: v })} | value={d.upTo} | NOT RUN |
| [apps/mobile/src/features/yield-tiers.tsx:54](../../apps/mobile/src/features/yield-tiers.tsx#L54) Input | {'Tasa anual, tramo ${i + 1}'} | onChangeText={(t) =&gt; set(i, { rate: t.replace(/[^\d.,]/g, '').slice(0, 6) })} | value={d.rate} | NOT RUN |
| [apps/mobile/src/features/yield-tiers.tsx:66](../../apps/mobile/src/features/yield-tiers.tsx#L66) Button | {drafts.length === 0 ? 'Agregar tasa de rendimiento' : 'Agregar otro tramo'} | onPress={() =&gt; onChange([...drafts, { upTo: '', rate: '' }])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/features/yield-tiers.tsx:115](../../apps/mobile/src/features/yield-tiers.tsx#L115) Button | "Actualizar tasas" | onPress={onEdit} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/ErrorBoundary.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/ErrorBoundary.tsx:31](../../apps/mobile/src/ui/ErrorBoundary.tsx#L31) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; (Platform.OS === 'web' ? window.location.reload() : this.setState({ error: null }))} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/PasswordInput.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/PasswordInput.tsx:33](../../apps/mobile/src/ui/PasswordInput.tsx#L33) Input | {label} | onChangeText={onChangeText} | value={value} | NOT RUN |
| [apps/mobile/src/ui/PasswordInput.tsx:49](../../apps/mobile/src/ui/PasswordInput.tsx#L49) Pressable | {visible ? 'Ocultar ${label.toLowerCase()}' : 'Mostrar ${label.toLowerCase()}'} | onPress={() =&gt; setVisible((v) =&gt; !v)} | accessibilityState={{ selected: visible }} | NOT RUN |

### apps/mobile/src/ui/SienaAgentLauncher.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/SienaAgentLauncher.tsx:10](../../apps/mobile/src/ui/SienaAgentLauncher.tsx#L10) Pressable | "Abrir Siena Agent" | onPress={open} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/SienaLoader.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/SienaLoader.tsx:76](../../apps/mobile/src/ui/SienaLoader.tsx#L76) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; window.location.reload()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/SienaLoader.tsx:79](../../apps/mobile/src/ui/SienaLoader.tsx#L79) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; window.location.assign('/diag.html')} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/charts.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/charts.tsx:130](../../apps/mobile/src/ui/charts.tsx#L130) Pressable | {showTable ? 'Ocultar datos de ${title}' : 'Ver datos de ${title}'} | onPress={() =&gt; setShowTable((v) =&gt; !v)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:243](../../apps/mobile/src/ui/charts.tsx#L243) View | {accessibilityLabel} | onLayout={onLayout}; onStartShouldSetResponder={() =&gt; true}; onMoveShouldSetResponder={() =&gt; true}; onResponderTerminationRequest={() =&gt; true}; onResponderGrant={(e) =&gt; pick(e.nativeEvent.locationX)}; onResponderMove={(e) =&gt; pick(e.nativeEv… [ver fuente] | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:350](../../apps/mobile/src/ui/charts.tsx#L350) View | {accessibilityLabel} | onLayout={onLayout} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:385](../../apps/mobile/src/ui/charts.tsx#L385) Pressable | {'Ver ${grp.long}'} | onPress={() =&gt; setSel(gi)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:497](../../apps/mobile/src/ui/charts.tsx#L497) Circle | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setSel(s.key)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:499](../../apps/mobile/src/ui/charts.tsx#L499) Path | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; setSel(sel === s.key ? null : s.key)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/charts.tsx:522](../../apps/mobile/src/ui/charts.tsx#L522) Pressable | {'${s.label}: ${fmtPct(s.valueMinor)}, ${money(s.valueMinor)}'} | onPress={() =&gt; setSel(sel === s.key ? null : s.key)} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/copy-button.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/copy-button.tsx:15](../../apps/mobile/src/ui/copy-button.tsx#L15) Button | {copied ? copiedLabel : label} | onPress={() =&gt; { void Clipboard.setStringAsync(text).then(() =&gt; { hapticSuccess(); setCopied(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() =&gt; setCopied(false), 2500); }); }} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/feedback.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/feedback.tsx:51](../../apps/mobile/src/ui/feedback.tsx#L51) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; { toast.action!.onPress(); setToast(null); }} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/feedback.tsx:81](../../apps/mobile/src/ui/feedback.tsx#L81) Modal | (sin etiqueta propia; texto/hijos o consumidor) | onRequestClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/ui/feedback.tsx:84](../../apps/mobile/src/ui/feedback.tsx#L84) Pressable | "Cerrar" | onPress={onClose} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/feedback.tsx:125](../../apps/mobile/src/ui/feedback.tsx#L125) Sheet | {title} | onClose={onClose} | visible={visible} | NOT RUN |
| [apps/mobile/src/ui/feedback.tsx:127](../../apps/mobile/src/ui/feedback.tsx#L127) Button | {confirmLabel} | onPress={onConfirm} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/feedback.tsx:128](../../apps/mobile/src/ui/feedback.tsx#L128) Button | "Cancelar" | onPress={onClose} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/money.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/money.tsx:108](../../apps/mobile/src/ui/money.tsx#L108) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; input.current?.focus()} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/money.tsx:137](../../apps/mobile/src/ui/money.tsx#L137) TextInput | {accessibilityLabel} | onFocus={() =&gt; setFocused(true)}; onBlur={() =&gt; setFocused(false)}; onChangeText={(text) =&gt; { const edit = applyAmountEdit(formatted, text, { decimals, allowNegative }); // Typing at the end (the usual case) leaves the caret alone; only a /… [ver fuente] | value={formatted} | NOT RUN |
| [apps/mobile/src/ui/money.tsx:172](../../apps/mobile/src/ui/money.tsx#L172) Input | {accessibilityLabel} | onChangeText={(t) =&gt; onChange(t.replace(/[^0-9.]/g, ''))} | value={value} | NOT RUN |

### apps/mobile/src/ui/primitives.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/primitives.tsx:84](../../apps/mobile/src/ui/primitives.tsx#L84) IconButton | "Volver" | onPress={goBack} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:132](../../apps/mobile/src/ui/primitives.tsx#L132) Pressable | {accessibilityLabel} | onPress={onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:163](../../apps/mobile/src/ui/primitives.tsx#L163) Pressable | {label} | onPress={onPress} | disabled={disabled \|\| busy}; accessibilityState={{ disabled: !!disabled \|\| !!busy }} | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:196](../../apps/mobile/src/ui/primitives.tsx#L196) Pressable | {label} | onPress={onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:222](../../apps/mobile/src/ui/primitives.tsx#L222) TextInput | (sin etiqueta propia; texto/hijos o consumidor) | Sin callback explícito; delegado | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:250](../../apps/mobile/src/ui/primitives.tsx#L250) Pressable | {label} | onPress={onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:285](../../apps/mobile/src/ui/primitives.tsx#L285) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; onChange(o.value)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:364](../../apps/mobile/src/ui/primitives.tsx#L364) Pressable | {accessibilityLabel ?? title} | accessibilityActions={accessibilityActions}; onAccessibilityAction={onAccessibilityAction ? (e) =&gt; onAccessibilityAction(e.nativeEvent.actionName) : undefined}; onPress={onPress}; onLongPress={onLongPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:389](../../apps/mobile/src/ui/primitives.tsx#L389) Pressable | (sin etiqueta propia; texto/hijos o consumidor) | onPress={action.onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:402](../../apps/mobile/src/ui/primitives.tsx#L402) Button | {action.label} | onPress={action.onPress} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/primitives.tsx:430](../../apps/mobile/src/ui/primitives.tsx#L430) Switch | {accessibilityLabel} | onValueChange={onValueChange} | disabled={disabled}; value={value} | NOT RUN |

### apps/mobile/src/ui/pull-refresh.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/pull-refresh.tsx:111](../../apps/mobile/src/ui/pull-refresh.tsx#L111) RefreshControl | (sin etiqueta propia; texto/hijos o consumidor) | onRefresh={() =&gt; void run()} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/select.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/select.tsx:21](../../apps/mobile/src/ui/select.tsx#L21) Pressable | {'${label}: ${text ?? 'sin elegir'}. Toca para ver las opciones'} | onPress={onPress} | disabled={disabled} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:39](../../apps/mobile/src/ui/select.tsx#L39) Pressable | {option.label} | onPress={onPress} | accessibilityState={{ selected, checked: selected }} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:89](../../apps/mobile/src/ui/select.tsx#L89) Trigger | {label} | onPress={() =&gt; setOpen(true)} | disabled={disabled} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:90](../../apps/mobile/src/ui/select.tsx#L90) Sheet | {title ?? label} | onClose={() =&gt; setOpen(false)} | visible={open} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:91](../../apps/mobile/src/ui/select.tsx#L91) OptionRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; pick(null)} | selected={value === null} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:93](../../apps/mobile/src/ui/select.tsx#L93) OptionRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; pick(o.id)} | selected={o.id === value} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:121](../../apps/mobile/src/ui/select.tsx#L121) Trigger | {label} | onPress={() =&gt; setOpen(true)} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/select.tsx:122](../../apps/mobile/src/ui/select.tsx#L122) Sheet | {title ?? label} | onClose={() =&gt; setOpen(false)} | visible={open} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:124](../../apps/mobile/src/ui/select.tsx#L124) OptionRow | (sin etiqueta propia; texto/hijos o consumidor) | onPress={() =&gt; onChange(value.includes(o.id) ? value.filter((x) =&gt; x !== o.id) : [...value, o.id])} | selected={value.includes(o.id)} | NOT RUN |
| [apps/mobile/src/ui/select.tsx:126](../../apps/mobile/src/ui/select.tsx#L126) Button | "Quitar selección" | onPress={() =&gt; onChange([])} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/select.tsx:127](../../apps/mobile/src/ui/select.tsx#L127) Button | "Listo" | onPress={() =&gt; setOpen(false)} | Sin guard propio | NOT RUN |

### apps/mobile/src/ui/surfaces.tsx

| Línea / componente | Etiqueta, entrada u opciones | Acción / eventos | Estado declarado | Resultado |
|---|---|---|---|---|
| [apps/mobile/src/ui/surfaces.tsx:79](../../apps/mobile/src/ui/surfaces.tsx#L79) View | (sin etiqueta propia; texto/hijos o consumidor) | onLayout={onLayout} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/surfaces.tsx:85](../../apps/mobile/src/ui/surfaces.tsx#L85) Pressable | {accessibilityLabel} | onPress={onPress}; onLayout={onLayout} | Sin guard propio | NOT RUN |
| [apps/mobile/src/ui/surfaces.tsx:192](../../apps/mobile/src/ui/surfaces.tsx#L192) Pressable | {accessibilityLabel} | onPress={onPress} | Sin guard propio | NOT RUN |

## Controles de login web separados de Expo

/login/ usa fragmentos #forgot, #request, #join, #signup, #reset, #invite y confirmación email según router login.js. Un fragmento es vista, no endpoint.

| Vista | Acciones y controles | API/validación/persistencia | Pruebas candidatas / estado |
|---|---|---|---|
| Login | Correo, password, revelar, TOTP/recovery, Entrar, passkey, olvidé, solicitar | POST /api/auth/v1/login; /passkeys/login/options y /verify; cookie HttpOnly; cuenta/credenciales servidor | login, passkeys, session-blip; NOT RUN aquí |
| Solicitud | Nombre/email/mensaje, solicitar, solicitar de nuevo, volver | POST /access-requests; feedback genérico, solicitudes relay | access-request; NOT RUN aquí |
| Registro / enlace grupo | Nombre/email/password/confirmar, revelar, crear cuenta | /signup-status, /join/check, /signup, /signup/verify; cuotas/caducidad servidor | beta-signup, accounts-shared-browser; NOT RUN aquí |
| Recuperar | Email, enviar, reenviar, otrocorreo, volver | /password/forgot; respuesta no enumera existencia; POST reset/check y reset | forgot-sent; NOT RUN aquí |
| Invitación | Email readonly, nombre/password/confirmar, aceptar | /invites/check y /invites/accept | access-request; NOT RUN aquí |

Fuente exacta: [login HTML](../../deploy/siena/login/index.html#L21), [callbacks login](../../deploy/siena/login/login.js#L10). Inputs label-for explícitos, role alert/status y focus al cambiar vista sí existen; no extrapolar a la PWA.

## Dependencias y flujos administrativos

Administración → usuarios/solicitudes/invitaciones, grupos, apertura de registro, feedback, pausa/test/cuotas/estadísticas IA, estado de servidor, logs/retención/limpieza, ventas y códigos promocionales. Componentes exactos en app/admin.tsx y features/admin.tsx inventariados arriba. admin no contiene pantalla de transacciones de otro usuario; esto no prueba por sí solo ausencia de accesos indirectos (ver03).

- /users: editar nombre/email/plan/rol admin, límites/bloqueosIA, inactivar/eliminar, resetlink; solicitudes aprobar/rechazar/masivo; invitaciones crear/copiar/revocar.
- /group-links: generar enlace con cupo/caducidad, copiar/revocar.
- /logs: filtros categoría/severidad, abrir/copiarregistro, erroresrecientes, Ver más, retención, simular/ejecutarlimpieza, holds/export/purge según acciones declaradas. Logs no son ledger ni backup.
- /feedback-inbox: filtrosestado/tipo, detalle y actualizarestado.
- /sales: periodos y fuentes facturación; no son finanzas personales.
- /promo-codes: crear/copy/revoke según endpoints y controles.
- /account, /sessions: perfil, credenciales/TOTP/passkeys/dispositivos, rotación y revocaciónpropia; no confundir con rolesglobales.

## Registro de endpoints reales

Fuente canónica del registro backend es apps/relay/src/app.ts. Se conserva cada guard estático path y cada patrón dinámico; algunos guards son prefijos/validación y no endpointindependiente. Esto evita inventar un framework de rutas inexistente. Métodos se muestran solo si están en el guard. Cada match debe combinarse con auth y readJson de su rama y consumidores arriba.

| Archivo/línea | Guard real | Resultado |
|---|---|---|
| [apps/relay/src/app.ts:607](../../apps/relay/src/app.ts#L607) | if ((path === '${PREFIX}/health' \|\| path === '${MARKET}/health' \|\| path === '${AI}/health') && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:613](../../apps/relay/src/app.ts#L613) | if (path === '${AUTH}/billing/mercadopago/webhook' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:628](../../apps/relay/src/app.ts#L628) | if (path === '${AUTH}/billing/webhook' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:640](../../apps/relay/src/app.ts#L640) | if (path === '${PREFIX}/transactions' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:696](../../apps/relay/src/app.ts#L696) | if (path === '${PREFIX}/devices' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:720](../../apps/relay/src/app.ts#L720) | if (path === '${SYNC}/join' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:767](../../apps/relay/src/app.ts#L767) | if (path === '${AUTH}/login' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:782](../../apps/relay/src/app.ts#L782) | if (path === '${AUTH}/passkeys/login/options' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:798](../../apps/relay/src/app.ts#L798) | if (path === '${AUTH}/passkeys/login/verify' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:841](../../apps/relay/src/app.ts#L841) | if (path === '${AUTH}/devices/login' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:855](../../apps/relay/src/app.ts#L855) | if (path === '${AUTH}/password/forgot' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:860](../../apps/relay/src/app.ts#L860) | if (path === '${AUTH}/password/reset/check' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:865](../../apps/relay/src/app.ts#L865) | if (path === '${AUTH}/password/reset' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:871](../../apps/relay/src/app.ts#L871) | if (path === '${AUTH}/access-requests' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:877](../../apps/relay/src/app.ts#L877) | if (path === '${AUTH}/signup-status' && method === 'GET') return send(res, 200, { open: accounts.openSignup().open }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:878](../../apps/relay/src/app.ts#L878) | if (path === '${AUTH}/join/check' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:883](../../apps/relay/src/app.ts#L883) | if (path === '${AUTH}/signup' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:891](../../apps/relay/src/app.ts#L891) | if (path === '${AUTH}/signup/verify' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:899](../../apps/relay/src/app.ts#L899) | if (path === '${AUTH}/invites/check' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:904](../../apps/relay/src/app.ts#L904) | if (path === '${AUTH}/invites/accept' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:914](../../apps/relay/src/app.ts#L914) | if (path === '${AUTH}/check' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:933](../../apps/relay/src/app.ts#L933) | if (path === '${AUTH}/me' && method === 'GET' && store.userCount() === 0 && !req.headers.authorization && !readCookie(req, cookieName)) { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:940](../../apps/relay/src/app.ts#L940) | if (path === '${AUTH}/logout' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:947](../../apps/relay/src/app.ts#L947) | if (device.space_id && !path.startsWith('${SYNC}/spaces/${device.space_id}/')) throw new HttpError(403, 'forbidden', 'Este dispositivo solo tiene acceso a su espacio compartido'); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:955](../../apps/relay/src/app.ts#L955) | if (path.startsWith('${AGENT}/')) { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:960](../../apps/relay/src/app.ts#L960) | if(path.startsWith('${AGENT}/advanced/')&&method==='POST'){ | NOT RUN por catálogo |
| [apps/relay/src/app.ts:974](../../apps/relay/src/app.ts#L974) | if(path.startsWith('${AGENT}/chat/')&&method==='POST'){ | NOT RUN por catálogo |
| [apps/relay/src/app.ts:996](../../apps/relay/src/app.ts#L996) | if(path.startsWith('${AGENT}/monitoring/')&&method==='POST'){ | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1012](../../apps/relay/src/app.ts#L1012) | if(path.startsWith('${AGENT}/opportunities/')&&method==='POST'){ | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1024](../../apps/relay/src/app.ts#L1024) | if ((path === '${AGENT}/thematic/preview' \|\| path === '${AGENT}/thematic/analyze') && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1034](../../apps/relay/src/app.ts#L1034) | if (path.startsWith('${AGENT}/thesis/') && path !== '${AGENT}/thesis/commit' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1057](../../apps/relay/src/app.ts#L1057) | if (path === '${AGENT}/thesis/commit' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1062](../../apps/relay/src/app.ts#L1062) | if (path.startsWith('${AGENT}/portfolio/') && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1064](../../apps/relay/src/app.ts#L1064) | if (!['preview','analyze','history','proposals'].some((n) =&gt; path === '${AGENT}/portfolio/${n}')) throw new HttpError(404, 'not_found', 'No encontrado'); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1082](../../apps/relay/src/app.ts#L1082) | if (path.startsWith('${AGENT}/research/') && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1084](../../apps/relay/src/app.ts#L1084) | if (!['preview', 'analyze', 'history'].some((name) =&gt; path === '${AGENT}/research/${name}')) throw new HttpError(404, 'not_found', 'No encontrado'); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1087](../../apps/relay/src/app.ts#L1087) | if (path === '${AGENT}/research/history') return send(res, 200, { reports: evidence.listResearch(input.assetId, input.selection) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1088](../../apps/relay/src/app.ts#L1088) | if (path === '${AGENT}/research/analyze' && !limiter.allow('research-ai:${me.id}', 3, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiados análisis'); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1101](../../apps/relay/src/app.ts#L1101) | if (path === '${AGENT}/proposals' && method === 'GET') return send(res, 200, { proposals: evidence.listProposals().filter((p) =&gt; url.searchParams.get('schemaVersion') === '3' \|\| !('schemaVersion' in p)) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1102](../../apps/relay/src/app.ts#L1102) | const match = /^\/api\/agent\/v1\/proposals\/([A-Za-z0-9_-]{1,64})\/decision$/.exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1118](../../apps/relay/src/app.ts#L1118) | if (path === '${AUTH}/passkeys' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1122](../../apps/relay/src/app.ts#L1122) | if (path === '${AUTH}/passkeys/register/options' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1141](../../apps/relay/src/app.ts#L1141) | if (path === '${AUTH}/passkeys/register/verify' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1174](../../apps/relay/src/app.ts#L1174) | const pk = new RegExp('^${AUTH}/passkeys/([A-Za-z0-9_-]{16,512})$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1180](../../apps/relay/src/app.ts#L1180) | if (path === '${AUTH}/me' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1183](../../apps/relay/src/app.ts#L1183) | if (path.startsWith('${AUTH}/account') \|\| path.startsWith('${AUTH}/users') \|\| path === '${AUTH}/settings/shortcut' \|\| path.startsWith('${AUTH}/settings/ai') \|\| path.startsWith('${AUTH}/promo-codes') \|\| path.startsWith('${AUTH}/group-invites') \|\| path === '${AUTH}/server-status' \|\| path.startsWith('${AUTH}/billing') \|\| path === '${AUTH}/settings/signup' \|\| path === '${AUTH}/settings/mail' \|\| path.startsWith('${AUTH}/feedback') \|\| path.startsWith('${AUTH}/logs') \|\| path === '${AUTH}/client-log') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1185](../../apps/relay/src/app.ts#L1185) | if (path === '${AUTH}/account/password' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1189](../../apps/relay/src/app.ts#L1189) | if (path === '${AUTH}/account' && method === 'PATCH') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1196](../../apps/relay/src/app.ts#L1196) | if (path === '${AUTH}/account/2fa/setup' && method === 'POST') return send(res, 200, { ok: true, ...accounts.totpSetup(me) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1197](../../apps/relay/src/app.ts#L1197) | if (path === '${AUTH}/account/2fa/enable' && method === 'POST') return send(res, 200, { ok: true, ...(await accounts.totpEnable(me, await readJson(req), at, device.id)) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1198](../../apps/relay/src/app.ts#L1198) | if (path === '${AUTH}/account/2fa/disable' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1203](../../apps/relay/src/app.ts#L1203) | if (path === '${AUTH}/account/tour-done' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1208](../../apps/relay/src/app.ts#L1208) | if (path === '${AUTH}/client-log' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1223](../../apps/relay/src/app.ts#L1223) | if (path === '${AUTH}/account/redeem' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1229](../../apps/relay/src/app.ts#L1229) | if (path === '${AUTH}/feedback' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1258](../../apps/relay/src/app.ts#L1258) | if (path === '${AUTH}/billing' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1279](../../apps/relay/src/app.ts#L1279) | if (path === '${AUTH}/billing/checkout' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1291](../../apps/relay/src/app.ts#L1291) | if (path === '${AUTH}/billing/portal' && method === 'POST') return send(res, 200, await payments.portal(me)); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1295](../../apps/relay/src/app.ts#L1295) | if (path === '${AUTH}/logs' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1313](../../apps/relay/src/app.ts#L1313) | if (path === '${AUTH}/logs/stats' && method === 'GET') return send(res, 200, { ...store.logs.stats(), labels: CATEGORY_LABELS }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1314](../../apps/relay/src/app.ts#L1314) | if (path === '${AUTH}/logs/runs' && method === 'GET') return send(res, 200, { runs: store.logs.runs(30) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1315](../../apps/relay/src/app.ts#L1315) | if (path === '${AUTH}/logs/maintenance' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1323](../../apps/relay/src/app.ts#L1323) | if (path === '${AUTH}/logs/retention' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1331](../../apps/relay/src/app.ts#L1331) | if (path === '${AUTH}/logs/holds' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1342](../../apps/relay/src/app.ts#L1342) | const holdMatch = new RegExp('^${AUTH}/logs/holds/(\\d{1,9})$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1348](../../apps/relay/src/app.ts#L1348) | if (path === '${AUTH}/logs/export' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1354](../../apps/relay/src/app.ts#L1354) | if (path === '${AUTH}/logs/audit-purge' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1361](../../apps/relay/src/app.ts#L1361) | if (path === '${AUTH}/billing/sales' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1366](../../apps/relay/src/app.ts#L1366) | if (path === '${AUTH}/server-status' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1391](../../apps/relay/src/app.ts#L1391) | if (path === '${AUTH}/users' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1405](../../apps/relay/src/app.ts#L1405) | const subs = new RegExp('^${AUTH}/users/([A-Za-z0-9_-]{1,64})/subscriptions$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1411](../../apps/relay/src/app.ts#L1411) | if (path === '${AUTH}/group-invites' && method === 'GET') return send(res, 200, { links: accounts.groupInvites(at), mail: !!options.sendMail }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1412](../../apps/relay/src/app.ts#L1412) | if (path === '${AUTH}/group-invites' && method === 'POST') return send(res, 201, { ok: true, link: accounts.createGroupInvite(me, await readJson(req), at) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1413](../../apps/relay/src/app.ts#L1413) | const gm = new RegExp('^${AUTH}/group-invites/(sgi_[A-Za-z0-9_-]{43})$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1420](../../apps/relay/src/app.ts#L1420) | if (path === '${AUTH}/settings/signup' && method === 'GET') return send(res, 200, accounts.openSignup()); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1421](../../apps/relay/src/app.ts#L1421) | if (path === '${AUTH}/settings/signup' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1431](../../apps/relay/src/app.ts#L1431) | if (path === '${AUTH}/settings/mail' && method === 'GET') return send(res, 200, mailSettings()); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1432](../../apps/relay/src/app.ts#L1432) | if (path === '${AUTH}/settings/mail' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1446](../../apps/relay/src/app.ts#L1446) | if (path === '${AUTH}/feedback' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1463](../../apps/relay/src/app.ts#L1463) | const fm = new RegExp('^${AUTH}/feedback/([0-9a-f-]{36})(/image)?$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1479](../../apps/relay/src/app.ts#L1479) | if (path === '${AUTH}/promo-codes' && method === 'GET') return send(res, 200, { codes: store.promoCodes().map((r) =&gt; publicPromo(r, at.slice(0, 10))) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1480](../../apps/relay/src/app.ts#L1480) | if (path === '${AUTH}/promo-codes' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1484](../../apps/relay/src/app.ts#L1484) | const pm = new RegExp('^${AUTH}/promo-codes/([A-Z0-9-]{4,32})$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1491](../../apps/relay/src/app.ts#L1491) | if (path === '${AUTH}/settings/ai-stats' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1511](../../apps/relay/src/app.ts#L1511) | if (path === '${AUTH}/settings/ai-test' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1526](../../apps/relay/src/app.ts#L1526) | if (path === '${AUTH}/settings/ai-pause' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1534](../../apps/relay/src/app.ts#L1534) | if (path === '${AUTH}/settings/ai' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1542](../../apps/relay/src/app.ts#L1542) | if (path === '${AUTH}/settings/shortcut' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1548](../../apps/relay/src/app.ts#L1548) | if (path === '${AUTH}/users/invites' && method === 'POST') return send(res, 201, { ok: true, ...accounts.invite(me, await readJson(req), at) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1549](../../apps/relay/src/app.ts#L1549) | if (path === '${AUTH}/users/invites/cancel' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1554](../../apps/relay/src/app.ts#L1554) | if (path === '${AUTH}/users/requests/approve-all' && method === 'POST') return send(res, 200, { ok: true, ...accounts.approveAllAccess(me, at) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1555](../../apps/relay/src/app.ts#L1555) | const rm = new RegExp('^${AUTH}/users/requests/([0-9a-f-]{36})/(approve\|reject)$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1561](../../apps/relay/src/app.ts#L1561) | const um = new RegExp('^${AUTH}/users/([0-9a-f-]{36})(/reset-link)?$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1576](../../apps/relay/src/app.ts#L1576) | if (path === '${AUTH}/sessions' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1588](../../apps/relay/src/app.ts#L1588) | const sess = new RegExp('^${AUTH}/sessions/([0-9a-f-]{36})$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1598](../../apps/relay/src/app.ts#L1598) | if (path === '${AUTH}/sessions/current/rotate' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1606](../../apps/relay/src/app.ts#L1606) | if (path === '${AUTH}/erase' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1614](../../apps/relay/src/app.ts#L1614) | if (path === '${AUTH}/events' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1627](../../apps/relay/src/app.ts#L1627) | if (path.startsWith('${DATA}/')) { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1631](../../apps/relay/src/app.ts#L1631) | if (path === '${DATA}/status' && method === 'GET') return send(res, 200, { ...store.accountRowsStatus(userId), supportedTables: ACCOUNT_TABLES, supportedCapabilities: [ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY, ACCOUNT_IDENTITY_CAPABILITY, ACCOUNT_PORTFOLIO_CAPABILITY, ACCOUNT_THESIS_CAPABILITY, ACCOUNT_SCOUT_CAPABILITY, ACCOUNT_INTELLIGENCE_CAPABILITY] }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1632](../../apps/relay/src/app.ts#L1632) | if (path === '${DATA}/rows' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1660](../../apps/relay/src/app.ts#L1660) | if (path === '${DATA}/rows' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1688](../../apps/relay/src/app.ts#L1688) | if (path === '${DATA}/verify' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1699](../../apps/relay/src/app.ts#L1699) | if (path.startsWith('${SYNC}/')) { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1701](../../apps/relay/src/app.ts#L1701) | if (path === '${SYNC}/spaces' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1707](../../apps/relay/src/app.ts#L1707) | const sm = new RegExp('^${SYNC}/spaces/([0-9a-f-]{36})(/.*)$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1779](../../apps/relay/src/app.ts#L1779) | if (path === '${AI}/usage' && method === 'GET') return send(res, 200, { ...usageOf(aiUser, store, now(), timeZone), available: !!options.ai, plans: quotas(store) }); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1780](../../apps/relay/src/app.ts#L1780) | if (path.startsWith('${AI}/') && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1829](../../apps/relay/src/app.ts#L1829) | if (path.startsWith('${MARKET}/') && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1834](../../apps/relay/src/app.ts#L1834) | if (path === '${MARKET}/quotes') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1840](../../apps/relay/src/app.ts#L1840) | if (path === '${MARKET}/chart') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1848](../../apps/relay/src/app.ts#L1848) | if (path === '${MARKET}/search') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1853](../../apps/relay/src/app.ts#L1853) | if (path === '${MARKET}/fx') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1866](../../apps/relay/src/app.ts#L1866) | if (path === '${PREFIX}/devices/push-token' && method === 'PUT') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1872](../../apps/relay/src/app.ts#L1872) | if (path === '${PREFIX}/integrations' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1882](../../apps/relay/src/app.ts#L1882) | const m = new RegExp('^${PREFIX}/integrations/([0-9a-f-]{36})(/token\|/test)?$').exec(path); | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1912](../../apps/relay/src/app.ts#L1912) | if (path === '${PREFIX}/inbox' && method === 'GET') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1917](../../apps/relay/src/app.ts#L1917) | if (path === '${PREFIX}/inbox/ack' && method === 'POST') { | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1962](../../apps/relay/src/app.ts#L1962) | if (!path.startsWith('/api/')) return; | NOT RUN por catálogo |
| [apps/relay/src/app.ts:1965](../../apps/relay/src/app.ts#L1965) | const ai = path.startsWith(AGENT) \|\| path.startsWith(AI); | NOT RUN por catálogo |

## Diagnóstico fuera del router y enlaces a resultados

`/diag.html` (apps/mobile/public/diag.html y diag.js) muestra capacidades de navegador, almacenamiento y diagnóstico local, botones Borrar registro y Abrir Siena; no es Administración ni pantalla financiera. `/healthz`, `/boot.js`, `/sw.js`, manifest e iconos son recursos operativos, no pantallas Expo. `+not-found.tsx` es el fallback. Los resultados reales, capturas y entorno se consultan en [02_AUDITORIA_FUNCIONAL_QA](02_AUDITORIA_FUNCIONAL_QA.md) y [09_MATRIZ_COMPLETA_DE_PRUEBAS](09_MATRIZ_COMPLETA_DE_PRUEBAS.md).

## Compleción y límites

Se inventariaron 96 archivos de ruta/layout y 1234 declaraciones de interacción en 131 archivos UI/feature/ruta. La extracción AST no sustituye ejecución de cada instancia dinámica ni enumera eventos de dependencias externas. Las acciones de HTMLlogin están cubiertas por vista y fuente; las condiciones runtime, combinaciones de datos, roles y navegación por teclado siguen a la matriz09. No existe evidencia para declarar 'todas las funcionalidades verificadas'.

## Verificación runtime parcial añadida al inventario

El probe `/tmp/siena-audit-ux/probe.cjs` se ejecutó contra PWA aislada con datos sintéticos. No convierte el catálogo estático completo en PASS:

| Ruta / componente / acción | Resultado observado | Estado específico | Evidencia |
|---|---|---|---|
| /accounts/new / AccountForm / identificar input Nombre por label visible | Nombre visual no asociado: atributos label ausentes, labels=[], getByRole textbox nombre Nombre=0, ambos perfiles | FAIL UX-001 para este campo | 08 UX-R01/R02, /tmp/siena-audit-ux/results.json |
| /accounts/new / Select / abrir Tipo de cuenta | Sheet con1 dialog, sin overflow horizontal, foco inicial Cerrar | PASS apertura en móvil claro/escritorio oscuro; teclado/focus trap pendiente | 08 UX-R05 y capturas |
| /settings / Screen ScrollView / gestos touch | ScrollTop0→1712=max en Chromium390×844 touch | PASS de esta ruta/contexto; no Safari real | 08 UX-R03 |
| /settings / Screen ScrollView / wheel escritorio | ScrollTop0→1326=max en oscuro1440×1000 | PASS de esta ruta/contexto | 08 UX-R04 |

La clasificación de funcionalidades completas sigue limitada: no se guardó una cuenta desde el formulario auditado ni se ejecutó toda la matriz de botones/roles. Ver02/09 para alertas, backup y otros flujos de la auditoría principal.


## Inventario de schema ejecutado sobre bases vacías aisladas

Se inicializaron por primera vez **dos bases SQLite en memoria**, sin usuarios ni información real, usando `migrate(openNodeSqlite())` y `new RelayStore(':memory:')` del commit auditado. Se consultó sqlite_master, PRAGMA table_info/foreign_key_list/index_list. Esto verifica qué schema crea el código aquí; **no verifica el schema ni datos del VPS**. No se aplicaron migraciones a una base existente ni se cambiaron archivos del producto. Reproducción temporal:/tmp/siena-audit-schema.ts y .mjs; salida:/tmp/siena-audit-schema.json.

PostgresDDL de infra/postgres/migrations y verify-isolation.sql es infraestructura de referencia/alternativa; no se ejecutó ni implica que el relay SQLite use RLS de Postgres. Autorización y aislamiento reales deben seguir las capas03/04.

### ledger: 27 tablas creadas

| Tabla | Columnas (PK/NOT NULL) | Relaciones declaradas | Índices declarados |
|---|---|---|---|
| accounts | id [PK], workspace_id [NN], created_by [NN], name [NN], type [NN], currency [NN], opening_balance_minor [NN], archived_at, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, include_in_liquidity [NN], institution, last4, credit_limit_minor, statement_day, payment_due_day, notes, purpose, target_minor, due_on, installment_minor, interest_rate_bps, interest_vat [NN], interest_vat_bps, yield_tiers, yield_rates_on, goal_account_ids [NN], lend_rate_bps, lend_period, lend_start_on, lend_periods_charged [NN], lend_interest_minor [NN] | (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_accounts_2 [UNIQUE], sqlite_autoindex_accounts_1 [UNIQUE] |
| assets | id [PK], workspace_id [NN], created_by [NN], symbol [NN], name [NN], asset_type [NN], currency [NN], exchange, isin, is_favorite [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, identity | (workspace_id) → workspaces(id) DELETE:NO ACTION | assets_listing [UNIQUE], sqlite_autoindex_assets_2 [UNIQUE], sqlite_autoindex_assets_1 [UNIQUE] |
| audit_events | id [PK], workspace_id [NN], actor_user_id [NN], action [NN], entity_type [NN], entity_id [NN], principal_kind [NN], at [NN] | (workspace_id) → workspaces(id) DELETE:NO ACTION | audit_events_workspace, sqlite_autoindex_audit_events_1 [UNIQUE] |
| budgets | id [PK], workspace_id [NN], created_by [NN], name [NN], scope [NN], category_ids [NN], amount_minor [NN], period [NN], custom_start, custom_end, alert_thresholds [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, starts_on, closed_on, recurring | (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_budgets_2 [UNIQUE], sqlite_autoindex_budgets_1 [UNIQUE] |
| categories | id [PK], workspace_id [NN], created_by [NN], name [NN], kind [NN], parent_id, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, icon [NN], color [NN], sort_order [NN] | (workspace_id,parent_id) → categories(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_categories_2 [UNIQUE], sqlite_autoindex_categories_1 [UNIQUE] |
| exchange_rates | id [PK], workspace_id [NN], created_by [NN], currency [NN], rate [NN], effective_on [NN], source [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, base_currency | (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_exchange_rates_2 [UNIQUE], sqlite_autoindex_exchange_rates_1 [UNIQUE] |
| investment_risk_policies | id [PK], workspace_id [NN], created_by [NN], account_ids [NN], base_currency [NN], max_single_position_bps [NN], max_sector_exposure_bps [NN], max_high_risk_exposure_bps [NN], reserve [NN], risk_tolerance [NN], origin [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id) → workspaces(id) DELETE:NO ACTION | investment_risk_policies_scope, sqlite_autoindex_investment_risk_policies_2 [UNIQUE], sqlite_autoindex_investment_risk_policies_1 [UNIQUE] |
| investment_strategies | id [PK], workspace_id [NN], created_by [NN], account_id, asset_id [NN], strategy [NN], time_horizon [NN], target_return, max_position_size_bps [NN], risk_level [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, target_allocation_bps, effective_thesis_id | (workspace_id,asset_id) → assets(workspace_id,id) DELETE:NO ACTION; (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | investment_strategies_position [UNIQUE], sqlite_autoindex_investment_strategies_2 [UNIQUE], sqlite_autoindex_investment_strategies_1 [UNIQUE] |
| investment_theses | id [PK], workspace_id [NN], created_by [NN], strategy_id [NN], account_id, asset_id [NN], entry_price, initial_position_size_minor, currency [NN], investment_reasons [NN], bull_case [NN], base_case [NN], bear_case [NN], risks [NN], invalidation_conditions [NN], target_prices [NN], review_events [NN], notes, status [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, thesis_details | (workspace_id,asset_id) → assets(workspace_id,id) DELETE:NO ACTION; (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id,strategy_id) → investment_strategies(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | investment_theses_asset, sqlite_autoindex_investment_theses_2 [UNIQUE], sqlite_autoindex_investment_theses_1 [UNIQUE] |
| investment_thesis_revisions | id [PK], workspace_id [NN], thesis_id [NN], revision_number [NN], body [NN], created_by [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,thesis_id) → investment_theses(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | investment_thesis_revisions_timeline, sqlite_autoindex_investment_thesis_revisions_2 [UNIQUE], sqlite_autoindex_investment_thesis_revisions_1 [UNIQUE] |
| investment_transactions | id [PK], workspace_id [NN], created_by [NN], type [NN], account_id [NN], asset_id, quantity, unit_price, gross_amount_minor [NN], fees_minor [NN], split_numerator, split_denominator, currency [NN], occurred_at [NN], occurred_on [NN], note, source [NN], exchange_rate, base_amount_minor, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,asset_id) → assets(workspace_id,id) DELETE:NO ACTION; (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | investment_transactions_workspace, sqlite_autoindex_investment_transactions_2 [UNIQUE], sqlite_autoindex_investment_transactions_1 [UNIQUE] |
| merchant_rules | id [PK], workspace_id [NN], created_by [NN], pattern [NN], normalized_merchant [NN], category_id, source [NN], hits [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,category_id) → categories(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_merchant_rules_3 [UNIQUE], sqlite_autoindex_merchant_rules_2 [UNIQUE], sqlite_autoindex_merchant_rules_1 [UNIQUE] |
| monitoring_rules | id [PK], workspace_id [NN], version [NN], body [NN], updated_at [NN], deleted_at | (workspace_id) → workspaces(id) DELETE:NO ACTION | monitoring_rules_workspace, sqlite_autoindex_monitoring_rules_1 [UNIQUE] |
| notifications | id [PK], workspace_id [NN], created_by [NN], recipient_user_id [NN], type [NN], title [NN], message [NN], read_at, related_entity_type, related_entity_id, metadata [NN], dedupe_key, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,recipient_user_id) → workspace_members(workspace_id,user_id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | notifications_inbox, notifications_dedupe [UNIQUE], sqlite_autoindex_notifications_2 [UNIQUE], sqlite_autoindex_notifications_1 [UNIQUE] |
| price_snapshots | id [PK], workspace_id [NN], created_by [NN], asset_id [NN], unit_price [NN], currency [NN], as_of [NN], source [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,asset_id) → assets(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_price_snapshots_2 [UNIQUE], sqlite_autoindex_price_snapshots_1 [UNIQUE] |
| recurring_rules | id [PK], workspace_id [NN], created_by [NN], name [NN], type [NN], amount_minor [NN], currency [NN], account_id [NN], destination_account_id, category_id, merchant_name, frequency [NN], interval [NN], start_on [NN], end_on, day_of_month, is_subscription [NN], is_active [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, auto_post [NN], auto_post_since, installment_months | (workspace_id,category_id) → categories(workspace_id,id) DELETE:NO ACTION; (workspace_id,destination_account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_recurring_rules_2 [UNIQUE], sqlite_autoindex_recurring_rules_1 [UNIQUE] |
| saved_opportunities | id [PK], workspace_id [NN], asset_id [NN], category [NN], state [NN], body [NN], created_at [NN], updated_at [NN], deleted_at | (workspace_id,asset_id) → assets(workspace_id,id) DELETE:NO ACTION | saved_opportunities_visibility, saved_opportunities_active [UNIQUE], sqlite_autoindex_saved_opportunities_2 [UNIQUE], sqlite_autoindex_saved_opportunities_1 [UNIQUE] |
| schema_migrations | version [PK], name [NN], applied_at [NN] | Sin FK declarada | Ninguno listado por PRAGMA |
| shortcut_integrations | id [PK], workspace_id [NN], created_by [NN], name [NN], account_id [NN], save_location [NN], notify [NN], relay_url, remote_integration_id, token_preview, connected_at [NN], disconnected_at, last_event_at, last_test_at, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, card_accounts [NN], auto_register [NN] | (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_shortcut_integrations_2 [UNIQUE], sqlite_autoindex_shortcut_integrations_1 [UNIQUE] |
| tags | id [PK], workspace_id [NN], created_by [NN], name [NN], color, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_tags_2 [UNIQUE], sqlite_autoindex_tags_1 [UNIQUE] |
| transaction_imports | id [PK], workspace_id [NN], created_by [NN], transaction_id [NN], integration_id [NN], external_event_id [NN], import_status [NN], reviewed_at, payment_method [NN], raw_merchant, suggested_category_id, category_confidence, latitude, longitude, location_accuracy, formatted_address, received_at [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, card_name | (workspace_id,transaction_id) → transactions(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | transaction_imports_review, sqlite_autoindex_transaction_imports_3 [UNIQUE], sqlite_autoindex_transaction_imports_2 [UNIQUE], sqlite_autoindex_transaction_imports_1 [UNIQUE] |
| transaction_tags | workspace_id [NN], transaction_id [PK] [NN], tag_id [PK] [NN] | (workspace_id,tag_id) → tags(workspace_id,id) DELETE:NO ACTION; (workspace_id,transaction_id) → transactions(workspace_id,id) DELETE:CASCADE | transaction_tags_workspace, sqlite_autoindex_transaction_tags_1 [UNIQUE] |
| transactions | id [PK], workspace_id [NN], created_by [NN], type [NN], amount_minor [NN], currency [NN], account_id [NN], destination_account_id, destination_amount_minor, category_id, adjustment_direction, merchant_name, note, occurred_at [NN], occurred_on [NN], source [NN], exchange_rate, base_amount_minor, recurring_rule_id, recurrence_on, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id,recurring_rule_id) → recurring_rules(workspace_id,id) DELETE:NO ACTION; (workspace_id,category_id) → categories(workspace_id,id) DELETE:NO ACTION; (workspace_id,destination_account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id,account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | transactions_recurrence [UNIQUE], transactions_workspace_destination, transactions_workspace_account, transactions_workspace_on, sqlite_autoindex_transactions_2 [UNIQUE], sqlite_autoindex_transactions_1 [UNIQUE] |
| users | id [PK], display_name [NN], identity_kind [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | Sin FK declarada | sqlite_autoindex_users_1 [UNIQUE] |
| workspace_members | id [PK], workspace_id [NN], user_id [NN], role [NN], status [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | (workspace_id) → workspaces(id) DELETE:NO ACTION | workspace_members_user, sqlite_autoindex_workspace_members_2 [UNIQUE], sqlite_autoindex_workspace_members_1 [UNIQUE] |
| workspace_settings | workspace_id [PK], protected_reserve_minor [NN], default_account_id, created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id, budget_plan [NN], quick_accounts [NN], contingency_plans [NN], watchlist [NN] | (workspace_id,default_account_id) → accounts(workspace_id,id) DELETE:NO ACTION; (workspace_id) → workspaces(id) DELETE:NO ACTION | sqlite_autoindex_workspace_settings_1 [UNIQUE] |
| workspaces | id [PK], kind [NN], name [NN], base_currency [NN], created_by [NN], created_at [NN], updated_at [NN], version [NN], deleted_at, origin_device_id | Sin FK declarada | sqlite_autoindex_workspaces_1 [UNIQUE] |

### relay: 50 tablas creadas

| Tabla | Columnas (PK/NOT NULL) | Relaciones declaradas | Índices declarados |
|---|---|---|---|
| access_requests | id [PK], email [NN], name [NN], message, status [NN], created_at [NN], decided_at, decided_by | Sin FK declarada | access_requests_pending [UNIQUE], sqlite_autoindex_access_requests_1 [UNIQUE] |
| account_rows | user_id [PK] [NN], tbl [PK] [NN], row_id [PK] [NN], updated_at [NN], deleted [NN], seq [NN], body [NN] | Sin FK declarada | account_rows_seq, sqlite_autoindex_account_rows_1 [UNIQUE] |
| account_seq | user_id [PK], seq [NN] | Sin FK declarada | sqlite_autoindex_account_seq_1 [UNIQUE] |
| advanced_ai_claims | owner [PK] [NN], fingerprint [PK] [NN], until_at [NN], run_id | Sin FK declarada | sqlite_autoindex_advanced_ai_claims_1 [UNIQUE] |
| advanced_execution_events | owner [PK] [NN], id [PK] [NN], proposal_id [NN], transaction_id [NN], created_at [NN], body [NN] | (owner,proposal_id) → agent_proposals(user_id,id) DELETE:NO ACTION | advanced_execution_proposal, sqlite_autoindex_advanced_execution_events_1 [UNIQUE] |
| advanced_index_cursor | owner [PK], cursor [NN] | Sin FK declarada | sqlite_autoindex_advanced_index_cursor_1 [UNIQUE] |
| advanced_nav | owner [PK] [NN], id [PK] [NN], selection_key [NN], valuation_at [NN], captured_at [NN], body [NN] | (owner) → users(id) DELETE:NO ACTION | advanced_nav_history, sqlite_autoindex_advanced_nav_1 [UNIQUE] |
| advanced_nav_jobs | owner [PK] [NN], selection_key [PK] [NN], body [NN], enabled [NN], next_due_at [NN], lease_token, lease_until, last_error | Sin FK declarada | advanced_nav_due, sqlite_autoindex_advanced_nav_jobs_1 [UNIQUE] |
| advanced_run_index | owner [PK] [NN], id [PK] [NN], kind [NN], selection_key, model, prompt, operation, created_at [NN] | (owner,id) → agent_runs(user_id,id) DELETE:CASCADE | advanced_evaluation_model, advanced_evaluation_history, sqlite_autoindex_advanced_run_index_1 [UNIQUE] |
| agent_conversations | id [PK], owner [NN], version [NN], context [NN], summary [NN], summary_through [NN], created_at [NN], updated_at [NN], active_turn, active_until | (owner) → users(id) DELETE:CASCADE | agent_conversations_owner, sqlite_autoindex_agent_conversations_2 [UNIQUE], sqlite_autoindex_agent_conversations_1 [UNIQUE] |
| agent_messages | id [PK], owner [NN], conversation_id [NN], turn_id [NN], sequence [NN], role [NN], state [NN], body [NN], created_at [NN] | (owner,conversation_id) → agent_conversations(owner,id) DELETE:CASCADE | sqlite_autoindex_agent_messages_3 [UNIQUE], sqlite_autoindex_agent_messages_2 [UNIQUE], sqlite_autoindex_agent_messages_1 [UNIQUE] |
| agent_pending_actions | id [PK], owner [NN], conversation_id [NN], status [NN], expires_at [NN], body [NN] | (owner,conversation_id) → agent_conversations(owner,id) DELETE:CASCADE | agent_pending_expiry, sqlite_autoindex_agent_pending_actions_1 [UNIQUE] |
| agent_proposals | id [PK], user_id [NN], run_id [NN], idempotency_key [NN], status [NN], created_at [NN], expires_at [NN], decision_at, body [NN] | (user_id,run_id) → agent_runs(user_id,id) DELETE:NO ACTION; (user_id) → users(id) DELETE:CASCADE | agent_proposals_owner_id [UNIQUE], agent_proposals_expiry, agent_proposals_owner_status, sqlite_autoindex_agent_proposals_2 [UNIQUE], sqlite_autoindex_agent_proposals_1 [UNIQUE] |
| agent_runs | id [PK], user_id [NN], created_at [NN], body [NN] | (user_id) → users(id) DELETE:CASCADE | agent_runs_owner_date, sqlite_autoindex_agent_runs_2 [UNIQUE], sqlite_autoindex_agent_runs_1 [UNIQUE] |
| ai_tokens | month [PK] [NN], model [PK] [NN], input_tokens [NN], output_tokens [NN], calls [NN] | Sin FK declarada | sqlite_autoindex_ai_tokens_1 [UNIQUE] |
| ai_usage | user_id [PK] [NN], month [PK] [NN], units [NN] | (user_id) → users(id) DELETE:NO ACTION | sqlite_autoindex_ai_usage_1 [UNIQUE] |
| audit | id [PK], at [NN], action [NN], device_id, integration_id, user_id | Sin FK declarada | Ninguno listado por PRAGMA |
| devices | id [PK], user_id, name [NN], secret_hash [NN], push_token, push_discreet [NN], space_id, kind [NN], label, expires_at, rotated_at, prev_secret_hash, prev_valid_until, created_at [NN], last_seen_at, revoked_at | (user_id) → users(id) DELETE:NO ACTION | sqlite_autoindex_devices_1 [UNIQUE] |
| feedback | id [PK], user_id, kind [NN], message [NN], screen, app_version, platform, image, image_type, status [NN], created_at [NN] | Sin FK declarada | feedback_created, sqlite_autoindex_feedback_1 [UNIQUE] |
| group_invites | token [PK], note, max_uses [NN], uses [NN], ai_quota, expires_at [NN], created_by [NN], created_at [NN], disabled_at | Sin FK declarada | sqlite_autoindex_group_invites_1 [UNIQUE] |
| inbox | id [PK], integration_id [NN], event_id [NN], payload [NN], received_at [NN], leased_by, leased_until | (integration_id) → integrations(id) DELETE:NO ACTION | inbox_integration, sqlite_autoindex_inbox_1 [UNIQUE] |
| integrations | id [PK], device_id [NN], name [NN], token_hash [NN], save_location [NN], notify [NN], created_at [NN], last_used_at, revoked_at, last_error, last_error_at | (device_id) → devices(id) DELETE:NO ACTION | sqlite_autoindex_integrations_2 [UNIQUE], sqlite_autoindex_integrations_1 [UNIQUE] |
| log_events | id [PK], ts [NN], category [NN], severity [NN], event [NN], message [NN], context, request_id, correlation_id, user_ref, status, duration_ms | Sin FK declarada | log_events_request, log_events_severity_ts, log_events_category_ts, log_events_ts |
| log_guard | id [PK], allow_delete [NN] | Sin FK declarada | Ninguno listado por PRAGMA |
| log_holds | id [PK], category, from_ts [NN], to_ts [NN], reason [NN], created_at [NN], created_by, released_at | Sin FK declarada | Ninguno listado por PRAGMA |
| log_lock | name [PK], owner [NN], until [NN] | Sin FK declarada | sqlite_autoindex_log_lock_1 [UNIQUE] |
| log_maintenance_runs | id [PK], started_at [NN], finished_at, trigger [NN], dry_run [NN], result [NN], deleted [NN], error, actor_ref | Sin FK declarada | Ninguno listado por PRAGMA |
| monitoring_events | owner [PK] [NN], event_id [PK] [NN], rule_id [NN], detected_at [NN], dedupe_key [NN], body [NN], user_state [NN] | Sin FK declarada | monitoring_history, sqlite_autoindex_monitoring_events_2 [UNIQUE], sqlite_autoindex_monitoring_events_1 [UNIQUE] |
| monitoring_fetch_claims | instrument_key [PK], token [NN], until_at [NN] | Sin FK declarada | sqlite_autoindex_monitoring_fetch_claims_1 [UNIQUE] |
| monitoring_jobs | owner [PK] [NN], rule_id [PK] [NN], version [NN], next_due_at [NN], lease_token, lease_owner, lease_until, attempts [NN], last_result, last_error, last_evaluated_at, state [NN], episode [NN], last_notified_at, evaluations [NN], deduped [NN] | Sin FK declarada | monitoring_due, sqlite_autoindex_monitoring_jobs_1 [UNIQUE] |
| monitoring_observations | instrument_key [PK], body [NN], retrieved_at [NN] | Sin FK declarada | sqlite_autoindex_monitoring_observations_1 [UNIQUE] |
| monitoring_outbox | owner [PK] [NN], event_id [PK] [NN], channel [PK] [NN], state [NN], reason [NN], created_at [NN], attempts [NN], lease_token, lease_until, next_due_at [NN] | Sin FK declarada | sqlite_autoindex_monitoring_outbox_1 [UNIQUE] |
| monitoring_preferences | owner [PK], body [NN] | Sin FK declarada | sqlite_autoindex_monitoring_preferences_1 [UNIQUE] |
| mp_payments | payment_id [PK], user_id [NN], interval [NN], at [NN] | Sin FK declarada | sqlite_autoindex_mp_payments_1 [UNIQUE] |
| pending_signups | token_hash [PK], email [NN], name [NN], password_hash [NN], source [NN], group_token, created_at [NN], expires_at [NN], used_at | Sin FK declarada | sqlite_autoindex_pending_signups_1 [UNIQUE] |
| promo_codes | code [PK], days [NN], max_uses, uses [NN], expires_on, note, created_by, created_at [NN], disabled_at | Sin FK declarada | sqlite_autoindex_promo_codes_1 [UNIQUE] |
| promo_redemptions | code [PK] [NN], user_id [PK] [NN], at [NN] | (user_id) → users(id) DELETE:NO ACTION; (code) → promo_codes(code) DELETE:NO ACTION | sqlite_autoindex_promo_redemptions_1 [UNIQUE] |
| sales | id [PK], user_id [NN], provider [NN], mode [NN], term [NN], amount [NN], status [NN], ref, at [NN], refunded_at | Sin FK declarada | sales_ref, sales_at, sqlite_autoindex_sales_1 [UNIQUE] |
| seen_events | integration_id [PK] [NN], event_id [PK] [NN], inbox_id [NN], seen_at [NN] | Sin FK declarada | sqlite_autoindex_seen_events_1 [UNIQUE] |
| server_settings | key [PK], value [NN], updated_at [NN] | Sin FK declarada | sqlite_autoindex_server_settings_1 [UNIQUE] |
| space_invites | code_hash [PK], space_id [NN], created_by [NN], role [NN], expires_at [NN], used_at | (space_id) → spaces(id) DELETE:NO ACTION | sqlite_autoindex_space_invites_1 [UNIQUE] |
| space_members | space_id [PK] [NN], device_id [PK] [NN], role [NN], joined_at [NN] | (device_id) → devices(id) DELETE:NO ACTION; (space_id) → spaces(id) DELETE:NO ACTION | sqlite_autoindex_space_members_1 [UNIQUE] |
| spaces | id [PK], created_by [NN], created_at [NN] | Sin FK declarada | sqlite_autoindex_spaces_1 [UNIQUE] |
| stripe_events | id [PK], type [NN], at [NN] | Sin FK declarada | sqlite_autoindex_stripe_events_1 [UNIQUE] |
| stripe_subscriptions | sub_id [PK], user_id [NN], last_event [NN], term, last_amount | Sin FK declarada | sqlite_autoindex_stripe_subscriptions_1 [UNIQUE] |
| subscriptions | id [PK], user_id [NN], plan [NN], source [NN], status [NN], starts_on [NN], ends_on, external_ref, created_by, created_at [NN], canceled_at | (user_id) → users(id) DELETE:NO ACTION | subscriptions_user, sqlite_autoindex_subscriptions_1 [UNIQUE] |
| user_passkeys | id [PK], user_id [NN], public_key [NN], counter [NN], transports, name [NN], created_at [NN], last_used_at | (user_id) → users(id) DELETE:NO ACTION | user_passkeys_user, sqlite_autoindex_user_passkeys_1 [UNIQUE] |
| user_tokens | token_hash [PK], kind [NN], user_id, email, role, created_by, created_at [NN], expires_at [NN], used_at | (user_id) → users(id) DELETE:NO ACTION | user_tokens_user, sqlite_autoindex_user_tokens_1 [UNIQUE] |
| users | id [PK], email [NN], name [NN], password_hash [NN], role [NN], personal_space [NN], legacy [NN], failed_logins [NN], locked_until, totp_secret, totp_enabled_at, totp_last_step, recovery_codes, password_changed_at [NN], created_at [NN], last_login_at, disabled_at, plan [NN], plan_until, ai_quota, tour_done_at, ai_blocked [NN], ai_cloud [NN], joined_via, stripe_customer_id | Sin FK declarada | sqlite_autoindex_users_3 [UNIQUE], sqlite_autoindex_users_2 [UNIQUE], sqlite_autoindex_users_1 [UNIQUE] |
| vaults | space_id [PK] [NN], version [PK] [NN], device_id [NN], device_name [NN], size [NN], envelope [NN], created_at [NN] | Sin FK declarada | sqlite_autoindex_vaults_1 [UNIQUE] |

Sin FK declarada no implica ausencia de validación por servicio, owner o schema; ver04 para controles equivalentes y03 para aislamiento. Los índices listados no constituyen una prueba de planes de ejecución, latencia ni ausencia de N+1.
