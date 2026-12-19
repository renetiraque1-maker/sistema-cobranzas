'use strict';

// A-01: enlaces de verificación no adivinables y datos minimizados.
// La firma es un HMAC-SHA256 del id del recibo. La clave se deriva de un
// secreto del servidor (VERIFICACION_SECRET o, si no existe, la service role
// key que ya usa el backend). Nunca se envía la clave al navegador.

const crypto = require('node:crypto');

const PREFIJO_FIRMA = 'recibo:';
const DOMINIO_CLAVE = 'verificacion-recibo-v1|';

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

function rutaVerificacionRecibo(id, clave = obtenerClave()) {
  return '/verificar/' + encodeURIComponent(String(id)) + '?firma=' + crearFirmaRecibo(id, clave);
}

module.exports = {
  obtenerClave,
  crearFirmaRecibo,
  firmaValidaRecibo,
  rutaVerificacionRecibo
};
