// ============================================================
    // CONFIGURACIí“N SUPABASE (CLIENTE)
    // ============================================================
    const SUPABASE_URL = 'https://jzphjuzluogyciyzlkad.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_KJIcDOUmiiaJV-pzZImeCg_o21_C01D';
    const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    // C-02: escapa datos antes de insertarlos en HTML (texto y atributos).
    function escapeHtml(valor) {
        return String(valor == null ? '' : valor)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }
    function redondearDosDecimales(valor) {
        return Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
    }
    // Misma regla que lib/creditos.js. La última cuota puede absorber el
    // redondeo, pero el plan no puede ser negativo ni superar el crédito.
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
        const ultimaCuota = redondearDosDecimales(total - inicial - (cantidad - 1) * cuota);
        if (ultimaCuota <= 0) {
            return 'El plan de cuotas supera el saldo del crédito. Revisa la cuota inicial, el monto de la cuota y el número de cuotas.';
        }
        return null;
    }
    function calcularTotalPagado(historial) {
        return (historial || []).reduce((sum, item) => sum + (parseFloat(item.cuota) || 0), 0);
    }
    function calcularSaldoPendiente(historial, montoTotal) {
        return redondearDosDecimales((parseFloat(montoTotal) || 0) - calcularTotalPagado(historial));
    }
    function numeroCuotaDeEstado(estado) {
        const texto = String(estado || '').trim().toUpperCase();
        if (texto === 'CUOTA INICIAL') return 0;
        // Acepta "CUOTA N° 1" y "CUOTA N°1" (hay recibos guardados sin espacio).
        const coincidencia = texto.match(/^CUOTA\s*N\s*[°º]\s*(\d+)$/);
        return coincidencia ? Number(coincidencia[1]) : null;
    }
    // A-03: fechas visibles y valores por defecto se calculan en La Paz,
    // independientemente de la zona horaria configurada en el navegador.
    function fechaLocalISO(valor = new Date()) {
        const fecha = valor instanceof Date ? valor : new Date(valor);
        if (Number.isNaN(fecha.getTime())) return '';
        const partes = {};
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(fecha).forEach(parte => {
            if (parte.type !== 'literal') partes[parte.type] = parte.value;
        });
        return `${partes.year}-${partes.month}-${partes.day}`;
    }
    function horaLocalHHMM(valor = new Date()) {
        const fecha = valor instanceof Date ? valor : new Date(valor);
        if (Number.isNaN(fecha.getTime())) return '';
        const partes = {};
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/La_Paz', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(fecha).forEach(parte => {
            if (parte.type !== 'literal') partes[parte.type] = parte.value;
        });
        return `${partes.hour}:${partes.minute}`;
    }
    // Enlace firmado del recibo (el mismo del QR). Solo se aceptan rutas
    // propias de verificación para no abrir dominios ajenos desde el mensaje.
    function enlaceVerificacionAbsoluto(item, origen = window.location.origin) {
        const ruta = String(item && item.verificacion_path || '').trim();
        const rutaCorta = /^\/r\/[1-9a-z][0-9a-z]{0,12}\.[A-Za-z0-9_-]{22}$/;
        const rutaAnterior = /^\/verificar\/[1-9]\d{0,15}\?firma=[a-fA-F0-9]{64}$/;
        if (!rutaCorta.test(ruta) && !rutaAnterior.test(ruta)) return '';
        try {
            const base = new URL(origen);
            const url = new URL(ruta, base);
            return url.origin === base.origin ? url.href : '';
        } catch (_) {
            return '';
        }
    }
    function construirMensajeWhatsApp(item, enlace) {
        const cliente = String(item.cliente || 'cliente')
            .replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim() || 'cliente';
        const monto = Number(item.cuota);
        const montoTexto = Number.isFinite(monto) ? monto.toFixed(2) : String(item.cuota || '').trim();
        return [
            '*INTEGRACIÓN TECNOLÓGICA*',
            `Hola, *${cliente}* 👋`,
            '',
            `Gracias por su pago de *Bs ${montoTexto}*.`,
            'Consulta su comprobante aquí:',
            enlace,
            '',
            '_Constancia digital de pago._'
        ].join('\n');
    }
    // Logo incrustado en Base64 para PDFs
    const LOGO_BASE64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg..."; // (Aquí va tu string gigante de base64)


    // ============================================================
    // HELPER: Carga logoidn.png como data URL (para jsPDF)
    // ============================================================
    async function cargarLogoPDF() {
        return new Promise((resolve) => {
            const logoImg = new Image();
            logoImg.onload = function() {
                const canvas = document.createElement('canvas');
                canvas.width = logoImg.width;
                canvas.height = logoImg.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(logoImg, 0, 0);
                resolve(canvas.toDataURL('image/png'));
            };
            logoImg.onerror = function() {
                console.warn('No se pudo cargar el logo, se continuará sin él.');
                resolve(null);
            };
            logoImg.src = '/logoidn.png';
        });
    }

    // ============================================================
    // AUTENTICACIí“N Y TOKEN
    // ============================================================
    async function getAccessToken() {
        const { data: { session } } = await supabaseClient.auth.getSession();
        return session?.access_token || null;
    }

    function getUserEmail() {
        return localStorage.getItem('userEmail') || 'Usuario';
    }

    function getUserRole() {
        return localStorage.getItem('userRole') || '';
    }
    if (getUserRole() === 'VENTAS') {
        window.location.replace('/ventas.html');
    }

    document.getElementById('userEmail').textContent = getUserEmail();
    const role = getUserRole();
    if (role) {
        document.getElementById('userRoleBadge').textContent = role;
        if (role === 'SUPER_USUARIO') {
            document.getElementById('btnCapital').style.display = 'inline-flex';
            document.getElementById('btnNuevoCliente').style.display = 'inline-flex';
            document.getElementById('btnRetirarGanancia').style.display = 'inline-flex';
            document.getElementById('btnEditar').style.display = 'inline-flex';
            document.getElementById('btnGestionarUsuarios').style.display = 'inline-flex';
            document.getElementById('btnCatalogo').style.display = 'inline-flex';
        }
        if (role === 'SUPER_USUARIO' || role === 'USUARIO') {
            if (!document.getElementById('btnVentas')) {
                const btnCatRef = document.getElementById('btnCatalogo');
                if (btnCatRef && btnCatRef.parentNode) {
                    const btnVentas = document.createElement('button');
                    btnVentas.id = 'btnVentas';
                    btnVentas.className = btnCatRef.className;
                    btnVentas.innerHTML = '<i class="fas fa-shopping-cart"></i> Ventas';
                    btnVentas.style.display = 'inline-flex';
                    btnVentas.addEventListener('click', function () { window.location.href = '/ventas.html'; });
                    btnCatRef.parentNode.insertBefore(btnVentas, btnCatRef.nextSibling);
                }
            }
        }
    }

    async function cerrarSesion() {
        try { await supabaseClient.auth.signOut(); } catch (e) { console.error('signOut:', e); }
        localStorage.removeItem('supabaseAccessToken');
        localStorage.removeItem('supabaseSession');
        localStorage.removeItem('userRole');
        localStorage.removeItem('userEmail');
        window.location.href = '/login.html';
    }

    (async function checkAuth() {
        const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();
        if (sessionError || !session) {
            window.location.href = '/login.html';
            return;
        }
        if (getUserRole() === 'VENTAS') {
            window.location.replace('/ventas.html');
            return;
        }
        try {
            const { data: { user }, error } = await supabaseClient.auth.getUser(session.access_token);
            if (error || !user) {
                await supabaseClient.auth.signOut();
                window.location.href = '/login.html';
            }
        } catch (e) {
            console.error('Error verificando sesion:', e);
            window.location.href = '/login.html';
        }
    })();

    // ============================================================
    // FETCH CON AUTENTICACIí“N
    // ============================================================
    async function fetchWithAuth(url, options = {}) {
        const token = await getAccessToken();
        if (!token) {
            await supabaseClient.auth.signOut();
            window.location.href = '/login.html';
            throw new Error('No autenticado');
        }
        const headers = { ...options.headers, 'Authorization': `Bearer ${token}` };
        const response = await fetch(url, { ...options, headers });
        if (response.status === 401) {
            await supabaseClient.auth.signOut();
            window.location.href = '/login.html';
            throw new Error('Sesion expirada');
        }
        return response;
    }

    // ============================================================
    // VARIABLES GLOBALES
    // ============================================================
    let historialCompleto = [];
    let datosClienteActual = {};
    let extractoDatos = {};
    let reporteDatos = [];
    let reporteFiltrados = [];
    let clienteCargadoCI = '';
    let productoSeleccionadoId = null;
    let productoEditandoId = null;
    let guardandoRecibo = false;

    // ============================================================
    // INICIALIZACIí“N
    // ============================================================
    window.onload = function() {
        obtenerSiguienteRecibo();
        colocarMesActual();
        const hoy = new Date();
        document.getElementById('reporte_fecha_desde').value = fechaLocalISO(new Date(hoy.getTime() - 30 * 86400000));
        document.getElementById('reporte_fecha_hasta').value = fechaLocalISO(hoy);
        document.getElementById('ret_fecha').value = fechaLocalISO(hoy);
        document.getElementById('ret_hora').value = horaLocalHHMM(hoy);
    };

    // ============================================================
    // FUNCIONES DE UTILIDAD
    // ============================================================
    function numeroALiteral(monto) {
        monto = parseFloat(monto);
        if (isNaN(monto) || monto <= 0) return '';
        const entero = Math.floor(monto);
        const centavos = Math.round((monto - entero) * 100);
        const strCentavos = (centavos < 10 ? '0' : '') + centavos;
        const Unidades = num => ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE'][num];
        const Decenas = num => {
            const d = Math.floor(num / 10);
            const u = num % 10;
            switch (d) {
                case 1: return ['DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE'][u];
                case 2: return u === 0 ? 'VEINTE' : 'VEINTI' + Unidades(u);
                case 3: return u === 0 ? 'TREINTA' : 'TREINTA Y ' + Unidades(u);
                case 4: return u === 0 ? 'CUARENTA' : 'CUARENTA Y ' + Unidades(u);
                case 5: return u === 0 ? 'CINCUENTA' : 'CINCUENTA Y ' + Unidades(u);
                case 6: return u === 0 ? 'SESENTA' : 'SESENTA Y ' + Unidades(u);
                case 7: return u === 0 ? 'SETENTA' : 'SETENTA Y ' + Unidades(u);
                case 8: return u === 0 ? 'OCHENTA' : 'OCHENTA Y ' + Unidades(u);
                case 9: return u === 0 ? 'NOVENTA' : 'NOVENTA Y ' + Unidades(u);
                default: return Unidades(u);
            }
        };
        const Centenas = num => {
            const c = Math.floor(num / 100);
            const resto = num % 100;
            if (num === 100) return 'CIEN';
            switch (c) {
                case 1: return 'CIENTO ' + Decenas(resto);
                case 2: return 'DOSCIENTOS ' + Decenas(resto);
                case 3: return 'TRESCIENTOS ' + Decenas(resto);
                case 4: return 'CUATROCIENTOS ' + Decenas(resto);
                case 5: return 'QUINIENTOS ' + Decenas(resto);
                case 6: return 'SEISCIENTOS ' + Decenas(resto);
                case 7: return 'SETECIENTOS ' + Decenas(resto);
                case 8: return 'OCHOCIENTOS ' + Decenas(resto);
                case 9: return 'NOVECIENTOS ' + Decenas(resto);
                default: return Decenas(resto);
            }
        };
        function convertirGrupo(num) { return num === 0 ? '' : Centenas(num); }
        let miles = Math.floor(entero / 1000);
        let unidades = entero % 1000;
        let texto = '';
        if (miles > 0) {
            texto += (miles === 1) ? 'MIL ' : convertirGrupo(miles) + ' MIL ';
        }
        if (unidades > 0 || entero === 0) {
            texto += convertirGrupo(unidades);
        }
        texto = texto.trim() || 'CERO';
        return `${texto} CON ${strCentavos}/100 BOLIVIANOS`;
    }

    function actualizarMontoLiteral(valor) {
        document.getElementById('c_literal').value = numeroALiteral(valor);
    }

    function colocarMesActual() {
        const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
        document.getElementById('c_mes').value = meses[Number(fechaLocalISO(new Date()).slice(5, 7)) - 1];
    }

    // ============================================================
    // CAPITAL E INVERSIONES
    // ============================================================
    function abrirModalCapital() {
        document.getElementById('modalCapital').style.display = 'flex';
        cargarAportes();
    }

    function cerrarModalCapital() {
        document.getElementById('modalCapital').style.display = 'none';
    }

    async function cargarAportes() {
        try {
            const res = await fetchWithAuth('/capital/aportes');
            const data = await res.json();
            const tbody = document.getElementById('tablaAportes');
            tbody.innerHTML = '';
            if (data.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#888;">No hay aportes registrados.</td></tr>';
                return;
            }
            data.forEach(ap => {
                const tr = document.createElement('tr');
                tr.innerHTML = `<td>${escapeHtml(ap.inversionista)}</td><td>${parseFloat(ap.monto).toFixed(2)}</td><td>${escapeHtml(ap.fecha)}</td><td>${escapeHtml(ap.observacion || '-')}</td>`;
                tbody.appendChild(tr);
            });
        } catch (error) {
            console.error('Error cargando aportes:', error);
        }
    }

    async function registrarAporte() {
        const inversionista = document.getElementById('cap_nombre').value.trim();
        const monto = document.getElementById('cap_monto').value;
        const fecha = document.getElementById('cap_fecha').value;
        const observacion = document.getElementById('cap_obs').value.trim();
        if (!inversionista || !monto || isNaN(monto) || parseFloat(monto) <= 0 || !fecha) {
            alert('Completa todos los campos obligatorios (nombre, monto, fecha).');
            return;
        }
        try {
            const res = await fetchWithAuth('/capital/aporte', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inversionista, monto, fecha, observacion })
            });
            const data = await res.json();
            if (res.ok) {
                alert('✅ Aporte registrado exitosamente.');
                document.getElementById('cap_nombre').value = '';
                document.getElementById('cap_monto').value = '';
                document.getElementById('cap_fecha').value = '';
                document.getElementById('cap_obs').value = '';
                cargarAportes();
            } else {
                alert(data.error || 'Error al registrar aporte.');
            }
        } catch (error) {
            alert('Error de conexión.');
            console.error(error);
        }
    }

    // ============================================================
    // CLIENTES Y PRODUCTOS
    // ============================================================
    function abrirModalCliente() {
        if (getUserRole() !== 'SUPER_USUARIO') {
            alert('No tienes permisos para registrar nuevos clientes.');
            return;
        }
        productoEditandoId = null;
        document.getElementById('nc_cuota_inicial').value = '0';
        document.querySelector('#modalCliente h3').innerHTML = '<i class="fas fa-user-plus"></i> Registrar Nuevo Cliente / Producto';
        const submitBtn = document.querySelector('#formNuevoCliente button[type="submit"]');
        submitBtn.innerHTML = '<i class="fas fa-save"></i> Guardar Cliente';
        document.getElementById('nc_ci').readOnly = false;

        document.getElementById('modalCliente').style.display = 'flex';
        const ci = document.getElementById('buscar_ci').value.trim();
        if (ci && /^\d+$/.test(ci)) {
            fetchWithAuth(`/buscar-cliente?ci=${encodeURIComponent(ci)}`)
                .then(res => { if (res.ok) return res.json(); return null; })
                .then(data => {
                    if (data && data.length > 0) {
                        const p = data[0];
                        document.getElementById('nc_ci').value = p.ci || '';
                        document.getElementById('nc_ci').readOnly = true;
                        document.getElementById('nc_nombre').value = p.cliente || '';
                        document.getElementById('nc_direccion').value = p.direccion || '';
                        document.getElementById('nc_equipo').value = '';
                        document.getElementById('nc_marca').value = '';
                        document.getElementById('nc_imei').value = '';
                        document.getElementById('nc_cuotas').value = '';
                        document.getElementById('nc_monto').value = '';
                        document.getElementById('nc_monto_total').value = '';
                        document.getElementById('nc_costo_bruto').value = '';
                        document.getElementById('nc_ganancia').value = '';
                    }
                })
                .catch(() => {});
        } else {
            document.getElementById('nc_ci').readOnly = false;
            document.getElementById('nc_ci').value = '';
            document.getElementById('nc_nombre').value = '';
            document.getElementById('nc_direccion').value = '';
        if(document.getElementById('nc_telefono')) document.getElementById('nc_telefono').value = '';
            document.getElementById('nc_equipo').value = '';
            document.getElementById('nc_marca').value = '';
            document.getElementById('nc_imei').value = '';
            document.getElementById('nc_cuotas').value = '';
            document.getElementById('nc_monto').value = '';
            document.getElementById('nc_monto_total').value = '';
            document.getElementById('nc_costo_bruto').value = '';
            document.getElementById('nc_ganancia').value = '';
        }
    }

    function cerrarModalCliente() {
        document.getElementById('modalCliente').style.display = 'none';
        productoEditandoId = null;
        document.getElementById('nc_ci').readOnly = false;
        document.querySelector('#modalCliente h3').innerHTML = '<i class="fas fa-user-plus"></i> Registrar Nuevo Cliente / Producto';
        const submitBtn = document.querySelector('#formNuevoCliente button[type="submit"]');
        submitBtn.innerHTML = '<i class="fas fa-save"></i> Guardar Cliente';
    }

    function abrirModalEdicion() {
        if (!clienteCargadoCI || !datosClienteActual) {
            alert('Primero selecciona un cliente.');
            return;
        }
        const p = datosClienteActual;
        document.getElementById('nc_ci').value = p.ci;
        document.getElementById('nc_ci').readOnly = true;
        document.getElementById('nc_nombre').value = p.cliente;
        document.getElementById('nc_direccion').value = p.direccion;
        if(document.getElementById('nc_telefono')) document.getElementById('nc_telefono').value = p.telefono || '';
        document.getElementById('nc_equipo').value = p.equipo;
        document.getElementById('nc_marca').value = p.marcaModelo;
        document.getElementById('nc_imei').value = p.imei;
        document.getElementById('nc_cuotas').value = p.totalCuotas;
        document.getElementById('nc_f_inicio').value = p.fechaInicio ? p.fechaInicio.split('T')[0] : '';
        document.getElementById('nc_f_fin').value = p.fechaFin ? p.fechaFin.split('T')[0] : '';
        document.getElementById('nc_monto').value = p.cuotaMonto;
        document.getElementById('nc_cuota_inicial').value = p.cuotaInicial == null ? '0' : p.cuotaInicial;
        document.getElementById('nc_monto_total').value = p.montoTotal;
        document.getElementById('nc_costo_bruto').value = p.precioCostoBruto || '';
        document.getElementById('nc_ganancia').value = p.ganancia || '0.00';
        document.getElementById('nc_origen').value = p.origenCapital || '';

        productoEditandoId = p.id;
        document.querySelector('#modalCliente h3').innerHTML = '<i class="fas fa-edit"></i> Editar Cliente / Producto';
        const submitBtn = document.querySelector('#formNuevoCliente button[type="submit"]');
        submitBtn.innerHTML = '<i class="fas fa-save"></i> Actualizar Cliente';

        document.getElementById('modalCliente').style.display = 'flex';
    }

    document.getElementById('nc_costo_bruto').addEventListener('input', calcularGanancia);
    document.getElementById('nc_monto_total').addEventListener('input', calcularGanancia);

    function calcularGanancia() {
        const costo = parseFloat(document.getElementById('nc_costo_bruto').value) || 0;
        const total = parseFloat(document.getElementById('nc_monto_total').value) || 0;
        const ganancia = total - costo;
        document.getElementById('nc_ganancia').value = ganancia > 0 ? ganancia.toFixed(2) : '0.00';
    }

    document.getElementById('formNuevoCliente').addEventListener('submit', async function(e) {
        e.preventDefault();

        if (productoEditandoId) {
            const costoBruto = parseFloat(document.getElementById('nc_costo_bruto').value) || 0;
            const montoTotal = parseFloat(document.getElementById('nc_monto_total').value) || 0;
            const origen = document.getElementById('nc_origen').value;

            if (costoBruto <= 0 || montoTotal <= 0) {
                alert('El precio costo bruto y el monto total deben ser mayores a 0.');
                return;
            }
            if (montoTotal <= costoBruto) {
                alert('El monto total a pagar debe ser mayor que el costo bruto para generar ganancia.');
                return;
            }
            if (!origen) {
                alert('Selecciona un origen de capital.');
                return;
            }
            const totalCuotas = Number(document.getElementById('nc_cuotas').value);
            const cuotaMonto = Number(document.getElementById('nc_monto').value);
            const cuotaInicial = Number(document.getElementById('nc_cuota_inicial').value || 0);
            const errorPlan = validarPlanCredito({ montoTotal, cuotaInicial, cuotaMonto, totalCuotas });
            if (errorPlan) {
                alert(errorPlan);
                return;
            }

            const payload = {
                precioCostoBruto: costoBruto,
                montoTotal: montoTotal,
                origenCapital: origen,
                telefono: document.getElementById('nc_telefono') ? document.getElementById('nc_telefono').value.trim() : '',
                totalCuotas: totalCuotas,
                cuotaMonto: cuotaMonto,
                cuotaInicial: cuotaInicial,
                fechaInicio: document.getElementById('nc_f_inicio').value,
                fechaFin: document.getElementById('nc_f_fin').value
            };

            try {
                const res = await fetchWithAuth(`/actualizar-cliente/${productoEditandoId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (res.ok) {
                    alert('✅ Cliente actualizado correctamente.');
                    cerrarModalCliente();
                    document.getElementById('buscar_ci').value = datosClienteActual.ci;
                    buscarCliente();
                } else {
                    alert(data.error || 'Error al actualizar.');
                }
            } catch (err) {
                alert('Error de conexión.');
                console.error(err);
            }
            return;
        }

        // ---- MODO CREACIí“N ----
        const ci = document.getElementById('nc_ci').value.trim();
        if (!/^\d+$/.test(ci)) {
            alert('El C.I. debe contener solo números.');
            return;
        }
        const costoBruto = parseFloat(document.getElementById('nc_costo_bruto').value) || 0;
        const montoTotal = parseFloat(document.getElementById('nc_monto_total').value) || 0;
        if (costoBruto <= 0 || montoTotal <= 0) {
            alert('El precio costo bruto y el monto total deben ser mayores a 0.');
            return;
        }
        if (montoTotal <= costoBruto) {
            alert('El monto total a pagar debe ser mayor que el costo bruto para generar ganancia.');
            return;
        }
        const origen = document.getElementById('nc_origen').value;
        if (!origen) {
            alert('Selecciona un origen de capital.');
            return;
        }
        const totalCuotas = Number(document.getElementById('nc_cuotas').value);
        const cuotaMonto = Number(document.getElementById('nc_monto').value);
        const cuotaInicial = Number(document.getElementById('nc_cuota_inicial').value || 0);
        const errorPlan = validarPlanCredito({ montoTotal, cuotaInicial, cuotaMonto, totalCuotas });
        if (errorPlan) {
            alert(errorPlan);
            return;
        }

        try {
            const resExistente = await fetchWithAuth(`/buscar-cliente?ci=${encodeURIComponent(ci)}`);
            let clienteExistente = null;
            if (resExistente.ok) {
                const data = await resExistente.json();
                if (data.length > 0) clienteExistente = data[0];
            }
            let nombreCliente = document.getElementById('nc_nombre').value.toUpperCase().trim();
            if (clienteExistente) {
                nombreCliente = clienteExistente.cliente;
                if (!confirm(`⚠️ El cliente ${nombreCliente} ya existe.\n\n¿Desea agregar un NUEVO PRODUCTO para este cliente?`)) return;
            }
            const nuevo = {
                ci: ci,
                cliente: nombreCliente,
                direccion: document.getElementById('nc_direccion').value.toUpperCase().trim(),
                equipo: document.getElementById('nc_equipo').value.toUpperCase().trim(),
        telefono: document.getElementById('nc_telefono') ? document.getElementById('nc_telefono').value.trim() : '',
                marcaModelo: document.getElementById('nc_marca').value.toUpperCase().trim(),
                imei: document.getElementById('nc_imei').value.trim(),
                totalCuotas: totalCuotas,
                fechaInicio: document.getElementById('nc_f_inicio').value,
                fechaFin: document.getElementById('nc_f_fin').value,
                cuotaMonto: cuotaMonto,
                cuotaInicial: cuotaInicial,
                montoTotal: montoTotal,
                precioCostoBruto: costoBruto,
                origenCapital: origen
            };

            const res = await fetchWithAuth('/agregar-cliente', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(nuevo)
            });
            const data = await res.json();
            if (res.ok) {
                alert(data.mensaje || '✅ Registrado exitosamente.');
                document.getElementById('formNuevoCliente').reset();
                cerrarModalCliente();
                document.getElementById('buscar_ci').value = nuevo.ci;
                buscarCliente();
            } else {
                alert(data.error || 'Error al registrar.');
            }
        } catch (err) {
            alert('Error al conectar con el servidor.');
            console.error(err);
        }
    });

    // ============================================================
    // BUSCAR CLIENTE
    // ============================================================
    async function buscarCliente() {
        const query = document.getElementById('buscar_ci').value.trim();
        if (!query) return alert('Ingresa un C.I. o nombre');
        let url;
        if (/^\d+$/.test(query)) {
            url = `/buscar-cliente?ci=${encodeURIComponent(query)}`;
        } else {
            url = `/buscar-cliente?nombre=${encodeURIComponent(query)}`;
        }
        try {
            const res = await fetchWithAuth(url);
            if (!res.ok) {
                const errorData = await res.json();
                alert(errorData.error || 'Cliente no encontrado');
                return;
            }
            const productos = await res.json();
            if (productos.length === 0) {
                alert('No se encontraron clientes');
                return;
            }
            if (productos.length === 1) {
                document.getElementById('buscar_ci').value = productos[0].ci;
                cargarProductoCliente(productos[0]);
            } else {
                let mensaje = 'Se encontraron varios clientes:\n\n';
                productos.forEach((p, i) => {
                    mensaje += `${i+1}. ${p.cliente} - ${p.equipo} (CI: ${p.ci})\n`;
                });
                mensaje += '\nSelecciona el número correspondiente:';
                const seleccion = prompt(mensaje);
                if (!seleccion) return;
                const index = parseInt(seleccion) - 1;
                if (isNaN(index) || index < 0 || index >= productos.length) {
                    alert('Selección inválida');
                    return;
                }
                document.getElementById('buscar_ci').value = productos[index].ci;
                cargarProductoCliente(productos[index]);
            }
        } catch (err) {
            alert('Error al conectar con el servidor');
            console.error(err);
        }
    }

    function cargarProductoCliente(producto) {
        clienteCargadoCI = producto.ci;
        datosClienteActual = producto;
        productoSeleccionadoId = producto.id;

        document.getElementById('buscar_ci').value = producto.ci;
        document.getElementById('c_nombre').value = producto.cliente || '';
        document.getElementById('c_direccion').value = producto.direccion || '';
        document.getElementById('c_equipo').value = producto.equipo || '';
        document.getElementById('c_marca').value = producto.marcaModelo || '';
        document.getElementById('c_imei').value = producto.imei || '';

        const cuotaMonto = producto.cuotaMonto || '';
        document.getElementById('c_cuota').value = cuotaMonto;
        actualizarMontoLiteral(cuotaMonto);

        document.getElementById('estado_progreso').value = `📱 ${producto.equipo} | ${producto.marcaModelo} | Cuotas: ${producto.totalCuotas}`;
        colocarMesActual();
        cargarHistorial(producto.ci);

        document.getElementById('btnExtracto').style.display = 'inline-flex';
        document.getElementById('btnEliminar').style.display = 'inline-flex';
        document.getElementById('btnEditar').style.display = 'inline-flex';
    }

    // ============================================================
    // HISTORIAL, RESUMEN, COBRANZAS
    // ============================================================
    async function cargarHistorial(ci) {
        try {
            const res = await fetchWithAuth(`/historial/${ci}`);
            historialCompleto = await res.json();
            const saldoPendiente = calcularSaldoPendiente(historialCompleto, datosClienteActual.montoTotal);
            const proximaCuota = obtenerProximaCuota(historialCompleto, datosClienteActual.totalCuotas, saldoPendiente);
            document.getElementById('c_num_cuota').value = proximaCuota;
            renderizarTabla(historialCompleto);
            actualizarResumenCliente();
        } catch (e) {
            console.error(e);
        }
    }

    function obtenerProximaCuota(historial, totalCuotas, saldoPendiente) {
        if (Number(saldoPendiente) <= 0.009) return '';
        const pagos = historial || [];
        if (pagos.length === 0) return 'CUOTA INICIAL';
        if (pagos.some(item => String(item.estadoCuota || '').trim().toUpperCase() === 'PAGO AL CONTADO')) return '';

        const numerosPagados = new Set();
        let tieneInicial = false;
        for (const item of pagos) {
            const numero = numeroCuotaDeEstado(item.estadoCuota);
            if (numero === 0) tieneInicial = true;
            else if (numero !== null) numerosPagados.add(numero);
        }
        const cantidad = Number(totalCuotas) || 0;
        if (cantidad > 0) {
            // Buscar el primer faltante evita saltarse una cuota cuando un
            // recibo quedó mal numerado (por ejemplo, falta la 7 y existe la 8).
            for (let numero = 1; numero <= cantidad; numero++) {
                if (!numerosPagados.has(numero)) return `CUOTA N° ${numero}`;
            }
            return '';
        }
        if (!tieneInicial && numerosPagados.size === 0) return 'CUOTA INICIAL';
        return `CUOTA N° ${Math.max(0, ...numerosPagados) + 1}`;
    }

    function instalarAccionesHistorial() {
        const tbody = document.getElementById('tablaHistorial');
        if (!tbody || tbody.dataset.accionesInstaladas === '1') return;
        tbody.dataset.accionesInstaladas = '1';
        tbody.addEventListener('click', async (evento) => {
            const boton = evento.target && evento.target.closest ? evento.target.closest('button[data-accion]') : null;
            if (!boton) return;
            const id = boton.dataset.id;
            const item = historialCompleto.find(h => String(h.id) === id);
            if (!item) return;
            if (boton.dataset.accion === 'pdf') await generarPDF(JSON.stringify(item));
            else if (boton.dataset.accion === 'whatsapp') await enviarWhatsApp(JSON.stringify(item));
            else if (boton.dataset.accion === 'eliminar') await eliminarCobranza(item.id);
        });
    }

    function renderizarTabla(lista) {
        const tbody = document.getElementById('tablaHistorial');
        instalarAccionesHistorial();
        tbody.innerHTML = '';
        if (lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#888; padding: 20px;">
                <i class="fas fa-inbox" style="font-size:20px;display:block;margin-bottom:6px;"></i>No se encontraron registros de pago.</td></tr>`;
            return;
        }
        const hoy = new Date();
        lista.forEach((item) => {
            const f = new Date(item.fecha).toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
            const esHoy = fechaLocalISO(item.fecha) === fechaLocalISO(hoy);
            const id = escapeHtml(item.id);
            const botonEliminar = esHoy
                ? `<button class="btn btn-danger btn-small" data-accion="eliminar" data-id="${id}"><i class="fas fa-trash"></i></button>`
                : '';
            tbody.innerHTML += `
                <tr>
                    <td><strong>${escapeHtml(item.num_recibo || '000000')}</strong></td>
                    <td>${escapeHtml(f)}</td>
                    <td>${escapeHtml(item.mes || '-')}</td>
                    <td><span class="badge badge-info">${escapeHtml(item.estadoCuota || '-')}</span></td>
                    <td><strong>${escapeHtml(item.cuota)} Bs.</strong></td>
                    <td>
                        <div class="action-buttons" style="justify-content:center;">
                            <button class="btn btn-info btn-small" data-accion="pdf" data-id="${id}"><i class="fas fa-file-pdf"></i> PDF</button>
                            <button class="btn btn-whatsapp btn-small" data-accion="whatsapp" data-id="${id}"><i class="fab fa-whatsapp"></i></button>
                            ${botonEliminar}
                        </div>
                    </td>
                </tr>
            `;
        });
    }

    function filtrarHistorial() {
        const texto = document.getElementById('buscar_historial').value.toLowerCase().trim();
        const filtrados = historialCompleto.filter(item => {
            const search = `${item.cliente} ${item.ci} ${item.num_recibo} ${item.mes} ${item.estadoCuota}`.toLowerCase();
            return search.includes(texto);
        });
        renderizarTabla(filtrados);
    }

    function actualizarResumenCliente() {
        const panel = document.getElementById('panelResumen');
        if (!clienteCargadoCI || historialCompleto.length === 0 || !datosClienteActual || !datosClienteActual.totalCuotas) {
            panel.style.display = 'none';
            return;
        }
        const totalCuotas = datosClienteActual.totalCuotas;
        const pagosRealizados = historialCompleto.filter(h => {
            const estado = (h.estadoCuota || '').trim().toUpperCase();
            return estado && estado !== 'CUOTA INICIAL';
        }).length;
        const totalPagado = calcularTotalPagado(historialCompleto);
        const montoTotal = parseFloat(datosClienteActual.montoTotal) || 0;
        const saldoPendiente = calcularSaldoPendiente(historialCompleto, montoTotal);
        const estaPagado = saldoPendiente <= 0.009;

        const proximaCuotaTexto = estaPagado
            ? '—'
            : (obtenerProximaCuota(historialCompleto, totalCuotas, saldoPendiente) || '—');

        let estado = '', estadoClase = '';
        if (estaPagado) {
            estado = '✅ Pagado';
            estadoClase = 'badge-success';
        } else if (pagosRealizados === 0) {
            estado = '🔍´ Sin pagos';
            estadoClase = 'badge-danger';
        } else if (pagosRealizados < totalCuotas) {
            const [anioHoy, mesHoy] = fechaLocalISO(new Date()).split('-').map(Number);
            const [anioInicio, mesInicio] = String(datosClienteActual.fechaInicio || '').slice(0, 10).split('-').map(Number);
            const mesesTranscurridos = Number.isFinite(anioInicio) && Number.isFinite(mesInicio)
                ? (anioHoy - anioInicio) * 12 + (mesHoy - mesInicio)
                : 0;
            const cuotasEsperadas = Math.min(mesesTranscurridos + 1, totalCuotas);
            if (pagosRealizados >= cuotasEsperadas) {
                estado = '✅ Al dí­a';
                estadoClase = 'badge-success';
            } else {
                estado = '⚠️ Atrasado';
                estadoClase = 'badge-danger';
            }
        } else {
            // Ya se registraron todas las cuotas, pero el dinero cobrado no
            // cubre el monto total del crédito (plan mal cuadrado).
            estado = '⚠️ Saldo pendiente';
            estadoClase = 'badge-danger';
        }

        document.getElementById('resumen_cliente_nombre').textContent = `${datosClienteActual.cliente} - ${datosClienteActual.equipo}`;
        const cuotasMostradas = estaPagado ? totalCuotas : pagosRealizados;
        document.getElementById('resumen_cuotas_pagadas').textContent = `${cuotasMostradas}/${totalCuotas}`;
        document.getElementById('resumen_total_pagado').textContent = `${totalPagado.toFixed(2)} Bs.`;
        const saldoVisible = Math.abs(saldoPendiente) < 0.009 ? 0 : saldoPendiente;
        document.getElementById('resumen_saldo_pendiente').textContent = `${saldoVisible.toFixed(2)} Bs.`;
        document.getElementById('resumen_proxima_cuota').textContent = proximaCuotaTexto;
        const estadoBadge = document.getElementById('resumen_estado');
        estadoBadge.textContent = estado;
        estadoBadge.className = `badge ${estadoClase}`;
        const porcentaje = totalCuotas > 0 ? (cuotasMostradas / totalCuotas) * 100 : 0;
        document.getElementById('resumen_barra_progreso').style.width = `${Math.min(porcentaje, 100)}%`;
        panel.style.display = 'block';
    }

    async function eliminarCliente() {
        if (!productoSeleccionadoId) {
            alert('Primero selecciona un producto para inactivar.');
            return;
        }
        const nombre = document.getElementById('c_nombre').value;
        const equipo = document.getElementById('c_equipo').value;
        if (!confirm(`⚠️ ¿Estás seguro de INACTIVAR el producto "${equipo}" del cliente "${nombre}"?\n\nEl producto quedará como inactivo pero el historial se conservará.\n\n¡Esta acción se puede deshacer!`)) return;

        try {
            const res = await fetchWithAuth(`/eliminar-cliente/${productoSeleccionadoId}`, { method: 'DELETE' });
            const data = await res.json();
            if (res.ok) {
                alert(`✅ Producto "${equipo}" marcado como inactivo.`);
                document.getElementById('buscar_ci').value = clienteCargadoCI;
                buscarCliente();
            } else {
                alert(data.error || 'Error al inactivar el producto.');
            }
        } catch (err) {
            alert('Error al conectar con el servidor.');
            console.error(err);
        }
    }

    async function eliminarCobranza(id) {
        if (!confirm('¿Estás seguro de eliminar este registro? Esta acción no se puede deshacer.')) return;
        try {
            const res = await fetchWithAuth(`/cobranza/${id}`, { method: 'DELETE' });
            const data = await res.json();
            if (res.ok) {
                alert('Registro eliminado correctamente');
                cargarHistorial(clienteCargadoCI);
            } else {
                alert(data.error || 'Error al eliminar');
            }
        } catch (err) {
            alert('Error al conectar con el servidor');
            console.error(err);
        }
    }

    async function obtenerSiguienteRecibo() {
        try {
            const res = await fetchWithAuth('/siguiente-recibo');
            const data = await res.json();
            document.getElementById('recibo_num').value = data.siguiente || '000100';
        } catch (e) {
            console.error('Error al obtener recibo:', e);
            document.getElementById('recibo_num').value = '000100';
        }
    }

    async function guardarRecibo() {
        const ci = clienteCargadoCI;
        if (!ci) return alert('Primero busca un cliente.');
        if (!document.getElementById('c_nombre').value) return alert('Busca un cliente primero.');
        if (!productoSeleccionadoId) return alert('Selecciona un cliente antes de registrar el pago.');
        if (datosClienteActual && datosClienteActual.montoTotal != null
            && calcularSaldoPendiente(historialCompleto, datosClienteActual.montoTotal) <= 0.009) {
            alert('Este crédito ya está pagado o no tiene saldo pendiente. No se registró otro pago.');
            return;
        }
        if (guardandoRecibo) return;

        if (!/^\d+$/.test(ci)) {
            alert('El CI del cliente no es numérico. Por favor, busca el cliente nuevamente.');
            return;
        }

        const payload = {
            ci: ci,
            productoId: productoSeleccionadoId,
            cuota: document.getElementById('c_cuota').value,
            mes: document.getElementById('c_mes').value,
            estadoCuota: document.getElementById('c_num_cuota').value,
            montoLiteral: document.getElementById('c_literal').value,
            observaciones: document.getElementById('c_obs').value
        };

        guardandoRecibo = true;
        try {
            const res = await fetchWithAuth('/guardar-recibo', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok) {
                alert(data.mensaje || '✅ Pago registrado exitosamente.');
                obtenerSiguienteRecibo();
                cargarHistorial(ci);
            } else {
                alert(data.error || 'Error al guardar el pago.');
            }
        } catch (err) {
            alert('Error al conectar con el servidor.');
            console.error(err);
        } finally {
            guardandoRecibo = false;
        }
    }

    // ============================================================
    // EXTRACTO
    // ============================================================
    function abrirExtracto() {
        if (historialCompleto.length === 0) return alert('Este cliente no tiene pagos registrados.');
        const cliente = document.getElementById('c_nombre').value;
        const ci = clienteCargadoCI;
        const direccion = document.getElementById('c_direccion').value;
        const equipo = document.getElementById('c_equipo').value;
        const marca = document.getElementById('c_marca').value;

        document.getElementById('ext_cliente').textContent = cliente;
        document.getElementById('ext_ci').textContent = ci;
        document.getElementById('ext_direccion').textContent = direccion || '-';
        document.getElementById('ext_equipo').textContent = equipo || '-';
        document.getElementById('ext_marca').textContent = marca || '-';

        const tbody = document.getElementById('extractoTbody');
        tbody.innerHTML = '';
        let total = 0;
        historialCompleto.forEach((item, index) => {
            const f = new Date(item.fecha).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });
            const monto = parseFloat(item.cuota) || 0;
            total += monto;
            tbody.innerHTML += `
                <tr>
                    <td>${index + 1}</td>
                    <td>${escapeHtml(item.num_recibo || '000000')}</td>
                    <td>${escapeHtml(f)}</td>
                    <td>${escapeHtml(item.mes || '-')}</td>
                    <td>${escapeHtml(item.estadoCuota || '-')}</td>
                    <td style="text-align:right;">${monto.toFixed(2)}</td>
                </tr>
            `;
        });
        document.getElementById('ext_total').textContent = total.toFixed(2);
        extractoDatos = { cliente, ci, direccion, equipo, marca, total: total.toFixed(2), pagos: historialCompleto };
        document.getElementById('modalExtracto').style.display = 'flex';
    }

    function cerrarExtracto() {
        document.getElementById('modalExtracto').style.display = 'none';
    }

    function enviarExtractoWhatsApp() {
        const { cliente, ci, total, pagos } = extractoDatos;
        let mensaje = `*INTEGRACIí“N TECNOLí“GICA - EXTRACTO DE PAGOS*%0A%0A*Cliente:* ${cliente}%0A*C.I.:* ${ci}%0A%0A*DETALLE DE PAGOS:*%0A`;
        pagos.forEach((item, index) => {
            const monto = parseFloat(item.cuota) || 0;
            mensaje += `%0A${index + 1}. Recibo: ${item.num_recibo || '000000'} | Mes: ${item.mes || '-'} | Monto: ${monto.toFixed(2)} Bs.`;
        });
        mensaje += `%0A%0A*TOTAL PAGADO: ${total} Bs.*%0A%0A_¡Gracias por su confianza!_`;
        window.open(`https://api.whatsapp.com/send?text=${mensaje}`, '_blank');
    }

    async function descargarExtractoPDF() {
    const loading = document.getElementById('loadingOverlay');
    if (loading) loading.classList.add('show');
    
    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ unit: 'mm', format: 'a4' });

        const logoDataUrl = await cargarLogoPDF();
        const COLOR_AZUL = [15, 76, 92];
        const COLOR_VERDE = [15, 118, 110];
        const COLOR_ROJO = [220, 38, 38];
        const COLOR_TEXTO = [30, 41, 59];
        const COLOR_MUTED = [100, 116, 139];
        const COLOR_BORDE = [203, 213, 225];
        const COLOR_FONDO = [248, 250, 252];

        const margenX = 14;
        const anchoUtil = 182;
        let y = 10;

        // Obtener datos del DOM
        const cliente = document.getElementById('ext_cliente') ? document.getElementById('ext_cliente').textContent : '-';
        const ci = document.getElementById('ext_ci') ? document.getElementById('ext_ci').textContent : '-';
        const direccion = document.getElementById('ext_direccion') ? document.getElementById('ext_direccion').textContent : '-';
        const equipo = document.getElementById('ext_equipo') ? document.getElementById('ext_equipo').textContent : '-';
        const marca = document.getElementById('ext_marca') ? document.getElementById('ext_marca').textContent : '-';
        const totalPagado = document.getElementById('ext_total') ? document.getElementById('ext_total').textContent : '0.00';

        // 1. ENCABEZADO
        doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE); doc.setLineWidth(0.35);
        doc.roundedRect(margenX, y, anchoUtil, 25, 4, 4, 'FD');

        if (logoDataUrl) { try { doc.addImage(logoDataUrl, 'PNG', margenX + 4, y + 3, 22, 19); } catch (e) {} }

        doc.setFont("helvetica", "bold"); doc.setFontSize(13.5); doc.setTextColor(...COLOR_AZUL);
        doc.text("INTEGRACIÓN TECNOLÓGICA", margenX + 29, y + 10.5);
        doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...COLOR_VERDE);
        doc.text("TECNOLOGÍA A TU ALCANCE, PASO A PASO.", margenX + 29, y + 16.5);

        const xDerecha = margenX + anchoUtil - 4;
        doc.setFontSize(12); doc.setTextColor(...COLOR_ROJO);
        doc.text("EXTRACTO DE PAGOS", xDerecha, y + 9, { align: "right" });
        doc.setFontSize(7.5); doc.setTextColor(...COLOR_AZUL);
        doc.text("INTEGRACIÓN TECNOLÓGICA", xDerecha, y + 14, { align: "right" });

        const fechaHoy = new Date().toLocaleDateString('es-BO', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/La_Paz' });
        doc.setFillColor(254, 242, 242); doc.setDrawColor(252, 165, 165);
        doc.roundedRect(xDerecha - 45, y + 16, 45, 6.5, 3, 3, 'FD');
        doc.setFontSize(8); doc.setTextColor(...COLOR_ROJO);
        doc.text("Emitido: " + fechaHoy, xDerecha - 22.5, y + 20.3, { align: "center" });

        // 2. DATOS DEL CLIENTE
        y += 30;
        doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, y, anchoUtil, 20, 3, 3, 'FD');

        doc.setFontSize(9); doc.setTextColor(...COLOR_TEXTO); doc.setFont("helvetica", "bold");
        doc.text("CLIENTE:", margenX + 4, y + 6);
        doc.text("C.I.:", margenX + 4, y + 13);
        doc.text("DIRECCIÓN:", margenX + 95, y + 6);
        doc.text("EQUIPO:", margenX + 95, y + 13);

        doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text(cliente, margenX + 20, y + 6);
        doc.text(ci, margenX + 20, y + 13);
        doc.text(direccion, margenX + 115, y + 6);
        doc.text(equipo + " / " + marca, margenX + 115, y + 13);

        // 3. TABLA DE PAGOS (Leer del DOM)
        y += 25;
        let tableBody = [];
        const rows = document.querySelectorAll('#extractoTbody tr');
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length >= 6) {
                tableBody.push([
                    cells[0].innerText,
                    cells[1].innerText,
                    cells[2].innerText,
                    cells[3].innerText,
                    cells[4].innerText,
                    cells[5].innerText
                ]);
            }
        });

        doc.autoTable({
            startY: y,
            head: [['#', 'Recibo', 'Fecha', 'Mes', 'Estado', 'Monto (Bs.)']],
            body: tableBody,
            theme: 'grid',
            styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: COLOR_TEXTO, lineColor: COLOR_BORDE, lineWidth: 0.2 },
            headStyles: { fillColor: COLOR_AZUL, textColor: [255,255,255], fontStyle: 'bold', fontSize: 9 },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 15, halign: 'center' },
                1: { cellWidth: 25, halign: 'center' },
                2: { cellWidth: 45 },
                3: { cellWidth: 30 },
                4: { cellWidth: 35 },
                5: { cellWidth: 32, halign: 'right', fontStyle: 'bold' }
            },
            margin: { left: margenX, right: margenX }
        });

        // 4. TOTAL PAGADO (Bloque Verde)
        let finalY = doc.lastAutoTable.finalY + 10;
        doc.setFillColor(...COLOR_VERDE);
        doc.roundedRect(margenX, finalY, anchoUtil, 12, 3, 3, 'F');
        
        doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(255, 255, 255);
        doc.text("TOTAL PAGADO A LA FECHA:", margenX + 5, finalY + 7.5);
        doc.text(totalPagado + " Bs.", margenX + anchoUtil - 5, finalY + 7.5, { align: "right" });

        // 5. PIE DE PÁGINA
        finalY += 20;
        if (finalY > 250) { doc.addPage(); finalY = 20; }
        
        doc.setFillColor(...COLOR_FONDO); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, finalY, anchoUtil, 12, 3, 3, 'FD');
        
        doc.setFontSize(7.5); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("Tel.: 70862112 Lic. Mauricio Ribera  |  Tel.: 71414917 Lic. Rene Moreira", margenX + (anchoUtil / 2), finalY + 5, { align: "center" });
        
        doc.setFont("helvetica", "bolditalic"); doc.setTextColor(...COLOR_VERDE);
        doc.text("En Integración Tecnológica, valoramos que nos permitas acompañarte en tu crecimiento", margenX + (anchoUtil / 2), finalY + 9.5, { align: "center" });

        // 6. GUARDAR
        const nombreLimpio = cliente.replace(/\s+/g, '_');
        doc.save(`Extracto_${nombreLimpio || 'Cliente'}.pdf`);

    } catch (error) {
        console.error("Error generando Extracto PDF:", error);
        alert("Hubo un error al generar el PDF del extracto.");
    } finally {
        if (loading) loading.classList.remove('show');
    }
}

    // ============================================================
    // REPORTE GENERAL
    // ============================================================
    async function abrirReporteGeneral() {
        document.getElementById('loadingOverlay').classList.add('show');
        try {
            await cargarResumenFinanciero();
            const res = await fetchWithAuth('/todas-cobranzas');
            reporteDatos = await res.json();
            if (!reporteDatos || reporteDatos.length === 0) {
                alert('No hay registros de cobranzas para mostrar.');
                document.getElementById('loadingOverlay').classList.remove('show');
                return;
            }
            reporteDatos.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
            filtrarReporte();
            document.getElementById('modalReporte').style.display = 'flex';
        } catch (error) {
            console.error('Error al cargar reporte:', error);
            alert('Error al cargar los datos del reporte.');
        }
        document.getElementById('loadingOverlay').classList.remove('show');
    }

    async function cargarResumenFinanciero() {
        try {
            const res = await fetchWithAuth('/resumen-financiero');
            const data = await res.json();
            document.getElementById('rf_capital_total').textContent = data.capitalTotal.toFixed(2);
            document.getElementById('rf_capital_disponible').textContent = data.capitalDisponible.toFixed(2);
            document.getElementById('rf_ganancia_total').textContent = data.gananciaTotal.toFixed(2);
            document.getElementById('rf_total_reinvertido').textContent = data.totalReinvertido.toFixed(2);
            document.getElementById('rf_ganancia_disponible').textContent = data.gananciaDisponible.toFixed(2);
            document.getElementById('rf_total_retirado').textContent = data.totalRetirado.toFixed(2);
        } catch (error) {
            console.error('Error cargando resumen financiero:', error);
        }
    }

    function cerrarReporte() {
        document.getElementById('modalReporte').style.display = 'none';
    }

    function filtrarReporte() {
        const desde = document.getElementById('reporte_fecha_desde').value;
        const hasta = document.getElementById('reporte_fecha_hasta').value;
        reporteFiltrados = reporteDatos.filter(item => {
            if (!item.fecha) return true;
            const fechaStr = fechaLocalISO(item.fecha);
            if (desde && fechaStr < desde) return false;
            if (hasta && fechaStr > hasta) return false;
            return true;
        });
        mostrarReporte();
    }

    function limpiarFiltrosReporte() {
        const hoy = new Date();
        document.getElementById('reporte_fecha_desde').value = fechaLocalISO(new Date(hoy.getTime() - 30 * 86400000));
        document.getElementById('reporte_fecha_hasta').value = fechaLocalISO(hoy);
        filtrarReporte();
    }

    function mostrarReporte() {
        const tbody = document.getElementById('reporteTbody');
        tbody.innerHTML = '';
        let totalMonto = 0;
        const clientesSet = new Set();
        if (reporteFiltrados.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#888; padding: 30px;">No hay registros en el periodo seleccionado.</td></tr>';
        } else {
            reporteFiltrados.forEach((item, index) => {
                const f = new Date(item.fecha).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });
                const monto = parseFloat(item.cuota) || 0;
                totalMonto += monto;
                if (item.ci) clientesSet.add(item.ci);
                tbody.innerHTML += `
                    <tr>
                        <td>${index + 1}</td>
                        <td>${escapeHtml(item.num_recibo || '000000')}</td>
                        <td>${escapeHtml(item.cliente || '-')}</td>
                        <td>${escapeHtml(item.ci || '-')}</td>
                        <td>${escapeHtml(f)}</td>
                        <td>${escapeHtml(item.mes || '-')}</td>
                        <td>${escapeHtml(item.estadoCuota || '-')}</td>
                        <td style="text-align:right;">${monto.toFixed(2)}</td>
                    </tr>
                `;
            });
        }
        document.getElementById('rep_total_pagos').textContent = reporteFiltrados.length;
        document.getElementById('rep_total_monto').textContent = totalMonto.toFixed(2);
        document.getElementById('rep_clientes').textContent = clientesSet.size;
        document.getElementById('rep_total_general').textContent = totalMonto.toFixed(2);
    }

    function enviarReporteWhatsApp() {
        if (reporteFiltrados.length === 0) return alert('No hay datos para enviar.');
        let totalMonto = 0;
        let mensaje = `*INTEGRACIí“N TECNOLí“GICA - REPORTE DE COBRANZAS*%0A%0A*Fecha:* ${new Date().toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' })}%0A*Total Pagos:* ${reporteFiltrados.length}`;
        reporteFiltrados.forEach(item => { totalMonto += parseFloat(item.cuota) || 0; });
        mensaje += `%0A*Monto Total:* ${totalMonto.toFixed(2)} Bs.%0A%0A*RESUMEN DE PAGOS:*%0A`;
        reporteFiltrados.forEach((item, index) => {
            const monto = parseFloat(item.cuota) || 0;
            mensaje += `%0A${index + 1}. ${item.num_recibo || '000000'} | ${item.cliente || '-'} | ${item.mes || '-'} | ${monto.toFixed(2)} Bs.`;
        });
        mensaje += `%0A%0A*TOTAL: ${totalMonto.toFixed(2)} Bs.*`;
        window.open(`https://api.whatsapp.com/send?text=${mensaje}`, '_blank');
    }

    async function descargarReportePDF() {
        if (reporteFiltrados.length === 0) return alert('No hay datos para generar el PDF.');

        const desde = document.getElementById('reporte_fecha_desde').value;
        const hasta = document.getElementById('reporte_fecha_hasta').value;
        const periodo = `${desde || 'Inicio'} - ${hasta || 'Actualidad'}`;
        const fechaEmision = new Date().toLocaleString('es-BO', { timeZone: 'America/La_Paz' });

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait' });

        const COLOR_AZUL = [15, 76, 92];
        const COLOR_VERDE = [15, 118, 110];
        const COLOR_ROJO = [220, 38, 38];
        const COLOR_TEXTO = [30, 41, 59];
        const COLOR_MUTED = [100, 116, 139];
        const COLOR_BORDE = [203, 213, 225];
        const COLOR_FONDO = [248, 250, 252];

        const margenX = 15;
        const margenYSuperior = 38;
        const pageWidth = 210;

        const logoImg = new Image();
        logoImg.src = '/logoidn.png';

        const loadLogo = new Promise((resolve) => {
            logoImg.onload = function() {
                const canvas = document.createElement('canvas');
                canvas.width = logoImg.width;
                canvas.height = logoImg.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(logoImg, 0, 0);
                resolve(canvas.toDataURL('image/png'));
            };
            logoImg.onerror = function() {
                console.warn('No se pudo cargar el logo, se continuará sin él.');
                resolve(null);
            };
        });

        loadLogo.then((logoDataUrl) => {

            const header = function(data) {
                // Card del header
                doc.setFillColor(255, 255, 255);
                doc.setDrawColor(...COLOR_BORDE);
                doc.setLineWidth(0.35);
                doc.roundedRect(margenX, 8, pageWidth - margenX * 2, 25, 4, 4, 'FD');

                // Logo
                if (logoDataUrl) {
                    try { doc.addImage(logoDataUrl, 'PNG', margenX + 4, 11, 22, 19); } catch (e) {}
                }

                // Título izquierda (azul) + tagline (verde)
                doc.setFontSize(13.5);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(...COLOR_AZUL);
                doc.text("INTEGRACIÓN TECNOLÓGICA", margenX + 29, 18.5);

                doc.setFontSize(7.5);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(...COLOR_VERDE);
                doc.text("TECNOLOGÍA A TU ALCANCE, PASO A PASO.", margenX + 29, 24.5);

                // Título derecha (rojo)
                const xDerecha = pageWidth - margenX - 4;
                doc.setFontSize(12);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(...COLOR_ROJO);
                doc.text("REPORTE GENERAL", xDerecha, 17, { align: "right" });
                doc.text("DE COBRANZAS", xDerecha, 22, { align: "right" });

                // Chip con borde rojo (periodo + emisión)
                doc.setFillColor(254, 242, 242);
                doc.setDrawColor(252, 165, 165);
                doc.roundedRect(xDerecha - 55, 24.5, 55, 6.5, 3, 3, 'FD');
                doc.setFontSize(7);
                doc.setTextColor(...COLOR_ROJO);
                doc.text(`Periodo: ${periodo}`, xDerecha - 27.5, 27.5, { align: "center" });
                doc.text(`Emisión: ${fechaEmision}`, xDerecha - 27.5, 30, { align: "center" });
            };

            const footer = function(data) {
                const pageHeight = doc.internal.pageSize.height;
                const footerY = pageHeight - 20;

                // Card del footer
                doc.setFillColor(...COLOR_FONDO);
                doc.setDrawColor(...COLOR_BORDE);
                doc.roundedRect(margenX, footerY, pageWidth - margenX * 2, 12, 3, 3, 'FD');

                doc.setFontSize(7.5);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(...COLOR_TEXTO);
                doc.text("Tel.: 70862112 Lic. Mauricio Ribera  |  Tel.: 71414917 Lic. Rene Moreira", pageWidth / 2, footerY + 5, { align: "center" });

                doc.setFont('helvetica', 'bolditalic');
                doc.setTextColor(...COLOR_VERDE);
                doc.text("En Integración Tecnológica, valoramos que nos permitas acompañarte en tu crecimiento", pageWidth / 2, footerY + 9.5, { align: "center" });

                // Página (calcular totalPages)
                const totalPages = doc.internal.getNumberOfPages();
                doc.setFontSize(7);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(...COLOR_MUTED);
                doc.text(`Página ${data.pageNumber} de ${totalPages}`, pageWidth - margenX, pageHeight - 3);
            };

            const tableRows = reporteFiltrados.map((item, index) => {
                const f = new Date(item.fecha).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });
                const monto = parseFloat(item.cuota) || 0;
                return [
                    (index + 1).toString(),
                    item.num_recibo || '000000',
                    item.cliente || '-',
                    item.ci || '-',
                    f,
                    item.mes || '-',
                    item.estadoCuota || '-',
                    monto.toFixed(2)
                ];
            });

            const totalMonto = reporteFiltrados.reduce((sum, item) => sum + (parseFloat(item.cuota) || 0), 0);
            const clientesSet = new Set(reporteFiltrados.map(item => item.ci).filter(c => c));
            const totalClientes = clientesSet.size;

            doc.autoTable({
                head: [['#', 'Recibo', 'Cliente', 'CI', 'Fecha', 'Mes', 'Estado', 'Monto (Bs.)']],
                body: tableRows,
                startY: margenYSuperior,
                margin: { top: margenYSuperior, bottom: 25, left: margenX, right: margenX },
                tableWidth: 'auto',
                styles: { fontSize: 8, cellPadding: 1, lineColor: [0, 0, 0], lineWidth: 0.1 },
                headStyles: { fillColor: [15, 76, 92], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
                columnStyles: {
                    0: { cellWidth: 10, halign: 'center' },
                    1: { cellWidth: 20, halign: 'center' },
                    2: { cellWidth: 40 },
                    3: { cellWidth: 20, halign: 'center' },
                    4: { cellWidth: 25, halign: 'center' },
                    5: { cellWidth: 20, halign: 'center' },
                    6: { cellWidth: 25 },
                    7: { cellWidth: 25, halign: 'right' }
                },
                didDrawPage: function(data) {
                    header(data);
                    footer(data);
                },
                foot: [[
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    { content: 'TOTAL GENERAL:', colSpan: 1, styles: { fontStyle: 'bold', halign: 'right' } },
                    { content: totalMonto.toFixed(2), styles: { fontStyle: 'bold', halign: 'right' } }
                ]],
                footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' }
            });

            const finalY = doc.lastAutoTable.finalY + 8;
            doc.setFontSize(9);
            doc.setTextColor(50);
            doc.text(`Total Pagos: ${reporteFiltrados.length}`, margenX, finalY);
            doc.text(`Monto Total: ${totalMonto.toFixed(2)} Bs.`, margenX + 50, finalY);
            doc.text(`Clientes con Pagos: ${totalClientes}`, margenX + 100, finalY);

            doc.save(`Reporte_Cobranzas_${fechaLocalISO(new Date())}.pdf`);
        });
    }

    // ============================================================
    // DEUDORES
    // ============================================================
    function abrirDeudores() {
        document.getElementById('modalDeudores').style.display = 'flex';
        consultarDeudores();
    }

    function cerrarDeudores() {
        document.getElementById('modalDeudores').style.display = 'none';
    }

    async function consultarDeudores() {
        document.getElementById('loadingOverlay').classList.add('show');
        try {
            const res = await fetchWithAuth('/deudores');
            if (!res.ok) {
                const error = await res.json();
                alert(error.error || 'Error al obtener deudores');
                document.getElementById('loadingOverlay').classList.remove('show');
                return;
            }
            const deudores = await res.json();
            mostrarDeudores(deudores);
        } catch (err) {
            alert('Error al conectar con el servidor');
            console.error(err);
        }
        document.getElementById('loadingOverlay').classList.remove('show');
    }

    function mostrarDeudores(deudores) {
        const tbody = document.getElementById('deudoresTbody');
        tbody.innerHTML = '';
        if (deudores.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#888; padding: 30px;">No hay clientes con cuotas vencidas al día de hoy.</td></tr>';
            document.getElementById('deudoresResumen').style.display = 'none';
            return;
        }
        let totalMonto = 0;
        const nombresMes = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        deudores.forEach((p, index) => {
            const monto = parseFloat(p.deudaVencida) || 0;
            totalMonto += monto;
            const meses = Array.isArray(p.mesesAdeudados) ? p.mesesAdeudados : [];
            const mesesHtml = meses.map(m => {
                const nombre = nombresMes[Number(m.mes) - 1] || '';
                return `<div style="white-space:nowrap;">${escapeHtml(nombre)} ${escapeHtml(m.anio)}: Bs. ${(parseFloat(m.montoPendiente) || 0).toFixed(2)}</div>`;
            }).join('') || '—';
            tbody.innerHTML += `
                <tr>
                    <td>${index + 1}</td>
                    <td>${escapeHtml(p.cliente)}</td>
                    <td>${escapeHtml(p.ci)}</td>
                    <td>${escapeHtml(p.equipo)}</td>
                    <td>${escapeHtml(p.marcaModelo)}</td>
                    <td>${mesesHtml}</td>
                    <td>Bs. ${monto.toFixed(2)}</td>
                </tr>
            `;
        });
        document.getElementById('deu_total').textContent = deudores.length;
        document.getElementById('deu_monto_total').textContent = totalMonto.toFixed(2);
        document.getElementById('deudoresResumen').style.display = 'grid';
    }

    // ============================================================
    // RETIRO DE GANANCIAS
    // ============================================================
    function abrirModalRetiro() {
        if (getUserRole() !== 'SUPER_USUARIO') {
            alert('No tienes permisos para realizar retiros.');
            return;
        }
        document.getElementById('modalRetiro').style.display = 'flex';
        const hoy = new Date();
        document.getElementById('ret_fecha').value = fechaLocalISO(hoy);
        document.getElementById('ret_hora').value = horaLocalHHMM(hoy);
        document.getElementById('ret_persona').value = '';
        document.getElementById('ret_monto').value = '';
        document.getElementById('ret_obs').value = '';
    }

    function cerrarModalRetiro() {
        document.getElementById('modalRetiro').style.display = 'none';
    }

    document.getElementById('formRetiro').addEventListener('submit', async function(e) {
        e.preventDefault();
        const persona_recibe = document.getElementById('ret_persona').value.trim();
        const monto = document.getElementById('ret_monto').value;
        const fecha = document.getElementById('ret_fecha').value;
        const hora = document.getElementById('ret_hora').value;
        const observacion = document.getElementById('ret_obs').value.trim();

        if (!persona_recibe || !monto || isNaN(monto) || parseFloat(monto) <= 0 || !fecha || !hora) {
            alert('Completa todos los campos obligatorios.');
            return;
        }

        try {
            const res = await fetchWithAuth('/retirar-ganancia', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ persona_recibe, monto, fecha, hora, observacion })
            });
            const data = await res.json();
            if (res.ok) {
                alert('✅ Retiro registrado exitosamente.');
                cerrarModalRetiro();
                generarPDFRetiro(data.retiro, data.saldoAntes, data.saldoDespues);
                if (document.getElementById('modalReporte').style.display === 'flex') {
                    cargarResumenFinanciero();
                }
            } else {
                alert(data.error || 'Error al registrar el retiro.');
            }
        } catch (error) {
            alert('Error de conexión.');
            console.error(error);
        }
    });

   async function generarPDFRetiro(retiro, saldoAntes, saldoDespues) {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) overlay.classList.add('show');

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ unit: 'mm', format: 'a4' });

        const logoDataUrl = await cargarLogoPDF();
        // Paleta corporativa
        const COLOR_AZUL  = [15, 76, 92];
        const COLOR_VERDE = [15, 118, 110];
        const COLOR_ROJO  = [220, 38, 38];
        const COLOR_TEXTO = [30, 41, 59];
        const COLOR_MUTED = [100, 116, 139];
        const COLOR_BORDE = [203, 213, 225];
        const COLOR_FONDO = [248, 250, 252];

        const margenX   = 14;
        const anchoUtil = 182;
        const xDerecha  = margenX + anchoUtil - 4;

        // Datos + sanitización (igual que el Recibo)
        const monto   = parseFloat(retiro.monto)   || 0;
        const antes   = parseFloat(saldoAntes)     || 0;
        const despues = parseFloat(saldoDespues)   || 0;
        const codRetiro = String(retiro.codigo_unico || '')
            .replace(/202\d-\d{2}-\d{2}T.*$/, '')
            .trim() || 'S/N';

        const formatBs = (num) => `${Number.isInteger(num) ? num : num.toFixed(2)} Bs.`;
        const diferencia = Math.round((antes - monto - despues) * 100) / 100;

        // ============================================
        // 1. HEADER
        // ============================================
        let y = 10;
        const altoHeader = 25;
        doc.setDrawColor(...COLOR_BORDE);
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(0.35);
        doc.roundedRect(margenX, y, anchoUtil, altoHeader, 4, 4, 'FD');

        if (logoDataUrl) { try { doc.addImage(logoDataUrl, 'PNG', margenX + 4, y + 3, 22, 19); } catch (e) {} }

        doc.setFont("helvetica", "bold"); doc.setFontSize(13.5); doc.setTextColor(...COLOR_AZUL);
        doc.text("INTEGRACIÓN TECNOLÓGICA", margenX + 29, y + 10.5);
        doc.setFontSize(7.5); doc.setTextColor(...COLOR_VERDE);
        doc.text("TECNOLOGÍA A TU ALCANCE, PASO A PASO.", margenX + 29, y + 16.5);

        doc.setFontSize(10.5); doc.setTextColor(...COLOR_ROJO);
        doc.text("COMPROBANTE DE RETIRO", xDerecha, y + 8, { align: "right" });

        // Pill rojo DINÁMICO (se ajusta al ancho del código)
        const textoPill = "N° Retiro: " + codRetiro;
        doc.setFontSize(8); doc.setFont("helvetica", "bold");
        const anchoPill = Math.max(34, doc.getTextWidth(textoPill) + 6);
        doc.setFillColor(254, 242, 242); doc.setDrawColor(252, 165, 165);
        doc.roundedRect(xDerecha - anchoPill, y + 15.5, anchoPill, 6.5, 3, 3, 'FD');
        doc.setTextColor(...COLOR_ROJO);
        doc.text(textoPill, xDerecha - anchoPill / 2, y + 19.8, { align: "center" });

        // ============================================
        // 2. PILL AZUL — TOTAL RETIRADO
        // ============================================
        y += altoHeader + 4;
        const altoPill = 15;
        doc.setFillColor(...COLOR_AZUL);
        doc.roundedRect(margenX, y, anchoUtil, altoPill, 4, 4, 'F');

        doc.setFontSize(8); doc.setFont("helvetica", "bold"); doc.setTextColor(255, 255, 255);
        doc.text("TOTAL RETIRADO", margenX + 6, y + 5.2);
        doc.setFontSize(16); doc.setFont("helvetica", "bold");
        doc.text(formatBs(monto), margenX + 6, y + 12.2);

        doc.setFontSize(8); doc.setFont("helvetica", "normal");
        doc.text("Estado", margenX + anchoUtil - 6, y + 5.2, { align: "right" });
        doc.setFontSize(9); doc.setFont("helvetica", "bold");
        doc.text("PROCESADO", margenX + anchoUtil - 6, y + 11.8, { align: "right" });

        // ============================================
        // 3. CAJA DE DATOS (2x2)
        // ============================================
        y += altoPill + 3;
        const altoDatos = 16;
        const col1 = margenX + 4;
        const col2 = margenX + 96;

        doc.setDrawColor(...COLOR_BORDE); doc.setFillColor(255, 255, 255);
        doc.roundedRect(margenX, y, anchoUtil, altoDatos, 3, 3, 'FD');
        doc.setDrawColor(226, 232, 240);
        doc.line(col2 - 3, y + 2, col2 - 3, y + altoDatos - 2);
        doc.line(margenX + 4, y + 8, margenX + anchoUtil - 4, y + 8);

        doc.setFontSize(8);

        // Fila 1
        doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("PERSONA QUE RECIBE:", col1, y + 5.5);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text(doc.splitTextToSize(String(retiro.persona_recibe || '—'), 48)[0], col1 + 38, y + 5.5);

        doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("FECHA:", col2, y + 5.5);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text(String(retiro.fecha || '—'), col2 + 15, y + 5.5);

        // Fila 2
        doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("CÓDIGO:", col1, y + 13);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text(codRetiro, col1 + 20, y + 13);

        doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("HORA:", col2, y + 13);
        doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text(String(retiro.hora || '—'), col2 + 15, y + 13);

        // ============================================
        // 4. CAJA DE DETALLE (multi-línea para literal y obs.)
        // ============================================
        y += altoDatos + 3;
        const filasDetalle = [
            { label: 'Saldo antes del retiro:',   value: formatBs(antes),                    multi: false },
            { label: 'Monto retirado:',           value: formatBs(monto),                    multi: false },
            { label: 'Saldo después del retiro:', value: formatBs(despues),                  multi: false },
            { label: 'Monto en literal:',         value: numeroALiteral(monto) || '—',      multi: true  },
            { label: 'Observación:',              value: retiro.observacion || '—',         multi: true  }
        ];

        const valorX = margenX + 55;
        const valorAncho = anchoUtil - 55 - 4;
        const padding = 4;

        // Calcular líneas por fila y alto total
        let altoDetalle = padding;
        const filasRender = filasDetalle.map((fila) => {
            const lineas = fila.multi
                ? doc.splitTextToSize(String(fila.value), valorAncho)
                : [String(fila.value)];
            const altoFila = lineas.length * 4.5 + 1.5;  // 4.5mm por línea
            altoDetalle += altoFila;
            return { ...fila, lineas, altoFila };
        });

        doc.setDrawColor(...COLOR_BORDE); doc.setFillColor(255, 255, 255);
        doc.roundedRect(margenX, y, anchoUtil, altoDetalle, 3, 3, 'FD');

        let fy = y + padding;
        filasRender.forEach((fila) => {
            doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO); doc.setFontSize(8);
            doc.text(fila.label, margenX + 4, fy + 3.5);
            doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED); doc.setFontSize(8);
            fila.lineas.forEach((linea, i) => {
                doc.text(linea, valorX, fy + 3.5 + i * 4.5);
            });
            fy += fila.altoFila;
        });

        // ============================================
        // 5. RESUMEN + QR
        // ============================================
        y += altoDetalle + 6;
        doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...COLOR_AZUL);
        doc.text("RESUMEN DEL RETIRO", margenX, y);

        y += 4;
        const anchoResumen     = 140;
        const anchoCajaResumen = (anchoResumen - 3) / 2;
        const altoCajaResumen  = 10;

        // 3 cajas + 1 informativa (en vez de "DIFERENCIA")
        const cajas = [
            ['SALDO ANTERIOR', formatBs(antes)],
            ['MONTO RETIRADO', formatBs(monto)],
            ['SALDO ACTUAL',   formatBs(despues)],
            ['VERIFICACIÓN',   diferencia === 0 ? 'OK' : `±${formatBs(diferencia)}`]
        ];

        cajas.forEach((caja, i) => {
            const col = i % 2;
            const fila = Math.floor(i / 2);
            const cx = margenX + col * (anchoCajaResumen + 3);
            const cy = y + fila * (altoCajaResumen + 2);

            doc.setFillColor(248, 250, 252); doc.setDrawColor(...COLOR_BORDE);
            doc.roundedRect(cx, cy, anchoCajaResumen, altoCajaResumen, 2, 2, 'FD');

            doc.setFontSize(6.5); doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
            doc.text(caja[0], cx + 3, cy + 3.8);
            doc.setFontSize(9); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_AZUL);
            doc.text(caja[1], cx + 3, cy + 8);
        });

        // QR (mismo patrón que el Recibo)
        const qrSize = 30;
        const qrX    = margenX + anchoResumen + 5;  // = 159
        const qrY    = y;
        try {
            const qrContainer = document.createElement('div');
            new QRCode(qrContainer, {
                text: "https://sistema-cobranzas-gy7v.onrender.com/verificar/" + codRetiro,
                width: 400, height: 400,
                colorDark: "#0F4C5C", colorLight: "#FFFFFF",
                correctLevel: QRCode.CorrectLevel.M
            });
            await new Promise(r => setTimeout(r, 300));
            const qrImg = qrContainer.querySelector('img');
            if (qrImg && qrImg.src) {
                doc.addImage(qrImg.src, 'PNG', qrX, qrY, qrSize, qrSize);
                doc.setFontSize(5); doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
                doc.text("Validación", qrX + qrSize / 2, qrY + qrSize + 3, { align: "center" });
            }
        } catch (e) { console.warn("Error QR:", e); }

        // ============================================
        // 6. FECHA DE EMISIÓN
        // ============================================
        y += altoCajaResumen * 2 + 4 + 32;
        doc.setFontSize(7); doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        const fechaEmision = new Date().toLocaleString('es-BO', { timeZone: 'America/La_Paz' });
        doc.text("Fecha y hora de emisión: " + fechaEmision, margenX, y);

        // ============================================
        // 7. FIRMAS
        // ============================================
        y += 8;
        const altoFirmas = 18;
        doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, y, anchoUtil, altoFirmas, 3, 3, 'FD');

        const lineaY = y + 11;
        doc.setDrawColor(...COLOR_TEXTO); doc.setLineWidth(0.35);
        doc.line(margenX + 16,  lineaY, margenX + 82,  lineaY);
        doc.line(margenX + 100, lineaY, margenX + 166, lineaY);

        doc.setFontSize(8); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("Elaborado / Entregado", margenX + 49,  lineaY + 4.2, { align: "center" });
        doc.text("Cliente / Aceptación", margenX + 133, lineaY + 4.2, { align: "center" });

        // ============================================
        // 8. FOOTER
        // ============================================
        y += altoFirmas + 4;
        const altoFooter = 11;
        doc.setFillColor(...COLOR_FONDO); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, y, anchoUtil, altoFooter, 3, 3, 'FD');

        doc.setFontSize(7.5); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("Tel.: 70862112 Lic. Mauricio Ribera  |  Tel.: 71414917 Lic. Rene Moreira", margenX + (anchoUtil / 2), y + 4.5, { align: "center" });

        doc.setFont("helvetica", "bolditalic"); doc.setFontSize(7); doc.setTextColor(...COLOR_VERDE);
        doc.text("En Integración Tecnológica, valoramos que nos permitas acompañarte en tu crecimiento", margenX + (anchoUtil / 2), y + 8.8, { align: "center" });

        // ============================================
        // 9. GUARDAR
        // ============================================
        doc.save(`Retiro_${codRetiro}.pdf`);

    } catch (error) {
        console.error('Error al generar PDF de retiro:', error);
        alert('Error al generar el PDF de retiro.');
    } finally {
        if (overlay) overlay.classList.remove('show');
    }
}

    // ============================================================
    // GESTIí“N DE USUARIOS (NUEVO)
    // ============================================================
    function abrirModalUsuarios() {
        document.getElementById('modalUsuarios').style.display = 'flex';
        document.getElementById('nuevo_email').value = '';
        document.getElementById('nuevo_password').value = '';
        document.getElementById('nuevo_rol').value = 'USUARIO';
        document.getElementById('mensajeUsuario').textContent = '';
    }

    function cerrarModalUsuarios() {
        document.getElementById('modalUsuarios').style.display = 'none';
    }

    document.getElementById('formCrearUsuario').addEventListener('submit', async function(e) {
        e.preventDefault();
        const email = document.getElementById('nuevo_email').value.trim();
        const password = document.getElementById('nuevo_password').value;
        const role = document.getElementById('nuevo_rol').value;
        const mensaje = document.getElementById('mensajeUsuario');

        if (!email || !password || !role) {
            mensaje.style.color = 'red';
            mensaje.textContent = 'Completa todos los campos.';
            return;
        }
        if (password.length < 6) {
            mensaje.style.color = 'red';
            mensaje.textContent = 'La contraseña debe tener al menos 6 caracteres.';
            return;
        }

        try {
            const res = await fetchWithAuth('/admin/create-user', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, role })
            });
            const data = await res.json();
            if (res.ok) {
                mensaje.style.color = 'green';
                mensaje.textContent = '✅ Usuario creado exitosamente.';
                document.getElementById('nuevo_email').value = '';
                document.getElementById('nuevo_password').value = '';
            } else {
                mensaje.style.color = 'red';
                mensaje.textContent = '❌ ' + (data.error || 'Error al crear usuario.');
            }
        } catch (err) {
            mensaje.style.color = 'red';
            mensaje.textContent = 'Error de conexión.';
            console.error(err);
        }
    });

    // ============================================================
    // PDF DE RECIBO INDIVIDUAL
    // ============================================================
    async function generarPDF(itemStr) {
    let item;
    try { item = JSON.parse(itemStr); } catch(e) { return alert("Error al leer los datos del recibo."); }
    
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a5' });

    const logoDataUrl = await cargarLogoPDF();
    const COLOR_AZUL = [15, 76, 92];
    const COLOR_VERDE = [15, 118, 110];
    const COLOR_ROJO = [220, 38, 38];
    const COLOR_TEXTO = [30, 41, 59];
    const COLOR_MUTED = [100, 116, 139];
    const COLOR_BORDE = [203, 213, 225];
    const COLOR_FONDO = [248, 250, 252];

    const margenX = 10;
    const anchoUtil = 128;
    let y = 10;

    // 1. ENCABEZADO
    doc.setFillColor(255, 255, 255); 
    doc.setDrawColor(...COLOR_BORDE); 
    doc.setLineWidth(0.35);
    doc.roundedRect(margenX, y, anchoUtil, 25, 4, 4, 'FD');

    if (logoDataUrl) { try { doc.addImage(logoDataUrl, 'PNG', margenX + 4, y + 3, 22, 19); } catch (e) {} }

    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...COLOR_AZUL);
    doc.text("INTEGRACIÓN TECNOLÓGICA", margenX + 29, y + 10.5);
    doc.setFont("helvetica", "bold"); doc.setFontSize(6); doc.setTextColor(...COLOR_VERDE);
    doc.text("TECNOLOGÍA A TU ALCANCE, PASO A PASO.", margenX + 29, y + 16.5);

    const xDerecha = margenX + anchoUtil - 4;
    doc.setFontSize(9); doc.setTextColor(...COLOR_ROJO);
    doc.text("COMPROBANTE DE PAGO", xDerecha, y + 9, { align: "right" });
    doc.setFontSize(6); doc.setTextColor(...COLOR_AZUL);
    doc.text("INTEGRACIÓN TECNOLÓGICA", xDerecha, y + 14, { align: "right" });

    const textoCorr = "N° Recibo: " + (item.num_recibo || '000000');
    doc.setFillColor(254, 242, 242); doc.setDrawColor(252, 165, 165);
    doc.roundedRect(xDerecha - 45, y + 16, 45, 6.5, 3, 3, 'FD');
    doc.setFontSize(8); doc.setTextColor(...COLOR_ROJO);
    doc.text(textoCorr, xDerecha - 22.5, y + 20.3, { align: "center" });

    // 2. BLOQUE TOTAL PAGADO
    y += 26;
    doc.setFillColor(...COLOR_VERDE);
    doc.roundedRect(margenX, y, anchoUtil, 14, 4, 4, 'F');
    
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(255, 255, 255);
    doc.text("TOTAL PAGADO", margenX + 5, y + 4);
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(255, 255, 255);
    doc.text((item.cuota || '0') + ' Bs.', margenX + 5, y + 12);

    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(220, 252, 231);
    doc.text("Estado:", xDerecha - 40, y + 5);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text(item.estadoCuota || '-', xDerecha - 40, y + 11);

    // 3. DATOS DEL CLIENTE
    y += 19;
    doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
    doc.roundedRect(margenX, y, anchoUtil, 22, 3, 3, 'FD');

    doc.setFontSize(8); doc.setTextColor(...COLOR_TEXTO); doc.setFont("helvetica", "bold");
    doc.text("CLIENTE:", margenX + 4, y + 5);
    doc.text("C.I.:", margenX + 4, y + 11);
    doc.text("DIRECCIÓN:", margenX + 4, y + 17);

    doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
    doc.text(item.cliente || '-', margenX + 18, y + 5);
    doc.text(item.ci || '-', margenX + 18, y + 11);
    doc.text(item.direccion || '-', margenX + 22, y + 17);

    doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
    doc.text("EQUIPO:", margenX + 65, y + 5);
    doc.text("MARCA / MODELO:", margenX + 65, y + 11);
    doc.text("IMEI / SERIE:", margenX + 65, y + 17);

    doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
    doc.text(item.equipo || '-', margenX + 88, y + 5);
    doc.text(item.marcaModelo || '-', margenX + 100, y + 11);
    doc.text(item.imei || '-', margenX + 88, y + 17);

    // 4. DETALLES DEL PAGO
    y += 27;
    doc.setFillColor(...COLOR_FONDO); doc.setDrawColor(...COLOR_BORDE);
    doc.roundedRect(margenX, y, anchoUtil, 30, 3, 3, 'FD');

    doc.setFontSize(8); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
    doc.text("Mes afectado:", margenX + 5, y + 6);
    doc.text("Estado / Cuota:", margenX + 5, y + 12);
    doc.text("Monto literal:", margenX + 5, y + 18);
    doc.text("Observaciones:", margenX + 5, y + 24);

    doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_AZUL);
    doc.text(item.mes || '-', margenX + 30, y + 6);
    doc.text(item.estadoCuota || '-', margenX + 30, y + 12);
    
    doc.setFont("helvetica", "normal"); doc.setFontSize(7);
    doc.text(item.montoLiteral || '-', margenX + 30, y + 18);
    doc.text(item.observaciones || '-', margenX + 30, y + 24);

    // 5. RESUMEN + QR
    y += 40;
    doc.setFontSize(9); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_AZUL);
    doc.text("RESUMEN DE ESTADO DE CUENTA", margenX, y);

    y += 4;
    const anchoResumen = 88;
    doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
    doc.roundedRect(margenX, y, anchoResumen, 22, 3, 3, 'FD');
    
    const mitadResumen = anchoResumen / 2;
    doc.setDrawColor(226, 232, 240);
    doc.line(margenX + mitadResumen, y, margenX + mitadResumen, y + 22);
    doc.line(margenX, y + 11, margenX + anchoResumen, y + 11);

    const cuotasPagadas = (document.getElementById('resumen_cuotas_pagadas') || {}).textContent || '-';
    const totalPagado = (document.getElementById('resumen_total_pagado') || {}).textContent || '-';
    const saldoPendiente = (document.getElementById('resumen_saldo_pendiente') || {}).textContent || '-';
    const proximaCuota = (document.getElementById('resumen_proxima_cuota') || {}).textContent || '-';

    doc.setFontSize(7); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_MUTED);
    doc.text("CUOTAS PAGADAS", margenX + 4, y + 4);
    doc.text("TOTAL PAGADO", margenX + mitadResumen + 4, y + 4);
    doc.text("SALDO PENDIENTE", margenX + 4, y + 15);
    doc.text("PRÓXIMA CUOTA", margenX + mitadResumen + 4, y + 15);

    doc.setFontSize(10); doc.setTextColor(...COLOR_VERDE);
    doc.text(cuotasPagadas, margenX + 4, y + 9);
    doc.setTextColor(...COLOR_AZUL);
    doc.text(totalPagado, margenX + mitadResumen + 4, y + 9);
    doc.setTextColor(...COLOR_ROJO);
    doc.text(saldoPendiente, margenX + 4, y + 20);
    doc.setTextColor(...COLOR_TEXTO);
    doc.text(proximaCuota, margenX + mitadResumen + 4, y + 20);

        // QR
        const qrX = margenX + anchoResumen + 5;
        const qrSize = 22;
        try {
            const qrContainer = document.createElement('div');
            const rutaVerificacion = item.verificacion_path || '';
            if (!rutaVerificacion) throw new Error('El recibo no tiene enlace de verificación firmado');
            new QRCode(qrContainer, {
                text: new URL(rutaVerificacion, window.location.origin).href,
                width: 400, height: 400,
                colorDark: "#0F4C5C", colorLight: "#FFFFFF",
                correctLevel: QRCode.CorrectLevel.M
            });
            await new Promise(r => setTimeout(r, 300));
            const qrImg = qrContainer.querySelector('img');
            if (qrImg && qrImg.src) {
                doc.addImage(qrImg.src, 'PNG', qrX, y, qrSize, qrSize);
                doc.setFontSize(5); doc.setTextColor(...COLOR_MUTED);
                doc.text("Validación", qrX + qrSize/2, y + qrSize + 3, { align: "center" });
            }
        } catch(e) { console.warn("Error QR:", e); }

        // 6. FECHA
        y += 26;
        doc.setFontSize(7); doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
        doc.text("Fecha y hora: " + new Date(item.fecha).toLocaleString('es-BO', { timeZone: 'America/La_Paz' }), margenX, y);

        // 7. FIRMAS
        y = Math.max(y + 4, 170);
        doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, y, anchoUtil, 18, 3, 3, 'FD');
        doc.setDrawColor(...COLOR_TEXTO); doc.setLineWidth(0.35);
        doc.line(margenX + 15, y + 9, margenX + 50, y + 9);
        doc.line(margenX + 75, y + 9, margenX + 110, y + 9);

        doc.setFontSize(8); doc.setFont("helvetica", "bolditalic"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("Elaborado / Entregado", margenX + 32.5, y + 13, { align: "center" });
        doc.text("Cliente / Aceptación", margenX + 92.5, y + 13, { align: "center" });

        // 8. PIE
        y += 22;
        doc.setFillColor(...COLOR_FONDO); doc.setDrawColor(...COLOR_BORDE);
        doc.roundedRect(margenX, y, anchoUtil, 12, 3, 3, 'FD');
        
        doc.setFontSize(6); doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
        doc.text("Tel.: 70862112 Lic. Mauricio Ribera  |  Tel.: 71414917 Lic. Rene Moreira", margenX + (anchoUtil / 2), y + 4, { align: "center" });
        
        doc.setFont("helvetica", "bolditalic"); doc.setTextColor(...COLOR_VERDE);
        doc.text("En Integración Tecnológica, valoramos que nos permitas acompañarte en tu crecimiento", margenX + (anchoUtil / 2), y + 8, { align: "center" });

        doc.save(`Recibo_${item.num_recibo || '000'}_${item.cliente.replace(/\s+/g, '_')}.pdf`);
    }

    async function enviarWhatsApp(itemStr) {
        try {
            const item = JSON.parse(itemStr);
            const enlace = enlaceVerificacionAbsoluto(item);
            if (!enlace) {
                alert('No se pudo obtener el enlace de verificación del recibo. Recargá el historial e intentá nuevamente.');
                return;
            }
            const textoMensaje = construirMensajeWhatsApp(item, enlace);
            const textoCodificado = encodeURIComponent(textoMensaje);
            let telefono = item.telefono || item.tel || item.celular || '';
            telefono = String(telefono).replace(/\D/g, '');
            let urlWA = '';
            if (telefono && telefono.length >= 7) {
                if (telefono.length === 8) telefono = '591' + telefono;
                urlWA = 'https://wa.me/' + telefono + '?text=' + textoCodificado;
            } else {
                urlWA = 'https://api.whatsapp.com/send?text=' + textoCodificado;
            }
            // Sin descarga ni espera: el clic abre WhatsApp directamente con el
            // enlace corto; el PDF sigue disponible en su botón aparte.
            const ventana = window.open(urlWA, '_blank');
            if (!ventana) {
                alert('No se pudo abrir WhatsApp. Habilitá las ventanas emergentes e intentá nuevamente.');
            }
        } catch (e) {
            console.error('Error en WhatsApp:', e);
            alert('Error al procesar el mensaje de WhatsApp.');
        }
    }




