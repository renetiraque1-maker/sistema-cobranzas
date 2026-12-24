// server.js - v2.1
require('dotenv').config({ path: './.env' });

const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { createClient } = require('@supabase/supabase-js');
const { supabaseAdmin, SUPABASE_URL, SUPABASE_ANON_KEY } = require('./db');
const { firmaValidaRecibo, rutaVerificacionRecibo, idDesdeTokenRecibo } = require('./lib/verificacion');
const { validarPlanCredito, redondear2, mesesVencidosImpagos } = require('./lib/creditos');
const {
    interpretarUTC, normalizarUTC, fechaLocalISO
} = require('./lib/fechas');

// Alias para compatibilidad con rutas existentes
const supabase = supabaseAdmin;
const SITIO_PUBLICO = (process.env.PUBLIC_BASE_URL || 'https://sistema-cobranzas-gy7v.onrender.com').replace(/\/+$/, '');

const app = express();
// ────────────────────────────────────────────────────────
// MIDDLEWARE DE SEGURIDAD (Valida el token de Supabase)
// ────────────────────────────────────────────────────────
const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Acceso denegado. No hay token de sesión.' });
  }

  const token = authHeader.split(' ')[1];
  const { data: { user }, error } = await supabase.auth.getUser(token);

  if (error || !user) {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }

  req.user = user; // Guardamos el usuario para usarlo en las rutas si es necesario
  next();
};
// C-02: CSP estricta. No se permite script inline ni handlers on* inline;
// los scripts propios viven en /js y los CDN usados están en la lista blanca.
const supabaseHttpUrl = new URL(SUPABASE_URL);
const supabaseWsOrigin = supabaseHttpUrl.origin.replace(/^http/, 'ws');
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: false,
        directives: {
            defaultSrc: ["'self'"],
            baseUri: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            formAction: ["'self'"],
            scriptSrc: ["'self'", "https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net"],
            scriptSrcAttr: ["'none'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com"],
            fontSrc: ["'self'", "data:", "https://cdnjs.cloudflare.com"],
            imgSrc: ["'self'", "data:", "blob:", "https://ui-avatars.com"],
            connectSrc: ["'self'", supabaseHttpUrl.origin, supabaseWsOrigin, "https://cdnjs.cloudflare.com"],
            frameSrc: ["'self'", "blob:", "data:"],
            workerSrc: ["'self'", "blob:"],
            manifestSrc: ["'self'"]
        }
    }
}));
app.use(compression());
const PORT = process.env.PORT || 3000;

// ---------- SEGURIDAD BÁSICA ----------
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});
app.use(cors({
    origin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000',
    credentials: true
}));
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));
// Proteger TODAS las rutas de la API a partir de aquí
app.use('/api', requireAuth);

const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 300,
    standardHeaders: true, legacyHeaders: false,
    message: { error: 'Demasiadas solicitudes, intenta más tarde.' }
});
const adminLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, max: 30,
    standardHeaders: true, legacyHeaders: false,
    message: { error: 'Demasiadas operaciones administrativas.' }
});
app.use('/admin/', adminLimiter);
app.use(generalLimiter);

// --- Módulo Ventas (Opción B) ---
const createVentasRouter = require('./routes/ventas');
app.use('/api/ventas', createVentasRouter({ authenticate, authorize }));

// ---------- AUTH ----------
async function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Token no proporcionado' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
        if (error || !user) return res.status(401).json({ error: 'Token inválido' });

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles').select('role').eq('id', user.id).single();
        if (profileError || !profile) return res.status(403).json({ error: 'Usuario sin rol asignado' });

        req.supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false }
        });
        req.token = token;
        req.user = { ...user, role: profile.role };
        next();
    } catch (err) {
        console.error('Error verificando token:', err);
        res.status(500).json({ error: 'Error interno al verificar token' });
    }
}

function authorize(roles = []) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Acceso denegado' });
        }
        next();
    };
}

