# Extracción de Supabase para revisar depósitos, clientes y capital

El archivo [auditoria-supabase-extraccion.sql](auditoria-supabase-extraccion.sql) contiene **una sola consulta de solo lectura** (`SELECT`). No crea, modifica ni borra nada.

## Cómo ejecutarla

1. Entra a Supabase → tu proyecto → **SQL Editor** → **New query**.
2. Copia todo el contenido de `auditoria-supabase-extraccion.sql` y pégalo.
3. Pulsa **Run** (o Ctrl+Enter).
4. En la tabla de resultados, pulsa **Download CSV** / **Export** y guarda el archivo en un lugar privado, por ejemplo:
   `D:\sistema-cobranzas\auditoria-datos-2026-12-19.csv`.
5. Pásame la ruta del archivo para analizarlo con un script local (sin subir los datos a ningún lado).

## Qué contiene el CSV

Cada fila tiene dos columnas: `tabla` y `registro` (el registro completo en JSON).

- `cobranzas`: recibos/pagos (cliente, CI, cuota, mes, estado, fecha, etc.).
- `productos`: créditos/clientes, montos, costo, ganancia, origen de capital, capital utilizado.
- `capital_aportes`: aportes de capital de inversionistas.
- `retiros_ganancias`: retiros de ganancias.
- `v_productos`, `v_ventas`, `v_venta_items`, `v_pagos_venta`: inventario y ventas del POS.
- `catalogo_modelos` y `profiles`: catálogo y roles (sin contraseñas ni tokens).

Las filas `__resumen__`, `__tablas__`, `__columnas__` y `__restricciones__` son metadatos para revisar la estructura y verificar que la extracción vino completa.

## Cuidado

El CSV contiene **datos personales y financieros reales**. No lo subas a GitHub, no lo compartas por WhatsApp ni lo pegues en un chat público. Bórralo cuando terminemos la revisión.

Esta extracción sirve para revisar, entre otras cosas:

- si hay cobros con montos o fechas que no cuadran con los créditos;
- si el capital aportado, el capital utilizado y los retiros dan saldos negativos o inconsistencias;
- si hay recibos duplicados, ventas sin ítems/pagos o productos con stock raro.
