# Avisos de cobro vencidos entre meses

El Dashboard y la cabecera móvil conservan el vencimiento original y muestran el importe que falta. La API de Android comparte ese cálculo. La ocultación dura hasta el final del mes en México y la fecha se conserva para registrar un abono posterior en Ingresos. Las cuentas existentes empiezan el seguimiento en noviembre de 2026 y las nuevas en su mes de creación.

## Verificación local

- **57 pruebas dirigidas correctas con PostgreSQL.** Se cubrieron el cambio de mes, la ocultación, los pagos anticipados, los parciales, el abono tardío aplicado a un solo vencimiento y el rechazo de un segundo pago después de que se cubre el importe.
- **Navegador, escritorio y móvil de 375 px.** Una mensualidad ficticia de noviembre apareció en diciembre con el importe restante. Desde el Dashboard se abrió el formulario, se guardó el pago de diciembre vinculado con noviembre y el aviso dejó de aparecer. La cabecera móvil abrió el mismo formulario con la fecha y el importe correctos.
- **Migración aditiva.** Se aplicó a una base local con una cuenta y un ingreso creados con el esquema anterior. El ingreso mantuvo fecha, importe y vínculo. Se comprobó el inicio de noviembre para la cuenta anterior y el mes de México para una cuenta nueva. `prisma migrate diff` confirmó la equivalencia con el esquema.
- **Compilación y tipos.** Pasaron `pnpm build` y los controles de tipos de pruebas y contratos negativos. ESLint terminó sin errores, con tres avisos en archivos ajenos al cambio.
- **Suite completa en Linux con Node 22.23.2 y PostgreSQL en UTC.** Pasaron 1235 de 1236 pruebas. La auditoría A11 de checksums históricos falló también al comprobar la versión anterior. Las migraciones históricas se mantienen tal como estaban en Git.

## Migración en producción

Antes de aplicar la migración se cotejaron los checksums históricos con los archivos originales de Git y se verificó la lectura del respaldo del esquema público. La migración se aplicó el 3 de diciembre de 2026. La lectura posterior confirmó que los datos anteriores de ingresos y cuentas por cobrar se conservaron, que RLS sigue activa y que el esquema coincide con Prisma.
