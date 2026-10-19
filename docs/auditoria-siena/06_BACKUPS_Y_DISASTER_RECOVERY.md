# 06 — Respaldos y recuperación ante desastres

Fecha: 2026-10-18 (America/Mexico_City). Base inspeccionada: `cc818b0`.

Auditoría de lectura. No se ejecutaron cron, backups, restauraciones ni despliegues. No hubo acceso al VPS, lectura de secretos o bases reales. Las instrucciones y conversaciones históricas no constituyen evidencia de recuperación actual.

## Estado real

El servidor actual usa Node y SQLite persistente en `/data/relay.db`, montado desde un volumen Docker. No usa el PostgreSQL futuro de `infra/postgres`. Existen scripts para snapshot, cifrado y comprobación. No se ha demostrado en esta auditoría que estén instalados o ejecutándose en producción. **No se certifican backups funcionales ni RPO/RTO efectivos.**

| Capa | Implementación y evidencia | Cobertura y límites |
|---|---|---|
| Persistencia | `deploy/siena/docker-compose.yml:94`; `Dockerfile.relay:13` | Volumen del relay: usuarios, sesiones/hashes, filas personales cifradas, sobres compartidos, AgentRuns, propuestas, chat, Monitoring, Advanced, feedback y logs. No se abrió el volumen real. |
| Snapshot | `backup.sh:35–45` | Contenedor sin red, raíz de solo lectura, capabilities eliminadas, `VACUUM INTO` y `integrity_check`. Snapshot consistente sin copiar aisladamente un WAL vivo. El montaje fuente permite escritura por la apertura SQLite actual. No se ejecutó el script. |
| Cifrado | `backup.sh:25–29`, `:49–50` | umask 077, temporal privado, salida age y permisos 0600. El temporal descifrado vive en disco hasta el trap; no hay garantía de borrado criptográfico. Custodia real de la privada: UNVERIFIED. |
| Frecuencia | `install-backup-cron.sh:88–102` | Cron diario 03:15 y primera ejecución al instalar. Instalación idempotente de su línea. Usa zona horaria del host, sin `CRON_TZ`; cron efectivo y éxito en VPS: UNVERIFIED. |
| Retención | `backup.sh:17`, `:54–59` | Default 30 días local, copias fechadas, hook externo opcional. No configura retención externa, inmutabilidad ni checksum/manifiesto. |
| Comprobación | `restore-check.sh:53–68` | Descifra, verifica integridad y ocho tablas legadas. No arranca el servicio, descifra datos con `SIENA_SECRET_KEY` ni comprueba AgentRuns/tesis/chat. |
| Backup individual | `packages/domain/src/backup/format.ts:28–33`, `:76` | JSON plano versionado, bigint exacto. Ledger, inversiones, estrategias, tesis/revisiones, reglas, oportunidades y ajustes. No incluye toda la evidencia server-side ni chat; no sustituye el backup del relay. |
| Restore individual | `packages/domain/src/backup/service.ts:122`, `:199–212`, `:260–273` | Permisos, merge por id/fecha, referencias, revisiones inmutables y transacción atómica. Suites y recorrido browser se consolidan en 09; no se afirma PASS por lectura. |
| UI individual | `apps/mobile/src/app/backup.tsx:75–89`, `:105` | Advierte que JSON contiene finanzas y confirma importación. Destino y cifrado del archivo exportado dependen del usuario. |

Los screenshots de feedback sí están en SQLite (`apps/relay/src/store.ts:318–329`) y entran al snapshot completo. No se reporta una exclusión de objetos que no existe en esta arquitectura. El código versionado permite reconstruir infraestructura; `.dockerignore` excluye correctamente `.env` y bases, por lo que una imagen no respalda las claves.

## Hallazgos

### OPS-001 — P1 — Recuperación completa y custodia externa de claves sin evidencia

**Clasificación:** brecha de evidencia operativa y riesgo potencial; no pérdida observada ni incidente confirmado.

