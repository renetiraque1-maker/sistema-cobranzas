'use strict';

// Reglas nuevas de créditos y A-02, sin red ni Supabase real.
// Usa el servidor Express real con un Supabase simulado en la caché de require.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));
const {
  calcularUltimaCuota, validarPlanCredito, capitalRequerido,
  cuotasExigiblesAlDia, calcularDeudaVencida, vencimientoCuota, mesesVencidosImpagos,
  numeroMesEspanol
} = require(path.join(root, 'lib', 'creditos.js'));

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-creditos';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const SUPER_ID = '00000000-0000-4000-8000-0000000000c1';
const token = 'token-super-de-prueba';

let db;
let updates;
let rpcCalls;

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

function resetDb({ productos = [], aportes = [], retiros = [], cobranzas = [] } = {}) {
  db = {
    productos: productos.map(p => ({ ...p })),
    capital_aportes: aportes.map(a => ({ ...a })),
    retiros_ganancias: retiros.map(r => ({ ...r })),
    profiles: [{ id: SUPER_ID, role: 'SUPER_USUARIO', email: 'super@example.invalid' }],
    cobranzas: cobranzas.map(c => ({ ...c }))
  };
  updates = [];
  rpcCalls = [];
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

function simularRpcActualizarCliente(p) {
  const actual = db.productos.find(x => String(x.id) === String(p.p_id));
  if (!actual) {
    return { data: null, error: { message: 'Cliente no encontrado', code: 'P0001' } };
  }
  const errorPlan = validarPlanCredito({
    montoTotal: p.p_monto_total,
    cuotaInicial: p.p_cuota_inicial,
    cuotaMonto: p.p_cuota_monto,
    totalCuotas: p.p_total_cuotas
  });
  if (errorPlan) return { data: null, error: { message: errorPlan, code: 'P0001' } };
  if (Number(p.p_monto_total) < Number(p.p_precio_costo_bruto)) {
    return { data: null, error: { message: 'Monto debe ser mayor a costo', code: 'P0001' } };
  }

  const f = resumenFondosSimulado();
  let pool;
  if (p.p_origen_capital === 'Capital Abonado') {
    pool = f.capitalTotal;
  } else {
    pool = f.cobradoTotal - f.totalRetirado - f.deficitAbonado;
  }
  const suma = (filas, campo) => filas.reduce((s, f) => s + Number(f[campo] || 0), 0);
  const otros = suma(db.productos.filter(x => String(x.id) !== String(actual.id) && x.origen_capital === p.p_origen_capital), 'capital_utilizado');
  const requerido = capitalRequerido(
    actual.capital_utilizado, p.p_precio_costo_bruto, actual.origen_capital, p.p_origen_capital
  );
  let disponible = Math.max(0, p.p_origen_capital === actual.origen_capital
    ? pool - otros - Number(actual.capital_utilizado || 0)
    : pool - otros);
  if (requerido > 0 && disponible + 0.000001 < requerido) {
    const etiqueta = p.p_origen_capital === 'Capital Abonado' ? 'Capital' : 'Reinversión';
    return {
      data: null,
      error: {
        message: `${etiqueta} insuficiente (disponible: ${disponible.toFixed(2)}, requerido: ${requerido.toFixed(2)})`,
        code: 'P0001'
      }
    };
  }

  Object.assign(actual, {
    precio_costo_bruto: p.p_precio_costo_bruto,
    monto_total: p.p_monto_total,
    origen_capital: p.p_origen_capital,
    ganancia: Number(p.p_monto_total) - Number(p.p_precio_costo_bruto),
    capital_utilizado: p.p_precio_costo_bruto,
    telefono: p.p_telefono,
    total_cuotas: p.p_total_cuotas,
    cuota_monto: p.p_cuota_monto,
    cuota_inicial: p.p_cuota_inicial,
    fecha_inicio: p.p_fecha_inicio,
    fecha_fin: p.p_fecha_fin
  });
  updates.push({ tabla: 'productos', cantidad: 1, cambio: { ...actual } });
  return { data: { ...actual }, error: null };
}

function sumaCampo(filas, campo) {
  return filas.reduce((s, f) => s + Number(f[campo] || 0), 0);
}

function resumenFondosSimulado() {
  const f = (tabla, campo) => sumaCampo(db[tabla] || [], campo);
  const capitalTotal = f('capital_aportes', 'monto');
  const usadoAbonado = sumaCampo(db.productos.filter(p => p.origen_capital === 'Capital Abonado'), 'capital_utilizado');
  const usadoReinversion = sumaCampo(db.productos.filter(p => p.origen_capital === 'Reinversion'), 'capital_utilizado');
  const cobradoTotal = f('cobranzas', 'cuota');
  const totalRetirado = f('retiros_ganancias', 'monto');
  const deficitAbonado = Math.max(0, usadoAbonado - capitalTotal);
  const totalReinvertido = usadoReinversion + deficitAbonado;
  return {
    capitalTotal,
    usadoAbonado,
    usadoReinversion,
    deficitAbonado,
    capitalDisponible: Math.max(0, capitalTotal - usadoAbonado),
    totalReinvertido,
    cobradoTotal,
    totalRetirado,
    gananciaDisponible: Math.max(0, cobradoTotal - totalReinvertido - totalRetirado),
    gananciaTotal: f('productos', 'ganancia')
  };
}

function simularRpcCrearCliente(p) {
  const errorPlan = validarPlanCredito({
    montoTotal: p.p_monto_total,
    cuotaInicial: p.p_cuota_inicial,
    cuotaMonto: p.p_cuota_monto,
    totalCuotas: p.p_total_cuotas
  });
  if (errorPlan) return { data: null, error: { message: errorPlan, code: 'P0001' } };
  if (Number(p.p_monto_total) <= Number(p.p_precio_costo_bruto)) {
    return { data: null, error: { message: 'Monto total debe ser mayor que costo', code: 'P0001' } };
  }
  const fondos = resumenFondosSimulado();
  const disponible = p.p_origen_capital === 'Capital Abonado'
    ? fondos.capitalDisponible
    : fondos.gananciaDisponible;
  if (disponible + 0.000001 < Number(p.p_precio_costo_bruto)) {
    const etiqueta = p.p_origen_capital === 'Capital Abonado' ? 'Capital' : 'Reinversión';
    return {
      data: null,
      error: {
        message: `${etiqueta} insuficiente (disponible: ${disponible.toFixed(2)}, requerido: ${Number(p.p_precio_costo_bruto).toFixed(2)})`,
        code: 'P0001'
      }
    };
  }
  const ids = db.productos.map(x => Number(x.id)).filter(Number.isFinite);
  const nuevo = {
    id: ids.length ? Math.max(...ids) + 1 : Date.now(),
    ci: p.p_ci,
    cliente: p.p_cliente,
    direccion: p.p_direccion,
    equipo: p.p_equipo,
    telefono: p.p_telefono,
    marca_modelo: p.p_marca_modelo,
    imei: p.p_imei,
    total_cuotas: p.p_total_cuotas,
    fecha_inicio: p.p_fecha_inicio,
    fecha_fin: p.p_fecha_fin,
    cuota_monto: p.p_cuota_monto,
    cuota_inicial: p.p_cuota_inicial,
    monto_total: p.p_monto_total,
    activo: true,
    fecha_registro: new Date().toISOString(),
    precio_costo_bruto: p.p_precio_costo_bruto,
    ganancia: Number(p.p_monto_total) - Number(p.p_precio_costo_bruto),
    origen_capital: p.p_origen_capital,
    capital_utilizado: p.p_precio_costo_bruto
  };
  db.productos.push(nuevo);
  return { data: { ...nuevo }, error: null };
}

function simularRpcRetirarGanancia(p) {
  const disponible = resumenFondosSimulado().gananciaDisponible;
  const monto = Number(p.p_monto);
  if (disponible + 0.000001 < monto) {
    return {
      data: null,
      error: {
        message: `Ganancia insuficiente (disponible: ${disponible.toFixed(2)}, requerido: ${monto.toFixed(2)})`,
        code: 'P0001'
      }
    };
  }
  const ids = db.retiros_ganancias.map(x => Number(x.id)).filter(Number.isFinite);
  const id = ids.length ? Math.max(...ids) + 1 : 1;
  const retiro = {
    id,
    codigo_unico: 'RET-' + String(p.p_fecha).replace(/-/g, '') + '-' + String(1000 + id).padStart(4, '0'),
    persona_recibe: String(p.p_persona_recibe).trim(),
    monto,
    fecha: p.p_fecha,
    hora: p.p_hora,
    observacion: p.p_observacion || '',
    created_at: new Date().toISOString()
  };
  db.retiros_ganancias.push(retiro);
  return { data: { retiro: { ...retiro }, saldoAntes: disponible, saldoDespues: disponible - monto }, error: null };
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
  async rpc(nombre, args) {
    rpcCalls.push({ nombre, args: { ...args } });
    if (nombre === 'v_actualizar_cliente') return simularRpcActualizarCliente(args);
    if (nombre === 'v_crear_cliente_con_capital') return simularRpcCrearCliente(args);
    if (nombre === 'v_retirar_ganancia') return simularRpcRetirarGanancia(args);
    if (nombre === 'v_resumen_fondos') return { data: resumenFondosSimulado(), error: null };
    return { data: null, error: { message: 'RPC simulada desconocida: ' + nombre, code: 'P0001' } };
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

test('Reglas deudores: cuotas exigibles según contrato del día 7 al 10 y fecha local', () => {
  // Contrato de referencia firmado el 5-may: primera cuota el 10-may.
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-05', totalCuotas: 10, hoy: '2026-12-21' }), 8);
  // Firmado después del día 10: la primera cuota recién vence el mes siguiente.
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-21', totalCuotas: 11, hoy: '2026-12-21' }), 7);
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-06-02', totalCuotas: 12, hoy: '2026-12-21' }), 7);
  // Antes del día 10 todavía no se cuenta la cuota de ese mes; el día 10 sí.
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-05', totalCuotas: 10, hoy: '2026-12-09' }), 7);
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-05', totalCuotas: 10, hoy: '2026-12-10' }), 8);
  // No se exigen más cuotas que las pactadas y un inicio futuro da cero.
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-05', totalCuotas: 10, hoy: '2027-12-31' }), 10);
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-12-15', totalCuotas: 10, hoy: '2026-12-21' }), 0);
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: 'fecha inválida', totalCuotas: 10, hoy: '2026-12-21' }), null);
  assert.equal(cuotasExigiblesAlDia({ fechaInicio: '2026-05-05', totalCuotas: 0, hoy: '2026-12-21' }), null);
});