// ─────────────────────────────────────────────


document.addEventListener('DOMContentLoaded', () => {
    let catalogoGlobal = [];

    window.abrirModalCatalogo = function() {
        document.getElementById('modalCatalogo').style.display = 'flex';
        document.getElementById('formCatalogo').reset();
        document.getElementById('cat_id').value = '';
        document.getElementById('cat_equipo_input').style.display = 'none';
        document.getElementById('btnGuardarCat').innerHTML = '<i class="fas fa-save"></i> Guardar Modelo';
        cargarListaCatalogo();
    };

    window.cerrarModalCatalogo = function() {
        document.getElementById('modalCatalogo').style.display = 'none';
    };

    window.cargarListaCatalogo = async function() {
        const tablaCatalogoEl = document.getElementById('tablaCatalogo');
        if (tablaCatalogoEl && tablaCatalogoEl.dataset.accionesCatalogo !== '1') {
            tablaCatalogoEl.dataset.accionesCatalogo = '1';
            tablaCatalogoEl.addEventListener('click', function(evento) {
                const objetivo = evento.target && evento.target.closest ? evento.target.closest('[data-accion-catalogo]') : null;
                if (!objetivo) return;
                const accion = objetivo.getAttribute('data-accion-catalogo');
                const id = objetivo.getAttribute('data-id');
                if (accion === 'editar') {
                    window.editarCatalogo(id);
                } else if (accion === 'eliminar') {
                    const modelo = catalogoGlobal.find(m => String(m.id) === id);
                    if (modelo) window.eliminarCatalogo(id, modelo.nombre_modelo || '');
                }
            });
        }
        try {
            const res = await fetchWithAuth('/catalogo/listar');
            if (res.ok) {
                catalogoGlobal = await res.json();
                const tbody = document.getElementById('tablaCatalogo');
                const datalistModelos = document.getElementById('lista_modelos');
                const selectTipo = document.getElementById('cat_equipo_select');
                // [AUDITORÍA] ID "select_modelo" no existe en el HTML.
                // Se deja como null para que las guards "if(selectProforma)" sigan funcionando.
                const selectProforma = null;
                
                tbody.innerHTML = '';
                datalistModelos.innerHTML = '';
                
                selectTipo.innerHTML = '<option value="">-- Seleccionar --</option><option value="NUEVO_TIPO" style="color: #2a9d8f; font-weight: bold;">+ Escribir nuevo tipo...</option>';
                if(selectProforma) selectProforma.innerHTML = '<option value="">-- Seleccionar modelo --</option>';
                
                if (catalogoGlobal.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#888;">No hay modelos registrados.</td></tr>';
                    return;
                }

                const tiposUnicos = [...new Set(catalogoGlobal.map(m => m.equipo).filter(Boolean))];

                tiposUnicos.forEach(tipo => {
                    if(tipo !== 'NUEVO_TIPO') {
                        const tipoSeguro = escapeHtml(tipo);
                        selectTipo.innerHTML += `<option value="${tipoSeguro}">${tipoSeguro}</option>`;
                    }
                });

                tbody.innerHTML = catalogoGlobal.map(m => {
                    const idSeguro = escapeHtml(m.id);
                    const equipoSeguro = escapeHtml(m.equipo || 'N/A');
                    const nombreSeguro = escapeHtml(m.nombre_modelo || '');
                    return `
                        <tr style="cursor: pointer;" data-accion-catalogo="editar" data-id="${idSeguro}" title="Clic para editar">
                            <td><span class="badge badge-info">${equipoSeguro}</span></td>
                            <td><strong>${nombreSeguro}</strong></td>
                            <td style="text-align: center;" data-accion-catalogo="ninguna">
                                <button type="button" class="btn btn-warning btn-small" data-accion-catalogo="editar" data-id="${idSeguro}" title="Editar"><i class="fas fa-edit"></i></button>
                                <button type="button" class="btn btn-danger btn-small" data-accion-catalogo="eliminar" data-id="${idSeguro}" title="Eliminar"><i class="fas fa-trash"></i></button>
                            </td>
                        </tr>
                    `;
                }).join('');
                datalistModelos.innerHTML = catalogoGlobal.map(m => `<option value="${escapeHtml(m.nombre_modelo)}">`).join('');
                if(selectProforma) selectProforma.innerHTML = catalogoGlobal.map(m => `<option value="${escapeHtml(m.nombre_modelo)}">${escapeHtml(m.nombre_modelo)}</option>`).join('');
            }
        } catch (e) {
            console.error('Error al cargar catálogo', e);
        }
    };

    window.cambiarTipoEquipo = function(val) {
        const input = document.getElementById('cat_equipo_input');
        if (val === 'NUEVO_TIPO') {
            input.style.display = 'block';
            input.focus();
            input.value = '';
        } else {
            input.style.display = 'none';
            input.value = '';
        }
    };

    window.editarCatalogo = function(id) {
        const modelo = catalogoGlobal.find(m => String(m.id) === String(id));
        if (!modelo) return;

        document.getElementById('cat_id').value = modelo.id;
        document.getElementById('cat_nombre').value = modelo.nombre_modelo || '';
        document.getElementById('cat_especificaciones').value = (modelo.especificaciones || '').split(', ').join('\n');
        document.getElementById('cat_accesorios').value = (modelo.accesorios || '').split(', ').join('\n');

        const selectTipo = document.getElementById('cat_equipo_select');
        const inputTipo = document.getElementById('cat_equipo_input');

        let existe = false;
        for(let i=0; i<selectTipo.options.length; i++){
            if(selectTipo.options[i].value === (modelo.equipo || '')) {
                selectTipo.selectedIndex = i;
                existe = true;
                break;
            }
        }

        if(existe) {
            inputTipo.style.display = 'none';
            inputTipo.value = '';
        } else {
            selectTipo.value = 'NUEVO_TIPO';
            inputTipo.style.display = 'block';
            inputTipo.value = modelo.equipo || '';
        }

        document.getElementById('btnGuardarCat').innerHTML = '<i class="fas fa-edit"></i> Actualizar Modelo';
        document.getElementById('modalCatalogo').scrollTop = 0;
    };

    window.eliminarCatalogo = async function(id, nombre) {
        if (!confirm(`¿Estás seguro de eliminar el modelo "${nombre}" del catálogo?`)) return;
        try {
            const res = await fetchWithAuth(`/catalogo/eliminar/${id}`, { method: 'DELETE' });
            if (res.ok) {
                alert('✅ Modelo eliminado.');
                cargarListaCatalogo();
            } else {
                const data = await res.json();
                alert(data.error || 'Error al eliminar.');
            }
        } catch (e) {
            console.error(e);
            alert('Error de conexión.');
        }
    };

    const formCat = document.getElementById('formCatalogo');
    if (formCat) {
        formCat.addEventListener('submit', async function(e) {
            e.preventDefault();
            const id = document.getElementById('cat_id').value;
            const nombre = document.getElementById('cat_nombre').value.trim();
            const selectTipo = document.getElementById('cat_equipo_select');
            const inputTipo = document.getElementById('cat_equipo_input');

            let equipo = '';
            if (selectTipo.value === 'NUEVO_TIPO' || selectTipo.style.display === 'none') {
                equipo = inputTipo.value.trim();
            } else {
                equipo = selectTipo.value.trim();
            }

            const rawSpecs = document.getElementById('cat_especificaciones').value;
            const rawAcc = document.getElementById('cat_accesorios').value;

            if (!nombre || !rawSpecs || !equipo) {
                alert('El Tipo de Equipo, Nombre y Especificaciones son obligatorios.');
                return;
            }

            let specsFormateadas = [];
            rawSpecs.split('\n').forEach(linea => {
                if (linea.trim() === '') return;
                const partes = linea.split('\t');
                if (partes.length >= 2) {
                    if (partes[0].toLowerCase() !== 'caracteristica') {
                        specsFormateadas.push(partes[0].trim() + ': ' + partes[1].trim());
                    }
                } else {
                    specsFormateadas.push(linea.trim());
                }
            });

            let accFormateados = [];
            if(rawAcc) {
                rawAcc.split('\n').forEach(linea => {
                    if (linea.trim() === '') return;
                    const partes = linea.split('\t');
                    if (partes.length >= 2) {
                        if (partes[0].toLowerCase() !== 'tipo / equipo') {
                            accFormateados.push(partes[0].trim() + ': ' + partes[1].trim());
                        }
                    } else {
                        accFormateados.push(linea.trim());
                    }
                });
            }

            const payload = {
                nombre_modelo: nombre,
                equipo: equipo,
                especificaciones: specsFormateadas.join(', '),
                accesorios: accFormateados.join(', ')
            };

            try {
                const url = id ? `/catalogo/editar/${id}` : '/catalogo/agregar';
                const method = id ? 'PUT' : 'POST';
                const res = await fetchWithAuth(url, {
                    method: method,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();
                if (res.ok) {
                    alert(id ? '✅ Modelo actualizado.' : '✅ Modelo agregado exitosamente.');
                    document.getElementById('formCatalogo').reset();
                    document.getElementById('cat_id').value = '';
                    document.getElementById('cat_equipo_input').style.display = 'none';
                    document.getElementById('btnGuardarCat').innerHTML = '<i class="fas fa-save"></i> Guardar Modelo';
                    cargarListaCatalogo();
                } else {
                    alert(data.error || 'Error al guardar.');
                }
            } catch (err) {
                console.error(err);
                alert('Error de conexión.');
            }
        });
    }

});

// ==========================================
// MÓDULO DE PROFORMAS GLOBAL (V3 - CÁLCULOS Y RECARGOS)
// ==========================================

async function abrirModalNuevaProforma() {
    document.getElementById('modalNuevaProforma').style.display = 'flex';
    document.getElementById('prof_accesorios_wrapper').style.display = 'none';
    document.getElementById('prof_correlativo').innerText = 'N.º ' + Math.floor(Math.random() * 900 + 100);
    
    // Limpiar campos de cálculo
    document.getElementById('prof_precio_base').value = '0';
    document.getElementById('prof_porcentaje').value = '0';
    document.getElementById('prof_cuota_inicial').value = '0';
    document.getElementById('prof_num_cuotas').value = '10';
    calcularProforma();
    
    const selectCat = document.getElementById('prof_categoria');
    selectCat.innerHTML = '<option value="">Cargando...</option>';
    
    try {
        const res = await fetchWithAuth('/catalogo/listar');
        const data = await res.json();
        window.catalogoProforma = data; 
        
        selectCat.innerHTML = '<option value="">-- Seleccionar --</option>';
        const categorias = [...new Set(data.map(m => m.equipo))].filter(Boolean);
        
        categorias.forEach(cat => {
            const catSegura = escapeHtml(cat);
            selectCat.innerHTML += `<option value="${catSegura}">${catSegura}</option>`;
        });
        
        document.getElementById('prof_modelo').innerHTML = '<option value="">-- Seleccionar --</option>';
    } catch (e) {
        console.error(e);
        selectCat.innerHTML = '<option value="">Error al cargar</option>';
    }
}

function cerrarModalNuevaProforma() {
    document.getElementById('modalNuevaProforma').style.display = 'none';
}

function filtrarModelosProforma() {
    const catSeleccionada = document.getElementById('prof_categoria').value;
    const selectModelo = document.getElementById('prof_modelo');
    selectModelo.innerHTML = '<option value="">-- Seleccionar --</option>';
    document.getElementById('prof_accesorios_wrapper').style.display = 'none';
    
    if (!catSeleccionada || !window.catalogoProforma) return;
    
    const filtrados = window.catalogoProforma.filter(m => m.equipo === catSeleccionada);
    filtrados.forEach(m => {
        selectModelo.innerHTML += `<option value="${escapeHtml(m.id)}">${escapeHtml(m.nombre_modelo)}</option>`;
    });
}

function cargarAccesoriosProforma() {
    const modeloId = document.getElementById('prof_modelo').value;
    const wrapper = document.getElementById('prof_accesorios_wrapper');
    const list = document.getElementById('prof_accesorios_list');
    
    if (!modeloId || !window.catalogoProforma) {
        wrapper.style.display = 'none';
        return;
    }

    const modelo = window.catalogoProforma.find(m => m.id == modeloId);
    if (!modelo || !modelo.accesorios) {
        wrapper.style.display = 'none';
        return;
    }

    const accesorios = modelo.accesorios.split(/,|\n/).filter(a => a.trim() !== '');
    
    if (accesorios.length === 0) {
        wrapper.style.display = 'none';
        return;
    }

    list.innerHTML = '';
    accesorios.forEach((acc, index) => {
        const accesorioSeguro = escapeHtml(acc.trim());
        list.innerHTML += `
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; margin-bottom: 5px;">
                <input type="checkbox" class="prof-acc-check" value="${accesorioSeguro}" checked style="width: 16px; height: 16px;">
                <span>${accesorioSeguro}</span>
            </label>
        `;
    });
    
    wrapper.style.display = 'block';
}

function limpiarFormularioProforma() {
    document.getElementById('prof_cliente').value = '';
    document.getElementById('prof_ci').value = '';
    document.getElementById('prof_tel').value = '';
    document.getElementById('prof_direccion').value = '';
    document.getElementById('prof_precio_base').value = '0';
    document.getElementById('prof_porcentaje').value = '0';
    document.getElementById('prof_cuota_inicial').value = '0';
    document.getElementById('prof_num_cuotas').value = '10';
    document.getElementById('prof_categoria').value = '';
    document.getElementById('prof_modelo').innerHTML = '<option value="">-- Seleccionar --</option>';
    document.getElementById('prof_accesorios_wrapper').style.display = 'none';
    calcularProforma(); // Resetea los visuales
}

// FUNCIÓN DE CÁLCULO EN TIEMPO REAL
function calcularProforma() {
    const precioBase = parseFloat(document.getElementById('prof_precio_base').value) || 0;
    const porcentaje = parseFloat(document.getElementById('prof_porcentaje').value) || 0;
    const inicial = parseFloat(document.getElementById('prof_cuota_inicial').value) || 0;
    const cuotas = parseInt(document.getElementById('prof_num_cuotas').value) || 1;

    if (precioBase <= 0) {
        document.getElementById('calc_recargo').innerText = '0 Bs.';
        document.getElementById('calc_total_credito').innerText = '0 Bs.';
        document.getElementById('calc_saldo').innerText = '0 Bs.';
        document.getElementById('calc_cuota').innerText = '0 Bs.';
        return;
    }

    // Lógica de negocio
    const recargo = precioBase * (porcentaje / 100);
    const totalCredito = precioBase + recargo;
    let saldo = totalCredito - inicial;
    if (saldo < 0) saldo = 0;
    
    // Redondeo a entero
    const cuotaMensual = Math.round(saldo / cuotas);

    // Actualizar DOM
    document.getElementById('calc_recargo').innerText = `${recargo.toFixed(2)} Bs.`;
    document.getElementById('calc_total_credito').innerText = `${totalCredito.toFixed(2)} Bs.`;
    document.getElementById('calc_saldo').innerText = `${saldo.toFixed(2)} Bs.`;
    document.getElementById('calc_cuota').innerText = `${cuotaMensual} Bs.`;
}

// GENERAR PDF PROFORMA GLOBAL
async function generarPDFProformaGlobal() {
    const modeloId = document.getElementById('prof_modelo').value;
    if (!modeloId) return alert("Por favor, selecciona un modelo del catálogo.");

    const modelo = window.catalogoProforma.find(m => m.id == modeloId);
    if (!modelo) return alert("Error al obtener los datos del modelo.");

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });

    const logoDataUrl = await cargarLogoPDF();
    // Colores corporativos
    const COLOR_AZUL = [15, 76, 92];
    const COLOR_VERDE = [15, 118, 110];
    const COLOR_ROJO = [220, 38, 38];
    const COLOR_TEXTO = [30, 41, 59];
    const COLOR_MUTED = [100, 116, 139];
    const COLOR_BORDE = [203, 213, 225];
    const COLOR_FONDO = [248, 250, 252];

    const margenX = 14;
    const anchoUtil = 182;

    // 1. Obtener datos
    const cliente = (document.getElementById('prof_cliente').value || '-').trim();
    const ci = (document.getElementById('prof_ci').value || '-').trim();
    const tel = (document.getElementById('prof_tel').value || '-').trim();
    const ciudad = (document.getElementById('prof_ciudad').value || '-').trim();
    const direccion = (document.getElementById('prof_direccion').value || '-').trim();
    const correlativo = (document.getElementById('prof_correlativo').innerText || '').trim();

    // Datos del plan de pago
    const precioBase = parseFloat(document.getElementById('prof_precio_base').value) || 0;
    const porcentaje = parseFloat(document.getElementById('prof_porcentaje').value) || 0;
    const cuotaInicial = parseFloat(document.getElementById('prof_cuota_inicial').value) || 0;
    const numCuotas = parseInt(document.getElementById('prof_num_cuotas').value) || 1;

    // Cálculos para el PDF
    const recargo = precioBase * (porcentaje / 100);
    const precioTotal = precioBase + recargo; 
    let saldoRestante = precioTotal - cuotaInicial;
    if (saldoRestante < 0) saldoRestante = 0;
    
    const valorCuotaEntero = Math.round(saldoRestante / numCuotas);
    const saldoRedondeadoTotal = valorCuotaEntero * numCuotas;

    const formatBs = (num) => `${Number.isInteger(num) ? num : num.toFixed(2)} Bs.`;

    const dibujarTituloSeccion = (texto, y) => {
        doc.setFillColor(...COLOR_AZUL);
        doc.roundedRect(margenX, y, anchoUtil, 7.5, 3.5, 3.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(texto, margenX + 5, y + 5);
    };

    // 2. Encabezado
    let y = 10;
    const altoHeader = 25;
    doc.setDrawColor(...COLOR_BORDE);
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(0.35);
    doc.roundedRect(margenX, y, anchoUtil, altoHeader, 4, 4, 'FD');

    if (logoDataUrl) { try { doc.addImage(logoDataUrl, 'PNG', margenX + 4, y + 3, 22, 19); } catch (e) {} }

    doc.setFont("helvetica", "bold"); doc.setFontSize(13.5); doc.setTextColor(...COLOR_AZUL);
    doc.text("INTEGRACIÓN TECNOLÓGICA", margenX + 29, y + 10.5);
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...COLOR_VERDE);
    doc.text("TECNOLOGÍA A TU ALCANCE, PASO A PASO.", margenX + 29, y + 16.5);

    const xDerecha = margenX + anchoUtil - 4;
    doc.setFontSize(10.5); doc.setTextColor(...COLOR_ROJO);
    doc.text("PROFORMA / COTIZACIÓN", xDerecha, y + 8, { align: "right" });
    
    const textoCorr = correlativo.startsWith('N.') ? correlativo : `N.º ${correlativo}`;
    doc.setFillColor(254, 242, 242); doc.setDrawColor(252, 165, 165);
    doc.roundedRect(xDerecha - 26, y + 15.5, 26, 6.5, 3, 3, 'FD');
    doc.setFontSize(8); doc.text(textoCorr, xDerecha - 13, y + 19.8, { align: "center" });

    // 3. Datos Cliente
    y += altoHeader + 4;
    const altoCliente = 16;
    const col1 = margenX + 4, col2 = margenX + 64, col3 = margenX + 128;

    doc.setDrawColor(...COLOR_BORDE); doc.setFillColor(255, 255, 255);
    doc.roundedRect(margenX, y, anchoUtil, altoCliente, 3, 3, 'FD');
    doc.setDrawColor(226, 232, 240);
    doc.line(margenX, y + 8, margenX + anchoUtil, y + 8);
    doc.line(col2 - 3, y, col2 - 3, y + altoCliente);
    doc.line(col3 - 3, y, col3 - 3, y + altoCliente);

    const fecha = new Date().toLocaleDateString('es-BO', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/La_Paz' });
    doc.setFontSize(8);
    
    doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
    doc.text("CLIENTE:", col1, y + 5.3); doc.text("FECHA:", col2, y + 5.3); doc.text("TEL.:", col3, y + 5.3);
    doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
    doc.text(doc.splitTextToSize(cliente, 38)[0], col1 + 16, y + 5.3);
    doc.text(doc.splitTextToSize(fecha, 43)[0], col2 + 13, y + 5.3);
    doc.text(doc.splitTextToSize(tel, 40)[0], col3 + 9, y + 5.3);

    doc.setFont("helvetica", "bold"); doc.setTextColor(...COLOR_TEXTO);
    doc.text("C.I.:", col1, y + 13.3); doc.text("DIRECCIÓN:", col2, y + 13.3); doc.text("CIUDAD:", col3, y + 13.3);
    doc.setFont("helvetica", "normal"); doc.setTextColor(...COLOR_MUTED);
    doc.text(doc.splitTextToSize(ci, 42)[0], col1 + 10, y + 13.3);
    doc.text(doc.splitTextToSize(direccion, 36)[0], col2 + 20, y + 13.3);
    doc.text(doc.splitTextToSize(ciudad, 36)[0], col3 + 15, y + 13.3);

    // 4. Especificaciones
    y += altoCliente + 4;
    dibujarTituloSeccion(`DETALLE DE LA COTIZACIÓN: ${modelo.nombre_modelo.toUpperCase()}`, y);

    let specsArray = [];
    if (modelo.especificaciones) {
        specsArray = modelo.especificaciones.split(/,|\n/).map(s => s.trim()).filter(Boolean).map(s => {
            const idx = s.indexOf(':');
            return idx !== -1 ? [s.slice(0, idx).trim(), s.slice(idx + 1).trim()] : ['CARACTERÍSTICA', s];
        });
    }

    doc.autoTable({
        startY: y + 8.5, head: [['CARACTERÍSTICA', 'ESPECIFICACIÓN']], body: specsArray, theme: 'grid',
        styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.2, textColor: COLOR_TEXTO, lineColor: COLOR_BORDE, lineWidth: 0.25 },
        headStyles: { fillColor: COLOR_FONDO, textColor: COLOR_TEXTO, fontStyle: 'bold', fontSize: 8, cellPadding: 1 },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 52, textColor: COLOR_TEXTO }, 1: { textColor: COLOR_MUTED } },
        margin: { left: margenX, right: margenX }
    });

    // 5. Accesorios
    y = doc.lastAutoTable.finalY + 4;
    const accArray = [['Equipo Principal', modelo.nombre_modelo]];
    document.querySelectorAll('.prof-acc-check:checked').forEach(chk => accArray.push(['Accesorio', chk.value]));

    if (accArray.length > 1) {
        dibujarTituloSeccion("EQUIPO Y OTROS ACCESORIOS", y);
        doc.autoTable({
            startY: y + 8.5, head: [['TIPO / EQUIPO', 'MARCA / MODELO / DETALLE']], body: accArray, theme: 'grid',
            styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.2, textColor: COLOR_TEXTO, lineColor: COLOR_BORDE, lineWidth: 0.25 },
            headStyles: { fillColor: COLOR_FONDO, textColor: COLOR_TEXTO, fontStyle: 'bold', fontSize: 8, cellPadding: 1 },
            columnStyles: { 0: { fontStyle: 'bold', cellWidth: 52, textColor: COLOR_TEXTO }, 1: { textColor: COLOR_MUTED } },
            margin: { left: margenX, right: margenX }
        });
        y = doc.lastAutoTable.finalY + 4;
    }

    // ==========================================
    // 6. PLAN DE PAGOS (Diseño bicolor corregido)
    // ==========================================
    y += 2;
    
    // Título "Precio a Crédito" (Azul oscuro)
    doc.setFillColor(...COLOR_AZUL);
    doc.roundedRect(margenX, y, anchoUtil, 8, 2, 2, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(11);
    doc.text(`PRECIO A CRÉDITO: ${formatBs(precioTotal)}`, margenX + (anchoUtil / 2), y + 5.5, { align: "center" });

    // Sub-barra: Cuota inicial y N Cuotas (Blanco con líneas)
    y += 8;
    doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE); doc.setLineWidth(0.2);
    doc.rect(margenX, y, anchoUtil, 8, 'FD');
    doc.line(margenX + (anchoUtil / 2), y, margenX + (anchoUtil / 2), y + 8);

    doc.setFontSize(9); doc.setTextColor(...COLOR_TEXTO);
    doc.text(`Cuota inicial: ${formatBs(cuotaInicial)}`, margenX + 4, y + 5.5);
    doc.text(`${numCuotas} cuotas de Bs. ${valorCuotaEntero}`, margenX + (anchoUtil / 2) + 4, y + 5.5);

    // Tabla de Pagos con autoTable (Fondo blanco garantizado)
    y += 8;
    doc.autoTable({
        startY: y,
        head: [['PLAN DE PAGO A CRÉDITO', 'MONTO']],
        body: [
            ['Cuota inicial', formatBs(cuotaInicial)],
            [`${numCuotas} cuotas`, formatBs(saldoRedondeadoTotal)],
            ['TOTAL, A CRÉDITO RESTANTE:', formatBs(saldoRedondeadoTotal)]
        ],
        theme: 'plain',
        styles: {
            font: 'helvetica',
            fontSize: 9,
            cellPadding: 1,
            textColor: COLOR_TEXTO,
            lineColor: COLOR_BORDE,
            lineWidth: 0.2
        },
        headStyles: {
            fillColor: COLOR_FONDO,
            textColor: COLOR_TEXTO,
            fontStyle: 'bold',
            lineWidth: 0.2,
            lineColor: COLOR_BORDE
        },
        bodyStyles: {
            fillColor: [255, 255, 255], // Forzar fondo blanco para evitar las barras negras
            lineWidth: 0.2,
            lineColor: COLOR_BORDE
        },
        columnStyles: {
            0: { cellWidth: anchoUtil * 0.65, fontStyle: 'bold' },
            1: { halign: 'right', cellWidth: anchoUtil * 0.35, fontStyle: 'bold' }
        },
        didParseCell: function(data) {
            // Pintar de color bicolor SOLO la última fila (Total)
            if (data.section === 'body' && data.row.index === 2) {
                data.cell.styles.textColor = [255, 255, 255];
                data.cell.styles.fillColor = data.column.index === 0 ? COLOR_VERDE : COLOR_AZUL;
            }
        },
        margin: { left: margenX, right: margenX }
    });

    // Actualizar posición Y para las firmas
    y = doc.lastAutoTable.finalY + 10;

    // 7. Nota, Firmas y Pie de Página
    if (y > 230) { doc.addPage(); y = 15; }

    doc.setFont("helvetica", "bolditalic"); doc.setFontSize(8); doc.setTextColor(...COLOR_VERDE);
    doc.text("*Nota: La proforma tiene validez para 5 días a partir de la fecha de emisión", margenX, y);

    y += 10;
    const altoFirmas = 18;
    doc.setFillColor(255, 255, 255); doc.setDrawColor(...COLOR_BORDE);
    doc.roundedRect(margenX, y, anchoUtil, altoFirmas, 3, 3, 'FD');

    const lineaY = y + 11.5;
    doc.setDrawColor(...COLOR_TEXTO); doc.setLineWidth(0.35);
    doc.line(margenX + 16, lineaY, margenX + 82, lineaY);
    doc.line(margenX + 100, lineaY, margenX + 166, lineaY);

    doc.setFontSize(8); doc.setTextColor(...COLOR_TEXTO);
    doc.text("Elaborado / Entregado", margenX + 49, lineaY + 4.2, { align: "center" });
    doc.text("Cliente / Aceptación", margenX + 133, lineaY + 4.2, { align: "center" });

    // Barra inferior de contacto (Footer)
    y += altoFirmas + 3.5;
    const altoFooter = 11;
    doc.setFillColor(...COLOR_FONDO); doc.setDrawColor(...COLOR_BORDE);
    doc.roundedRect(margenX, y, anchoUtil, altoFooter, 3, 3, 'FD');
    
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...COLOR_TEXTO);
    doc.text("Tel.: 70862112 Lic. Mauricio Ribera  |  Tel.: 71414917 Lic. Rene Moreira", 105, y + 4.5, { align: "center" });
    
    doc.setFont("helvetica", "bolditalic"); doc.setTextColor(...COLOR_VERDE);
    doc.text("En Integración Tecnológica, valoramos que nos permitas acompañarte en tu crecimiento", 105, y + 8.8, { align: "center" });

    // 8. Guardar
    const nombreLimpio = `${modelo.nombre_modelo}_${cliente}`.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_-]+/g, '_').replace(/^_+|_+$/g, '');
    doc.save(`Proforma_${nombreLimpio || 'Cotizacion'}.pdf`);
}

