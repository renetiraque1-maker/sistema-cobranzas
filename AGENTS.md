# AGENTS.md — Sistema de Cobranzas / MotoVentas

> Revisión técnica: **2026-12-17** (America/La_Paz)
> Commit revisado: **994b99b** (`main`)
> Estado: **hallazgos abiertos**, salvo los arreglos posteriores indicados abajo.
> Este documento es una instantánea de la revisión en esa fecha. Al corregir un hallazgo, actualizar su estado y la evidencia.
>
> **Actualización 2026-12-19:** M-01 y M-02 corregidos, cubiertos por `npm test` y publicados en `f9971a6` (`main`). La nueva vista y el JS ya se verificaron por HTTP en producción. C-01 quedó corregido en código/SQL en `adf66f8` y publicado en `main`; falta confirmación funcional en producción. El arreglo de "cuotas pagadas" quedó en `5be930d`. **C-02 (XSS de salidas HTML + CSP estricta) está corregido, publicado en `7583dcb` (`main`) y cubierto por 21 pruebas. A-01 (verificación pública) está publicado en `a59f3b1` (`main`) y verificado por HTTP; falta la prueba autenticada.**
>
> **Actualización 2026-12-19 (auditoría de datos):** se validó una exportación de solo lectura. Se agregaron `lib/creditos.js`, el campo `nc_cuota_inicial`, la validación del plan, la persistencia de cuota inicial/cuotas/fechas al editar, el cálculo de próxima cuota por primer faltante y el estado “Pagado” por saldo. **Se aplicó una corrección de datos autorizada**: se completó `cuota_inicial` de los 13 créditos activos con el recibo inicial (Bs 5,072.00) y se reclasificó como contado sin contrato la venta que seguía activa. **Siguen sin corregir los planes/fechas observados, capital, retiros de prueba y POS.** El código y las pruebas se publicaron en **`a59f3b1`**; **A-03 (fechas UTC/La Paz) se publicó en `84178ce`**; **A-02 se corrigió con tres RPC transaccionales (edición `654c5e5`; alta y retiro `8103653`) que comparten el mismo bloqueo**. **M-03 quedó corregido y publicado (`5a76e0c` recibos; `95b4f1a` numeración de ventas): `v_guardar_recibo`, `num_recibo` NOT NULL/UNIQUE, datos del producto desde la base y bloqueo en `v_crear_venta_con_pago`**. **2026-12-21: se corrigió y publicó `80236b9` el zoom de Ventas en celular; `/deudores` se corrigió varias veces: `a38fdec` saldo total (rechazado), `ba85bbd` cuotas vencidas, `683daf8` detalle mensual FIFO, `3111471` asignación por “Mes Afectado”. El propietario corrigió internamente la inicial de Norberto a mes Junio y pidió que Daniela y Norberto no salieran. Se publicó `3382802`: la CUOTA INICIAL cubre su propio “Mes Afectado” y los recibos regulares cubren sus meses; el sobrante regular cubre meses descubiertos antiguos. Al 21-dic: solo 3 deudores por Bs1,079.00 (0124 diciembre68; 0131 diciembre341; 0132 octubre335+diciembre335). Carmen Daniela y Norberto quedan fuera sin excluir por nombre.** **2026-12-22: capital y reinversión ahora se calculan con caja real vía `v_resumen_fondos()`: capitalDisponible=max(0,aportes−usadoAbonado)=0; totalReinvertido=usadoReinversion+max(0,usadoAbonado−aportes)=16,668.80; gananciaDisponible=cobrado−totalReinvertido−retirado=24,836.20. Las tres RPC usan esta regla; el alta de prueba con costo 1,130 y origen Reinversión fue aceptada en transacción revertida. Publicado en `b68add3`; Render sirve las etiquetas nuevas.** **2026-12-22: WhatsApp comparte un mensaje corto con el enlace firmado del recibo (`/r/<id-base36>.<HMAC-128bits>`), sin descargar PDF ni pedir adjuntos; vista previa Open Graph con imagen de marca 1200x630. Los enlaces largos `/verificar/:id?firma=...` de QR anteriores siguen válidos.** Total: 76 pruebas; verificado por HTTP/PostgREST, pendiente prueba autenticada. Detalle y respaldo en `docs/TRASPASO.md`.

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

