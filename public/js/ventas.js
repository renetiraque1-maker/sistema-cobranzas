// public/js/ventas.js - POS Sprint C
// 3 roles: SUPER_USUARIO / USUARIO / VENTAS
// - Venta nace 'pendiente' (rendicion al dueño/admin)
// - Aprobar rendicion individual o lote (SUPER + USUARIO)
// - Anular: VENTAS solo pendientes <1h; USUARIO no; SUPER siempre
// - Eliminar: solo SUPER (limpieza datos prueba)
// - VENTAS ve solo sus ventas (backend filtra)

(function () {
  'use strict';

  const SUPABASE_URL = 'https://jzphjuzluogyciyzlkad.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_KJIcDOUmiiaJV-pzZImeCg_o21_C01D';
  const ALLOWED_ROLES = ['SUPER_USUARIO', 'USUARIO', 'VENTAS'];

  const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  let state = {
    role: '',
    email: '',
    productos: [],
    filtroCat: '',
    cart: [],
    prodEditando: null,
    modoUpdate: false,
    ventasCache: [],
    inventario: []
  };

  const $ = (id) => document.getElementById(id);
  const fmtBs = (n) => 'Bs. ' + Number(n || 0).toFixed(2);
  const fmtFecha = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return d.toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' }) + ' '
      + d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', timeZone: 'America/La_Paz' });
  };
  const esAdmin = () => state.role === 'SUPER_USUARIO' || state.role === 'USUARIO';
  const esSuper = () => state.role === 'SUPER_USUARIO';

  function showView(id) {
    ['loadingView', 'deniedView', 'appView'].forEach(v => {
      const el = $(v); if (el) el.classList.toggle('hidden', v !== id);
    });
  }
  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  async function api(url, options) {
    options = options || {};
    const token = localStorage.getItem('supabaseAccessToken');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {}, { 'Authorization': 'Bearer ' + token });
    const res = await fetch(url, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || ('HTTP ' + res.status));
      err.status = res.status; err.body = data;
      throw err;
    }
    return data;
  }
  async function cargarLogoPDF() {
    return new Promise((resolve) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width; canvas.height = img.height;
          canvas.getContext('2d').drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = '/logoidn.png';
    });
  }
  function debounce(fn, wait) {
    let t;
    return function () {
      const ctx = this, args = arguments;
      clearTimeout(t); t = setTimeout(() => fn.apply(ctx, args), wait);
    };
  }

  function initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.getAttribute('data-tab');
        ['pos','historial','inventario','reportes'].forEach(t => { $('tab-' + t).classList.toggle('hidden', t !== tab); });
        if (tab === 'historial') cargarHistorial();
        if (tab === 'inventario') cargarInventario();
        if (tab === 'reportes') cargarReportes();
      });
    });
  }

  // Controles que antes usaban onclick/oninput inline hacia window.ventasCargar*
  // (funciones que no existian). Se conectan directo a las funciones reales.
  function initControlesVentas() {
    const btnFiltrarHistorial = $('btnFiltrarHistorial');
    const invSearch = $('invSearch');
    const btnActualizarReportes = $('btnActualizarReportes');
    if (btnFiltrarHistorial) btnFiltrarHistorial.addEventListener('click', cargarHistorial);
    if (invSearch) invSearch.addEventListener('input', cargarInventario);
    if (btnActualizarReportes) btnActualizarReportes.addEventListener('click', cargarReportes);

    const btnIrCobranzas = $('btnIrCobranzas');
    if (btnIrCobranzas) btnIrCobranzas.addEventListener('click', () => { window.location.href = '/'; });
    const btnSalirVentas = $('btnSalirVentas');
    if (btnSalirVentas) btnSalirVentas.addEventListener('click', () => window.ventasLogout());
    const posSearch = $('posSearch');
    if (posSearch) posSearch.addEventListener('input', () => window.ventasBuscarProductos());
    const btnConfirmarVenta = $('btnConfirmarVenta');
    if (btnConfirmarVenta) btnConfirmarVenta.addEventListener('click', () => window.ventasConfirmar());
    const btnLimpiarCarrito = $('btnLimpiarCarrito');
    if (btnLimpiarCarrito) btnLimpiarCarrito.addEventListener('click', () => window.ventasLimpiarCarrito());
    const btnNuevoProd = $('btnNuevoProd');
    if (btnNuevoProd) btnNuevoProd.addEventListener('click', () => window.ventasAbrirModalProducto());

    initAccionesVentas();
  }

  // C-02 / CSP: los HTML generados ya no usan onclick/onchange inline.
  // Un solo listener delegado atiende los botones con data-ventas-accion.
  function initAccionesVentas() {
    document.addEventListener('click', function (evento) {
      const objetivo = evento.target && evento.target.closest ? evento.target.closest('[data-ventas-accion]') : null;
      if (!objetivo) return;
      const accion = objetivo.getAttribute('data-ventas-accion');
      const id = objetivo.getAttribute('data-id');
      const num = objetivo.getAttribute('data-num') || '';
      const total = Number(objetivo.getAttribute('data-total'));

      if (accion === 'cerrar-modal') { cerrarModal(); return; }
      if (accion === 'add-to-cart') { window.ventasAddToCart(id); return; }
      if (accion === 'remove-from-cart') { window.ventasRemoveFromCart(Number(id)); return; }
      if (accion === 'realizar-venta') { window.ventasRealizarVenta(total); return; }
      if (accion === 'ver-detalle') { window.ventasVerDetalle(id); return; }
      if (accion === 'pdf-venta') { window.ventasPDFVenta(id); return; }
      if (accion === 'modal-aprobar') { window.ventasModalAprobar(id, num, total); return; }
      if (accion === 'modal-anular') { window.ventasModalAnular(id); return; }
      if (accion === 'modal-eliminar') { window.ventasModalEliminar(id, num); return; }
      if (accion === 'aprobar-lote') {
        const email = objetivo.getAttribute('data-email') || '';
        const ids = (objetivo.getAttribute('data-ids') || '').split(',').filter(Boolean).map(Number);
        window.ventasAprobarLote(email, ids, total);
        return;
      }
      if (accion === 'aprobar-uno') { window.ventasAprobarUno(id); return; }
      if (accion === 'confirmar-lote') {
        const ids = (objetivo.getAttribute('data-ids') || '').split(',').filter(Boolean).map(Number);
        window.ventasConfirmarLote(ids);
        return;
      }
      if (accion === 'confirmar-eliminar') { window.ventasConfirmarEliminar(id); return; }
      if (accion === 'confirmar-anular') { window.ventasConfirmarAnular(id); return; }
      if (accion === 'sumar-stock-modal' || accion === 'editar-producto') {
        const productos = state.inventario || [];
        const producto = productos.find(p => String(p.id) === String(id));
        if (!producto) return;
        if (accion === 'sumar-stock-modal') window.ventasSumarStockModal(producto);
        else window.ventasEditarProducto(producto);
        return;
      }
      if (accion === 'guardar-sumar-stock') {
        window.ventasGuardarSumarStock(id, Number(objetivo.getAttribute('data-stock')));
        return;
      }
      if (accion === 'guardar-producto') { window.ventasGuardarProducto(id || null); return; }
    });

    document.addEventListener('change', function (evento) {
      const objetivo = evento.target && evento.target.closest ? evento.target.closest('[data-ventas-cambio]') : null;
      if (!objetivo) return;
      if (objetivo.getAttribute('data-ventas-cambio') === 'cambiar-cant') {
        window.ventasCambiarCant(Number(objetivo.getAttribute('data-idx')), objetivo.value);
      }
    });
  }

  async function cargarProductosPOS() {
    try {
      const q = $('posSearch').value.trim();
      const params = new URLSearchParams(); params.set('soloActivos', '1');
      if (q) params.set('q', q);
      if (state.filtroCat) params.set('categoria', state.filtroCat);
      const rows = await api('/api/ventas/productos?' + params.toString());
      state.productos = rows;
      renderProductosPOS();
    } catch (e) { toast('Error cargando productos: ' + e.message, 'err'); }
  }

  function renderProductosPOS() {
    const cont = $('posProductsList');
    if (!state.productos.length) { cont.innerHTML = '<p style="color:#64748b;font-size:13px;">No hay productos que coincidan.</p>'; return; }
    cont.innerHTML = state.productos.map(p => {
      const stock = Number(p.stock || 0), min = Number(p.stock_minimo || 0);
      let tagClass = 'stock-ok', tagText = 'Stock: ' + stock;
      if (stock <= 0) { tagClass = 'stock-cero'; tagText = 'Sin stock'; }
      else if (stock <= min) { tagClass = 'stock-bajo'; tagText = 'Stock bajo: ' + stock; }
      return `
        <div class="prod-card" data-ventas-accion="add-to-cart" data-id="${escapeHtml(p.id)}">
          <div class="p-sku" style="font-size:13px;font-weight:800;color:#0f4c5c;letter-spacing:0.5px;">${escapeHtml(p.codigo_sku || '')}</div>
          <div class="p-nombre">${escapeHtml(p.nombre)}</div>
          <div class="p-meta">${escapeHtml(p.categoria || '')}${p.marca ? ' · ' + escapeHtml(p.marca) : ''}</div>
          <div class="p-precio">${fmtBs(p.precio_venta)}</div>
          <div><span class="stock-tag ${tagClass}">${tagText}</span></div>
        </div>`;
    }).join('');
  }

  function renderCart() {
    const tbody = $('cartBody');
    if (!state.cart.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;">Carrito vacío</td></tr>';
      $('cartTotal').textContent = fmtBs(0); return;
    }
    let total = 0;
    tbody.innerHTML = state.cart.map((it, idx) => {
      const sub = it.cantidad * it.precio_unitario; total += sub;
      return `<tr><td>${escapeHtml(it.nombre)}</td><td><input type="number" min="1" max="${it.stock_max}" value="${it.cantidad}" class="qty" data-ventas-cambio="cambiar-cant" data-idx="${idx}" /></td><td>${fmtBs(it.precio_unitario)}</td><td>${fmtBs(sub)}</td><td><button type="button" class="btn btn-rojo btn-sm" data-ventas-accion="remove-from-cart" data-id="${idx}">×</button></td></tr>`;
    }).join('');
    $('cartTotal').textContent = fmtBs(total);
  }

  window.ventasAddToCart = function (productoId) {
    const p = state.productos.find(x => String(x.id) === String(productoId));
    if (!p) return;
    if (Number(p.stock) <= 0) { toast('Sin stock para ' + p.nombre, 'err'); return; }
    const existing = state.cart.find(x => String(x.producto_id) === String(productoId));
    if (existing) {
      if (existing.cantidad + 1 > Number(p.stock)) { toast('No hay más stock disponible', 'err'); return; }
      existing.cantidad++;
    } else {
      state.cart.push({ producto_id: p.id, nombre: p.nombre, precio_unitario: Number(p.precio_venta), cantidad: 1, stock_max: Number(p.stock) });
    }
    renderCart();
  };
  window.ventasCambiarCant = function (idx, val) {
    const it = state.cart[idx]; if (!it) return;
    let c = parseInt(val, 10); if (!Number.isFinite(c) || c < 1) c = 1;
    if (c > it.stock_max) { toast('Máximo disponible: ' + it.stock_max, 'err'); c = it.stock_max; }
    it.cantidad = c; renderCart();
  };
  window.ventasRemoveFromCart = function (idx) { state.cart.splice(idx, 1); renderCart(); };
  window.ventasLimpiarCarrito = function () { state.cart = []; renderCart(); };

  window.ventasBuscarProductos = function () {
    clearTimeout(window._posSearchTimer);
    window._posSearchTimer = setTimeout(async () => {
      const q = $('posSearch').value.trim();
      if (q.length >= 2) {
        try {
          const exact = await api('/api/ventas/productos?soloActivos=1&sku=' + encodeURIComponent(q));
          if (exact && exact.length === 1) {
            const p = exact[0];
            if (Number(p.stock) > 0) {
              window.ventasAddToCart(p.id); $('posSearch').value = ''; cargarProductosPOS(); toast('Agregado: ' + p.nombre, 'ok'); return;
            } else { toast('Sin stock para ' + p.nombre, 'err'); return; }
          }
        } catch (e) {}
      }
      cargarProductosPOS();
    }, 250);
  };

  window.ventasConfirmar = function () {
    if (!state.cart.length) { toast('Agrega al menos un producto', 'err'); return; }
    const total = state.cart.reduce((s, it) => s + it.cantidad * it.precio_unitario, 0);
    abrirModal(`
      <h3><i class="fas fa-cash-register"></i> Confirmar Venta</h3>
      <div style="background:#ecfdf5;border:2px solid #10b981;border-radius:12px;padding:16px;text-align:center;margin-bottom:16px;">
        <div style="font-size:12px;color:#065f46;font-weight:600;">TOTAL A PAGAR</div>
        <div style="font-size:32px;font-weight:900;color:#059669;">${fmtBs(total)}</div>
      </div>
      <div class="form-group"><label>Pago recibido del cliente *</label><input type="number" id="pagoRecibido" step="0.01" min="0" placeholder="0.00" style="font-size:22px;font-weight:700;text-align:center;" autofocus /></div>
      <div id="cambioBox" style="padding:14px;border-radius:10px;text-align:center;font-size:15px;min-height:50px;background:#f1f5f9;color:#64748b;font-weight:600;">Ingresa el pago recibido</div>
      <div class="modal-actions" style="margin-top:16px;">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-primary" id="btnRealizarVenta" disabled data-ventas-accion="realizar-venta" data-total="${total.toFixed(2)}"><i class="fas fa-check-circle"></i> Realizar Venta</button>
      </div>
    `);
    const inp = $('pagoRecibido'), box = $('cambioBox'), btn = $('btnRealizarVenta');
    function updateCambio() {
      const pagado = parseFloat(inp.value);
      if (!Number.isFinite(pagado) || pagado <= 0) { box.innerHTML = 'Ingresa el pago recibido'; box.style.background = '#f1f5f9'; box.style.color = '#64748b'; btn.disabled = true; return; }
      const cambio = pagado - total;
      if (cambio < -0.005) { box.innerHTML = `<span style="color:#dc2626;">FALTAN ${fmtBs(Math.abs(cambio))}</span>`; box.style.background = '#fee2e2'; box.style.color = '#dc2626'; btn.disabled = true; }
      else { box.innerHTML = `<div style="font-size:12px;color:#065f46;font-weight:700;">CAMBIO A DEVOLVER</div><div style="font-size:26px;font-weight:900;color:#059669;">${fmtBs(cambio)}</div>`; box.style.background = '#d1fae5'; box.style.color = '#065f46'; btn.disabled = false; }
    }
    inp.addEventListener('input', updateCambio);
    setTimeout(() => inp.focus(), 100);
  };

  window.ventasRealizarVenta = async function (total) {
    const pago = parseFloat($('pagoRecibido').value);
    if (!Number.isFinite(pago) || pago <= 0) { toast('Ingresa el pago recibido', 'err'); return; }
    if (pago < total - 0.01) { toast('El pago no alcanza el total', 'err'); return; }
    const body = {
      cliente_nombre: $('posClienteNombre').value.trim(),
      cliente_ci: $('posClienteCi').value.trim() || null,
      cliente_telefono: $('posClienteTel').value.trim() || null,
      notas: $('posNotas').value.trim() || null,
      items: state.cart.map(it => ({ producto_id: it.producto_id, cantidad: it.cantidad, precio_unitario: it.precio_unitario })),
      pago_cliente: pago
    };
    try {
      $('btnRealizarVenta').disabled = true;
      const r = await api('/api/ventas/ventas', { method: 'POST', body: JSON.stringify(body) });
      abrirModal(`
        <h3><i class="fas fa-check-circle" style="color:#2a9d8f;"></i> Venta Registrada</h3>
        <p><strong>Número:</strong> ${escapeHtml(r.numero_venta)}</p>
        <p><strong>Cliente:</strong> ${escapeHtml(r.cliente_nombre)}</p>
        <p><strong>Total:</strong> ${fmtBs(r.total)}</p>
        <p><strong>Pagó con:</strong> ${fmtBs(r.pago_cliente)}</p>
        <div style="background:#ecfdf5;border:2px solid #10b981;border-radius:12px;padding:16px;text-align:center;margin:12px 0;">
          <div style="font-size:12px;color:#065f46;font-weight:700;">CAMBIO A DEVOLVER</div>
          <div style="font-size:36px;font-weight:900;color:#059669;">${fmtBs(r.cambio)}</div>
        </div>
        <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:10px;padding:10px;text-align:center;font-size:13px;color:#92400e;font-weight:600;margin-bottom:12px;">
          Estado: PENDIENTE DE RENDICIÓN · El dinero queda en tu poder hasta rendirlo al dueño/admin
        </div>
        <div class="modal-actions">
          <button class="btn btn-azul" data-ventas-accion="ver-detalle" data-id="${r.venta_id}">Ver detalle</button>
          <button class="btn btn-primary" data-ventas-accion="pdf-venta" data-id="${r.venta_id}"><i class="fas fa-file-pdf"></i> PDF</button>
          <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cerrar</button>
        </div>
      `);
      state.cart = []; renderCart();
      $('posClienteNombre').value = ''; $('posClienteCi').value = ''; $('posClienteTel').value = ''; $('posNotas').value = '';
      await cargarProductosPOS();
    } catch (e) {
      toast('Error: ' + e.message, 'err');
      const btn = $('btnRealizarVenta'); if (btn) btn.disabled = false;
    }
  };

  function abrirModal(html) {
    $('modalContent').innerHTML = html;
    $('modalBackdrop').classList.remove('hidden');
  }
  window.cerrarModal = function () {
    $('modalBackdrop').classList.add('hidden');
    $('modalContent').innerHTML = '';
    state.prodEditando = null; state.modoUpdate = false;
  };

  // ---------- Historial + Rendiciones ----------
  async function cargarHistorial() {
    try {
      const params = new URLSearchParams();
      const q = $('histQ').value.trim(); const est = $('histEstado').value;
      const d = $('histDesde').value; const h = $('histHasta').value;
      if (q) params.set('q', q);
      if (est) params.set('estado', est);
      if (d) params.set('desde', d);
      if (h) params.set('hasta', h);
      const rows = await api('/api/ventas/ventas?' + params.toString());
      state.ventasCache = rows;
      renderHistorial(rows);
      if (esAdmin()) renderRendiciones(rows);
    } catch (e) { toast('Error historial: ' + e.message, 'err'); }
  }

  function resumenProductos(items) {
    if (!Array.isArray(items) || !items.length) return '<span style="color:#94a3b8;">-</span>';
    const map = {};
    items.forEach(it => {
      const name = String(it.producto_nombre || '').trim();
      if (!name) return;
      const qty = Number(it.cantidad) || 1;
      map[name] = (map[name] || 0) + qty;
    });
    const rawParts = Object.keys(map).map(name => name + (map[name] > 1 ? ' (x' + map[name] + ')' : ''));
    if (!rawParts.length) return '<span style="color:#94a3b8;">-</span>';
    const max = 3;
    const display = rawParts.slice(0, max).map(p => escapeHtml(p)).join(', ');
    const extra = rawParts.length > max ? ' <small style="color:#64748b;">+' + (rawParts.length - max) + '</small>' : '';
    return '<span>' + display + extra + '</span>';
  }

  function renderHistorial(rows) {
    const tbody = $('histBody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;">Sin ventas</td></tr>'; return; }
    tbody.innerHTML = rows.map(v => {
      const admin = esAdmin();
      const superR = esSuper();
      const vendedor = admin ? (v.vendedor_email || '-') : (state.email || '-');
      return `
        <tr>
          <td data-label="N&deg; Venta"><strong>${escapeHtml(v.numero_venta)}</strong></td>
          <td data-label="Fecha">${fmtFecha(v.fecha)}</td>
          <td data-label="Cliente">${escapeHtml(v.cliente_nombre)}${v.cliente_ci ? ' <small style="color:#64748b;">(' + escapeHtml(v.cliente_ci) + ')</small>' : ''}</td>
          <td data-label="Vendedor">${escapeHtml(vendedor)}</td>
          <td data-label="Productos">${resumenProductos(v.items)}</td>
          <td data-label="Total">${fmtBs(v.total)}</td>
          <td data-label="Estado"><span class="estado-tag estado-${escapeHtml(v.estado || '')}">${escapeHtml(v.estado || '')}</span></td>
          <td data-label="Acciones">
            <button class="btn btn-azul btn-sm" data-ventas-accion="ver-detalle" data-id="${v.id}">Ver</button>
            ${v.estado === 'pendiente' && admin ? `<button class="btn btn-primary btn-sm" data-ventas-accion="modal-aprobar" data-id="${v.id}" data-num="${escapeHtml(v.numero_venta || '')}" data-total="${Number(v.total)}">Aprobar</button>` : ''}
            ${v.puede_anular ? `<button class="btn btn-rojo btn-sm" data-ventas-accion="modal-anular" data-id="${v.id}">Anular</button>` : ''}
            ${superR ? `<button class="btn btn-rojo btn-sm" style="background:#7f1d1d;" data-ventas-accion="modal-eliminar" data-id="${v.id}" data-num="${escapeHtml(v.numero_venta || '')}">Eliminar</button>` : ''}
            <button class="btn btn-azul btn-sm" data-ventas-accion="pdf-venta" data-id="${v.id}">PDF</button>
          </td>
        </tr>`;
    }).join('');
  }

  function renderRendiciones(rows) {
    const box = $('rendicionesBox'), list = $('rendicionesList');
    const pendientes = rows.filter(v => v.estado === 'pendiente');
    if (!pendientes.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');

    // Agrupar por vendedor (usuario_id)
    const grupos = {};
    pendientes.forEach(v => {
      const uid = v.usuario_id || 'sin_asignar';
      if (!grupos[uid]) grupos[uid] = { email: v.vendedor_email || '(sin email)', ids: [], total: 0, items: [] };
      grupos[uid].ids.push(v.id);
      grupos[uid].total += Number(v.total || 0);
      if (Array.isArray(v.items)) grupos[uid].items.push(...v.items);
    });

    list.innerHTML = Object.values(grupos).map(g => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px;background:#fef3c7;border-radius:10px;margin-bottom:8px;flex-wrap:wrap;gap:10px;">
        <div>
          <strong>Vendedor:</strong> ${escapeHtml(g.email)}<br>
          <div style="margin-top:4px;font-size:0.9em;color:#64748b;"><strong>Productos:</strong> ${resumenProductos(g.items)}</div>
          <strong>${g.ids.length} venta(s) pendiente(s)</strong> · Total a rendir: <strong style="color:#059669;">${fmtBs(g.total)}</strong>
        </div>
        <button class="btn btn-primary" data-ventas-accion="aprobar-lote" data-email="${escapeHtml(g.email || '')}" data-ids="${g.ids.join(',')}" data-total="${g.total}">
          <i class="fas fa-check-double"></i> Rendir todas de ${escapeHtml(g.email)}
        </button>
      </div>
    `).join('');
  }

  window.ventasModalAprobar = function (id, num, total) {
    abrirModal(`
      <h3>¿Confirmar rendición?</h3>
      <p>Venta <strong>${escapeHtml(num)}</strong> · Total <strong>${fmtBs(total)}</strong></p>
      <p style="color:#065f46;font-size:13px;">Al confirmar, se marca como PAGADA y queda registro de que vos la aprobaste.</p>
      <div class="modal-actions">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-primary" data-ventas-accion="aprobar-uno" data-id="${id}"><i class="fas fa-check"></i> Aprobar Rendición</button>
      </div>
    `);
  };
  window.ventasAprobarUno = async function (id) {
    try {
      await api(`/api/ventas/ventas/${id}/aprobar`, { method: 'POST' });
      toast('Rendición aprobada', 'ok');
      cerrarModal(); cargarHistorial();
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  window.ventasAprobarLote = function (email, ids, total) {
    abrirModal(`
      <h3>Rendir todas las de ${escapeHtml(email)}</h3>
      <p><strong>${ids.length} venta(s)</strong> · Total <strong style="color:#059669;">${fmtBs(total)}</strong></p>
      <p style="color:#065f46;font-size:13px;">Todas pasarán a PAGADA y se registrará que vos recibiste el dinero.</p>
      <div class="modal-actions">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-primary" data-ventas-accion="confirmar-lote" data-ids="${ids.join(',')}"><i class="fas fa-check-double"></i> Confirmar Rendición</button>
      </div>
    `);
  };
  window.ventasConfirmarLote = async function (ids) {
    try {
      const r = await api('/api/ventas/ventas/aprobar-lote', { method: 'POST', body: JSON.stringify({ venta_ids: ids }) });
      toast(`Rendición confirmada: ${r.aprobadas} venta(s), total ${fmtBs(r.total_rendido)}`, 'ok');
      cerrarModal(); cargarHistorial();
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  window.ventasModalEliminar = function (id, num) {
    abrirModal(`
      <h3 style="color:#991b1b;"><i class="fas fa-trash"></i> Eliminar Venta ${escapeHtml(num)}</h3>
      <p style="color:#991b1b;font-size:13px;">⚠️ Esta acción es IRREVERSIBLE. Se borrará la venta, sus items y se restaurará el stock.</p>
      <p>Para confirmar, escribí <strong>ELIMINAR</strong> en el campo:</p>
      <div class="form-group"><input type="text" id="confirmarEliminar" placeholder="ELIMINAR" autocomplete="off" /></div>
      <div class="modal-actions">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-rojo" data-ventas-accion="confirmar-eliminar" data-id="${id}">Eliminar</button>
      </div>
    `);
  };
  window.ventasConfirmarEliminar = async function (id) {
    const txt = $('confirmarEliminar').value.trim();
    if (txt !== 'ELIMINAR') { toast('Debés escribir ELIMINAR exactamente', 'err'); return; }
    try {
      await api(`/api/ventas/ventas/${id}`, { method: 'DELETE' });
      toast('Venta eliminada y stock restaurado', 'ok');
      cerrarModal(); cargarHistorial();
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  window.ventasVerDetalle = async function (id) {
    try {
      const v = await api('/api/ventas/ventas/' + id);
      const itemsHtml = (v.v_venta_items || []).map(it => `<tr><td>${escapeHtml(it.producto_nombre)}</td><td>${it.cantidad}</td><td>${fmtBs(it.precio_unitario)}</td><td>${fmtBs(it.subtotal)}</td></tr>`).join('');
      abrirModal(`
        <h3>Venta ${escapeHtml(v.numero_venta)}</h3>
        <p><strong>Cliente:</strong> ${escapeHtml(v.cliente_nombre)} ${v.cliente_ci ? '(' + escapeHtml(v.cliente_ci) + ')' : ''}</p>
        <p><strong>Fecha:</strong> ${fmtFecha(v.fecha)}</p>
        <p><strong>Estado:</strong> <span class="estado-tag estado-${escapeHtml(v.estado || '')}">${escapeHtml(v.estado || '')}</span></p>
        <p><strong>Pagó con:</strong> ${fmtBs(v.pago_recibido)} · <strong>Cambio:</strong> ${fmtBs(v.cambio)}</p>
        <div class="table-wrap" style="margin-top:10px;"><table class="data-table"><thead><tr><th>Producto</th><th>Cant</th><th>Precio</th><th>Subtotal</th></tr></thead><tbody>${itemsHtml}</tbody></table></div>
        <p style="margin-top:10px;"><strong>Total:</strong> ${fmtBs(v.total)}</p>
        ${v.motivo_anulacion ? `<p style="margin-top:8px;color:#991b1b;"><strong>Motivo anulación:</strong> ${escapeHtml(v.motivo_anulacion)}</p>` : ''}
        ${v.fecha_aprobacion ? `<p style="color:#065f46;font-size:13px;"><strong>Rendida:</strong> ${fmtFecha(v.fecha_aprobacion)}</p>` : ''}
        <div class="modal-actions"><button class="btn btn-primary" data-ventas-accion="pdf-venta" data-id="${v.id}">PDF</button><button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cerrar</button></div>
      `);
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  window.ventasModalAnular = function (id) {
    abrirModal(`
      <h3>Anular Venta</h3>
      <p style="color:#991b1b;font-size:13px;">Esto restaurará el stock de los productos.</p>
      <div class="form-group"><label>Motivo *</label><input type="text" id="anularMotivo" placeholder="Motivo de anulación" /></div>
      <div class="modal-actions">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-rojo" data-ventas-accion="confirmar-anular" data-id="${id}">Confirmar Anulación</button>
      </div>
    `);
  };
  window.ventasConfirmarAnular = async function (id) {
    const motivo = $('anularMotivo').value.trim();
    if (!motivo) { toast('Ingresa un motivo', 'err'); return; }
    try {
      await api(`/api/ventas/ventas/${id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) });
      toast('Venta anulada', 'ok');
      cerrarModal(); cargarHistorial(); cargarProductosPOS();
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  // ---------- Inventario ----------
  async function cargarInventario() {
    try {
      const q = $('invSearch').value.trim();
      const params = new URLSearchParams(); if (q) params.set('q', q);
      const rows = await api('/api/ventas/productos?' + params.toString());
      state.inventario = rows;
      const tbody = $('invBody');
      const superR = esSuper();
      if (!rows.length) { tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#64748b;">Sin productos</td></tr>'; return; }
      tbody.innerHTML = rows.map(p => `
        <tr>
          <td><strong>${escapeHtml(p.codigo_sku || '-')}</strong></td>
          <td>${escapeHtml(p.nombre)}</td>
          <td>${escapeHtml(p.categoria || '-')}</td>
          <td>${escapeHtml(p.marca || '-')}</td>
          <td>${fmtBs(p.precio_venta)}</td>
          <td>${escapeHtml(p.stock)}</td>
          <td>${escapeHtml(p.stock_minimo)}</td>
          <td>${p.activo ? 'Sí' : 'No'}</td>
          <td>${superR ? `
            <button class="btn btn-primary btn-sm" data-ventas-accion="sumar-stock-modal" data-id="${escapeHtml(p.id)}">+ Stock</button>
            <button class="btn btn-azul btn-sm" data-ventas-accion="editar-producto" data-id="${escapeHtml(p.id)}">Editar</button>` : '-'}</td>
        </tr>`).join('');
    } catch (e) { toast('Error inventario: ' + e.message, 'err'); }
  }
  window.ventasAbrirModalProducto = function () { abrirModalFormProducto(null); };
  window.ventasEditarProducto = function (p) { abrirModalFormProducto(p); };

  window.ventasSumarStockModal = function (p) {
    abrirModal(`
      <h3>Actualizar Stock</h3>
      <div class="prod-info" style="background:#f8fafc;border-radius:10px;padding:14px;margin-bottom:14px;">
        <div><strong>SKU:</strong> ${escapeHtml(p.codigo_sku || '-')}</div>
        <div><strong>Nombre:</strong> ${escapeHtml(p.nombre)}</div>
        <div><strong>Stock actual:</strong> ${p.stock}</div>
      </div>
      <div class="form-group"><label>Cantidad a sumar *</label><input type="number" id="sumarCantidad" min="1" value="1" autofocus /></div>
      <div id="stockPreview" style="background:#ecfdf5;border-radius:10px;padding:12px;text-align:center;font-weight:700;color:#065f46;">Stock nuevo será: ${Number(p.stock) + 1}</div>
      <div class="modal-actions">
        <button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button>
        <button class="btn btn-primary" data-ventas-accion="guardar-sumar-stock" data-id="${escapeHtml(p.id)}" data-stock="${Number(p.stock)}">Sumar Stock</button>
      </div>
    `);
    const inp = $('sumarCantidad'), prev = $('stockPreview');
    inp.addEventListener('input', () => {
      const n = parseInt(inp.value, 10);
      if (Number.isFinite(n) && n > 0) { prev.textContent = `Stock nuevo será: ${Number(p.stock) + n}`; prev.style.background = '#ecfdf5'; prev.style.color = '#065f46'; }
      else { prev.textContent = 'Ingresa un número mayor a 0'; prev.style.background = '#fee2e2'; prev.style.color = '#dc2626'; }
    });
  };
  window.ventasGuardarSumarStock = async function (id, stockActual) {
    const cant = parseInt($('sumarCantidad').value, 10);
    if (!Number.isFinite(cant) || cant <= 0) { toast('Cantidad inválida', 'err'); return; }
    try {
      await api(`/api/ventas/productos/${id}/sumar-stock`, { method: 'POST', body: JSON.stringify({ cantidad: cant }) });
      toast(`Stock actualizado: ${stockActual} → ${stockActual + cant}`, 'ok');
      cerrarModal(); cargarInventario(); cargarProductosPOS();
    } catch (e) { toast('Error: ' + e.message, 'err'); }
  };

  function abrirModalFormProducto(p) {
    const esEdit = !!p;
    abrirModal(`
      <h3>${esEdit ? 'Editar Producto' : 'Nuevo Producto'}</h3>
      <div class="form-group"><label>SKU / Código * (alfanumérico)</label><input id="mpSku" value="${p ? escapeHtml(p.codigo_sku || '') : ''}" placeholder="Ej: L926, SKU-001" autocomplete="off" autofocus /><small id="skuHint" style="font-size:11px;color:#64748b;"></small></div>
      <div id="formModeNuevo">
        <div class="form-group"><label>Nombre *</label><input id="mpNombre" value="${p ? escapeHtml(p.nombre) : ''}" /></div>
        <div class="form-row">
          <div class="form-group"><label>Marca</label><input id="mpMarca" value="${p ? escapeHtml(p.marca || '') : ''}" /></div>
          <div class="form-group"><label>Categoría *</label><select id="mpCat">${['REPUESTOS','LUBRICANTES','LLANTAS','ACCESORIOS','OTROS'].map(c => `<option value="${c}" ${p && p.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Precio Venta * (Bs.)</label><input type="number" id="mpPrecio" step="0.01" min="0.01" value="${p ? p.precio_venta : ''}" /></div>
          <div class="form-group"><label>Stock inicial *</label><input type="number" id="mpStock" min="0" value="${p ? p.stock : ''}" /></div>
          <div class="form-group"><label>Stock Mínimo *</label><input type="number" id="mpStockMin" min="0" value="${p ? p.stock_minimo : ''}" /></div>
        </div>
        <div class="form-group"><label>Descripción</label><textarea id="mpDesc" rows="2">${p ? escapeHtml(p.descripcion || '') : ''}</textarea></div>
      </div>
      <div id="formModeUpdate" class="hidden">
        <div class="prod-info" id="prodInfoBox" style="background:#f8fafc;border-radius:10px;padding:14px;margin-bottom:12px;"></div>
        <div class="form-group"><label>Cantidad a sumar al stock *</label><input type="number" id="mpSumarCantidad" min="1" value="1" /></div>
        <div id="stockPreview2" style="background:#ecfdf5;border-radius:10px;padding:12px;text-align:center;font-weight:700;color:#065f46;"></div>
      </div>
      <div class="modal-actions"><button class="btn btn-azul" data-ventas-accion="cerrar-modal">Cancelar</button><button class="btn btn-primary" id="btnGuardarProd" data-ventas-accion="guardar-producto" data-id="${esEdit ? escapeHtml(p.id) : ''}">Guardar</button></div>
    `);
    if (!esEdit) {
      const skuInp = $('mpSku'), hint = $('skuHint');
      skuInp.addEventListener('input', debounce(async () => {
        const sku = skuInp.value.trim(); if (!sku) { hint.textContent = ''; return; }
        try {
          const existing = await api('/api/ventas/productos?sku=' + encodeURIComponent(sku));
          if (existing && existing.length > 0) {
            hint.textContent = '⚠️ SKU existe → modo actualizar stock'; hint.style.color = '#d97706';
            cambiarModoActualizar(existing[0]);
          } else { hint.textContent = '✓ SKU disponible'; hint.style.color = '#059669'; cambiarModoNuevo(); }
        } catch (e) {}
      }, 450));
    }
  }

  function cambiarModoActualizar(prod) {
    state.modoUpdate = true; state.prodEditando = prod;
    $('formModeNuevo').classList.add('hidden'); $('formModeUpdate').classList.remove('hidden');
    $('prodInfoBox').innerHTML = `
      <div><strong>SKU:</strong> ${escapeHtml(prod.codigo_sku || '-')}</div>
      <div><strong>Nombre:</strong> ${escapeHtml(prod.nombre)}</div>
      <div style="margin-top:6px;font-size:18px;color:#059669;"><strong>Stock actual:</strong> ${prod.stock}</div>
    `;
    const inp = $('mpSumarCantidad'), prev = $('stockPreview2');
    function upd() {
      const n = parseInt(inp.value, 10);
      if (Number.isFinite(n) && n > 0) { prev.textContent = `Stock nuevo será: ${Number(prod.stock) + n}`; prev.style.background = '#ecfdf5'; prev.style.color = '#065f46'; }
      else { prev.textContent = 'Ingresa un número mayor a 0'; prev.style.background = '#fee2e2'; prev.style.color = '#dc2626'; }
    }
    inp.addEventListener('input', upd); upd();
  }
  function cambiarModoNuevo() {
    state.modoUpdate = false; state.prodEditando = null;
    $('formModeNuevo').classList.remove('hidden'); $('formModeUpdate').classList.add('hidden');
  }

  window.ventasGuardarProducto = async function (id) {
    if (!id && state.modoUpdate && state.prodEditando) {
      const cant = parseInt($('mpSumarCantidad').value, 10);
      if (!Number.isFinite(cant) || cant <= 0) { toast('Cantidad inválida', 'err'); return; }
      try {
        await api(`/api/ventas/productos/${state.prodEditando.id}/sumar-stock`, { method: 'POST', body: JSON.stringify({ cantidad: cant }) });
        toast(`Stock actualizado: +${cant}`, 'ok');
        cerrarModal(); cargarInventario(); cargarProductosPOS();
      } catch (e) { toast('Error: ' + e.message, 'err'); }
      return;
    }
    const sku = $('mpSku').value.trim(), nombre = $('mpNombre').value.trim();
    const precio = parseFloat($('mpPrecio').value), stock = parseInt($('mpStock').value, 10), stockMin = parseInt($('mpStockMin').value, 10);
    if (!sku) { toast('SKU es obligatorio', 'err'); return; }
    if (!nombre) { toast('Nombre es obligatorio', 'err'); return; }
    if (!Number.isFinite(precio) || precio <= 0) { toast('Precio debe ser mayor a 0', 'err'); return; }
    if (!Number.isFinite(stock) || stock < 0) { toast('Stock inválido', 'err'); return; }
    if (!Number.isFinite(stockMin) || stockMin < 0) { toast('Stock mínimo inválido', 'err'); return; }
    const payload = { nombre, codigo_sku: sku, marca: $('mpMarca').value.trim(), categoria: $('mpCat').value, precio_venta: precio, stock, stock_minimo: stockMin, descripcion: $('mpDesc').value.trim() };
    try {
      if (id) { await api('/api/ventas/productos/' + id, { method: 'PUT', body: JSON.stringify(payload) }); toast('Producto actualizado', 'ok'); }
      else { await api('/api/ventas/productos', { method: 'POST', body: JSON.stringify(payload) }); toast('Producto creado', 'ok'); }
      cerrarModal(); cargarInventario(); cargarProductosPOS();
    } catch (e) {
      if (e.status === 409 && e.body && e.body.existing_id) toast('⚠️ ' + e.message, 'err');
      else toast('Error: ' + e.message, 'err');
    }
  };

  // ---------- Reportes ----------
  async function cargarReportes() {
    try {
      const params = new URLSearchParams();
      const d = $('repDesde').value, h = $('repHasta').value;
      if (d) params.set('desde', d); if (h) params.set('hasta', h);
      const r = await api('/api/ventas/reportes/resumen?' + params.toString());
      $('repStats').innerHTML = `
        <div class="stat-card"><div class="s-label">Ventas válidas</div><div class="s-value">${r.totalVentas}</div></div>
        <div class="stat-card verde"><div class="s-label">Total Facturado</div><div class="s-value">${fmtBs(r.totalFacturado)}</div></div>
        <div class="stat-card verde"><div class="s-label">Total Rendido (pagadas)</div><div class="s-value">${fmtBs(r.totalRendido)}</div></div>
        <div class="stat-card rojo"><div class="s-label">Pendiente de Rendir</div><div class="s-value">${fmtBs(r.totalPendienteRendir)}</div></div>
        <div class="stat-card"><div class="s-label">Anuladas</div><div class="s-value">${r.totalAnuladas}</div></div>
      `;
      $('repStockBajo').innerHTML = (r.stockBajo || []).map(p => `<tr><td>${escapeHtml(p.codigo_sku || '-')}</td><td>${escapeHtml(p.nombre)}</td><td>${escapeHtml(p.categoria || '-')}</td><td><strong style="color:#991b1b;">${p.stock}</strong></td><td>${p.stock_minimo}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748b;">Sin alertas de stock</td></tr>';
      $('repTop').innerHTML = (r.topProductos || []).map(p => `<tr><td>${escapeHtml(p.producto_nombre)}</td><td>${p.cantidad}</td><td>${fmtBs(p.total)}</td></tr>`).join('') || '<tr><td colspan="3" style="text-align:center;color:#64748b;">Sin ventas en el rango</td></tr>';
    } catch (e) { toast('Error reportes: ' + e.message, 'err'); }
  }

  window.ventasPDFVenta = async function (id) {
    try {
      const v = await api('/api/ventas/ventas/' + id);
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a5' });
      const logo = await cargarLogoPDF();
      const AZUL = [15,76,92], VERDE = [15,118,110], ROJO = [220,38,38], TEXTO = [30,41,59];
      if (logo) { try { doc.addImage(logo, 'PNG', 10, 8, 22, 22); } catch (e) {} }
      doc.setTextColor(...AZUL); doc.setFontSize(12); doc.setFont('helvetica', 'bold');
      doc.text('INTEGRACIÓN TECNOLÓGICA', 36, 14);
      doc.setTextColor(...VERDE); doc.setFontSize(8); doc.text('MOTO-VENTAS · REPUESTOS Y LUBRICANTES', 36, 19);
      doc.setTextColor(...ROJO); doc.setFontSize(11); doc.text('COMPROBANTE DE VENTA', 36, 25);
      doc.setTextColor(...TEXTO); doc.setFontSize(9); doc.setFont('helvetica', 'normal');
      doc.text('N°: ' + v.numero_venta, 10, 38);
      doc.text('Fecha: ' + fmtFecha(v.fecha), 10, 43);
      doc.text('Cliente: ' + v.cliente_nombre + (v.cliente_ci ? ' (' + v.cliente_ci + ')' : ''), 10, 48);
      if (v.cliente_telefono) doc.text('Tel: ' + v.cliente_telefono, 10, 53);
      doc.text('Estado: ' + v.estado.toUpperCase(), 10, 58);
      const rows = (v.v_venta_items || []).map(it => [it.producto_nombre, it.cantidad, Number(it.precio_unitario).toFixed(2), Number(it.subtotal).toFixed(2)]);
      doc.autoTable({ startY: 63, head: [['Producto','Cant','P.Unit','Subtotal']], body: rows, styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: AZUL } });
      let y = doc.lastAutoTable.finalY + 8;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...VERDE);
      doc.text('TOTAL: Bs. ' + Number(v.total).toFixed(2), 10, y);
      if (v.estado === 'anulada') { doc.setTextColor(...ROJO); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); if (v.motivo_anulacion) doc.text('ANULADA: ' + v.motivo_anulacion, 10, y + 6); }
      doc.setTextColor(...VERDE); doc.setFontSize(8); doc.text('Gracias por su compra', 10, 200);
      doc.save(`Venta_${v.numero_venta}.pdf`);
    } catch (e) { toast('Error generando PDF: ' + e.message, 'err'); }
  };

  window.ventasLogout = async function () {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    localStorage.removeItem('supabaseAccessToken'); localStorage.removeItem('supabaseSession');
    localStorage.removeItem('userRole'); localStorage.removeItem('userEmail');
    window.location.href = '/login';
  };

  initControlesVentas();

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
          role = p.role; email = p.email || email;
          localStorage.setItem('userRole', role); localStorage.setItem('userEmail', email);
        }
      }
      if (!role || ALLOWED_ROLES.indexOf(role) === -1) {
        $('deniedRole').textContent = role || '?'; showView('deniedView'); return;
      }
      state.role = role; state.email = email;
      $('userEmail').textContent = email; $('userRole').textContent = role;

      const btnIr = $('btnIrCobranzas');
      if (btnIr) btnIr.style.display = (role === 'SUPER_USUARIO' || role === 'USUARIO') ? 'inline-block' : 'none';

      if (esSuper()) $('btnNuevoProd').classList.remove('hidden');

      initTabs();
      showView('appView');
      await cargarProductosPOS();
      await cargarHistorial();

      $('posCatFilters').addEventListener('click', (ev) => {
        const btn = ev.target.closest('.cat-btn'); if (!btn) return;
        document.querySelectorAll('#posCatFilters .cat-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active'); state.filtroCat = btn.getAttribute('data-cat') || '';
        cargarProductosPOS();
      });
    } catch (e) { console.error(e); toast('Error inicial: ' + e.message, 'err'); }
  })();
})();
