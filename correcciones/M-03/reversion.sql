-- Rollback de M-03. Aplicar SOLO después de revertir el servidor que llama a
-- v_guardar_recibo; si se elimina antes, no se podrán registrar pagos.
-- No borra ni modifica recibos ya registrados.

DROP FUNCTION IF EXISTS public.v_guardar_recibo(bigint, text, numeric, text, text, text, text);

ALTER TABLE public.cobranzas DROP CONSTRAINT IF EXISTS cobranzas_num_recibo_key;
ALTER TABLE public.cobranzas ALTER COLUMN num_recibo DROP NOT NULL;

NOTIFY pgrst, 'reload schema';