test('Reglas deudores: la deuda vencida descuenta pagos y no incluye cuotas futuras', () => {
  // Contrato de referencia: inicial 300, 10 cuotas de 325; 8 cuotas ya pagadas al 21-dic.
  assert.equal(calcularDeudaVencida({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    cuotaInicial: 300, totalPagado: 2900, hoy: '2026-12-21'
  }), 0);
  assert.equal(calcularDeudaVencida({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    cuotaInicial: 300, totalPagado: 2575, hoy: '2026-12-21'
  }), 325);
  assert.equal(calcularDeudaVencida({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    cuotaInicial: 300, totalPagado: 2899.50, hoy: '2026-12-21'
  }), 0.50);
  // Pagó por adelantado: no queda deuda vencida negativa.
  assert.equal(calcularDeudaVencida({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    cuotaInicial: 300, totalPagado: 4000, hoy: '2026-12-21'
  }), 0);
  // Inicio después del día 10 de diciembre: todavía no venció ninguna cuota.
  assert.equal(calcularDeudaVencida({
    fechaInicio: '2026-12-15', totalCuotas: 10, cuotaMonto: 100,
    cuotaInicial: 100, totalPagado: 100, hoy: '2026-12-21'
  }), 0);
});

test('Reglas deudores: desglose de meses adeudados respeta el Mes Afectado de cada recibo', () => {
  assert.deepEqual(vencimientoCuota('2026-05-05', 1), { anio: 2026, mes: 5, dia: 10, fechaVencimiento: '2026-05-10' });
  assert.deepEqual(vencimientoCuota('2026-05-21', 1), { anio: 2026, mes: 6, dia: 10, fechaVencimiento: '2026-06-10' });
  assert.deepEqual(vencimientoCuota('2026-06-14', 6), { anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10' });
  assert.deepEqual(vencimientoCuota('2026-06-14', 7), { anio: 2027, mes: 1, dia: 10, fechaVencimiento: '2027-01-10' });
  assert.equal(vencimientoCuota('fecha inválida', 1), null);
  assert.equal(numeroMesEspanol('Diciembre'), 12);
  assert.equal(numeroMesEspanol('septiembre'), 9);
  assert.equal(numeroMesEspanol('SETIEMBRE'), 9);
  assert.equal(numeroMesEspanol(''), null);

  // Contrato de referencia: recibos de mayo a diciembre cubren todos los meses vencidos.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    pagosRegulares: ['mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map(mes => ({ mes, monto: 325 })),
    hoy: '2026-12-21'
  }), []);
  // Sin recibo de diciembre: el único mes pendiente es diciembre.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    pagosRegulares: ['mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre'].map(mes => ({ mes, monto: 325 })),
    hoy: '2026-12-21'
  }), [{ numero: 8, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 325 }]);
  // Caso Daniela: sin contar la inicial, julio quedaría pendiente; su CUOTA
  // INICIAL tiene Mes Afectado julio y cubre ese primer mes.
  const sinInicialDaniela = mesesVencidosImpagos({
    fechaInicio: '2026-06-14', totalCuotas: 9, cuotaMonto: 500,
    pagosRegulares: ['agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map(mes => ({ mes, monto: 500 })),
    hoy: '2026-12-21'
  });
  assert.deepEqual(sinInicialDaniela, [{ numero: 1, anio: 2026, mes: 7, dia: 10, fechaVencimiento: '2026-07-10', montoPendiente: 500 }]);
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-06-14', totalCuotas: 9, cuotaMonto: 500,
    pagosRegulares: ['agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map(mes => ({ mes, monto: 500 })),
    mesesIniciales: ['Julio'], hoy: '2026-12-21'
  }), []);
  // Caso Norberto: su inicial fue corregida internamente a Mes Afectado junio,
  // así que cubre junio; los recibos regulares cubren julio-diciembre.
  const sinInicialNorberto = mesesVencidosImpagos({
    fechaInicio: '2026-05-21', totalCuotas: 11, cuotaMonto: 350,
    pagosRegulares: ['julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map(mes => ({ mes, monto: 350 })),
    hoy: '2026-12-21'
  });
  assert.deepEqual(sinInicialNorberto, [{ numero: 1, anio: 2026, mes: 6, dia: 10, fechaVencimiento: '2026-06-10', montoPendiente: 350 }]);
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-05-21', totalCuotas: 11, cuotaMonto: 350,
    pagosRegulares: ['julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map(mes => ({ mes, monto: 350 })),
    mesesIniciales: ['Junio'], hoy: '2026-12-21'
  }), []);
  // Candela: hay dos recibos de octubre y uno de noviembre de 359. El sobrante
  // cubre julio; diciembre queda debiendo 341.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-06-14', totalCuotas: 12, cuotaMonto: 350,
    pagosRegulares: [
      { mes: 'agosto', monto: 350 }, { mes: 'septiembre', monto: 350 },
      { mes: 'octubre', monto: 350 }, { mes: 'octubre', monto: 350 },
      { mes: 'noviembre', monto: 359 }
    ],
    mesesIniciales: ['Junio'],
    hoy: '2026-12-21'
  }), [{ numero: 6, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 341 }]);
  // Javier: pagó julio, agosto, septiembre y noviembre; faltan octubre y diciembre.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-06-14', totalCuotas: 12, cuotaMonto: 335,
    pagosRegulares: [
      { mes: 'julio', monto: 335 }, { mes: 'agosto', monto: 335 },
      { mes: 'noviembre', monto: 335 }, { mes: 'septiembre', monto: 335 }
    ],
    mesesIniciales: ['Junio'],
    hoy: '2026-12-21'
  }), [
    { numero: 4, anio: 2026, mes: 10, dia: 10, fechaVencimiento: '2026-10-10', montoPendiente: 335 },
    { numero: 6, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 335 }
  ]);
  // Dos recibos de diciembre cubren noviembre y diciembre (el sobrante tapa noviembre).
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-04-24', totalCuotas: 10, cuotaMonto: 325,
    pagosRegulares: ['mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'diciembre', 'diciembre'].map(mes => ({ mes, monto: 325 })),
    hoy: '2026-12-21'
  }), []);
  // Un pago parcial en diciembre deja el saldo de ese mismo mes.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-12-01', totalCuotas: 10, cuotaMonto: 100,
    pagosRegulares: [{ mes: 'diciembre', monto: 40 }], hoy: '2026-12-21'
  }), [{ numero: 1, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 60 }]);
  // Pagó más de lo exigible: ningún mes pendiente.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-05-05', totalCuotas: 10, cuotaMonto: 325,
    pagosRegulares: [{ mes: 'mayo', monto: 4000 }], hoy: '2026-12-21'
  }), []);
  // La inicial cubre su Mes Afectado (mayo), pero no borra el saldo real de
  // diciembre que dejó el sobrepago de cuotas anteriores.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-05-05', totalCuotas: 12, cuotaMonto: 271,
    pagosRegulares: ['mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre'].map(mes => ({ mes, monto: 300 })),
    mesesIniciales: ['Mayo'], hoy: '2026-12-21'
  }), [{ numero: 8, anio: 2026, mes: 12, dia: 10, fechaVencimiento: '2026-12-10', montoPendiente: 68 }]);
  // Al día, pero con cuotas futuras: no hay meses adeudados.
  assert.deepEqual(mesesVencidosImpagos({
    fechaInicio: '2026-12-15', totalCuotas: 10, cuotaMonto: 100,
    pagosRegulares: [], hoy: '2026-12-21'
  }), []);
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
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_crear_cliente_con_capital');
  assert.equal(rpcCalls[0].args.p_cuota_inicial, 500);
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

