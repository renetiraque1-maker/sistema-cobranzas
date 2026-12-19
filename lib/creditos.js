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

module.exports = { redondear2, calcularUltimaCuota, validarPlanCredito, capitalRequerido };
