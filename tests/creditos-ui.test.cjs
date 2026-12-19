'use strict';

// Interfaz de Cobranzas: próxima cuota, estado Pagado y envío de los campos
// del plan. Ejecuta el app.js real en un DOM simulado; no hay navegador ni
// conexión a Supabase.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cargarApp } = require('./helpers/app-dom-harness.cjs');

const root = path.resolve(__dirname, '..');

function pagos(estados, monto) {
  return estados.map((estado, indice) => ({ id: 9000 + indice, estadoCuota: estado, cuota: monto }));
}

function prepararResumen(app, datos, historial) {
  app.ejecutar(`
    clienteCargadoCI = ${JSON.stringify(datos.ci)};
    datosClienteActual = ${JSON.stringify(datos)};
    historialCompleto = ${JSON.stringify(historial)};
  `);
  app.contexto.actualizarResumenCliente();
}

test('Créditos UI: el formulario de cliente incluye la cuota inicial', () => {
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(html, /id="nc_cuota_inicial"[^>]*value="0"/);
  assert.match(html, /id="nc_cuota_inicial"[^>]*required/);
});

test('Créditos UI: la próxima cuota busca el primer faltante y entiende CUOTA N°1 sin espacio', () => {
  const app = cargarApp();
  const conHueco = [
    ...pagos(['CUOTA INICIAL'], 300),
    ...pagos(['CUOTA N° 1', 'CUOTA N° 2', 'CUOTA N° 3', 'CUOTA N° 4', 'CUOTA N° 5', 'CUOTA N° 6', 'CUOTA N° 8'], 300)
  ];
  assert.equal(app.contexto.obtenerProximaCuota(conHueco, 12, 1000), 'CUOTA N° 7');

  const sinEspacio = [...pagos(['CUOTA INICIAL'], 300), ...pagos(['CUOTA N°1', 'CUOTA N°2'], 300)];
  assert.equal(app.contexto.obtenerProximaCuota(sinEspacio, 3, 500), 'CUOTA N° 3');

  const completo = [...pagos(['CUOTA INICIAL'], 300), ...pagos(['CUOTA N° 1', 'CUOTA N° 2', 'CUOTA N° 3'], 300)];
  assert.equal(app.contexto.obtenerProximaCuota(completo, 3, 0), '', 'Si ya no hay saldo no debe sugerir otra cuota');
});

test('Créditos UI: al completar las cuotas con saldo pendiente no muestra Pagado', () => {
  const app = cargarApp();
  const datos = {
    ci: '7000001', cliente: 'CLIENTE DE PRUEBA', equipo: 'EQUIPO DE PRUEBA',
    totalCuotas: 11, cuotaMonto: 350, cuotaInicial: 350, montoTotal: 4363.20,
    fechaInicio: '2026-05-25', fechaFin: '2027-04-25'
  };
  const historial = [...pagos(['CUOTA INICIAL'], 350), ...pagos(
    Array.from({ length: 11 }, (_, i) => 'CUOTA N° ' + (i + 1)), 350
  )];
  prepararResumen(app, datos, historial);
  const estado = app.getElementById('resumen_estado');
  assert.equal(estado.textContent, '⚠️ Saldo pendiente');
  assert.match(estado.className, /badge-danger/);
  assert.equal(app.getElementById('resumen_cuotas_pagadas').textContent, '11/11');
  assert.equal(app.getElementById('resumen_saldo_pendiente').textContent, '163.20 Bs.');
  assert.equal(app.getElementById('resumen_proxima_cuota').textContent, '—');
});

test('Créditos UI: un crédito cobrado íntegramente como cuota inicial queda Pagado', () => {
  const app = cargarApp();
  const datos = {
    ci: '7000002', cliente: 'CLIENTE DE PRUEBA', equipo: 'EQUIPO DE PRUEBA',
    totalCuotas: 1, cuotaMonto: 3900, cuotaInicial: 0, montoTotal: 3900,
    fechaInicio: '2026-10-29', fechaFin: '2026-10-29'
  };
  prepararResumen(app, datos, pagos(['CUOTA INICIAL'], 3900));
  assert.equal(app.getElementById('resumen_estado').textContent, '✅ Pagado');
  assert.equal(app.getElementById('resumen_cuotas_pagadas').textContent, '1/1');
  assert.equal(app.getElementById('resumen_saldo_pendiente').textContent, '0.00 Bs.');
  assert.equal(app.getElementById('resumen_proxima_cuota').textContent, '—');
});

