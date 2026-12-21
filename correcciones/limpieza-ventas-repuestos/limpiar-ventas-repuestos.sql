-- ============================================================================
-- LIMPIEZA TOTAL DEL MÓDULO VENTAS DE REPUESTOS (POS MotoVentas)
-- Fecha: 2026-12-21
--
-- Borra ÚNICAMENTE las cuatro tablas del módulo de Ventas de Repuestos:
--   public.v_pagos_venta   (0 filas al preparar el script)
--   public.v_venta_items   (7 filas)
--   public.v_ventas        (5 filas)
--   public.v_productos     (4 filas)
--
-- NO toca productos de Cobranzas, cobranzas, capital_aportes, retiros_ganancias,
-- catalogo_modelos, profiles ni auth.users.
--
-- Ejecutar en Supabase > SQL Editor. Antes crea una copia de las cuatro tablas
-- en el esquema privado respaldo_ventas_repuestos. Todo va en una transacción:
-- si falla, no se borra nada. Al final reinicia las cuatro secuencias en 1.
-- ============================================================================

BEGIN;

-- 1) Respaldo privado. No debe existir un respaldo con estos nombres: si ya
--    existe, abortamos para no sobrescribirlo.
CREATE SCHEMA IF NOT EXISTS respaldo_ventas_repuestos;
REVOKE ALL ON SCHEMA respaldo_ventas_repuestos FROM PUBLIC;
REVOKE ALL ON SCHEMA respaldo_ventas_repuestos FROM anon, authenticated, service_role;

DO $previo$
BEGIN
  IF to_regclass('respaldo_ventas_repuestos.v_productos_20261221') IS NOT NULL
     OR to_regclass('respaldo_ventas_repuestos.v_ventas_20261221') IS NOT NULL
     OR to_regclass('respaldo_ventas_repuestos.v_venta_items_20261221') IS NOT NULL
     OR to_regclass('respaldo_ventas_repuestos.v_pagos_venta_20261221') IS NOT NULL THEN
    RAISE EXCEPTION 'Ya existe un respaldo del 2026-12-21 en respaldo_ventas_repuestos. No se borró nada.';
  END IF;
END;
$previo$;

CREATE TABLE respaldo_ventas_repuestos.v_productos_20261221 AS TABLE public.v_productos;
CREATE TABLE respaldo_ventas_repuestos.v_ventas_20261221 AS TABLE public.v_ventas;
CREATE TABLE respaldo_ventas_repuestos.v_venta_items_20261221 AS TABLE public.v_venta_items;
CREATE TABLE respaldo_ventas_repuestos.v_pagos_venta_20261221 AS TABLE public.v_pagos_venta;

REVOKE ALL ON ALL TABLES IN SCHEMA respaldo_ventas_repuestos FROM anon, authenticated, service_role;

-- Comprobar que la copia tiene exactamente las mismas filas que la tabla viva.
DO $copia$
BEGIN
  IF (SELECT count(*) FROM public.v_productos) <> (SELECT count(*) FROM respaldo_ventas_repuestos.v_productos_20261221)
     OR (SELECT count(*) FROM public.v_ventas) <> (SELECT count(*) FROM respaldo_ventas_repuestos.v_ventas_20261221)
     OR (SELECT count(*) FROM public.v_venta_items) <> (SELECT count(*) FROM respaldo_ventas_repuestos.v_venta_items_20261221)
     OR (SELECT count(*) FROM public.v_pagos_venta) <> (SELECT count(*) FROM respaldo_ventas_repuestos.v_pagos_venta_20261221) THEN
    RAISE EXCEPTION 'El respaldo no coincide con las tablas vivas. No se borró nada.';
  END IF;
END;
$copia$;

-- 2) Vaciar el módulo. El orden evita problemas con las claves foráneas:
--    pagos e ítems antes que ventas y productos. Las cuatro tablas van juntas.
--    RESTART IDENTITY devuelve las secuencias de id a 1.
TRUNCATE TABLE
  public.v_pagos_venta,
  public.v_venta_items,
  public.v_ventas,
  public.v_productos
RESTART IDENTITY;

-- 3) Si algo no quedó vacío, abortar todo (también el respaldo).
DO $despues$
BEGIN
  IF (SELECT count(*) FROM public.v_productos) <> 0
     OR (SELECT count(*) FROM public.v_ventas) <> 0
     OR (SELECT count(*) FROM public.v_venta_items) <> 0
     OR (SELECT count(*) FROM public.v_pagos_venta) <> 0 THEN
    RAISE EXCEPTION 'La limpieza no quedó completa. Se revirtió todo.';
  END IF;
END;
$despues$;

COMMIT;

-- 4) Resultado: las cuatro filas deben mostrar 0 en 'filas' y el número de
--    filas guardadas en el respaldo. La primera venta nueva será V-000001.
SELECT 'public.v_productos' AS tabla, count(*)::bigint AS filas,
       (SELECT count(*) FROM respaldo_ventas_repuestos.v_productos_20261221)::bigint AS filas_respaldadas
  FROM public.v_productos
UNION ALL
SELECT 'public.v_ventas', count(*),
       (SELECT count(*) FROM respaldo_ventas_repuestos.v_ventas_20261221)
  FROM public.v_ventas
UNION ALL
SELECT 'public.v_venta_items', count(*),
       (SELECT count(*) FROM respaldo_ventas_repuestos.v_venta_items_20261221)
  FROM public.v_venta_items
UNION ALL
SELECT 'public.v_pagos_venta', count(*),
       (SELECT count(*) FROM respaldo_ventas_repuestos.v_pagos_venta_20261221)
  FROM public.v_pagos_venta;
