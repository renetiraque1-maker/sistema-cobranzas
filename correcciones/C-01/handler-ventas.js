  // POST /ventas - nace PENDIENTE; precio, stock, pago y cambio se resuelven en la RPC
  router.post('/ventas', ...requireVentas, async (req, res) => {
    try {
      const b = req.body || {};
      let clienteNombre = (typeof b.cliente_nombre === 'string' ? b.cliente_nombre : '').trim();
      const itemsRaw = Array.isArray(b.items) ? b.items : [];
      if (itemsRaw.length === 0) return res.status(400).json({ error: 'La venta debe tener al menos 1 item' });

      // Solo se envían ID y cantidad: cualquier precio del cliente se descarta.
      const items = [];
      for (const it of itemsRaw) {
        const productoId = Number(it && it.producto_id);
        const cantidad = Number(it && it.cantidad);
        if (!Number.isSafeInteger(productoId) || productoId <= 0) return res.status(400).json({ error: 'producto_id invalido' });
        if (!Number.isSafeInteger(cantidad) || cantidad <= 0) return res.status(400).json({ error: 'cantidad invalida' });
        items.push({ producto_id: productoId, cantidad });
      }
      items.sort((x, y) => x.producto_id - y.producto_id);

      let pagoCliente = null;
      if (b.pago_cliente !== undefined && b.pago_cliente !== null && b.pago_cliente !== '') {
        pagoCliente = Number(b.pago_cliente);
        if (!Number.isFinite(pagoCliente) || pagoCliente <= 0) return res.status(400).json({ error: 'Pago recibido inválido' });
        pagoCliente = Math.round(pagoCliente * 100) / 100;
      }
      if (!clienteNombre) clienteNombre = await generarClienteAuto();

      const { data, error } = await supabaseAdmin.rpc('v_crear_venta_con_pago', {
        p_cliente_nombre: clienteNombre,
        p_cliente_ci: (typeof b.cliente_ci === 'string' ? b.cliente_ci : '').trim() || null,
        p_cliente_telefono: (typeof b.cliente_telefono === 'string' ? b.cliente_telefono : '').trim() || null,
        p_notas: (typeof b.notas === 'string' ? b.notas : '').trim() || null,
        p_items: items,
        p_usuario_id: req.user.id,
        p_pago_recibido: pagoCliente
      });
      if (error) return res.status(400).json({ error: error.message });

      const total = Number(data && data.total);
      const pagoRecibido = Number(data && data.pago_recibido);
      const cambio = Number(data && data.cambio);
      if (!data || !Number.isFinite(total) || !Number.isFinite(pagoRecibido) || !Number.isFinite(cambio)) {
        return res.status(500).json({ error: 'La venta se registró, pero la respuesta de la base no es válida. Revisar la venta generada.' });
      }

      res.status(201).json({
        venta_id: data.venta_id,
        numero_venta: data.numero_venta,
        total,
        cliente_nombre: clienteNombre,
        pago_cliente: pagoRecibido,
        cambio,
        estado: data.estado || 'pendiente'
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