- **Esperado:** restauración aislada desde una copia externa y configuración/claves recuperadas fuera del VPS, con tiempos medidos y lectura coherente de datos y evidencia.
- **Observado:** `backup.sh:35–49` cifra solo `relay.db`; no incluye `.env`, configuración externa del proxy ni referencias a la custodia de claves. Off-site es opcional (`:54–56`). `restore-check.sh:55–68` valida integridad y esquema básico. `docs/security.md:165` reconoce que perder/cambiar `SIENA_SECRET_KEY` vuelve ilegibles filas/TOTP. El checklist `docs/security.md:181` pide cron activo y restore exitoso; no hay evidencia actual de cumplimiento.
- **Capas equivalentes:** réplicas locales y JSON permiten rescatar algunos datos. Los sobres compartidos conservan E2E. Ninguno reconstruye necesariamente AgentRuns/chat/propuestas ni sustituye la clave perdida. age protege confidencialidad, no disponibilidad.
- **Impacto/probabilidad/alcance:** pérdida de información server-side ante pérdida simultánea de volumen/configuración; impacto alto, probabilidad no medida, todos los usuarios. No se afirma que la clave carezca de escrow externo: no pudo verificarse.
- **Reproducción propuesta:** en staging, recuperar copia externa, privada age y configuración/clave desde custodia independiente; arrancar sin proveedores live y comprobar autenticación, descifrado personal, tesis/revisiones y evidencia Agent. NOT RUN.
- **Remediación:** inventario cifrado de configuración y referencias a secretos; custodia independiente y probada; off-site con mínimo privilegio; copia offline o inmutable; manifiesto y simulacro mensual. Conservar `SIENA_SECRET_KEY`, sin rotarla como parte del simulacro.
- **Aceptación:** acta fechada de restore íntegro en host aislado desde off-site, tiempos/punto de recuperación medidos y responsable identificado; al menos una cuenta sintética, tesis y evidencia Agent recuperadas. «RESTAURABLE: sí» no basta.
- **Esfuerzo/dependencias:** 2–4 días, operación VPS, almacenamiento externo, gestor de secretos y staging.

### OPS-002 — P2 — El snapshot puede aceptar una base vacía de un volumen equivocado

**Clasificación:** riesgo de implementación confirmado por lectura; reproducción Docker NOT RUN.

- **Evidencia:** `backup.sh:18` acepta volumen configurable; `:35–40` usa Docker `-v` y abre `DatabaseSync` con creación por defecto; `:42–46` solo comprueba integridad y tamaño. Docker puede crear un volumen inexistente y SQLite una base vacía que supere integridad. `restore-check.sh:60` detectaría tablas faltantes, pero se ejecuta por separado.
- **Esperado/observado:** rechazar origen inesperado antes de declarar éxito y eliminar copias antiguas; el script no verifica identidad del volumen/base/tablas antes de cifrar. No se afirma que el nombre default correcto falle.
- **Protección equivalente:** comprobación posterior por restore-check y custodia de copias anteriores; no impiden el falso positivo inicial.
- **Reproducción propuesta:** Docker aislado con volumen desechable inexistente y destinatario age de prueba; comprobar código/salida/tablas. No se creó volumen aquí.
- **Impacto/probabilidad:** backup falso positivo tras typo o cambio de nombre del proyecto; probabilidad condicionada a configuración operativa, alcance relay completo.
- **Remediación:** comprobar volumen y archivo existentes, esquema/identidad esperados y manifiesto sin contenidos privados; fallar antes de aplicar retención si no coinciden. Distinguir instalaciones legítimamente vacías.
- **Aceptación:** origen inexistente/ajeno falla sin declarar éxito ni borrar copias válidas; instalación vacía legítima tiene caso explícito y comprobado.
- **Esfuerzo:** 0.5–1 día y prueba aislada.

## RPO, RTO y estrategia 3-2-1

