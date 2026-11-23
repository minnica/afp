# Aviso de pago total de Mercado Pago

Mercado Pago cambió el título y el cuerpo de la confirmación del pago total. El analizador `mercadopago.card-payment.es.v1` admite las dos combinaciones comprobadas. La nueva usa el título «Pagaste $ … y cubriste la deuda de tu tarjeta» y el cuerpo «¡Recuperaste todo tu límite disponible!». La regla `MERCADOPAGO_NOTICE` exige un único destino autorizado, un único corte pendiente y una coincidencia exacta del total. El día se toma de la publicación en hora de México.

## Verificación

- La regresión reprodujo `INCOMPLETE_FORMAT` con el analizador anterior. Pasaron 32 pruebas dirigidas con la corrección.
- Pasaron 39 pruebas con PostgreSQL desechable y migraciones aplicadas. El aviso nuevo liquidó un corte ficticio una sola vez, incluso al repetir su entrega.
- Pasaron la compilación y los tres controles de tipos. ESLint conservó las tres advertencias previas. La suite general en Windows con PostgreSQL tuvo 1,196 pruebas correctas y 46 fallos reproducidos con el código anterior.
- La interpretación local del aviso real identificó el importe, el día y la cobertura total. La consulta de la regla existente y del aviso fue de solo lectura.

## Corrección de descuentos duplicados

Los dos cargos genéricos duplicados se reclasificaron como evidencia de los pagos existentes de Banamex 1 y DiDi. La operación autorizada conservó los importes y fechas de ambos cortes, los avisos originales y el historial de cada cargo reclasificado. Una lectura independiente confirmó un único descuento por pago y el saldo corregido de BBVA CUENTA. El respaldo acotado y los identificadores se conservan en almacenamiento privado.

## Publicación

La vista previa `dpl_6gqEoo5kUwyMJhtsBqLEmjZy7yo7` compiló y el login respondió HTTP 200. Vercel confirmó el despliegue `dpl_8S942A9pMDSyCLtrF3C6bo2P36Bu` como READY en `finanzas.garatachia.com`. El analizador publicado coincide por hash con el probado. En producción, el login respondió HTTP 200 y la API de movimientos sin sesión respondió HTTP 401 con `Cache-Control: private, no-store`. Se verificó que la regla automática de Mercado Pago está activa.

La revisión inicial de registros de producción mostró dos avisos de obsolescencia de `pg` en rutas de Gastos.
