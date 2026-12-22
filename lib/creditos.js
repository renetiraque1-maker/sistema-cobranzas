'use strict';

// Reglas de integridad para los créditos de Cobranzas.
// Se usan en el servidor; las fórmulas no dependen de la interfaz.

function redondear2(valor) {
    return Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
}

function calcularUltimaCuota({ montoTotal, cuotaInicial = 0, cuotaMonto, totalCuotas }) {
    return redondear2(
        Number(montoTotal)
        - Number(cuotaInicial)
        - (Number(totalCuotas) - 1) * Number(cuotaMonto)
    );
}

// El plan puede tener una última cuota distinta para absorber el redondeo.
// Se rechaza lo imposible: cuotas no positivas, cantidades inválidas o un plan
// cuyas cuotas ya superan lo que el cliente debe.
function validarPlanCredito({ montoTotal, cuotaInicial = 0, cuotaMonto, totalCuotas }) {
    const total = Number(montoTotal);
    const inicial = cuotaInicial === undefined || cuotaInicial === null || cuotaInicial === ''
        ? 0
        : Number(cuotaInicial);
    const cuota = Number(cuotaMonto);
    const cantidad = Number(totalCuotas);

    if (!Number.isFinite(total) || total <= 0) return 'El monto total debe ser mayor a 0.';
    if (!Number.isInteger(cantidad) || cantidad < 1) {
        return 'El total de cuotas debe ser un número entero mayor a 0.';
    }
    if (!Number.isFinite(cuota) || cuota <= 0) return 'El monto de la cuota debe ser mayor a 0.';
    if (!Number.isFinite(inicial) || inicial < 0) return 'La cuota inicial no puede ser negativa.';
    if (inicial >= total) return 'La cuota inicial debe ser menor al monto total del crédito.';

    const ultimaCuota = calcularUltimaCuota({
        montoTotal: total,
        cuotaInicial: inicial,
        cuotaMonto: cuota,
        totalCuotas: cantidad
    });
    if (ultimaCuota <= 0) {
        return 'El plan de cuotas supera el saldo del crédito. Revisa la cuota inicial, el monto de la cuota y el número de cuotas.';
    }
    return null;
}

// Al cambiar de origen se debe respaldar el costo COMPLETO del crédito con el
// nuevo origen. Si el origen no cambia, solo se necesita respaldar el aumento.
function capitalRequerido(costoActual, costoNuevo, origenActual, origenNuevo) {
    const actual = Number(costoActual) || 0;
    const nuevo = Number(costoNuevo) || 0;
    if (origenActual === origenNuevo) return redondear2(Math.max(0, nuevo - actual));
    return redondear2(Math.max(0, nuevo));
}

// Regla del contrato de referencia: las cuotas mensuales se pagan entre los
// días 7 y 10 de cada mes. Para deuda vencida tomamos el día 10 como límite.
// Si el crédito empieza después del día 10, la primera cuota vence al mes
// siguiente. No se usa fecha_fin para esto porque hay fechas históricas que
// no coinciden con el calendario de pagos.
const DIA_VENCIMIENTO_CUOTA = 10;

function parsearFechaSimple(valor) {
    const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor || '').trim());
    if (!r) return null;
    const anio = Number(r[1]), mes = Number(r[2]), dia = Number(r[3]);
    const f = new Date(Date.UTC(anio, mes - 1, dia));
    if (f.getUTCFullYear() !== anio || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== dia) return null;
    return { anio, mes, dia };
}

function primerVencimiento(fechaInicio) {
    const inicio = parsearFechaSimple(fechaInicio);
    if (!inicio) return null;
    let anio = inicio.anio;
    let mes = inicio.mes;
    if (inicio.dia > DIA_VENCIMIENTO_CUOTA) {
        mes += 1;
        if (mes > 12) { mes = 1; anio += 1; }
    }
    return { anio, mes, dia: DIA_VENCIMIENTO_CUOTA };
}

