'use strict';

// C-02: los datos de recibos/clientes/catálogo deben mostrarse como texto en
// todas las tablas de Cobranzas. Ejecuta el app.js real en un DOM simulado.
// No hay navegador, red ni Supabase real.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cargarApp } = require('./helpers/app-dom-harness.cjs');

const XSS = '<img src=x onerror="globalThis.__xss=1">';
const ESCAPADO = '&lt;img src=x onerror=&quot;globalThis.__xss=1&quot;&gt;';

function sinHtmlInoculado(html, donde) {
  assert.equal(html.includes('<img src=x'), false, donde + ': se inyectó una etiqueta HTML cruda');
  assert.ok(html.includes(ESCAPADO), donde + ': el dato debe aparecer como texto escapado');
}

test('C-02: renderizarTabla (historial de cobranzas) escapa todos los campos', () => {
  const app = cargarApp();
  const lista = [{ id: 101, num_recibo: XSS, fecha: '2026-12-19T12:00:00.000Z', mes: XSS, estadoCuota: XSS, cuota: XSS, cliente: XSS, ci: XSS }];
  app.ejecutar('historialCompleto = ' + JSON.stringify(lista));
  app.contexto.renderizarTabla(lista);
  const html = app.getElementById('tablaHistorial').innerHTML;
  sinHtmlInoculado(html, 'historial');
  // Los botones de PDF/WhatsApp no deben llevar el objeto completo del recibo dentro del atributo.
  assert.equal(html.includes('onclick="generarPDF('), false, 'No debe volver a incrustar el recibo en un handler inline');
});

test('C-02: los botones de historial siguen funcionando con listeners delegados', async () => {
  const app = cargarApp();
  const lista = [{ id: 101, num_recibo: 'R-101', fecha: new Date().toISOString(), mes: 'diciembre', estadoCuota: 'CUOTA N° 1', cuota: 100 }];
  app.ejecutar('historialCompleto = ' + JSON.stringify(lista));
  app.contexto.renderizarTabla(lista);
  const tbody = app.getElementById('tablaHistorial');
  const listener = (tbody.listeners.click || [])[0];
  assert.ok(listener, 'La tabla debe tener su listener delegado');

  const llamadas = [];
  app.contexto.generarPDF = async (texto) => { llamadas.push(['pdf', JSON.parse(texto).num_recibo]); };
  app.contexto.enviarWhatsApp = async (texto) => { llamadas.push(['whatsapp', JSON.parse(texto).num_recibo]); };
  app.contexto.eliminarCobranza = async (id) => { llamadas.push(['eliminar', id]); };
  const clic = (accion, id) => listener({ target: { closest: () => ({ dataset: { accion, id } }) } });

  await clic('pdf', '101');
  await clic('whatsapp', '101');
  await clic('eliminar', '101');
  assert.deepEqual(llamadas, [
    ['pdf', 'R-101'],
    ['whatsapp', 'R-101'],
    ['eliminar', 101]
  ]);
});

test('C-02: el extracto escapa número de recibo, mes y estado', () => {
  const app = cargarApp();
  const item = { id: 102, num_recibo: XSS, fecha: '2026-12-19T12:00:00.000Z', mes: XSS, estadoCuota: XSS, cuota: '100.50' };
  app.ejecutar('clienteCargadoCI = "123"; historialCompleto = ' + JSON.stringify([item]));
  app.getElementById('c_nombre').value = XSS;
  app.getElementById('c_direccion').value = XSS;
  app.getElementById('c_equipo').value = XSS;
  app.getElementById('c_marca').value = XSS;
  app.contexto.abrirExtracto();
  sinHtmlInoculado(app.getElementById('extractoTbody').innerHTML, 'extracto');
});

test('C-02: el reporte general escapa cliente, CI, recibo, mes y estado', () => {
  const app = cargarApp();
  app.ejecutar('reporteFiltrados = ' + JSON.stringify([
    { num_recibo: XSS, cliente: XSS, ci: XSS, fecha: '2026-12-19T12:00:00.000Z', mes: XSS, estadoCuota: XSS, cuota: '10' }
  ]));
  app.contexto.mostrarReporte();
  sinHtmlInoculado(app.getElementById('reporteTbody').innerHTML, 'reporte');
});

test('C-02: la lista de deudores escapa cliente, CI, equipo y marca', () => {
  const app = cargarApp();
  app.contexto.mostrarDeudores([
    { cliente: XSS, ci: XSS, equipo: XSS, marcaModelo: XSS, cuotaMonto: '25' }
  ]);
  sinHtmlInoculado(app.getElementById('deudoresTbody').innerHTML, 'deudores');
});

test('C-02: los aportes de capital escapan inversionista, fecha y observación', async () => {
  const app = cargarApp();
  app.setFetchHandler(async () => ({
    ok: true,
    status: 200,
    json: async () => [{ inversionista: XSS, monto: '100', fecha: XSS, observacion: XSS }]
  }));
  await app.contexto.cargarAportes();
  const fila = app.getElementById('tablaAportes').children[0];
  assert.ok(fila, 'Debe haberse creado una fila de aporte');
  sinHtmlInoculado(fila.innerHTML, 'aportes');
});

test('C-02: el catálogo y la proforma escapan modelo, tipo y accesorios', async () => {
  const app = cargarApp();
  app.dispararDomContentLoaded();
  const catalogo = [{
    id: 'cat-' + XSS,
    equipo: XSS,
    nombre_modelo: XSS,
    accesorios: XSS + ', ' + XSS,
    especificaciones: XSS
  }];
  app.setFetchHandler(async (url) => {
    if (url.includes('/catalogo/listar')) {
      return { ok: true, status: 200, json: async () => catalogo };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });

  await app.contexto.cargarListaCatalogo();
  sinHtmlInoculado(app.getElementById('tablaCatalogo').innerHTML, 'tabla de catálogo');
  sinHtmlInoculado(app.getElementById('cat_equipo_select').innerHTML, 'selector de tipo');
  sinHtmlInoculado(app.getElementById('lista_modelos').innerHTML, 'datalist de modelos');

  await app.contexto.abrirModalNuevaProforma();
  sinHtmlInoculado(app.getElementById('prof_categoria').innerHTML, 'categorías de proforma');

  app.getElementById('prof_categoria').value = XSS;
  app.contexto.filtrarModelosProforma();
  sinHtmlInoculado(app.getElementById('prof_modelo').innerHTML, 'modelos de proforma');

  app.getElementById('prof_modelo').value = catalogo[0].id;
  app.contexto.cargarAccesoriosProforma();
  sinHtmlInoculado(app.getElementById('prof_accesorios_list').innerHTML, 'accesorios de proforma');

  // La delegación del catálogo debe seguir abriendo la edición con el id real.
  const tbody = app.getElementById('tablaCatalogo');
  const listener = (tbody.listeners.click || [])[0];
  assert.ok(listener, 'La tabla de catálogo debe tener su listener delegado');
  let editado = null;
  app.contexto.editarCatalogo = (id) => { editado = id; };
  listener({
    target: {
      closest: () => ({
        getAttribute: (nombre) => nombre === 'data-accion-catalogo' ? 'editar' : catalogo[0].id
      })
    }
  });
  assert.equal(editado, catalogo[0].id);
});
