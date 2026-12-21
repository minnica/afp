# Orden táctil y días completos en Gastos

Pruebas locales del 20 de diciembre de 2026. Se usaron Playwright, Chrome con entrada táctil emulada, autenticación simulada, compras ficticias, la API de AFP y bases PostgreSQL desechables. Queda pendiente la prueba en un teléfono físico.

## Revisión en el teléfono

1. En el filtro del 17 de diciembre se mantuvieron pulsados los seis puntos durante 300 ms y se [arrastró la cuarta compra al primer lugar](mobile-mover.png). Al soltar, «Pan y café» quedó en primer lugar y el total de los siete gastos se mantuvo en $684.50.
2. Se [marcó el día como completo](mobile-completo.png) y se comprobó que se podía reabrir. El [calendario del filtro](mobile-calendario.png) señaló tanto el 17 como el 16, un día sin compras.
3. Al acercar el dedo al borde inferior, la pantalla se desplazó hasta permitir mover la primera compra al final. Una pulsación corta y la cancelación del gesto conservaron la secuencia. Deslizar sobre el cuerpo de la tarjeta permitió recorrer la página.
4. Para el 18 de diciembre se reunieron 103 compras con **Ver día completo para ordenar** y se volvió a la paginación. Sin un día seleccionado, la lista de varias fechas ocultó los controles de arrastre.
5. Se comprobaron la página y el calendario a 320, 375, 390, 430 y 767 px de ancho sin desbordamiento horizontal.

## Sincronización entre dispositivos

Se usaron dos contextos de Chrome con la misma cuenta y almacenamiento independiente. La tabla de escritorio recibió el orden y la marca del móvil. Al reabrir el día y mover una compra en escritorio, el móvil recuperó los cambios al volver a la pantalla. Se modificaron las preferencias sin conexión y se comprobó el aviso de sincronización pendiente. Tras reconectar, la otra sesión recuperó el orden y la marca.

El [cliente](../../src/hooks/use-expense-day-sync.ts) agrupa cambios durante 200 ms. Consulta el estado al abrir Gastos, recuperar el foco o la conexión y cada 30 segundos con la pantalla visible. Usa la última revisión confirmada de cada fecha para [detectar cambios locales](../../src/lib/expenseDaySync.ts) y enviar hasta 50 días por petición. Al recibir cambios incompatibles sobre la misma fecha, conserva la versión que aceptó el servidor y avisa al usuario.

La [API](../../src/app/api/expense-days/route.ts) usa el propietario de la sesión y valida que las compras pertenezcan a esa cuenta y fecha. La [migración](../../prisma/migrations/20261220010000_expense_day_reviews/migration.sql) añade una tabla con RLS, una revisión por cuenta y día y un disparador que reabre las fechas afectadas por altas, bajas o cambios de fecha. La revisión contiene identificadores, marca y versión. El orden deja intactos importes y fechas de los gastos.

## Verificación técnica

- Pasaron las 117 pruebas seleccionadas y las 1,262 pruebas de la suite completa sin omisiones, incluidas las [regresiones de revisiones diarias](../../tests/expense-day-reviews.test.ts). Se verificaron el aislamiento de cuentas, los reintentos, los conflictos de revisión y la reapertura automática de días.
- Con Node 22.23.2 y pnpm 10.33.0 pasaron `pnpm build`, `pnpm typecheck`, `pnpm typecheck:tests` y `pnpm test:types`. `pnpm lint` terminó sin errores con dos advertencias previas de React Compiler en CaptureIncomeSettings y data-table.
- `pnpm db:verify` pasó en PostgreSQL 16.16 desde una base vacía y desde el historial anterior, con 48 migraciones, 47 tablas con RLS y sin diferencias de esquema. Se incorporó al verificador la migración existente `20261203000000_receivable_notice_rollover` que faltaba en la comprobación A11. En PostgreSQL 18 pasaron las pruebas de la aplicación, pero la comparación del catálogo histórico de A11 detecta las restricciones NOT NULL que esa versión expone de forma distinta.

Para habilitar la sincronización en un entorno compartido hay que aplicar la migración con `pnpm exec prisma migrate deploy` y publicar la web actualizada. La verificación solo modificó bases desechables locales.
