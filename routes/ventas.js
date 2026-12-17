// routes/ventas.js - Modulo Ventas POS (Opcion B, aislado)
// Factory: recibe { authenticate, authorize } desde server.js
const express = require('express');
const { supabaseAdmin } = require('../db');

module.exports = function createVentasRouter({ authenticate, authorize }) {
  const router = express.Router();

  const requireVentas = [authenticate, authorize(['SUPER_USUARIO', 'VENTAS'])];
  const requireSuper  = [authenticate, authorize(['SUPER_USUARIO'])];

  const CATEGORIAS = ['REPUESTOS', 'LUBRICANTES', 'LLANTAS', 'ACCESORIOS', 'OTROS'];
  const METODOS_PAGO = ['efectivo', 'transferencia', 'qr', 'otro'];

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };

  // ---------- HEALTHCHECK ----------
  router.get('/ping', ...requireVentas, async (req, res) => {
    let dbStatus = 'unknown';
    try {
      const { error } = await supabaseAdmin.from('v_productos').select('id').limit(1);
      dbStatus = error ? ('ERROR: ' + error.message) : 'OK';
    } catch (e) {
      dbStatus = 'ERROR: ' + e.message;
    }
    res.json({ ok: true, module: 'ventas', role: req.user.role, email: req.user.email, db: dbStatus, ts: Date.now() });
  });

  // ---------- PRODUCTOS ----------
  router.get('/productos', ...requireVentas, async (req, res) => {
    try {
      const { q, categoria, soloActivos, bajoStock } = req.query;
      let query = supabaseAdmin.from('v_productos').select('*').order('nombre', { ascending: true });

      if (soloActivos === '1' || soloActivos === 'true') query = query.eq('activo', true);
      if (categoria && CATEGORIAS.includes(String(categoria).toUpperCase())) {
        query = query.eq('categoria', String(categoria).toUpperCase());
      }
      if (q && q.trim()) {
        const term = q.trim().replace(/[%_]/g, '');
        query = query.or(`nombre.ilike.%${term}%,codigo_sku.ilike.%${term}%,marca.ilike.%${term}%,descripcion.ilike.%${term}%`);
      }
      const { data, error } = await query;
      if (error) return res.status(500).json({ error: error.message });

      let rows = data || [];
      if (bajoStock === '1' || bajoStock === 'true') {
        rows = rows.filter(p => Number(p.stock) <= Number(p.stock_minimo || 0));
      }
      res.json(rows);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/productos', ...requireSuper, async (req, res) => {
    try {
      const b = req.body || {};
      const nombre = (b.nombre || '').trim();
      if (!nombre) return res.status(400).json({ error: 'nombre es obligatorio' });

      const precio = num(b.precio_venta);
      const stock = num(b.stock);
      const stockMin = num(b.stock_minimo ?? 0);
      if (isNaN(precio) || precio < 0) return res.status(400).json({ error: 'precio_venta invalido' });
      if (isNaN(stock) || stock < 0) return res.status(400).json({ error: 'stock invalido' });
      if (isNaN(stockMin) || stockMin < 0) return res.status(400).json({ error: 'stock_minimo invalido' });

      const categoria = (b.categoria || 'REPUESTOS').toUpperCase();
      if (!CATEGORIAS.includes(categoria)) return res.status(400).json({ error: 'categoria invalida' });

      const row = {
        nombre,
        descripcion: (b.descripcion || '').trim() || null,
        codigo_sku: (b.codigo_sku || '').trim() || null,
        categoria,
        marca: (b.marca || '').trim() || null,
        precio_venta: precio,
        stock: Math.trunc(stock),
        stock_minimo: Math.trunc(stockMin),
        activo: b.activo !== undefined ? !!b.activo : true,
        created_by: req.user.id,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabaseAdmin.from('v_productos').insert([row]).select().single();
      if (error) return res.status(400).json({ error: error.message });
      res.status(201).json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/productos/:id', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const b = req.body || {};

      const updates = { updated_at: new Date().toISOString() };
      if (b.nombre !== undefined) {
        const nombre = String(b.nombre).trim();
        if (!nombre) return res.status(400).json({ error: 'nombre no puede estar vacio' });
        updates.nombre = nombre;
      }
      if (b.descripcion !== undefined) updates.descripcion = String(b.descripcion).trim() || null;
      if (b.codigo_sku !== undefined) updates.codigo_sku = String(b.codigo_sku).trim() || null;
      if (b.categoria !== undefined) {
        const cat = String(b.categoria).toUpperCase();
        if (!CATEGORIAS.includes(cat)) return res.status(400).json({ error: 'categoria invalida' });
        updates.categoria = cat;
      }
      if (b.marca !== undefined) updates.marca = String(b.marca).trim() || null;
      if (b.precio_venta !== undefined) {
        const p = num(b.precio_venta);
        if (isNaN(p) || p < 0) return res.status(400).json({ error: 'precio_venta invalido' });
        updates.precio_venta = p;
      }
      if (b.stock !== undefined) {
        const s = num(b.stock);
        if (isNaN(s) || s < 0) return res.status(400).json({ error: 'stock invalido' });
        updates.stock = Math.trunc(s);
      }
      if (b.stock_minimo !== undefined) {
        const sm = num(b.stock_minimo);
        if (isNaN(sm) || sm < 0) return res.status(400).json({ error: 'stock_minimo invalido' });
        updates.stock_minimo = Math.trunc(sm);
      }
      if (b.activo !== undefined) updates.activo = !!b.activo;

      const { data, error } = await supabaseAdmin
        .from('v_productos').update(updates).eq('id', id).select().maybeSingle();
      if (error) return res.status(400).json({ error: error.message });
      if (!data) return res.status(404).json({ error: 'Producto no encontrado' });
      res.json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Soft-delete: preserva historial de ventas (v_venta_items tiene FK a v_productos)
  router.delete('/productos/:id', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const { data, error } = await supabaseAdmin
        .from('v_productos')
        .update({ activo: false, updated_at: new Date().toISOString() })
        .eq('id', id).select().maybeSingle();
      if (error) return res.status(400).json({ error: error.message });
      if (!data) return res.status(404).json({ error: 'Producto no encontrado' });
      res.json({ ok: true, id, activo: false });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ---------- VENTAS ----------
  router.get('/ventas', ...requireVentas, async (req, res) => {
    try {
      const { desde, hasta, estado, q } = req.query;
      let query = supabaseAdmin
        .from('v_ventas')
        .select('*, v_pagos_venta(monto)')
        .order('fecha', { ascending: false })
        .limit(500);

      if (desde) query = query.gte('fecha', `${desde}T00:00:00`);
      if (hasta) query = query.lte('fecha', `${hasta}T23:59:59`);
      if (estado && ['pendiente', 'pagada', 'anulada'].includes(estado)) query = query.eq('estado', estado);
      if (q && q.trim()) {
        const term = q.trim().replace(/[%_]/g, '');
        query = query.or(`numero_venta.ilike.%${term}%,cliente_nombre.ilike.%${term}%,cliente_ci.ilike.%${term}%`);
      }

      const { data, error } = await query;
      if (error) return res.status(500).json({ error: error.message });

      const rows = (data || []).map(v => {
        const pagado = (v.v_pagos_venta || []).reduce((s, p) => s + Number(p.monto || 0), 0);
        const total = Number(v.total || 0);
        const copy = { ...v, pagado, saldo: Math.max(0, total - pagado) };
        delete copy.v_pagos_venta;
        return copy;
      });
      res.json(rows);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/ventas/:id', ...requireVentas, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });

      const { data, error } = await supabaseAdmin
        .from('v_ventas')
        .select('*, v_venta_items(*), v_pagos_venta(*)')
        .eq('id', id)
        .maybeSingle();

      if (error) return res.status(500).json({ error: error.message });
      if (!data) return res.status(404).json({ error: 'Venta no encontrada' });

      const pagado = (data.v_pagos_venta || []).reduce((s, p) => s + Number(p.monto || 0), 0);
      const total = Number(data.total || 0);
      res.json({ ...data, pagado, saldo: Math.max(0, total - pagado) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/ventas', ...requireVentas, async (req, res) => {
    try {
      const b = req.body || {};
      const clienteNombre = (b.cliente_nombre || '').trim();
      if (!clienteNombre) return res.status(400).json({ error: 'cliente_nombre es obligatorio' });

      const itemsRaw = Array.isArray(b.items) ? b.items : [];
      if (itemsRaw.length === 0) return res.status(400).json({ error: 'La venta debe tener al menos 1 item' });

      const items = itemsRaw.map(it => ({
        producto_id: Number(it.producto_id),
        cantidad: Math.trunc(Number(it.cantidad)),
        precio_unitario: Number(it.precio_unitario)
      }));

      for (const it of items) {
        if (!Number.isFinite(it.producto_id) || it.producto_id <= 0) return res.status(400).json({ error: 'producto_id invalido' });
        if (!Number.isFinite(it.cantidad) || it.cantidad <= 0) return res.status(400).json({ error: 'cantidad invalida' });
        if (!Number.isFinite(it.precio_unitario) || it.precio_unitario < 0) return res.status(400).json({ error: 'precio_unitario invalido' });
      }

      const { data, error } = await supabaseAdmin.rpc('v_crear_venta', {
        p_cliente_nombre: clienteNombre,
        p_cliente_ci: (b.cliente_ci || '').trim() || null,
        p_cliente_telefono: (b.cliente_telefono || '').trim() || null,
        p_notas: (b.notas || '').trim() || null,
        p_items: items,
        p_usuario_id: req.user.id
      });

      if (error) return res.status(400).json({ error: error.message });
      res.status(201).json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/ventas/:id/anular', ...requireVentas, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const motivo = ((req.body || {}).motivo || '').trim();
      if (!motivo) return res.status(400).json({ error: 'motivo de anulacion obligatorio' });

      const { data, error } = await supabaseAdmin.rpc('v_anular_venta', {
        p_venta_id: id,
        p_motivo: motivo,
        p_usuario_id: req.user.id
      });

      if (error) return res.status(400).json({ error: error.message });
      res.json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ---------- PAGOS ----------
  router.post('/ventas/:id/pagos', ...requireVentas, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });

      const b = req.body || {};
      const monto = num(b.monto);
      const metodo = String(b.metodo || 'efectivo').toLowerCase();
      if (isNaN(monto) || monto <= 0) return res.status(400).json({ error: 'monto invalido' });
      if (!METODOS_PAGO.includes(metodo)) return res.status(400).json({ error: 'metodo invalido' });

      const { data: venta, error: vErr } = await supabaseAdmin
        .from('v_ventas').select('id, total, estado').eq('id', id).maybeSingle();
      if (vErr) return res.status(500).json({ error: vErr.message });
      if (!venta) return res.status(404).json({ error: 'Venta no encontrada' });
      if (venta.estado === 'anulada') return res.status(400).json({ error: 'No se puede pagar una venta anulada' });

      const { data: pagosPrev, error: pErr } = await supabaseAdmin
        .from('v_pagos_venta').select('monto').eq('venta_id', id);
      if (pErr) return res.status(500).json({ error: pErr.message });

      const yaPagado = (pagosPrev || []).reduce((s, p) => s + Number(p.monto || 0), 0);
      const total = Number(venta.total || 0);
      const saldo = Math.max(0, total - yaPagado);

      if (monto > saldo + 0.01) {
        return res.status(400).json({ error: `El monto (${monto}) excede el saldo pendiente (${saldo.toFixed(2)})` });
      }

      const { data: pago, error: insErr } = await supabaseAdmin
        .from('v_pagos_venta')
        .insert([{
          venta_id: id,
          monto,
          metodo,
          notas: (b.notas || '').trim() || null,
          usuario_id: req.user.id
        }])
        .select().single();
      if (insErr) return res.status(400).json({ error: insErr.message });

      const nuevoPagado = yaPagado + monto;
      let nuevoEstado = venta.estado;
      if (nuevoPagado >= total - 0.01) {
        nuevoEstado = 'pagada';
        await supabaseAdmin.from('v_ventas')
          .update({ estado: 'pagada', updated_at: new Date().toISOString() })
          .eq('id', id);
      }

      res.status(201).json({
        pago,
        venta_id: id,
        pagado: nuevoPagado,
        saldo: Math.max(0, total - nuevoPagado),
        estado: nuevoEstado
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ---------- REPORTES ----------
  router.get('/reportes/resumen', ...requireVentas, async (req, res) => {
    try {
      const { desde, hasta } = req.query;
      let qVentas = supabaseAdmin.from('v_ventas').select('id, total, estado, fecha');
      if (desde) qVentas = qVentas.gte('fecha', `${desde}T00:00:00`);
      if (hasta) qVentas = qVentas.lte('fecha', `${hasta}T23:59:59`);
      const { data: ventas, error: vErr } = await qVentas;
      if (vErr) return res.status(500).json({ error: vErr.message });

      const all = ventas || [];
      const validas = all.filter(v => v.estado !== 'anulada');
      const anuladas = all.filter(v => v.estado === 'anulada');
      const idsValidas = validas.map(v => v.id);

      let pagos = [];
      let items = [];
      if (idsValidas.length > 0) {
        const { data: pData } = await supabaseAdmin
          .from('v_pagos_venta').select('venta_id, monto').in('venta_id', idsValidas);
        pagos = pData || [];

        const { data: iData } = await supabaseAdmin
          .from('v_venta_items')
          .select('producto_id, producto_nombre, cantidad, subtotal')
          .in('venta_id', idsValidas);
        items = iData || [];
      }

      const totalFacturado = validas.reduce((s, v) => s + Number(v.total || 0), 0);
      const totalAnulado   = anuladas.reduce((s, v) => s + Number(v.total || 0), 0);
      const totalCobrado   = pagos.reduce((s, p) => s + Number(p.monto || 0), 0);
      const saldoPendiente = Math.max(0, totalFacturado - totalCobrado);

      const porEstado = { pendiente: 0, pagada: 0, anulada: 0 };
      all.forEach(v => { if (porEstado[v.estado] !== undefined) porEstado[v.estado]++; });

      const topMap = {};
      items.forEach(it => {
        const key = it.producto_id;
        if (!topMap[key]) topMap[key] = { producto_id: key, producto_nombre: it.producto_nombre, cantidad: 0, total: 0 };
        topMap[key].cantidad += Number(it.cantidad || 0);
        topMap[key].total += Number(it.subtotal || 0);
      });
      const topProductos = Object.values(topMap).sort((a, b) => b.cantidad - a.cantidad).slice(0, 10);

      const { data: prods } = await supabaseAdmin.from('v_productos').select('*').eq('activo', true);
      const stockBajo = (prods || []).filter(p => Number(p.stock) <= Number(p.stock_minimo || 0));

      res.json({
        rango: { desde: desde || null, hasta: hasta || null },
        totalVentas: validas.length,
        totalAnuladas: anuladas.length,
        totalFacturado,
        totalAnulado,
        totalCobrado,
        saldoPendiente,
        porEstado,
        topProductos,
        stockBajo
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  return router;
};