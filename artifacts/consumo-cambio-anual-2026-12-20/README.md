# Consumo mínimo al cambiar de año

Verificación local del 20 de diciembre de 2026 con datos ficticios, autenticación simulada, Node 22.23.2, pnpm 10.33.0 y PostgreSQL desechable en UTC.

## Reproducción en la web

Antes de abrir la interfaz, el resumen devolvió `NO_CYCLE` para Tarjeta Verde. El último corte guardado era el 12 de diciembre. De diez tarjetas de prueba, solo una tenía enero de 2027 registrado.

Al abrir Tarjetas, la cabecera y la página compartieron un solo `POST /api/card-cycles` con la acción `ENSURE_CYCLES`. La respuesta indicó 119 ciclos nuevos de los 120 posibles para 2027. Seleccionar enero en el Dashboard no produjo otro POST. Tras recargar, la nueva preparación creó cero ciclos.

En [escritorio](actual.png) y [móvil](movil.png) quedó registrado un avance de $87.50 sobre una meta de $300.00. El [desglose](desglose.png) mostró el ciclo del 13 de diciembre al 12 de enero. La compra del día 12 se quedó en diciembre. La compra del día 13 sumó $87.50 al período de enero. La suscripción prevista de $40.50 se incluyó en la estimación de pago de $128.00 y quedó fuera del avance hasta registrar el cargo.

Al simular una respuesta 503 en la primera preparación, el Dashboard mostró el aviso y la tabla con las diez tarjetas. Abrir «Consumo mínimo» reintentó la operación y retiró el aviso.

## Regresiones

La [prueba de integración](../../tests/card-cycle-rollover-integration.test.ts) verifica el inicio de diciembre a medianoche de México, dos solicitudes simultáneas, el aislamiento entre cuentas y la conservación de fechas confirmadas y pagos. También cubre la primera apertura en enero, la asignación de compras a ambos lados del corte y la coincidencia entre el resumen y el Dashboard al consultar otro año.

Pasaron las 82 pruebas de `pnpm test card-cycle-rollover-integration.test.ts card-cycle-starts-integration.test.ts financial-day-integration.test.ts history-window-integration.test.ts card-usage-waivers.test.ts dashboard-breakdowns.test.ts financial-contracts-integration.test.ts`.

Pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. ESLint no encontró errores y mantuvo tres advertencias ajenas al cambio. Los archivos modificados pasaron la revisión individual.

En la suite completa pasaron 1239 de 1240 pruebas. El único fallo se reprodujo también en el commit previo `6be377c`. La prueba A11 de `tests/migration-history.test.ts` omite la migración existente `20261203000000_receivable_notice_rollover` en la lista esperada. Se conservaron esa prueba y las migraciones.