// ============================================================
// Recordatorio de pago por WhatsApp (Resumen del Cliente)
// ============================================================
function normalizarTelefonoWA(tel) {
  if (!tel) return '';
  var n = String(tel).replace(/\D/g, '');
  if (!n) return '';
  if (n.length === 8) return '591' + n;
  if (n.length === 9 && n.charAt(0) === '0') return '591' + n.slice(1);
  if (n.length === 11 && n.slice(0, 3) === '591') return n;
  return n;
}

function _mesNumeroRecordatorio(str) {
  if (!str) return 0;
  var s = String(str).toLowerCase().trim();
  if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  var first = s.split(/\s+/)[0];
  var mapa = {
    enero:1, febrero:2, marzo:3, abril:4, mayo:5, junio:6,
    julio:7, agosto:8, septiembre:9, setiembre:9, octubre:10, noviembre:11, diciembre:12
  };
  return mapa[s] || mapa[first] || 0;
}

function calcularMesRecordatorio(c) {
  var MESES = ['enero','febrero','marzo','abril','mayo','junio',
               'julio','agosto','septiembre','octubre','noviembre','diciembre'];
  var hist = (typeof historialCompleto !== 'undefined' && Array.isArray(historialCompleto)) ? historialCompleto : [];
  var maxCuota = 0;
  var mesMax = 0;
  var anioMax = new Date().getFullYear();
  var mesInicial = 0;
  var anioInicial = anioMax;

  for (var i = 0; i < hist.length; i++) {
    var h = hist[i] || {};
    var est = String(h.estadoCuota || h.estado_cuota || '').toUpperCase();
    if (est.indexOf('ANULAD') >= 0 || est.indexOf('CONTADO') >= 0) continue;
    var mNum = _mesNumeroRecordatorio(h.mes);
    if (!mNum) continue;
    var mYearMatch = String(h.fecha || '').match(/(\d{4})/);
    var yNum = mYearMatch ? parseInt(mYearMatch[1], 10) : anioMax;

    if (est.indexOf('INICIAL') >= 0) {
      mesInicial = mNum;
      anioInicial = yNum;
      continue;
    }
    var numMatch = est.match(/(\d+)/);
    var nCuota = numMatch ? parseInt(numMatch[1], 10) : 0;
    if (nCuota >= maxCuota) {
      maxCuota = nCuota;
      mesMax = mNum;
      anioMax = yNum;
    } else if (nCuota === 0 && mNum >= mesMax) {
      mesMax = mNum;
      anioMax = yNum;
    }
  }

  var baseMes = mesMax || mesInicial;
  var baseAnio = mesMax ? anioMax : anioInicial;

  if (baseMes) {
    var nextMes = baseMes + 1;
    if (nextMes > 12) { nextMes = 1; baseAnio += 1; }
    return MESES[nextMes - 1] + ' ' + baseAnio;
  }

  var elMes = document.getElementById('c_mes') || document.getElementById('mes_afectado');
  if (elMes && elMes.value && elMes.value.trim()) {
    return elMes.value.trim().toLowerCase();
  }

  var hoy = new Date();
  return MESES[hoy.getMonth()] + ' ' + hoy.getFullYear();
}

