'use strict';

// Regresión del zoom en Ventas de Repuestos: viewport que permite zoom táctil,
// controles de 16 px en móvil para evitar el auto-zoom de iOS y encabezado que
// se acomoda dentro del ancho sin ensanchar la página.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/ventas.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/css/ventas.css'), 'utf8');

function mediaBlocks(consulta) {
  const bloques = [];
  let desde = 0;
  while (true) {
    const inicio = css.indexOf('@media ' + consulta, desde);
    if (inicio < 0) break;
    const apertura = css.indexOf('{', inicio);
    let nivel = 0;
    for (let i = apertura; i < css.length; i++) {
      if (css[i] === '{') nivel++;
      else if (css[i] === '}') {
        nivel--;
        if (nivel === 0) { bloques.push(css.slice(apertura + 1, i)); desde = i + 1; break; }
      }
    }
  }
  assert.ok(bloques.length > 0, 'Falta el bloque @media ' + consulta);
  return bloques;
}

test('Ventas móvil: el viewport permite el zoom táctil', () => {
  const r = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i);
  assert.ok(r, 'Falta la etiqueta meta viewport');
  const partes = r[1].split(',').map(p => p.trim());
  assert.ok(partes.includes('width=device-width'));
  assert.ok(partes.includes('initial-scale=1.0'));
  assert.equal(partes.some(p => /^(maximum-scale|user-scalable)/i.test(p)), false,
    'Ventas no debe bloquear el zoom táctil con maximum-scale ni user-scalable');
});

test('Ventas móvil: todos los controles miden al menos 16 px para evitar el auto-zoom de iOS', () => {
  const bloque = mediaBlocks('(max-width: 980px)').find(b => b.includes('font-size: 16px'));
  assert.ok(bloque, 'Falta el bloque de 16 px para controles en móvil');
  assert.match(bloque, /font-size:\s*16px\s*;/);
  for (const selector of ['.form-group input', '.form-group select', '.search-bar input', '.cart-table input.qty', 'select', 'textarea']) {
    assert.ok(bloque.includes(selector), 'Falta ' + selector + ' en la regla móvil de 16 px');
  }
});

test('Ventas móvil: encabezado y pestañas caben a 360 px sin ensanchar la página', () => {
  assert.match(css, /\.topbar \.user-info \{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.topbar \.user-info #userEmail \{[^}]*overflow-wrap:\s*anywhere/);
  const bloque = mediaBlocks('(max-width: 600px)')[0];
  assert.match(bloque, /\.topbar \.brand \{[^}]*flex:\s*0 0 100%/);
  assert.match(bloque, /\.topbar \.user-info \{[^}]*flex:\s*0 0 100%/);
  assert.match(bloque, /\.tabs \{[^}]*gap:\s*2px/);
  assert.match(bloque, /\.tab-btn \{[^}]*padding:\s*12px 8px/);
  assert.match(bloque, /touch-action:\s*manipulation/);
});
