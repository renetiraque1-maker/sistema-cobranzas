'use strict';

// Pruebas de M-02: router real de Ventas con Supabase SIMULADO.
// No se conecta a Supabase ni escribe datos: solo observa el HTTP que devuelve
// el handler y qué llamadas haría a la base.
//
// Uso: node --test tests/m02-anulaciones.test.cjs

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const routerPath = require.resolve(path.join(root, 'routes', 'ventas.js'));

const SELLER_ID = '00000000-0000-4000-8000-0000000000a1';
const SUPER_ID = '00000000-0000-4000-8000-0000000000a2';
const USUARIO_ID = '00000000-0000-4000-8000-0000000000a3';

let currentUser = { id: SELLER_ID, role: 'VENTAS', email: 'vendedor@example.invalid' };
let ventaConsultada = null;
const rpcCalls = [];

const fakeSupabaseAdmin = {
  from(tabla) {
    const q = {
      tabla,
      select() { return q; },
      eq() { return q; },
      async maybeSingle() {
        return { data: ventaConsultada ? { ...ventaConsultada } : null, error: null };
      }
    };
    return q;
  },
  async rpc(nombre, args) {
    rpcCalls.push({ nombre, args: { ...args } });
    return { data: { ok: true, venta_id: args.p_venta_id, estado: 'anulada' }, error: null };
  }
};

// Mismo mecanismo que correcciones/C-01/pruebas-router.cjs: reemplaza db.js
// en la caché de require ANTES de cargar el router.
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { supabaseAdmin: fakeSupabaseAdmin }
};

const createVentasRouter = require(routerPath);
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { ...currentUser };
  next();
});
app.use('/api/ventas', createVentasRouter({
  authenticate: (_req, _res, next) => next(),
  authorize: (roles) => (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'Acceso denegado' })
}));

let server;
let baseUrl;

before(async () => {
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/ventas/ventas/501/anular';
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function venta(overrides) {
  return Object.assign({
    id: 501,
    numero_venta: 'V-000501',
    estado: 'pendiente',
    fecha: new Date(Date.now() - 5 * 60000).toISOString(),
    usuario_id: SELLER_ID
  }, overrides);
}

async function anular(usuario, datosVenta) {
  currentUser = usuario;
  ventaConsultada = datosVenta;
  rpcCalls.length = 0;
  const r = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo: 'Prueba M-02 sin datos reales' })
  });
  return { status: r.status, body: await r.json() };
}

const usuario = { id: USUARIO_ID, role: 'USUARIO', email: 'usuario@example.invalid' };
const vendedor = { id: SELLER_ID, role: 'VENTAS', email: 'vendedor@example.invalid' };
const superUsuario = { id: SUPER_ID, role: 'SUPER_USUARIO', email: 'super@example.invalid' };
const otroVendedor = { id: '00000000-0000-4000-8000-0000000000a9', role: 'VENTAS', email: 'otro@example.invalid' };

test('M-02: rol USUARIO recibe 403 con mensaje de permiso, no 500, y no llama a la RPC', async () => {
  const r = await anular(usuario, venta());
  assert.equal(r.status, 403);
  assert.match(r.body.error, /USUARIO no puede anular/i);
  assert.equal(rpcCalls.length, 0, 'No debe intentar anular en la base');
});

test('M-02: VENTAS fuera de la ventana de 60 minutos recibe 403 y no llama a la RPC', async () => {
  const r = await anular(vendedor, venta({ fecha: new Date(Date.now() - 61 * 60000).toISOString() }));
  assert.equal(r.status, 403);
  assert.match(r.body.error, /primeros 60 minutos/i);
  assert.equal(rpcCalls.length, 0, 'No debe intentar anular en la base');
});

test('M-02: VENTAS no anula una venta pagada aunque esté dentro de la ventana', async () => {
  const r = await anular(vendedor, venta({ estado: 'pagada' }));
  assert.equal(r.status, 403);
  assert.match(r.body.error, /estado pendiente/i);
  assert.equal(rpcCalls.length, 0);
});

test('M-02: VENTAS no anula una venta ya anulada', async () => {
  const r = await anular(vendedor, venta({ estado: 'anulada' }));
  assert.equal(r.status, 403);
  assert.equal(rpcCalls.length, 0);
});

test('M-02: VENTAS no anula una venta de otro vendedor', async () => {
  const r = await anular(otroVendedor, venta());
  assert.equal(r.status, 403);
  assert.match(r.body.error, /otros vendedores/i);
  assert.equal(rpcCalls.length, 0);
});

test('M-02: VENTAS sí anula su propia venta pendiente dentro de los 60 minutos', async () => {
  const r = await anular(vendedor, venta());
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_anular_venta');
  assert.equal(rpcCalls[0].args.p_venta_id, 501);
  assert.equal(rpcCalls[0].args.p_motivo, 'Prueba M-02 sin datos reales');
  assert.equal(rpcCalls[0].args.p_usuario_id, SELLER_ID);
});

test('M-02: SUPER_USUARIO puede anular una venta antigua o ya pagada', async () => {
  for (const datos of [
    venta({ fecha: new Date(Date.now() - 24 * 60 * 60000).toISOString() }),
    venta({ estado: 'pagada' })
  ]) {
    const r = await anular(superUsuario, datos);
    assert.equal(r.status, 200);
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].nombre, 'v_anular_venta');
    assert.equal(rpcCalls[0].args.p_usuario_id, SUPER_ID);
  }
});

test('M-02: venta inexistente devuelve 404 sin llamar a la RPC', async () => {
  const r = await anular(superUsuario, null);
  assert.equal(r.status, 404);
  assert.equal(rpcCalls.length, 0);
});
