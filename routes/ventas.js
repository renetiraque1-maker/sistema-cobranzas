// routes/ventas.js - Modulo Ventas POS (Opcion B, aislado)
// Sprint C: 3 roles (SUPER_USUARIO / USUARIO / VENTAS), rendicion de cuentas,
//           anulacion con ventana 1h, eliminar (solo SUPER), reportes por rol.

const express = require('express');
const { supabaseAdmin } = require('../db');
const { rangoDiaLocal } = require('../lib/fechas');

module.exports = function createVentasRouter({ authenticate, authorize }) {
  const router = express.Router();

  // Todos los roles de Ventas
  const requireVentas    = [authenticate, authorize(['SUPER_USUARIO', 'USUARIO', 'VENTAS'])];
  const requireAprobar   = [authenticate, authorize(['SUPER_USUARIO', 'USUARIO'])];
  const requireSuper     = [authenticate, authorize(['SUPER_USUARIO'])];

  const CATEGORIAS = ['REPUESTOS', 'LUBRICANTES', 'LLANTAS', 'ACCESORIOS', 'OTROS'];
  const ANULACION_VENTAS_MINUTOS = 60; // ventana 1 hora para VENTAS

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };

  async function generarClienteAuto() {
    const { data } = await supabaseAdmin
      .from('v_ventas').select('cliente_nombre').ilike('cliente_nombre', 'Cliente %');
    let maxN = 0;
    for (const r of data || []) {
      const m = /^Cliente\s+(\d+)$/i.exec((r.cliente_nombre || '').trim());
      if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
    }
    return 'Cliente ' + (maxN + 1);
  }

  function esVentasRole(role) { return role === 'VENTAS'; }
  function esSuperRole(role)  { return role === 'SUPER_USUARIO'; }
  function esAdminRole(role)  { return role === 'SUPER_USUARIO' || role === 'USUARIO'; }

  // Regla de anulacion: VENTAS solo si pendiente y <=1h. SUPER siempre. USUARIO nunca.
  function puedeAnular(role, venta) {
    if (!venta || venta.estado === 'anulada') return false;
    if (esSuperRole(role)) return true;
    if (role === 'USUARIO') return false;
    if (role === 'VENTAS') {
      if (venta.estado !== 'pendiente') return false;
      const t = new Date(venta.fecha).getTime();
      const diffMin = (Date.now() - t) / 60000;
      return diffMin <= ANULACION_VENTAS_MINUTOS;
    }
    return false;
  }

  // ---------- HEALTHCHECK ----------
  router.get('/ping', ...requireVentas, async (req, res) => {
    let dbStatus = 'unknown';
    try {
      const { error } = await supabaseAdmin.from('v_productos').select('id').limit(1);
      dbStatus = error ? ('ERROR: ' + error.message) : 'OK';
    } catch (e) { dbStatus = 'ERROR: ' + e.message; }
    res.json({ ok: true, module: 'ventas', role: req.user.role, email: req.user.email, db: dbStatus, ts: Date.now() });
  });

  // ---------- PRODUCTOS ----------
  router.get('/productos', ...requireVentas, async (req, res) => {
    try {
      const { q, sku, categoria, soloActivos, bajoStock } = req.query;
      let query = supabaseAdmin.from('v_productos').select('*').order('nombre', { ascending: true });
      if (soloActivos === '1' || soloActivos === 'true') query = query.eq('activo', true);
      if (categoria && CATEGORIAS.includes(String(categoria).toUpperCase())) {
        query = query.eq('categoria', String(categoria).toUpperCase());
      }
      if (sku && sku.trim()) query = query.ilike('codigo_sku', sku.trim());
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
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/productos', ...requireSuper, async (req, res) => {
    try {
      const b = req.body || {};
      const nombre = (b.nombre || '').trim();
      const sku = (b.codigo_sku || '').trim();
      const categoria = (b.categoria || '').toUpperCase();
      const precio = num(b.precio_venta);
      const stock = num(b.stock);
      const stockMin = num(b.stock_minimo);

      if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio' });
      if (!sku) return res.status(400).json({ error: 'El SKU es obligatorio' });
      if (!CATEGORIAS.includes(categoria)) return res.status(400).json({ error: 'Categoría inválida' });
      if (isNaN(precio) || precio <= 0) return res.status(400).json({ error: 'Precio de venta inválido' });
      if (isNaN(stock) || stock < 0) return res.status(400).json({ error: 'Stock inválido' });
      if (isNaN(stockMin) || stockMin < 0) return res.status(400).json({ error: 'Stock mínimo inválido' });

      const { data: dupSku } = await supabaseAdmin
        .from('v_productos').select('id, nombre, codigo_sku').ilike('codigo_sku', sku).limit(1);
      if (dupSku && dupSku.length > 0) {
        return res.status(409).json({ error: `Ya existe un producto con SKU "${sku}": ${dupSku[0].nombre}`, existing_id: dupSku[0].id, type: 'sku_duplicado' });
      }
      const { data: allProds } = await supabaseAdmin.from('v_productos').select('id, nombre, codigo_sku');
      const norm = (s) => (s || '').trim().toLowerCase();
      const dupNombre = (allProds || []).find(p => norm(p.nombre) === norm(nombre));
      if (dupNombre) {
        return res.status(409).json({ error: `Ya existe un producto con el nombre "${nombre}": SKU ${dupNombre.codigo_sku || 's/SKU'}`, existing_id: dupNombre.id, type: 'nombre_duplicado' });
      }

      const row = {
        nombre,
        descripcion: (b.descripcion || '').trim() || null,
        codigo_sku: sku, categoria,
        marca: (b.marca || '').trim() || null,
        precio_venta: precio,
        stock: Math.trunc(stock),
        stock_minimo: Math.trunc(stockMin),
        activo: b.activo !== undefined ? !!b.activo : true,
        created_by: req.user.id,
        updated_at: new Date().toISOString()
      };
      const { data, error } = await supabaseAdmin.from('v_productos').insert([row]).select().single();
      if (error) {
        if (/duplicate key|unique/i.test(error.message)) {
          return res.status(409).json({ error: 'Producto duplicado (SKU o nombre ya existe)' });
        }
        return res.status(400).json({ error: error.message });
      }
      res.status(201).json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.put('/productos/:id', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const b = req.body || {};
      const updates = { updated_at: new Date().toISOString() };
      if (b.nombre !== undefined) {
        const nombre = String(b.nombre).trim();
        if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio' });
        updates.nombre = nombre;
      }
      if (b.descripcion !== undefined) updates.descripcion = String(b.descripcion).trim() || null;
      if (b.codigo_sku !== undefined) {
        const sku = String(b.codigo_sku).trim();
        if (!sku) return res.status(400).json({ error: 'El SKU es obligatorio' });
        updates.codigo_sku = sku;
      }
      if (b.categoria !== undefined) {
        const cat = String(b.categoria).toUpperCase();
        if (!CATEGORIAS.includes(cat)) return res.status(400).json({ error: 'Categoría inválida' });
        updates.categoria = cat;
      }
      if (b.marca !== undefined) updates.marca = String(b.marca).trim() || null;
      if (b.precio_venta !== undefined) {
        const p = num(b.precio_venta);
        if (isNaN(p) || p <= 0) return res.status(400).json({ error: 'Precio de venta inválido' });
        updates.precio_venta = p;
      }
      if (b.stock !== undefined) {
        const s = num(b.stock);
        if (isNaN(s) || s < 0) return res.status(400).json({ error: 'Stock inválido' });
        updates.stock = Math.trunc(s);
      }
      if (b.stock_minimo !== undefined) {
        const sm = num(b.stock_minimo);
        if (isNaN(sm) || sm < 0) return res.status(400).json({ error: 'Stock mínimo inválido' });
        updates.stock_minimo = Math.trunc(sm);
      }
      if (b.activo !== undefined) updates.activo = !!b.activo;

      const { data, error } = await supabaseAdmin.from('v_productos').update(updates).eq('id', id).select().maybeSingle();
      if (error) {
        if (/duplicate key|unique/i.test(error.message)) return res.status(409).json({ error: 'Producto duplicado (SKU o nombre ya existe)' });
        return res.status(400).json({ error: error.message });
      }
      if (!data) return res.status(404).json({ error: 'Producto no encontrado' });
      res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/productos/:id/sumar-stock', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const cantidad = num((req.body || {}).cantidad);
      if (!Number.isFinite(cantidad) || cantidad <= 0 || !Number.isInteger(cantidad)) {
        return res.status(400).json({ error: 'cantidad debe ser un número entero mayor a 0' });
      }
      const { data: prod, error: selErr } = await supabaseAdmin
        .from('v_productos').select('id, stock, nombre, codigo_sku').eq('id', id).maybeSingle();
      if (selErr) return res.status(500).json({ error: selErr.message });
      if (!prod) return res.status(404).json({ error: 'Producto no encontrado' });

      const nuevoStock = Number(prod.stock) + Math.trunc(cantidad);
      const { data, error } = await supabaseAdmin.from('v_productos')
        .update({ stock: nuevoStock, updated_at: new Date().toISOString() })
        .eq('id', id).select().single();
      if (error) return res.status(400).json({ error: error.message });
      res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.delete('/productos/:id', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const { data, error } = await supabaseAdmin.from('v_productos')
        .update({ activo: false, updated_at: new Date().toISOString() })
        .eq('id', id).select().maybeSingle();
      if (error) return res.status(400).json({ error: error.message });
      if (!data) return res.status(404).json({ error: 'Producto no encontrado' });
      res.json({ ok: true, id, activo: false });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // ---------- VENTAS ----------
  router.get('/ventas', ...requireVentas, async (req, res) => {
    try {
      const { desde, hasta, estado, q, usuario_id } = req.query;
      let query = supabaseAdmin.from('v_ventas').select('*')
        .order('fecha', { ascending: false }).limit(500);

      // VENTAS ve solo sus propias ventas
      if (esVentasRole(req.user.role)) {
        query = query.eq('usuario_id', req.user.id);
      } else if (usuario_id) {
        query = query.eq('usuario_id', usuario_id);
      }

      // A-03: los límites se construyen para el día local de La Paz y se
      // comparan como instantes UTC contra v_ventas.fecha (timestamptz).
      if (desde) {
        const rango = rangoDiaLocal(desde);
        if (rango) query = query.gte('fecha', rango.inicio);
      }
      if (hasta) {
        const rango = rangoDiaLocal(hasta);
        if (rango) query = query.lt('fecha', rango.finExclusivo);
      }
      if (estado && ['pendiente', 'pagada', 'anulada'].includes(estado)) query = query.eq('estado', estado);
      if (q && q.trim()) {
        const term = q.trim().replace(/[%_]/g, '');
        query = query.or(`numero_venta.ilike.%${term}%,cliente_nombre.ilike.%${term}%,cliente_ci.ilike.%${term}%`);
      }

      const { data, error } = await query;
      if (error) return res.status(500).json({ error: error.message });

      // P-Historial: incluir items (productos) para mostrar que se vendio en cada venta.
      let itemsByVenta = {};
      try {
        const ventaIds = (data || []).map(v => v.id).filter(Boolean);
        const CHUNK = 100;
        for (let i = 0; i < ventaIds.length; i += CHUNK) {
          const chunk = ventaIds.slice(i, i + CHUNK);
          const { data: itemsData } = await supabaseAdmin
            .from('v_venta_items')
            .select('venta_id, producto_nombre, cantidad')
            .in('venta_id', chunk);
          (itemsData || []).forEach(it => {
            if (!itemsByVenta[it.venta_id]) itemsByVenta[it.venta_id] = [];
            itemsByVenta[it.venta_id].push({ producto_nombre: it.producto_nombre, cantidad: it.cantidad });
          });
        }
      } catch (e) { /* si falla, el historial sigue sin productos */ }

      // Si es admin (SUPER/USUARIO), traer profiles para mostrar nombre de vendedor
      let profilesMap = {};
      if (esAdminRole(req.user.role)) {
        const ids = Array.from(new Set((data || []).map(v => v.usuario_id).filter(Boolean)));
        if (ids.length > 0) {
          const { data: profs } = await supabaseAdmin.from('profiles').select('id, email, role').in('id', ids);
          (profs || []).forEach(p => { profilesMap[p.id] = p; });
        }
      }

      const rows = (data || []).map(v => {
        const total = Number(v.total || 0);
        const pagado = v.estado === 'pagada' ? total : 0;
        return {
          ...v,
          pagado,
          saldo: 0,
          puede_anular: puedeAnular(req.user.role, v),
          vendedor_email: esAdminRole(req.user.role) && v.usuario_id && profilesMap[v.usuario_id] ? profilesMap[v.usuario_id].email : null,
          items: itemsByVenta[v.id] || []
        };
      });
      res.json(rows);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.get('/ventas/:id', ...requireVentas, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });

      const { data, error } = await supabaseAdmin
        .from('v_ventas')
        .select('*, v_venta_items(*), v_pagos_venta(*)')
        .eq('id', id).maybeSingle();
      if (error) return res.status(500).json({ error: error.message });
      if (!data) return res.status(404).json({ error: 'Venta no encontrada' });

      if (esVentasRole(req.user.role) && data.usuario_id !== req.user.id) {
        return res.status(403).json({ error: 'No puedes ver ventas de otros vendedores' });
      }

      const total = Number(data.total || 0);
      const pagado = data.estado === 'pagada' ? total : 0;
      res.json({ ...data, pagado, saldo: 0, puede_anular: puedeAnular(req.user.role, data) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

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

  // POST /ventas/:id/aprobar - SUPER o USUARIO marcan rendida
  router.post('/ventas/:id/aprobar', ...requireAprobar, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });

      const { data: venta, error: selErr } = await supabaseAdmin
        .from('v_ventas').select('id, estado, total').eq('id', id).maybeSingle();
      if (selErr) return res.status(500).json({ error: selErr.message });
      if (!venta) return res.status(404).json({ error: 'Venta no encontrada' });
      if (venta.estado === 'anulada') return res.status(400).json({ error: 'No se puede aprobar una venta anulada' });
      if (venta.estado === 'pagada') return res.status(400).json({ error: 'La venta ya está pagada' });

      const { data, error } = await supabaseAdmin.from('v_ventas')
        .update({
          estado: 'pagada',
          aprobado_por: req.user.id,
          fecha_aprobacion: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', id).select().single();
      if (error) return res.status(400).json({ error: error.message });

      res.json({
        venta_id: data.id,
        numero_venta: data.numero_venta,
        estado: 'pagada',
        aprobado_por: req.user.id,
        fecha_aprobacion: data.fecha_aprobacion
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /ventas/aprobar-lote - aprueba varias ventas del mismo vendedor (o de varias)
  router.post('/ventas/aprobar-lote', ...requireAprobar, async (req, res) => {
    try {
      const ids = Array.isArray((req.body || {}).venta_ids) ? (req.body.venta_ids) : [];
      if (ids.length === 0) return res.status(400).json({ error: 'venta_ids vacío' });

      const numericIds = ids.map(Number).filter(n => Number.isFinite(n));
      if (numericIds.length === 0) return res.status(400).json({ error: 'venta_ids invalidos' });

      const { data: ventas, error: selErr } = await supabaseAdmin
        .from('v_ventas').select('id, estado, total').in('id', numericIds);
      if (selErr) return res.status(500).json({ error: selErr.message });
      const validas = (ventas || []).filter(v => v.estado === 'pendiente');
      if (validas.length === 0) {
        return res.status(400).json({ error: 'No hay ventas pendientes en la lista' });
      }
      const idsValid = validas.map(v => v.id);
      const totalRendido = validas.reduce((s, v) => s + Number(v.total || 0), 0);

      const { error: updErr } = await supabaseAdmin.from('v_ventas')
        .update({
          estado: 'pagada',
          aprobado_por: req.user.id,
          fecha_aprobacion: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .in('id', idsValid);
      if (updErr) return res.status(400).json({ error: updErr.message });

      res.json({
        ok: true,
        aprobadas: idsValid.length,
        total_rendido: totalRendido,
        aprobado_por: req.user.id,
        fecha_aprobacion: new Date().toISOString()
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /ventas/:id/anular - reglas por rol + ventana 1h
  router.post('/ventas/:id/anular', ...requireVentas, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });
      const motivo = ((req.body || {}).motivo || '').trim();
      if (!motivo) return res.status(400).json({ error: 'motivo de anulacion obligatorio' });

      const { data: venta, error: selErr } = await supabaseAdmin
        .from('v_ventas').select('*').eq('id', id).maybeSingle();
      if (selErr) return res.status(500).json({ error: selErr.message });
      if (!venta) return res.status(404).json({ error: 'Venta no encontrada' });

      if (esVentasRole(req.user.role) && venta.usuario_id !== req.user.id) {
        return res.status(403).json({ error: 'No puedes anular ventas de otros vendedores' });
      }

      if (!puedeAnular(req.user.role, venta)) {
        if (req.user.role === 'USUARIO') {
          return res.status(403).json({ error: 'El rol USUARIO no puede anular ventas' });
        }
        if (esVentasRole(req.user.role)) {
          if (venta.estado !== 'pendiente') {
            return res.status(403).json({ error: 'Solo puedes anular ventas en estado pendiente' });
          }
          return res.status(403).json({ error: `Solo puedes anular dentro de los primeros ${ANULACION_VENTAS_MINUTOS} minutos` });
        }
        return res.status(403).json({ error: 'No tienes permiso para anular esta venta' });
      }

      const { data, error } = await supabaseAdmin.rpc('v_anular_venta', {
        p_venta_id: id, p_motivo: motivo, p_usuario_id: req.user.id
      });
      if (error) return res.status(400).json({ error: error.message });
      res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // DELETE /ventas/:id - solo SUPER_USUARIO (limpieza de datos de prueba)
  router.delete('/ventas/:id', ...requireSuper, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'id invalido' });

      const { data: venta, error: selErr } = await supabaseAdmin
        .from('v_ventas').select('id, estado, numero_venta').eq('id', id).maybeSingle();
      if (selErr) return res.status(500).json({ error: selErr.message });
      if (!venta) return res.status(404).json({ error: 'Venta no encontrada' });

      // Restaurar stock antes de borrar (solo si no estaba anulada)
      if (venta.estado !== 'anulada') {
        const { data: items } = await supabaseAdmin
          .from('v_venta_items').select('producto_id, cantidad').eq('venta_id', id);
        for (const it of items || []) {
          const { data: prod } = await supabaseAdmin.from('v_productos')
            .select('stock').eq('id', it.producto_id).maybeSingle();
          if (prod) {
            await supabaseAdmin.from('v_productos')
              .update({ stock: Number(prod.stock) + Number(it.cantidad), updated_at: new Date().toISOString() })
              .eq('id', it.producto_id);
          }
        }
      }

      // Borrar venta (CASCADE elimina items y pagos)
      const { error: delErr } = await supabaseAdmin.from('v_ventas').delete().eq('id', id);
      if (delErr) return res.status(400).json({ error: delErr.message });

      res.json({ ok: true, id, numero_venta: venta.numero_venta, deleted: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  // POST /pagos - ELIMINADO (ventas al contado)
  router.post('/ventas/:id/pagos', ...requireVentas, (req, res) => {
    res.status(410).json({ error: 'Las ventas son al contado y se rinden al dueño/admin. No aplica pago parcial.' });
  });

  // ---------- REPORTES ----------
  router.get('/reportes/resumen', ...requireVentas, async (req, res) => {
    try {
      const { desde, hasta } = req.query;
      let qVentas = supabaseAdmin.from('v_ventas').select('id, total, estado, fecha, usuario_id');
      if (esVentasRole(req.user.role)) qVentas = qVentas.eq('usuario_id', req.user.id);
      if (desde) {
        const rango = rangoDiaLocal(desde);
        if (rango) qVentas = qVentas.gte('fecha', rango.inicio);
      }
      if (hasta) {
        const rango = rangoDiaLocal(hasta);
        if (rango) qVentas = qVentas.lt('fecha', rango.finExclusivo);
      }
      const { data: ventas, error: vErr } = await qVentas;
      if (vErr) return res.status(500).json({ error: vErr.message });

      const all = ventas || [];
      const validas = all.filter(v => v.estado !== 'anulada');
      const anuladas = all.filter(v => v.estado === 'anulada');
      const pagadas = validas.filter(v => v.estado === 'pagada');
      const pendientes = validas.filter(v => v.estado === 'pendiente');
      const idsValidas = validas.map(v => v.id);

      let items = [];
      if (idsValidas.length > 0) {
        const { data: iData } = await supabaseAdmin
          .from('v_venta_items').select('producto_id, producto_nombre, cantidad, subtotal').in('venta_id', idsValidas);
        items = iData || [];
      }

      const totalFacturado       = validas.reduce((s, v) => s + Number(v.total || 0), 0);
      const totalAnulado         = anuladas.reduce((s, v) => s + Number(v.total || 0), 0);
      const totalRendido         = pagadas.reduce((s, v) => s + Number(v.total || 0), 0);
      const totalPendienteRendir = pendientes.reduce((s, v) => s + Number(v.total || 0), 0);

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
        totalRendido,
        totalPendienteRendir,
        porEstado,
        topProductos,
        stockBajo
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  return router;
};
