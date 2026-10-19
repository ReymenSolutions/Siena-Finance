# UX, UI, accesibilidad y rendimiento

Auditoría de solo lectura sobre `cc818b0`, 18 de octubre de 2026 (America/Mexico_City). Revisión estática de rutas, primitivas, formularios, navegación, theme, animaciones, loader, service worker y pruebas existentes. Los defectos estáticos se diferencian de fallos reproducidos en navegador. UX-001 fue reproducido en el DOM real de Chromium; los restantes hallazgos UX permanecen estáticos salvo indicación explícita. No se certifica WCAG 2.2 AA, iOS, Safari, disponibilidad productiva ni Core Web Vitals por inspección de código.

## Cobertura y evidencia

El [inventario funcional](01_INVENTARIO_FUNCIONAL.md) cubre 96 archivos de ruta/layout y 1,234 declaraciones interactivas en 131 archivos. Cada familia dinámica (`map`, datos del usuario, flags, rol, selecciones) se conserva como familia; no se afirma haber ejecutado cada instancia. Resultados de navegador y builds en [02](02_AUDITORIA_FUNCIONAL_QA.md) y [09](09_MATRIZ_COMPLETA_DE_PRUEBAS.md). No se usaron datos reales de producción ni se cambiaron dependencias, configuración o código.

Métodos usados aquí:

- Lectura de componentes y consumidores; búsqueda de controles equivalentes en otras capas antes de registrar un defecto.
- Cálculo local de contraste de colores sRGB, `(Lmayor + .05)/(Lmenor + .05)`, con conversión lineal WCAG. Esto mide los tokens especificados, no una captura ni todos los contrastes efectivos.
- Revisión de pruebas existentes; ninguna prueba se considera PASS solo por existir.
- Pruebas de browser coordinadas por la auditoría principal en copia aislada; este documento no lanzó una segunda instancia.

## Sistema visual y componentes existentes