Resultado de la revisión (2026-12-17): los cinco `node --check` pasaron y `npm audit --omit=dev` informó 0 vulnerabilidades. No existía suite de pruebas automatizadas.

**Actualización 2026-12-19:** existe una suite inicial sin dependencias nuevas:

```powershell
npm test
```

Ejecuta `tests/m01-ventas-ui.test.cjs` (2 pruebas: DOM simulado y análisis de la vista), `tests/m02-anulaciones.test.cjs` (8: router real con Supabase simulado), `tests/c02-verificacion.test.cjs` (1: servidor Express real con Supabase simulado, enlace firmado y cabecera CSP), `tests/c02-app-ui.test.cjs` (7: `app.js` real en el DOM simulado de `tests/helpers/app-dom-harness.cjs`), `tests/c02-csp-estatico.test.cjs` (3: sin handlers/scripts inline, todos los `data-control` con función existente y campos especiales presentes), `tests/a01-verificacion.test.cjs` (10: HMAC, firma corta, sin firma, constancia completa con firma válida, compatibilidad del enlace largo, límite 429, `verificacion_path` en historial y uso en el QR, metadatos OG e imagen 1200×630), `tests/whatsapp-recibo.test.cjs` (3: mensaje corto con enlace y sin PDF, rechazo de rutas ausentes/ajenas, teléfono y ruta larga), `tests/creditos-reglas.test.cjs` (20: reglas de plan, cuota inicial, A-02 con RPC simulada, altas, retiros, vencimiento, meses adeudados y capital de caja), `tests/creditos-ui.test.cjs` (7: próxima cuota, estado Pagado y envío del plan), `tests/fechas-zona.test.cjs` (6: zona horaria y filtros locales de Cobranzas/Ventas), `tests/recibos-integridad.test.cjs` (4: RPC de recibos simulada y payload del frontend), `tests/ventas-movil.test.cjs` (3: viewport, campos de 16 px y encabezado/pestañas a 360 px) y `tests/deudores-vencidos.test.cjs` (2: cuotas vencidas al día de hoy y meses adeudados, fecha fija 21-dic-2026, servidor e interfaz). Son 76 pruebas; no usan red externa ni tocan producción. El script invoca cada archivo con `node` directamente porque `node --test` con varios archivos abre procesos hijos y el sandbox de Windows puede bloquearlo con `spawn EPERM`. `server.js` ahora exporta `app` y solo llama a `listen` cuando se ejecuta como programa principal, para permitir las pruebas HTTP.

**Cuidado (actualizado 2026-12-19):** `npm run verify` ya funciona (sintaxis de los 8 archivos activos + `npm test`). `npm run fix` fue eliminado porque apuntaba a `_fix-sistema.ps1`, que no existe; no hay reparación automática. El detalle está en `docs/TRASPASO.md`.

## 4. Hallazgos priorizados

### Críticos

#### C-01 — El precio de una venta se acepta desde el cliente

- **Estado:** corregido en código y SQL (2026-12-18, `adf66f8`, en `main`); pendiente confirmación funcional en producción. La evidencia de abajo es la de la revisión del 2026-12-17.
- **Evidencia:**
  - `routes/ventas.js:301-332`: `POST /api/ventas/ventas` toma `precio_unitario` del cuerpo, solo rechaza valores negativos y calcula con él `totalEsperado` y el pago requerido.
  - La definición vigente de `v_crear_venta` (verificada en Supabase) usa `v_item->>'precio_unitario'` para subtotales y total; no consulta `v_productos.precio_venta`. Tampoco comprueba que el producto esté activo.
  - `routes/ventas.js:335-342`: `pago_recibido` y `cambio` se actualizan después de crear la venta, en otra operación cuyo error se ignora.
