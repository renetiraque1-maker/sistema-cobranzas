-- A-02: actualización de un crédito con control de capital atómico.
-- Reemplaza la secuencia leer-disponible -> actualizar del backend por una
-- sola transacción en la base: bloqueo global de capital, bloqueo de la fila
-- del crédito, validación y actualización.
--
-- El origen actual solo se puede consultar dentro de esta función. No se
-- confía en cálculos de disponibilidad hechos por el cliente.

CREATE OR REPLACE FUNCTION public.v_actualizar_cliente(
  p_id bigint,
  p_precio_costo_bruto numeric,
  p_monto_total numeric,
  p_origen_capital text,
  p_telefono text,
  p_total_cuotas integer,
  p_cuota_monto numeric,
  p_cuota_inicial numeric,
  p_fecha_inicio date,
  p_fecha_fin date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actual public.productos%ROWTYPE;
  v_actualizado public.productos%ROWTYPE;
  v_ganancia numeric;
  v_ultima_cuota numeric;
  v_pool numeric;
  v_otros numeric;
  v_disponible numeric;
  v_requerido numeric;
  v_etiqueta text;
BEGIN
  IF p_id IS NULL OR p_id <= 0 THEN
    RAISE EXCEPTION 'Id inválido';
  END IF;
  IF p_precio_costo_bruto IS NULL
     OR p_precio_costo_bruto::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_precio_costo_bruto < 0 THEN
    RAISE EXCEPTION 'Costo inválido';
  END IF;
  IF p_monto_total IS NULL
     OR p_monto_total::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_monto_total <= 0 THEN
    RAISE EXCEPTION 'El monto total debe ser mayor a 0.';
  END IF;
  IF p_monto_total < p_precio_costo_bruto THEN
    RAISE EXCEPTION 'Monto debe ser mayor a costo';
  END IF;
  IF p_origen_capital IS NULL OR p_origen_capital NOT IN ('Capital Abonado', 'Reinversion') THEN
    RAISE EXCEPTION 'Origen inválido';
  END IF;
  IF p_total_cuotas IS NULL OR p_total_cuotas < 1 THEN
    RAISE EXCEPTION 'El total de cuotas debe ser un número entero mayor a 0.';
  END IF;
  IF p_cuota_monto IS NULL
     OR p_cuota_monto::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_cuota_monto <= 0 THEN
    RAISE EXCEPTION 'El monto de la cuota debe ser mayor a 0.';
  END IF;
  IF p_cuota_inicial IS NULL
     OR p_cuota_inicial::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_cuota_inicial < 0 THEN
    RAISE EXCEPTION 'La cuota inicial no puede ser negativa.';
  END IF;
  IF p_cuota_inicial >= p_monto_total THEN
    RAISE EXCEPTION 'La cuota inicial debe ser menor al monto total del crédito.';
  END IF;
  IF p_fecha_inicio IS NOT NULL AND p_fecha_fin IS NOT NULL AND p_fecha_fin < p_fecha_inicio THEN
    RAISE EXCEPTION 'La fecha de fin no puede ser anterior a la de inicio.';
  END IF;

  v_ultima_cuota := ROUND(
    p_monto_total - p_cuota_inicial - ((p_total_cuotas - 1) * p_cuota_monto),
    2
  );
  IF v_ultima_cuota <= 0 THEN
    RAISE EXCEPTION 'El plan de cuotas supera el saldo del crédito. Revisa la cuota inicial, el monto de la cuota y el número de cuotas.';
  END IF;

  -- Todas las operaciones que modifican el uso de capital adquieren primero
  -- este mismo bloqueo global. Se libera automáticamente al terminar la
  -- transacción (COMMIT o ROLLBACK). El número es una clave estable de la app.
  PERFORM pg_advisory_xact_lock(837462915::bigint);

  SELECT * INTO v_actual
    FROM public.productos
   WHERE id = p_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente no encontrado';
  END IF;

  -- Capital Abonado usa aportes. Reinversión usa la ganancia esperada que ya
  -- usaba la app: suma de ganancias menos reinversiones y retiros. La política
  -- contable de esa ganancia esperada sigue siendo un tema separado.
  IF p_origen_capital = 'Capital Abonado' THEN
    SELECT COALESCE(SUM(monto), 0) INTO v_pool FROM public.capital_aportes;
  ELSE
    SELECT COALESCE(SUM(ganancia), 0) INTO v_pool FROM public.productos;
    SELECT v_pool - COALESCE(SUM(monto), 0) INTO v_pool FROM public.retiros_ganancias;
  END IF;

  SELECT COALESCE(SUM(capital_utilizado), 0) INTO v_otros
    FROM public.productos
   WHERE origen_capital = p_origen_capital
     AND id <> p_id;

  IF p_origen_capital = v_actual.origen_capital THEN
    -- El costo actual ya está descontado del disponible. Solo se exige
    -- respaldo por el aumento; así una edición no financiera no se bloquea
    -- por un déficit histórico que esta misma operación no agrava.
    v_requerido := GREATEST(0, p_precio_costo_bruto - COALESCE(v_actual.capital_utilizado, 0));
    v_disponible := v_pool - v_otros - COALESCE(v_actual.capital_utilizado, 0);
  ELSE
    -- Cambiar de origen exige respaldar el costo COMPLETO en el origen nuevo.
    v_requerido := GREATEST(0, p_precio_costo_bruto);
    v_disponible := v_pool - v_otros;
  END IF;

  IF v_requerido > 0 AND v_disponible < v_requerido THEN
    v_etiqueta := CASE WHEN p_origen_capital = 'Capital Abonado' THEN 'Capital' ELSE 'Ganancia' END;
    RAISE EXCEPTION '% insuficiente (disponible: %, requerido: %)',
      v_etiqueta,
      to_char(v_disponible, 'FM9999999990.00'),
      to_char(v_requerido, 'FM9999999990.00');
  END IF;

  v_ganancia := p_monto_total - p_precio_costo_bruto;

  UPDATE public.productos
     SET precio_costo_bruto = p_precio_costo_bruto,
         monto_total = p_monto_total,
         origen_capital = p_origen_capital,
         ganancia = v_ganancia,
         capital_utilizado = p_precio_costo_bruto,
         telefono = p_telefono,
         total_cuotas = p_total_cuotas,
         cuota_monto = p_cuota_monto,
         cuota_inicial = p_cuota_inicial,
         fecha_inicio = p_fecha_inicio,
         fecha_fin = p_fecha_fin
   WHERE id = p_id
  RETURNING * INTO v_actualizado;

  RETURN to_jsonb(v_actualizado);
END;
$function$;

COMMENT ON FUNCTION public.v_actualizar_cliente(bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date)
IS 'A-02: actualiza un crédito, valida el plan y exige respaldo de capital bajo bloqueo transaccional.';

-- Solo el backend con service_role puede ejecutar la RPC.
REVOKE ALL ON FUNCTION public.v_actualizar_cliente(bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v_actualizar_cliente(bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date) FROM anon;
REVOKE ALL ON FUNCTION public.v_actualizar_cliente(bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.v_actualizar_cliente(bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