// ---------- FONDOS (fuente única: public.v_resumen_fondos) ----------
async function getResumenFondos() {
    const { data, error } = await supabase.rpc('v_resumen_fondos');
    if (error) throw error;
    if (!data) throw new Error('No se pudo calcular el resumen de fondos');
    return data;
}

// ---------- HELPERS DE MAPEO ----------
const mapearProducto = (p) => ({
    id: p.id, ci: p.ci, cliente: p.cliente, direccion: p.direccion,
    equipo: p.equipo,
        telefono: p.telefono, marcaModelo: p.marca_modelo, imei: p.imei,
    totalCuotas: p.total_cuotas, fechaInicio: p.fecha_inicio, fechaFin: p.fecha_fin,
    cuotaMonto: p.cuota_monto, cuotaInicial: p.cuota_inicial == null ? 0 : p.cuota_inicial,
    montoTotal: p.monto_total, activo: p.activo,
    precioCostoBruto: p.precio_costo_bruto, ganancia: p.ganancia,
    origenCapital: p.origen_capital, capitalUtilizado: p.capital_utilizado
});

const mapearCobranza = (c) => ({
    id: c.id, num_recibo: c.num_recibo, ci: c.ci, cliente: c.cliente,
    direccion: c.direccion, equipo: c.equipo, marcaModelo: c.marca_modelo,
    imei: c.imei, cuota: c.cuota, mes: c.mes, estadoCuota: c.estado_cuota,
    montoLiteral: c.monto_literal, observaciones: c.observaciones,
    fecha: normalizarUTC(c.fecha) || c.fecha,
    verificacion_path: rutaVerificacionRecibo(c.id)
    });

// C-02: todos los datos que llegan a una plantilla HTML deben escapar estos
// caracteres, tanto en texto como dentro de atributos entre comillas.
function escapeHtml(valor) {
    return String(valor == null ? '' : valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ---------- RUTAS PÚBLICAS ----------
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));

// ---------- RUTAS PROTEGIDAS ----------
app.get('/buscar-cliente', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { ci, nombre } = req.query;
    let query = supabase.from('productos').select('*').eq('activo', true);
    if (ci) {
        if (isNaN(ci.trim())) return res.status(400).json({ error: 'El CI debe ser numérico' });
        query = query.eq('ci', ci.trim());
    } else if (nombre) {
        query = query.ilike('cliente', `%${nombre.trim()}%`);
    } else return res.status(400).json({ error: 'Debe proporcionar ci o nombre' });
    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    if (!data || data.length === 0) return res.status(404).json({ error: 'Cliente no encontrado' });
    res.json(data.map(mapearProducto));
});

app.get('/cliente-productos/:ci', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('productos').select('*').eq('ci', req.params.ci.trim());
    if (error) return res.status(500).json({ error: error.message });
    res.json(data.map(mapearProducto));
});

app.get('/siguiente-recibo', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('cobranzas')
        .select('num_recibo').order('num_recibo', { ascending: false }).limit(1);
    if (error || !data || data.length === 0) return res.json({ siguiente: '000100' });
    const ultimo = parseInt(data[0].num_recibo, 10) || 100;
    res.json({ siguiente: String(ultimo + 1).padStart(6, '0') });
});