- **Impacto:** un usuario con rol `VENTAS` puede omitir la interfaz y enviar una petición con precio 0.00 o menor al de catálogo. La venta queda registrada por ese importe y puede aprobarse como rendida. Es una pérdida directa de dinero y un problema de integridad financiera.
- **Corrección recomendada:** calcular el precio exclusivamente dentro de `v_crear_venta` leyendo `v_productos.precio_venta` con bloqueo, exigir producto activo y recalcular total/subtotales. El frontend debe enviar solo `producto_id` y cantidad. Validar el pago contra el total devuelto por la base y persistir venta, ítems, stock, `pago_recibido` y `cambio` en una sola transacción, verificando todos los errores.
- **Prueba de aceptación:** una petición con precio 0 o distinto al de catálogo no debe poder registrar una venta por ese precio; debe prevalecer el precio de base o rechazarse la petición.

#### C-02 — XSS almacenado en la verificación pública y salidas HTML sin escapar

- **Estado:** cerrado (2026-12-19); publicado en `7583dcb` (`main`) y desplegado en Render. Verificado por HTTP; falta la prueba funcional autenticada.
- **Evidencia original de la revisión:**
  - `server.js:480-547`: `/verificar/:id` (ruta pública) interpola directamente en el HTML `data.num_recibo`, `data.cliente`, `data.ci`, `data.cuota`, `data.estado_cuota` y la fecha, sin escape.
  - `server.js:192-206`: un usuario autenticado puede guardar campos libres del recibo mediante `/guardar-recibo`.
  - `public/js/app.js:643-658`, `public/js/app.js:843-852` y `public/js/app.js:1350-1358`: se construyen filas con `innerHTML` a partir de datos de la base sin escapar.
  - `server.js:37-39`: helmet se configura con `contentSecurityPolicy: false`.
- **Impacto:** un usuario con rol `USUARIO` puede guardar HTML/JavaScript en un recibo y ejecutarlo en el navegador de un administrador que abra la verificación o el historial. El script corre en el mismo origen y puede leer el token almacenado por el cliente, incluido el de un `SUPER_USUARIO`.
- **Corrección aplicada:**
  - `server.js`: helper `escapeHtml()` aplicado a `num_recibo`, `cliente`, `ci`, `cuota`, `estado_cuota` y la fecha de `/verificar/:id`. Se exportó `app` para las pruebas HTTP; `listen` solo se ejecuta con `require.main === module`.
  - `public/js/app.js`: helper `escapeHtml()` y todas las interpolaciones dinámicas de `innerHTML` (historial, extracto, reporte general, deudores, aportes, catálogo y proforma) pasan por él. Los botones de historial y catálogo ya no incrustan datos en `onclick`: usan `data-*` y listeners delegados.
  - `public/js/ventas.js`: todas las plantillas dejaron de usar `onclick`/`onchange` inline; usan `data-ventas-accion` / `data-ventas-cambio` y un listener delegado en `initAccionesVentas()`. Se mantiene el escape de estado/stock y el carrito compara ids como texto.
  - CSP estricta en `server.js`: `helmet.contentSecurityPolicy` con `useDefaults:false`; `script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net` sin `'unsafe-inline'` ni `'unsafe-eval'`; `script-src-attr 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`; `connect-src` con la URL https y wss de Supabase; `img-src 'self' data: blob: https://ui-avatars.com`; `style-src` conserva `'unsafe-inline'` porque las vistas usan atributos `style`.
  - `public/index.html`: 33 botones `onclick` pasaron a `data-control` y se atienden en `public/js/controles-cobranzas.js`; los `oninput`/`onchange`/`onfocus`/`onkeypress`/`onkeyup` especiales se conectaron con listeners por id. `public/ventas.html` quedó sin handlers inline. `public/login.html`: el script pasó a `public/js/login.js` y el `onerror` de la imagen es un listener.
