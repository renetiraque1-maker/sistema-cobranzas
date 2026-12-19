# M-03 — Integridad de recibos y numeración atómica

## Qué corrige

- `cobranzas.num_recibo` pasa a ser `NOT NULL` y `UNIQUE`. Antes no tenía restricción; dos sesiones podían generar el mismo siguiente número y la base lo aceptaba.
- La RPC `v_guardar_recibo` registra el pago en una transacción con un advisory lock propio (`837462916`). Calcula el siguiente número correlativo dentro del bloqueo, genera el id (la tabla no tiene default) y guarda el recibo.
- La RPC toma de `productos` los datos del crédito (cliente, CI, dirección, equipo, marca/modelo, IMEI, teléfono) y exige que el producto exista, esté activo y corresponda al CI. El navegador ya no puede fijar el número de recibo, la fecha ni alterar los datos del cliente con el payload.
- El backend valida que el monto sea positivo y llama a la RPC. El frontend envía el `productoId` del crédito seleccionado y deja de elegir el número de recibo.

## Qué no corrige

- No cambia la validación de planes ni el control de capital (eso es A-02).
- No impide que un operador registre dos pagos distintos para la misma cuota con números de recibo distintos; eso requiere ligar cada recibo a un plan de cuotas explícito (`producto_id` y calendario) y es parte del modelo pendiente de verificar con los contratos.
- No modifica recibos históricos ni la numeración de ventas del POS (`v_ventas.numero_venta` sigue con MAX+1 sin lock global). Ese punto del hallazgo M-03 queda pendiente.
- No toca fechas históricas ni el monto literal; sigue correspondiendo revisar los recibos observados.

## Archivos

- `migracion.sql`: comprueba que no haya `num_recibo` vacío ni duplicado, agrega `NOT NULL` + `UNIQUE`, crea `v_guardar_recibo` y restringe su ejecución a `service_role`.
- `reversion.sql`: elimina la RPC y retira la restricción. Aplicar únicamente después de revertir el servidor.

## Verificación

- Antes de aplicar: `cobranzas` tiene 94 filas, 0 vacíos, 0 duplicados y todos los números son de seis dígitos; máximo `000155`.
- La migración se prueba dentro de `BEGIN ... ROLLBACK` con ID de producto inválido/inactivo/CI distinto, monto ≤ 0, estado vacío, dos altas consecutivas y dos conexiones reteniendo el lock de recibos.
- Luego se aplica en una transacción y se comprueba que los datos de las tablas son idénticos al respaldo.
