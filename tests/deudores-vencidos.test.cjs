'use strict';

// Deudores = solo créditos activos con cuotas vencidas hasta hoy.
// Se fija la fecha del proceso al 21-dic-2026 (La Paz) para que la prueba no
// cambie con el paso del tiempo. No hay red externa ni Supabase real.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));
const { cargarApp } = require('./helpers/app-dom-harness.cjs');

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-deudores';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const RealDate = Date;
const AHORA_FIJO = new RealDate('2026-12-21T12:00:00-04:00').getTime();
class FechaFija extends RealDate {
  constructor(...args) { super(...(args.length ? args : [AHORA_FIJO])); }
  static now() { return AHORA_FIJO; }
}
global.Date = FechaFija;

const TOKEN = 'token-super-de-prueba-deudores';
const USER_ID = '00000000-0000-4000-8000-0000000000d2';

function producto(id, over = {}) {
  return {
    id, ci: String(id), cliente: 'CLIENTE DE PRUEBA ' + id, equipo: 'EQUIPO DE PRUEBA',
    marca_modelo: 'MARCA DE PRUEBA', monto_total: 3900, cuota_inicial: 300,
    cuota_monto: 300, total_cuotas: 12, fecha_inicio: '2026-04-24',
    fecha_fin: '2027-04-24', activo: true, ...over
  };
}

const productos = [
  // 301: inicio 24-abr (primera cuota 10-may). Al 21-dic vencen 8 cuotas de 300.
  // Pagó inicial 300 + 7 cuotas de 300 = 2400. Debe una cuota: 300.
  producto(301),
  // 302: contrato de referencia (inicio 5-may, 10 cuotas de 325). Pagó 8 cuotas.
  producto(302, { monto_total: 3550.08, cuota_inicial: 300, cuota_monto: 325, total_cuotas: 10, fecha_inicio: '2026-05-05', fecha_fin: '2027-02-10' }),
  // 303: inicio 21-may (primera cuota 10-jun). Vencen 7 cuotas; pagó 6.
  producto(303, { monto_total: 3850, cuota_inicial: 350, cuota_monto: 350, total_cuotas: 11, fecha_inicio: '2026-05-21', fecha_fin: '2027-04-10' }),
  // 304: inicio 24-ago (primera cuota 10-sep). Vencen 4; pagó las 4. Está al día.
  producto(304, { monto_total: 4460, cuota_inicial: 1000, cuota_monto: 346, total_cuotas: 10, fecha_inicio: '2026-08-24', fecha_fin: '2027-06-10' }),
  // 305: pagos por adelantado/abultados (1000 c/u): no debe pese a cuotas futuras.
  producto(305, { monto_total: 4460, cuota_inicial: 372, cuota_monto: 372, total_cuotas: 12, fecha_inicio: '2026-08-26', fecha_fin: '2027-08-10' }),
  // 306: inicio 1-dic, primera cuota 10-dic; pagó solo la inicial. Debe 1 cuota.
  producto(306, { monto_total: 1000, cuota_inicial: 100, cuota_monto: 100, total_cuotas: 10, fecha_inicio: '2026-12-01', fecha_fin: '2027-09-10' }),
  // 307: inicio 15-dic (después del día 10); primera cuota vence 10-ene-2027.
  producto(307, { monto_total: 1000, cuota_inicial: 100, cuota_monto: 100, total_cuotas: 10, fecha_inicio: '2026-12-15', fecha_fin: '2027-09-10' }),
  // 308: inactivo; no se lista como deudor.
  producto(308, { activo: false }),
  // 309: fecha inválida; no se inventa deuda, se excluye.
  producto(309, { fecha_inicio: '' }),
  // 310: como Daniela: inicio 14-jun, inicial julio y cuotas de agosto a diciembre.
  // Al 21-dic falta julio, no diciembre.
  producto(310, { monto_total: 4750.11, cuota_inicial: 400, cuota_monto: 500, total_cuotas: 9, fecha_inicio: '2026-06-14', fecha_fin: '2027-03-14' }),
  // 311: como Norberto: contrato 21-may; pagó julio a diciembre, falta junio.
  producto(311, { monto_total: 4147.2, cuota_inicial: 350, cuota_monto: 350, total_cuotas: 11, fecha_inicio: '2026-05-21', fecha_fin: '2027-04-21' })
];

const cobranzas = [];
let reciboId = 1;
function pagos(ci, monto, meses, estadoBase = 'CUOTA') {
  for (let i = 0; i < meses.length; i++) {
    cobranzas.push({
      id: reciboId++, num_recibo: String(reciboId).padStart(6, '0'), ci: String(ci),
      cuota: String(monto),
      estado_cuota: estadoBase === 'CUOTA INICIAL' ? 'CUOTA INICIAL' : `${estadoBase} N° ${i + 1}`,
      mes: meses[i], fecha: '2026-12-09T12:00:00.000'
    });
  }
}
pagos(301, 300, ['Mayo'], 'CUOTA INICIAL'); pagos(301, 300, ['Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre']);
pagos(302, 300, ['Mayo'], 'CUOTA INICIAL'); pagos(302, 325, ['Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']);
pagos(303, 350, ['Mayo'], 'CUOTA INICIAL'); pagos(303, 350, ['Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre']);
pagos(304, 1000, ['Agosto'], 'CUOTA INICIAL'); pagos(304, 346, ['Septiembre', 'Octubre', 'Noviembre', 'Diciembre']);
pagos(305, 372, ['Agosto'], 'CUOTA INICIAL'); pagos(305, 1000, ['Septiembre', 'Octubre']);
pagos(306, 100, ['Diciembre'], 'CUOTA INICIAL');
pagos(307, 100, ['Diciembre'], 'CUOTA INICIAL');
pagos(310, 400, ['Julio'], 'CUOTA INICIAL'); pagos(310, 500, ['Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']);
pagos(311, 350, ['Mayo'], 'CUOTA INICIAL'); pagos(311, 350, ['Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']);

