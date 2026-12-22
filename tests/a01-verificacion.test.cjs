'use strict';

// A-01: la verificación pública exige un enlace firmado, no devuelve nada sin
// firma y limita los intentos. Con firma válida muestra la constancia completa
// (decisión del propietario). Usa el servidor Express real con Supabase
// simulado; no hay red externa ni cambios en producción.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dbPath = require.resolve(path.join(root, 'db.js'));
const serverPath = require.resolve(path.join(root, 'server.js'));

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-a01';
process.env.VERIFICACION_MAX_INTENTOS = '12';

const verificacion = require(path.join(root, 'lib', 'verificacion.js'));

const recibo = {
  id: 9001,
  num_recibo: '000151',
  cliente: 'Ana Pérez Secreta',
  ci: '7654321',
  cuota: '125.50',
  estado_cuota: 'CUOTA N° 7',
  fecha: '2026-12-19T12:00:00.000Z'
};

const consultas = [];

const fakeSupabase = {
  from(tabla) {
    const q = {
      tabla,
      filtros: {},
      columnas: '',
      select(columnas = '*') { q.columnas = columnas; return q; },
      eq(columna, valor) { q.filtros[columna] = valor; return q; },
      order() { return q; },
      limit() { return q; },
      async single() {
        consultas.push({ tabla, tipo: 'single', filtros: { ...q.filtros }, columnas: q.columnas });
        if (tabla === 'cobranzas' && q.filtros.id === recibo.id) {
          return { data: { ...recibo }, error: null };
        }
        if (tabla === 'profiles' && q.filtros.id === 'user-1') {
          return { data: { role: 'USUARIO' }, error: null };
        }
        return { data: null, error: { message: 'sin fila' } };
      },
      then(resolve, reject) {
        consultas.push({ tabla, tipo: 'lista', filtros: { ...q.filtros }, columnas: q.columnas });
        let data = [];
        if (tabla === 'cobranzas') {
          data = [recibo].filter(r => !q.filtros.ci || String(r.ci) === String(q.filtros.ci));
        }
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      }
    };
    return q;
  },
  auth: {
    async getUser(token) {
      if (token === 'token-de-prueba') return { data: { user: { id: 'user-1' } }, error: null };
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
let urlFirmada;

before(async () => {
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  urlFirmada = base + verificacion.rutaVerificacionRecibo(recibo.id);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('A-01: la firma HMAC detecta manipulación y no sirve para otro id', () => {
  const firma = verificacion.crearFirmaRecibo(recibo.id);
  assert.equal(verificacion.firmaValidaRecibo(recibo.id, firma), true);
  assert.equal(verificacion.firmaValidaRecibo(recibo.id + 1, firma), false);
  const alterada = firma.slice(0, -1) + (firma.endsWith('0') ? '1' : '0');
  assert.equal(verificacion.firmaValidaRecibo(recibo.id, alterada), false);
  assert.equal(verificacion.firmaValidaRecibo(recibo.id, 'no-es-hex'), false);
  assert.equal(verificacion.firmaValidaRecibo(recibo.id, undefined), false);
  // Enlace corto nuevo: HMAC de 128 bits e ID en base36. El enlace largo sigue
  // disponible para los QR ya impresos.
  const token = verificacion.crearTokenRecibo(recibo.id);
  assert.match(token, /^[1-9a-z][0-9a-z]{0,12}\.[A-Za-z0-9_-]{22}$/);
  assert.equal(verificacion.idDesdeTokenRecibo(token), recibo.id);
  const tokenAlterado = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  assert.equal(verificacion.idDesdeTokenRecibo(tokenAlterado), null);
  assert.equal(verificacion.idDesdeTokenRecibo('no-es-un-token'), null);
  assert.equal(verificacion.firmaValidaRecibo(recibo.id, verificacion.crearFirmaRecibo(recibo.id)), true);
});

test('A-01: /verificar sin firma (links viejos incluidos) devuelve 404 y no consulta la base', async () => {
  consultas.length = 0;
  for (const ruta of ['/verificar/9001', '/verificar/000151']) {
    const r = await fetch(base + ruta);
    const html = await r.text();
    assert.equal(r.status, 404, ruta + ' no debe mostrar datos sin firma');
    assert.match(html, /Verificación no disponible/);
    assert.equal(html.includes('Ana Pérez Secreta'), false);
    assert.equal(html.includes('7654321'), false);
    assert.equal(html.includes('125.50'), false);
  }
  assert.equal(consultas.length, 0, 'No debe hacerse ninguna consulta a cobranzas sin firma válida');
});

test('A-01: con firma válida muestra la constancia completa que reconoce el cliente', async () => {
  consultas.length = 0;
  const r = await fetch(urlFirmada);
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(html, /Pago Verificado/);
  assert.ok(html.includes('000151'), 'Recibo completo');
  assert.ok(html.includes('Ana Pérez Secreta'), 'Nombre del cliente');
  assert.ok(html.includes('7654321'), 'CI del cliente');
  assert.ok(html.includes('125.50'), 'Monto completo');
  assert.ok(html.includes('CUOTA N° 7'), 'Estado/cuota');
  assert.ok(html.includes('19/12/2026'), 'Fecha local visible');
  assert.equal(html.includes('Cliente:'), true);
  assert.equal(html.includes('C.I.:'), true);
  assert.equal(html.includes('Recibo N°:'), true);
  assert.equal(html.includes('••••'), false, 'La constancia ya no debe estar enmascarada');
  // Vista previa de WhatsApp: título, descripción e imagen de marca.
  assert.match(html, /property="og:title" content="Pago verificado \| Recibo N° 000151"/);
  assert.match(html, /property="og:image" content="https:\/\/sistema-cobranzas-gy7v\.onrender\.com\/og-pago-verificado\.png\?v=1"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /property="og:url" content="https:\/\/sistema-cobranzas-gy7v\.onrender\.com\/r\/[0-9a-z]+\.[A-Za-z0-9_-]{22}"/);
  // Se consultan los campos de la constancia completa.
  assert.equal(consultas.length, 1);
  assert.equal(consultas[0].tabla, 'cobranzas');
  assert.equal(consultas[0].columnas, 'id, num_recibo, cliente, ci, cuota, estado_cuota, fecha');
});

test('A-01: firma alterada, ausente o de otro id devuelve 404 antes de consultar la base', async () => {
  consultas.length = 0;
  const firma = verificacion.crearFirmaRecibo(recibo.id);
  const alterada = firma.slice(0, -1) + (firma.endsWith('0') ? '1' : '0');
  const intentos = [
    base + '/verificar/' + recibo.id + '?firma=' + alterada,
    base + '/verificar/' + recibo.id + '?firma=',
    base + '/verificar/' + (recibo.id + 1) + '?firma=' + firma,
    base + '/verificar/no-numerico?firma=' + firma,
    base + '/r/tokeninvalido',
    base + verificacion.rutaVerificacionRecibo(recibo.id).replace(/\.[^.]+$/, '.' + 'A'.repeat(22))
  ];
  for (const url of intentos) {
    const r = await fetch(url);
    assert.equal(r.status, 404);
    const html = await r.text();
    assert.match(html, /Verificación no disponible/);
    assert.equal(html.includes('Ana Pérez Secreta'), false);
  }
  assert.equal(consultas.length, 0);
});

test('A-01: una firma válida para un recibo inexistente no revela datos (404)', async () => {
  consultas.length = 0;
  const r = await fetch(base + verificacion.rutaVerificacionRecibo(999999));
  assert.equal(r.status, 404);
  const html = await r.text();
  assert.match(html, /Verificación no disponible/);
  assert.equal(consultas.length, 1);
});

test('A-01: el historial autenticado entrega verificacion_path firmado y el enlace funciona', async () => {
  const r = await fetch(base + '/historial/' + recibo.ci, {
    headers: { Authorization: 'Bearer token-de-prueba' }
  });
  assert.equal(r.status, 200);
  const datos = await r.json();
  assert.equal(Array.isArray(datos), true);
  assert.equal(datos.length, 1);
  const firmado = datos[0].verificacion_path;
  assert.equal(typeof firmado, 'string');
  assert.match(firmado, /^\/r\/[0-9a-z]+\.[A-Za-z0-9_-]{22}$/);
  assert.equal(firmado, verificacion.rutaVerificacionRecibo(recibo.id));

  const r2 = await fetch(base + firmado);
  assert.equal(r2.status, 200);
  const html = await r2.text();
  assert.match(html, /Pago Verificado/);
  assert.equal(html.includes('Ana Pérez Secreta'), true);
  assert.equal(html.includes('7654321'), true);
});

test('A-01: el enlace largo anterior sigue funcionando para los QR ya impresos', async () => {
  const legado = base + '/verificar/' + recibo.id + '?firma=' + verificacion.crearFirmaRecibo(recibo.id);
  const r = await fetch(legado);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Pago Verificado/);
  assert.ok(html.includes('000151'));
});

test('A-01: la imagen de vista previa de WhatsApp existe, mide 1200x630 y se sirve sin sesión', async () => {
  const r = await fetch(base + '/og-pago-verificado.png?v=1');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') || '', /^image\/png/);
  const bytes = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(bytes.readUInt32BE(16), 1200);
  assert.equal(bytes.readUInt32BE(20), 630);
  assert.ok(bytes.length < 5 * 1024 * 1024, 'WhatsApp admite imágenes de hasta 5 MB');
});

test('A-01: el QR del recibo usa verificacion_path y ya no arma el enlace con num_recibo', () => {
  const js = fs.readFileSync(path.join(root, 'public', 'js', 'app.js'), 'utf8');
  assert.ok(js.includes('item.verificacion_path'), 'El PDF debe leer el enlace firmado que entrega la API');
  assert.ok(js.includes('new URL(rutaVerificacion, window.location.origin).href'), 'El QR debe resolver el enlace firmado');
  assert.equal(/text:\s*"https:\/\/sistema-cobranzas-gy7v\.onrender\.com\/verificar\/"\s*\+\s*String\(item\.num_recibo/.test(js), false, 'No debe volver a usar el número de recibo como enlace público');
});

test('A-01: después de 12 intentos por IP la verificación responde 429', async () => {
  let bloqueado = false;
  for (let i = 0; i < 20; i++) {
    const r = await fetch(base + '/verificar/9001');
    if (r.status === 429) { bloqueado = true; break; }
  }
  assert.equal(bloqueado, true, 'El limitador debe bloquear intentos repetidos con HTTP 429');
});
