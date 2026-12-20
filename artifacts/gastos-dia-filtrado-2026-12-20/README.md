# Capturar un gasto del día filtrado

Verificación local del 20 de diciembre de 2026 con Playwright en Chrome, autenticación simulada, datos ficticios y PostgreSQL desechable. Se usaron Node 22.23.2 y pnpm 10.33.0.

## Recorrido en escritorio

1. En [el formulario inicial](antes.png), la fecha era el 20 de diciembre. Al filtrar el día 18 aparecieron tres gastos por $150.00 y la opción «Usar 18 dic 2026 en Nuevo gasto».
2. Al activar la opción con Enter, [la fecha y el botón de guardado](despues.png) pasaron al día 18. El foco volvió a Concepto. Se conservaron concepto, monto, categoría y notas. No se envió ninguna solicitud de alta.
3. Al pulsar «Guardar gasto del 18 dic 2026» se registraron $42.50 con fecha `2026-12-18`. El filtro mostró cuatro gastos por $192.50 y el formulario conservó el día 18 para el siguiente registro.

También se probó el día 17 sin gastos previos. Al pulsar la opción con el ratón y guardar sin conexión, el gasto quedó pendiente. Al reconectar, PostgreSQL mostró un único registro por $13.25 del día 17.

La opción desapareció al coincidir las fechas, limpiar el día o elegir un mes. Cambiar la fecha manualmente conservó el filtro. Se comprobó el ajuste a 1440, 1366, 1280, 1024 y 768 px. A 375 px se conservó el diálogo móvil con «Guardar gasto» y sin la opción de escritorio.

## Comprobaciones

- Pasaron las 52 pruebas de `pnpm test expense-filters.test.ts expense-reader.test.ts expense-operations.test.ts expense-operations-integration.test.ts offline-expenses.test.ts offline-expense-observer.test.ts history-window-integration.test.ts`.
- Pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. ESLint terminó sin errores y con las tres advertencias existentes en CaptureIncomeSettings, GastosContent y data-table.
- En Windows pasaron 1215 de 1251 pruebas sin omisiones. Se reprodujeron los mismos 36 fallos en el commit anterior `49412ed` al ejecutar `api-authorization.test.ts`, `test-runner.test.ts` y `migration-history.test.ts`. Afectan a separadores de rutas, señales de procesos y el inventario de migraciones.
- En Linux pasaron 1239 de 1240 pruebas sin omisiones. Solo falló A11 en `migration-history.test.ts`. La copia con finales de línea de Windows presenta diferencias de checksum. Con los finales de línea de Git, la prueba en `49412ed` omite `20261203000000_receivable_notice_rollover` en su lista esperada. Se conservaron las pruebas y las migraciones originales.