app.post('/guardar-recibo', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const p = req.body;
    const ci = String(p.ci ?? '').trim();
    if (!/^\d+$/.test(ci)) return res.status(400).json({ error: 'El CI debe ser numérico' });
    const productoId = Number(p.productoId);
    if (!Number.isInteger(productoId) || productoId <= 0) {
        return res.status(400).json({ error: 'Selecciona un crédito válido antes de registrar el pago.' });
    }
    const monto = Number(p.cuota);
    if (!Number.isFinite(monto) || monto <= 0) return res.status(400).json({ error: 'Monto de pago inválido' });
    if (!p.estadoCuota || !String(p.estadoCuota).trim()) {
        return res.status(400).json({ error: 'Estado de cuota obligatorio' });
    }

    // M-03: número, id, fecha y datos del cliente/producto se generan en la
    // base bajo bloqueo. El payload del navegador no decide ninguno de ellos.
    const { data, error } = await supabase.rpc('v_guardar_recibo', {
        p_producto_id: productoId,
        p_ci: ci,
        p_cuota: monto,
        p_mes: p.mes ?? null,
        p_estado_cuota: String(p.estadoCuota).trim(),
        p_monto_literal: p.montoLiteral ?? null,
        p_observaciones: p.observaciones ?? ''
    });
    if (error) {
        if (/Crédito no encontrado/i.test(error.message || '')) {
            return res.status(404).json({ error: 'No encontrado' });
        }
        if (error.code === 'P0001') return res.status(400).json({ error: error.message });
        if (error.code === '23505') {
            return res.status(409).json({ error: 'El número de recibo ya existe. Intenta registrar nuevamente.' });
        }
        console.error('Error guardando recibo:', error.message);
        return res.status(500).json({ error: 'Error al guardar el pago' });
    }
    if (!data || !data.num_recibo) return res.status(500).json({ error: 'Error al guardar el pago' });
    res.json({
        mensaje: `✅ Pago registrado exitosamente. Recibo N° ${data.num_recibo}.`,
        data: [data],
        recibo: data
    });
});

app.get('/historial/:ci', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('cobranzas').select('*')
        .eq('ci', req.params.ci.trim()).order('fecha', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data.map(mapearCobranza));
});

app.post('/agregar-cliente', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const p = req.body;
    if (isNaN(p.ci) || p.ci.trim() === '') return res.status(400).json({ error: 'CI inválido' });
    if (!p.precioCostoBruto || isNaN(p.precioCostoBruto) || parseFloat(p.precioCostoBruto) <= 0)
        return res.status(400).json({ error: 'Precio costo bruto debe ser > 0' });
    if (!['Capital Abonado','Reinversion'].includes(p.origenCapital))
        return res.status(400).json({ error: 'Origen de capital inválido' });
    const montoTotal = parseFloat(p.montoTotal) || 0;
    const costo = parseFloat(p.precioCostoBruto) || 0;
    if (montoTotal <= costo) return res.status(400).json({ error: 'Monto total debe ser mayor que costo' });
    const totalCuotas = Number(p.totalCuotas);
    const cuotaMonto = Number(p.cuotaMonto);
    const cuotaInicial = p.cuotaInicial === undefined || p.cuotaInicial === null || p.cuotaInicial === ''
        ? 0
        : Number(p.cuotaInicial);
    const errorPlan = validarPlanCredito({ montoTotal, cuotaInicial, cuotaMonto, totalCuotas });
    if (errorPlan) return res.status(400).json({ error: errorPlan });
    // A-02: disponibilidad, bloqueo y alta se hacen juntos dentro de la RPC.
    const { data, error } = await supabase.rpc('v_crear_cliente_con_capital', {
        p_ci: String(p.ci).trim(),
        p_cliente: p.cliente ?? null,
        p_direccion: p.direccion ?? null,
        p_equipo: p.equipo ?? null,
        p_telefono: p.telefono ?? null,
        p_marca_modelo: p.marcaModelo ?? null,
        p_imei: p.imei ?? null,
        p_total_cuotas: totalCuotas,
        p_fecha_inicio: p.fechaInicio || null,
        p_fecha_fin: p.fechaFin || null,
        p_cuota_monto: cuotaMonto,
        p_cuota_inicial: cuotaInicial,
        p_monto_total: montoTotal,
        p_precio_costo_bruto: costo,
        p_origen_capital: p.origenCapital
    });
    if (error) {
        if (error.code === 'P0001') return res.status(400).json({ error: error.message });
        console.error('Error creando cliente:', error.message);
        return res.status(500).json({ error: 'Error al registrar el cliente' });
    }
    if (!data) return res.status(500).json({ error: 'Error al registrar el cliente' });
    res.json({ mensaje: '✅ Registrado.', producto: mapearProducto(data) });
});

app.delete('/eliminar-cliente/:id', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { error } = await supabase.from('productos').update({ activo: false }).eq('id', parseInt(req.params.id));
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Inactivado.' });
});

