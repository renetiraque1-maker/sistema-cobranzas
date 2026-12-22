-- Capital de caja: aportes insuficientes se cubren con dinero cobrado y no se
-- muestra Capital Disponible negativo. Reemplaza las tres RPC de A-02.
-- v_resumen_fondos calcula: capitalDisponible=max(0,aportes-usadoAbonado);
-- totalReinvertido=usadoReversion+max(0,usadoAbonado-aportes);
-- gananciaDisponible=max(0,cobrado-totalReinvertido-retirado).
-- Todo dentro de las transacciones existentes con el advisory lock 837462915.

CREATE OR REPLACE FUNCTION public.v_resumen_fondos()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH d AS (
    SELECT
      (SELECT COALESCE(SUM(monto), 0) FROM public.capital_aportes) AS aportes,
      (SELECT COALESCE(SUM(capital_utilizado), 0) FROM public.productos WHERE origen_capital = 'Capital Abonado') AS usado_abonado,
      (SELECT COALESCE(SUM(capital_utilizado), 0) FROM public.productos WHERE origen_capital = 'Reinversion') AS usado_reinversion,
      (SELECT COALESCE(SUM(cuota), 0) FROM public.cobranzas) AS cobrado,
      (SELECT COALESCE(SUM(monto), 0) FROM public.retiros_ganancias) AS retirado,
      (SELECT COALESCE(SUM(ganancia), 0) FROM public.productos) AS ganancia_total
  ), c AS (
    SELECT d.*,
      GREATEST(0, aportes - usado_abonado) AS capital_disponible,
      GREATEST(0, usado_abonado - aportes) AS deficit_abonado,
      usado_reinversion + GREATEST(0, usado_abonado - aportes) AS total_reinvertido
    FROM d
  )
  SELECT jsonb_build_object(
    'capitalTotal', aportes,
    'usadoAbonado', usado_abonado,
    'usadoReinversion', usado_reinversion,
    'deficitAbonado', deficit_abonado,
    'capitalDisponible', capital_disponible,
    'totalReinvertido', total_reinvertido,
    'cobradoTotal', cobrado,
    'totalRetirado', retirado,
    'gananciaDisponible', GREATEST(0, cobrado - total_reinvertido - retirado),
    'gananciaTotal', ganancia_total
  ) FROM c;
$function$;

REVOKE ALL ON FUNCTION public.v_resumen_fondos() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.v_resumen_fondos() FROM anon;
REVOKE ALL ON FUNCTION public.v_resumen_fondos() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.v_resumen_fondos() TO service_role;

CREATE OR REPLACE FUNCTION public.v_actualizar_cliente(p_id bigint, p_precio_costo_bruto numeric, p_monto_total numeric, p_origen_capital text, p_telefono text, p_total_cuotas integer, p_cuota_monto numeric, p_cuota_inicial numeric, p_fecha_inicio date, p_fecha_fin date)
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
  v_cobrado numeric;
  v_retirado numeric;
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

  -- Capital Abonado usa aportes aún no aplicados. Reinversión usa el dinero
  -- realmente cobrado, menos lo reinvertido (incluido el exceso de compras de
  -- Capital Abonado cubierto con cobros) y los retiros.
  SELECT COALESCE(SUM(monto), 0) INTO v_pool FROM public.capital_aportes;
  IF p_origen_capital = 'Reinversion' THEN
    SELECT COALESCE(SUM(capital_utilizado), 0) INTO v_otros
      FROM public.productos WHERE origen_capital = 'Capital Abonado';
    SELECT COALESCE(SUM(monto), 0) INTO v_retirado FROM public.retiros_ganancias;
    SELECT COALESCE(SUM(cuota), 0) INTO v_cobrado FROM public.cobranzas;
    v_pool := GREATEST(0, v_cobrado - v_retirado - GREATEST(0, v_otros - v_pool));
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

  v_disponible := GREATEST(0, v_disponible);

  IF v_requerido > 0 AND v_disponible < v_requerido THEN
    v_etiqueta := CASE WHEN p_origen_capital = 'Capital Abonado' THEN 'Capital' ELSE 'Reinversión' END;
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
$function$
;

