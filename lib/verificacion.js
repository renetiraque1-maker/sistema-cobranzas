'use strict';

// A-01: enlaces de verificación no adivinables y datos minimizados.
// La firma es un HMAC-SHA256 del id del recibo. La clave se deriva de un
// secreto del servidor (VERIFICACION_SECRET o, si no existe, la service role
// key que ya usa el backend). Nunca se envía la clave al navegador.

const crypto = require('node:crypto');

const PREFIJO_FIRMA = 'recibo:';
const PREFIJO_FIRMA_CORTA = 'recibo-corto-v1:';
const DOMINIO_CLAVE = 'verificacion-recibo-v1|';
const BYTES_FIRMA_CORTA = 16;

function obtenerClave(env = process.env) {
  const secreto = env.VERIFICACION_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secreto) {
    throw new Error('Falta VERIFICACION_SECRET (o SUPABASE_SERVICE_ROLE_KEY) para firmar los enlaces de verificación.');
  }
  return crypto.createHash('sha256').update(DOMINIO_CLAVE + secreto).digest();
}

function crearFirmaRecibo(id, clave = obtenerClave()) {
  return crypto.createHmac('sha256', clave).update(PREFIJO_FIRMA + String(id)).digest('hex');
}

function firmaValidaRecibo(id, firma, clave = obtenerClave()) {
  if (typeof firma !== 'string' || !/^[a-f0-9]{64}$/i.test(firma)) return false;
  const esperada = Buffer.from(crearFirmaRecibo(id, clave), 'hex');
  const recibida = Buffer.from(firma.toLowerCase(), 'hex');
  return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida);
}

// Enlace corto para compartir por WhatsApp y para el QR nuevo. Conserva la
// protección del enlace: la segunda parte es un HMAC-SHA256 truncado a 128
// bits, con una clave distinta de la firma larga. El ID va en base36.
function crearFirmaReciboCorta(id, clave = obtenerClave()) {
    return crypto.createHmac('sha256', clave)
        .update(PREFIJO_FIRMA_CORTA + String(id))
        .digest().subarray(0, BYTES_FIRMA_CORTA).toString('base64url');
}

function crearTokenRecibo(id, clave = obtenerClave()) {
    const numero = Number(id);
    if (!Number.isSafeInteger(numero) || numero <= 0) throw new Error('Id de recibo inválido');
    return numero.toString(36) + '.' + crearFirmaReciboCorta(numero, clave);
}

function idDesdeTokenRecibo(token, clave = obtenerClave()) {
    if (typeof token !== 'string' || token.length > 48) return null;
    const coincide = /^([1-9a-z][0-9a-z]{0,12})\.([A-Za-z0-9_-]{22})$/.exec(token);
    if (!coincide) return null;
    const id = parseInt(coincide[1], 36);
    if (!Number.isSafeInteger(id) || id <= 0 || id.toString(36) !== coincide[1]) return null;
    const esperada = Buffer.from(crearFirmaReciboCorta(id, clave));
    const recibida = Buffer.from(coincide[2]);
    if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return null;
    return id;
}

function rutaVerificacionRecibo(id, clave = obtenerClave()) {
    return '/r/' + crearTokenRecibo(id, clave);
}

module.exports = {
    obtenerClave,
    crearFirmaRecibo,
    firmaValidaRecibo,
    crearFirmaReciboCorta,
    crearTokenRecibo,
    idDesdeTokenRecibo,
    rutaVerificacionRecibo
};
