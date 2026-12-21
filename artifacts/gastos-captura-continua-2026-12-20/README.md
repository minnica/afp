# Captura continua de gastos en escritorio

Pruebas locales del 20 de diciembre de 2026 con Playwright en Chrome, autenticación simulada, datos ficticios, API de AFP y PostgreSQL desechable.

## Dos gastos y un tercer borrador

1. Con tres gastos por $150.00 el día 18, se seleccionó «Usar 18 dic 2026 en Nuevo gasto». Se guardó un gasto por $42.50 y se detuvo su envío en el navegador.
2. El foco volvió a Concepto. Se [capturó el segundo gasto](captura-continua.png) por $25.00 y se pulsó Guardar mientras el primer envío seguía detenido. El indicador mostró dos gastos guardados en el dispositivo. Se empezó un tercer registro.
3. Se liberaron los envíos y se detuvieron las lecturas del historial. [El tercer borrador](historial-actualizando.png) conservó concepto, monto, notas y foco en Notas. Siguieron visibles la tabla y el total anterior.
4. Al liberar las lecturas, el historial mostró cinco gastos por $217.50. Se observaron dos altas con identificadores diferentes y dos consultas del historial en total. Ninguna respuesta alteró el borrador.

Durante el envío, la posición vertical del campo Fecha se mantuvo en 325 px a 768 px de ancho y en 293 px a 1024, 1280, 1440 y 1970 px. A 375 px se verificaron la apertura manual del diálogo, la espera durante el envío y la confirmación dentro del formulario.

## Recuperación

- Al simular una falta de espacio en IndexedDB, el formulario conservó concepto e importe y no salió ningún POST.
- Ante una respuesta 503 al enviar, se pudo seguir escribiendo. El gasto quedó pendiente y «Reintentar» utilizó el mismo identificador. El borrador se conservó.
- Sin conexión, el formulario quedó listo para otro gasto. Al reconectar, el gasto se sincronizó una sola vez.
- Ante una respuesta 503 al refrescar la lista después de guardar, se mantuvo la tabla y se indicó que el gasto ya se había guardado. La escritura no se repitió.

## Verificación técnica

Se usaron Node 22.23.2 y pnpm 10.33.0 en Linux. Pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. ESLint terminó sin errores, con las dos advertencias existentes en CaptureIncomeSettings y data-table. Los archivos de código modificados pasaron ESLint por separado.

Pasaron las 56 pruebas de `pnpm test expense-filters.test.ts expense-reader.test.ts expense-operations.test.ts expense-operations-integration.test.ts offline-expenses.test.ts offline-expense-observer.test.ts history-window-integration.test.ts`. Se añadieron cuatro regresiones para recargas superpuestas, páginas vacías, capturas durante un envío fallido y notificaciones entre pestañas.

En la suite completa pasaron 1243 de 1244 pruebas, sin omisiones. El único fallo fue el [ya documentado en A11](../gastos-dia-filtrado-2026-12-20/README.md). La lista esperada en `tests/migration-history.test.ts` omite la migración `20261203000000_receivable_notice_rollover`. Se conservaron esa prueba y las migraciones.
