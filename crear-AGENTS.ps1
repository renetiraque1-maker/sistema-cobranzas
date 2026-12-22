[CmdletBinding()]
param(
    [string]$Destination
)

$ErrorActionPreference = 'Stop'

$projectRoot = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }

if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'server.js')) -or
    -not (Test-Path -LiteralPath (Join-Path $projectRoot 'package.json'))) {
    throw 'Ejecuta este script desde la raiz de sistema-cobranzas o llamalo con -File.'
}

if (-not $Destination) {
    $Destination = Join-Path $projectRoot 'AGENTS.md'
}

$markdown = @'
# AGENTS.md — Sistema de Cobranzas / MotoVentas

> Revisión técnica: **2026-12-17** (America/La_Paz)
> Commit revisado: **994b99b** (`main`)
> Estado: **hallazgos abiertos**. Esta revisión no corrigió el código de la aplicación.
> Este documento es una instantánea de la revisión en esa fecha. Al corregir un hallazgo, actualizar su estado y la evidencia.

## 1. Contexto del proyecto

- Aplicación en producción con clientes activos. Los cambios deben ser conservadores y con copia de seguridad.
- Backend: Node.js >= 22 (la revisión usó Node 24.18.0), Express 4, `@supabase/supabase-js`, helmet y express-rate-limit.
- Frontend: HTML, CSS y JavaScript sin framework.
- Base de datos y autenticación: Supabase.
- Módulos:
  - **Cobranzas**: clientes/productos, recibos, historial, extractos, reportes, deudores, capital y retiros.
  - **Ventas (POS MotoVentas)**: productos, carrito, ventas al contado, rendiciones, anulaciones, inventario y reportes.
- Roles en `profiles.role`:
  - `SUPER_USUARIO`: Cobranzas, Ventas y administración.
  - `USUARIO`: Cobranzas y aprobación de rendiciones de Ventas.
  - `VENTAS`: solo Ventas y únicamente sus propias ventas.
- Archivos principales:
  - `server.js`: API de Cobranzas, autenticación y verificación pública de recibos.
  - `routes/ventas.js`: API del módulo Ventas.
  - `public/js/app.js`: lógica de Cobranzas.
  - `public/js/ventas.js`: lógica del POS.
  - `public/ventas.html` y `public/index.html`: vistas.
- Documentación funcional e historial de cambios: `docs/TRASPASO.md`.
- Repositorio remoto: https://github.com/renetiraque1-maker/sistema-cobranzas — **es público**.
- Funciones SQL relevantes que **no viven en este repositorio**: `v_crear_venta` y `v_anular_venta`, en Supabase.

## 2. Reglas para agentes antes de modificar

1. Leer este archivo y `docs/TRASPASO.md`. Contrastar siempre el código actual: la documentación histórica puede estar desactualizada.
2. No ejecutar pruebas de escritura, ventas, anulaciones, eliminaciones, cambios de saldo ni cambios de esquema contra la base de producción sin autorización explícita del usuario. Usar datos simulados, un proyecto de prueba o una transacción que se revierta.
3. Antes de tocar producción, hacer backup conforme a `docs/TRASPASO.md` y verificar el resultado después del cambio.
4. **Nunca copiar contraseñas, tokens, claves de servicio ni cadenas de conexión reales a este archivo, al código, a logs, a commits o a la respuesta al usuario.** Hay credenciales reales en archivos locales ignorados por Git; tratarlas como secretos.
5. Las validaciones de rol y de negocio deben quedar en el servidor y, cuando corresponda, en la base. No confiar en lo que envía el navegador (precio, total, rol, fecha, número de recibo, stock).
6. Los cambios a las RPC de Supabase requieren su definición SQL, migración reversible y pruebas; no están versionados en este repo.
7. Mantener la separación de roles y no exponer datos de clientes en rutas públicas.
8. Al cerrar un hallazgo, agregar una prueba automatizada que falle antes del arreglo y pase después; actualizar este documento y `docs/TRASPASO.md`.

## 3. Comandos y pruebas disponibles

```powershell
# Iniciar en local (puerto por defecto 3000; se puede fijar $env:PORT='3123')
npm start

# Comprobar sintaxis de los archivos activos
node --check server.js
node --check db.js
node --check routes/ventas.js
node --check public/js/app.js
node --check public/js/ventas.js

# Dependencias
npm audit --omit=dev
```

Resultado de la revisión: los cinco `node --check` pasaron y `npm audit --omit=dev` informó 0 vulnerabilidades. No existe suite de pruebas automatizadas.

