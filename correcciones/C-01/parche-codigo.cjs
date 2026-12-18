'use strict';

// Genera una copia parcheada de routes/ventas.js SIN tocar el archivo real.
// Uso: node parche-codigo.cjs <raizProyecto> <archivoSalida>

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HASH_ORIGINAL_ESPERADO = '68ee3ef5040d7813224b327fc278328a70d3dcf36213fbf370e6aa5fbb81dd8b';
const INICIO = '  // POST /ventas - nace PENDIENTE, guarda pago_recibido y cambio\n';
const SIGUIENTE = '  // POST /ventas/:id/aprobar - SUPER o USUARIO marcan rendida\n';

function sha256(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

function construir(projectRoot) {
  const rutaVentas = path.join(projectRoot, 'routes', 'ventas.js');
  const rutaHandler = path.join(__dirname, 'handler-ventas.js');
  const original = fs.readFileSync(rutaVentas, 'utf8');
  const hashOriginal = sha256(original);

  if (hashOriginal !== HASH_ORIGINAL_ESPERADO) {
    throw new Error(
      'routes/ventas.js no coincide con la versión base revisada (994b99b). ' +
      'No se aplicó ningún cambio. Hash actual: ' + hashOriginal
    );
  }

  const inicio = original.indexOf(INICIO);
  const siguiente = original.indexOf(SIGUIENTE, inicio + INICIO.length);
  if (inicio < 0 || siguiente < 0 || original.indexOf(INICIO, inicio + 1) >= 0) {
    throw new Error('No se encontró exactamente una vez el bloque del handler POST /ventas.');
  }

  const handler = fs.readFileSync(rutaHandler, 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '\n');
  const handlerBloque = handler + '\n';

  const parcheado = original.slice(0, inicio) + handlerBloque + original.slice(siguiente);
  const hashParcheado = sha256(parcheado);

  if (!parcheado.includes("rpc('v_crear_venta_con_pago'") ||
      parcheado.includes("rpc('v_crear_venta'") ||
      /(?:^|[,{\s])pago_recibido\s*:\s*pagoCliente(?:[,\s}]|$)/m.test(handler)) {
    throw new Error('El contenido generado no cumple las comprobaciones estructurales esperadas.');
  }

  return { original, parcheado, hashOriginal, hashParcheado };
}

if (require.main === module) {
  try {
    const [, , projectRoot, salida] = process.argv;
    if (!projectRoot || !salida) {
      throw new Error('Uso: node parche-codigo.cjs <raizProyecto> <archivoSalida>');
    }
    const r = construir(path.resolve(projectRoot));
    fs.writeFileSync(path.resolve(salida), r.parcheado, 'utf8');
    process.stdout.write(JSON.stringify({ hashOriginal: r.hashOriginal, hashParcheado: r.hashParcheado }) + '\n');
  } catch (e) {
    process.stderr.write('ERROR: ' + e.message + '\n');
    process.exit(1);
  }
}

module.exports = { construir, sha256, HASH_ORIGINAL_ESPERADO };
