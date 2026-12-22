'use strict';

// A-03: fechas UTC/La Paz. Prueba las utilidades, el servidor real con un
// Supabase simulado, los filtros de Ventas y la interfaz en DOM simulado.
// No hay red externa ni cambios en producción.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));
const { cargarApp: cargarAppUi } = require('./helpers/app-dom-harness.cjs');
const fechas = require(path.join(root, 'lib', 'fechas.js'));
const { rutaVerificacionRecibo } = require(path.join(root, 'lib', 'verificacion.js'));

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-fechas';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const TOKEN = 'token-super-de-prueba-fechas';
const USER_ID = '00000000-0000-4000-8000-0000000000d1';

function productoParaDeudor(ci) {
  return {
    id: 8000 + Number(ci),
    ci,
    cliente: 'CLIENTE DE PRUEBA',
    equipo: 'EQUIPO DE PRUEBA',
    marca_modelo: 'MARCA DE PRUEBA',
    cuota_monto: 100,
    monto_total: 1000,
    activo: true,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2027-09-01'
  };
}

const productos = ['111', '201', '202', '203', '204', '205'].map(productoParaDeudor).concat([
  // 206 ya pagó todo su crédito en meses anteriores: no debe ser deudor.
  { ...productoParaDeudor('206'), monto_total: 300 },
  // 207 está inactivo: no se lista como crédito activo.
  { ...productoParaDeudor('207'), activo: false }
]);
const cobranzas = [
  { id: 9901, num_recibo: '009901', cliente: 'CLIENTE DE PRUEBA', ci: '111', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2026-12-16T02:00:19.292' },
  { id: 9902, num_recibo: '009902', ci: '201', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2026-12-01T03:59:59.000' },
  { id: 9903, num_recibo: '009903', ci: '202', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2026-12-01T04:00:00.000' },
  { id: 9904, num_recibo: '009904', ci: '203', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2027-01-01T03:59:59.000' },
  { id: 9905, num_recibo: '009905', ci: '204', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2027-01-01T04:00:00.000' },
  { id: 9906, num_recibo: '009906', ci: '206', cuota: '100', estado_cuota: 'CUOTA N° 1', fecha: '2026-09-10T15:00:00.000' },
  { id: 9907, num_recibo: '009907', ci: '206', cuota: '100', estado_cuota: 'CUOTA N° 2', fecha: '2026-10-10T15:00:00.000' },
  { id: 9908, num_recibo: '009908', ci: '206', cuota: '100', estado_cuota: 'CUOTA N° 3', fecha: '2026-11-10T15:00:00.000' }
];

const db = {
  productos,
  cobranzas,
  profiles: [{ id: USER_ID, role: 'SUPER_USUARIO', email: 'prueba@example.invalid' }],
  v_ventas: [],
  v_productos: [],
  v_venta_items: []
};
let filtrosVentas = [];

function ejecutarQuery(state) {
  let filas = (db[state.tabla] || []).filter(fila => state.filtros.every(([op, columna, valor]) => {
    if (op === 'eq') return String(fila[columna]) === String(valor);
    const izquierda = fechas.normalizarUTC(fila[columna]);
    if (!izquierda) return false;
    const a = new Date(izquierda).getTime();
    const b = new Date(valor).getTime();
    return op === 'gte' ? a >= b : a < b;
  }));
  filas = filas.map(f => ({ ...f }));
  if (state.single) {
    return filas.length ? { data: filas[0], error: null } : { data: null, error: { message: 'sin fila' } };
  }
  return { data: filas, error: null };
}

const fakeSupabase = {
  from(tabla) {
    const state = { tabla, filtros: [], single: false };
    const registrar = (op, columna, valor) => {
      state.filtros.push([op, columna, valor]);
      if (tabla === 'v_ventas') filtrosVentas.push({ op, columna, valor });
    };
    const q = {
      select() { return q; },
      eq(columna, valor) { registrar('eq', columna, valor); return q; },
      gte(columna, valor) { registrar('gte', columna, valor); return q; },
      lt(columna, valor) { registrar('lt', columna, valor); return q; },
      order() { return q; },
      limit() { return q; },
      in() { return q; },
      or() { return q; },
      async single() { state.single = true; return ejecutarQuery(state); },
      then(resolve, reject) { return Promise.resolve().then(() => ejecutarQuery(state)).then(resolve, reject); }
    };
    return q;
  },
  auth: {
    async getUser(token) {
      if (token === TOKEN) return { data: { user: { id: USER_ID, email: 'prueba@example.invalid' } }, error: null };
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
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function pedir(ruta) {
  const r = await fetch(base + ruta, { headers: { Authorization: 'Bearer ' + TOKEN } });
  return { status: r.status, datos: await r.json() };
}

test('A-03 utilidades: una fecha UTC sin sufijo se interpreta como UTC y se muestra en La Paz', () => {
  assert.equal(fechas.normalizarUTC('2026-12-16T02:00:19.292'), '2026-12-16T02:00:19.292Z');
  assert.equal(fechas.normalizarUTC('2026-12-16T02:00:19.292Z'), '2026-12-16T02:00:19.292Z');
  assert.equal(fechas.fechaLocalISO('2026-12-16T03:59:59.000Z'), '2026-12-15');
  assert.equal(fechas.fechaLocalISO('2026-12-16T04:00:00.000Z'), '2026-12-16');
  assert.equal(fechas.horaLocalHHMM('2026-12-16T02:07:00.000Z'), '22:07');
  assert.equal(fechas.normalizarUTC('no-es-fecha'), null);
});

test('A-03 utilidades: los límites del día y del mes local son instantes UTC correctos', () => {
  assert.deepEqual(fechas.rangoDiaLocal('2026-12-01'), {
    inicio: '2026-12-01T04:00:00.000Z',
    finExclusivo: '2026-12-02T04:00:00.000Z'
  });
  assert.deepEqual(fechas.rangoMesLocal(2026, 12), {
    inicio: '2026-12-01T04:00:00.000Z',
    finExclusivo: '2027-01-01T04:00:00.000Z'
  });
  assert.deepEqual(fechas.rangoMesLocal(2028, 2), {
    inicio: '2028-02-01T04:00:00.000Z',
    finExclusivo: '2028-03-01T04:00:00.000Z'
  });
  assert.equal(fechas.rangoDiaLocal('2026-02-30'), null);
  assert.equal(fechas.rangoMesLocal(2026, 13), null);
});

test('A-03 servidor: /historial devuelve una fecha ISO UTC con sufijo Z', async () => {
  const r = await pedir('/historial/111');
  assert.equal(r.status, 200);
  assert.equal(r.datos.length, 1);
  assert.equal(r.datos[0].fecha, '2026-12-16T02:00:19.292Z');
});

test('Deudores servidor: lista créditos activos con saldo de todos los meses; excluye saldados e inactivos', async () => {
  filtrosVentas = [];
  const r = await pedir('/deudores');
  assert.equal(r.status, 200);
  const deudores = r.datos.map(p => String(p.ci)).sort();
  // 111 y 202 pagaron en diciembre y aun así deben 900: no se excluyen por mes.
  // 201 pagó en noviembre, 203 en enero y 204 tiene un pago; todos deben saldo.
  // 205 no pagó nada; 206 pagó 300 de 300 y queda saldado; 207 está inactivo.
  assert.deepEqual(deudores, ['111', '201', '202', '203', '204', '205']);
  assert.equal(r.datos.find(p => p.ci === '111').saldoPendiente, 900);
  assert.equal(r.datos.find(p => p.ci === '205').saldoPendiente, 1000);
  assert.equal(r.datos.some(p => p.ci === '206'), false, 'El crédito saldado no debe aparecer');
  assert.equal(r.datos.some(p => p.ci === '207'), false, 'El crédito inactivo no debe aparecer');

  const conMesViejo = await pedir('/deudores?anio=2026&mes=12');
  assert.deepEqual(conMesViejo.datos.map(p => String(p.ci)).sort(), deudores,
    'El resultado no debe depender del mes consultado');
});

test('A-03 servidor: la constancia firmada muestra el día y hora de Bolivia para una fecha UTC sin sufijo', async () => {
  const esperada = new Date('2026-12-16T02:00:19.292Z').toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
  const r = await fetch(base + rutaVerificacionRecibo(9901));
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.ok(html.includes(esperada), 'Debe mostrar la hora de Bolivia, no la hora UTC cruda');
});

test('A-03 Ventas: los filtros de días se traducen a 04:00 UTC y usan límite final exclusivo', async () => {
  filtrosVentas = [];
  const r = await pedir('/api/ventas/ventas?desde=2026-12-01&hasta=2026-12-31');
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  const gte = filtrosVentas.find(f => f.op === 'gte');
  const lt = filtrosVentas.find(f => f.op === 'lt');
  assert.equal(gte && gte.columna, 'fecha');
  assert.equal(gte && gte.valor, '2026-12-01T04:00:00.000Z');
  assert.equal(lt && lt.columna, 'fecha');
  assert.equal(lt && lt.valor, '2027-01-01T04:00:00.000Z');
  assert.equal(filtrosVentas.some(f => f.op === 'lte'), false, 'El día final se excluye con < siguiente inicio local');

  filtrosVentas = [];
  const rr = await pedir('/api/ventas/reportes/resumen?desde=2026-12-01&hasta=2026-12-31');
  assert.equal(rr.status, 200, JSON.stringify(rr.datos));
  const gte2 = filtrosVentas.find(f => f.op === 'gte');
  const lt2 = filtrosVentas.find(f => f.op === 'lt');
  assert.equal(gte2 && gte2.valor, '2026-12-01T04:00:00.000Z');
  assert.equal(lt2 && lt2.valor, '2027-01-01T04:00:00.000Z');
});

test('A-03 interfaz: helper local y filtro de reporte no usan el día UTC', () => {
  const ui = cargarAppUi();
  assert.equal(ui.contexto.fechaLocalISO(new Date('2026-12-16T02:00:00.000Z')), '2026-12-15');
  assert.equal(ui.contexto.horaLocalHHMM(new Date('2026-12-16T02:07:00.000Z')), '22:07');
  const reporte = [
    { id: 1, fecha: '2026-12-01T02:00:00.000Z', cuota: '100', ci: '1' }, // 30-nov 22:00 en La Paz
    { id: 2, fecha: '2026-12-01T04:00:00.000Z', cuota: '200', ci: '2' }  // 1-dic 00:00 en La Paz
  ];
  ui.ejecutar('reporteDatos = ' + JSON.stringify(reporte));
  ui.getElementById('reporte_fecha_desde').value = '2026-12-01';
  ui.getElementById('reporte_fecha_hasta').value = '2026-12-01';
  ui.contexto.filtrarReporte();
  assert.deepEqual(JSON.parse(JSON.stringify(ui.ejecutar('reporteFiltrados.map(item => item.id)'))), [2]);
});

test('Deudores interfaz: consulta sin filtro de mes y suma saldos pendientes reales', async () => {
  const ui = cargarAppUi();
  let urlConsultada = null;
  ui.setFetchHandler(async (url) => {
    urlConsultada = url;
    return {
      ok: true,
      status: 200,
      json: async () => [
        { cliente: 'CLIENTE UNO', ci: '1', equipo: 'MOTO UNO', marcaModelo: 'MARCA UNO', cuotaMonto: '100', saldoPendiente: 600 },
        { cliente: 'CLIENTE DOS', ci: '2', equipo: 'MOTO DOS', marcaModelo: 'MARCA DOS', cuotaMonto: '100', saldoPendiente: 700 }
      ]
    };
  });
  await ui.contexto.consultarDeudores();
  assert.equal(urlConsultada, '/deudores');
  assert.equal(String(ui.getElementById('deu_total').textContent), '2');
  assert.equal(ui.getElementById('deu_monto_total').textContent, '1300.00');
  assert.ok(ui.getElementById('deudoresTbody').innerHTML.includes('Bs. 600.00'));
  assert.ok(ui.getElementById('deudoresTbody').innerHTML.includes('Bs. 700.00'));
});
