'use strict';

// A-03: La Paz usa UTC-4 todo el año (no tiene horario de verano).
// Las fechas de cobranzas llegan de Supabase como "timestamp without time zone"
// y se guardaron en UTC; por eso, si no traen zona, se interpretan como UTC.

const ZONA_HORARIA = 'America/La_Paz';
const DESFASE_BOLIVIA_HORAS = -4;

const formateadorFecha = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

const formateadorHora = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_HORARIA,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
});

function interpretarUTC(valor) {
    if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : new Date(valor.getTime());
    if (typeof valor !== 'string' || !valor.trim()) return null;
    const texto = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null; // fecha sin hora: no es un instante
    let iso = texto.replace(' ', 'T');
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z';
    const fecha = new Date(iso);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function normalizarUTC(valor) {
    const fecha = interpretarUTC(valor);
    return fecha ? fecha.toISOString() : null;
}

function partesConFormato(formateador, valor) {
    const fecha = interpretarUTC(valor);
    if (!fecha) return null;
    const partes = {};
    for (const parte of formateador.formatToParts(fecha)) {
        if (parte.type !== 'literal') partes[parte.type] = parte.value;
    }
    return partes;
}

function fechaLocalISO(valor) {
    const partes = partesConFormato(formateadorFecha, valor);
    return partes ? `${partes.year}-${partes.month}-${partes.day}` : '';
}

function horaLocalHHMM(valor) {
    const partes = partesConFormato(formateadorHora, valor);
    return partes ? `${partes.hour}:${partes.minute}` : '';
}

function partesFechaLocal(valor) {
    const fecha = fechaLocalISO(valor);
    if (!fecha) return null;
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return { anio, mes, dia };
}

function esFechaLocalISO(valor) {
    const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor || ''));
    if (!coincidencia) return false;
    const [anio, mes, dia] = coincidencia.slice(1).map(Number);
    const comprobacion = new Date(Date.UTC(anio, mes - 1, dia));
    return comprobacion.getUTCFullYear() === anio
        && comprobacion.getUTCMonth() === mes - 1
        && comprobacion.getUTCDate() === dia;
}

// Un día local D en La Paz va de D 04:00 UTC inclusive a (D+1) 04:00 UTC
// exclusivo. Devuelve los dos extremos en ISO UTC listos para Supabase.
function rangoDiaLocal(fechaLocal) {
    if (!esFechaLocalISO(fechaLocal)) return null;
    const [anio, mes, dia] = fechaLocal.split('-').map(Number);
    const inicio = new Date(Date.UTC(anio, mes - 1, dia, -DESFASE_BOLIVIA_HORAS, 0, 0)).toISOString();
    const finExclusivo = new Date(Date.UTC(anio, mes - 1, dia + 1, -DESFASE_BOLIVIA_HORAS, 0, 0)).toISOString();
    return { inicio, finExclusivo };
}

function rangoMesLocal(anio, mes) {
    if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) return null;
    const mesSiguiente = mes === 12 ? 1 : mes + 1;
    const anioSiguiente = mes === 12 ? anio + 1 : anio;
    const desde = rangoDiaLocal(`${anio}-${String(mes).padStart(2, '0')}-01`);
    const hasta = rangoDiaLocal(`${anioSiguiente}-${String(mesSiguiente).padStart(2, '0')}-01`);
    if (!desde || !hasta) return null;
    return { inicio: desde.inicio, finExclusivo: hasta.inicio };
}

module.exports = {
    ZONA_HORARIA,
    interpretarUTC,
    normalizarUTC,
    fechaLocalISO,
    horaLocalHHMM,
    partesFechaLocal,
    esFechaLocalISO,
    rangoDiaLocal,
    rangoMesLocal
};
