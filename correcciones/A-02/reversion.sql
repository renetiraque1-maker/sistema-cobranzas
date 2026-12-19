-- Rollback de A-02. Aplicar SOLO después de revertir el servidor que llama a
-- esta RPC; si se elimina primero, las ediciones de clientes fallarían.
-- Los cambios de datos que la RPC ya hubiera guardado no se revierten aquí.

DROP FUNCTION IF EXISTS public.v_actualizar_cliente(
  bigint, numeric, numeric, text, text, integer, numeric, numeric, date, date
);

NOTIFY pgrst, 'reload schema';
