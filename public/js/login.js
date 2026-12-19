'use strict';

// C-02 / CSP: codigo de login movido desde login.html para no usar script inline.
(function () {
  const SUPABASE_URL = 'https://jzphjuzluogyciyzlkad.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_KJIcDOUmiiaJV-pzZImeCg_o21_C01D';
  const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const logo = document.getElementById('loginLogo');
  if (logo) logo.addEventListener('error', () => { logo.style.display = 'none'; });

  (async function checkSession() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;
    try {
      const res = await fetch('/perfil', { headers: { Authorization: `Bearer ${session.access_token}` } });
      if (res.ok) {
        const perfil = await res.json();
        window.location.href = perfil.role === 'VENTAS' ? '/ventas.html' : '/';
        return;
      }
    } catch (e) {}
    window.location.href = '/';
  })();

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const errorMsg = document.getElementById('errorMsg');
    errorMsg.textContent = '';
    if (!email || !password) { errorMsg.textContent = 'Completa todos los campos.'; return; }
    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) { errorMsg.textContent = '❌ ' + error.message; return; }
      if (!data.session) { errorMsg.textContent = 'No se pudo iniciar sesión.'; return; }
      const token = data.session.access_token;
      const res = await fetch('/perfil', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        await supabaseClient.auth.signOut();
        errorMsg.textContent = 'Error al obtener permisos. Contacta al administrador.';
        return;
      }
      const perfil = await res.json();
      localStorage.setItem('userRole', perfil.role);
      localStorage.setItem('userEmail', perfil.email);
      window.location.href = perfil.role === 'VENTAS' ? '/ventas.html' : '/';
    } catch (err) {
      console.error(err);
      errorMsg.textContent = 'Error de conexión.';
    }
  });
})();
