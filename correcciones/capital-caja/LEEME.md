# Regla de caja para capital, reinversión y retiros

## Qué se corrigió

El sistema calculaba la disponibilidad de Reinversión con la **ganancia esperada** de todos los créditos, aunque todavía no se hubiera cobrado. Además, el Capital Abonado usado (Bs 33,345.80) superaba los aportes (Bs 30,477.00), por lo que el reporte mostraba **Capital Disponible −2,868.80**.

La regla nueva usa el dinero realmente cobrado en los recibos:

- `usadoAbonado` = suma de `capital_utilizado` de productos con origen `Capital Abonado`.
- `usadoReinversion` = suma de `capital_utilizado` de productos con origen `Reinversion`.
- `cobradoTotal` = suma de `cobranzas.cuota` de todos los recibos.
- `totalRetirado` = suma de `retiros_ganancias.monto`.
- `deficitAbonado = max(0, usadoAbonado − aportes)`.
- **`capitalDisponible = max(0, aportes − usadoAbonado)`**: nunca negativo.
- **`totalReinvertido = usadoReinversion + deficitAbonado`**: incluye la parte de compras de Capital Abonado que se cubrió con dinero cobrado.
- **`gananciaDisponible = max(0, cobradoTotal − totalReinvertido − totalRetirado)`**: dinero efectivo para volver a prestar o retirar.
- `gananciaTotal` sigue siendo la ganancia esperada (precio de venta menos costo) y se muestra aparte como **Ganancia Total Esperada**.

La nueva función SQL `public.v_resumen_fondos()` calcula todo en un solo lugar. Las RPC `v_crear_cliente_con_capital`, `v_actualizar_cliente` y `v_retirar_ganancia` usan estos mismos disponibles bajo el bloqueo `837462915`.

### Comportamiento de las RPC

- Alta/edición con **Capital Abonado**: exige que el costo quepa en `capitalDisponible`. Hoy es 0, por lo que no permite nuevas compras de ese origen mientras no existan aportes suficientes.
- Alta/edición con **Reinversión**: exige que el costo quepa en `gananciaDisponible` (dinero cobrado). Hoy hay Bs 24,836.20; el equipo de Bs 1,130 del intento del propietario se puede registrar.
- La edición conserva la regla de exigir solo el aumento del costo cuando el origen no cambia, y el costo completo cuando cambia de origen. Una edición que no cambia datos financieros sigue permitida aunque exista el déficit histórico de aportes.
- Retiros: el límite es el dinero disponible según caja; ya no la ganancia esperada.
- Al crear con Reinversión, el costo aumenta `totalReinvertido` y baja el disponible en la misma cuantía. 

## Valores reales al 21-dic-2026 (solo lectura)

| Concepto | Valor |
|---|---:|
| Capital total aportado | 30,477.00 |
| Usado de Capital Abonado | 33,345.80 |
| Déficit de aportes cubierto con cobros | 2,868.80 |
| Capital Disponible | **0.00** |
| Usado de Reinversión | 13,800.00 |
| Total Reinvertido | **16,668.80** |
| Total cobrado en recibos | 41,555.00 |
| Total retirado | 50.00 |
| Dinero disponible para Reinversión | **24,836.20** |
| Ganancia total esperada (informativa) | 14,616.14 |

Con los datos actuales, un costo de Bs 1,130 dejaría Total Reinvertido en Bs 17,798.80 y disponible en Bs 23,706.20.

## Archivos

- `migracion.sql`: crea `v_resumen_fondos()` y reemplaza las tres RPC de A-02 para usar caja real.
- `reversion.sql`: restaura exactamente las definiciones anteriores de las tres RPC y elimina `v_resumen_fondos()`. Aplicar solo después de revertir el servidor que llama a la nueva función.

## Verificación

- Respaldo previo de las cuatro tablas y de las definiciones anteriores en `_backup_auditoria-20261219-152013/`.
- Ensayo en `BEGIN ... ROLLBACK`: resumen real, ACL, Capital Abonado rechazado con disponible 0, alta de prueba con costo 1,130 y origen Reinversión permitida, disponible rebajado a 23,706.20, retiro excedido rechazado y edición no financiera permitida.
- Migración aplicada en una transacción; los datos de productos, cobranzas, aportes y retiros quedaron idénticos al respaldo.
- Por PostgREST: `v_resumen_fondos()` devuelve los valores nuevos; un retiro de Bs 999,999 informa disponible 24,836.20 y un alta con Capital Abonado informa disponible 0.00, sin insertar datos.
- `npm run verify`: **71/71** pruebas.
