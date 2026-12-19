'use strict';

// M-03: el servidor no confía en el número de recibo ni en los datos del
// cliente enviados por el navegador. Usa la RPC simulada v_guardar_recibo.
// No hay red externa ni Supabase real.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cargarApp } = require('./helpers/app-dom-harness.cjs');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-recibos';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const TOKEN = 'token-usuario-de-prueba-recibos';
const USER_ID = '00000000-0000-4000-8000-0000000000e1';

let db;
let rpcCalls;

function producto(over = {}) {
  return Object.assign({
    id: 555001,
    ci: '1234567',
    cliente: 'CLIENTE PRUEBA RECIBO',
    direccion: 'DIRECCION REAL',
    equipo: 'EQUIPO REAL',
    marca_modelo: 'MARCA REAL',
    imei: 'IMEI-REAL',
    telefono: '71111111',
    activo: true
  }, over);
}

function resetDb() {
  db = {
    productos: [producto()],
    cobranzas: [{
      id: 1700000000001, num_recibo: '000155', ci: '9999999',
      cliente: 'ANTERIOR', cuota: '1', estado_cuota: 'CUOTA N° 1',
      fecha: '2026-12-19 13:53:03.801'
    }],
    profiles: [{ id: USER_ID, role: 'USUARIO', email: 'usuario@example.invalid' }]
  };
  rpcCalls = [];
}

function simularGuardarRecibo(p) {
  const prod = db.productos.find(x => String(x.id) === String(p.p_producto_id));
  if (!prod) return { data: null, error: { message: 'Crédito no encontrado', code: 'P0001' } };
  if (prod.activo !== true) return { data: null, error: { message: 'El crédito no está activo', code: 'P0001' } };
  if (String(prod.ci).trim() !== String(p.p_ci).trim()) {
    return { data: null, error: { message: 'El CI no corresponde al crédito seleccionado', code: 'P0001' } };
  }
  if (!(Number(p.p_cuota) > 0)) return { data: null, error: { message: 'Monto de pago inválido', code: 'P0001' } };
  if (!String(p.p_estado_cuota || '').trim()) {
    return { data: null, error: { message: 'Estado de cuota obligatorio', code: 'P0001' } };
  }
  const maxNum = Math.max(99, ...db.cobranzas.map(c => Number(c.num_recibo)).filter(Number.isFinite));
  const maxId = Math.max(0, ...db.cobranzas.map(c => Number(c.id)).filter(Number.isFinite));
  const nueva = {
    id: maxId + 1,
    num_recibo: String(maxNum + 1).padStart(6, '0'),
    ci: prod.ci,
    cliente: prod.cliente,
    direccion: prod.direccion,
    equipo: prod.equipo,
    marca_modelo: prod.marca_modelo,
    imei: prod.imei,
    telefono: prod.telefono,
    cuota: Number(p.p_cuota),
    mes: p.p_mes === null || p.p_mes === undefined ? null : String(p.p_mes).trim() || null,
    estado_cuota: String(p.p_estado_cuota).trim(),
    monto_literal: p.p_monto_literal ?? null,
    observaciones: p.p_observaciones ?? '',
    fecha: '2026-12-19 20:30:00.000'
  };
  db.cobranzas.push(nueva);
  return { data: { ...nueva }, error: null };
}

const fakeSupabase = {
  from(tabla) {
    let single = false;
    let filtros = [];
    const q = {
      select() { return q; },
      eq(columna, valor) { filtros.push([columna, valor]); return q; },
      async single() {
        single = true;
        const fila = (db[tabla] || []).find(f => filtros.every(([c, v]) => String(f[c]) === String(v)));
        return fila ? { data: { ...fila }, error: null } : { data: null, error: { message: 'sin fila' } };
      },
      then(resolve, reject) { return Promise.resolve({ data: [], error: null }).then(resolve, reject); }
    };
    return q;
  },
  async rpc(nombre, args) {
    rpcCalls.push({ nombre, args: { ...args } });
    if (nombre === 'v_guardar_recibo') return simularGuardarRecibo(args);
    return { data: null, error: { message: 'RPC simulada desconocida: ' + nombre, code: 'P0001' } };
  },
  auth: {
    async getUser(token) {
      if (token === TOKEN) {
        return { data: { user: { id: USER_ID, email: 'usuario@example.invalid' } }, error: null };
      }
      return { data: { user: null }, error: { message: 'no autorizado' } };
    }
  }
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    supabaseAdmin: fakeSupabase,
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_ANON_KEY: 'clave-solo-de-prueba'
  }
};

const app = require(serverPath);
let server;
let base;