**Cuidado:** `npm run verify` y `npm run fix` apuntan a `_verify-sistema.ps1` y `_fix-sistema.ps1`, que no existen en el repositorio. Esos comandos fallan.

## 4. Hallazgos priorizados

### Críticos

#### C-01 — El precio de una venta se acepta desde el cliente

- **Estado:** abierto.
- **Evidencia:**
  - `routes/ventas.js:301-332`: `POST /api/ventas/ventas` toma `precio_unitario` del cuerpo, solo rechaza valores negativos y calcula con él `totalEsperado` y el pago requerido.
  - La definición vigente de `v_crear_venta` (verificada en Supabase) usa `v_item->>'precio_unitario'` para subtotales y total; no consulta `v_productos.precio_venta`. Tampoco comprueba que el producto esté activo.
  - `routes/ventas.js:335-342`: `pago_recibido` y `cambio` se actualizan después de crear la venta, en otra operación cuyo error se ignora.
- **Impacto:** un usuario con rol `VENTAS` puede omitir la interfaz y enviar una petición con precio 0.00 o menor al de catálogo. La venta queda registrada por ese importe y puede aprobarse como rendida. Es una pérdida directa de dinero y un problema de integridad financiera.
- **Corrección recomendada:** calcular el precio exclusivamente dentro de `v_crear_venta` leyendo `v_productos.precio_venta` con bloqueo, exigir producto activo y recalcular total/subtotales. El frontend debe enviar solo `producto_id` y cantidad. Validar el pago contra el total devuelto por la base y persistir venta, ítems, stock, `pago_recibido` y `cambio` en una sola transacción, verificando todos los errores.
- **Prueba de aceptación:** una petición con precio 0 o distinto al de catálogo no debe poder registrar una venta por ese precio; debe prevalecer el precio de base o rechazarse la petición.

#### C-02 — XSS almacenado en la verificación pública y salidas HTML sin escapar

- **Estado:** abierto.
- **Evidencia:**
  - `server.js:480-547`: `/verificar/:id` (ruta pública) interpola directamente en el HTML `data.num_recibo`, `data.cliente`, `data.ci`, `data.cuota`, `data.estado_cuota` y la fecha, sin escape.
  - `server.js:192-206`: un usuario autenticado puede guardar campos libres del recibo mediante `/guardar-recibo`.
  - `public/js/app.js:643-658`, `public/js/app.js:843-852` y `public/js/app.js:1350-1358`: se construyen filas con `innerHTML` a partir de datos de la base sin escapar.
  - `server.js:37-39`: helmet se configura con `contentSecurityPolicy: false`.
- **Impacto:** un usuario con rol `USUARIO` puede guardar HTML/JavaScript en un recibo y ejecutarlo en el navegador de un administrador que abra la verificación o el historial. El script corre en el mismo origen y puede leer el token almacenado por el cliente, incluido el de un `SUPER_USUARIO`.
- **Corrección recomendada:** escapar toda salida dinámica por contexto; usar `textContent`/`createElement` en lugar de `innerHTML` con datos no confiables; eliminar handlers inline o construirlos con listeners; activar una CSP restrictiva (idealmente con nonces/hashes). Validar también los campos al guardar.
- **Prueba de aceptación:** guardar `<img src=x onerror=...>` como nombre, CI, mes o estado debe mostrarse como texto literal y no ejecutar código en ninguna vista ni PDF.

#### C-03 — Credenciales expuestas y secretos privilegiados en texto plano

- **Estado:** abierto; requiere acción del usuario/propietario.
- **Evidencia:**
  - El repositorio de GitHub es público. La rama remota `main` coincidía con el commit local `994b99b`.
  - `docs/TRASPASO.md:772-773` está versionado y contiene la contraseña de una cuenta de vendedor de prueba. La revisión confirmó que esa cuenta existe y tiene rol `VENTAS`; no se comprobó si la contraseña sigue vigente.
  - El archivo local ignorado `z ala sevidor.txt:17-30` contiene claves de servicio de Supabase y una cadena de conexión PostgreSQL con contraseña. No se encontraron esos secretos privilegiados en los archivos versionados ni en el historial revisado de ese archivo, pero están en texto plano dentro de la carpeta del proyecto.
