# AFP

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

El propietario utiliza AFP para controlar sus finanzas personales, con acceso desde escritorio y celular.

## Product Purpose

Registrar gastos, ingresos y deudas y anticipar si el dinero disponible alcanza para los pagos futuros.

## Operating Context

La app utiliza saldos capturados por el usuario y movimientos registrados en AFP. El usuario eligió este mecanismo para Mi dinero; la sincronización directa con bancos queda fuera de este alcance.

## Capabilities and Constraints

El Dashboard abre con «Pagos de tarjetas». Todas las secciones del menú permiten consultar «Avisos importantes» y «Consumo mínimo» desde la cabecera fija. En escritorio los botones muestran el texto junto al icono.

En diciembre, al usar la web, AFP prepara los ciclos del año siguiente. «Consumo mínimo» incluye las compras elegibles hechas desde el día siguiente al corte de diciembre en el período de enero. Los ciclos guardados conservan sus fechas, importes y pagos.

Los pagos se consultan por mes de corte, incluso después de diciembre. Para los períodos futuros sin ciclo guardado, AFP estima fechas e importes a partir de los días habituales de la tarjeta, los cargos registrados, las compras a meses y las suscripciones. Los identifica como «Proyectado» y conserva los avisos y el consumo mínimo del día actual de México.

Mi dinero incorpora cuentas, conciliaciones, transferencias, asignación de movimientos, calendario de ingresos y gastos, proyección diaria resumida por mes y escenarios. Los pagos de crédito no duplican el consumo; los cobros pendientes no forman parte del saldo actual. Los rendimientos diarios pueden incorporarse automáticamente como cálculos de AFP, con tramos y calendario de abonos; los abonos reales y las conciliaciones los sustituyen sin duplicarlos. La nómina puede adelantarse al día hábil bancario anterior. La proyección depende de las condiciones configuradas. La interfaz está en español. El proyecto utiliza Next.js, Prisma y los componentes shadcn locales. El código activo de la web utiliza TypeScript/TSX: API, servicios, cálculos, formularios, componentes compartidos, hooks y páginas están tipados. La transición está cerrada: comprobación estricta con `allowJs: false`, sin adaptadores de JavaScript ni archivos vacíos en `src/`. La migración independiente de pruebas y helpers está completada en sus fases 0–6: todas las pruebas, cargadores, servidores de navegador y seeds usan TypeScript estricto con `allowJs: false`. El ejecutor descubre solo `.test.ts`; la auditoría final conserva los escenarios originales y documenta las fronteras con herramientas JS externas al alcance. Los scripts operativos, el service worker y Android mantienen sus lenguajes.

Mi dinero también permite consultar rendimientos por período y cuenta, empezando por el mes actual. Muestra como cifra principal el acumulado automático de días transcurridos, sin requerir capturas diarias; los abonos registrados sustituyen los cálculos de su cuenta y fecha. Conserva el origen de cada importe y estima cuánto podrían generar los saldos actuales en 7 y 30 días, sin capitalización. Una conciliación de saldo no demuestra por sí sola cuánto se ganó.

La captura de nómina BBVA, publicada y activada para la cuenta personal el 31 de octubre de 2026, puede sumar un ingreso estimado a Mi dinero al recibir un aviso sin importe, mediante una regla expresa por cuenta y cantidades netas por quincena. La evidencia original conserva la ausencia de importe; el saldo y el ingreso identifican la estimación. Confirmar el importe real actualiza el mismo ingreso. Los depósitos completos requieren una muestra propia revisada antes de automatizarse; los avisos faltantes no se reconstruyen a partir de importes.

Los cargos BBVA pueden liquidar automáticamente una cuenta por pagar simple mediante coincidencia única de fecha bancaria y saldo pendiente exacto, conservando una sola salida de la cuenta. Los avisos tardíos usan la fecha bancaria impresa cuando es válida. Ambigüedades entre deudas o entre una deuda y un pago de tarjeta requieren revisión; los préstamos conservan su tratamiento de capital e intereses. La vinculación de gastos genéricos existentes conserva los registros y protege ediciones y conciliaciones. Implementación local del 31 de octubre de 2026, pendiente de publicación.

El desglose de movimientos por cuenta explica el saldo desde la última referencia, con entradas, salidas, ajustes y saldos acumulados. Las búsquedas y filtros de mes no alteran los saldos de las filas. Los cambios de registros ya incluidos en una referencia se identifican como ajustes, con sus límites históricos; los importes estimados y los cálculos de AFP conservan su identificación. El detalle se consulta desde Cuentas y no modifica operaciones financieras. Publicado y verificado en el celular el 4 de noviembre de 2026.

Registrar retiro permite elegir una cuenta bancaria de salida y una cuenta de efectivo de destino, separando el total bancario del efectivo recibido. Ambos efectos pertenecen al mismo retiro; solo la diferencia reduce el dinero conjunto como comisión. La reversión afecta a ambas cuentas y respeta sus saldos de referencia. Los retiros históricos sin destino conservan su comportamiento anterior. Publicado el 10 de noviembre de 2026 con una corrección histórica puntual autorizada, sin duplicar el descuento bancario.

La corrección de un gasto automático con débito a retiro permite elegir la cuenta de efectivo y el importe recibido, conservando la salida bancaria y el aviso original. Los importes y destinos confirmados son idempotentes; se protegen ambas referencias de saldo. Un cargo bancario que omite el tipo de operación sigue requiriendo la identificación personal del retiro. Publicado el 14 de noviembre de 2026, con corrección puntual autorizada y verificación en la sesión real del teléfono; sin activar reglas ni actualizar la APK.