before(async () => {
  resetDb();
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(metodo, ruta, cuerpo) {
  const r = await fetch(base + ruta, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  let datos = null;
  try { datos = await r.json(); } catch (_) {}
  return { status: r.status, datos };
}

function pago(over = {}) {
  return Object.assign({
    productoId: 555001,
    ci: '1234567',
    cuota: '150.50',
    mes: 'diciembre',
    estadoCuota: 'CUOTA N° 1',
    montoLiteral: 'CIENTO CINCUENTA CON 50/100',
    observaciones: 'prueba M03'
  }, over);
}

test('M-03: /guardar-recibo asigna número en la RPC e ignora datos de cliente/número del navegador', async () => {
  resetDb();
  const r = await api('POST', '/guardar-recibo', pago({
    num_recibo: '999999', cliente: 'CLIENTE FALSO', direccion: 'DIRECCION FALSA',
    equipo: 'EQUIPO FALSO', marcaModelo: 'MARCA FALSA', imei: 'IMEI-FALSO', telefono: '70000000'
  }));
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.recibo.num_recibo, '000156');
  assert.equal(r.datos.recibo.cliente, 'CLIENTE PRUEBA RECIBO');
  assert.equal(r.datos.recibo.direccion, 'DIRECCION REAL');
  assert.equal(r.datos.recibo.equipo, 'EQUIPO REAL');
  assert.equal(r.datos.recibo.imei, 'IMEI-REAL');
  assert.equal(r.datos.recibo.telefono, '71111111');
  assert.equal(Number(r.datos.recibo.cuota), 150.5);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_guardar_recibo');
  assert.equal(rpcCalls[0].args.p_producto_id, 555001);
  assert.equal(rpcCalls[0].args.p_ci, '1234567');
  assert.equal(rpcCalls[0].args.p_cuota, 150.5);
  assert.equal('p_num_recibo' in rpcCalls[0].args, false);
  assert.equal('p_cliente' in rpcCalls[0].args, false);
  assert.equal(db.cobranzas.at(-1).num_recibo, '000156');
});

test('M-03: monto no positivo o estado vacío se rechazan antes de llamar a la RPC', async () => {
  for (const cambio of [{ cuota: '0' }, { cuota: '-10' }, { cuota: 'abc' }, { estadoCuota: '   ' }]) {
    resetDb();
    const r = await api('POST', '/guardar-recibo', pago(cambio));
    assert.equal(r.status, 400, JSON.stringify(cambio) + ' -> ' + JSON.stringify(r.datos));
    assert.equal(rpcCalls.length, 0);
    assert.equal(db.cobranzas.length, 1, 'No debe insertarse un recibo inválido');
  }
});

test('M-03: la RPC rechaza producto inactivo, CI que no corresponde y producto inexistente', async () => {
  resetDb();
  db.productos[0].activo = false;
  let r = await api('POST', '/guardar-recibo', pago());
  assert.equal(r.status, 400);
  assert.match(r.datos.error, /no está activo/i);
  assert.equal(db.cobranzas.length, 1);

  resetDb();
  r = await api('POST', '/guardar-recibo', pago({ ci: '0000000' }));
  assert.equal(r.status, 400);
  assert.match(r.datos.error, /CI no corresponde/i);
  assert.equal(db.cobranzas.length, 1);

  resetDb();
  r = await api('POST', '/guardar-recibo', pago({ productoId: 555999 }));
  assert.equal(r.status, 404);
  assert.equal(db.cobranzas.length, 1);
});

test('M-03 UI: guardar recibo envía el productoId y no el número ni datos de cliente falseables', async () => {
  const ui = cargarApp();
  ui.ejecutar(`
    clienteCargadoCI = '1234567';
    productoSeleccionadoId = 555001;
    datosClienteActual = { montoTotal: 1000 };
    historialCompleto = [];
  `);
  ui.getElementById('c_nombre').value = 'CLIENTE DE PRUEBA';
  ui.getElementById('c_direccion').value = 'DIRECCION FALSA';
  ui.getElementById('c_equipo').value = 'EQUIPO FALSO';
  ui.getElementById('c_marca').value = 'MARCA FALSA';
  ui.getElementById('c_imei').value = 'IMEI-FALSO';
  ui.getElementById('recibo_num').value = '000999';
  ui.getElementById('c_cuota').value = '150.50';
  ui.getElementById('c_mes').value = 'diciembre';
  ui.getElementById('c_num_cuota').value = 'CUOTA N° 1';
  ui.getElementById('c_literal').value = 'CIENTO CINCUENTA CON 50/100';
  ui.getElementById('c_obs').value = 'prueba';

  let cuerpo = null;
  ui.setFetchHandler(async (url, options = {}) => {
    if (url === '/guardar-recibo') {
      cuerpo = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ mensaje: '✅ Pago registrado.' }) };
    }
    if (url === '/siguiente-recibo') return { ok: true, status: 200, json: async () => ({ siguiente: '000157' }) };
    return { ok: true, status: 200, json: async () => [] };
  });
  await ui.contexto.guardarRecibo();
  assert.ok(cuerpo, 'Debe haberse enviado el pago');
  assert.equal(cuerpo.productoId, 555001);
  assert.equal(cuerpo.ci, '1234567');
  assert.equal(cuerpo.cuota, '150.50');
  for (const campo of ['num_recibo', 'cliente', 'direccion', 'equipo', 'marcaModelo', 'imei']) {
    assert.equal(campo in cuerpo, false, 'El navegador no debe enviar ' + campo);
  }
});
