// public/js/ventas.js - POS completo (Opcion B, aislado)
// Depende de: @supabase/supabase-js@2, jspdf, jspdf-autotable, qrcodejs

(function () {
  'use strict';

  const SUPABASE_URL = 'https://jzphjuzluogyciyzlkad.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_KJIcDOUmiiaJV-pzZImeCg_o21_C01D';
  const ALLOWED_ROLES = ['VENTAS', 'SUPER_USUARIO'];

  const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  let state = {
    role: '',
    email: '',
    productos: [],
    filtroCat: '',
    cart: [],
    ventaActual: null
  };

  // ---------- Helpers basicos ----------
  const $ = (id) => document.getElementById(id);
  const fmtBs = (n) => 'Bs. ' + Number(n || 0).toFixed(2);
  const fmtFecha = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return d.toLocaleDateString('es-BO') + ' ' + d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' });
  };

  function showView(id) {
    ['loadingView', 'deniedView', 'appView'].forEach(v => {
      const el = $(v);
      if (el) el.classList.toggle('hidden', v !== id);
    });
  }

  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- API fetch ----------
  async function api(url, options) {
    options = options || {};
    const token = localStorage.getItem('supabaseAccessToken');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {}, {
      'Authorization': 'Bearer ' + token
    });
    const res = await fetch(url, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  // ---------- Logo PDF ----------
  async function cargarLogoPDF() {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = '/logoidn.png';
    });
  }

  // ---------- Tabs ----------
  function initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.getAttribute('data-tab');
        ['pos', 'historial', 'inventario', 'reportes'].forEach(t => {
          $('tab-' + t).classList.toggle('hidden', t !== tab);
        });
        if (tab === 'historial') cargarHistorial();
        if (tab === 'inventario') cargarInventario();
        if (tab === 'reportes') cargarReportes();
      });
    });
  }

  // ---------- POS Productos ----------
  async function cargarProductosPOS() {
    try {
      const q = $('posSearch').value.trim();
      const params = new URLSearchParams();
      params.set('soloActivos', '1');
      if (q) params.set('q', q);
      if (state.filtroCat) params.set('categoria', state.filtroCat);
      const rows = await api('/api/ventas/productos?' + params.toString());
      state.productos = rows;
      renderProductosPOS();
    } catch (e) {
      toast('Error cargando productos: ' + e.message, 'err');
    }
  }

  function renderProductosPOS() {
    const cont = $('posProductsList');
    if (!state.productos.length) {
      cont.innerHTML = '<p style="color:#64748b;font-size:13px;">No hay productos que coincidan.</p>';
      return;
    }
    cont.innerHTML = state.productos.map(p => {
      const stock = Number(p.stock || 0);
      const min = Number(p.stock_minimo || 0);
      let tagClass = 'stock-ok', tagText = 'Stock: ' + stock;
      if (stock <= 0) { tagClass = 'stock-cero'; tagText = 'Sin stock'; }
      else if (stock <= min) { tagClass = 'stock-bajo'; tagText = 'Stock bajo: ' + stock; }
      return `
        <div class="prod-card" onclick="window.ventasAddToCart(${p.id})">
          <div class="p-nombre">${escapeHtml(p.nombre)}</div>
          <div class="p-meta">${escapeHtml(p.categoria || '')}${p.marca ? ' · ' + escapeHtml(p.marca) : ''}${p.codigo_sku ? ' · SKU ' + escapeHtml(p.codigo_sku) : ''}</div>
          <div class="p-precio">${fmtBs(p.precio_venta)}</div>
          <div><span class="stock-tag ${tagClass}">${tagText}</span></div>
        </div>`;
    }).join('');
  }

  // ---------- Carrito ----------
  function renderCart() {
    const tbody = $('cartBody');
    if (!state.cart.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;">Carrito vacío</td></tr>';
      $('cartTotal').textContent = fmtBs(0);
      return;
    }
    let total = 0;
    tbody.innerHTML = state.cart.map((it, idx) => {
      const sub = it.cantidad * it.precio_unitario;
      total += sub;
      return `
        <tr>
          <td>${escapeHtml(it.nombre)}</td>
          <td><input type="number" min="1" max="${it.stock_max}" value="${it.cantidad}" class="qty" onchange="window.ventasCambiarCant(${idx}, this.value)" /></td>
          <td>${fmtBs(it.precio_unitario)}</td>
          <td>${fmtBs(sub)}</td>
          <td><button class="btn btn-rojo btn-sm" onclick="window.ventasRemoveFromCart(${idx})">×</button></td>
        </tr>`;
    }).join('');
    $('cartTotal').textContent = fmtBs(total);
  }

  window.ventasAddToCart = function (productoId) {
    const p = state.productos.find(x => x.id === productoId);
    if (!p) return;
    if (Number(p.stock) <= 0) { toast('Sin stock para ' + p.nombre, 'err'); return; }
    const existing = state.cart.find(x => x.producto_id === productoId);
    if (existing) {
      if (existing.cantidad + 1 > Number(p.stock)) { toast('No hay más stock disponible', 'err'); return; }
      existing.cantidad++;
    } else {
      state.cart.push({
        producto_id: p.id,
        nombre: p.nombre,
        precio_unitario: Number(p.precio_venta),
        cantidad: 1,
        stock_max: Number(p.stock)
      });
    }
    renderCart();
  };

  window.ventasCambiarCant = function (idx, val) {
    const it = state.cart[idx];
    if (!it) return;
    let c = parseInt(val, 10);
    if (!Number.isFinite(c) || c < 1) c = 1;
    if (c > it.stock_max) { toast('Máximo disponible: ' + it.stock_max, 'err'); c = it.stock_max; }
    it.cantidad = c;
    renderCart();
  };

  window.ventasRemoveFromCart = function (idx) {
    state.cart.splice(idx, 1);
    renderCart();
  };

  window.ventasLimpiarCarrito = function () {
    state.cart = [];
    renderCart();
  };

  window.ventasBuscarProductos = function () {
    clearTimeout(window._posSearchTimer);
    window._posSearchTimer = setTimeout(cargarProductosPOS, 250);
  };

  // ---------- Confirmar Venta ----------
  window.ventasConfirmar = async function () {
    if (!state.cart.length) { toast('Agrega al menos un producto', 'err'); return; }
    const nombre = $('posClienteNombre').value.trim();
    if (!nombre) { toast('Ingresa el nombre del cliente', 'err'); return; }

    const body = {
      cliente_nombre: nombre,
      cliente_ci: $('posClienteCi').value.trim(),
      cliente_telefono: $('posClienteTel').value.trim(),
      notas: $('posNotas').value.trim(),
      items: state.cart.map(it => ({
        producto_id: it.producto_id,
        cantidad: it.cantidad,
        precio_unitario: it.precio_unitario
      }))
    };

    try {
      $('btnConfirmarVenta').disabled = true;
      const r = await api('/api/ventas/ventas', { method: 'POST', body: JSON.stringify(body) });
      toast('Venta ' + r.numero_venta + ' creada', 'ok');
      state.ventaActual = r;
      state.cart = [];
      renderCart();
      $('posClienteNombre').value = '';
      $('posClienteCi').value = '';
      $('posClienteTel').value = '';
      $('posNotas').value = '';
      await cargarProductosPOS();

      // Modal exito con opciones
      abrirModal(`
        <h3><i class="fas fa-check-circle" style="color:#2a9d8f;"></i> Venta registrada</h3>
        <p><strong>Número:</strong> ${escapeHtml(r.numero_venta)}</p>
        <p><strong>Total:</strong> ${fmtBs(r.total)}</p>
        <p><strong>ID:</strong> ${r.venta_id}</p>
        <div class="modal-actions">
          <button class="btn btn-azul" onclick="window.ventasVerDetalle(${r.venta_id})">Ver detalle</button>
          <button class="btn btn-primary" onclick="window.ventasPDFVenta(${r.venta_id})"><i class="fas fa-file-pdf"></i> Descargar PDF</button>
          <button class="btn btn-azul" onclick="cerrarModal()">Cerrar</button>
        </div>
      `);
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    } finally {
      $('btnConfirmarVenta').disabled = false;
    }
  };

  // ---------- Modal ----------
  function abrirModal(html) {
    $('modalContent').innerHTML = html;
    $('modalBackdrop').classList.remove('hidden');
  }
  window.cerrarModal = function () {
    $('modalBackdrop').classList.add('hidden');
    $('modalContent').innerHTML = '';
  };

  // ---------- Historial ----------
  async function cargarHistorial() {
    try {
      const params = new URLSearchParams();
      const q = $('histQ').value.trim();
      const est = $('histEstado').value;
      const d = $('histDesde').value;
      const h = $('histHasta').value;
      if (q) params.set('q', q);
      if (est) params.set('estado', est);
      if (d) params.set('desde', d);
      if (h) params.set('hasta', h);

      const rows = await api('/api/ventas/ventas?' + params.toString());
      const tbody = $('histBody');
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;">Sin ventas</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(v => `
        <tr>
          <td><strong>${escapeHtml(v.numero_venta)}</strong></td>
          <td>${fmtFecha(v.fecha)}</td>
          <td>${escapeHtml(v.cliente_nombre)}</td>
          <td>${fmtBs(v.total)}</td>
          <td>${fmtBs(v.pagado)}</td>
          <td>${fmtBs(v.saldo)}</td>
          <td><span class="estado-tag estado-${v.estado}">${v.estado}</span></td>
          <td>
            <button class="btn btn-azul btn-sm" onclick="window.ventasVerDetalle(${v.id})">Ver</button>
            ${v.estado !== 'anulada' && v.saldo > 0.01 ? `<button class="btn btn-primary btn-sm" onclick="window.ventasModalPago(${v.id}, ${v.saldo})">Pagar</button>` : ''}
            ${v.estado !== 'anulada' ? `<button class="btn btn-rojo btn-sm" onclick="window.ventasModalAnular(${v.id})">Anular</button>` : ''}
            <button class="btn btn-azul btn-sm" onclick="window.ventasPDFVenta(${v.id})">PDF</button>
          </td>
        </tr>`).join('');
    } catch (e) {
      toast('Error historial: ' + e.message, 'err');
    }
  }

  // ---------- Detalle venta ----------
  window.ventasVerDetalle = async function (id) {
    try {
      const v = await api('/api/ventas/ventas/' + id);
      const itemsHtml = (v.v_venta_items || []).map(it => `
        <tr>
          <td>${escapeHtml(it.producto_nombre)}</td>
          <td>${it.cantidad}</td>
          <td>${fmtBs(it.precio_unitario)}</td>
          <td>${fmtBs(it.subtotal)}</td>
        </tr>`).join('');
      const pagosHtml = (v.v_pagos_venta || []).map(p => `
        <tr>
          <td>${fmtFecha(p.fecha)}</td>
          <td>${escapeHtml(p.metodo)}</td>
          <td>${fmtBs(p.monto)}</td>
        </tr>`).join('');

      abrirModal(`
        <h3>Venta ${escapeHtml(v.numero_venta)}</h3>
        <p><strong>Cliente:</strong> ${escapeHtml(v.cliente_nombre)} ${v.cliente_ci ? '(' + escapeHtml(v.cliente_ci) + ')' : ''}</p>
        <p><strong>Fecha:</strong> ${fmtFecha(v.fecha)}</p>
        <p><strong>Estado:</strong> <span class="estado-tag estado-${v.estado}">${v.estado}</span></p>
        <div class="table-wrap" style="margin-top:10px;">
          <table class="data-table">
            <thead><tr><th>Producto</th><th>Cant</th><th>Precio</th><th>Subtotal</th></tr></thead>
            <tbody>${itemsHtml}</tbody>
          </table>
        </div>
        <p style="margin-top:10px;"><strong>Total:</strong> ${fmtBs(v.total)} | <strong>Pagado:</strong> ${fmtBs(v.pagado)} | <strong>Saldo:</strong> ${fmtBs(v.saldo)}</p>
        ${pagosHtml ? `<h4 style="margin-top:10px;">Pagos</h4><div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha</th><th>Método</th><th>Monto</th></tr></thead><tbody>${pagosHtml}</tbody></table></div>` : ''}
        ${v.motivo_anulacion ? `<p style="margin-top:8px;color:#991b1b;"><strong>Motivo anulación:</strong> ${escapeHtml(v.motivo_anulacion)}</p>` : ''}
        <div class="modal-actions">
          <button class="btn btn-primary" onclick="window.ventasPDFVenta(${v.id})">Descargar PDF</button>
          <button class="btn btn-azul" onclick="cerrarModal()">Cerrar</button>
        </div>
      `);
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // ---------- Pago ----------
  window.ventasModalPago = function (id, saldo) {
    abrirModal(`
      <h3>Registrar Pago</h3>
      <p>Saldo pendiente: <strong>${fmtBs(saldo)}</strong></p>
      <div class="form-group"><label>Monto</label><input type="number" id="pagoMonto" step="0.01" min="0.01" max="${saldo}" value="${saldo}" /></div>
      <div class="form-group"><label>Método</label>
        <select id="pagoMetodo">
          <option value="efectivo">Efectivo</option>
          <option value="transferencia">Transferencia</option>
          <option value="qr">QR</option>
          <option value="otro">Otro</option>
        </select>
      </div>
      <div class="form-group"><label>Notas</label><input type="text" id="pagoNotas" /></div>
      <div class="modal-actions">
        <button class="btn btn-azul" onclick="cerrarModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.ventasGuardarPago(${id})">Guardar Pago</button>
      </div>
    `);
  };

  window.ventasGuardarPago = async function (id) {
    const monto = parseFloat($('pagoMonto').value);
    const metodo = $('pagoMetodo').value;
    const notas = $('pagoNotas').value.trim();
    try {
      await api(`/api/ventas/ventas/${id}/pagos`, {
        method: 'POST',
        body: JSON.stringify({ monto, metodo, notas })
      });
      toast('Pago registrado', 'ok');
      cerrarModal();
      cargarHistorial();
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // ---------- Anular ----------
  window.ventasModalAnular = function (id) {
    abrirModal(`
      <h3>Anular Venta</h3>
      <p style="color:#991b1b;font-size:13px;">Esto restaurará el stock de los productos.</p>
      <div class="form-group"><label>Motivo *</label><input type="text" id="anularMotivo" placeholder="Motivo de anulación" /></div>
      <div class="modal-actions">
        <button class="btn btn-azul" onclick="cerrarModal()">Cancelar</button>
        <button class="btn btn-rojo" onclick="window.ventasConfirmarAnular(${id})">Confirmar Anulación</button>
      </div>
    `);
  };

  window.ventasConfirmarAnular = async function (id) {
    const motivo = $('anularMotivo').value.trim();
    if (!motivo) { toast('Ingresa un motivo', 'err'); return; }
    try {
      await api(`/api/ventas/ventas/${id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) });
      toast('Venta anulada', 'ok');
      cerrarModal();
      cargarHistorial();
      cargarProductosPOS();
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // ---------- Inventario ----------
  async function cargarInventario() {
    try {
      const q = $('invSearch').value.trim();
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      const rows = await api('/api/ventas/productos?' + params.toString());
      const tbody = $('invBody');
      const isSuper = state.role === 'SUPER_USUARIO';
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#64748b;">Sin productos</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map(p => `
        <tr>
          <td>${escapeHtml(p.codigo_sku || '-')}</td>
          <td><strong>${escapeHtml(p.nombre)}</strong></td>
          <td>${escapeHtml(p.categoria || '-')}</td>
          <td>${escapeHtml(p.marca || '-')}</td>
          <td>${fmtBs(p.precio_venta)}</td>
          <td>${p.stock}</td>
          <td>${p.stock_minimo}</td>
          <td>${p.activo ? 'Sí' : 'No'}</td>
          <td>
            ${isSuper ? `<button class="btn btn-azul btn-sm" onclick='window.ventasEditarProducto(${JSON.stringify(p)})'>Editar</button>` : '-'}
          </td>
        </tr>`).join('');
    } catch (e) {
      toast('Error inventario: ' + e.message, 'err');
    }
  }

  window.ventasAbrirModalProducto = function () {
    abrirModalFormProducto(null);
  };

  window.ventasEditarProducto = function (p) {
    abrirModalFormProducto(p);
  };

  function abrirModalFormProducto(p) {
    const esEdit = !!p;
    abrirModal(`
      <h3>${esEdit ? 'Editar Producto' : 'Nuevo Producto'}</h3>
      <div class="form-group"><label>Nombre *</label><input id="mpNombre" value="${p ? escapeHtml(p.nombre) : ''}" /></div>
      <div class="form-row">
        <div class="form-group"><label>SKU</label><input id="mpSku" value="${p ? escapeHtml(p.codigo_sku || '') : ''}" /></div>
        <div class="form-group"><label>Marca</label><input id="mpMarca" value="${p ? escapeHtml(p.marca || '') : ''}" /></div>
      </div>
      <div class="form-group"><label>Categoría</label>
        <select id="mpCat">
          ${['REPUESTOS', 'LUBRICANTES', 'LLANTAS', 'ACCESORIOS', 'OTROS'].map(c =>
            `<option value="${c}" ${p && p.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Precio Venta *</label><input type="number" id="mpPrecio" step="0.01" value="${p ? p.precio_venta : 0}" /></div>
        <div class="form-group"><label>Stock *</label><input type="number" id="mpStock" value="${p ? p.stock : 0}" /></div>
        <div class="form-group"><label>Stock Mínimo</label><input type="number" id="mpStockMin" value="${p ? p.stock_minimo : 0}" /></div>
      </div>
      <div class="form-group"><label>Descripción</label><textarea id="mpDesc" rows="2">${p ? escapeHtml(p.descripcion || '') : ''}</textarea></div>
      <div class="modal-actions">
        <button class="btn btn-azul" onclick="cerrarModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.ventasGuardarProducto(${esEdit ? p.id : 'null'})">Guardar</button>
      </div>
    `);
  }

  window.ventasGuardarProducto = async function (id) {
    const payload = {
      nombre: $('mpNombre').value.trim(),
      codigo_sku: $('mpSku').value.trim(),
      marca: $('mpMarca').value.trim(),
      categoria: $('mpCat').value,
      precio_venta: parseFloat($('mpPrecio').value),
      stock: parseInt($('mpStock').value, 10),
      stock_minimo: parseInt($('mpStockMin').value, 10),
      descripcion: $('mpDesc').value.trim()
    };
    try {
      if (id) {
        await api('/api/ventas/productos/' + id, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Producto actualizado', 'ok');
      } else {
        await api('/api/ventas/productos', { method: 'POST', body: JSON.stringify(payload) });
        toast('Producto creado', 'ok');
      }
      cerrarModal();
      cargarInventario();
      cargarProductosPOS();
    } catch (e) {
      toast('Error: ' + e.message, 'err');
    }
  };

  // ---------- Reportes ----------
  async function cargarReportes() {
    try {
      const params = new URLSearchParams();
      const d = $('repDesde').value;
      const h = $('repHasta').value;
      if (d) params.set('desde', d);
      if (h) params.set('hasta', h);
      const r = await api('/api/ventas/reportes/resumen?' + params.toString());

      $('repStats').innerHTML = `
        <div class="stat-card"><div class="s-label">Ventas válidas</div><div class="s-value">${r.totalVentas}</div></div>
        <div class="stat-card verde"><div class="s-label">Total Facturado</div><div class="s-value">${fmtBs(r.totalFacturado)}</div></div>
        <div class="stat-card verde"><div class="s-label">Total Cobrado</div><div class="s-value">${fmtBs(r.totalCobrado)}</div></div>
        <div class="stat-card rojo"><div class="s-label">Saldo Pendiente</div><div class="s-value">${fmtBs(r.saldoPendiente)}</div></div>
        <div class="stat-card"><div class="s-label">Anuladas</div><div class="s-value">${r.totalAnuladas}</div></div>
      `;

      $('repStockBajo').innerHTML = (r.stockBajo || []).map(p => `
        <tr>
          <td>${escapeHtml(p.codigo_sku || '-')}</td>
          <td>${escapeHtml(p.nombre)}</td>
          <td>${escapeHtml(p.categoria || '-')}</td>
          <td><strong style="color:#991b1b;">${p.stock}</strong></td>
          <td>${p.stock_minimo}</td>
        </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748b;">Sin alertas de stock</td></tr>';

      $('repTop').innerHTML = (r.topProductos || []).map(p => `
        <tr>
          <td>${escapeHtml(p.producto_nombre)}</td>
          <td>${p.cantidad}</td>
          <td>${fmtBs(p.total)}</td>
        </tr>`).join('') || '<tr><td colspan="3" style="text-align:center;color:#64748b;">Sin ventas en el rango</td></tr>';
    } catch (e) {
      toast('Error reportes: ' + e.message, 'err');
    }
  }

  // ---------- PDF Comprobante ----------
  window.ventasPDFVenta = async function (id) {
    try {
      const v = await api('/api/ventas/ventas/' + id);
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a5' });
      const logo = await cargarLogoPDF();

      const AZUL = [15, 76, 92], VERDE = [15, 118, 110], ROJO = [220, 38, 38], TEXTO = [30, 41, 59];

      if (logo) {
        try { doc.addImage(logo, 'PNG', 10, 8, 22, 22); } catch (e) {}
      }
      doc.setTextColor(...AZUL);
      doc.setFontSize(12); doc.setFont('helvetica', 'bold');
      doc.text('INTEGRACIÓN TECNOLÓGICA', 36, 14);
      doc.setTextColor(...VERDE); doc.setFontSize(8);
      doc.text('MOTO-VENTAS · REPUESTOS Y LUBRICANTES', 36, 19);
      doc.setTextColor(...ROJO); doc.setFontSize(11);
      doc.text('COMPROBANTE DE VENTA', 36, 25);

      doc.setTextColor(...TEXTO); doc.setFontSize(9); doc.setFont('helvetica', 'normal');
      doc.text('N°: ' + v.numero_venta, 10, 38);
      doc.text('Fecha: ' + fmtFecha(v.fecha), 10, 43);
      doc.text('Cliente: ' + v.cliente_nombre + (v.cliente_ci ? ' (' + v.cliente_ci + ')' : ''), 10, 48);
      if (v.cliente_telefono) doc.text('Tel: ' + v.cliente_telefono, 10, 53);
      doc.text('Estado: ' + v.estado.toUpperCase(), 10, 58);

      const rows = (v.v_venta_items || []).map(it => [
        it.producto_nombre, it.cantidad, Number(it.precio_unitario).toFixed(2), Number(it.subtotal).toFixed(2)
      ]);
      doc.autoTable({
        startY: 63,
        head: [['Producto', 'Cant', 'P.Unit', 'Subtotal']],
        body: rows,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: AZUL }
      });

      let y = doc.lastAutoTable.finalY + 8;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...VERDE);
      doc.text('TOTAL: Bs. ' + Number(v.total).toFixed(2), 10, y);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...TEXTO);
      doc.text('Pagado: Bs. ' + Number(v.pagado).toFixed(2) + '  |  Saldo: Bs. ' + Number(v.saldo).toFixed(2), 10, y + 5);

      if (v.motivo_anulacion) {
        doc.setTextColor(...ROJO);
        doc.text('ANULADA: ' + v.motivo_anulacion, 10, y + 10);
      }

      doc.setTextColor(...VERDE);
      doc.setFontSize(8);
      doc.text('Gracias por su compra', 10, 200);

      doc.save(`Venta_${v.numero_venta}.pdf`);
    } catch (e) {
      toast('Error generando PDF: ' + e.message, 'err');
    }
  };

  // ---------- Logout ----------
  window.ventasLogout = async function () {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    localStorage.removeItem('supabaseAccessToken');
    localStorage.removeItem('supabaseSession');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userEmail');
    window.location.href = '/login';
  };

  // ---------- Init ----------
  (async function init() {
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (!session) { window.location.href = '/login'; return; }

      localStorage.setItem('supabaseAccessToken', session.access_token);
      let role = localStorage.getItem('userRole');
      let email = localStorage.getItem('userEmail') || session.user.email;

      if (!role) {
        const res = await fetch('/perfil', { headers: { Authorization: 'Bearer ' + session.access_token } });
        if (res.ok) {
          const p = await res.json();
          role = p.role;
          email = p.email || email;
          localStorage.setItem('userRole', role);
          localStorage.setItem('userEmail', email);
        }
      }

      if (!role || ALLOWED_ROLES.indexOf(role) === -1) {
        $('deniedRole').textContent = role || '?';
        showView('deniedView');
        return;
      }

      state.role = role;
      state.email = email;
      $('userEmail').textContent = email;
      $('userRole').textContent = role;
      if (role === 'SUPER_USUARIO') {
        $('btnNuevoProd').classList.remove('hidden');
        const btnIr = $('btnIrCobranzas');
        if (btnIr) btnIr.style.display = 'inline-block';
      }

      initTabs();
      showView('appView');
      await cargarProductosPOS();
      await cargarHistorial();

      // Cat filters
      $('posCatFilters').addEventListener('click', (ev) => {
        const btn = ev.target.closest('.cat-btn');
        if (!btn) return;
        document.querySelectorAll('#posCatFilters .cat-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.filtroCat = btn.getAttribute('data-cat') || '';
        cargarProductosPOS();
      });
    } catch (e) {
      console.error(e);
      toast('Error inicial: ' + e.message, 'err');
    }
  })();
})();