# Production readiness

Fecha:2026-10-18 (America/Mexico_City). Baseline `cc818b0`. Dictamen único para el alcance integral solicitado: **NO-GO**.

No significa que todas las funciones fallen ni que se haya observado un incidente; significa que faltan condiciones verificables para certificar Siena financiero/Agent multiusuario. Los fallos financieros confirmados son suficientes para no conceder GO; adicionalmente hay evidencia operacional/externa incompleta. No se cambiaron servicios ni configuración.

## Puertas de salida verificables

| Área | Estado observado | Criterio para cerrar | Evidencia requerida |
|---|---|---|---|
| Funcionalidad usuario | PARCIAL; alertas/restore seleccionados PASS, smoke FAIL por selector | Flujos críticos actuales completos, errores/retry/cancel/dobleenvío y persistencia, roles adecuados | E2E del commit candidato; invariantes de saldos y negativos |
| Administración | PARCIAL; AUTH-001 y OPS-005 confirmados, runner503 por módulo opcional apagado en fixture | Mutación atómica, actor/recurso auditados, no-admin denegado, recuperación aprobada | HTTP+SQLite+browser con ADMIN/MEMBER |
| Cálculos de inversión | FAIL FIN-003/006 | Splits/reverse/dust y snapshots compatibles conservan valor/costo; P&L no hereda residuo | Tests antes/después, múltiples lotes y roundtrips, comparación manual |
| Sync/offline | FAIL en merge sintético FIN-002; HTTP multidispositivo NOT RUN | Conflicto resoluble sin short, pérdida de intents ni bloqueo total | Dos dispositivos y órdenes de sync contrarios, drop/recovery |
| Cuotas MSI/estado | FAIL FIN-004/005 | Suma principal exacta, programado/vencido/pagado distintos | Monedas USD/MXN/JPY, cancelación/reversión y backup |
| Auth y aislamiento | PASS solo casos ejecutados; timeouts pendientes | Todos los casos críticos negativos y de recuperación cierran en entorno previsto; no acceso cruzado | Matriz03/09, sesiones/roles, MFA/passkeys reales según soporte |
| Cifrado y secretos | AUTH-002 condicionado; VPS UNVERIFIED | Producción no persiste personal en claro sin key; clave existente custodiada y recuperable | Presencia redactada, arranque Agent0/1, lectura/restauración de filas antiguas/nuevas |
| Dependencias/perímetro | SCA5 avisos; exploit no verificado; deep scan BLOCKED | Resolver/aceptar alcance documentado; completar scan formal y revisión de rutas realmente desplegadas | Versiones/digests y advisories vigentes, reporte formal, TLS/proxy/puertos/firewall/SSH |
| Agent determinista | PARCIAL; casos normalizados PASS, AI-002/003 | Flags consistentes, evidencia múltiple compatible, propuestas no ejecutan órdenes | Contratos, aislamiento, confirmación exacta/expirada/rechazada, regresiones motores |
| IA live | BLOCKED / NOT RUN | Key/model/workspace correctos, structured output y semántica de evidencia, consentimiento y error seguro | Smoke mínimo autorizado y acotado en staging, sin secretos en logs; no mocks visibles |
| Costos IA | AI-001/004 abiertos | Política Agent explícita, contabilidad total/idempotente/modelo efectivo, UNKNOWN conservado | Conciliación fixtures y proveedor autorizada, concurrencia/quota/cache |
| Market data y discovery | No habilitado para SaaS; licencia UNVERIFIED | Capacidades, monedas/listings/SIC, adjusted data/freshness y derechos comerciales confirmados | Evidencia contractual/proveedor; integración elegida aprobada y smoke real |
| Privacidad/borrado | OPS-006/007 y AUTH-004; legal NOT RUN | Retención y aviso consistentes, borrado/anonimización cubre feedback/backups y excepción justificada | Pruebas, política aprobada, validación jurídica/ARCO según operación |
| Backups | Restore JSON browser PASS; relay integral NOT RUN | Copia externa+claves/config independiente recupera servicio y evidencia | Simulacro fechado, integrity+lectura semántica, host aislado y responsables |
| RPO/RTO | Sin medición | Objetivos aprobados y medidos; propuesta inicial RPO≤24h/RTO≤4h no es garantía | Hora última copia, punto recuperado, tiempos reales y checklist06 |
| Observabilidad | OPS-003/004/005 abiertos | Alertas fuera del host, backup/job vigentes, export completo, actor/target y correlación | Inyección segura de fallos staging, alarma/resolución y export5001+ |
| UX/accesibilidad | UX-001 FAIL DOM, otros estáticos; touchscroll PASS parcial | Campos nombrados, contraste activo, >300historial, errores/retry; lector y teclado | WCAG2.2AA por criterio, ambos temas, Safari/iPhone/VoiceOver reales |
| Rendimiento/capacidad | Solo bundle local medido | SLO/presupuesto acordados, medición controlada y capacidad demostrada | LCP/INP/CLS/cpu/mem/p95 con dataset y concurrencia reales de prueba; no promesa10k |
| Entrega/rollback | Builds PASS; CI/branch protection no verificados | Pruebas críticas verdes, artefacto reproducible, migración compatible y rollback sin pérdida | Pipeline/protecciones actuales, digest/backup/acta de despliegue y rollbackstaging |

## Condiciones de una nueva evaluación

1. Cerrar o mitigar con aprobación documentada los P1, sin dar por cerrada una brecha solo por aceptar un riesgo desconocido.
2. Ejecutar la matriz crítica y registrar entorno/commit/resultados; resolver o explicar los tests que no terminan en5s y los E2E obsoletos sin reducir controles de seguridad/finanzas para hacerlos pasar.
3. Confirmar entorno/operación efectivos y restauración completa independiente. Healthok/401 sin sesión solo prueba una parte del enrutamiento.
4. Completar seguridad formal cuando exista servidor/plugin, revisión de privacidad jurídica y pruebas de hardware/proveedores necesarias para el producto anunciado.
5. Emitir nuevo dictamen por alcance exacto. Podría evaluarse CONDITIONAL GO para un alcance deliberadamente reducido, con responsables/plazos/controles y sin funcionalidades financieras defectuosas; **esta auditoría no lo concede**.

## Lo que no certifica esta entrega

Ni cumplimiento legal, OWASP, WCAG o ausencia de vulnerabilidades; ni rentabilidad de recomendaciones, precisión de datos premium, entrega push, integración broker/Wallet, alta disponibilidad o10,000usuarios. No hubo trading, contratación, despliegue, restauración productiva, cambio de permisos o corrección. No se pidió ni publicó ninguna clave.
