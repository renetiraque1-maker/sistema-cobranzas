'use strict';

// Reglas nuevas de créditos y A-02, sin red ni Supabase real.
// Usa el servidor Express real con un Supabase simulado en la caché de require.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));
const { calcularUltimaCuota, validarPlanCredito, capitalRequerido } = require(path.join(root, 'lib', 'creditos.js'));

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-creditos';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const SUPER_ID = '00000000-0000-4000-8000-0000000000c1';
const token = 'token-super-de-prueba';

let db;
let updates;

function crearProducto(overrides = {}) {
  return Object.assign({
    id: 7001,
    ci: '9000001',
    cliente: 'CLIENTE DE PRUEBA',
    direccion: 'CALLE DE PRUEBA',
    equipo: 'EQUIPO DE PRUEBA',
    telefono: '70000000',
    marca_modelo: 'MARCA DE PRUEBA',
    imei: 'IMEI-DE-PRUEBA',
    total_cuotas: 10,
    cuota_monto: 300,
    cuota_inicial: 500,
    monto_total: 3500,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2027-09-01',
    activo: true,
    fecha_registro: '2026-12-01T00:00:00.000Z',
    precio_costo_bruto: 2500,
    ganancia: 1000,
    origen_capital: 'Capital Abonado',
    capital_utilizado: 2500
  }, overrides);
}

function resetDb({ productos = [], aportes = [], retiros = [] } = {}) {
  db = {
    productos: productos.map(p => ({ ...p })),
    capital_aportes: aportes.map(a => ({ ...a })),
    retiros_ganancias: retiros.map(r => ({ ...r })),
    profiles: [{ id: SUPER_ID, role: 'SUPER_USUARIO', email: 'super@example.invalid' }],
    cobranzas: []
  };
  updates = [];
}

function ejecutar(state) {
  const filtradas = () => (db[state.tabla] || []).filter(fila =>
    state.filtros.every(([columna, valor]) => String(fila[columna]) === String(valor)));

  if (state.operacion === 'select') {
    const filas = filtradas().map(f => ({ ...f }));
    if (state.single) {
      return filas.length
        ? { data: filas[0], error: null }
        : { data: null, error: { message: 'sin fila' } };
    }
    return { data: filas, error: null };
  }
  if (state.operacion === 'insert') {
    const filas = state.payload.map(f => ({ ...f }));
    db[state.tabla].push(...filas);
    return { data: filas, error: null };
  }
  if (state.operacion === 'update') {
    const filas = filtradas();
    for (const fila of filas) Object.assign(fila, state.payload);
    const resultado = filas.map(f => ({ ...f }));
    updates.push({ tabla: state.tabla, cantidad: filas.length, cambio: { ...state.payload } });
    return { data: resultado, error: null };
  }
  throw new Error('Operación simulada no soportada: ' + state.operacion);
}