CREATE OR REPLACE FUNCTION public.v_crear_cliente_con_capital(p_ci text, p_cliente text, p_direccion text, p_equipo text, p_telefono text, p_marca_modelo text, p_imei text, p_total_cuotas integer, p_fecha_inicio date, p_fecha_fin date, p_cuota_monto numeric, p_cuota_inicial numeric, p_monto_total numeric, p_precio_costo_bruto numeric, p_origen_capital text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id bigint;
  v_ganancia numeric;
  v_ultima_cuota numeric;
  v_pool numeric;
  v_usado numeric;
  v_disponible numeric;
  v_etiqueta text;
  v_resumen jsonb;
  v_creado public.productos%ROWTYPE;
BEGIN
  IF p_ci IS NULL OR btrim(p_ci) = '' OR btrim(p_ci) !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'CI inválido';
  END IF;
  IF p_precio_costo_bruto IS NULL
     OR p_precio_costo_bruto::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_precio_costo_bruto <= 0 THEN
    RAISE EXCEPTION 'Precio costo bruto debe ser > 0';
  END IF;
  IF p_monto_total IS NULL
     OR p_monto_total::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_monto_total <= 0 THEN
    RAISE EXCEPTION 'El monto total debe ser mayor a 0.';
  END IF;
  IF p_monto_total <= p_precio_costo_bruto THEN
    RAISE EXCEPTION 'Monto total debe ser mayor que costo';
  END IF;
  IF p_origen_capital IS NULL OR p_origen_capital NOT IN ('Capital Abonado', 'Reinversion') THEN
    RAISE EXCEPTION 'Origen de capital inválido';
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

  -- Misma clave que v_actualizar_cliente y v_retirar_ganancia.
  PERFORM pg_advisory_xact_lock(837462915::bigint);

  v_resumen := public.v_resumen_fondos();
  v_disponible := CASE WHEN p_origen_capital = 'Capital Abonado'
    THEN (v_resumen->>'capitalDisponible')::numeric
    ELSE (v_resumen->>'gananciaDisponible')::numeric END;
  IF v_disponible < p_precio_costo_bruto THEN
    v_etiqueta := CASE WHEN p_origen_capital = 'Capital Abonado' THEN 'Capital' ELSE 'Reinversión' END;
    RAISE EXCEPTION '% insuficiente (disponible: %, requerido: %)',
      v_etiqueta,
      to_char(v_disponible, 'FM9999999990.00'),
      to_char(p_precio_costo_bruto, 'FM9999999990.00');
  END IF;

  -- La tabla productos no tiene secuencia. Se genera un id monotónico bajo el
  -- mismo bloqueo que serializa las altas hechas por esta RPC.
  SELECT GREATEST(
    (extract(epoch from clock_timestamp()) * 1000)::bigint,
    COALESCE(MAX(id), 0) + 1
  ) INTO v_id
    FROM public.productos;
  v_ganancia := p_monto_total - p_precio_costo_bruto;

  INSERT INTO public.productos (
    id, ci, cliente, direccion, equipo, telefono, marca_modelo, imei,
    total_cuotas, fecha_inicio, fecha_fin, cuota_monto, cuota_inicial, monto_total,
    activo, fecha_registro, precio_costo_bruto, ganancia, origen_capital, capital_utilizado
  ) VALUES (
    v_id, btrim(p_ci), p_cliente, p_direccion, p_equipo, p_telefono, p_marca_modelo, p_imei,
    p_total_cuotas, p_fecha_inicio, p_fecha_fin, p_cuota_monto, p_cuota_inicial, p_monto_total,
    true, now(), p_precio_costo_bruto, v_ganancia, p_origen_capital, p_precio_costo_bruto
  ) RETURNING * INTO v_creado;

  RETURN to_jsonb(v_creado);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.v_retirar_ganancia(p_persona_recibe text, p_monto numeric, p_fecha date, p_hora time without time zone, p_observacion text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pool numeric;
  v_reinvertido numeric;
  v_retirado numeric;
  v_disponible numeric;
  v_resumen jsonb;
  v_codigo text;
  v_creado public.retiros_ganancias%ROWTYPE;
BEGIN
  IF p_persona_recibe IS NULL OR btrim(p_persona_recibe) = '' THEN
    RAISE EXCEPTION 'Persona que recibe es obligatoria';
  END IF;
  IF p_monto IS NULL
     OR p_monto::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_monto <= 0 THEN
    RAISE EXCEPTION 'Monto inválido';
  END IF;
  IF p_fecha IS NULL OR p_hora IS NULL THEN
    RAISE EXCEPTION 'Fecha y hora son obligatorias';
  END IF;

  -- Misma clave que v_actualizar_cliente y v_crear_cliente_con_capital.
  PERFORM pg_advisory_xact_lock(837462915::bigint);

  v_resumen := public.v_resumen_fondos();
  v_disponible := (v_resumen->>'gananciaDisponible')::numeric;

  IF v_disponible < p_monto THEN
    RAISE EXCEPTION 'Ganancia insuficiente (disponible: %, requerido: %)',
      to_char(v_disponible, 'FM9999999990.00'),
      to_char(p_monto, 'FM9999999990.00');
  END IF;

  -- Mismo formato de código que usaba el backend; se reintenta si se repite.
  LOOP
    v_codigo := 'RET-' || to_char(p_fecha, 'YYYYMMDD') || '-' ||
                lpad((floor(random() * 10000))::integer::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.retiros_ganancias WHERE codigo_unico = v_codigo
    );
  END LOOP;

  -- El id de retiros_ganancias es una columna identidad generada por la base.
  INSERT INTO public.retiros_ganancias (
    codigo_unico, persona_recibe, monto, fecha, hora, observacion, created_at
  ) VALUES (
    v_codigo, btrim(p_persona_recibe), p_monto, p_fecha, p_hora,
    COALESCE(p_observacion, ''), now()
  ) RETURNING * INTO v_creado;

  RETURN jsonb_build_object(
    'retiro', to_jsonb(v_creado),
    'saldoAntes', v_disponible,
    'saldoDespues', v_disponible - p_monto
  );
END;
$function$
;

NOTIFY pgrst, 'reload schema';
