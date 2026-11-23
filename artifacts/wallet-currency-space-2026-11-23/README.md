# Espacio entre moneda e importe en avisos de Google Wallet

El 16 de noviembre AFP recibió dos avisos Wallet de la tarjeta DiDi y los dejó en revisión como `UNKNOWN_FORMAT`. Ambos traían un espacio no separable (U+00A0) entre `MXN` y el importe. El historial de Wallet de esa tarjeta también mostró dos cargos de ese día que carecían de un aviso recibido por AFP. El cotejo con el servidor se hizo en transacciones de solo lectura.

El analizador admite ahora ese carácter opcional en la gramática compartida por DiDi, Joy Banamex, Nu y BBVA. El formato conserva sus validaciones de comercio, moneda, importe, terminación y fecha. El analizador local propuso los importes de ambos avisos y un alias bancario verificado de la tarjeta DiDi.

## Verificación local

- La prueba nueva falló con `UNKNOWN_FORMAT` en el código anterior. Con el cambio pasaron las 44 pruebas dirigidas.
- Pasaron `typecheck`, `typecheck:tests` y `test:types`. ESLint reportó cero errores y tres advertencias en archivos ajenos al cambio.
- La suite general en Windows, con Node 24 y sin PostgreSQL desechable, tuvo 676 pruebas correctas, 37 fallos y 67 omisiones. El código anterior tuvo los mismos 37 fallos y 67 omisiones en ese entorno.
- Next.js 16.4.3 detuvo la compilación de producción por sus avisos de seguridad. Se actualizaron Next.js y su configuración de ESLint a 16.4.5. La compilación local terminó correctamente y la auditoría de producción pasó de ocho avisos a uno en la dependencia transitiva `effect`. [Publicación de seguridad de Next.js](https://nextjs.org/blog/november-2026-security-release).

## Recuperación autorizada

Se ensayó la operación completa y se verificó su reversión. Los cuatro cargos se guardaron en una transacción. Dos conservan sus avisos originales y el historial de análisis. Los otros dos se registraron como gastos faltantes con el historial de Wallet como origen. Una lectura independiente confirmó cuatro gastos únicos del día, con la categoría Por clasificar y estado Por conciliar. El respaldo acotado, las comprobaciones contra el historial de la tarjeta y las referencias internas permanecen en almacenamiento privado.

## Publicación

Vercel confirmó el despliegue de producción `dpl_2DX9eNte6nJFjoPEbxJqrz7hhiBB` como READY y asignado a `finanzas.garatachia.com`. Los hashes del analizador, el manifiesto de dependencias y el lockfile publicados coinciden con los probados. El login respondió HTTP 200. Las API de gastos y avisos rechazaron peticiones sin sesión con HTTP 401 y `Cache-Control: private, no-store`. Una nueva lectura confirmó los cuatro gastos tras el despliegue.