const fakeSupabase = {
  from(tabla) {
    const state = { tabla, operacion: 'select', filtros: [], single: false, payload: null };
    const q = {
      select() { return q; },
      insert(filas) { state.operacion = 'insert'; state.payload = filas; return q; },
      update(cambio) { state.operacion = 'update'; state.payload = cambio; return q; },
      eq(columna, valor) { state.filtros.push([columna, valor]); return q; },
      async single() { state.single = true; return ejecutar(state); },
      then(resolve, reject) { return Promise.resolve().then(() => ejecutar(state)).then(resolve, reject); }
    };
    return q;
  },
  auth: {
    async getUser(valor) {
      if (valor === token) {
        return { data: { user: { id: SUPER_ID, email: 'super@example.invalid' } }, error: null };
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
    headers: {
      Authorization: 'Bearer ' + token,
      ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  let datos = null;
  try { datos = await r.json(); } catch (_) { /* una respuesta no JSON también es observable por status */ }
  return { status: r.status, datos };
}

function alta(overrides = {}) {
  return Object.assign({
    ci: '9000001',
    cliente: 'CLIENTE DE PRUEBA',
    direccion: 'CALLE DE PRUEBA',
    equipo: 'EQUIPO DE PRUEBA',
    telefono: '70000000',
    marcaModelo: 'MARCA DE PRUEBA',
    imei: 'IMEI-DE-PRUEBA',
    totalCuotas: 10,
    fechaInicio: '2026-12-20',
    fechaFin: '2027-10-20',
    cuotaMonto: 300,
    cuotaInicial: 500,
    montoTotal: 3500,
    precioCostoBruto: 2500,
    origenCapital: 'Capital Abonado'
  }, overrides);
}

test('Reglas: la última cuota puede absorber el redondeo; un plan imposible se rechaza', () => {
  // Un caso real: 300 inicial + 12 cuotas de 271 tendría una última cuota de 269.10.
  assert.equal(calcularUltimaCuota({ montoTotal: 3550.10, cuotaInicial: 300, cuotaMonto: 271, totalCuotas: 12 }), 269.10);
  assert.equal(validarPlanCredito({ montoTotal: 3550.10, cuotaInicial: 300, cuotaMonto: 271, totalCuotas: 12 }), null);

  // Un caso observado: 372 + 11 × 372 ya supera el total.
  assert.equal(calcularUltimaCuota({ montoTotal: 4460, cuotaInicial: 372, cuotaMonto: 372, totalCuotas: 12 }), -4);
  assert.match(validarPlanCredito({ montoTotal: 4460, cuotaInicial: 372, cuotaMonto: 372, totalCuotas: 12 }), /supera el saldo/i);

  assert.match(validarPlanCredito({ montoTotal: 3500, cuotaInicial: -1, cuotaMonto: 300, totalCuotas: 10 }), /negativa/i);
  assert.match(validarPlanCredito({ montoTotal: 3500, cuotaInicial: 0, cuotaMonto: 300, totalCuotas: 0 }), /mayor a 0/i);
  assert.match(validarPlanCredito({ montoTotal: 3500, cuotaInicial: 3500, cuotaMonto: 300, totalCuotas: 10 }), /menor al monto total/i);
});

test('Reglas A-02: cambio de origen exige el costo completo; mismo origen solo el aumento', () => {
  assert.equal(capitalRequerido(900, 900, 'Reinversion', 'Capital Abonado'), 900);
  assert.equal(capitalRequerido(900, 500, 'Capital Abonado', 'Reinversion'), 500);
  assert.equal(capitalRequerido(800, 1100, 'Capital Abonado', 'Capital Abonado'), 300);
  assert.equal(capitalRequerido(1100, 800, 'Capital Abonado', 'Capital Abonado'), 0);
});

test('Alta: guarda la cuota inicial real y la devuelve mapeada', async () => {
  resetDb({ aportes: [{ id: 1, monto: 5000 }] });
  const r = await api('POST', '/agregar-cliente', alta({ cuotaInicial: 500 }));
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.productos.length, 1);
  assert.equal(db.productos[0].cuota_inicial, 500);
  assert.equal(db.productos[0].cuota_monto, 300);
  assert.equal(db.productos[0].total_cuotas, 10);
  assert.equal(r.datos.producto.cuotaInicial, 500);
});

test('Alta: rechaza un plan cuyas cuotas superan el saldo y no inserta nada', async () => {
  resetDb({ aportes: [{ id: 1, monto: 5000 }] });
  const r = await api('POST', '/agregar-cliente', alta({
    cuotaInicial: 372, cuotaMonto: 372, totalCuotas: 12, montoTotal: 4460
  }));
  assert.equal(r.status, 400);
  assert.match(r.datos.error, /supera el saldo/i);
  assert.equal(db.productos.length, 0, 'Un plan inválido no debe llegar a la base');
});

test('A-02: Reinversion a Capital Abonado con costo igual exige el costo completo', async () => {
  const actual = crearProducto({
    id: 7101, origen_capital: 'Reinversion',
    precio_costo_bruto: 900, capital_utilizado: 900, ganancia: 600, monto_total: 1500,
    cuota_monto: 100
  });
  resetDb({ productos: [actual], aportes: [{ id: 1, monto: 100 }] });
  const r = await api('PUT', '/actualizar-cliente/7101', {
    precioCostoBruto: 900, montoTotal: 1500, origenCapital: 'Capital Abonado'
  });
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Capital insuficiente.*900\.00/i);
  assert.equal(db.productos[0].origen_capital, 'Reinversion');
  assert.equal(updates.length, 0, 'Si no hay respaldo no debe actualizarse el crédito');
});

test('A-02: Capital Abonado a Reinversion también exige el costo completo', async () => {
  resetDb({ productos: [crearProducto({
    id: 7102, origen_capital: 'Capital Abonado',
    precio_costo_bruto: 900, capital_utilizado: 900, ganancia: 600, monto_total: 1500,
    cuota_monto: 100
  })] });
  const r = await api('PUT', '/actualizar-cliente/7102', {
    precioCostoBruto: 900, montoTotal: 1500, origenCapital: 'Reinversion'
  });
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Ganancia insuficiente.*900\.00/i);
  assert.equal(db.productos[0].origen_capital, 'Capital Abonado');
  assert.equal(updates.length, 0);
});

test('A-02: el cambio de origen se permite cuando el nuevo origen sí tiene respaldo', async () => {
  resetDb({
    productos: [crearProducto({
      id: 7103, origen_capital: 'Reinversion',
      precio_costo_bruto: 900, capital_utilizado: 900, ganancia: 600, monto_total: 1500,
      cuota_monto: 100
    })],
    aportes: [{ id: 1, monto: 2000 }]
  });
  const r = await api('PUT', '/actualizar-cliente/7103', {
    precioCostoBruto: 900, montoTotal: 1500, origenCapital: 'Capital Abonado'
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.productos[0].origen_capital, 'Capital Abonado');
  assert.equal(updates.length, 1);
});

test('A-02: con el mismo origen solo exige el aumento de costo', async () => {
  resetDb({
    productos: [crearProducto({
      id: 7106, origen_capital: 'Capital Abonado',
      precio_costo_bruto: 800, capital_utilizado: 800, ganancia: 700, monto_total: 1500,
      cuota_monto: 100
    })],
    aportes: [{ id: 1, monto: 1000 }]
  });
  const r = await api('PUT', '/actualizar-cliente/7106', {
    precioCostoBruto: 1100, montoTotal: 1500, origenCapital: 'Capital Abonado'
  });
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Capital insuficiente.*requerido: 300\.00/i);
  assert.equal(updates.length, 0);
});

test('Edición: actualiza cuota inicial, plan y fechas en vez de ignorarlos', async () => {
  resetDb({
    productos: [crearProducto({ id: 7104 })],
    aportes: [{ id: 1, monto: 5000 }]
  });
  const r = await api('PUT', '/actualizar-cliente/7104', {
    precioCostoBruto: 2500, montoTotal: 3500, origenCapital: 'Capital Abonado',
    totalCuotas: 11, cuotaMonto: 260, cuotaInicial: 600,
    fechaInicio: '2027-01-01', fechaFin: '2027-11-01'
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.productos[0].cuota_inicial, 600);
  assert.equal(db.productos[0].total_cuotas, 11);
  assert.equal(db.productos[0].cuota_monto, 260);
  assert.equal(db.productos[0].fecha_inicio, '2027-01-01');
  assert.equal(db.productos[0].fecha_fin, '2027-11-01');
  assert.equal(r.datos.producto.cuotaInicial, 600);
});

test('Edición: un plan inválido se rechaza aunque el costo y el origen no cambien', async () => {
  resetDb({
    productos: [crearProducto({ id: 7105 })],
    aportes: [{ id: 1, monto: 5000 }]
  });
  const r = await api('PUT', '/actualizar-cliente/7105', {
    precioCostoBruto: 2500, montoTotal: 3500, origenCapital: 'Capital Abonado',
    totalCuotas: 12, cuotaMonto: 300, cuotaInicial: 500
  });
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /supera el saldo/i);
  assert.equal(updates.length, 0);
  assert.equal(db.productos[0].total_cuotas, 10);
});
