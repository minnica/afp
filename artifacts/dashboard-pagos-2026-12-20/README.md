# Pagos de tarjetas de meses futuros

Verificación local del 20 de diciembre de 2026 con Node 22.23.2, pnpm 10.33.0, PostgreSQL desechable en UTC, autenticación simulada y datos ficticios. No se modificó producción.

## Navegación y cifras

En [escritorio](escritorio.png) y [celular](movil.png), enero de 2027 muestra un ciclo guardado y dos proyectados. Las tres filas suman $340.65, repartidos entre las dos quincenas. El límite de febrero pertenece al corte de enero.

| Mes de corte | Nómina Q15 | Nómina Q30 | Total |
| --- | ---: | ---: | ---: |
| Diciembre 2026 | $120.65 | $270.00 | $390.65 |
| Enero 2027 | $120.65 | $220.00 | $340.65 |
| Diciembre 2027 | $120.65 | $120.00 | $240.65 |
| Enero 2028 | $80.15 | $160.50 | $240.65 |

Playwright en Chrome verificó las flechas en ambos sentidos, las pestañas, la selección de febrero de 2028 en móvil y «Mes actual». Se revisaron anchos de 1550, 375 y 320 px. Al demorar 800 ms la consulta de 2027 y regresar a diciembre de 2026, se conservó el período seleccionado con $390.65.

## Pruebas

- Pasaron las 36 pruebas de `pnpm test dashboard-breakdowns.test.ts history-window-integration.test.ts card-payment-presentation.test.ts`. Cubren el día de México, febrero bisiesto, el inicio tras un corte real de diciembre, mensualidades, suscripciones omitidas, prioridad del ciclo guardado y ausencia de escrituras en ciclos y gastos.
- Pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. Se generaron las 53 páginas estáticas. Para ESLint y el build se amplió el límite de memoria de Node a 7600 MiB. `pnpm lint` terminó sin errores, con tres advertencias en CaptureIncomeSettings, GastosContent y data-table.
- La suite completa con PostgreSQL registró **1238 de 1239 pruebas correctas**, sin omisiones. Se reprodujo el fallo de A11 en el código original de `d6eff7f`. La lista esperada en `tests/migration-history.test.ts` no incluye `20261203000000_receivable_notice_rollover`, ya presente en el repositorio. Las migraciones y esa prueba quedaron intactas.