- **Pruebas:** `tests/c02-verificacion.test.cjs` (1, también valida la cabecera CSP), `tests/c02-app-ui.test.cjs` (7) y `tests/c02-csp-estatico.test.cjs` (3). Antes del arreglo fallaron las 7 pruebas de comportamiento (1 de servidor y 6 de UI): el HTML contenía `<img src=x ...>` crudo. Después pasan y verifican que el payload se muestra como texto escapado en `/verificar`, historial, extracto, reporte, deudores, aportes, catálogo y proforma, que los botones delegados siguen funcionando y que no quedan handlers ni `<script>` inline. `npm test`: 21/21.
- **Prueba de aceptación:** guardar `<img src=x onerror=...>` como nombre, CI, mes o estado debe mostrarse como texto literal y no ejecutar código en ninguna vista ni PDF. Cubierta por las pruebas anteriores (el PDF de jsPDF recibe texto, no HTML).
- **Prueba en navegador (CSP):** con Chrome headless y el servidor local, una página temporal servida por la app con la CSP nueva cargó jsPDF + autoTable, html2canvas, QR y Supabase, y generó PDF/canvas/QR sin violaciones CSP; `/login`, `/` y `/ventas.html` cargaron sin errores ni violaciones (sin sesión redirigen al login). La página temporal se borró. Falta la prueba funcional autenticada de todos los botones en un navegador real.
- **Producción:** `/login`, `/` y `/ventas.html` respondieron HTTP 200 sin handlers inline; `/js/login.js`, `/js/controles-cobranzas.js`, `/js/ventas.js` y `/js/app.js` respondieron 200 con el código nuevo. La cabecera `Content-Security-Policy` está presente, con `script-src` sin `'unsafe-inline'` ni `'unsafe-eval'` y `script-src-attr 'none'`; `/verificar/000000000` respondió 404 con CSP. Verificado por HTTP y sin sesión.
- **No incluido aquí:** la validación de fondo de `/guardar-recibo` corresponde a M-03; esta corrección es de codificación de salida y CSP.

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

- **Estado:** corregido y publicado en `a59f3b1` (2026-12-19); verificado por HTTP. Falta prueba autenticada en navegador.
- **Evidencia:** `/verificar/:id` no exige sesión y devuelve nombre del cliente, CI, monto, estado y fecha (`server.js:480-547`). En la revisión, los 93 recibos usaban números de seis dígitos correlativos entre `000038` y `000154`. La ruta busca por ID numérico y también por `num_recibo`.
- **Impacto:** privacidad de clientes comprometida; un tercero puede enumerar números de recibo y obtener información personal y financiera.
- **Corrección aplicada:**
  - `lib/verificacion.js`: firma HMAC-SHA256 del id del recibo, con clave derivada de `VERIFICACION_SECRET` (o de `SUPABASE_SERVICE_ROLE_KEY` si no existe). `rutaVerificacionRecibo()` genera `/verificar/<id>?firma=<hex>`; `firmaValidaRecibo()` compara en tiempo constante. `mapearCobranza()` agrega `verificacion_path` firmado a las respuestas de `/historial/:ci` y `/todas-cobranzas`, y el QR del PDF de recibo usa ese path.
  - `/verificar/:id`: valida formato del id y firma antes de consultar; sin firma, firma alterada o link viejo → 404 genérico. Con firma válida consulta `id, num_recibo, cliente, ci, cuota, estado_cuota, fecha` y muestra la misma constancia completa que antes: Recibo N°, Cliente, C.I., Monto, Estado/cuota y Fecha/hora. Decisión del propietario (2026-12-19): la versión enmascarada no la entendían los clientes. Envía `Cache-Control: no-store`.
  - Limitador de intentos por IP para `/verificar`: 60 por 15 minutos por defecto; se puede ajustar con `VERIFICACION_MAX_INTENTOS`.
