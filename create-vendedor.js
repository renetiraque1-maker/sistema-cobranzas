// create-vendedor.js - v1.0
// Crea / actualiza un usuario con rol VENTAS (Supabase Auth + profiles.role)
// Uso: node create-vendedor.js tu@email.com
//      o define VENDEDOR_EMAIL / VENDEDOR_PASSWORD en .env
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const readline = require('readline');

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
    console.error('ERROR: faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env');
    process.exit(1);
}
const supabase = createClient(URL, KEY);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const pregunta = (q) => new Promise((res) => rl.question(q, (r) => res(r.trim())));

async function findUserByEmail(email) {
    let page = 1, perPage = 100;
    while (true) {
        const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
        if (error) throw error;
        const found = data.users.find(u => u.email === email);
        if (found) return found;
        if (data.users.length < perPage) return null;
        page++;
    }
}

async function main() {
    console.log('\nCreacion / Actualizacion de VENDEDOR (rol VENTAS)');
    console.log('==================================================\n');
    const email = process.env.VENDEDOR_EMAIL || process.argv[2];
    if (!email || !email.includes('@')) {
        console.error('Uso: node create-vendedor.js tu@email.com');
        console.error('   O define VENDEDOR_EMAIL en .env');
        process.exit(1);
    }
    console.log('Buscando: ' + email);
    let user = await findUserByEmail(email);
    let userId;
    if (user) {
        console.log('Encontrado (ID: ' + user.id + ')');
        userId = user.id;
    } else {
        console.log('No existe, creando cuenta nueva...');
        const pw = process.env.VENDEDOR_PASSWORD || await pregunta('Password (min. 6): ');
        if (pw.length < 6) {
            console.error('ERROR: minimo 6 caracteres');
            rl.close();
            process.exit(1);
        }
        const { data: nu, error } = await supabase.auth.admin.createUser({
            email, password: pw, email_confirm: true
        });
        if (error) { console.error('ERROR:', error.message); rl.close(); process.exit(1); }
        console.log('Creado (ID: ' + nu.user.id + ')');
        userId = nu.user.id;
    }
    console.log('\nAsignando rol VENTAS...');
    const { data: prof } = await supabase.from('profiles').select('id, role').eq('id', userId).maybeSingle();
    let result;
    if (prof) {
        result = await supabase.from('profiles').update({ role: 'VENTAS' }).eq('id', userId);
        console.log('Perfil actualizado');
    } else {
        result = await supabase.from('profiles').insert([{ id: userId, email, role: 'VENTAS' }]);
        console.log('Perfil creado');
    }
    if (result.error) {
        if (!prof) await supabase.auth.admin.deleteUser(userId).catch(() => {});
        console.error('ERROR:', result.error.message);
        rl.close();
        process.exit(1);
    }
    const { data: verif } = await supabase.from('profiles').select('role').eq('id', userId).single();
    console.log('\nVENDEDOR configurado: ' + email);
    console.log('   profile.role = ' + (verif ? verif.role : '(no verificado)'));
    rl.close();
}

main().catch(e => { console.error('ERROR FATAL:', e); rl.close(); process.exit(1); });