Las compras BBVA con aviso «Compra con TDD» conservan comercio y fecha bancaria y se registran como gastos de débito con la regla por cuenta y terminaciones aceptada por el propietario. La salida afecta directamente a la cuenta bancaria configurada. Una coincidencia de importe con una deuda o corte no convierte esa compra en un pago. Los registros conservan evidencia y protección de duplicados; los avisos históricos se recuperan mediante una revisión expresa.

La confirmación de suscripciones permite revisar gastos ya capturados y vincular el correcto conservando una sola salida, sus datos y su evidencia. La asociación futura requiere aceptar el comercio exacto y la tarjeta; utiliza las reglas existentes, sin habilitar formatos ni procesar históricos. Los casos ambiguos y los cambios concurrentes requieren revisión. Publicado el 11 de noviembre de 2026; la corrección histórica y la regla puntual autorizadas conservaron un solo gasto y la suscripción confirmada.

El consumo mínimo y el seguimiento de compras de Nu usan las compras registradas en AFP, incluidas capturas automáticas anteriores sin cotejo. La conciliación con el estado de cuenta es una comprobación opcional independiente del avance; no se confirma automáticamente. Cargos futuros, previsiones de suscripciones y discrepancias de importe permanecen aparte. La interfaz identifica el origen capturado y los cargos cotejados, y describe el cumplimiento según lo registrado. Implementación local del 15 de noviembre de 2026.

## Evidence on Hand

Los avisos web de corte abren Tarjetas con el estado de cuenta del ciclo exacto y sus fechas actuales de inicio, corte y límite de pago, todos editables. Un monto bancario ausente queda vacío. Guardar confirma monto y fechas en una sola transacción, actualiza el saldo y recarga los avisos; abrir o cerrar no registra cambios. Se consulta el ciclo con la sesión autenticada, independientemente del año o página visibles. Implementación local del 14 de noviembre de 2026.

Confirmar o corregir el corte real también deja el inicio del ciclo inmediatamente siguiente en corte + un día, si sus fechas siguen sin confirmar. Se respeta el inicio que el propietario ya confirmó y conserva su edición. La generación de ciclos toma también el corte confirmado del mes anterior, incluido diciembre → enero, sin confirmar el corte ni el límite siguientes. Ambos cambios se guardan en una transacción; los períodos imposibles requieren revisión. Extensión local del 14 de noviembre de 2026.

Los avisos web de cobros programados abren Ingresos con un formulario editable preparado desde la cuenta vigente del propietario: fecha programada, persona, concepto, tipo «Pago recibido», cuenta vinculada e importe esperado hasta el saldo pendiente. Guardar confirma el ingreso y actualiza la deuda; abrir o cerrar no registra movimientos ni reemplaza el borrador manual. La navegación normal mantiene los formularios cerrados en móvil. Implementación local del 14 de noviembre de 2026.

Los avisos y Calendar reconocen también los abonos recibidos hasta dos días antes de la fecha programada, con intervalos que impiden reutilizar el mismo ingreso en otra quincena. Se conserva la fecha real del ingreso, se excluyen fechas futuras y la revisión del prerrellenado usa la misma regla. Corrección local del 14 de noviembre de 2026.

La asociación de transferencias BBVA → Nu fue publicada y activada para la cuenta personal el 4 de noviembre de 2026, con autorización expresa. Admite destino Nu de tipo bancario o ahorro. Con una regla aceptada por cuenta, terminaciones e importe/tiempo, vincula ambos avisos y conserva el total entre cuentas. Los avisos deben ser nuevos tras la aceptación; los casos ambiguos, editados o ya registrados requieren revisión. La activación no corrige movimientos históricos.

Las transferencias Nu de igual importe en días distintos de México se distinguen por sus avisos independientes, conservando la revisión de registros manuales, reversiones, notificaciones reutilizadas y evidencias modificadas. La recuperación de un aviso histórico pendiente se realiza expresamente y conserva el original. Los rendimientos de una cuenta se calculan sobre su saldo: reunir en ella saldo disponible Nu y Cajita no acredita que todo el dinero genere intereses. Las conciliaciones con saldos confirmados conservan las diferencias pendientes sin inventar ingresos ni rendimientos.

La captura Android incorpora recibos de Uber desde notificaciones de Gmail como fuente optativa, publicada e instalada en la APK 0.9.0. Usa fecha e importe explícitos del recibo y terminaciones bancarias verificadas; los avisos recortados requieren revisión. La asociación con cargos bancarios y las propinas conservan evidencia, controles de duplicidad y decisiones personales. No consulta el buzón ni recupera correos históricos. Gmail está seleccionado en el teléfono personal y se confirmó la llegada de notificaciones completas en el diagnóstico del 9 de noviembre; falta cotejar una muestra registrada/vinculada antes de habilitar el formato por tarjeta. Las correcciones para variantes de Santander, propinas y cancelaciones Banamex fueron publicadas el 9 de noviembre. La recuperación histórica puntual autorizada conservó los cargos del viaje y la propina, sus notas y las evidencias originales, sin activar nuevas reglas.

README.md, prisma/schema.prisma y los módulos financieros existentes. Los datos financieros reales no se sustituyen por ejemplos; las pruebas usan datos ficticios aislados.

## Product Principles

- Explicar el origen y la fecha de cada importe.
- Conservar la diferencia entre confirmado, previsto y pendiente de completar.
- Evitar contabilizar dos veces una misma operación.
- Mantener el acceso y la interacción utilizables desde el celular.
