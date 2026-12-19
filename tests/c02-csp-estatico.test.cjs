'use strict';

// C-02 / CSP: comprueba que las vistas ya no dependan de scripts ni handlers
// inline (la CSP estricta los bloquearía).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const leer = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('C-02 CSP: las vistas HTML no tienen handlers inline ni bloques <script> sin src', () => {
  for (const archivo of ['public/index.html', 'public/ventas.html', 'public/login.html']) {
    const html = leer(archivo);
    const tags = html.match(/<[^>]+>/g) || [];
    const conHandler = tags.filter(tag => /\son[a-z]+\s*=/i.test(tag));
    assert.deepEqual(conHandler, [], archivo + ' todavía tiene handlers inline');
    assert.equal(/<script(?![^>]*\bsrc\s*=)[^>]*>/i.test(html), false, archivo + ' todavía tiene un script inline');
  }
  const index = leer('public/index.html');
  const login = leer('public/login.html');
  assert.match(index, /<script src="js\/controles-cobranzas\.js" defer><\/script>/);
  assert.match(login, /<script src="js\/login\.js"><\/script>/);
  const ventas = leer('public/ventas.html');
  for (const id of ['btnIrCobranzas', 'btnSalirVentas', 'posSearch', 'btnConfirmarVenta', 'btnLimpiarCarrito', 'btnNuevoProd', 'btnFiltrarHistorial', 'invSearch', 'btnActualizarReportes']) {
    assert.ok(ventas.includes('id="' + id + '"'), 'ventas.html debe conservar el id ' + id);
  }
});

test('C-02 CSP: los JS activos no generan atributos on* inline en sus plantillas', () => {
  for (const archivo of ['public/js/app.js', 'public/js/ventas.js', 'public/js/login.js', 'public/js/controles-cobranzas.js']) {
    const js = leer(archivo);
    const handlers = js.match(/\son(?:click|change|input|keyup|keydown|focus|submit|error|load)\s*=\s*["'`]/gi) || [];
    assert.deepEqual(handlers, [], archivo + ' todavía genera handlers inline');
  }
});

test('C-02 CSP: todos los data-control de Cobranzas apuntan a funciones globales y los campos especiales existen', () => {
  const { cargarApp } = require('./helpers/app-dom-harness.cjs');
  const html = leer('public/index.html');
  const app = cargarApp();
  app.dispararDomContentLoaded();
  const nombres = [...new Set([...html.matchAll(/data-control="([^"]+)"/g)].map(m => m[1]))];
  assert.ok(nombres.length >= 30, 'Debe haber controles data-control en la vista');
  const faltantes = nombres.filter(nombre => typeof app.contexto[nombre] !== 'function');
  assert.deepEqual(faltantes, [], 'data-control sin función global: ' + faltantes.join(', '));
  for (const id of ['buscar_ci', 'c_cuota', 'buscar_historial', 'cat_equipo_select', 'prof_categoria', 'prof_modelo', 'prof_precio_base', 'prof_porcentaje', 'prof_cuota_inicial', 'prof_num_cuotas', 'nc_cuota_inicial']) {
    assert.ok(html.includes('id="' + id + '"'), 'Falta el id especial ' + id);
  }
});