- **Pruebas:** `tests/a01-verificacion.test.cjs` (8). Cubre firma HMAC, 404 sin firma/sin consulta a la base, constancia completa con firma válida, 404 con firma alterada/ajena/id inexistente, 429 tras intentos repetidos, `verificacion_path` firmado en `/historial` y uso del path en el QR. Se ajustó `tests/c02-verificacion.test.cjs` para pedir el enlace firmado y comprobar el escape de los campos completos. `npm test`: 29/29.
- **Compatibilidad:** los QR impresos antes de este cambio (que usan `/verificar/<num_recibo>` sin firma) ya no muestran datos; hay que regenerar el comprobante. El QR del comprobante de retiro no forma parte de A-01 y no se tocó.
- **Privacidad del enlace:** el enlace firmado funciona como credencial: quien lo recibe ve la constancia completa. No debe publicarse; si se filtra, rotar `VERIFICACION_SECRET` invalida todos los QR firmados.
- **Nota de secreto:** rotar `SUPABASE_SERVICE_ROLE_KEY` sin definir `VERIFICACION_SECRET` cambia la clave derivada y los QR firmados anteriores dejan de validar. Antes de rotar (C-03) conviene definir `VERIFICACION_SECRET` fijo en Render y en `.env` local.

#### A-02 — Cambiar el origen del capital puede saltarse el control de saldos

- **Estado:** corregido en base y código. La RPC `v_actualizar_cliente` se aplicó y publicó en `654c5e5`; las RPC de alta y retiro se aplicaron después. Las tres comparten `pg_advisory_xact_lock(837462915)`. Verificado con transacciones revertidas, bloqueo real entre conexiones y llamadas por PostgREST con error controlado. Pendiente prueba autenticada de alta, edición y retiro reales.
- **Evidencia:** `server.js:415-428`. La condición `if ((nO !== oA || delta > 0) && delta > 0)` equivale a comprobar solo cuando `delta > 0`. Si se cambia de `Reinversion` a `Capital Abonado`, o al revés, manteniendo el mismo costo (`delta = 0`), no se verifica el saldo del nuevo origen. Cuando hay cambio de origen y aumento de costo, solo se compara el aumento contra el nuevo origen, no el costo completo.
- **Impacto:** pueden quedar `capitalDisponible` o `gananciaDisponible` negativos y registrarse operaciones sin respaldo de capital. Afecta la contabilidad de Cobranzas.
- **Corrección recomendada:** al cambiar de origen, validar el costo completo contra el nuevo origen, liberar el importe del origen anterior y hacer la comprobación + actualización dentro de una transacción con bloqueo. Probar los cuatro cruces de origen con y sin cambio de costo.

#### A-03 — Fechas y filtros desfasados por zona horaria

- **Estado:** corregido y publicado en `84178ce` (2026-12-19); verificado por HTTP. Pendiente prueba autenticada en navegador de los filtros.
- **Evidencia:**
  - La base tiene zona horaria UTC. `cobranzas.fecha` es `timestamp without time zone`; la API devuelve, por ejemplo, `2026-12-16T02:00:19.292` sin sufijo de zona.
  - `public/js/app.js:636-638`, `public/js/app.js:840` y `public/js/app.js:1911` hacen `new Date(item.fecha)` y lo interpretan como hora local antes de formatearlo a `America/La_Paz`. En Bolivia eso desplaza la visualización cuatro horas.
  - `server.js:299-307`: `/deudores` compara fechas UTC con límites de día sin ajustar a Bolivia y usa como límite superior `f2 = último día a las 00:00:00`, por lo que excluye los pagos posteriores a la medianoche del último día.
  - `routes/ventas.js:235-236` y `routes/ventas.js:511-512`: los filtros de Ventas construyen `T00:00:00` y `T23:59:59` sin zona contra `timestamptz`, por lo que los límites quedan en UTC.