function enviarRecordatorioPago() {
  var c = (typeof datosClienteActual !== 'undefined' && datosClienteActual) ? datosClienteActual : null;
  if (!c || !c.cliente) { alert('No hay cliente cargado.'); return; }

  var telRaw = c.telefono || c.telefonoCliente || c.celular || c.ci_telefono || '';
  var tel = (typeof normalizarTelefono === 'function')
    ? normalizarTelefono(telRaw)
    : normalizarTelefonoWA(telRaw);

  if (!tel) {
    alert('Este cliente no tiene telefono registrado. Agregalo en "Editar" antes de enviar el recordatorio.');
    return;
  }

  var nombre = (c.cliente || c.nombre || '').trim() || 'estimado cliente';

  var saldo = null;
  if (typeof historialCompleto !== 'undefined' && Array.isArray(historialCompleto) &&
      typeof calcularSaldoPendiente === 'function' && c.montoTotal != null) {
    saldo = calcularSaldoPendiente(historialCompleto, c.montoTotal);
  } else if (typeof c.saldoPendiente !== 'undefined' && c.saldoPendiente !== null) {
    saldo = Number(c.saldoPendiente);
  } else if (typeof c.saldo !== 'undefined' && c.saldo !== null) {
    saldo = Number(c.saldo);
  } else {
    var elSaldo = document.getElementById('resumen_saldo_pendiente');
    if (elSaldo) {
      var sm = String(elSaldo.textContent || '').replace(',', '.').match(/-?[\d.]+/);
      if (sm) saldo = parseFloat(sm[0]);
    }
  }

  if (saldo !== null && !isNaN(saldo) && saldo <= 0.009) {
    if (!confirm('El cliente no tiene saldo pendiente. \u00BFEnviar el recordatorio igual?')) return;
  }

  var mes = calcularMesRecordatorio(c);
  var h = new Date().getHours();
  var saludo = h < 12 ? 'Buenos d\u00EDas' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');

  var msg =
    '*INTEGRACI\u00D3N TECNOL\u00D3GICA*\n' +
    '_Tecnolog\u00EDa a tu alcance, paso a paso_\n\n' +
    saludo + ', *' + nombre + '*.\n\n' +
    'Le recordamos que ya se encuentra habilitado el sistema para el pago de su cuota del mes de *' + mes + '*.\n\n' +
    'De antemano, gracias. ' + String.fromCodePoint(0x1F91D);

  var waUrl = 'https://wa.me/' + tel + '?text=' + encodeURIComponent(msg);
  window.open(waUrl, '_blank', 'noopener');
}

// Delegacion: funciona aunque el boton se re-renderice al cambiar cliente
document.addEventListener('click', function (e) {
  var t = e.target;
  if (t && t.closest && t.closest('#btnRecordatorioWA')) {
    e.preventDefault();
    enviarRecordatorioPago();
  }
});