test('Créditos UI: no permite registrar otro pago cuando el saldo ya es cero', async () => {
  const app = cargarApp();
  app.ejecutar(`
    clienteCargadoCI = '7000002';
    productoSeleccionadoId = 7002;
    datosClienteActual = { montoTotal: 3900 };
    historialCompleto = [{ cuota: 3900, estadoCuota: 'CUOTA INICIAL' }];
  `);
  app.getElementById('c_nombre').value = 'CLIENTE DE PRUEBA';
  app.getElementById('recibo_num').value = '000999';
  let envio = false;
  app.setFetchHandler(async () => {
    envio = true;
    return { ok: true, status: 200, json: async () => ({ mensaje: 'no debería ocurrir' }) };
  });
  await app.contexto.guardarRecibo();
  assert.equal(envio, false, 'No debe llamar a /guardar-recibo con saldo cero');
  assert.match(app.alertas.at(-1), /ya está pagado|no tiene saldo pendiente/i);
});

test('Créditos UI: editar envía la cuota inicial y los campos del plan, no solo costo/total/origen', async () => {
  const app = cargarApp();
  const datos = {
    id: 7001, ci: '9000001', cliente: 'CLIENTE DE PRUEBA', direccion: 'CALLE DE PRUEBA',
    telefono: '70000000', equipo: 'EQUIPO DE PRUEBA', marcaModelo: 'MARCA DE PRUEBA',
    imei: 'IMEI-DE-PRUEBA', totalCuotas: 10, cuotaMonto: 300, cuotaInicial: 0,
    montoTotal: 3500, fechaInicio: '2026-12-01', fechaFin: '2027-09-01',
    precioCostoBruto: 2500, ganancia: 1000, origenCapital: 'Capital Abonado', activo: true
  };
  app.ejecutar(`clienteCargadoCI = ${JSON.stringify(datos.ci)}; datosClienteActual = ${JSON.stringify(datos)};`);
  app.contexto.abrirModalEdicion();
  app.getElementById('nc_cuota_inicial').value = '600';
  app.getElementById('nc_cuotas').value = '11';
  app.getElementById('nc_monto').value = '260';
  app.getElementById('nc_monto_total').value = '3500';
  app.getElementById('nc_costo_bruto').value = '2500';
  app.getElementById('nc_origen').value = 'Capital Abonado';
  app.getElementById('nc_f_inicio').value = '2027-01-01';
  app.getElementById('nc_f_fin').value = '2027-11-01';

  let cuerpo = null;
  let ruta = null;
  app.setFetchHandler(async (url, options = {}) => {
    if (url.startsWith('/actualizar-cliente/')) {
      ruta = url;
      cuerpo = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ mensaje: 'ok', producto: {} }) };
    }
    return { ok: true, status: 200, json: async () => [] };
  });
  const submit = app.getElementById('formNuevoCliente').listeners.submit[0];
  assert.equal(typeof submit, 'function');
  await submit({ preventDefault() {} });

  assert.equal(ruta, '/actualizar-cliente/7001');
  assert.ok(cuerpo, 'Debe haberse enviado la actualización');
  assert.equal(cuerpo.cuotaInicial, 600);
  assert.equal(cuerpo.totalCuotas, 11);
  assert.equal(cuerpo.cuotaMonto, 260);
  assert.equal(cuerpo.fechaInicio, '2027-01-01');
  assert.equal(cuerpo.fechaFin, '2027-11-01');
});

test('Créditos UI: crear envía la cuota inicial junto con el plan', async () => {
  const app = cargarApp();
  app.ejecutar('productoEditandoId = null;');
  app.getElementById('nc_ci').value = '9000002';
  app.getElementById('nc_nombre').value = 'CLIENTE DE PRUEBA';
  app.getElementById('nc_direccion').value = 'CALLE DE PRUEBA';
  app.getElementById('nc_telefono').value = '70000000';
  app.getElementById('nc_equipo').value = 'EQUIPO DE PRUEBA';
  app.getElementById('nc_marca').value = 'MARCA DE PRUEBA';
  app.getElementById('nc_imei').value = 'IMEI-DE-PRUEBA';
  app.getElementById('nc_cuotas').value = '10';
  app.getElementById('nc_f_inicio').value = '2027-01-05';
  app.getElementById('nc_f_fin').value = '2027-11-05';
  app.getElementById('nc_monto').value = '300';
  app.getElementById('nc_cuota_inicial').value = '500';
  app.getElementById('nc_monto_total').value = '3500';
  app.getElementById('nc_costo_bruto').value = '2500';
  app.getElementById('nc_origen').value = 'Capital Abonado';

  let cuerpo = null;
  app.setFetchHandler(async (url, options = {}) => {
    if (url === '/agregar-cliente') {
      cuerpo = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ mensaje: 'ok' }) };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'sin cliente' }) };
  });
  const submit = app.getElementById('formNuevoCliente').listeners.submit[0];
  await submit({ preventDefault() {} });

  assert.ok(cuerpo, 'Debe haberse enviado el alta');
  assert.equal(cuerpo.cuotaInicial, 500);
  assert.equal(cuerpo.totalCuotas, 10);
  assert.equal(cuerpo.cuotaMonto, 300);
});
