# C-01 — Precio de venta confiado al cliente

Estado: **listo para aplicar y verificar**. Todavía no fue aplicado a la base ni al código real.

## Qué corrige

- La nueva RPC `v_crear_venta_con_pago` lee `v_productos.precio_venta` dentro de la misma transacción, ignora cualquier precio enviado por el cliente y calcula subtotales, total, pago y cambio en la base.
- Valida producto activo, stock, ítems duplicados y pago suficiente.
- Guarda venta, ítems, stock, `pago_recibido` y `cambio` en una sola transacción.
- `routes/ventas.js` deja de enviar precios del cliente, de calcular el total y de hacer la segunda escritura de pago.
- Durante la ventana entre la migración SQL y el despliegue de Render, el backend anterior sigue usando `v_crear_venta`, convertida en un envoltorio compatible que exige que el precio recibido coincida con el catálogo.

## Archivos que toca al aplicarse

- Supabase: crea `v_crear_venta_con_pago` y reemplaza el cuerpo de `v_crear_venta`.
- Local: reemplaza el handler `POST /ventas` dentro de `routes/ventas.js`.

No modifica frontend, dependencias declaradas, datos de negocio ni otras rutas.

## Cómo aplicar

Desde PowerShell, en `D:\sistema-cobranzas`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\correcciones\C-01\aplicar.ps1
```

El script muestra el resumen y pide escribir `APLICAR`. Antes de confirmar guarda una copia de `routes/ventas.js` y de la función SQL original bajo `_backups\C01-<fecha>\`. La migración SQL corre en una transacción: si falla cualquier comprobación, hace `ROLLBACK`.

Si falta `pg@8.23.1`, el script lo instala aislado en `_backups\C01-herramientas\` (ignorado por Git), con su caché de npm dentro de esa misma carpeta temporal. No modifica `package.json`, `package-lock.json` ni el `node_modules` principal. Lee la conexión PostgreSQL del archivo local ya existente; no imprime ni guarda la cadena de conexión.

## Cómo verificar

Después de aplicar:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\correcciones\C-01\verificar.ps1
```

La verificación:

1. Comprueba la huella exacta de `routes/ventas.js`.
2. Pasa `node --check` a los archivos activos.
3. Ejecuta 7 pruebas del router con Supabase simulado.
4. Verifica en Supabase las dos funciones, sus hashes, `SECURITY DEFINER`, `search_path` y permisos (`anon`/`authenticated` sin ejecución; `service_role` con ejecución).
5. Prueba la función real sobre un esquema vacío creado y revertido dentro de la misma transacción. Esas pruebas no tocan tablas, stock ni secuencias de producción.

La salida final esperada es:

```text
VERIFICACIÓN C-01 COMPLETA: OK
```

## Después de verificar

El script de publicación vuelve a ejecutar la verificación completa antes de tocar Git y pide confirmación con la palabra `PUBLICAR`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\correcciones\C-01\publicar.ps1
```

Prepara únicamente `routes/ventas.js` y los archivos de `correcciones/C-01/`; no sube `AGENTS.md` ni `crear-AGENTS.ps1`, porque el repositorio es público y contienen hallazgos abiertos. Hace commit en `main` y push a `origin/main`; ese push activa el auto-deploy configurado en Render.

Después, confirmar en producción una venta normal de prueba controlada. La base ya quedó protegida desde la migración, pero el código nuevo recién queda activo cuando Render despliega.

El hallazgo C-01 se puede marcar como cerrado en `AGENTS.md` y `docs/TRASPASO.md` recién después de la verificación y del despliegue.

## Rollback

El script de aplicación genera en la carpeta de backup:

- `routes-ventas.original.js`
- `v_crear_venta.original.sql`
- `rollback-db.sql`

Para restaurar la base desde ese backup se puede ejecutar:

```powershell
node .\correcciones\C-01\db.cjs rollback "D:\sistema-cobranzas" "D:\sistema-cobranzas\_backups\C01-<fecha>"
```

Y restaurar el archivo local copiando `routes-ventas.original.js` sobre `routes\ventas.js`.

Si la instalación local falla después de confirmar la base, `aplicar.ps1` intenta automáticamente ese rollback.

## Evidencia previa a la entrega

- `migracion.sql` se ejecutó dentro de `BEGIN ... ROLLBACK` contra Supabase: compiló, quedaron las dos funciones con los permisos correctos y se revirtió todo.
- La lógica de la función se probó con tablas vacías en un esquema temporal revertido: precio alterado, pago insuficiente, pago cero, stock insuficiente, duplicados, inactivo, compatibilidad legada y camino feliz.
- `aplicar.ps1` se ejecutó completo sobre una copia temporal del proyecto y con `C01_DRY_RUN=1`: parcheó solo la copia y la base terminó en `ROLLBACK`. Las etapas locales de `verificar.ps1` pasaron. La comprobación de base usa las mismas funciones que ya pasaron dentro de esa transacción revertida.
- Al entregar, `routes/ventas.js` real conserva su huella original (`68ee3ef5…`) y Supabase conserva `v_crear_venta` original (`01f24022…`), sin `v_crear_venta_con_pago`.