const db = {
  productos, cobranzas,
  profiles: [{ id: USER_ID, role: 'SUPER_USUARIO', email: 'prueba@example.invalid' }],
  v_ventas: [], v_productos: [], v_venta_items: []
};

const fakeSupabase = {
  from(tabla) {
    const state = { tabla, filtros: [], single: false };
    const q = {
      select() { return q; },
      eq(columna, valor) { state.filtros.push([columna, valor]); return q; },
      async single() {
        state.single = true;
        const fila = (db[tabla] || []).find(f => state.filtros.every(([c, v]) => String(f[c]) === String(v)));
        return fila ? { data: { ...fila }, error: null } : { data: null, error: { message: 'sin fila' } };
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          const filas = (db[tabla] || []).filter(f => state.filtros.every(([c, v]) => String(f[c]) === String(v))).map(f => ({ ...f }));
          return { data: filas, error: null };
        }).then(resolve, reject);
      }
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
  id: dbPath, filename: dbPath, loaded: true,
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
  global.Date = RealDate;
});

async function pedir(ruta) {
  const r = await fetch(base + ruta, { headers: { Authorization: 'Bearer ' + TOKEN } });
  return { status: r.status, datos: await r.json() };
}

test('Deudores vencidos: solo lista cuotas exigibles al 21-dic; excluye al día, adelantados, futuros e inactivos', async () => {
  const r = await pedir('/deudores');
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.deepEqual(r.datos.map(p => String(p.ci)).sort(), ['301', '303', '306', '310', '311']);
  const porCi = Object.fromEntries(r.datos.map(p => [String(p.ci), p]));
  assert.equal(porCi['301'].deudaVencida, 300);
  assert.equal(porCi['301'].cuotasVencidas, 1);
  assert.deepEqual(porCi['301'].mesesAdeudados, [
    { numero: 8, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 300 }
  ]);
  assert.equal(porCi['303'].deudaVencida, 350);
  assert.equal(porCi['303'].cuotasVencidas, 1);
  assert.deepEqual(porCi['303'].mesesAdeudados, [
    { numero: 7, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 350 }
  ]);
  assert.equal(porCi['306'].deudaVencida, 100);
  assert.equal(porCi['306'].cuotasVencidas, 1);
  assert.deepEqual(porCi['306'].mesesAdeudados, [
    { numero: 1, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 100 }
  ]);
  assert.equal(porCi['310'].deudaVencida, 500);
  assert.deepEqual(porCi['310'].mesesAdeudados, [
    { numero: 1, anio: 2026, mes: 7, dia: 10, fechaVencimiento: '2026-07-10', montoPendiente: 500 }
  ]);
  assert.equal(porCi['311'].deudaVencida, 350);
  assert.deepEqual(porCi['311'].mesesAdeudados, [
    { numero: 1, anio: 2026, mes: 6, dia: 10, fechaVencimiento: '2026-06-10', montoPendiente: 350 }
  ]);
  assert.equal(r.datos.some(p => ['302', '304', '305', '307', '308', '309'].includes(String(p.ci))), false);

  const conMesViejo = await pedir('/deudores?anio=2020&mes=1');
  assert.deepEqual(conMesViejo.datos.map(p => String(p.ci)).sort(), ['301', '303', '306', '310', '311']);
});

test('Deudores vencidos UI: muestra cuotas y deuda vencida, no el saldo futuro', async () => {
  const ui = cargarApp();
  let urlConsultada = null;
  ui.setFetchHandler(async (url) => {
    urlConsultada = url;
    return {
      ok: true, status: 200,
      json: async () => [
        { cliente: 'CLIENTE UNO', ci: '1', equipo: 'MOTO UNO', marcaModelo: 'MARCA UNO', cuotaMonto: '300', saldoPendiente: 1500, cuotasVencidas: 1, deudaVencida: 300, mesesAdeudados: [{ numero: 8, anio: 2026, mes: 12, montoPendiente: 300 }] },
        { cliente: 'CLIENTE DOS', ci: '2', equipo: 'MOTO DOS', marcaModelo: 'MARCA DOS', cuotaMonto: '350', saldoPendiente: 1750, cuotasVencidas: 2, deudaVencida: 700, mesesAdeudados: [{ numero: 5, anio: 2026, mes: 11, montoPendiente: 350 }, { numero: 6, anio: 2026, mes: 12, montoPendiente: 350 }] }
      ]
    };
  });
  await ui.contexto.consultarDeudores();
  assert.equal(urlConsultada, '/deudores');
  assert.equal(String(ui.getElementById('deu_total').textContent), '2');
  assert.equal(ui.getElementById('deu_monto_total').textContent, '1000.00');
  const html = ui.getElementById('deudoresTbody').innerHTML;
  assert.ok(html.includes('Bs. 300.00'));
  assert.ok(html.includes('Bs. 350.00'));
  assert.ok(html.includes('Diciembre 2026: Bs. 300.00'));
  assert.ok(html.includes('Noviembre 2026: Bs. 350.00'));
  assert.ok(html.includes('Diciembre 2026: Bs. 350.00'));
  assert.equal(html.includes('1500.00'), false, 'No debe mostrar el saldo futuro como deuda');
});
