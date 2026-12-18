-- C-01: crear venta con precio de catálogo, pago y cambio en una sola transacción.
-- La ejecuta db.cjs dentro de BEGIN/COMMIT (o ROLLBACK en simulación).

CREATE OR REPLACE FUNCTION public.v_crear_venta_con_pago(
  p_cliente_nombre text,
  p_cliente_ci text,
  p_cliente_telefono text,
  p_notas text,
  p_items jsonb,
  p_usuario_id uuid,
  p_pago_recibido numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_venta_id      BIGINT;
  v_numero_venta  TEXT;
  v_total         NUMERIC(12,2) := 0;
  v_items_norm    JSONB := '[]'::jsonb;
  v_item          JSONB;
  v_producto      RECORD;
  v_producto_id   BIGINT;
  v_cantidad      INTEGER;
  v_precio_unit   NUMERIC(12,2);
  v_precio_informado NUMERIC(12,2);
  v_subtotal      NUMERIC(12,2);
  v_pago          NUMERIC(12,2);
  v_cambio        NUMERIC(12,2);
  v_faltante      NUMERIC(12,2);
  v_next_num      INTEGER;
  v_vistos        BIGINT[] := ARRAY[]::BIGINT[];
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta debe tener al menos 1 item';
  END IF;
  IF p_cliente_nombre IS NULL OR length(btrim(p_cliente_nombre)) = 0 THEN
    RAISE EXCEPTION 'cliente_nombre es obligatorio';
  END IF;
  IF p_pago_recibido IS NOT NULL AND (
       p_pago_recibido = 'NaN'::numeric
       OR p_pago_recibido = 'Infinity'::numeric
       OR p_pago_recibido = '-Infinity'::numeric
       OR p_pago_recibido <= 0
     ) THEN
    RAISE EXCEPTION 'Pago recibido inválido';
  END IF;

  -- 1) Validar y bloquear cada producto, y calcular con SU precio de catálogo.
  --    El precio_unitario que llegue en p_items se ignora deliberadamente.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF v_item IS NULL OR jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Item invalido';
    END IF;
    BEGIN
      v_producto_id := (v_item->>'producto_id')::BIGINT;
      v_cantidad    := (v_item->>'cantidad')::INTEGER;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'producto_id o cantidad invalidos';
    END;

    IF v_producto_id IS NULL OR v_producto_id <= 0 THEN
      RAISE EXCEPTION 'producto_id invalido';
    END IF;
    IF v_cantidad IS NULL OR v_cantidad <= 0 THEN
      RAISE EXCEPTION 'Cantidad invalida: %', v_item->>'cantidad';
    END IF;
    IF v_producto_id = ANY(v_vistos) THEN
      RAISE EXCEPTION 'Producto duplicado en la venta: %', v_producto_id;
    END IF;
    v_vistos := array_append(v_vistos, v_producto_id);

    SELECT id, nombre, stock, precio_venta, activo
      INTO v_producto
      FROM public.v_productos
     WHERE id = v_producto_id
       FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no encontrado: %', v_item->>'producto_id';
    END IF;
    IF v_producto.activo IS NOT TRUE THEN
      RAISE EXCEPTION 'Producto inactivo: %', v_producto.nombre;
    END IF;
    IF v_producto.stock < v_cantidad THEN
      RAISE EXCEPTION 'Stock insuficiente para "%" (disponible: %, solicitado: %)',
        v_producto.nombre, v_producto.stock, v_cantidad;
    END IF;

    -- Modo legado (p_pago_recibido NULL): el backend anterior aún calcula el
    -- pago con el precio que envió. Se exige que coincida con el catálogo para
    -- que tampoco durante la ventana de despliegue se acepte un precio alterado.
    IF p_pago_recibido IS NULL AND v_item ? 'precio_unitario' THEN
      BEGIN
        v_precio_informado := (v_item->>'precio_unitario')::NUMERIC(12,2);
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'precio_unitario invalido';
      END;
      IF v_precio_informado IS DISTINCT FROM v_producto.precio_venta THEN
        RAISE EXCEPTION 'El precio del item no coincide con el catálogo';
      END IF;
    END IF;

    v_precio_unit := v_producto.precio_venta;
    v_subtotal    := ROUND(v_cantidad * v_precio_unit, 2);
    v_total       := v_total + v_subtotal;
    v_items_norm  := v_items_norm || jsonb_build_array(jsonb_build_object(
      'producto_id', v_producto_id,
      'producto_nombre', v_producto.nombre,
      'cantidad', v_cantidad,
      'precio_unitario', v_precio_unit,
      'subtotal', v_subtotal
    ));
  END LOOP;

  -- 2) Validar el pago contra el total calculado por la base.
  --    NULL se acepta solo para el envoltorio legado: pago exacto, cambio cero.
  v_pago := COALESCE(p_pago_recibido, v_total);
  IF v_pago <= 0 THEN
    RAISE EXCEPTION 'Pago recibido inválido';
  END IF;
  IF v_pago < v_total THEN
    v_faltante := v_total - v_pago;
    RAISE EXCEPTION 'Pago insuficiente. Total: %, Recibido: %, Faltan: %',
      to_char(v_total, 'FM999999990.00'),
      to_char(v_pago, 'FM999999990.00'),
      to_char(v_faltante, 'FM999999990.00');
  END IF;
  v_cambio := v_pago - v_total;

  -- 3) Generar el número correlativo (se mantiene la regla existente).
  SELECT COALESCE(MAX((regexp_replace(numero_venta, '^V-', ''))::INT), 0) + 1
    INTO v_next_num
    FROM public.v_ventas
   WHERE numero_venta ~ '^V-[0-9]+$';
  v_numero_venta := 'V-' || LPAD(v_next_num::TEXT, 6, '0');

  -- 4) Venta, ítems, stock y datos del pago: una sola transacción.
  INSERT INTO public.v_ventas (
    numero_venta, cliente_nombre, cliente_ci, cliente_telefono,
    total, pago_recibido, cambio, notas, usuario_id, estado
  ) VALUES (
    v_numero_venta, btrim(p_cliente_nombre),
    NULLIF(btrim(p_cliente_ci), ''), NULLIF(btrim(p_cliente_telefono), ''),
    v_total, v_pago, v_cambio, NULLIF(btrim(p_notas), ''), p_usuario_id, 'pendiente'
  ) RETURNING id INTO v_venta_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items_norm) LOOP
    INSERT INTO public.v_venta_items (
      venta_id, producto_id, producto_nombre, cantidad, precio_unitario, subtotal
    ) VALUES (
      v_venta_id,
      (v_item->>'producto_id')::BIGINT,
      v_item->>'producto_nombre',
      (v_item->>'cantidad')::INTEGER,
      (v_item->>'precio_unitario')::NUMERIC(12,2),
      (v_item->>'subtotal')::NUMERIC(12,2)
    );

    UPDATE public.v_productos
       SET stock = stock - (v_item->>'cantidad')::INTEGER,
           updated_at = NOW()
     WHERE id = (v_item->>'producto_id')::BIGINT;
  END LOOP;

  RETURN jsonb_build_object(
    'venta_id', v_venta_id,
    'numero_venta', v_numero_venta,
    'total', v_total,
    'pago_recibido', v_pago,
    'cambio', v_cambio,
    'estado', 'pendiente'
  );
