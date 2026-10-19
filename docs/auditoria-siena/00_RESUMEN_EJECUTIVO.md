# Resumen ejecutivo — auditoría integral de Siena

Fecha de auditoría: **2026-10-18**, America/Mexico_City. Snapshot inmutable auditado: **`cc818b0edbf37a456065143f6908ee4ab8a53c2d`**, rama local main. No se actualizaron fuentes desde remoto durante la auditoría. Alcance: repositorio, pruebas existentes, reproducciones adicionales con datos sintéticos y PWA local. **Cobertura runtime parcial; producción, hardware móvil, proveedores live y scan profundo formal no certificados.**

## Diagnóstico y dictamen

**NO-GO para certificar la salida general a producción de Siena con inversiones/Agent multiusuario en el alcance solicitado. Riesgo global: ALTO.** Hay defectos financieros reproducibles y controles operativos sin evidencia suficiente; el sistema no puede declararse seguro, consistente o recuperable solo por sus archivos o por pruebas previas marcadas TESTED. El dictamen no afirma un incidente ocurrido en el VPS ni ordena detener/desplegar servicios: esta entrega es una auditoría sin implementación.

Siena es una PWA/app Expo con libro financiero local SQLite/sql.js, dominio TypeScript y relay Node+SQLite. El relay tiene cuentas ADMIN/MEMBER, sesiones/dispositivos, sync personal cifrado con clave del servidor, shared E2E, pagos y APIs IA/mercado. OWNER/EDITOR/VIEWER son roles de workspace distintos. Postgres tiene DDL de referencia, pero no es el motor ejecutado por el relay inspeccionado. Agent usa contratos y evidencia propios, capacidades/flags separados y confirmación para cambios; no se encontró integración de órdenes reales. No se agrega infraestructura por esta auditoría.

## Evidencia y cobertura real

- Inventario estático: **96 archivos de rutas/layout/fallback** y **1,234 declaraciones interactivas en131 archivos**; incluye familias dinámicas, no1,234 instancias observadas con datos reales. Índice y trazabilidad en01.
- Pruebas existentes consolidadas por caso: **890: 887 PASS / 3 FAIL**, con el último resultado ejecutado por caso y los intentos previos preservados en09. No equivalen a validar todos los botones ni todos los controles financieros.
- Typecheck y lint terminaron satisfactoriamente en la copia aislada. `pnpm check` completo no cerró verde: se preservan fallos/timeouts y se revalidaron casos con workers acotados; no se cambiaron aserciones ni límites de5s para hacerlos pasar.
- Bundle relay y export web: PASS. JS principal3,481,334bytes; gzip local905,023bytes. No mide transferencia, Core Web Vitals ni capacidad productiva.
- Browser: alertas50/75/90/100 y deduplicación PASS; backup/restore PASS, patrimonio sintético47,650 sin cambio y segundo restore sin duplicados. Smoke FAIL por selector Comida desactualizado. Admin completó sus aserciones; el runner falla por503agent_disabled del Monitoring opcional apagado en el fixture, no por esas acciones administrativas. Detalle en02/09. Touchscroll y Sheet PASS parciales en Chromium móvil/escritorio; etiqueta Nombre FAIL reproducido. Safari/iPhone/VoiceOver/Firefox/Edge NOT RUN.
- Reproducciones adicionales: financiero, permisos, Agent y logs con SQLite efímero, handlers reales y proveedores de prueba explícitos. Los fixtures no son evidencia financiera ni IA live.
- SCA real del registro:5advisories (1critical,3high,1moderate) en el lockfile; **explotabilidad Siena pendiente**. No convertir critical de librería transitiva en P0 de aplicación automáticamente.
- Única comprobación pública actual `/healthz`: HTTP403, serverenvoy; no permite atribuir causa al relay ni certificar el despliegue. Las capturas/health401 aportadas en conversaciones anteriores no son revalidación del VPS actual.

## Hallazgos por prioridad y naturaleza

**30 registros priorizados:** 7 P1, 20 P2 y 3 P3; **ningún P0 confirmado**. Incluyen defectos, riesgos condicionados, deuda de gobierno y brechas de evidencia; no son30 vulnerabilidades explotables ni prueba de ausencia de otras vulnerabilidades.

| Prioridad | ID | Qué afecta y límite de evidencia |
|---|---|---|
| P1 | FIN-006 | Snapshot pre-split aplicado a cantidad post-split duplica valoración sin nuevo evento económico. Repro local sin proveedor. |
| P1 | FIN-003 | Reverse split de fracción deja costo oculto y contamina P&L posterior. Borde de precisión válido, no incidente observado. |
| P1 | FIN-002 | Dos ventas offline válidas por separado producen conflicto que restore rechaza; evita corrupción local pero no reconcilia. HTTP dos dispositivos pendiente. |
| P1 | AUTH-002 | Agentoff en producción no exige key para persistencia personal; factory sin key escribe p.JSON. Configuración efectiva VPS desconocida. |
| P1 | AI-001 | Uso standalone queda fuera de agregados admin y la allowance mensual Agent está diferida. Cuotas separadas son decisión histórica; no evasión del consentimiento ni bloqueo global. |
| P1 | DEP-001 | Dependencias reportadas vulnerables; distinguir parsingruntime, herramientas build y devtools antes de concluir exposición. |
| P1 | OPS-001 | No hay evidencia actual de recuperación integral desde off-site con claves/configuración recuperadas independientemente. No se afirma pérdida. |