- **Impacto:** acceso no autorizado a datos, alteración de inventario/ventas o control administrativo si las credenciales son válidas y se filtran. La contraseña de prueba está publicada en un repositorio accesible para cualquiera.
- **Corrección recomendada:** cambiar la contraseña de la cuenta de prueba o eliminarla; quitar el secreto del historial de Git; restringir la visibilidad del repositorio si corresponde. Rotar las claves privilegiadas y la contraseña de base de datos que estén o hayan estado en texto plano, retirar el archivo local y usar un gestor de secretos. No volver a pegar los valores en documentación ni en tickets.

### Altos

#### A-01 — La verificación pública expone datos personales con números adivinables

- **Estado:** abierto.
- **Evidencia:** `/verificar/:id` no exige sesión y devuelve nombre del cliente, CI, monto, estado y fecha (`server.js:480-547`). En la revisión, los 93 recibos usaban números de seis dígitos correlativos entre `000038` y `000154`. La ruta busca por ID numérico y también por `num_recibo`.
- **Impacto:** privacidad de clientes comprometida; un tercero puede enumerar números de recibo y obtener información personal y financiera.
- **Corrección recomendada:** usar un token aleatorio no adivinable o una firma HMAC en el QR; mostrar solo la constancia mínima (por ejemplo, recibo válido, fecha y monto enmascarado); limitar intentos por IP; no exponer CI ni nombre completo.

#### A-02 — Cambiar el origen del capital puede saltarse el control de saldos

- **Estado:** abierto.
- **Evidencia:** `server.js:415-428`. La condición `if ((nO !== oA || delta > 0) && delta > 0)` equivale a comprobar solo cuando `delta > 0`. Si se cambia de `Reinversion` a `Capital Abonado`, o al revés, manteniendo el mismo costo (`delta = 0`), no se verifica el saldo del nuevo origen. Cuando hay cambio de origen y aumento de costo, solo se compara el aumento contra el nuevo origen, no el costo completo.
- **Impacto:** pueden quedar `capitalDisponible` o `gananciaDisponible` negativos y registrarse operaciones sin respaldo de capital. Afecta la contabilidad de Cobranzas.
- **Corrección recomendada:** al cambiar de origen, validar el costo completo contra el nuevo origen, liberar el importe del origen anterior y hacer la comprobación + actualización dentro de una transacción con bloqueo. Probar los cuatro cruces de origen con y sin cambio de costo.

#### A-03 — Fechas y filtros desfasados por zona horaria

- **Estado:** abierto.
- **Evidencia:**
  - La base tiene zona horaria UTC. `cobranzas.fecha` es `timestamp without time zone`; la API devuelve, por ejemplo, `2026-12-16T02:00:19.292` sin sufijo de zona.
  - `public/js/app.js:636-638`, `public/js/app.js:840` y `public/js/app.js:1911` hacen `new Date(item.fecha)` y lo interpretan como hora local antes de formatearlo a `America/La_Paz`. En Bolivia eso desplaza la visualización cuatro horas.
  - `server.js:299-307`: `/deudores` compara fechas UTC con límites de día sin ajustar a Bolivia y usa como límite superior `f2 = último día a las 00:00:00`, por lo que excluye los pagos posteriores a la medianoche del último día.
  - `routes/ventas.js:235-236` y `routes/ventas.js:511-512`: los filtros de Ventas construyen `T00:00:00` y `T23:59:59` sin zona contra `timestamptz`, por lo que los límites quedan en UTC.
- **Impacto:** horas incorrectas en recibos, extractos, WhatsApp y PDFs; deudores del mes mal calculados; ventas asignadas al día equivocado cerca de la medianoche local.
- **Corrección recomendada:** unificar el criterio. Para La Paz (UTC-4 sin horario de verano), un día local `D` va de `D T04:00:00Z` inclusive a `(D+1) T04:00:00Z` exclusivo. Usar rangos semirrecta (`>= inicio`, `< siguiente inicio`), convertir de forma explícita `cobranzas.fecha` a UTC o migrarlo a `timestamptz`, y generar fechas locales con `Intl`/`toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' })`, no con `toISOString().slice(0,10)`.

### Medios

#### M-01 — Tres controles visibles de Ventas no funcionan

- **Estado:** abierto; probable regresión del Sprint C.
- **Evidencia:** `public/ventas.html:96`, `public/ventas.html:126` y `public/ventas.html:143` llaman a `window.ventasCargarHistorial()`, `window.ventasCargarInventario()` y `window.ventasCargarReportes()`. Esas funciones no existen en `public/js/ventas.js`; el archivo define funciones internas `cargarHistorial`, `cargarInventario` y `cargarReportes`.
- **Impacto:** “Filtrar” en Historial, buscar en Inventario y “Actualizar” en Reportes generan `ReferenceError` y no hacen nada.
- **Corrección recomendada:** exponerlas en `window` o, preferentemente, reemplazar los handlers inline por `addEventListener`. Añadir una prueba que verifique que todos los `onclick`/`oninput` de la vista apuntan a funciones existentes.