app.put('/reactivar-cliente/:id', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { error } = await supabase.from('productos').update({ activo: true }).eq('id', parseInt(req.params.id));
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Reactivado.' });
});

app.get('/todas-cobranzas', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('cobranzas').select('*').order('fecha', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data.map(mapearCobranza));
});

app.get('/todos-clientes', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('productos').select('*').order('fecha_registro', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data.map(mapearProducto));
});

app.delete('/cobranza/:id', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const id = parseInt(req.params.id);
    const { data: c, error: e1 } = await supabase.from('cobranzas').select('fecha').eq('id', id).single();
    if (e1 || !c) return res.status(404).json({ error: 'No encontrada' });

    // Se compara el día local de La Paz de la base contra el día local actual.
    if (fechaLocalISO(c.fecha) !== fechaLocalISO(new Date())) {
        return res.status(403).json({ error: 'Solo del día actual' });
    }

    const { error } = await supabase.from('cobranzas').delete().eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: 'Eliminada' });
});

app.get('/deudores', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    // Deudores: solo créditos activos con cuotas vencidas al día de hoy (ventana
    // de pago 7-10 del contrato). No se lista el saldo de cuotas futuras.
    const hoy = fechaLocalISO(new Date());
    const { data: prods, error: e1 } = await supabase.from('productos').select('*').eq('activo', true);
    if (e1) return res.status(500).json({ error: e1.message });
    const { data: cobs, error: e2 } = await supabase.from('cobranzas').select('ci, cuota, mes, estado_cuota');
    if (e2) return res.status(500).json({ error: e2.message });
    const pagadoPorCi = new Map();
    for (const c of cobs) {
        const ci = String(c.ci ?? '').trim();
        if (!ci) continue;
        const registro = pagadoPorCi.get(ci) || { total: 0, regulares: [], iniciales: [] };
        const monto = parseFloat(c.cuota) || 0;
        registro.total += monto;
        const estado = String(c.estado_cuota || '').trim().toUpperCase();
        if (estado === 'CUOTA INICIAL') {
            registro.iniciales.push(c.mes);
        } else if (estado !== 'PAGO AL CONTADO') {
            registro.regulares.push({ mes: c.mes, monto });
        }
        pagadoPorCi.set(ci, registro);
    }
    const deudores = [];
    for (const p of prods) {
        const info = pagadoPorCi.get(String(p.ci ?? '').trim()) || { total: 0, regulares: [], iniciales: [] };
        const totalPagado = info.total;
        const mesesAdeudados = mesesVencidosImpagos({
            fechaInicio: p.fecha_inicio,
            totalCuotas: p.total_cuotas,
            cuotaMonto: p.cuota_monto,
            pagosRegulares: info.regulares,
            mesesIniciales: info.iniciales,
            hoy
        }) || [];
        if (mesesAdeudados.length === 0) continue;
        const deudaVencida = redondear2(mesesAdeudados.reduce((s, m) => s + m.montoPendiente, 0));
        const cuotaMonto = Number(p.cuota_monto) || 0;
        deudores.push({
            ...mapearProducto(p),
            cuotasVencidas: cuotaMonto > 0 ? Math.max(1, Math.ceil((deudaVencida - 0.009) / cuotaMonto)) : null,
            deudaVencida,
            mesesAdeudados,
            saldoPendiente: redondear2((parseFloat(p.monto_total) || 0) - totalPagado)
        });
    }
    res.json(deudores);
});

app.get('/perfil', authenticate, async (req, res) => {
    res.json({ role: req.user.role, email: req.user.email });
});

app.get('/resumen-financiero', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    try {
        const f = await getResumenFondos();
        res.json({
            capitalTotal: Number(f.capitalTotal) || 0,
            capitalDisponible: Number(f.capitalDisponible) || 0,
            gananciaTotal: Number(f.gananciaTotal) || 0,
            totalReinvertido: Number(f.totalReinvertido) || 0,
            gananciaDisponible: Number(f.gananciaDisponible) || 0,
            totalRetirado: Number(f.totalRetirado) || 0,
            cobradoTotal: Number(f.cobradoTotal) || 0,
            usadoAbonado: Number(f.usadoAbonado) || 0,
            usadoReinversion: Number(f.usadoReinversion) || 0,
            deficitAbonado: Number(f.deficitAbonado) || 0
        });
    } catch (e) { res.status(500).json({ error: 'Error resumen' }); }
});

