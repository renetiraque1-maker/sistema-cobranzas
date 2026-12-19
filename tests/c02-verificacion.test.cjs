'use strict';

// C-02/A-01: la verificación pública firmada muestra la constancia completa,
// escapada como texto y nunca como HTML. Usa el servidor Express real con
// Supabase simulado. No se conecta a Supabase ni modifica datos.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));
const { rutaVerificacionRecibo } = require(path.join(root, 'lib', 'verificacion.js'));

// Secreto solo de prueba: se fija antes de cargar server.js. dotenv no pisa
// variables ya definidas en process.env.
process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-c02';
process.env.VERIFICACION_MAX_INTENTOS = '100';

const XSS = '<img src=x onerror="globalThis.__xss=1">';

const recibo = {
  id: 9001,
  num_recibo: XSS,
  cliente: XSS,
  ci: XSS,
  cuota: XSS,
  estado_cuota: XSS,
  fecha: '2026-12-19T12:00:00.000Z',
  mes: XSS
};

const consultas = [];

const fakeSupabase = {
  from(tabla) {
    const q = {
      tabla,
      filtro: null,
      select() { return q; },
      eq(columna, valor) { q.filtro = { columna, valor }; return q; },
      async single() {
        consultas.push({ tabla: q.tabla, filtro: q.filtro });
        if (q.tabla === 'cobranzas' && q.filtro && q.filtro.columna === 'id' && q.filtro.valor === recibo.id) {
          return { data: { ...recibo }, error: null };
        }
        return { data: null, error: { message: 'sin fila' } };
      }
    };
    return q;
  },
  auth: {
    async getUser() { return { data: { user: null }, error: { message: 'no usado' } }; }
  }
};

// Reemplaza db.js antes de cargar server.js: no hay conexión real.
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
let url;

before(async () => {
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  url = 'http://127.0.0.1:' + server.address().port + rutaVerificacionRecibo(recibo.id);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('C-02/A-01: /verificar/:id firmado escapa los datos (no devuelve HTML inoculado)', async () => {
  const r = await fetch(url);
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.equal(consultas.length, 1);
  assert.equal(html.includes(XSS), false, 'El payload no debe llegar crudo al HTML');
  assert.equal(html.includes('<img src=x'), false, 'No debe existir una etiqueta img inyectada');
  assert.ok(html.includes('&lt;img src=x onerror=&quot;globalThis.__xss=1&quot;&gt;'), 'Los datos deben verse como texto literal escapado');
  // Los campos de texto maliciosos deben quedar escapados, no solo el primero.
  assert.ok((html.match(/&lt;img src=x onerror=&quot;globalThis\.__xss=1&quot;&gt;/g) || []).length >= 5);

  // C-02 / CSP: cabecera estricta, sin scripts inline ni eval.
  const csp = r.headers.get('content-security-policy') || '';
  assert.ok(csp.length > 0, 'Debe enviarse Content-Security-Policy');
  const directivas = {};
  for (const parte of csp.split(';')) {
    const [nombre, ...valores] = parte.trim().split(/\s+/);
    if (nombre) directivas[nombre] = valores.join(' ');
  }
  assert.equal(directivas['script-src-attr'], "'none'");
  assert.equal(directivas['object-src'], "'none'");
  assert.equal(directivas['frame-ancestors'], "'none'");
  assert.ok((directivas['script-src'] || '').includes("'self'"), 'script-src debe permitir solo scripts propios y CDN');
  assert.equal(/'unsafe-inline'|'unsafe-eval'/.test(directivas['script-src'] || ''), false, 'script-src no debe permitir inline ni eval');
  assert.match(directivas['connect-src'] || '', /example\.invalid/, 'connect-src debe incluir la URL de Supabase configurada');
});