test('Alta: sin respaldo de capital la RPC rechaza y no inserta el crédito', async () => {
  resetDb(); // sin aportes
  const r = await api('POST', '/agregar-cliente', alta());
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Capital insuficiente.*requerido: 2500\.00/i);
  assert.equal(db.productos.length, 0);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_crear_cliente_con_capital');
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
  assert.match(r.datos.error, /Reinversión insuficiente.*900\.00/i);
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
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_actualizar_cliente');
  assert.equal(rpcCalls[0].args.p_id, 7103);
  assert.equal(rpcCalls[0].args.p_origen_capital, 'Capital Abonado');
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

test('A-02: editar solo datos no financieros no se bloquea por un déficit histórico', async () => {
  resetDb({ productos: [crearProducto({ id: 7107 })] }); // sin aportes: el disponible actual es negativo
  const r = await api('PUT', '/actualizar-cliente/7107', { telefono: '71111111' });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.productos[0].telefono, '71111111');
  assert.equal(rpcCalls[0].args.p_precio_costo_bruto, 2500);
  assert.equal(rpcCalls[0].args.p_origen_capital, 'Capital Abonado');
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

test('Retiros: registra por RPC, descuenta el efectivo disponible y devuelve saldos antes/después', async () => {
  // Costo 2500 cubierto por cobros (sin aportes): quedan 1000 de efectivo disponible.
  resetDb({ productos: [crearProducto({ id: 7201 })], cobranzas: [{ id: 1, cuota: '3500' }] });
  const r = await api('POST', '/retirar-ganancia', {
    persona_recibe: 'PERSONA DE PRUEBA', monto: '100', fecha: '2026-12-19', hora: '10:30', observacion: 'Prueba'
  });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.retiros_ganancias.length, 1);
  assert.equal(Number(db.retiros_ganancias[0].monto), 100);
  assert.match(db.retiros_ganancias[0].codigo_unico, /^RET-20261219-\d{4}$/);
  assert.equal(Number(r.datos.saldoAntes), 1000);
  assert.equal(Number(r.datos.saldoDespues), 900);
  assert.equal(r.datos.retiro.persona_recibe, 'PERSONA DE PRUEBA');
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].nombre, 'v_retirar_ganancia');
});