| Concepto | Garantía verificada | Objetivo recomendado, pendiente de aprobación y simulacro |
|---|---|---|
| RPO relay | Ninguna: cron/último éxito no inspeccionados | ≤24 h como mínimo inicial con backup diario exitoso y copia externa. Evaluar ≤1 h si el negocio exige menor pérdida de historial. |
| RPO dispositivo | Ninguna; sync y export no garantizan copia independiente | Declarar pérdida aceptable de registros no sincronizados y mostrar último sync/export. |
| RTO servicio | No medido | ≤4 h para host alterno, configuración, claves, base y smoke autenticado; validar antes de prometerlo. |
| PITR | No se encontró archivado continuo de WAL | Snapshots dan puntos discretos; no prometer recuperación a cualquier segundo. |
| Recuperación individual | Restore JSON existe; snapshot relay es multicuenta | Extracción/reimportación aislada por dueño y autorizada; no sobrescribir toda la base para rescatar una cuenta. |
| Alta disponibilidad | Un relay y un volumen SQLite en un host | Aceptar explícitamente este punto único de fallo para escala inicial; no añadir clusters sin necesidad medida. |

Cron diario no equivale a RPO garantizado: un fallo puede extender indefinidamente la antigüedad de la copia. Backup local cifrado 30 días en el mismo host no cumple por sí solo 3-2-1. El hook permite una segunda ubicación; faltan evidencia de tercera copia/segundo medio/inmutabilidad y acceso independiente. La retención externa no se gobierna con el `find` local. No se verificó protección ransomware del host; root/Docker pueden borrar volumen y copias locales.

## Procedimiento recomendado, sin ejecutar

1. Acordar responsable, criticidad y RPO/RTO; registrar commit/imagen y esquema asociados a cada snapshot.
2. Verificar con acceso autorizado el cron, última ejecución exitosa, edad/tamaño de copias y permisos, sin copiar valores secretos al informe.
3. Custodiar configuración y `SIENA_SECRET_KEY` cifradas fuera del VPS. Evitar imprimir privadas en terminales compartidos. `install-backup-cron.sh --generate` muestra la privada (`:34`) y limpia pantalla (`:44`), lo que no borra grabaciones del terminal.
4. Copia off-site independiente y, cuando sea viable, retención inmutable con credenciales incapaces de borrar generaciones anteriores.
5. En staging limpio, recuperar una generación, descifrar y comprobar esquema, referencias y manifiesto; recuperar configuración sin credenciales externas innecesarias.
6. Levantar el commit correspondiente con pagos/mail/proveedores apagados y puertos loopback. Verificar login, finanzas sintéticas, tesis/revisiones, AgentRuns, propuestas, chat y ajustes.
7. Medir tiempo/punto de recuperación y comparar recuentos/referencias. Registrar resultado sin datos personales; destruir temporales según política.
8. Documentar retorno/rollback, autorización durante incidentes y reaplicación de borrados para no resucitar cuentas eliminadas.

## Matriz de validación

| ID | Módulo / rol / acción | Precondición y procedimiento | Esperado | Observado | Estado |
|---|---|---|---|---|---|
| OPS-T01 | Backup / operador / inventario | Lectura de scripts y líneas | Identificar mecanismos reales | Snapshot, cifrado, cron y checker identificados | PASS solo de inventario estático |
| OPS-T02 | Backup / operador / VPS | Acceso al cron y última ejecución | Copia vigente y exitosa | Sin acceso VPS | BLOCKED |
| OPS-T03 | DR / operador / restore completo | Host aislado+copia externa+claves | Servicio y lecturas coherentes; RTO medido | No ejecutado | NOT RUN |
| OPS-T04 | Backup / operador / origen errado | Docker efímero sin volumen previo | Fallo sin falsa copia ni retención | Derivado de código; no ejecutado | NOT RUN |
| OPS-T05 | Backup JSON / usuario / restore | Dataset sintético y tests existentes | Validez, permisos, atomicidad y compatibilidad | Suites revisadas; ejecución consolidada en 09 | NOT RUN en esta subauditoría |
| OPS-T06 | Operaciones / backup fallido | Staging con copia vencida | Alarma independiente | Solo log local/hook opcional identificados | NOT RUN; OPS-003 en 07 |

El Deep Security Scan formal está bloqueado por herramienta ausente; esta revisión operativa no sustituye su workflow ni su dictamen.
