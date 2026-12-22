'use strict';

// El botón de WhatsApp comparte el enlace firmado del recibo, no el PDF.
// Ejecuta el app.js real en el DOM simulado; no abre WhatsApp ni usa red.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cargarApp } = require('./helpers/app-dom-harness.cjs');

process.env.VERIFICACION_SECRET = 'secreto-solo-de-prueba-whatsapp';
const verificacion = require(path.join(__dirname, '..', 'lib', 'verificacion.js'));

const ORIGEN = 'https://sistema-cobranzas-gy7v.onrender.com';
const rutaCorta = verificacion.rutaVerificacionRecibo(9001);
const recibo = {
  id: 9001,
  num_recibo: '000151',
  cliente: 'MARCELO MOJICA ESPINOZA',
  telefono: '71234567',
  cuota: '350',
  mes: 'diciembre',
  estadoCuota: 'CUOTA INICIAL',
  fecha: '2026-12-22T04:13:06.000Z',
  verificacion_path: rutaCorta
};

test('WhatsApp: mensaje corto con el enlace del QR, sin descargar ni pedir el PDF', async () => {
  const app = cargarApp();
  app.contexto.location.origin = ORIGEN;
  let pdfDescargado = false;
  let abierta = null;
  app.contexto.generarPDF = async () => { pdfDescargado = true; };
  app.contexto.window.open = (url, target) => {
    abierta = { url, target };
    return { closed: false };
  };

  await app.contexto.enviarWhatsApp(JSON.stringify(recibo));
  assert.equal(pdfDescargado, false, 'Compartir por WhatsApp no debe descargar el PDF');
  assert.ok(abierta, 'Debe abrir WhatsApp inmediatamente, sin esperar a una descarga');
  assert.equal(abierta.target, '_blank');
  const urlWA = new URL(abierta.url);
  assert.equal(urlWA.origin, 'https://wa.me');
  assert.equal(urlWA.pathname, '/59171234567');
  const texto = urlWA.searchParams.get('text');
  const enlace = ORIGEN + rutaCorta;
  assert.match(enlace, /^https:\/\/sistema-cobranzas-gy7v\.onrender\.com\/r\/[0-9a-z]+\.[A-Za-z0-9_-]{22}$/);
  assert.ok(texto.includes(enlace), 'Debe incluir el enlace corto firmado del QR');
  assert.ok(texto.includes('*MARCELO MOJICA ESPINOZA*'));
  assert.ok(texto.includes('*Bs 350.00*'));
  assert.equal(/adjunt|archivo PDF|📎/i.test(texto), false, 'No debe pedir adjuntar ningún archivo');
  assert.ok(texto.split('\n').filter(Boolean).length <= 6, 'El mensaje debe ser corto');
  assert.ok(texto.length < 400, 'El mensaje no debe volver a ser un bloque largo');
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  assert.equal(codigo.includes('adjunte el archivo PDF'), false);
});

test('WhatsApp: no abre ni comparte enlaces ausentes, mal formados o de otro dominio', async () => {
  const app = cargarApp();
  app.contexto.location.origin = ORIGEN;
  let abierto = false;
  app.contexto.window.open = () => { abierto = true; return {}; };
  for (const ruta of [undefined, '', 'https://ejemplo.invalid/r/token', '/r/token-mal-formado', '/verificar/9001?firma=abc']) {
    await app.contexto.enviarWhatsApp(JSON.stringify({ ...recibo, verificacion_path: ruta }));
    assert.equal(abierto, false, 'No debe abrir WhatsApp con ruta: ' + String(ruta));
    assert.match(app.alertas.at(-1), /enlace de verificación/i);
  }
});

test('WhatsApp: sin teléfono abre el selector de contactos y acepta el enlace largo anterior', async () => {
  const app = cargarApp();
  app.contexto.location.origin = ORIGEN;
  let abierta = null;
  app.contexto.window.open = (url) => { abierta = { url }; return {}; };
  const legado = '/verificar/9001?firma=' + verificacion.crearFirmaRecibo(9001);
  await app.contexto.enviarWhatsApp(JSON.stringify({ ...recibo, telefono: '', verificacion_path: legado }));
  assert.ok(abierta);
  const urlWA = new URL(abierta.url);
  assert.equal(urlWA.origin, 'https://api.whatsapp.com');
  assert.equal(urlWA.pathname, '/send');
  assert.ok(urlWA.searchParams.get('text').includes(ORIGEN + legado));
});