test('Retiros: sin ganancia suficiente la RPC rechaza y no inserta nada', async () => {
  resetDb({ productos: [crearProducto({ id: 7202 })], cobranzas: [{ id: 1, cuota: '3500' }] }); // disponible 1000
  const r = await api('POST', '/retirar-ganancia', {
    persona_recibe: 'PERSONA DE PRUEBA', monto: '1001', fecha: '2026-12-19', hora: '10:30', observacion: ''
  });
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Ganancia insuficiente.*requerido: 1001\.00/i);
  assert.equal(db.retiros_ganancias.length, 0);
  assert.equal(rpcCalls[0].nombre, 'v_retirar_ganancia');
});

test('Resumen financiero: capital nunca negativo, reinvertido cubre faltante y disponible usa cobros reales', async () => {
  resetDb({
    productos: [
      crearProducto({ id: 7301, origen_capital: 'Capital Abonado', precio_costo_bruto: 3000, capital_utilizado: 3000, ganancia: 800 }),
      crearProducto({ id: 7302, origen_capital: 'Reinversion', precio_costo_bruto: 1000, capital_utilizado: 1000, ganancia: 800, monto_total: 1800 })
    ],
    aportes: [{ id: 1, monto: 1000 }],
    cobranzas: [{ id: 1, cuota: '5000' }],
    retiros: [{ id: 1, monto: 20 }]
  });
  const r = await api('GET', '/resumen-financiero');
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.capitalTotal, 1000);
  assert.equal(r.datos.usadoAbonado, 3000);
  assert.equal(r.datos.deficitAbonado, 2000);
  assert.equal(r.datos.capitalDisponible, 0, 'El capital disponible no puede ser negativo');
  assert.equal(r.datos.usadoReinversion, 1000);
  assert.equal(r.datos.totalReinvertido, 3000, 'Incluye los 2000 de aportes cubiertos con cobros');
  assert.equal(r.datos.cobradoTotal, 5000);
  assert.equal(r.datos.totalRetirado, 20);
  assert.equal(r.datos.gananciaDisponible, 1980, '5000 cobrado - 3000 reinvertido - 20 retirado');
  assert.equal(r.datos.gananciaTotal, 1600, 'La ganancia esperada se informa aparte');
});