app.post('/capital/aporte', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { inversionista, monto, fecha, observacion } = req.body;
    if (!inversionista || !monto || isNaN(monto) || parseFloat(monto) <= 0 || !fecha)
        return res.status(400).json({ error: 'Campos inválidos' });
    const nuevo = {
        inversionista: inversionista.trim(), monto: parseFloat(monto), fecha,
        observacion: observacion || '', created_at: new Date().toISOString()
    };
    const { data, error } = await supabase.from('capital_aportes').insert([nuevo]).select();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Aporte registrado.', aporte: data[0] });
});

app.get('/capital/aportes', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('capital_aportes').select('*').order('fecha', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.get('/retiros', authenticate, authorize(['SUPER_USUARIO','USUARIO']), async (req, res) => {
    const { data, error } = await supabase.from('retiros_ganancias').select('*').order('fecha', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.post('/retirar-ganancia', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { persona_recibe, monto, fecha, hora, observacion } = req.body;
    if (!persona_recibe || !monto || isNaN(monto) || parseFloat(monto) <= 0 || !fecha || !hora)
        return res.status(400).json({ error: 'Campos inválidos' });
    // A-02: el disponible se recalcula y el retiro se inserta en la misma
    // transacción que el bloqueo de capital y el resto de operaciones.
    const { data, error } = await supabase.rpc('v_retirar_ganancia', {
        p_persona_recibe: String(persona_recibe).trim(),
        p_monto: parseFloat(monto),
        p_fecha: fecha,
        p_hora: hora,
        p_observacion: observacion || ''
    });
    if (error) {
        if (error.code === 'P0001') return res.status(400).json({ error: error.message });
        console.error('Error registrando retiro:', error.message);
        return res.status(500).json({ error: 'Error al registrar el retiro' });
    }
    if (!data || !data.retiro) return res.status(500).json({ error: 'Error al registrar el retiro' });
    res.json({ mensaje: '✅ Retiro registrado.', retiro: data.retiro, saldoAntes: data.saldoAntes, saldoDespues: data.saldoDespues });
});

// ---------- ADMIN: CREAR USUARIO ----------
app.post('/admin/create-user', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { email, password, role } = req.body;
    if (!email || !password || !role) return res.status(400).json({ error: 'Faltan campos' });
    if (!['USUARIO','SUPER_USUARIO','VENTAS'].includes(role)) return res.status(400).json({ error: 'Rol invalido' });
    if (password.length < 8) return res.status(400).json({ error: 'Contrasena minimo 8 caracteres' });
    try {
        const { data: nu, error: ce } = await supabaseAdmin.auth.admin.createUser({
            email, password, email_confirm: true
        });
        if (ce) {
            if (ce.code === 'email_exists' || ce.code === 'user_already_exists' || /already been registered/i.test(ce.message || '')) {
                let userId = null;
                let page = 1, perPage = 100;
                while (true) {
                    const { data: list, error: le } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
                    if (le) return res.status(500).json({ error: le.message });
                    const found = list.users.find(u => u.email === email);
                    if (found) { userId = found.id; break; }
                    if (list.users.length < perPage) break;
                    page++;
                }
                if (!userId) return res.status(500).json({ error: 'Usuario existente no encontrado' });
                const { error: pe } = await supabaseAdmin
                    .from('profiles')
                    .upsert([{ id: userId, email, role }], { onConflict: 'id' });
                if (pe) return res.status(500).json({ error: pe.message });
                return res.json({ mensaje: 'Rol actualizado', user: { id: userId, email }, role });
            }
            return res.status(500).json({ error: ce.message });
        }
        const { error: pe } = await supabaseAdmin.from('profiles').insert([{ id: nu.user.id, email, role }]);
        if (pe) {
            await supabaseAdmin.auth.admin.deleteUser(nu.user.id);
            return res.status(500).json({ error: pe.message });
        }
        res.json({ mensaje: 'Usuario creado', user: nu.user, role });
    } catch (e) { res.status(500).json({ error: 'Error interno' }); }
});

// ---------- ACTUALIZAR CLIENTE ----------
app.put('/actualizar-cliente/:id', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const id = parseInt(req.params.id);
    const {
        precioCostoBruto, origenCapital, montoTotal, telefono,
        totalCuotas, cuotaMonto, cuotaInicial, fechaInicio, fechaFin
    } = req.body;
    if (precioCostoBruto !== undefined && (isNaN(precioCostoBruto) || parseFloat(precioCostoBruto) < 0))
        return res.status(400).json({ error: 'Costo inválido' });
    if (origenCapital && !['Capital Abonado','Reinversion'].includes(origenCapital))
        return res.status(400).json({ error: 'Origen inválido' });
    if (montoTotal !== undefined && (isNaN(montoTotal) || parseFloat(montoTotal) <= 0))
        return res.status(400).json({ error: 'Monto inválido' });
    const { data: actual, error: fe } = await supabase.from('productos').select('*').eq('id', id).single();
    if (fe || !actual) return res.status(404).json({ error: 'No encontrado' });
    const cA = parseFloat(actual.precio_costo_bruto) || 0;
    const mA = parseFloat(actual.monto_total) || 0;
    const oA = actual.origen_capital;
    const nC = precioCostoBruto !== undefined ? parseFloat(precioCostoBruto) : cA;
    const nM = montoTotal !== undefined ? parseFloat(montoTotal) : mA;
    const nO = origenCapital || oA;
    const nG = nM - nC;
    if (nG < 0) return res.status(400).json({ error: 'Monto debe ser mayor a costo' });
    const nTotalCuotas = totalCuotas !== undefined ? Number(totalCuotas) : Number(actual.total_cuotas);
    const nCuotaMonto = cuotaMonto !== undefined ? Number(cuotaMonto) : Number(actual.cuota_monto);
    const nCuotaInicial = cuotaInicial !== undefined ? Number(cuotaInicial ?? 0) : Number(actual.cuota_inicial || 0);
    const nFechaInicio = fechaInicio !== undefined ? fechaInicio : actual.fecha_inicio;
    const nFechaFin = fechaFin !== undefined ? fechaFin : actual.fecha_fin;
    const errorPlan = validarPlanCredito({
        montoTotal: nM, cuotaInicial: nCuotaInicial, cuotaMonto: nCuotaMonto, totalCuotas: nTotalCuotas
    });
    if (errorPlan) return res.status(400).json({ error: errorPlan });
    const nTel = telefono !== undefined ? String(telefono).trim() : (actual.telefono || '');
    // A-02: la disponibilidad de capital, su bloqueo y la actualización se
    // hacen juntos dentro de la RPC. Si cambia el origen, la función exige
    // respaldo por el costo completo; si no cambia, solo por el aumento.
    const { data, error } = await supabase.rpc('v_actualizar_cliente', {
        p_id: id,
        p_precio_costo_bruto: nC,
        p_monto_total: nM,
        p_origen_capital: nO,
        p_telefono: nTel,
        p_total_cuotas: nTotalCuotas,
        p_cuota_monto: nCuotaMonto,
        p_cuota_inicial: nCuotaInicial,
        p_fecha_inicio: nFechaInicio,
        p_fecha_fin: nFechaFin
    });
    if (error) {
        if (/Cliente no encontrado/i.test(error.message || '')) {
            return res.status(404).json({ error: 'No encontrado' });
        }
        if (error.code === 'P0001') return res.status(400).json({ error: error.message });
        console.error('Error actualizando cliente:', error.message);
        return res.status(500).json({ error: 'Error al actualizar el cliente' });
    }
    if (!data) return res.status(500).json({ error: 'Error al actualizar el cliente' });
    res.json({ mensaje: '✅ Actualizado.', producto: mapearProducto(data) });
});


// ---------- CATÁLOGO DE MODELOS ----------
app.post('/catalogo/agregar', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { nombre_modelo, equipo, especificaciones, accesorios } = req.body;
    if (!nombre_modelo || !especificaciones) {
        return res.status(400).json({ error: 'Faltan campos obligatorios' });
    }
    const nuevo = {
        nombre_modelo: nombre_modelo.toUpperCase().trim(),
        equipo: equipo || 'Tablet',
        especificaciones: especificaciones.trim(),
        accesorios: accesorios ? accesorios.trim() : ''
    };
    const { data, error } = await supabase.from('catalogo_modelos').insert([nuevo]).select();
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Modelo agregado al catálogo', data });
});

app.get('/catalogo/listar', authenticate, async (req, res) => {
    const { data, error } = await supabase.from('catalogo_modelos').select('*').order('nombre_modelo');
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});


app.put('/catalogo/editar/:id', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { nombre_modelo, equipo, especificaciones, accesorios } = req.body;
    const { error } = await supabase.from('catalogo_modelos')
        .update({ nombre_modelo: nombre_modelo.toUpperCase().trim(), equipo, especificaciones, accesorios })
        .eq('id', req.params.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Modelo actualizado' });
});

app.delete('/catalogo/eliminar/:id', authenticate, authorize(['SUPER_USUARIO']), async (req, res) => {
    const { error } = await supabase.from('catalogo_modelos').delete().eq('id', req.params.id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ mensaje: '✅ Modelo eliminado' });
});


