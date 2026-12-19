'use strict';

// Pruebas de M-01 sin navegador ni red:
//  - leen la vista real public/ventas.html;
//  - ejecutan public/js/ventas.js en un DOM simulado mínimo;
//  - comprueban que los tres controles rotos quedaron conectados a su carga.
// No usa Supabase, ni servidor, ni datos reales.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'ventas.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'public', 'js', 'ventas.js'), 'utf8');

test('M-01: todos los handlers inline de Ventas apuntan a funciones existentes', () => {
  const handlers = [...html.matchAll(/\bon[a-z]+\s*=\s*"([^"]*)"/g)].map(m => m[1]);
  const usados = new Set();
  for (const h of handlers) {
    for (const m of h.matchAll(/window\.(ventas[A-Za-z0-9_]+)\s*\(/g)) usados.add(m[1]);
  }
  const definidos = new Set([...js.matchAll(/window\.(ventas[A-Za-z0-9_]+)\s*=/g)].map(m => m[1]));
  const faltantes = [...usados].filter(n => !definidos.has(n));
  assert.deepEqual(
    faltantes,
    [],
    'La vista llama funciones window.ventas* que no existen: ' + faltantes.join(', ')
  );
});

test('M-01: Filtrar historial, Buscar inventario y Actualizar reportes llaman a la API', async () => {
  // DOM simulado: cada id es un elemento con listeners propios.
  const elements = new Map();
  const toasts = [];
  function getElementById(id) {
    if (!elements.has(id)) {
      const listeners = new Map();
      elements.set(id, {
        id,
        value: '',
        innerHTML: '',
        textContent: '',
        style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        listeners,
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        getAttribute() { return null; }
      });
    }
    return elements.get(id);
  }

  const fetchCalls = [];
  async function fakeFetch(url) {
    const href = String(url);
    fetchCalls.push(href);
    let data = [];
    if (href.indexOf('/api/ventas/reportes/resumen') === 0) data = {};
    return { ok: true, status: 200, json: async () => data };
  }

  const documentListeners = {};

  const documentObj = {
    getElementById,
    addEventListener(type, fn) {
      (documentListeners[type] || (documentListeners[type] = [])).push(fn);
    },
    createElement() {
      let texto = '';
      return {
        className: '',
        set textContent(v) { texto = String(v); toasts.push(texto); },
        get textContent() { return texto; },
        remove() {}
      };
    },
    body: { appendChild() {} }
  };

  const sandbox = {
    document: documentObj,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: fakeFetch,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console
  };
  // Igual que en el navegador: window === globalThis y los window.ventas* son
  // accesibles sin prefijo. init() queda esperando una sesión que nunca
  // resuelve, así que las pruebas no dependen de login ni de Supabase.
  sandbox.window = sandbox;
  sandbox.location = { href: '' };
  sandbox.supabase = {
    createClient: () => ({
      auth: {
        getSession: () => new Promise(() => {}),
        signOut: async () => {}
      }
    })
  };
  vm.runInNewContext(js, sandbox, { filename: 'public/js/ventas.js' });

  async function trigger(id, type) {
    const el = getElementById(id);
    const listeners = el.listeners.get(type) || [];
    assert.ok(
      listeners.length > 0,
      'El control #' + id + ' debe tener un listener "' + type + '" (sin handler inline)'
    );
    for (const fn of listeners) await fn({ target: el });
  }

  function lastUrl() {
    assert.ok(fetchCalls.length > 0, 'El control debe llamar a la API');
    return new URL(fetchCalls[fetchCalls.length - 1], 'http://localhost');
  }

  // 1) Botón "Filtrar" de Historial
  getElementById('histQ').value = 'V-000123';
  getElementById('histEstado').value = 'pendiente';
  getElementById('histDesde').value = '2026-12-01';
  getElementById('histHasta').value = '2026-12-19';
  await trigger('btnFiltrarHistorial', 'click');
  let u = lastUrl();
  assert.equal(u.pathname, '/api/ventas/ventas');
  assert.equal(u.searchParams.get('q'), 'V-000123');
  assert.equal(u.searchParams.get('estado'), 'pendiente');
  assert.equal(u.searchParams.get('desde'), '2026-12-01');
  assert.equal(u.searchParams.get('hasta'), '2026-12-19');
  assert.deepEqual(toasts, [], 'No debe mostrarse un toast de error: ' + toasts.join(' | '));

  // 2) Buscador de Inventario (oninput)
  getElementById('invSearch').value = 'filtro demO';
  await trigger('invSearch', 'input');
  u = lastUrl();
  assert.equal(u.pathname, '/api/ventas/productos');
  assert.equal(u.searchParams.get('q'), 'filtro demO');
  assert.deepEqual(toasts, [], 'No debe mostrarse un toast de error: ' + toasts.join(' | '));

  // 3) Botón "Actualizar" de Reportes
  getElementById('repDesde').value = '2026-12-01';
  getElementById('repHasta').value = '2026-12-19';
  await trigger('btnActualizarReportes', 'click');
  u = lastUrl();
  assert.equal(u.pathname, '/api/ventas/reportes/resumen');
  assert.equal(u.searchParams.get('desde'), '2026-12-01');
  assert.equal(u.searchParams.get('hasta'), '2026-12-19');
  assert.deepEqual(toasts, [], 'No debe mostrarse un toast de error: ' + toasts.join(' | '));

  // 4) C-02 / CSP: las acciones generadas por data-ventas-accion se delegan sin onclick.
  const clickDelegado = (documentListeners.click || [])[0];
  assert.ok(clickDelegado, 'Debe existir el listener delegado de clicks de Ventas');
  const atributos = { 'data-ventas-accion': 'ver-detalle', 'data-id': '9' };
  await clickDelegado({ target: { closest: () => ({ getAttribute: (nombre) => atributos[nombre] || null }) } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(fetchCalls.includes('/api/ventas/ventas/9'), 'ver-detalle debe llamar a la API con el id de la venta');
  assert.ok(getElementById('modalContent').innerHTML.includes('Venta'), 'Debe abrirse el modal de detalle');
  assert.deepEqual(toasts, [], 'La acción delegada no debe producir errores: ' + toasts.join(' | '));
});