| Área | Implementación observada | Evidencia | Límite de verificación |
|---|---|---|---|
| Theme | `usePalette()` combina preferencia `light/dark/system` de sesión con `useColorScheme`; tokens semánticos para acento, ganancia, warning, negative | [theme.ts:33](../../apps/mobile/src/ui/theme.ts#L33), [theme.ts:82](../../apps/mobile/src/ui/theme.ts#L82) | No revisión visual de cada ruta en ambos themes |
| Logo / marca | `ui/Logo.tsx`, iconos de manifest/login, lima para marca; ganancias tienen color separado | [Logo](../../apps/mobile/src/ui/Logo.tsx), [theme.ts:14](../../apps/mobile/src/ui/theme.ts#L14) | No asset visual certificado por plataforma |
| Header | `Screen` con título header, botón Volver44×44 y slot right | [primitives.tsx:64](../../apps/mobile/src/ui/primitives.tsx#L64) | Títulos largos/zoom y right simultáneos pendientes |
| Layout | `Screen` usa safe-area y ScrollView, footer separado; padding horizontal16 y bottom120 | [primitives.tsx:93](../../apps/mobile/src/ui/primitives.tsx#L93) | No max-width global observado; contenido escritorio crece a anchura disponible, preferencia visual a validar |
| Botones | Mínimo50px, label, role button, accessibilityState.disabled, busy deshabilita y muestra spinner | [primitives.tsx:142](../../apps/mobile/src/ui/primitives.tsx#L142) | No equivale a idempotencia de escritura ni debounce universal |
| Iconos | IconButton 44×44, hitSlop8, nombre accesible explícito | [primitives.tsx:193](../../apps/mobile/src/ui/primitives.tsx#L193) | Revisar consumidores custom Pressable aparte |
| Formularios | Input48px, MoneyInput72px y label/hint propio; form contiene estados de guardado/error | [primitives.tsx:218](../../apps/mobile/src/ui/primitives.tsx#L218), [money.tsx:74](../../apps/mobile/src/ui/money.tsx#L74) | Asociación Field→Input incompleta, ver UX-001 |
| Selector | Trigger con label y valor; opciones radio/checkbox con selected/checked y minHeight52 | [select.tsx:18](../../apps/mobile/src/ui/select.tsx#L18) | Comportamiento teclado, foco en Sheet y lectores no ejecutado |
| Modales | Modal RN + onRequestClose, backdrop Cerrar, KeyboardAvoidingView, maxHeight85%, ScrollView | [feedback.tsx:77](../../apps/mobile/src/ui/feedback.tsx#L77) | La app no añade focus trap/restore explícito aquí; RN puede aportar parte: verificar runtime antes de afirmar defecto |
| Destructivo | ConfirmSheet contiene Confirmar/Cancelar; movimientos permiten Undo mediante toast | [feedback.tsx:108](../../apps/mobile/src/ui/feedback.tsx#L108), [transaction-form.tsx:160](../../apps/mobile/src/features/transaction-form.tsx#L160) | ConfirmSheet no expone busy propio; guard transaccional depende de cada consumidor |
| Notificaciones | Toast polite, 2.6s informativo y6s con acción, ubicación evita tabbar | [feedback.tsx:18](../../apps/mobile/src/ui/feedback.tsx#L18) | Lectura, persistencia y suficiencia del tiempo para Undo requieren prueba asistiva |
| Gráficas | SVG con título/label, colores separados; ChartCard ofrece Ver datos si recibe table | [charts.tsx:103](../../apps/mobile/src/ui/charts.tsx#L103) | Tabla es opcional y usa View/Row, no semántica tabular HTML completa; revisar cada consumidor y lector |
| Monedas | Amount usa formato/currency y máscara privacidad central, MoneyInput normaliza edición y minor units en servicios | [money.tsx:15](../../apps/mobile/src/ui/money.tsx#L15), [money.tsx:151](../../apps/mobile/src/ui/money.tsx#L151) | No certificación de todos los formatos ni cálculos financieros; ver04 |

## Navegación y responsive

- Tabs reales: Inicio, Movimientos, Presupuesto, Más y registrar central; Más enlaza finanzas, export/import, configuración y administración condicional. Fuentes [app-tab-bar.tsx:13](../../apps/mobile/src/features/app-tab-bar.tsx#L13), [more.tsx:14](../../apps/mobile/src/app/(tabs)/more.tsx#L14).
- Stack JS no muestra header nativo; Screen dibuja el suyo. Se conserva explícitamente `cardStyle.flex:1` + `overflow:hidden`, control del incidente de scroll iPhone anterior ([layout:103](../../apps/mobile/src/app/_layout.tsx#L103)). Un lector estático no prueba el gesto real en Safari.
- Tabbar se añade también a secciones seleccionadas con regex, no a todos los formularios. Intelligence tiene su navegación propia. No se inventó sidebar/breadcrumb inexistente.
- Formularios gasto/ingreso/transfer/quick/trades son modales del stack; Sheet tiene su propio Modal RN. Verificar back/escape/backdrop y draft en cada ruta dinámica, no solo que se abre.
- ReorderList usa drag pero su consumidor `add-menu-settings.tsx:44–45` ofrece **Subir/Bajar** accesibles; se descarta el falso positivo de 'solo arrastrar'.
- Swipeable conserva gesto horizontal sin capturar vertical (`Swipeable.tsx:41`), pero la accesibilidad de editar/eliminar depende de las alternativas del row/detalle. No se afirma que todo swipe tenga falla de teclado.

## Hallazgos

### UX-001 — P2: etiquetas visuales Field sin asociación programática con Input

**Confirmado estáticamente y reproducido en DOM/árbol accesible de Chromium. VoiceOver/TalkBack NOT RUN.**

- Evidencia: [primitives.tsx:208](../../apps/mobile/src/ui/primitives.tsx#L208) dibuja label como Text hermano y children; no `nativeID`/`accessibilityLabelledBy`/`aria-labelledby` ni mecanismo contexto. Input delega props ([218](../../apps/mobile/src/ui/primitives.tsx#L218)).
- Consumidores concretos: nombre cuenta [account-form.tsx:94](../../apps/mobile/src/features/account-form.tsx#L94); comercio, etiquetas, notas [transaction-form.tsx:207](../../apps/mobile/src/features/transaction-form.tsx#L207), [243](../../apps/mobile/src/features/transaction-form.tsx#L243). No les pasan accessibilityLabel. Placeholder no sustituye la relación con el label visible, y 'Opcional' no distingue el campo Notas por sí solo.
- Protección equivalente revisada: MoneyInput y varios inputs específicos sí añaden label explícito; Select también. No generalizar a todos los controles.
- Ruta/rol: `/accounts/new`, `/expense/new`, `/income/new` y edición, miembro autorizado del workspace.
- Esperado: el lector anuncia el mismo nombre visible y relaciones hint/error.
- Observado: no existe asociación en el wrapper compartido ni nombre explícito en esos consumidores. La prueba local de `/accounts/new` confirmó en ambos contextos que el input Nombre tiene `aria-label=null`, `aria-labelledby=null`, `labels=[]`, `id=""`, y `getByRole("textbox", {name:"Nombre", exact:true})` devuelve0. El árbol accesible muestra el placeholder BBVA Débito como nombre alterno, no la etiqueta visible Nombre. Esto verifica el defecto de asociación para ese campo; no certifica toda la app ni suplanta una prueba con lector real.
- Repro futuro: entrar formulario, recorrer inputs con VoiceOver/TalkBack y teclado; capturar accessible name/description. Comprobar también estado invalid y anuncio error.
- Impacto: entrada financiera difícil de identificar, mayor riesgo de registrar en campo incorrecto; probabilidad media-alta para usuarios de lector; sin vector de explotación.
- Recomendación: IDs y asociación cross-platform en Field/Input o labels explícitos en consumidores, hints/errores conectados. Mantener compatibilidad web/nativo.
- Aceptación: pruebas de accessible name por campo + prueba de lector; mismo label en vacío/valor/error.

### UX-002 — P2: textFaint no alcanza 4.5:1 en textos pequeños

**Confirmado por cálculo de los tokens; UI renderizada específica NOT RUN.**

Fuente [theme.ts:41](../../apps/mobile/src/ui/theme.ts#L41), [theme.ts:65](../../apps/mobile/src/ui/theme.ts#L65), resolución de tono [primitives.tsx:43](../../apps/mobile/src/ui/primitives.tsx#L43). `caption` tiene12px y no es texto grande ([17](../../apps/mobile/src/ui/primitives.tsx#L17)).

| Foreground | Fondo | Ratio calculado | 4.5:1 para texto normal |
|---|---|---:|---|
| #8E949B claro faint | #FFFFFF surface | 3.061:1 | Inferior |
| #8E949B claro faint | #F7F5F0 bg | 2.810:1 | Inferior |
| #72787F oscuro faint | #171A1C surface | 3.921:1 | Inferior |
| #72787F oscuro faint | #0B0D0E bg | 4.367:1 | Inferior |
| #587300 claro accentInk | #FFFFFF surface | 5.430:1 | Supera |
| #5F6670 claro muted | #FFFFFF surface | 5.799:1 | Supera |

La corrida local midió los colores opacos indicados; no extrapolar a overlays u otros fondos.

Ejemplos con información y no meramente decoración: [agent-ui.tsx:99](../../apps/mobile/src/features/agent-ui.tsx#L99) data quality/AI state; [settings.tsx:214](../../apps/mobile/src/app/settings.tsx#L214) nombre de espacio. Deshabilitados y decoración pueden tener excepciones WCAG; este hallazgo se limita a texto informativo activo.

- Impacto: disponibilidad/calidad de datos o contexto difícil de leer en ambos temas, usuarios con baja visión; alcance común.
- Repro: abrir los ejemplos en ambos themes, obtener color/fondo computados y contrastar; medir también placeholder/chevrons si necesarios para operar.
- Corrección propuesta: token legible para información esencial y dejar faint solo decorativo/inactivo; evitar elevar todos los colores sin revisar jerarquía.
- Aceptación: ratios≥4.5 para texto normal activo sobre todos los fondos usados + capturas/zoom ambos temas.

### UX-003 — P2: historial Movimientos recortado a300 sin aviso ni paginación

**Confirmado estáticamente; escenario browser301+ NOT RUN en este documento.**

- Evidencia: [movements.tsx:141](../../apps/mobile/src/app/(tabs)/movements.tsx#L141) agrupa únicamente `items.slice(0,300)` y [193](../../apps/mobile/src/app/(tabs)/movements.tsx#L193) renderiza grupos; final de pantalla [210](../../apps/mobile/src/app/(tabs)/movements.tsx#L210) no contiene Cargar más/contador/aviso truncamiento.
- Existe protección equivalente parcial: búsqueda y filtros se aplican antes del slice ([80](../../apps/mobile/src/app/(tabs)/movements.tsx#L80)); un registro más antiguo puede encontrarse con un filtro específico. Exportación no se diagnostica truncada por este hallazgo.
- Esperado: historial completo accesible, o límite visible con continuación/periodo y conteo.
- Observado: 301er registro del conjunto filtrado no entra al render y no hay continuación.
- Repro futuro: crear/importar301+ movimientos sintéticos autorizados con fechas distintas, abrir todos, contar filas y buscar el más antiguo para demostrar que persistía.
- Impacto: usuario cree que falta historia; reduce reconciliación/consulta cotidiana, no indica pérdida de SQLite. Probabilidad crece con antigüedad.
- Corrección propuesta: paginación/keyset o ventana creciente explícita, preservando performance y filtros.
- Aceptación: poder llegar al registro301+ sin trucos de búsqueda, filtros sin omisiones y conteo claro; prueba de3000 filas sin bloqueo.

### UX-004 — P2: algunas pantallas no muestran el error de carga y permanecen en spinner

**Confirmado por flujo de estados estático; inyección runtime de fallo NOT RUN.**

- Fuente: [session.tsx:266](../../apps/mobile/src/data/session.tsx#L266) devuelve `{data,error,loading}`; en rechazo conserva data anterior y pone error/loadingfalse ([277](../../apps/mobile/src/data/session.tsx#L277)).
- Movimientos solo extrae data ([movements.tsx:78](../../apps/mobile/src/app/(tabs)/movements.tsx#L78)) y si no hay data muestra Loading ([184](../../apps/mobile/src/app/(tabs)/movements.tsx#L184)). TransactionForm presenta mismo patrón `if(!data) Loading` ([98](../../apps/mobile/src/features/transaction-form.tsx#L98)).
- Protección equivalente: gate raíz trata errores de inicialización y ErrorBoundary errores render; **no reciben** el rechazo gestionado de useData. Research y Admin sí consumen error, por lo que no es defecto universal.
- Ruta/rol: Movimientos, formularios de transacción, miembro con fallo de consulta local; no requiere falla del relay.
- Esperado: mensaje recuperable y reintento sin eliminar datos/draft.
- Observado en rama de error inicial: data indefinida + loadingfalse ignorado → spinner persistente. Si había data previa puede quedar vista antigua sin advertir error.
- Repro: en entorno aislado provocar rechazo único de snapshot, abrir ruta, comprobar finalización del loader y opción de reintento.
- Impacto: funcionalidad esencial aparenta no terminar, sin diagnóstico útil; probabilidad media ante fallo de almacenamiento.
- Recomendación: consumidores distinguen loading/error/data y comunican frescura de datos anteriores; no borrar DB como recuperación.
- Aceptación: pruebas de error inicial y refresco fallido, recuperación y conservación draft/datos.

### UX-005 — P3: mezcla de español, inglés y enums técnicos en módulos de inversión

**Confirmado estáticamente.**

- [opportunities.tsx:53–58](../../apps/mobile/src/app/investment/opportunities.tsx#L53): MANUAL/KNOWN_ASSETS/HOLDINGS/WATCHLIST/THEMATIC, estrategias y unidades como labels; categorías y GTE/LTE/EQ expuestos. [AdvancedScreen.tsx:45–55](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L45): Baseline/Correlation/Optimization, KNOWN AT DECISION TIME, UNAVAILABLE y nombres de filtros/modelos en inglés.
- Agent tiene mapas español en [agent-ui.tsx:9](../../apps/mobile/src/features/agent-ui.tsx#L9), evidencia de solución equivalente existente que se puede reutilizar; no eliminar códigos de logs/contratos.
- Esperado: interfaz española coherente con explicación financiera legible, detalles técnicos opcionales.
- Impacto: mala comprensión de disponibilidad y filtros; afecta usuarios no técnicos. No supone datos inventados.
- Recomendación: mapas de presentación y glosario de unidades; conservar enums en dominio/API.
- Aceptación: prueba de labels visibles en Research/Scout/Advanced en español, sin cambiar request/response.

## Resultados de navegador ejecutados en esta auditoría

Se creó únicamente un probe nuevo en `/tmp/siena-audit-ux/probe.cjs` y se ejecutó contra `http://127.0.0.1:8930`, PWA exportada del commit auditado. Chromium del entorno (`/usr/bin/chromium`), headless, perfiles nuevos sin cuentas reales, onboarding sintético y tour desactivado. El fixture local de relay proporciona IA/market de pruebas, pero **este probe no ejecutó consultas IA ni operaciones de proveedor**. No se modificó el código ni sus tests.

| ID | Configuración / acción | Esperado | Observado | Estado y alcance |
|---|---|---|---|---|
| UX-R01 | Móvil claro390×844, `isMobile=true`, `hasTouch=true`, abrir Nueva cuenta y consultar nombre accesible del input Nombre | Label visible Nombre asociado al input | Sin `aria-label`/`aria-labelledby`/labels/id;0 textboxes con nombre exacto Nombre; placeholder BBVA Débito | **FAIL**: UX-001 reproducido en este campo/contexto |
| UX-R02 | Escritorio oscuro1440×1000, repetir inspección del mismo input | Igual asociación | Mismo resultado de UX-R01 | **FAIL**: UX-001 reproducido en escritorio |
| UX-R03 | Móvil claro, Settings;5 gestos touch con CDP Input.dispatchTouchEvent de y680→280 | Scroll propio alcanza final sin depender de rueda | scrollTop0→1712; clientHeight780; scrollHeight2492; máximo1712 | **PASS** limitado a Chromium con emulación touch, no Safari/iPhone real |
| UX-R04 | Escritorio oscuro, Settings, wheel2500 | Scroll alcanza final | scrollTop0→1326; clientHeight936; scrollHeight2262; máximo1326 | **PASS** para esta ruta/contexto |
| UX-R05 | Abrir selector Tipo de cuenta, ambos contextos | Sheet visible, sin desbordamiento horizontal |1 role dialog; ancho de documento no excede viewport; foco inicial en DIV con label Cerrar | **PASS** para apertura y ausencia de overflow horizontal; foco atrapado/restauración no certificados |
| UX-R06 | Settings y Nueva cuenta, capturas ambos temas | Contenido renderizado y no excepción JS | Sin pageerrors en ambos perfiles; capturas inspeccionadas; sin overflow horizontal en Settings | **PASS** limitado a pantallas revisadas; no prueba de contraste de todos los controles |

Evidencia efímera local (no se presenta como archivo versionado ni garantía de retención):

- `/tmp/siena-audit-ux/results.json`: observaciones DOM y geometría completas.
- `/tmp/siena-audit-ux/mobile-light-account-aria.txt`, `desktop-dark-account-aria.txt`: árboles accesibles.
- Capturas `mobile-light-account.png`, `mobile-light-select-sheet.png`, `mobile-light-settings-scroll.png`, y equivalentes `desktop-dark-*` en el mismo directorio.
- Tiempos observados de flujo desde navegación inicial hasta onboarding finalizado:8640ms móvil y7238ms escritorio. Incluyen esperas deliberadas, networkidle y creación local de datos; **no son LCP, INP, CLS, benchmark ni SLA**.

El Sheet móvil se ve dentro del viewport y muestra opciones hasta Otro; estas capturas no simulan el teclado de software de iOS. El foco inicial en backdrop demuestra que RN aporta gestión de foco; por eso no se reporta un supuesto defecto de focus trap basado solo en no encontrar código explícito en Sheet.

Otros flujos ejecutados por la auditoría principal: `alerts.mjs` oscuro PASS en umbrales50/75/90/100, deduplicación y reload; `backup.mjs` PASS en fixture sintético, patrimonio47,650 invariante y segunda importación sin cambios. `smoke.mjs` FAIL al buscar Comida con un selector que no abre el dropdown actual: no se atribuye automáticamente al producto. Suite administrativa y tests generales se detallan en02/09 para evitar una conclusión diferente cuando cambie su resultado final.

## Accesibilidad: controles observados y verificación restante

| Control WCAG de referencia | Evidencia positiva | Pendiente / estado |
|---|---|---|
| Nombres/roles | Button, IconButton, Select y headings Screen con role explícito | UX-001, Pressable personalizado y hints/errors, NOT RUN lector |
| Teclado | RN Pressable ofrece base interactiva; login HTML usa label-for y forms reales | Orden tab, trap/restore modal, escape, tabs arrowkeys y foco visible, NOT RUN |
| Tamaño de objetivos | Button 50, IconButton 44, Select 48/52, Chip 38 | Revisar links pequeños/accionesinline y spacing real; no exigir44 universalmente como WCAG2.2AA |
| Contraste | text/ink/muted generalmente tokens separados | UX-002; gráficos foco y overlays sin medición completa |
| Zoom/text scaling | Text maxFontSizeMultiplier1.6, Input/Money1.4 | No se declara infracción de resize por límite nativo sin prueba; web200%/400%, textos largos y recortes pendientes |
| Estados | Toast polite, login alert/status | Banner no declara live-region por sí mismo (primitives407); errores cargados async pueden no anunciarse, riesgo por verificar |
| Movimiento reducido | MotionCard inyecta media query prefers-reduced-motion para data-siena-motion | pressMotion genérico y Animated nativo no consultan preferencia en esos helpers; revisar no esencial/usuario antes de declarar falloWCAG |
| Datos en gráficas | Ver datos y labels de series | Cobertura tabla es opcional; lectura por lector y semántica filas/columnas pendientes |
| Color no único | Amount signos, labels/leyendas gráficos, estados textuales | No cobertura total de charts/heatmaps sin runtime |

No hay evidencia de suite axe automatizada/pa11y en los scripts inspeccionados. Playwright getByRole prueba localización funcional, no sustituye revisión WCAG ni lectura con VoiceOver.

## Loading, error, vacío y conservación de datos

- Gate raíz distingue loading/signedOut/error/onboarding y conserva datos; ErrorBoundary permite Recargar en vez de blanco ([layout:35](../../apps/mobile/src/app/_layout.tsx#L35), [ErrorBoundary:24](../../apps/mobile/src/ui/ErrorBoundary.tsx#L24)). ErrorBoundary muestra detalle técnico, no significa que toda excepción de red esté capturada ahí.
- Common Loading es spinner, no skeleton; falta de skeleton por sí sola no es defecto. El loader tiene estado temporal/ruta de diagnóstico que debe probarse con red lenta.
- Agent mapea códigos HTTP a español y permite reintentar, preserva thread/draft cache; abrir/reintentar no ejecuta IA ([agent.tsx:32](../../apps/mobile/src/app/agent.tsx#L32), [siena-agent.ts:16](../../apps/mobile/src/features/siena-agent.ts#L16)). Disponibilidad de ruta no equivale a clave/modelo habilitado.
- Research distingue fallback local y error remoto, permite reintentar; original listing faltante se comunica y no se deduce de ticker. Technical incompatible se mantiene no disponible; no tratar ausencia de datos como bug de gráfica ([research/[assetId]:47](../../apps/mobile/src/app/investment/research/[assetId].tsx#L47)).
- Advanced permite localportfolio y reintentar snapshot ([AdvancedScreen:44](../../apps/mobile/src/features/advanced/AdvancedScreen.tsx#L44)). CapturaNAV/opciones IA son acciones explícitas.
- Opportunities comunica descubrimiento global no disponible y botón deshabilitado con razón; candidatas sin compras sí tienen flujo ResearchCandidateForm. No inventar discovery porque existe selectoruniverso ([opportunities:50](../../apps/mobile/src/app/investment/opportunities.tsx#L50)).
- Status sync distingue offline/error y última fecha, con reintento ([account-sync-status:18](../../apps/mobile/src/features/account-sync-status.tsx#L18)). Su existencia no valida sincronización real de todos los modelos.
- Transacción tiene busy y aviso posibleduplicado; undo y warning si falla plan tras compra guardada evitan repetir compra por error de planificación ([transaction-form:126](../../apps/mobile/src/features/transaction-form.tsx#L126)). Garantías financieras de concurrencia se analizan en04.

## Rendimiento y resiliencia del frontend

La auditoría principal exportó la PWA en copia aislada `/tmp/siena-audit-cc818b0`, artefactos `/tmp/siena-audit-web`, con Node24.19.0. Exportación **PASS**. Se midió con gzip local, sin declarar transmisión comprimida en producción:

| Artefacto | Bytes sin comprimir | Bytes gzip | Método / alcance |
|---|---:|---:|---|
| `entry-a849…js` | 3,481,334 | 905,023 | Tamaño de export + gzip local; no tiempo de descarga |
| `index.html` | 45,266 | 14,781 | Tamaño de export + gzip local; nginx no tiene por qué comprimir HTML |

El tamaño no es LCP, INP, CLS ni un SLA. No se probó capacidad real por número de usuarios.

| Área | Evidencia de código | Conclusión permitida |
|---|---|---|
| Transiciones | MotionCard usa CSS compositor, ENTER300/EXIT220, keyframes transform; desactiva animación JS del stack en web | Optimización existente, sin medición de FPS/INP ni ausencia de flash en todos los dispositivos |
| Scroll y overlays | Layout raíz flex/overflow y ScrollView por Screen; Sheet85% con scroll y KeyboardAvoidingView | Incidente conocido protegido estáticamente; solo una prueba touch en Safari confirma esa plataforma |
| Bundle | Exportación medida arriba; muchas pantallas/motores en monorepo | Conviene analizar composición y carga diferida antes de añadir dependencias grandes |
| gzip | nginx comprime solo assets/_expo, API sin gzip | Mantener protección BREACH; export local sin nginx no valida compresión del VPS |
| Offline | SW cache first de hashes, navegación network first con timeout4s, excluye API/login/diag | Caché del app shell; datos financieros en SQLite/OPFS. No certificar recuperación por inspección |
| Actualización | app-refresh fetchWithin6s para página y15s para assets | Timeouts existen; actualización sin pérdida de draft necesita prueba específica |
| Listas | Movimientos filtra/sort memoized, limita300 y renderiza ScrollView | Mitiga DOM ilimitado e introduce UX-003; no implica fuga de memoria confirmada |
| Datos grandes | E2E large-data importa3000 registros y exige≤90s import y≤5s bloqueo de script | Prueba existente, no SLA ni capacidad multiusuario; ejecución consultar09 |
| Re-render | useData depende de version/ctx/deps; cambios de version invalidan cargas | Riesgo de reconsultas amplias a medir por pantalla; no afirmar N+1 sin traza |
| Proveedores | Errores tipados/fallbacks e IA explícita en Agent | Offline no crea datos ajustados ni IA; cuotas de backend se analizan en05/07 |

### Modelos hipotéticos de escala, sin promesa de soporte

| Usuarios hipotéticos | Riesgo / medición necesaria | Lo que no se ha demostrado |
|---:|---|---|
| 10 | Latencia fría/caliente por dispositivo, bloqueo del hilo principal en import y export, cuota de proveedor compartida | Que todos entren simultáneamente ni que el VPS sostenga un SLA |
| 100 | Distribución de sincronizaciones, ventanas de jobs y concurrencia IA; medir I/O y percentiles | Capacidad simultánea, consumo real de RAM/CPU o costos mensuales |
| 1,000 | Perfil de SQLite relay, escritura serializada, paginación, límites por usuario y contención en jobs | Aislamiento bajo carga y recuperación tras acumulación de trabajo |
| 10,000 | Capacidad de procesos/almacenamiento y fallos de proveedor; distribución de carga y partición solo con evidencia | Escalado horizontal, redundancia ni RPO/RTO de ese volumen |

No se ejecutó carga agresiva ni se extrapoló capacidad. Un browser local y export exitoso no prueban disponibilidad del VPS. La comprobación pasiva de producción desde este entorno recibió403 de un proxy envoy; no se atribuye esa respuesta al servidor Siena. Chromium local no valida Safari/iPhone nativo, Chrome/Edge/Firefox reales.

## Plan de validación UX y performance pendiente

| ID | Escenario / procedimiento | Resultado esperado | Estado de este análisis |
|---|---|---|---|
| UX-T01a | Nombre de cuenta, árbol accesible/DOM Chromium ambos perfiles | Label Nombre asociado | FAIL reproducido; UX-R01/R02 |
| UX-T01b | Formularios cuenta/gasto/ingreso con VoiceOver/TalkBack | Nombres, hints y errores conectados; foco estable | NOT RUN lector real |
| UX-T02 | Claro/oscuro, captions de estado Agent y Settings | Contraste ≥4.5, texto legible | Cálculo de tokens ejecutado; capturas NOT RUN |
| UX-T03 | 301+ movimientos, llegar al más antiguo sin búsqueda | Continuación o aviso explícito | NOT RUN runtime; defecto estático UX-003 |
| UX-T04 | Rechazar consulta snapshot inicial/refresh | Error/reintento, sin spinner permanente ni borrado | NOT RUN runtime; rama estática UX-004 |
| UX-T05 | Sheet con teclado iOS, zoom200/400%, 320px | Acciones alcanzables, foco/escape/backdrop correcto | NOT RUN |
| UX-T06a | Touch scroll Chromium móvil, Settings | Alcanzar final del ScrollView | PASS en ruta/contexto UX-R03 |
| UX-T06b | Touch scroll Safari/iPhone PWA real y pull refresh | Se alcanza el último control; pull refresh no interfiere | NOT RUN plataforma real |
| UX-T07 | Tabs/back/transiciones en red lenta y reduced motion | Sin blanco ni contenido antiguo interactivo; preferencia respetada | Ver09 para E2E parcial; cobertura total NOT RUN |
| UX-T08 | Doble confirmación compra/transferencia y timeout | Una operación lógica o duplicado explícitamente confirmado | Ver04/09; no inferir por busy |
| UX-T09 | Datos vacíos, proveedor caído, key ausente, stale/mocks | Estado honesto, retry local, sin IA al abrir | Ver05/09; producción BLOCKED |
| UX-T10 | Captura LCP/INP/CLS en laboratorio y móvil real, caché fría/caliente | Presupuesto acordado y medidas sin regresión | NOT RUN; no métricasCWV |
| UX-T11 | Nativo iOS/Android, Safari, Firefox y Edge | Formularios, scroll, back, selectores y compartir consistentes | NOT RUN; export no equivale a binario |
| UX-T12 | Cambiar sesión y offline con SW actualizado | No mezclar datos; caché y sync por usuario; recuperación | Ver03/04/09, sin afirmación universal |

## Remediación propuesta

Priorizar UX-004 (fallos sin recuperación) y UX-003 (historial aparentemente incompleto), en paralelo con etiquetas/contraste UX-001/002. Traducir la presentación UX-005 sin cambiar contratos. Para rendimiento: medir primero LCP/INP/CLS y composición del bundle; evitar migrar framework o listas masivamente sin perfil. Preservar ScrollView/stack y patrones de recuperación de datos; no usar borrado de SQLite como solución de UI.