Otros defectos incluyen cuotas MSI que no suman principal, estado pagado deducido del calendario, mutación administrativa parcial, flags Agent inconsistentes, confirmaciones de tesis incompletas, omisión de auditoría de roles, retención/export de logs, feedback conservado al borrar usuario y accesibilidad/historial/error UI. FIN-001 se **redujo a riesgo mitigado** al encontrar y probar serializeCalls: no presentar un falso positivo de concurrencia en la UI actual.

## Estado funcional real

| Área | Clasificación acotada |
|---|---|
| Libro local, transferencias y presupuestos | Implementados y verificados en casos seleccionados; no certificación universal. Alertas y restore browser comprobados. |
| Inversiones/patrimonio/MSI/sync offline | Implementados con defectos reproducidos; no aceptar métricas corporativas/P&L sin cerrar FIN. |
| Auth/administración | Implementados; controles positivos y negativos en fixtures, mutación parcial confirmada y algunas pruebas timeout sin cierre. Hardwarepasskeys, MFA real y prod pendientes. |
| Agent | Foundation/motores/contratos implementados con límites y defectos de gobierno/flags/evidencia; modelos y datos externos live no verificados. |
| Discovery global, broker execution, inversión autónoma | No implementados en el alcance inspeccionado. La existencia de enums o botones deshabilitados no los implementa. |
| Backups/operaciones | Scripts y controles presentes; restore JSON local comprobado; DR integral, cron/off-site/TLS/firewall/SSH efectivos no verificables sin acceso. |
| Seguridad integral y privacidad legal | Revisión documental/SCA/pruebas parciales; scan formal profundo bloqueado, no certificación OWASP/WCAG/legal. |

## Recomendaciones ejecutivas y bloqueantes

1. Seguir el orden exacto de10: FIN-006 → FIN-003 → FIN-002; verificar y cerrar AUTH-002, costosAgent, dependencias y restauración integral en paralelo cuando sea independiente.
2. No resolver datos faltantes con mocks visibles ni ajustar precios/ventas para que una gráfica parezca correcta. Mantener provider/licencia pendientes y NO_RECOMMENDATION donde corresponda.
3. Validar en staging el entorno exacto: roles, flags, keypresente sin exponerla, modelos/workspace, sync multidispositivo, sesiones, backup/restore y alertamiento externo.
4. Recuperación ADMIN, retención y ARCO requieren decisiones de gobierno y validación jurídica aplicable; no declarar cumplimiento por tener una política.
5. Resolver los fallos/limitaciones de pruebas y obtener evidencia de las puertas de11 antes de cambiar dictamen. No exigir una refactorización masiva ni duplicar clientes, autenticación, logs o schedulers.

## Entregables

| Archivo | Contenido |
|---|---|
| [01_INVENTARIO_FUNCIONAL.md](01_INVENTARIO_FUNCIONAL.md) | Rutas, componentes, acciones, servicios/endpoints y trazabilidad estática |
| [02_AUDITORIA_FUNCIONAL_QA.md](02_AUDITORIA_FUNCIONAL_QA.md) | Usuario/administrador, repros y límites |
| [03_AUDITORIA_CIBERSEGURIDAD.md](03_AUDITORIA_CIBERSEGURIDAD.md) | Controles, SCA, permisos y scan formal bloqueado |
| [04_INTEGRIDAD_FINANCIERA_Y_DATOS.md](04_INTEGRIDAD_FINANCIERA_Y_DATOS.md) | Cálculos, transacciones, sync y reproducciones financieras |
| [05_AUDITORIA_AGENTE_IA.md](05_AUDITORIA_AGENTE_IA.md) | Motores/tools/evidencia/cuotas y límites live |
| [06_BACKUPS_Y_DISASTER_RECOVERY.md](06_BACKUPS_Y_DISASTER_RECOVERY.md) | Backup, continuidad y RPO/RTO propuestos, no garantizados |
| [07_LOGGING_OBSERVABILIDAD.md](07_LOGGING_OBSERVABILIDAD.md) | Auditoría, retención, export y privacidad |
| [08_UX_UI_RENDIMIENTO.md](08_UX_UI_RENDIMIENTO.md) | DOM/AX/scroll, temas, métricas y escenarios de escala |
| [09_MATRIZ_COMPLETA_DE_PRUEBAS.md](09_MATRIZ_COMPLETA_DE_PRUEBAS.md) | Resultado individual, procedimientos, intentos y pendientes |
| [10_PLAN_DE_REMEDIACION.md](10_PLAN_DE_REMEDIACION.md) | Causa, riesgo, esfuerzo, dependencias y aceptación por ID |
| [11_PRODUCTION_READINESS.md](11_PRODUCTION_READINESS.md) | NO-GO y puertas verificables para reevaluación |

## Limitaciones y custodia de evidencia

Los comandos/reproducciones autocontenidos en los informes y los resultados individuales de09 permiten continuar sin depender de la memoria del chat. Logs/screenshots/JSON bajo`/tmp/siena-audit-*` son evidencia temporal, **no un archivo durable ni un backup de producción**. Preservarlos por el proceso aprobado si se requiere cadena de custodia. Solo se crearon estos doce Markdown en docs/auditoria-siena; fuentes/configuración/datos existentes no se corrigieron. La verificación final por hashes se registra en09.

Deep Security Scan formal permanece **BLOCKED**: [skill](skill://Plugin_1e648473be9c8191a91ac3947151af55/deep-security-scan/SKILL.md), instrucción: “If the tool is unavailable, stop and explain that Deep Security Scan requires the Codex Security plugin server.” Se detuvo ese flujo; SCA y pruebas de permisos no lo sustituyen. No se inventaron tokens medidos ni informe sellado del plugin.