// Ruta pública para verificar recibos (QR firmado, datos minimizados)
const verificacionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.VERIFICACION_MAX_INTENTOS) || 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'Demasiadas consultas de verificación. Intenta nuevamente más tarde.'
});

function paginaVerificacionInvalida() {
    return `<!DOCTYPE html>
    <html lang="es">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Verificación no disponible</title>
        <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; background: #f0f8f8; margin: 0; padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
            .card { background: white; border-radius: 15px; padding: 30px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); max-width: 400px; text-align: center; border-top: 6px solid #0F766E; }
            .icon { font-size: 50px; margin-bottom: 10px; }
            h1 { color: #0F766E; font-size: 22px; margin-bottom: 5px; }
            p { color: #64748B; font-size: 14px; line-height: 1.5; }
        </style>
    </head>
    <body>
        <div class="card">
            <div class="icon">🔒</div>
            <h1>Verificación no disponible</h1>
            <p>El enlace no es válido o el comprobante no está disponible. Solicita un comprobante actualizado.</p>
        </div>
    </body>
    </html>`;
}

async function responderVerificacionRecibo(res, id) {
    // Solo un enlace firmado llega hasta aquí. Mostramos la constancia completa.
    const { data, error } = await supabase.from('cobranzas')
        .select('id, num_recibo, cliente, ci, cuota, estado_cuota, fecha').eq('id', id).single();
    if (error || !data) return res.status(404).send(paginaVerificacionInvalida());

    const fecha = interpretarUTC(data.fecha);
    const fechaLocal = !fecha
        ? '—'
        : fecha.toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
    const titulo = 'Pago verificado | Recibo N° ' + data.num_recibo;
    const descripcion = 'Integración Tecnológica · Consulta la constancia digital de tu pago.';
    const urlPagina = SITIO_PUBLICO + rutaVerificacionRecibo(id);
    const urlImagen = SITIO_PUBLICO + '/og-pago-verificado.png?v=1';

    res.send(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>${escapeHtml(titulo)}</title>
            <meta name="description" content="${escapeHtml(descripcion)}">
            <meta name="theme-color" content="#0F766E">
            <link rel="canonical" href="${escapeHtml(urlPagina)}">
            <meta property="og:type" content="website">
            <meta property="og:locale" content="es_BO">
            <meta property="og:site_name" content="Integración Tecnológica">
            <meta property="og:title" content="${escapeHtml(titulo)}">
            <meta property="og:description" content="${escapeHtml(descripcion)}">
            <meta property="og:url" content="${escapeHtml(urlPagina)}">
            <meta property="og:image" content="${escapeHtml(urlImagen)}">
            <meta property="og:image:width" content="1200">
            <meta property="og:image:height" content="630">
            <meta property="og:image:alt" content="Pago Verificado · Integración Tecnológica">
            <meta name="twitter:card" content="summary_large_image">
            <meta name="twitter:title" content="${escapeHtml(titulo)}">
            <meta name="twitter:description" content="${escapeHtml(descripcion)}">
            <meta name="twitter:image" content="${escapeHtml(urlImagen)}">
            <style>
                body { font-family: 'Segoe UI', Arial, sans-serif; background: #f0f8f8; margin: 0; padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
                .card { background: white; border-radius: 15px; padding: 30px; box-shadow: 0 10px 25px rgba(0,0,0,0.1); max-width: 400px; text-align: center; border-top: 6px solid #0F766E; }
                .icon { font-size: 50px; margin-bottom: 10px; }
                h1 { color: #0F766E; font-size: 22px; margin-bottom: 5px; }
                .subtitle { color: #64748B; font-size: 14px; margin-bottom: 25px; }
                .data-row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #E2E8F0; font-size: 14px; }
                .data-row:last-child { border-bottom: none; }
                .label { font-weight: bold; color: #0F4C5C; }
                .value { color: #334155; }
                .footer { margin-top: 30px; font-size: 11px; color: #94A3B8; }
            </style>
        </head>
        <body>
            <div class="card">
                <div class="icon">✅</div>
                <h1>Pago Verificado</h1>
                <div class="subtitle">Integración Tecnológica</div>

                <div class="data-row"><span class="label">Recibo N°:</span> <span class="value">${escapeHtml(data.num_recibo)}</span></div>
                <div class="data-row"><span class="label">Cliente:</span> <span class="value">${escapeHtml(data.cliente)}</span></div>
                <div class="data-row"><span class="label">C.I.:</span> <span class="value">${escapeHtml(data.ci)}</span></div>
                <div class="data-row"><span class="label">Monto:</span> <span class="value" style="font-weight:bold; color:#0F766E;">${escapeHtml(data.cuota)} Bs.</span></div>
                <div class="data-row"><span class="label">Estado:</span> <span class="value">${escapeHtml(data.estado_cuota)}</span></div>
                <div class="data-row"><span class="label">Fecha:</span> <span class="value">${escapeHtml(fechaLocal)}</span></div>

                <div class="footer">Este comprobante es válido como constancia de pago.</div>
            </div>
        </body>
        </html>
    `);
}

// Enlace corto nuevo: /r/<id-base36>.<firma-128bits>
app.get('/r/:token', verificacionLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const id = idDesdeTokenRecibo(req.params.token);
        if (!id) return res.status(404).send(paginaVerificacionInvalida());
        await responderVerificacionRecibo(res, id);
    } catch (err) {
        console.error('Error al verificar el recibo');
        if (!res.headersSent) res.status(500).send('<h1>Error al verificar el recibo</h1>');
    }
});

// Compatibilidad con los QR impresos antes del enlace corto.
app.get('/verificar/:id', verificacionLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const idTexto = String(req.params.id || '');
        if (!/^[1-9]\d{0,15}$/.test(idTexto) || !firmaValidaRecibo(idTexto, req.query.firma)) {
            return res.status(404).send(paginaVerificacionInvalida());
        }
        const id = Number(idTexto);
        if (!Number.isSafeInteger(id)) return res.status(404).send(paginaVerificacionInvalida());
        await responderVerificacionRecibo(res, id);
    } catch (err) {
        console.error('Error al verificar el recibo');
        if (!res.headersSent) res.status(500).send('<h1>Error al verificar el recibo</h1>');
    }
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`🚀 Servidor en http://localhost:${PORT}`);
        console.log(`   Entorno: ${process.env.NODE_ENV || 'development'}`);
    });
}

module.exports = app;
