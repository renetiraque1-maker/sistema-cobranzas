-- Rollback de la segunda parte de A-02. Aplicar SOLO después de revertir el
-- servidor que llama a estas RPC. Los retiros y productos ya insertados no se
-- borran con este rollback.

DROP FUNCTION IF EXISTS public.v_crear_cliente_con_capital(
  text, text, text, text, text, text, text, integer, date, date,
  numeric, numeric, numeric, numeric, text
);

DROP FUNCTION IF EXISTS public.v_retirar_ganancia(
  text, numeric, date, time without time zone, text
);

NOTIFY pgrst, 'reload schema';