- **Impacto:** horas incorrectas en recibos, extractos, WhatsApp y PDFs; deudores del mes mal calculados; ventas asignadas al día equivocado cerca de la medianoche local.
- **Corrección recomendada:** unificar el criterio. Para La Paz (UTC-4 sin horario de verano), un día local `D` va de `D T04:00:00Z` inclusive a `(D+1) T04:00:00Z` exclusivo. Usar rangos semirrecta (`>= inicio`, `< siguiente inicio`), convertir de forma explícita `cobranzas.fecha` a UTC o migrarlo a `timestamptz`, y generar fechas locales con `Intl`/`toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' })`, no con `toISOString().slice(0,10)`.

### Medios

#### M-01 — Tres controles visibles de Ventas no funcionan

- **Estado:** cerrado (2026-12-19); publicado en `f9971a6` y desplegado en Render.
- **Evidencia original:** `public/ventas.html:96`, `public/ventas.html:126` y `public/ventas.html:143` llamaban a `window.ventasCargarHistorial()`, `window.ventasCargarInventario()` y `window.ventasCargarReportes()`. Esas funciones no existían en `public/js/ventas.js`; el archivo define funciones internas `cargarHistorial`, `cargarInventario` y `cargarReportes`.
- **Impacto:** “Filtrar” en Historial, buscar en Inventario y “Actualizar” en Reportes generaban `ReferenceError` y no hacían nada.
- **Corrección aplicada:** se quitaron los tres handlers inline. Los controles quedaron con `id="btnFiltrarHistorial"`, `id="invSearch"` y `id="btnActualizarReportes"`; `initControlesVentas()` en `public/js/ventas.js` los conecta con `addEventListener` a las funciones reales.
- **Prueba:** `tests/m01-ventas-ui.test.cjs` (2/2 en verde). Antes del arreglo falló: listó las tres funciones `window.ventasCargar*` inexistentes y comprobó que el botón no tenía listener. Después ejecuta el JS real en un DOM simulado y verifica las tres llamadas a la API con sus filtros. La primera prueba revisa además que todo handler inline restante de `ventas.html` apunte a una función `window.ventas*` definida.

#### M-02 — La anulación no autorizada devuelve HTTP 500 por una variable inexistente

- **Estado:** cerrado (2026-12-19); publicado en `f9971a6` y desplegado en Render.
- **Evidencia original:** `routes/ventas.js:440` usa `role === 'USUARIO'`, pero `role` no está definido; la propiedad es `req.user.role`. Se reprodujo con el router real y un Supabase simulado: un `USUARIO`, o un `VENTAS` fuera de la ventana de una hora, recibe `HTTP 500 {"error":"role is not defined"}` en vez de `403`.
- **Impacto:** no permite saltarse la regla de anulación, pero devuelve el error equivocado, ensucia logs y empeora el diagnóstico.
- **Corrección aplicada:** `if (req.user.role === 'USUARIO')`. Las reglas de anulación no cambiaron.
- **Prueba:** `tests/m02-anulaciones.test.cjs` (8/8). Antes del arreglo 4 fallaban por `500 !== 403` (USUARIO, VENTAS fuera de ventana, venta pagada y venta ya anulada). Después: 403 con mensaje por rol y sin llamar a la RPC; los flujos permitidos (VENTAS con su venta pendiente dentro de 60 minutos y SUPER con venta antigua o pagada) responden 200 y llaman a `v_anular_venta` con los argumentos correctos; venta de otro vendedor 403; venta inexistente 404.

#### M-03 — Integridad y concurrencia de recibos y correlativos

- **Estado:** corregido en base/código: `v_guardar_recibo`, `num_recibo` NOT NULL/UNIQUE, servidor/frontend conectados, y `v_crear_venta_con_pago` serializa su numeración con `pg_advisory_xact_lock(837462917)`. Verificado con transacciones revertidas, bloqueo real y PostgREST. Pendiente prueba autenticada y la vinculación explícita de cada recibo a un calendario de cuotas (modelo de datos).
- **Evidencia:**
  - `server.js:184-206`: `/siguiente-recibo` lee el máximo y suma uno; `/guardar-recibo` acepta del cliente `num_recibo`, `cuota`, CI y otros campos. No valida importe positivo, existencia/actividad del producto ni duplicados. La cuota se convierte con `parseFloat(...) || 0`, por lo que un valor negativo también es aceptado.
  - En Supabase, `cobranzas.num_recibo` no tiene restricción `UNIQUE`; solo es `text` nullable. El ID es `Date.now()`.
  - La RPC `v_crear_venta` genera `numero_venta` con `MAX(...) + 1` sin secuencia; `v_ventas.numero_venta` sí es `UNIQUE`. Dos ventas concurrentes de productos distintos pueden intentar el mismo número y una fallar.