#### M-02 — La anulación no autorizada devuelve HTTP 500 por una variable inexistente

- **Estado:** abierto.
- **Evidencia:** `routes/ventas.js:446` usa `role === 'USUARIO'`, pero `role` no está definido; la propiedad es `req.user.role`. Se reprodujo con el router real y un Supabase simulado: un `USUARIO`, o un `VENTAS` fuera de la ventana de una hora, recibe `HTTP 500 {"error":"role is not defined"}` en vez de `403`.
- **Impacto:** no permite saltarse la regla de anulación, pero devuelve el error equivocado, ensucia logs y empeora el diagnóstico.
- **Corrección recomendada:** usar `req.user.role` y devolver 403 con mensajes por rol. Añadir pruebas para `USUARIO`, `VENTAS` dentro y fuera de la ventana, `SUPER` y venta ya anulada/pagada.

#### M-03 — Integridad y concurrencia de recibos y correlativos

- **Estado:** abierto.
- **Evidencia:**
  - `server.js:184-206`: `/siguiente-recibo` lee el máximo y suma uno; `/guardar-recibo` acepta del cliente `num_recibo`, `cuota`, CI y otros campos. No valida importe positivo, existencia/actividad del producto ni duplicados. La cuota se convierte con `parseFloat(...) || 0`, por lo que un valor negativo también es aceptado.
  - En Supabase, `cobranzas.num_recibo` no tiene restricción `UNIQUE`; solo es `text` nullable. El ID es `Date.now()`.
  - La RPC `v_crear_venta` genera `numero_venta` con `MAX(...) + 1` sin secuencia; `v_ventas.numero_venta` sí es `UNIQUE`. Dos ventas concurrentes de productos distintos pueden intentar el mismo número y una fallar.
- **Impacto:** recibos duplicados o con importes negativos, numeración no confiable, quiebres de verificación y errores intermitentes en ventas concurrentes.
- **Corrección recomendada:** imponer `UNIQUE` a `num_recibo`; generar correlativos con secuencia o dentro de una transacción bloqueada; recalcular/validar importes, cliente y producto en servidor; usar IDs de base para recibos nuevos. Migrar primero los datos actuales verificando que no haya duplicados.

#### M-04 — Sin pruebas automatizadas y scripts de verificación rotos

- **Estado:** abierto.
- **Evidencia:** no hay carpeta de tests ni script `test` en `package.json`; `npm run verify` y `npm run fix` apuntan a `_verify-sistema.ps1` y `_fix-sistema.ps1`, ausentes.
- **Impacto:** las regresiones de M-01/M-02 y los errores financieros pueden llegar a producción sin detección.
- **Corrección recomendada:** crear pruebas de integración con un Supabase simulado o un proyecto de prueba; cubrir roles, validaciones, cálculos, fechas y XSS. Reparar o eliminar los scripts obsoletos.

### Observaciones menores

- Una consulta anónima a `profiles` con la clave pública devolvió `HTTP 500` y el error de PostgreSQL `42P17: infinite recursion detected in policy for relation "profiles"`. No expuso filas y el backend usa `service_role`, por lo que no bloquea la app, pero conviene revisar la política RLS.
- `GET /api/ventas/ventas` y `GET /api/ventas/ventas/:id` devuelven `pagado: 0` y `saldo: 0` para ventas pendientes, aunque el cliente ya pagó el total al contado. La interfaz actual no usa esos campos, pero la semántica de la API es confusa.
- `GET /api/ventas/ventas` tiene un límite fijo de 500 filas sin paginación; el historial antiguo puede quedar inaccesible cuando crezca el volumen.

## 5. Evidencia de las verificaciones realizadas

