'use strict';

// Pruebas de comportamiento del handler HTTP con Supabase SIMULADO.
// No se conecta a Supabase ni modifica producción.
// Uso: node pruebas-router.cjs <projectRoot>

const path = require('path');
const assert = require('assert/strict');
const express = require('express');

const projectRoot = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const dbPath = require.resolve(path.join(projectRoot, 'db.js'));
const rutaVentas = require.resolve(path.join(projectRoot, 'routes', 'ventas.js'));

const rpcCalls = [];
const fromCalls = [];
let rpcReply = null;

function fakeQuery() {
  const q = {
    select() { return q; },
    eq() { return q; },
    ilike() { return q; },
    order() { return q; },
    limit() { return q; },
    update() { return q; },
    insert() { return q; },
    then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); }
  };
  return q;
}

const fakeSupabaseAdmin = {
  async rpc(name, args) {
    rpcCalls.push({ name, args });
    if (typeof rpcReply === 'function') return rpcReply(name, args);
    return rpcReply;
  },
  from(table) {
    fromCalls.push(table);
    return fakeQuery();
  }
};

// Reemplaza db.js en require.cache antes de cargar el router.
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { supabaseAdmin: fakeSupabaseAdmin }
};

const createVentasRouter = require(rutaVentas);
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: '00000000-0000-4000-8000-000000000001', role: 'VENTAS', email: 'prueba@example.invalid' };
  next();
});
app.use('/api/ventas', createVentasRouter({
  authenticate: (_req, _res, next) => next(),
  authorize: (roles) => (req, res, next) => roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'Acceso denegado' })
}));

const baseBody = {
  cliente_nombre: 'Cliente Prueba C-01',
  cliente_ci: '0',
  cliente_telefono: null,
  notas: null,
  pago_cliente: 120
};

const respuestaOk = {
  data: {
    venta_id: 501,
    numero_venta: 'V-000501',
    total: 100,
    pago_recibido: 120,
    cambio: 20,
    estado: 'pendiente'
  },
  error: null
};

function reset(respuesta) {
  rpcCalls.length = 0;
  fromCalls.length = 0;
  rpcReply = respuesta;
}

let pasaron = 0;
async function test(nombre, fn) {
  try {
    await fn();
    pasaron += 1;
    process.stdout.write('  OK  ' + nombre + '\n');
  } catch (e) {
    process.stderr.write('  FALLO ' + nombre + ': ' + e.message + '\n');
    throw e;
  }
}

async function main() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/ventas/ventas';
  async function post(body) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: r.status, body: await r.json() };
  }

  try {
    await test('ignora el precio del cliente y usa la RPC segura', async () => {
      reset(respuestaOk);
      const r = await post({
        ...baseBody,
        items: [{ producto_id: 5, cantidad: 2, precio_unitario: 0.01 }],
        pago_cliente: 120
      });
      assert.equal(r.status, 201);
      assert.equal(r.body.total, 100);
      assert.equal(r.body.pago_cliente, 120);
      assert.equal(r.body.cambio, 20);
      assert.equal(rpcCalls.length, 1);
      assert.equal(rpcCalls[0].name, 'v_crear_venta_con_pago');
      assert.deepEqual(rpcCalls[0].args.p_items, [{ producto_id: 5, cantidad: 2 }]);
      assert.equal(Object.prototype.hasOwnProperty.call(rpcCalls[0].args.p_items[0], 'precio_unitario'), false);
      assert.equal(rpcCalls[0].args.p_pago_recibido, 120);
      assert.equal(rpcCalls[0].args.p_usuario_id, '00000000-0000-4000-8000-000000000001');
      assert.equal(fromCalls.length, 0, 'No debe hacer una segunda escritura en v_ventas');
    });

    await test('ordena los ítems por producto y sigue ignorando el precio', async () => {
      reset(respuestaOk);
      const r = await post({
        ...baseBody,
        items: [
          { producto_id: 9, cantidad: 1, precio_unitario: 99999 },
          { producto_id: 2, cantidad: 1, precio_unitario: 0 }
        ]
      });
      assert.equal(r.status, 201);
      assert.deepEqual(rpcCalls[0].args.p_items, [
        { producto_id: 2, cantidad: 1 },
        { producto_id: 9, cantidad: 1 }
      ]);
    });

    await test('si no se envía pago, la RPC recibe NULL para cobrar el total exacto', async () => {
      reset({
        data: { venta_id: 502, numero_venta: 'V-000502', total: 100, pago_recibido: 100, cambio: 0, estado: 'pendiente' },
        error: null
      });
      const sinPago = { ...baseBody, items: [{ producto_id: 5, cantidad: 2, precio_unitario: 999 }] };
      delete sinPago.pago_cliente;
      const r = await post(sinPago);
      assert.equal(r.status, 201);
      assert.equal(rpcCalls.length, 1);
      assert.equal(rpcCalls[0].args.p_pago_recibido, null);
      assert.equal(r.body.cambio, 0);
    });

    await test('rechaza cantidades fraccionarias, cero o IDs inválidos antes de la RPC', async () => {
      reset(respuestaOk);
      const invalidos = [
        { producto_id: 5, cantidad: 0 },
        { producto_id: 5, cantidad: 1.5 },
        { producto_id: 5, cantidad: -2 },
        { producto_id: -1, cantidad: 1 },
        { producto_id: 'abc', cantidad: 1 }
      ];
      for (const item of invalidos) {
        const r = await post({ ...baseBody, items: [item] });
        assert.equal(r.status, 400);
      }
      assert.equal(rpcCalls.length, 0);
    });

    await test('rechaza pago cero o negativo antes de la RPC', async () => {
      reset(respuestaOk);
      for (const pago of [0, -5, 'abc']) {
        const r = await post({ ...baseBody, items: [{ producto_id: 5, cantidad: 1 }], pago_cliente: pago });
        assert.equal(r.status, 400);
      }
      assert.equal(rpcCalls.length, 0);
    });

    await test('propaga el rechazo de negocio de la RPC como HTTP 400', async () => {
      reset({ data: null, error: { message: 'Pago insuficiente. Total: 100.00, Recibido: 1.00, Faltan: 99.00' } });
      const r = await post({ ...baseBody, items: [{ producto_id: 5, cantidad: 2, precio_unitario: 0.5 }], pago_cliente: 1 });
      assert.equal(r.status, 400);
      assert.match(r.body.error, /Pago insuficiente/);
      assert.equal(rpcCalls.length, 1);
      assert.equal(fromCalls.length, 0);
    });

    await test('no confía en una respuesta incompleta de la RPC', async () => {
      reset({ data: { venta_id: 503, numero_venta: 'V-000503', total: 'no-numero' }, error: null });
      const r = await post({ ...baseBody, items: [{ producto_id: 5, cantidad: 1 }] });
      assert.equal(r.status, 500);
      assert.match(r.body.error, /respuesta de la base no es válida/);
    });

    process.stdout.write('Pruebas del router C-01: ' + pasaron + ' pasaron.\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((e) => {
  process.stderr.write('ERROR EN PRUEBAS DEL ROUTER C-01: ' + (e.stack || e.message || e) + '\n');
  process.exit(1);
});
