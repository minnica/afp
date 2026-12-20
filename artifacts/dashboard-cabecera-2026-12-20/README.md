# Accesos fijos de avisos y consumo mínimo

Verificación local del 20 de diciembre de 2026 con Playwright, autenticación simulada y datos ficticios. Se usaron diez tarjetas y cinco avisos para comprobar el comportamiento con una tabla larga.

## Todas las secciones de escritorio

Playwright recorrió las 13 secciones del menú con la compilación optimizada local. En cada una, la cabecera se mantuvo fija y ambos botones abrieron su ventana. El contador coincidió con los cinco avisos de prueba y «Consumo mínimo» mostró seis tarjetas en curso. Al cerrar las ventanas se conservó la sección de origen.

| Consulta verificada | Secciones |
| --- | --- |
| `GET /api/dashboard` | Dashboard y Análisis |
| `GET /api/dashboard/summary` | Mi dinero, Gastos, Registro automático, Compras a meses, Suscripciones, Ingresos, Cuentas por cobrar, Cuentas por pagar, Tarjetas, Crédito y deuda y Configuración |

En [Gastos](gastos.png), la entrada directa mostró el contador sin visitar el Dashboard. Abrir y cerrar ambas ventanas conservó el concepto escrito sin guardar y los 140 px de desplazamiento. Al cambiar el ancho de 1440 a 375 px aparecieron los iconos compactos. Al volver a 1440 px se recuperaron las etiquetas. Las páginas públicas Acerca y Privacidad no mostraron los botones ni consultaron datos del Dashboard.

Se repitió el recorrido a 768 px de ancho con el menú lateral abierto. Los títulos y los botones cupieron en las 13 cabeceras. Los títulos largos, como [Registro automático](registro-automatico.png), se repartieron en dos líneas.

## Dashboard

- En [escritorio](escritorio.png), los primeros elementos del Dashboard son el selector de mes, los totales y la tabla de pagos. Los dos botones caben en la cabecera desde 768 px de ancho.
- Al pasar de diciembre de 2026 a enero de 2027 y [desplazarse al final de la tabla](desplazamiento.png), la cabecera permaneció en el borde superior. Tras cerrar cada ventana, se mantuvieron enero de 2027 y los 336 px de desplazamiento.
- El contador de [Avisos importantes](avisos.png) coincidió con los cinco avisos visibles. Se pudo cancelar la ocultación de un aviso y cerrar la ventana con Escape.
- En [Consumo mínimo](consumo.png) se consultaron el desglose de una tarjeta, las metas alcanzadas y dos registros del historial de diciembre. Al cerrar el desglose con Escape, el foco volvió a la tarjeta.
- En [móvil](movil.png) se conservaron los iconos. A 375 px de ancho ambas ventanas abrieron sin desbordamiento horizontal. Se revisaron anchos de 320, 375, 767, 768, 1024 y 1440 px.

## Pruebas locales

Se usaron Node 22.23.2, pnpm 10.33.0 y una base PostgreSQL desechable en UTC.

- Pasaron las 77 pruebas de `pnpm test dashboard-breakdowns.test.ts history-window-integration.test.ts notice-dismissals.test.ts card-usage-presentation.test.ts card-usage-waivers.test.ts`.
- Pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. El análisis con `pnpm lint` terminó sin errores y con tres advertencias en CaptureIncomeSettings, GastosContent y data-table.
- En la suite completa pasaron 1238 de 1239 pruebas, sin omisiones. El único fallo, A11 en `tests/migration-history.test.ts`, también se reprodujo sobre los commits anteriores `3335f1c` y `b3ab57d`. La lista esperada omite la migración existente `20261203000000_receivable_notice_rollover`. Tanto la prueba como las migraciones permanecen intactas.