// Devuelve la fecha del mes en que vence una cuota concreta (1 = primera).
function vencimientoCuota(fechaInicio, numeroCuota) {
    const numero = Number(numeroCuota);
    if (!Number.isInteger(numero) || numero < 1) return null;
    const primero = primerVencimiento(fechaInicio);
    if (!primero) return null;
    const indice = primero.anio * 12 + (primero.mes - 1) + (numero - 1);
    const anio = Math.floor(indice / 12);
    const mes = (indice % 12) + 1;
    return {
        anio, mes, dia: DIA_VENCIMIENTO_CUOTA,
        fechaVencimiento: `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(DIA_VENCIMIENTO_CUOTA).padStart(2, '0')}`
    };
}

// Cantidad de cuotas mensuales ya exigibles a la fecha local de hoy,
// limitada al total de cuotas del crédito. Devuelve null si el plan no se
// puede interpretar (fecha o número de cuotas inválido).
function cuotasExigiblesAlDia({ fechaInicio, totalCuotas, hoy }) {
    const total = Number(totalCuotas);
    if (!Number.isInteger(total) || total <= 0) return null;
    const primero = primerVencimiento(fechaInicio);
    const actual = parsearFechaSimple(hoy);
    if (!primero || !actual) return null;
    let cantidad = (actual.anio - primero.anio) * 12 + (actual.mes - primero.mes) + 1;
    if (actual.dia < DIA_VENCIMIENTO_CUOTA) cantidad -= 1;
    return Math.max(0, Math.min(total, cantidad));
}

// Deuda vencida = inicial + cuotas ya exigibles × cuota mensual − todo lo
// pagado. Si el cliente pagó por adelantado, el resultado se limita a cero.
function calcularDeudaVencida({ fechaInicio, totalCuotas, cuotaMonto, cuotaInicial = 0, totalPagado = 0, hoy }) {
    const cuotas = cuotasExigiblesAlDia({ fechaInicio, totalCuotas, hoy });
    if (cuotas === null) return null;
    const montoCuota = Number(cuotaMonto);
    const inicial = Number(cuotaInicial) || 0;
    const pagado = Number(totalPagado) || 0;
    if (!Number.isFinite(montoCuota)) return null;
    return Math.max(0, redondear2(inicial + cuotas * montoCuota - pagado));
}

// Desglose de meses vencidos impagos. Los pagos disponibles se aplican primero
// a la cuota inicial y luego a las cuotas más antiguas (FIFO). Cada elemento
// indica el número de cuota, año, mes, fecha de vencimiento y saldo de ese mes.
function mesesVencidosImpagos({ fechaInicio, totalCuotas, cuotaMonto, cuotaInicial = 0, totalPagado = 0, hoy }) {
    const cuotas = cuotasExigiblesAlDia({ fechaInicio, totalCuotas, hoy });
    const montoCuota = Number(cuotaMonto);
    if (cuotas === null || !Number.isFinite(montoCuota) || montoCuota <= 0) return null;
    const inicial = Number(cuotaInicial) || 0;
    const pagado = Number(totalPagado) || 0;
    let disponible = Math.max(0, pagado - inicial);
    const pendientes = [];
    for (let numero = 1; numero <= cuotas; numero++) {
        const aplicado = Math.min(disponible, montoCuota);
        disponible = Math.max(0, disponible - aplicado);
        const montoPendiente = Math.max(0, redondear2(montoCuota - aplicado));
        if (montoPendiente > 0.009) {
            const vencimiento = vencimientoCuota(fechaInicio, numero);
            pendientes.push({
                numero, anio: vencimiento.anio, mes: vencimiento.mes,
                dia: vencimiento.dia, fechaVencimiento: vencimiento.fechaVencimiento,
                montoPendiente
            });
        }
    }
    return pendientes;
}

module.exports = {
    redondear2, calcularUltimaCuota, validarPlanCredito, capitalRequerido,
    DIA_VENCIMIENTO_CUOTA, cuotasExigiblesAlDia, calcularDeudaVencida,
    vencimientoCuota, mesesVencidosImpagos
};