test('Reinversión: permite crear con dinero cobrado aunque la ganancia esperada sea menor al costo', async () => {
  resetDb({
    productos: [
      crearProducto({ id: 7311, origen_capital: 'Capital Abonado', precio_costo_bruto: 3000, capital_utilizado: 3000, ganancia: 800 }),
      crearProducto({ id: 7312, origen_capital: 'Reinversion', precio_costo_bruto: 1000, capital_utilizado: 1000, ganancia: 800, monto_total: 1800 })
    ],
    aportes: [{ id: 1, monto: 1000 }],
    cobranzas: [{ id: 1, cuota: '5000' }]
  });
  // Antes: usado R=1000, déficit Abonado=2000, total reinvertido=3000, cobrado=5000 => 2000 disponible.
  // La ganancia esperada era solo 1600; con la regla anterior este costo de 1500 se rechazaba.
  const r = await api('POST', '/agregar-cliente', alta({
    precioCostoBruto: 1500, montoTotal: 2500, cuotaInicial: 500, cuotaMonto: 200, totalCuotas: 10,
    origenCapital: 'Reinversion'
  }));
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(db.productos.length, 3);
  assert.equal(rpcCalls[0].nombre, 'v_crear_cliente_con_capital');
  assert.equal(rpcCalls[0].args.p_origen_capital, 'Reinversion');
  const despues = await api('GET', '/resumen-financiero');
  assert.equal(despues.datos.capitalDisponible, 0);
  assert.equal(despues.datos.totalReinvertido, 4500);
  assert.equal(despues.datos.gananciaDisponible, 500);
});

test('Reinversión: con dinero cobrado disponible no permite usar Capital Abonado si sus aportes están agotados', async () => {
  resetDb({
    productos: [
      crearProducto({ id: 7321, origen_capital: 'Capital Abonado', precio_costo_bruto: 3000, capital_utilizado: 3000 }),
      crearProducto({ id: 7322, origen_capital: 'Reinversion', precio_costo_bruto: 1000, capital_utilizado: 1000 })
    ],
    aportes: [{ id: 1, monto: 1000 }],
    cobranzas: [{ id: 1, cuota: '5000' }]
  });
  const r = await api('POST', '/agregar-cliente', alta({
    precioCostoBruto: 1000, montoTotal: 2000, cuotaInicial: 500, cuotaMonto: 150, totalCuotas: 10,
    origenCapital: 'Capital Abonado'
  }));
  assert.equal(r.status, 400, JSON.stringify(r.datos));
  assert.match(r.datos.error, /Capital insuficiente.*disponible: 0\.00/i);
  assert.equal(db.productos.length, 2);
});
