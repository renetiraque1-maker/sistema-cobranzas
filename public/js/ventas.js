// public/js/ventas.js - Modulo Ventas (Opcion B, aislado)
// Sprint 1: bootstrap, auth, welcome, ping
// Depende de: @supabase/supabase-js@2 (cargado por ventas.html)

(function () {
  'use strict';

  const SUPABASE_URL = 'https://jzphjuzluogyciyzlkad.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_KJIcDOUmiiaJV-pzZImeCg_o21_C01D';
  const ALLOWED_ROLES = ['VENTAS', 'SUPER_USUARIO'];

  const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  function showView(id) {
    ['loadingView', 'deniedView', 'welcomeView'].forEach(function (v) {
      const el = document.getElementById(v);
      if (el) el.style.display = (v === id) ? '' : 'none';
    });
  }

  function setStatus(msg, kind) {
    const el = document.getElementById('statusMsg');
    if (!el) return;
    el.textContent = msg;
    el.className = 'status ' + (kind || 'info');
  }

  function fetchWithAuth(url, options) {
    options = options || {};
    const token = localStorage.getItem('supabaseAccessToken');
    const headers = Object.assign({}, options.headers || {}, {
      'Authorization': 'Bearer ' + token
    });
    return fetch(url, Object.assign({}, options, { headers: headers }));
  }

  (async function init() {
    try {
      const sessionRes = await supabaseClient.auth.getSession();
      const session = sessionRes.data && sessionRes.data.session;
      if (!session) {
        window.location.href = '/login';
        return;
      }

      localStorage.setItem('supabaseAccessToken', session.access_token);
      if (!localStorage.getItem('userEmail') && session.user && session.user.email) {
        localStorage.setItem('userEmail', session.user.email);
      }

      let role = localStorage.getItem('userRole');
      let email = localStorage.getItem('userEmail') || 'Usuario';

      if (!role) {
        try {
          const res = await fetch('/perfil', {
            headers: { Authorization: 'Bearer ' + session.access_token }
          });
          if (res.ok) {
            const perfil = await res.json();
            role = perfil.role;
            email = perfil.email || email;
            localStorage.setItem('userRole', role);
            localStorage.setItem('userEmail', email);
          }
        } catch (e) { /* fallthrough */ }
      }

      if (!role) {
        window.location.href = '/login';
        return;
      }

      if (ALLOWED_ROLES.indexOf(role) === -1) {
        document.getElementById('deniedRole').textContent = role;
        showView('deniedView');
        return;
      }

      document.getElementById('userWelcome').textContent = email;
      document.getElementById('userRole').textContent = role;
      document.getElementById('backLink').style.display = (role === 'SUPER_USUARIO') ? '' : 'none';
      showView('welcomeView');

      setStatus('Verificando conexion con el servidor...', 'info');
      try {
        const res = await fetchWithAuth('/api/ventas/ping');
        const data = await res.json().catch(function () { return {}; });
        if (res.ok && data.ok) {
          setStatus('Conexion OK - modulo: ' + data.module + ', db: ' + data.db + ', rol: ' + data.role, 'ok');
        } else {
          setStatus('Error de conexion: ' + (data.error || ('HTTP ' + res.status)), 'err');
        }
      } catch (e) {
        setStatus('Error de red: ' + e.message, 'err');
      }
    } catch (e) {
      console.error('init error:', e);
      setStatus('Error inicial: ' + e.message, 'err');
    }
  })();
})();