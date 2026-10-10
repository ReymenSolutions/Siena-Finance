# Exportar a Excel

Pantalla `/export` → «Excel completo (.xlsx)». Se genera en el dispositivo (sin servidor, sin IA, sin tokens) y se descarga (web) o se comparte (nativo) con `features/share-file.ts` (`shareBinaryFile`).

## Contenido

`workspaceToXlsx` (`packages/domain/src/export/workbook.ts`), con filtros de periodo (Este mes / Últimos 3 meses / Este año / Todo) y de cuentas:

| Hoja | Qué trae |
| --- | --- |
| Resumen | Flujo del periodo en moneda base (ingresos, gastos, neto), «Por cuenta» (ingresos, otras entradas, gastos, otras salidas, moneda, saldo actual), saldos por moneda y gasto por categoría con %. |
| Movimientos | Fecha (como fecha de Excel), hora, tipo, monto con signo, moneda, monto base, cuentas, categoría y subcategoría, comercio, etiquetas, notas, origen. Filtros y encabezado fijos. |
| Cuentas | Saldo, tipo, institución, límite, visibilidad en Balance disponible, días de corte y pago. |
| Posiciones | Solo si hay: cantidad, costo promedio, precio, capital, valor, no realizado, realizado, dividendos. |
| Operaciones | Compras, ventas, dividendos, comisiones y splits del periodo. |

Formato Siena: encabezados lima, montos con separador de miles (los negativos en rojo), fechas reales, filas fijas, filtros, color de pestaña, pie de página «Siena Finance».

## Reglas de los totales

- «Ingresos» suma solo movimientos de tipo **Ingreso**; una quincena registrada como transferencia o ajuste de saldo aparece en «Otras entradas» de «Por cuenta».
- Un ingreso o gasto en la moneda base cuenta aunque no tenga `baseAmountMinor`; en otra moneda sin tipo de cambio no se suma y el Resumen avisa cuántos son.
- El periodo «Este mes» empieza el día 1: un pago del día 30 del mes anterior queda fuera.

## Cómo está hecho

`export/xlsx.ts` es un escritor mínimo de SpreadsheetML sobre `fflate` (sin dependencias nuevas, no agranda el bundle de forma notable): estilos, anchos, filas fijas, filtros, celdas combinadas y configuración de impresión. Las cadenas van en línea (`inlineStr`) y se limpian los caracteres que XML 1.0 no admite.

## Pruebas

`packages/domain/test/xlsx.test.ts` (paquete válido, ida y vuelta con el lector de `.xlsx` de importaciones) y `workbook.test.ts`. **No se ha validado abriéndolo en Excel real** (LibreOffice no corre en el entorno de desarrollo): si Excel marca un problema, reportarlo. Flujo de navegador: `apps/mobile/e2e/home-tab.mjs` (descarga del `.xlsx`). El Excel complementa a los CSV y al PDF; no los sustituye.
