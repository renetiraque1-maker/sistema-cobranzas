-- M-03: recibos con numeración atómica y datos del crédito tomados de la base.
-- La secuencia de recibo se calcula bajo un advisory lock propio; no se confía
-- en el número, cliente, dirección, equipo, IMEI, teléfono ni fecha enviados
-- por el navegador. El monto sí es un dato operativo del pago y se valida > 0.

DO $validacion$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cobranzas WHERE num_recibo IS NULL OR btrim(num_recibo) = '') THEN
    RAISE EXCEPTION 'M-03: hay recibos sin número; resolver antes de aplicar la restricción UNIQUE';
  END IF;
  IF EXISTS (
    SELECT num_recibo FROM public.cobranzas
     GROUP BY num_recibo HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'M-03: hay números de recibo duplicados; resolver antes de aplicar UNIQUE';
  END IF;
END;
$validacion$;

ALTER TABLE public.cobranzas ALTER COLUMN num_recibo SET NOT NULL;
ALTER TABLE public.cobranzas
  ADD CONSTRAINT cobranzas_num_recibo_key UNIQUE (num_recibo);


CREATE OR REPLACE FUNCTION public.v_guardar_recibo(
  p_producto_id bigint,
  p_ci text,
  p_cuota numeric,
  p_mes text,
  p_estado_cuota text,
  p_monto_literal text,
  p_observaciones text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_producto public.productos%ROWTYPE;
  v_num_siguiente integer;
  v_num_recibo text;
  v_id bigint;
  v_creada public.cobranzas%ROWTYPE;
BEGIN
  IF p_producto_id IS NULL OR p_producto_id <= 0 THEN
    RAISE EXCEPTION 'Crédito inválido';
  END IF;
  IF p_ci IS NULL OR btrim(p_ci) = '' THEN
    RAISE EXCEPTION 'CI inválido';
  END IF;
  IF p_cuota IS NULL
     OR p_cuota::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_cuota <= 0 THEN
    RAISE EXCEPTION 'Monto de pago inválido';
  END IF;
  IF p_estado_cuota IS NULL OR btrim(p_estado_cuota) = '' THEN
    RAISE EXCEPTION 'Estado de cuota obligatorio';
  END IF;

  -- Bloqueo propio de la numeración de recibos. Es independiente del bloqueo
  -- de capital; esta función no modifica productos ni capital.
  PERFORM pg_advisory_xact_lock(837462916::bigint);

  SELECT * INTO v_producto
    FROM public.productos
   WHERE id = p_producto_id
     FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crédito no encontrado';
  END IF;
  IF v_producto.activo IS NOT TRUE THEN
    RAISE EXCEPTION 'El crédito no está activo';
  END IF;
  IF btrim(COALESCE(v_producto.ci, '')) <> btrim(p_ci) THEN
    RAISE EXCEPTION 'El CI no corresponde al crédito seleccionado';
  END IF;

  -- El recibo nace con el siguiente correlativo libre, bajo el bloqueo.
  SELECT COALESCE(MAX(num_recibo::integer), 99) + 1 INTO v_num_siguiente
    FROM public.cobranzas
   WHERE num_recibo ~ '^[0-9]+$';
  v_num_recibo := lpad(v_num_siguiente::text, 6, '0');

  -- cobranzas.id no tiene default: se genera de forma serializada por el lock.
  SELECT GREATEST(
    (extract(epoch from clock_timestamp()) * 1000)::bigint,
    COALESCE(MAX(id), 0) + 1
  ) INTO v_id
    FROM public.cobranzas;

  INSERT INTO public.cobranzas (
    id, num_recibo, ci, cliente, direccion, equipo, marca_modelo, imei,
    cuota, mes, estado_cuota, monto_literal, observaciones, fecha, telefono
  ) VALUES (
    v_id, v_num_recibo, v_producto.ci, v_producto.cliente, v_producto.direccion,
    v_producto.equipo, v_producto.marca_modelo, v_producto.imei,
    p_cuota, NULLIF(btrim(p_mes), ''), btrim(p_estado_cuota), p_monto_literal,
    p_observaciones, (now() AT TIME ZONE 'UTC'), v_producto.telefono
  ) RETURNING * INTO v_creada;

  RETURN to_jsonb(v_creada);
END;
$function$;

COMMENT ON FUNCTION public.v_guardar_recibo(bigint, text, numeric, text, text, text, text)
IS 'M-03: registra un recibo con número y datos del crédito tomados de la base bajo bloqueo.';

REVOKE ALL ON FUNCTION public.v_guardar_recibo(bigint, text, numeric, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v_guardar_recibo(bigint, text, numeric, text, text, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.v_guardar_recibo(bigint, text, numeric, text, text, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.v_guardar_recibo(bigint, text, numeric, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