END;
$function$;

-- Permisos mínimos: solo el backend con service_role puede ejecutar la RPC nueva.
REVOKE ALL ON FUNCTION public.v_crear_venta_con_pago(text, text, text, text, jsonb, uuid, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v_crear_venta_con_pago(text, text, text, text, jsonb, uuid, numeric) FROM anon;
REVOKE ALL ON FUNCTION public.v_crear_venta_con_pago(text, text, text, text, jsonb, uuid, numeric) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.v_crear_venta_con_pago(text, text, text, text, jsonb, uuid, numeric) TO service_role;

-- Compatibilidad de despliegue: el backend viejo sigue llamando a v_crear_venta.
-- El envoltorio conserva la firma anterior, pero ya no confía en el precio recibido.
CREATE OR REPLACE FUNCTION public.v_crear_venta(
  p_cliente_nombre text,
  p_cliente_ci text,
  p_cliente_telefono text,
  p_notas text,
  p_items jsonb,
  p_usuario_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.v_crear_venta_con_pago(
    p_cliente_nombre,
    p_cliente_ci,
    p_cliente_telefono,
    p_notas,
    p_items,
    p_usuario_id,
    NULL::numeric
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.v_crear_venta(text, text, text, text, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v_crear_venta(text, text, text, text, jsonb, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.v_crear_venta(text, text, text, text, jsonb, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.v_crear_venta(text, text, text, text, jsonb, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
