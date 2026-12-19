# A-02 — Control de capital atómico al editar un crédito

## Qué corrige

Antes, `PUT /actualizar-cliente/:id` leía el producto y los saldos de capital en consultas separadas, comprobaba el disponible en JavaScript y después hacía un `UPDATE`. Dos ediciones concurrentes podían pasar la comprobación con el mismo saldo y sobreasignar capital. Además, al cambiar de origen solo se validaba el aumento del costo, no el costo completo.

La RPC `v_actualizar_cliente` hace en una sola transacción:

1. Valida los datos de entrada y el plan de cuotas (la última cuota puede absorber el redondeo; el plan no puede superar el saldo).
2. Adquiere un bloqueo global de capital (`pg_advisory_xact_lock(837462915)`).
3. Bloquea la fila del crédito (`FOR UPDATE`) y lee su estado actual.
4. Calcula el disponible del origen nuevo/existente y exige el costo completo si cambia de origen, o solo el aumento si se mantiene.
5. Actualiza el crédito y devuelve la fila como JSON.

La segunda parte, `migracion-alta-retiro.sql`, crea:

- `v_crear_cliente_con_capital`: valida el plan, bloquea, comprueba el capital del origen y crea el crédito (con ID generado bajo el bloqueo). La usa `POST /agregar-cliente`.
- `v_retirar_ganancia`: bloquea, recalcula la ganancia disponible actual, valida el monto, genera el código único y registra el retiro. La usa `POST /retirar-ganancia`. Devuelve el retiro y los saldos antes/después que usa el PDF.

Las tres RPC usan el mismo bloqueo global. No se cambia la política de ganancia esperada que usa “Reinversión”; ese punto sigue siendo objeto de definición contable aparte.

## Archivos

- `migracion.sql`: crea/reemplaza la RPC, la comenta, restringe su ejecución a `service_role` (sin `PUBLIC`, `anon` ni `authenticated`) y recarga el esquema de PostgREST.
- `migracion-alta-retiro.sql`: agrega las RPC de alta y retiro con el mismo bloqueo.
- `reversion.sql` y `reversion-alta-retiro.sql`: eliminan las funciones. **Ejecutar después de revertir el servidor**, porque si se quita una RPC mientras el backend la llama, las rutas responden error.

## Cómo aplicar

La función se crea y se prueba primero dentro de una transacción que termina en `ROLLBACK`. Solo si esas pruebas pasan se aplica la migración en otra transacción. Nunca se ejecuta `migracion.sql` con autocommit.

La aplicación real debe hacerla el agente con conexión PostgreSQL de servidor, después de guardar un respaldo de `productos`, `capital_aportes`, `retiros_ganancias` y `cobranzas`, y tras verificar que la función no exista antes de crearla.

## Pruebas

- La RPC se compila y se prueba con datos temporales dentro de una transacción revertida.
- Después de aplicarla, se verifica su ACL, `SECURITY DEFINER`, `search_path` y que otra conexión quede esperando mientras el bloqueo está tomado (prueba de bloqueo con `lock_timeout`, sin guardar datos).
- Las pruebas del servidor usan un Supabase simulado con un doble de la RPC; cubren parámetros, mapeo de errores y la misma regla de capital.
- Suite completa: `npm test`.

## Rollback

1. Revertir el servidor al commit anterior (que usaba disponible + UPDATE directo).
2. Ejecutar `reversion.sql` en Supabase.
3. No hace falta restaurar datos: la migración no los modifica por sí sola.