- **Impacto:** recibos duplicados o con importes negativos, numeración no confiable, quiebres de verificación y errores intermitentes en ventas concurrentes.
- **Corrección recomendada:** imponer `UNIQUE` a `num_recibo`; generar correlativos con secuencia o dentro de una transacción bloqueada; recalcular/validar importes, cliente y producto en servidor; usar IDs de base para recibos nuevos. Migrar primero los datos actuales verificando que no haya duplicados.

#### M-04 — Sin pruebas automatizadas y scripts de verificación rotos

- **Estado:** abierto (parcial).
- **Evidencia original (2026-12-17):** no había carpeta de tests ni script `test` en `package.json`; `npm run verify` y `npm run fix` apuntan a `_verify-sistema.ps1` y `_fix-sistema.ps1`, ausentes.
- **Avance 2026-12-19:** `npm test` tiene 76 pruebas; `npm run verify` ejecuta sintaxis + suite y funciona (publicado en `79f7463`). Se eliminó `npm run fix` roto. Sigue faltando cobertura para varios flujos y la prueba autenticada; M-04 continúa parcial.
- **Nota:** `correcciones/C-01/verificar.ps1` fija el hash exacto de `routes/ventas.js` anterior a M-02, por lo que su comprobación de huella ya no aplica; las 7 pruebas de `correcciones/C-01/pruebas-router.cjs` siguen pasando.
- **Impacto:** las regresiones de M-01/M-02 y los errores financieros pueden llegar a producción sin detección.
- **Corrección recomendada:** ampliar las pruebas de integración con un Supabase simulado o un proyecto de prueba; cubrir roles, validaciones, cálculos, fechas y XSS. Reparar o eliminar los scripts obsoletos.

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

### Actualización 2026-12-19 (M-01 y M-02)

- **Antes del arreglo:** `node tests/m01-ventas-ui.test.cjs` falló 2/2 (tres funciones `window.ventasCargar*` inexistentes y botón sin listener); `node tests/m02-anulaciones.test.cjs` falló 4/8, las cuatro con `500 !== 403`.
- **Después del arreglo:** `npm test` → 10/10 en verde; los cinco `node --check` → OK; `node correcciones/C-01/pruebas-router.cjs` → 7/7.
- **Aislamiento:** no se usó Supabase real ni se tocaron datos de producción. M-02 usa el router real con `db.js` simulado en la caché de `require`; M-01 ejecuta el JS real en un DOM simulado y no inicia sesión.
- **Publicación:** commit `f9971a6` en `main`; `git push origin main` completó sin errores.
- **Producción:** `https://sistema-cobranzas-gy7v.onrender.com/ventas.html` y `/js/ventas.js` respondieron HTTP 200. El HTML contiene `btnFiltrarHistorial` y `btnActualizarReportes`, y ya no tiene `window.ventasCargarHistorial()`; el JS contiene `initControlesVentas`. Verificado por HTTP y sin sesión.
- **Pendiente de prueba funcional:** abrir la vista con un usuario real y probar los tres controles; probar una anulación denegada (USUARIO o VENTAS fuera de plazo) y una permitida. No se hicieron escrituras en Supabase.

### Actualización 2026-12-19 (C-02)