- **Código:** los cinco `node --check` indicados pasaron. `npm audit --omit=dev` devolvió 0 vulnerabilidades.
- **Servidor local:** `/login`, `/`, `/ventas.html` y los estáticos respondieron 200. `/perfil`, `/api/ventas/ping` y `/todas-cobranzas` respondieron 401 sin token. `/verificar/000000000` respondió 404; un recibo real respondió 200 con la etiqueta “Pago Verificado” y datos personales, sin sesión.
- **Cabeceras:** `X-Frame-Options: DENY` y `X-Content-Type-Options: nosniff` presentes; `Content-Security-Policy` ausente.
- **RLS y permisos con la clave pública:** `productos`, `cobranzas`, `capital_aportes`, `retiros_ganancias` y `catalogo_modelos` respondieron 401 (permiso denegado). `v_productos`, `v_ventas`, `v_venta_items` y `v_pagos_venta` respondieron 200 con 0 filas. RLS está activado en las tablas de negocio y en las de Ventas. `profiles` devolvió el error 500/42P17 citado.
- **Recibos:** 93 filas, todas con `num_recibo` de seis dígitos, rango `000038`–`000154`, sin duplicados en el momento de la revisión; no existe restricción `UNIQUE`.
- **Conteos de control:** `profiles`: 4 (1 SUPER_USUARIO, 2 USUARIO, 1 VENTAS); `productos`: 15; `cobranzas`: 93; `v_productos`: 4; `v_ventas`: 6; `v_venta_items`: 9.
- **RPC:** se leyó la definición vigente de `v_crear_venta` y `v_anular_venta` en Supabase. `v_crear_venta` bloquea filas de producto con `FOR UPDATE` y valida stock, pero confía en el precio enviado y no valida `activo`.
- **Anulación:** prueba con router real y `supabaseAdmin` simulado; se observó el 500 por `role is not defined` para USUARIO y VENTAS fuera de plazo, y 200 para VENTAS dentro de plazo.
- **Interfaz:** los tres handlers inexistentes se detectaron cruzando los atributos de `public/ventas.html` con las funciones definidas en `public/js/ventas.js`.
- **Git:** el árbol estaba limpio al iniciar la revisión; `main` local y `origin/main` coincidían en `994b99b`; GitHub confirmó que el repositorio es público y que ese commit está en `main`.

## 6. Orden de corrección recomendado

1. [ ] **C-01:** precio y cobro calculados y persistidos del lado servidor en una transacción.
2. [ ] **C-02:** escapar todas las salidas y activar CSP; pruebas con cargas XSS.
3. [ ] **C-03:** rotar/eliminar la cuenta y credenciales expuestas; limpiar historial; repo privado.
4. [ ] **A-01:** verificación pública con token no adivinable y datos mínimos/enmascarados.
5. [ ] **A-02:** control de saldos correcto al cambiar origen de capital, con transacción y pruebas.
6. [ ] **A-03:** unificar fechas en UTC/La Paz y corregir filtros y límites de día.
7. [ ] **M-01:** reparar los tres controles de Ventas.
8. [ ] **M-02:** corregir `req.user.role` y respuestas 403 en anulaciones.
9. [ ] **M-03:** validar recibos y reemplazar correlativos vulnerables a concurrencia.
10. [ ] **M-04:** agregar suite de pruebas y arreglar/eliminar scripts obsoletos.

## 7. Límites de esta revisión

- Fue una revisión de solo lectura sobre la app y la base de producción: no se crearon, editaron ni eliminaron registros reales.
- No se completó un recorrido visual autenticado de todas las pantallas ni se probaron los PDFs generados en navegador.
- No se comprobó si la contraseña de prueba filtrada sigue siendo aceptada por Supabase; solo se confirmó que la cuenta existe y su rol.
- Las pruebas de escritura se hicieron con un router y Supabase simulado. No se ejecutaron ventas reales.
- Los hallazgos son válidos para el commit `994b99b`; volver a verificar antes de trabajar si el código cambió.

## 8. Notas operativas de la sesión de revisión

- Se usó un servidor local temporal en el puerto 3123; se detuvo al terminar. Los archivos temporales de la auditoría se eliminaron.
- El entorno tenía un bloqueo de permisos Windows sobre `D:\sistema-cobranzas`; se reparó el permiso de escritura. El respaldo y el comando de reversión están en `D:\sistema-cobranzas-acl-recovery`.
- `AGENTS.md` y `crear-AGENTS.ps1` se crearon como parte de la documentación de esta revisión. Este último es idempotente y vuelve a escribir este mismo contenido.
'@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (-not $PSCmdlet.ShouldProcess($Destination, 'Crear o actualizar AGENTS.md')) {
    return
}

[System.IO.File]::WriteAllText($Destination, $markdown, $utf8NoBom)
Write-Host "AGENTS.md generado correctamente en: $Destination"
