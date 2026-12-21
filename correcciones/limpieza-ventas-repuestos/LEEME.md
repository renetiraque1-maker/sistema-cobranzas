# Limpieza de Ventas de Repuestos

Script: `limpiar-ventas-repuestos.sql`. Se ejecuta en Supabase → SQL Editor.

## Qué borra

Solo estas cuatro tablas del módulo de Ventas de Repuestos:

| Tabla | Filas al revisar el 2026-12-21 |
|---|---:|
| `v_pagos_venta` | 0 |
| `v_venta_items` | 7 |
| `v_ventas` | 5 |
| `v_productos` | 4 |

No toca Cobranzas: `productos`, `cobranzas`, `capital_aportes`, `retiros_ganancias`, `catalogo_modelos`, `profiles` ni `auth.users`.

## Qué hace el script

1. Crea un respaldo de las cuatro tablas en el esquema `respaldo_ventas_repuestos` (nombres con fecha `20261221`). Ese esquema no queda expuesto a `anon`, `authenticated` ni `service_role`.
2. Comprueba que las copias tengan las mismas cantidades que las tablas vivas.
3. Vacía las cuatro tablas y reinicia sus secuencias de `id` en 1.
4. Comprueba que quedaron en cero; si no, revierte todo.
5. Muestra el conteo final: las cuatro deben quedar con **0 filas**.

Todo ocurre dentro de `BEGIN ... COMMIT`.

## Antes de ejecutar

- Hacer una copia de seguridad del proyecto en Supabase si se quiere una segunda protección.
- Si el script ya se ejecutó una vez, no se puede repetir con los mismos nombres de respaldo: falla sin borrar nada. Para una nueva limpieza habría que usar otra fecha/nombres.

## Después de ejecutar

- La primera venta nueva se numerará `V-000001`.
- Los productos nuevos empezarán con `id` 1.
- No cargar datos reales hasta confirmar que el SQL Editor mostró las cuatro tablas en 0.

## Si se necesita volver atrás

Las filas originales están en `respaldo_ventas_repuestos.*_20261221`. Solo se puede restaurar mientras no se hayan cargado productos o ventas nuevas; luego habría que hacerlo con cuidado para no chocar con las claves. El respaldo no se borra automáticamente.