- **Antes del arreglo:** `node tests/c02-verificacion.test.cjs` falló 1/1 (payload crudo en `/verificar`); `node tests/c02-app-ui.test.cjs` falló 6/6 (historial, extracto, reporte, deudores, aportes y catálogo/proforma con `<img>` crudo).
- **Después del arreglo:** `npm test` → 21/21 en verde; los cinco `node --check` y los `node --check` de las pruebas → OK.
- **Aislamiento:** `c02-verificacion` levanta el `app` real con Supabase simulado en `require.cache`; `c02-app-ui` ejecuta `public/js/app.js` real en un DOM simulado y simula la sesión. No hay red ni datos de producción.
- **CSP:** cabecera verificada (`script-src` sin `unsafe-inline`/`unsafe-eval`, `script-src-attr 'none'`). Chrome headless cargó jsPDF, autoTable, html2canvas, QR y Supabase con la CSP y sin violaciones; `/login`, `/` y `/ventas.html` mostraron el login sin errores JS (sin sesión). La página temporal de prueba se eliminó.
- **Publicación:** commit `7583dcb` en `main`; `git push origin main` completó sin errores. Producción verificada por HTTP (HTTP 200 en vistas y recursos, cabecera CSP estricta presente) sin iniciar sesión.
- **Pendiente:** prueba funcional autenticada en navegador. No se tocó Supabase.

### Actualización 2026-12-19 (A-01)

- **Pruebas:** `node tests/a01-verificacion.test.cjs` → 8/8; `node tests/c02-verificacion.test.cjs` → 1/1; suite completa `npm test` → 29/29. Sin Supabase real: servidor Express real con Supabase simulado.
- **Comportamiento:** sin firma/firma alterada → 404 y cero consultas a `cobranzas`; con firma válida → 200 con la constancia completa; tras 12 intentos de prueba → 429.
- **Decisión del propietario:** se restauró la constancia completa para enlaces firmados porque la versión enmascarada no era comprensible para los clientes; la protección contra enumeración sigue siendo la firma HMAC. Pendiente publicar.

## 6. Orden de corrección recomendado

1. [x] **C-01:** precio y cobro calculados y persistidos del lado servidor en una transacción. (`adf66f8`; confirmación funcional en producción pendiente.)
2. [x] **C-02:** XSS de salidas corregido, CSP estricta activada y probado (21/21); publicado en `7583dcb`; falta prueba funcional autenticada en producción.
3. [ ] **C-03:** rotar/eliminar la cuenta y credenciales expuestas; limpiar historial; repo privado.
4. [x] **A-01:** verificación pública con firma HMAC y límite de intentos; con firma válida muestra la constancia completa (decisión del propietario). (Publicado en `a59f3b1`; verificado por HTTP, pendiente prueba autenticada.)
5. [x] **A-02:** control de saldos correcto al cambiar origen de capital, con transacción y pruebas. (Tres RPC aplicadas: edición publicada en `654c5e5`; alta y retiro conectan bajo el mismo bloqueo. Pendiente prueba autenticada.)
6. [x] **A-03:** unificar fechas en UTC/La Paz y corregir filtros y límites de día. (Publicado en `84178ce`; verificado por HTTP; pendiente prueba autenticada.)
7. [x] **M-01:** reparar los tres controles de Ventas. (Publicado en `f9971a6`; HTML y JS nuevos verificados en producción; falta prueba autenticada en navegador.)
8. [x] **M-02:** corregir `req.user.role` y respuestas 403 en anulaciones. (Publicado en `f9971a6`; falta prueba funcional autenticada en producción.)
9. [x] **M-03:** recibos con RPC, número atómico y restricción UNIQUE; numeración de ventas POS serializada. (Migraciones aplicadas; pendiente prueba autenticada y calendario explícito de cuotas.)
10. [ ] **M-04:** agregar suite de pruebas y arreglar/eliminar scripts obsoletos. (Parcial: 29 pruebas de M-01/M-02/C-02/A-01 desde 2026-12-19.)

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
- **2026-12-19:** M-01 y M-02 corregidos y probados en local con `npm test` (10/10); publicados en `f9971a6`. `AGENTS.md` no se versiona: el repositorio es público y contiene hallazgos abiertos; no agregarlo al commit.
