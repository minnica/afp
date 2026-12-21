# Orden de las compras y días completos en escritorio

Pruebas locales del 20 de diciembre de 2026 con Playwright en Chrome, autenticación simulada, gastos ficticios, API de AFP y PostgreSQL desechable.

## Reconstruir el 17 de diciembre

1. Se [arrastró la cuarta compra al primer lugar](arrastrar.png). La tabla resaltó el destino y se guardó el orden al soltar. Se movieron otras filas en ambos sentidos y se comprobó el uso de las flechas con el foco en la compra movida. El total se mantuvo en $684.50.
2. Se [marcó el día como completo](dia-completo.png). Tras recargar, el [calendario del filtro](calendario.png) mostró un punto verde y la etiqueta accesible «Día completo» en el 17. Al volver a esa fecha se recuperaron el orden y la marca. Reabrir conservó el orden.
3. Se agregó una compra de $24.50 al día completo. El día quedó pendiente y la compra sincronizada apareció al final. Se arrastró hasta la quinta posición sin alterar el borrador siguiente. El total quedó en $709.00.
4. Se marcó el día como completo y se quitó la compra añadida. El día se reabrió y el total volvió a $684.50. Cambiar una compra del día 16 al 17 reabrió las dos fechas. Mover una fila al final con Fin y restablecer el orden conservaron la marca.

## Filtros y recuperación

- Un día sin compras se pudo completar y reabrir. Las búsquedas por concepto y el orden por importe conservaron la secuencia. Para mover compras se volvió al día completo en la misma tabla.
- El día 18 se reunieron 103 registros de dos páginas. Con Inicio se movió la última compra al primer lugar y se regresó a la paginación.
- Al simular falta de espacio, fallaron las escrituras de orden y marca con un aviso y se conservó el estado anterior. Una segunda pestaña actualizó las dos preferencias y la primera recogió los cambios.
- A 768, 1024, 1280 y 1440 px se comprobó el ancho de página y la presencia de los siete controles. Sin seleccionar un día y en móvil a 375 px se comprobó que las acciones están ocultas.

## Almacenamiento y compatibilidad

En este navegador se guardan los identificadores de las compras por cuenta y fecha y una lista de días completos por cuenta. La marca es una preferencia de revisión manual. No bloquea el formulario ni verifica operaciones bancarias. Borrar los datos del sitio elimina las preferencias. No hay sincronización de estas preferencias entre dispositivos ni cambios en la base de datos.

Se reutiliza la secuencia de la [primera versión](ordenar-compras.png). Si el [orden anterior](orden-guardado.png) era parcial, las compras sin posición se muestran al final hasta el siguiente movimiento.

## Verificación técnica

En Linux con Node 22.23.2 y pnpm 10.33.0 pasaron `pnpm typecheck`, `pnpm typecheck:tests`, `pnpm test:types` y `pnpm build`. `pnpm lint` terminó sin errores, con las dos advertencias previas de React Compiler en CaptureIncomeSettings y data-table.

Pasaron las 66 pruebas específicas de Gastos, incluidas las diez de [orden y días completos](../../tests/expense-day-order.test.ts). En la ejecución completa de `pnpm test` pasaron 1253 de 1254 pruebas, sin omisiones. El único fallo fue el [ya documentado en A11](../gastos-dia-filtrado-2026-12-20/README.md). La lista esperada en `tests/migration-history.test.ts` omite la migración existente `20261203000000_receivable_notice_rollover`.
