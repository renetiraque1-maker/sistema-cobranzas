'use strict';

// C-02 / CSP: controles de la vista de Cobranzas sin atributos onclick/oninput.
// Los botones usan data-control="<funcionGlobal>" y aqui se despachan.
(function () {
  function ejecutarControl(evento) {
    const elemento = evento.target && evento.target.closest ? evento.target.closest('[data-control]') : null;
    if (!elemento) return;
    const nombre = elemento.getAttribute('data-control');
    const funcion = window[nombre];
    if (typeof funcion !== 'function') {
      console.error('Control sin funcion:', nombre);
      return;
    }
    funcion.call(elemento, evento);
  }

  function iniciarControles() {
    document.addEventListener('click', ejecutarControl);

    const porId = (id) => document.getElementById(id);

    const buscarCi = porId('buscar_ci');
    if (buscarCi) {
      buscarCi.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') window.buscarCliente();
      });
    }

    const cuota = porId('c_cuota');
    if (cuota) cuota.addEventListener('input', () => window.actualizarMontoLiteral(cuota.value));

    const buscarHistorial = porId('buscar_historial');
    if (buscarHistorial) buscarHistorial.addEventListener('keyup', () => window.filtrarHistorial());

    const tipoEquipo = porId('cat_equipo_select');
    if (tipoEquipo) tipoEquipo.addEventListener('change', () => window.cambiarTipoEquipo(tipoEquipo.value));

    const categoria = porId('prof_categoria');
    if (categoria) categoria.addEventListener('change', () => window.filtrarModelosProforma());

    const modelo = porId('prof_modelo');
    if (modelo) modelo.addEventListener('change', () => window.cargarAccesoriosProforma());

    ['prof_precio_base', 'prof_porcentaje', 'prof_cuota_inicial', 'prof_num_cuotas'].forEach((id) => {
      const campo = porId(id);
      if (!campo) return;
      campo.addEventListener('input', () => window.calcularProforma());
      campo.addEventListener('focus', () => campo.select());
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciarControles);
  else iniciarControles();
})();
