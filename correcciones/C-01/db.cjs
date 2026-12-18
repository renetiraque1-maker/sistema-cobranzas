'use strict';

// C-01 - Migración y verificación de la RPC de ventas.
// Uso:
//   node db.cjs apply <projectRoot> <backupDir>
//   node db.cjs verify <projectRoot>
//   node db.cjs rollback <projectRoot> <backupDir>
// C01_DRY_RUN=1 hace que apply ejecute y valide todo dentro de una transacción
// que termina en ROLLBACK (no persiste cambios de base).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

const NUEVA_FIRMA = 'public.v_crear_venta_con_pago(text, text, text, text, jsonb, uuid, numeric)';
const VIEJA_FIRMA = 'public.v_crear_venta(text, text, text, text, jsonb, uuid)';
const MD5_VIEJA_BASE = '01f240221190ecf8a3075739bb5e6ba5';
const MD5_ENVOLTORIO = '0b09e316259cc877d9cd496e74d895f6';
const MD5_NUEVA = 'cb700755db193af0cfe2e7718a7e5d4e';

function getDbUrl(projectRoot) {
  if (process.env.C01_DB_URL) return process.env.C01_DB_URL;
  const ruta = path.join(projectRoot, 'z ala sevidor.txt');
  if (!fs.existsSync(ruta)) {
    throw new Error('No se encontró la cadena de conexión local. Definí C01_DB_URL o restaurá el archivo de configuración local.');
  }
  const texto = fs.readFileSync(ruta, 'utf8');
  const m = texto.match(/postgresql:\/\/[^\s'"`]+/);
  if (!m) throw new Error('No se encontró una cadena de conexión PostgreSQL en la configuración local.');
  return m[0];
}

function crearCliente(projectRoot) {
  return new Client({
    connectionString: getDbUrl(projectRoot),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
    application_name: 'sistema-cobranzas-C01'
  });
}

async function leerEstado(client) {
  const r = await client.query(`
    SELECT p.proname,
           md5(pg_get_functiondef(p.oid)) AS md5,
           pg_get_functiondef(p.oid) AS definicion,
           p.prosecdef,
           p.proconfig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('v_crear_venta', 'v_crear_venta_con_pago')
     ORDER BY p.proname
  `);
  const porNombre = {};
  for (const fila of r.rows) porNombre[fila.proname] = fila;

  const vieja = porNombre.v_crear_venta || null;
  const nueva = porNombre.v_crear_venta_con_pago || null;
  let tipo = 'otro';
  if (!vieja && !nueva) tipo = 'sin_funciones';
  else if (vieja && !nueva && vieja.md5 === MD5_VIEJA_BASE) tipo = 'base';
  else if (vieja && nueva && vieja.md5 === MD5_ENVOLTORIO && nueva.md5 === MD5_NUEVA) tipo = 'aplicado';
  return { vieja, nueva, tipo, porNombre };
}

async function comprobarSeguridad(client) {
  const r = await client.query(`
    SELECT
      (SELECT prosecdef AND (proconfig @> ARRAY['search_path=public']::text[])
         FROM pg_proc WHERE oid = $1::regprocedure) AS nueva_segura,
      (SELECT prosecdef AND (proconfig @> ARRAY['search_path=public']::text[])
         FROM pg_proc WHERE oid = $2::regprocedure) AS vieja_segura,
      has_function_privilege('anon', $1::regprocedure, 'EXECUTE') AS nueva_anon,
      has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') AS nueva_authenticated,
      has_function_privilege('service_role', $1::regprocedure, 'EXECUTE') AS nueva_service,
      has_function_privilege('anon', $2::regprocedure, 'EXECUTE') AS vieja_anon,
      has_function_privilege('authenticated', $2::regprocedure, 'EXECUTE') AS vieja_authenticated,
      has_function_privilege('service_role', $2::regprocedure, 'EXECUTE') AS vieja_service
  `, [NUEVA_FIRMA, VIEJA_FIRMA]);
  const p = r.rows[0];
  if (!p.nueva_segura || !p.vieja_segura) throw new Error('Las funciones no tienen SECURITY DEFINER + search_path=public.');
  if (p.nueva_anon || p.nueva_authenticated || p.vieja_anon || p.vieja_authenticated) {
    throw new Error('Una función quedó ejecutable por anon o authenticated.');
  }
  if (!p.nueva_service || !p.vieja_service) throw new Error('service_role no puede ejecutar alguna de las funciones.');
}

async function asegurarAplicada(client) {
  const estado = await leerEstado(client);
  if (estado.tipo !== 'aplicado') {
    throw new Error('La base no quedó en el estado C-01 esperado. Estado: ' + estado.tipo);
  }
  await comprobarSeguridad(client);
  if (!estado.nueva.definicion.includes('v_producto.precio_venta') ||
      estado.nueva.definicion.includes("v_precio_unit := (v_item->>'precio_unitario')") ||
      !estado.vieja.definicion.includes('v_crear_venta_con_pago')) {
    throw new Error('Las definiciones no contienen las garantías esperadas de C-01.');
  }
  return estado;
}

function escribirBackups(backupDir, estado) {
  fs.mkdirSync(backupDir, { recursive: true });
  const sqlOriginal = estado.vieja.definicion.trimEnd() + ';\n';
  fs.writeFileSync(path.join(backupDir, 'v_crear_venta.original.sql'), sqlOriginal, 'utf8');
  fs.writeFileSync(path.join(backupDir, 'v_crear_venta.original.md5'), estado.vieja.md5 + '\n', 'utf8');
  fs.writeFileSync(path.join(backupDir, 'v_crear_venta_con_pago.creada.md5'), MD5_NUEVA + '\n', 'utf8');
  const rollback = [
    '-- Restaura la función anterior y elimina la función nueva de C-01.',
    'BEGIN;',
    'DROP FUNCTION IF EXISTS ' + NUEVA_FIRMA + ';',
    sqlOriginal.trimEnd(),
    "NOTIFY pgrst, 'reload schema';",
    'COMMIT;',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(backupDir, 'rollback-db.sql'), rollback, 'utf8');
}

async function esperarError(client, fn, regex, etiqueta) {
  await client.query('SAVEPOINT c01_error_esperado');
  let error = null;
  try {
    await fn();
  } catch (e) {
    error = e;
  }
  await client.query('ROLLBACK TO SAVEPOINT c01_error_esperado');
  await client.query('RELEASE SAVEPOINT c01_error_esperado');
  if (!error) throw new Error(etiqueta + ': se esperaba un rechazo y la operación fue aceptada.');
  if (!regex.test(error.message || '')) {
    throw new Error(etiqueta + ': rechazo inesperado: ' + (error.message || String(error)));
  }
}

// Prueba la lógica de la función REAL ya instalada, pero sobre tablas vacías
// creadas en un esquema temporal. Todo ocurre dentro de un SAVEPOINT que se revierte:
// no toca productos, ventas, stock ni secuencias de producción.
async function probarLogicaAislada(client) {
  const sufijo = crypto.randomBytes(5).toString('hex');
  const esquema = 'c01_verif_' + sufijo;
  const nombreNueva = 'v_crear_venta_con_pago_test';
  const fn = esquema + '.' + nombreNueva;
  const estado = await asegurarAplicada(client);
  let enSavepoint = false;

  try {
    await client.query('SAVEPOINT c01_pruebas_aisladas');
    enSavepoint = true;

    let defPrueba = estado.nueva.definicion
      .replace('FUNCTION public.v_crear_venta_con_pago(', 'FUNCTION ' + esquema + '.' + nombreNueva + '(')
      .replace("SET search_path TO 'public'", "SET search_path TO '" + esquema + "'")
      .replace(/\bpublic\.v_(productos|ventas|venta_items)\b/g, esquema + '.v_$1');
    if (defPrueba === estado.nueva.definicion ||
        !defPrueba.includes(esquema + '.v_productos') ||
        defPrueba.includes('public.v_')) {
      throw new Error('No se pudo aislar correctamente la función para las pruebas de comportamiento.');
    }

    await client.query('CREATE SCHEMA ' + esquema + ';');
    await client.query(`
      CREATE TABLE ${esquema}.v_productos (
        id BIGSERIAL PRIMARY KEY,
        nombre TEXT NOT NULL,
        precio_venta NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (precio_venta >= 0),
        stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE ${esquema}.v_ventas (
        id BIGSERIAL PRIMARY KEY,
        numero_venta TEXT NOT NULL UNIQUE,
        cliente_nombre TEXT NOT NULL,
        cliente_ci TEXT,
        cliente_telefono TEXT,
        notas TEXT,
        total NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
        pago_recibido NUMERIC(12,2),
        cambio NUMERIC(12,2) DEFAULT 0,
        estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','pagada','anulada')),
        usuario_id UUID,
        fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE ${esquema}.v_venta_items (
        id BIGSERIAL PRIMARY KEY,
        venta_id BIGINT NOT NULL REFERENCES ${esquema}.v_ventas(id) ON DELETE CASCADE,
        producto_id BIGINT NOT NULL REFERENCES ${esquema}.v_productos(id),
        producto_nombre TEXT,
        cantidad INTEGER NOT NULL CHECK (cantidad > 0),
        precio_unitario NUMERIC(12,2) NOT NULL CHECK (precio_unitario >= 0),
        subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0)
      );
    `);
    await client.query(defPrueba.trimEnd() + ';');

    const ins = await client.query(
      `INSERT INTO ${esquema}.v_productos (nombre, precio_venta, stock, activo)
       VALUES ('Producto de prueba C-01', 50.00, 3, TRUE) RETURNING id`
    );
    const productoId = ins.rows[0].id;

    async function llamar(items, pago) {
      return client.query(
        `SELECT ${fn}($1,$2,$3,$4,$5::jsonb,$6,$7) AS resultado`,
        ['Cliente de prueba C-01', null, null, 'prueba aislada C-01', JSON.stringify(items), null, pago]
      );
    }
    const item = (cantidad, precio) => ({ producto_id: productoId, cantidad, ...(precio !== undefined ? { precio_unitario: precio } : {}) });

    // 1) Un precioUnitario falso de 0.01 no reduce el total de catálogo (2 x 50 = 100).
    await esperarError(
      client,
      () => llamar([item(2, 0.01)], 0.01),
      /Pago insuficiente\. Total: 100\.00, Recibido: 0\.01, Faltan: 99\.99/,
      'Precio manipulado'
    );

    // 2) El pago se valida contra el total de catálogo.
    await esperarError(
      client,
      () => llamar([item(1, 0.01)], 49.99),
      /Pago insuficiente\. Total: 50\.00/,
      'Pago insuficiente'
    );
    await esperarError(
      client,
      () => llamar([item(1, 50)], 0),
      /Pago recibido inválido/,
      'Pago cero'
    );

    // 3) Stock insuficiente y producto duplicado se rechazan antes de insertar.
    await esperarError(
      client,
      () => llamar([item(4, 0.01)], 1000),
      /Stock insuficiente/,
      'Stock insuficiente'
    );
    await esperarError(
      client,
      () => llamar([item(1, 0.01), item(2, 0.01)], 1000),
      /Producto duplicado en la venta/,
      'Producto duplicado'
    );
    await esperarError(
      client,
      () => llamar([item(2, 0.01)], null),
      /El precio del item no coincide con el catálogo/,
      'Modo legado con precio alterado'
    );

    // El backend viejo (pago NULL) sigue funcionando con precios de catálogo.
    await client.query('SAVEPOINT c01_legado_ok');
    try {
      const legado = await llamar([item(1, 50.00)], null);
      const rl = legado.rows[0].resultado;
      if (Number(rl.total) !== 50 || Number(rl.pago_recibido) !== 50 || Number(rl.cambio) !== 0) {
        throw new Error('Modo legado: no devolvió el pago exacto y cambio cero para el precio de catálogo.');
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT c01_legado_ok');
      await client.query('RELEASE SAVEPOINT c01_legado_ok');
    }

    // 4) Producto inactivo se rechaza (el cambio se revierte junto con la prueba).
    await client.query('SAVEPOINT c01_inactivo');
    await client.query(`UPDATE ${esquema}.v_productos SET activo = FALSE WHERE id = $1`, [productoId]);
    let errorInactivo = null;
    try { await llamar([item(1, 0.01)], 100); } catch (e) { errorInactivo = e; }
    await client.query('ROLLBACK TO SAVEPOINT c01_inactivo');
    await client.query('RELEASE SAVEPOINT c01_inactivo');
    if (!errorInactivo || !/Producto inactivo/.test(errorInactivo.message || '')) {
      throw new Error('Producto inactivo: se esperaba rechazo y no ocurrió.');
    }

    // 5) Camino feliz: el precio sigue siendo el de catálogo aunque el cliente mande 0.01.
    const venta = await llamar([item(2, 0.01)], 110);
    const r = venta.rows[0].resultado;
    if (Number(r.total) !== 100 || Number(r.pago_recibido) !== 110 || Number(r.cambio) !== 10 || r.estado !== 'pendiente') {
      throw new Error('Camino feliz: la respuesta de la venta no contiene los importes esperados.');
    }
    const filaVenta = await client.query(`SELECT total, pago_recibido, cambio FROM ${esquema}.v_ventas WHERE id = $1`, [r.venta_id]);
    const filaItem = await client.query(`SELECT precio_unitario, subtotal, cantidad FROM ${esquema}.v_venta_items WHERE venta_id = $1`, [r.venta_id]);
    const stock = await client.query(`SELECT stock FROM ${esquema}.v_productos WHERE id = $1`, [productoId]);
    const v = filaVenta.rows[0], it = filaItem.rows[0];
    if (!v || !it || Number(v.total) !== 100 || Number(v.pago_recibido) !== 110 || Number(v.cambio) !== 10 ||
        Number(it.precio_unitario) !== 50 || Number(it.subtotal) !== 100 || Number(it.cantidad) !== 2 || Number(stock.rows[0].stock) !== 1) {
      throw new Error('Camino feliz: la venta, el ítem o el stock no quedaron con los valores esperados.');
    }

    process.stdout.write('Pruebas aisladas de conducta C-01: OK (precio, pago, stock, duplicados, inactivo y camino feliz).\n');
  } finally {
    if (enSavepoint) {
      await client.query('ROLLBACK TO SAVEPOINT c01_pruebas_aisladas');
      await client.query('RELEASE SAVEPOINT c01_pruebas_aisladas');
    }
  }
}

async function modoApply(projectRoot, backupDir) {
  const dryRun = process.env.C01_DRY_RUN === '1';
  const client = crearCliente(projectRoot);
  await client.connect();
  let enTx = false;
  try {
    await client.query('BEGIN');
    enTx = true;
    const estado = await leerEstado(client);

    if (estado.tipo === 'aplicado') {
      await client.query('ROLLBACK');
      enTx = false;
      process.stdout.write('C-01 ya estaba aplicado en la base; no se hicieron cambios.\n');
      return;
    }
    if (estado.tipo === 'base') {
      // Continúa abajo.
    } else if (estado.tipo !== 'base') {
      throw new Error('Estado de funciones inesperado (' + estado.tipo + '). No se modificó nada.');
    }

    if (!dryRun) {
      if (!backupDir) throw new Error('Falta la carpeta de backup para aplicar la migración.');
      escribirBackups(backupDir, estado);
    }

    const sql = fs.readFileSync(path.join(__dirname, 'migracion.sql'), 'utf8');
    await client.query(sql);
    await asegurarAplicada(client);
    await probarLogicaAislada(client);

    if (dryRun) {
      await client.query('ROLLBACK');
      enTx = false;
      process.stdout.write('SIMULACIÓN C-01: SQL y pruebas aisladas correctos; transacción revertida, base sin cambios.\n');
    } else {
      await client.query('COMMIT');
      enTx = false;
      process.stdout.write('Migración C-01 aplicada y confirmada en Supabase.\n');
    }
  } catch (e) {
    if (enTx) {
      try { await client.query('ROLLBACK'); } catch (_) {}
    }
    throw e;
  } finally {
    await client.end().catch(() => {});
  }
}

async function modoVerify(projectRoot) {
  const client = crearCliente(projectRoot);
  await client.connect();
  try {
    await client.query('BEGIN');
    try {
      const estado = await asegurarAplicada(client);
      process.stdout.write('Funciones C-01 presentes, con hashes, SECURITY DEFINER y permisos esperados.\n');
      process.stdout.write('Función nueva: ' + estado.nueva.md5 + '\n');
      process.stdout.write('Envoltorio legado seguro: ' + estado.vieja.md5 + '\n');
      await probarLogicaAislada(client);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
    }
  } finally {
    await client.end().catch(() => {});
  }
}

async function modoRollback(projectRoot, backupDir) {
  if (!backupDir) throw new Error('Falta la carpeta de backup que contiene v_crear_venta.original.sql.');
  const archivo = path.join(backupDir, 'v_crear_venta.original.sql');
  if (!fs.existsSync(archivo)) throw new Error('No se encontró el backup SQL original: ' + archivo);
  const original = fs.readFileSync(archivo, 'utf8').trimEnd();

  const client = crearCliente(projectRoot);
  await client.connect();
  let enTx = false;
  try {
    await client.query('BEGIN');
    enTx = true;
    const estado = await leerEstado(client);
    if (estado.tipo === 'base') {
      await client.query('ROLLBACK');
      enTx = false;
      process.stdout.write('La base ya está en el estado original; no se hizo nada.\n');
      return;
    }
    if (estado.tipo !== 'aplicado') {
      throw new Error('Estado inesperado (' + estado.tipo + '); rollback abortado sin cambios.');
    }
    await client.query('DROP FUNCTION IF EXISTS ' + NUEVA_FIRMA + ';');
    await client.query(original + ';');
    const final = await leerEstado(client);
    if (final.tipo !== 'base') throw new Error('El rollback no dejó la función en el estado original.');
    await client.query("NOTIFY pgrst, 'reload schema';");
    await client.query('COMMIT');
    enTx = false;
    process.stdout.write('Base restaurada a la versión original de v_crear_venta.\n');
  } catch (e) {
    if (enTx) { try { await client.query('ROLLBACK'); } catch (_) {} }
    throw e;
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const modo = process.argv[2];
  const projectRoot = path.resolve(process.argv[3] || path.join(__dirname, '..', '..'));
  const backupDir = process.argv[4] ? path.resolve(process.argv[4]) : '';
  if (modo === 'apply') return modoApply(projectRoot, backupDir);
  if (modo === 'verify') return modoVerify(projectRoot);
  if (modo === 'rollback') return modoRollback(projectRoot, backupDir);
  throw new Error('Uso: node db.cjs apply|verify|rollback <projectRoot> [backupDir]');
}

main().catch((e) => {
  process.stderr.write('ERROR C-01 DB: ' + (e.message || String(e)) + '\n');
  process.exit(1);
});
