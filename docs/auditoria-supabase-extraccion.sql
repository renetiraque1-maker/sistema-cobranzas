-- ============================================================================
-- Sistema de Cobranzas / MotoVentas — extraccion completa para auditoria
-- Supabase Dashboard -> SQL Editor -> New query -> pegar todo -> Run
--
-- SOLO LECTURA: es una unica consulta SELECT. No modifica ningun dato.
--
-- Resultado: una fila por registro de negocio con dos columnas:
--   tabla    -> cobranzas, productos, capital_aportes, ...
--   registro -> el registro completo en JSON
-- Al final (y al inicio del orden) hay filas de metadatos:
--   __resumen__         -> fecha de extraccion y conteo de filas por tabla
--   __tablas__          -> todas las tablas y vistas del esquema public
--   __columnas__        -> columnas, tipos, nulabilidad y defaults
--   __restricciones__   -> constraints de las tablas publicas
--
-- Como exportar:
--   1. Ejecutar la consulta.
--   2. En la tabla de resultados, usar "Download CSV" (o Export).
--   3. Guardar como datos-supabase-YYYY-MM-DD.csv en un lugar PRIVADO.
--
-- ADVERTENCIA: el CSV contiene datos personales y financieros reales.
-- No subirlo a GitHub, no compartirlo por WhatsApp y borrarlo al terminar.
-- Este script no lee auth.users, tokens, claves ni tablas de sistema.
-- ============================================================================

WITH
    datos AS (
        SELECT 'cobranzas'::text AS tabla, to_jsonb(t) AS registro
        FROM public.cobranzas t
        UNION ALL
        SELECT 'productos'::text, to_jsonb(t)
        FROM public.productos t
        UNION ALL
        SELECT 'capital_aportes'::text, to_jsonb(t)
        FROM public.capital_aportes t
        UNION ALL
        SELECT 'retiros_ganancias'::text, to_jsonb(t)
        FROM public.retiros_ganancias t
        UNION ALL
        SELECT 'catalogo_modelos'::text, to_jsonb(t)
        FROM public.catalogo_modelos t
        UNION ALL
        SELECT 'profiles'::text, to_jsonb(t)
        FROM public.profiles t
        UNION ALL
        SELECT 'v_productos'::text, to_jsonb(t)
        FROM public.v_productos t
        UNION ALL
        SELECT 'v_ventas'::text, to_jsonb(t)
        FROM public.v_ventas t
        UNION ALL
        SELECT 'v_venta_items'::text, to_jsonb(t)
        FROM public.v_venta_items t
        UNION ALL
        SELECT 'v_pagos_venta'::text, to_jsonb(t)
        FROM public.v_pagos_venta t
    ),
    resumen AS (
        SELECT jsonb_build_object(
            'extraido_en', to_char(now() AT TIME ZONE 'America/La_Paz', 'YYYY-MM-DD"T"HH24:MI:SS'),
            'zona_horaria', 'America/La_Paz',
            'cobranzas', (SELECT count(*) FROM public.cobranzas),
            'productos', (SELECT count(*) FROM public.productos),
            'capital_aportes', (SELECT count(*) FROM public.capital_aportes),
            'retiros_ganancias', (SELECT count(*) FROM public.retiros_ganancias),
            'catalogo_modelos', (SELECT count(*) FROM public.catalogo_modelos),
            'profiles', (SELECT count(*) FROM public.profiles),
            'v_productos', (SELECT count(*) FROM public.v_productos),
            'v_ventas', (SELECT count(*) FROM public.v_ventas),
            'v_venta_items', (SELECT count(*) FROM public.v_venta_items),
            'v_pagos_venta', (SELECT count(*) FROM public.v_pagos_venta)
        ) AS registro
    ),
    tablas AS (
        SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.table_type, x.table_name), '[]'::jsonb) AS registro
        FROM (
            SELECT table_name, table_type
            FROM information_schema.tables
            WHERE table_schema = 'public'
        ) x
    ),
    columnas AS (
        SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.table_name, c.ordinal_position), '[]'::jsonb) AS registro
        FROM (
            SELECT table_name, ordinal_position, column_name, data_type, udt_name,
                   is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = 'public'
        ) c
    ),
    restricciones AS (
        SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.tabla, r.nombre), '[]'::jsonb) AS registro
        FROM (
            SELECT conrelid::regclass::text AS tabla,
                   conname AS nombre,
                   contype::text AS tipo,
                   pg_get_constraintdef(oid) AS definicion
            FROM pg_constraint
            WHERE connamespace = 'public'::regnamespace
        ) r
    )
SELECT salida.tabla, salida.registro
FROM (
    SELECT 1 AS orden, tabla, registro FROM datos
    UNION ALL
    SELECT 0, '__resumen__'::text, registro FROM resumen
    UNION ALL
    SELECT 2, '__tablas__'::text, registro FROM tablas
    UNION ALL
    SELECT 3, '__columnas__'::text, registro FROM columnas
    UNION ALL
    SELECT 4, '__restricciones__'::text, registro FROM restricciones
) salida
ORDER BY salida.orden, salida.tabla, (salida.registro ->> 'id') NULLS LAST;
