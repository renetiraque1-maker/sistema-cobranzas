# TRASPASO — sistema-cobranzas

## Info general
- Ruta: D:\sistema-cobranzas
- Estado: PRODUCCIÓN (clientes activos — cambios con backup obligatorio)
- Objetivo: corregir falencias/incoherencias/código muerto paso a paso; luego agregar features

## Stack (verificado)
- Backend: Node.js — server.js (27.4 KB), db.js (1.0 KB), create-superuser.js (3.0 KB)
- Frontend: Vanilla JS — public/js/app.js (~122 KB, defer)
- HTML: public/index.html (181 IDs únicos, 0 duplicados, 0 scripts inline)
- DB/Auth: Supabase (@supabase/supabase-js@2 CDN)
- PDF: html2canvas 1.4.1 + jsPDF 2.5.1 + jspdf-autotable 3.5.31 (CDN)
- QR: qrcodejs 1.0.0 (CDN)
- Herramientas: PowerShell 5.1, Node.js

## Reglas de trabajo
1. Verificar antes de cambiar. Nunca suponer ni inventar.
2. Backup antes de tocar producción.
3. Documentar todo aquí.
4. Auditar con Node scripts en %TEMP% (no contaminar el proyecto).
5. Cada fix: verificación pre → aplicar → verificación post → re-auditoría.

## Estado: 2026-12-15 — FASE P1 CERRADA ✅

### Fix #1: Eliminación "Proforma vieja" ✅
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-2026-12-15T02-51-08.bak
- Eliminadas: 199 líneas (L2271-2469)
- Símbolos eliminados (todos sin callers, verificado):
  * let modeloParaProforma
  * function abrirModalProforma()
  * function cerrarModalProforma()
  * function generarPDFProforma() (usaba IDs inexistentes prof_precio_total, proforma_modelo_nombre, modalProforma)
- Verificado con node -c
- Funciones activas preservadas: abrirModalNuevaProforma, generarPDFProformaGlobal, calcularProforma, cargarAccesoriosProforma

### Fix #2: Eliminación "autocompletarModelo" ✅
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-2026-12-15T03-06-01.bak
- Eliminadas: 12 líneas (L2257-2268)
- Símbolos eliminados: window.autocompletarModelo (0 callers en todo el proyecto)
- Verificado con node -c
- catalogoGlobal preservado (12 usos activos en otros lados)
- Funciones activas intactas: generarPDFProformaGlobal, calcularProforma

### Auditoría post-fix #2: 0 HUÉRFANOS ✅
- Archivos: 27 (excluye node_modules)
- .js activos: 4
- IDs HTML: 181 únicos, 0 duplicados
- Referencias JS: 360
- Huérfanos: 0
- Scripts inline: 0

### Métricas acumuladas
- app.js: 130.6 KB → ~122 KB (−8.6 KB)
- Referencias JS: 375 → 360
- Huérfanos: 6 → 0

## Estado de backups activos (5)
- _backups\20261214-152824\index.html.BACKUP_OK_20261203_231635
- _backups\20261214-152824\server.js.BACKUP_OK_20261203_231635
- _backups\20261214-152824\server.js.debug
- _backups\20261214-152824\styles.css.seguridad
- public/js/app.js.pre-fix-2026-12-15T02-51-08.bak (Fix #1)
- public/js/app.js.pre-fix-2026-12-15T03-06-01.bak (Fix #2)
⚠️  Regla: no borrar .bak de public/js/ hasta ≥ 1 día de uso real en producción

## Hallazgo abierto: BLOQUE 1 DUPLICADO (P2) — análisis en curso

Dos bloques con la misma lógica de catálogo:
- Bloque 1 (L~1820-2041): LEGACY. Define `function X()` (locales) + `let catalogoGlobal = []` (local). Sin guard `selectProforma`.
- Bloque 2 (L2043-2269): ACTIVO. Dentro de DOMContentLoaded. Define `window.X = function()`. Con guard `selectProforma = null` (fix de sesión anterior).

Verificaciones hechas:
- Solo 1 DOMContentLoaded en todo el archivo → L2042 (bloque 2)
- Bloque 1 indentado 4 espacios (dentro de contenedor padre a indentar)
- Todas las llamadas a las 6 funciones son INTERNAS a bloque 1 (incluyendo onclick en template strings → apuntan a window.X global = bloque 2)
- Bloque 1 NO tiene callers externos → altamente probable dead code

Falta verificar (crítico para borrar con precisión):
- ¿Cuál es el contenedor padre de bloque 1? (IIFE, async function, try, etc.)
- ¿Dónde cierra exactamente bloque 1? (NO es L2035 — ese cierra un setTimeout interno)

## Roadmap actualizado

P1 — Auditoría 0 huérfanos (eliminar código muerto con crashes) ✅ CERRADA
P2 — Eliminación bloque 1 duplicado (código catálogo legacy) ⏳
P3 — Mojibake UTF-8 en comentarios de app.js (L1821 "LÃ“GICA", L2021 "â”€")
P3 — Depurar 43 IDs HTML sin uso (falsos positivos vs dead real)
P4 — Mover .bak de public/js/ a _backups\ (después de estabilidad)
P4 — CDN sin defer (L14-18, L930) — performance

## Actualización 2026-12-15 (cont.) — FIX #3 APLICADO

### Fix #3a: Eliminación de SUPABASE_KEY expuesta ✅
- Archivo: public/js/app.js (L6 antes del fix)
- Backup: public/js/app.js.pre-fix-2026-12-15T03-21-59.bak
- Eliminada: `const SUPABASE_KEY = '8c8e8c72...'` (dead code, 0 usos verificados)
- Motivo: credencial expuesta en frontend público innecesariamente
- Análisis: NO era service_role key de Supabase (formatos no coinciden)
- Follow-up requerido (usuario): verificar en Supabase dashboard si la key `8c8e8c72...` sigue activa y revocarla si es así

### Fix #3b: Eliminación bloque 1 duplicado (catálogo legacy) ✅
- Archivo: public/js/app.js
- Backup: mismo del Fix #3a (los 2 fixes aplicados en una pasada)
- Eliminadas: 216 líneas (L1819-2034)
- Eliminados:
  * 6 funciones locales (function X(), no window.X): abrirModalCatalogo, cerrarModalCatalogo, cargarListaCatalogo, cambiarTipoEquipo, editarCatalogo, eliminarCatalogo
  * let catalogoGlobal (top-level, solo usado por las 6 funciones muertas)
  * const formCat1 + formCat1.addEventListener('submit', ...) ← BUG ACTIVO RESUELTO
  * setTimeout(500ms) redundante para btnCatalogo
  * Mojibake en comentarios (L1821 "LÃ“GICA DE CATÃLOGO", L2025 "conexiÃ³n", L2014 "âœ...")
- Verificado con node -c

### 🚨 BUG ACTIVO RESUELTO: double-listener en formCatalogo
- formCat1 (L1946 bloque 1) y formCat (L2172 bloque 2) ambos apuntaban al mismo elemento DOM: getElementById('formCatalogo')
- Ambos registraban addEventListener('submit', ...) → cada submit ejecutaba 2 handlers → 2 fetch POST/PUT al servidor
- Posibles síntomas en producción: modelos duplicados en DB, alerts erróneos ("Error al guardar") cuando el guardado sí funcionaba, race conditions
- Fix: eliminar bloque 1 → solo queda el listener de bloque 2

### Verificación post-fix #3
- node -c: sintaxis OK
- Bloque 2 (activo) intacto: window.abrirModalCatalogo, window.cargarListaCatalogo, window.editarCatalogo, etc.
- const formCat (bloque 2) intacto + su addEventListener('submit') único
- generarPDFProformaGlobal, calcularProforma intactas
- DOMContentLoaded intacto
- SUPABASE_KEY, formCat1, bloque 1 eliminados
- Auditoría: 0 huérfanos (pendiente confirmar con re-corrida)

### Métricas acumuladas (3 fixes aplicados)
- app.js: 130.6 KB → ~113.5 KB (−17 KB, −13%)
- Referencias JS: 375 → ~345
- Huérfanos: 6 → 0
- Backups activos: 4 .bak nuevos en public/js/ + 4 en _backups\ = 8 total

### Pendientes
P3 — Mojibake UTF-8 restante (comentarios no eliminados con bloque 1)
P3 — Depurar 47 IDs HTML sin uso (subió de 41 → 47 por IDs que solo usaba bloque 1)
P4 — Mover .bak a _backups\ (después de ≥ 1 día de uso real)
P4 — CDN sin defer (L14-18, L930)
P4 — Verificar la key legacy expuesta en Supabase dashboard

## Actualización 2026-12-15 — P2 CERRADA OFICIALMENTE

### Confirmación post-fix #3
- Auditoría: 0 huérfanos ✅
- app.js: 113.3 KB (era 130.6 KB al inicio de la sesión, −13.2%)
- Referencias JS: 330 (era 375)
- Double-listener en formCatalogo: RESUELTO ✅
  * Antes: formCat1 (bloque 1) + formCat (bloque 2) → 2 submit handlers
  * Ahora: solo formCat (bloque 2) → 1 submit handler
  * Verificado: formCat1 = 0 hits, formCat = solo bloque 2
- IDs sin uso JS: 41 (sin cambio — los cat_* se usan en bloque 2 también)

### Correcciones a la entrada anterior
- Backups activos: 7 total (3 .bak en public/js/ + 4 en _backups/), NO 8
  * Fix #3a y #3b se aplicaron juntos en 1 .bak
- IDs sin uso: 41 (sin cambio), NO 47

### Estado de fases
P1 — Auditoría 0 huérfanos ✅ CERRADA
P2 — Bloque 1 duplicado + double-listener ✅ CERRADA
P3 — Mojibake UTF-8 en comentarios ⏳ PRÓXIMO
P3 — Depurar 41 IDs HTML sin uso ⏳
P4 — Mover .bak a _backups\ (después de estabilidad) ⏳
P4 — CDN sin defer ⏳
P4 — Verificar key expuesta en Supabase dashboard ⏳ (ACCIÓN USUARIO)

### ⚠️ PENDIENTE CRÍTICO antes de P3: prueba funcional en producción
No hemos probado la app en el navegador tras los 3 fixes. Antes de más cambios
de código, el usuario debe verificar:
1. Login sin errores en consola (F12 → Console)
2. Catálogo: crear 1 modelo → verificar que aparece 1 vez (antes podía duplicarse)
3. Catálogo: editar modelo existente → sin "Error al guardar" falso
4. Catálogo: eliminar modelo → desaparece
5. Proforma: abrir, seleccionar modelo, generar PDF
6. Otras features activas: nuevo cliente, retiro, crear usuario

Si algo falla → restaurar backup:
Copy-Item "public\js\app.js.pre-fix-2026-12-15T03-21-59.bak" "public\js\app.js" -Force

### ⚠️ PENDIENTE CRÍTICO de seguridad: verificar key en Supabase
La key `8c8e8c72...` fue eliminada del código pero el usuario debe verificar
en el dashboard de Supabase (proyecto `jzphjuzluogyciyzlkad`) si sigue activa.
Si sí → revocarla. Si no → no hay urgencia.

## Actualización 2026-12-15 (cont.) — P3.1 COMPLETADO ✅

### Fix P3.1: Mojibake UTF-8 en strings de app.js
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-2026-12-15T03-36-30.bak
- 3 reemplazos exactos con bytes confirmados por diagnóstico:
  * L437, L688: U+00E2 U+0161 U+00A0 U+00EF U+00B8 U+008F (6 chars) → U+26A0 U+FE0F (⚠️)
  * L1570: U+00E2 U+009D U+0152 (3 chars) → U+274C (❌)
- Verificado con node -c
- 140 caracteres españoles bien formados conservados
- Δ bytes: −15 bytes (emojis reales ocupan menos que mojibake)
- 0 controles huérfanos (U+009D, U+008F → 0) — bug del fix v1 evitado

### Verificación post-fix adicional
- ⚠️ (U+26A0+U+FE0F) total: 3
  * L437: fix (era âšï¸)
  * L660: PREEXISTENTE legítimo (`estado = '⚠️ Atrasado'`)
  * L688: fix (era âšï¸)
- ❌ (U+274C) total: 1
  * L1570: fix (era âŒ con 9D invisible)

### Sesión P3.1 — historial de intentos
1. Escaneo inicial → 3 mojibake detectados (L437, L688, L1570) ✅
2. Diagnóstico v1 (incompleto) → faltaba codepoint de L1570, faltaba byte 8F de ⚠️
3. Fix v1 → falló en fix 2 (buscaba 2 chars, reales son 3) → abortó antes de escribir → app.js intacto ✅
4. Diagnóstico v2 → bytes exactos confirmados
5. Fix v2 → aplicado correctamente ✅
6. Verificación post → 3 ⚠️ (2 fijos + 1 legítimo), 1 ❌, 0 controles huérfanos ✅

### Métricas post P3.1
- app.js: 116049 → 116034 bytes (−15 bytes)
- Mojibake en app.js: 3 → 0
- Caracteres españoles bien formados: 140 (sin cambio)
- Backup nuevo: 1

### Diagnóstico de mojibake completo (proyecto)
- app.js: 3 → 0 ✅
- docs/TRASPASO.md: 5 hallazgos → intencionales (citas de documentación)
- Otros (index.html, server.js, db.js, css): 0
- Encoding app.js: UTF-8 sin BOM

### Roadmap actualizado
P1 — 0 huérfanos ✅ CERRADA
P2 — Bloque 1 duplicado + double-listener ✅ CERRADA
P3.1 — Mojibake UTF-8 ✅ CERRADA
P3.2 — Depurar 41 IDs HTML sin uso ⏳ PRÓXIMO
P4 — Mover .bak a _backups\ (después de estabilidad) ⏳
P4 — CDN sin defer (L14-18, L930) ⏳
P4 — Verificar key expuesta en Supabase dashboard ⏳ (ACCIÓN USUARIO)

### Pendientes de acción del usuario (heredados de P2)
- Prueba funcional en producción: 7 tests (login, catálogo CRUD, proforma, cliente, retiro, usuarios)
- Verificar en Supabase dashboard si la key legacy 8c8e8c72... sigue activa → revocar si aplica

## Incidente 2026-12-15 — Fase A ROLLBACK (regresión introducida)

### Qué pasó
Fase A eliminó 154 líneas del HTML (3 bloques PDF legacy: reciboCartaPDF,
reportePDF, retiroPDF). El bloque reportePDF contenía 2 IDs que el JS usa
activamente: rep_periodo y rep_fecha_emision (L675-676 en el HTML pre-fix).

### Bug introducido
descargarReportePDF() (app.js:1004) hacía:
  - L1009: document.getElementById('rep_periodo').textContent = ...
  - L1010: document.getElementById('rep_fecha_emision').textContent = ...
  - L1054-1055: doc.text(`Periodo: ${document.getElementById('rep_periodo').textContent}`, ...)

Al desaparecer los 2 IDs del HTML → getElementById → null → TypeError.
El botón "Descargar PDF" del modal Reporte General (HTML:422) fallaba en producción.

### Causa raíz (mi error)
Fase A verificó que los 27 templates (p_*, rep_pdf_*, rt_*) NO tenían hits en JS,
pero NO verificó que TODOS los IDs dentro del bloque estuvieran sin uso.
Los 2 IDs activos (rep_periodo, rep_fecha_emision) no estaban en la lista de
41 "sin uso" originales porque SÍ se usaban → invisibles al análisis de Fase A.

### Rollback aplicado
Backups restaurados:
  - public/index.html.pre-fix-2026-12-15T03-48-01.bak → public/index.html
  - public/css/styles.css.pre-fix-2026-12-15T03-48-01.bak → public/css/styles.css

Estado post-rollback: 0 huérfanos (verificado con auditoría).

### Lección aprendida
Antes de eliminar un bloque HTML completo:
1. Listar TODOS los IDs dentro del bloque (no solo los "sin uso")
2. Cross-check contra TODOS los IDs referenciados por JS
3. Si intersección ≠ ∅ → NO eliminar sin preservar los IDs activos

### Plan para reaplicar Fase A
1. Refactorizar descargarReportePDF() para NO depender del DOM
   (usar variables locales en vez de getElementById().textContent)
2. Verificar que el PDF se genera sin necesitar rep_periodo/rep_fecha_emision en HTML
3. Reaplicar Fase A con cross-check completo
4. Verificar con prueba funcional que los 5 PDFs siguen funcionando

### Estado del traspaso
- P3.2 Fase A: ROLLBACK aplicado ✅ (estado pre-Fase A)
- P3.2 Fase A (reaplicación): PENDIENTE tras refactor de descargarReportePDF
- 41 IDs sin uso siguen pendientes (Fase A las eliminaría, + Fase B las restantes)

## Actualización 2026-12-15 — P3.2 FASE A v2 + REFACTOR APLICADOS ✅

### Refactor: descargarReportePDF() sin dependencia del DOM
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-refactor-2026-12-15T04-01-13.bak
- Cambio: reemplaza `document.getElementById('rep_periodo').textContent` (2 sets + 2 gets) por variables locales `periodo` y `fechaEmision`
- 4 líneas modificadas (L1009, L1010, L1054, L1055)
- Verificación: `rep_periodo` = 0 refs en JS, `rep_fecha_emision` = 0 refs en JS
- node -c: OK
- Prueba funcional: PDF generado con `Periodo: 2026-11-15 - 2026-12-15` y `Emisión: ...` correctamente (capturas)

### Fase A v2: Eliminación 3 bloques PDF legacy + CSS
- Archivos: public/index.html, public/css/styles.css
- Backups: index.html.pre-fix-2026-12-15T04-05-09.bak + styles.css.pre-fix-2026-12-15T04-05-09.bak
- Eliminado de HTML: 154 líneas (L563-613, L664-720, L723-768) = 3 divs completos con 33 IDs
- CSS: regla `#reciboCartaPDF, #extractoPDF, #reportePDF, #retiroPDF` → `#extractoPDF`
- Delta HTML: 934 → 780 líneas (−154, −16.5%)
- Delta CSS: 13675 → 13633 chars (−42)
- node -c: OK
- **Cross-check (verificación que faltó en v1)**: 0 IDs activos dentro de los bloques → OK
- **Post-verificación**: 0 IDs activos perdidos → OK
- extractoPDF preservado en HTML + CSS (html2canvas activo)
- 3 IDs muertos eliminados del CSS

### Lección aprendida (repetida y ahora documentada)
Antes de eliminar un bloque HTML completo:
1. Listar TODOS los IDs dentro (no solo los de la lista "sin uso")
2. Cross-check contra TODOS los IDs referenciados por JS
3. Si intersección ≠ ∅ → refactorizar JS o preservar los IDs antes de borrar
4. Después de aplicar: verificar que NINGÚN ID activo se perdió

### Estado post-Fase A v2 (a confirmar con re-auditoría)
- Huérfanos esperados: 0
- IDs sin uso esperados: 10-12 (los originales 10 + rep_periodo/rep_fecha_emision ahora sin uso JS)
- HTML: 148 IDs

### Pendientes
P3.2 Fase B — limpiar los 10-12 IDs sin uso restantes (5 cosméticos, 3 tablas, 2 dead, + 2 refactor)
P3.3 — Mojibake `INTEGRACI“N TECNOL“GICA` en PDFs (cosmético, jsPDF/encoding)
P4 — Mover .bak a _backups\ (después de ≥ 1 día de estabilidad)
P4 — CDN sin defer (L14-18, L930)
P4 — Verificar key Supabase `8c8e8c72...` en dashboard (ACCIÓN USUARIO PENDIENTE)
P4 — Prueba funcional general de los 7 tests (algunos ya pasaron: catálogo, reporte)

## Actualización 2026-12-15 — P3.2 FASE B COMPLETADA — AUDITORÍA 100% LIMPIA ✅

### Fase B: Eliminación de 10 IDs sin uso
- Archivo: public/index.html
- Backup: public/index.html.pre-fix-2026-12-15T04-11-37.bak
- Acciones:
  * 2 elementos eliminados completamente:
    - resumen_telefono (L154, span vacío)
    - btnWhatsAppCliente (L155-157, <a> display:none, href="#")
  * 8 atributos id quitados (elementos preservados):
    - extractoContenido (div padre)
    - extractoClienteInfo (div padre)
    - extractoTabla (table, class="extracto-tabla" preservada)
    - resumenFinanciero (div padre)
    - reporteResumen (div padre)
    - reporteTabla (table, class="reporte-tabla" preservada)
    - deudoresTabla (table, class="deudores-tabla" preservada)
    - prof_resumen_calculos (div padre)
- Delta HTML: 780 → 776 líneas (−4)
- IDs HTML: 148 → 138 (−10)
- Verificación pre: 10 IDs x1, 20 hijos activos, 3 clases CSS
- Verificación post: node -c OK, 10 IDs eliminados, 20 hijos activos preservados, 3 clases CSS preservadas, div padre L153 con btnEditar intacto

### 🎉 Auditoría post-Fase B — 100% LIMPIA
- IDs HTML: 138
- Referencias JS: 138
- ❌ Huérfanos: 0
- 💡 IDs sin uso JS: 0
- ✅ 0 duplicados (verificado en auditorías anteriores)
- ✅ 0 scripts inline (verificado en auditorías anteriores)
- ✅ 0 mojibake en app.js (P3.1)
- ✅ 0 código muerto conocido

### Métricas totales de la sesión completa
| Métrica | Inicio sesión | Final |
|---|---|---|
| app.js | 130.6 KB | 113.3 KB (−17.3 KB, −13.2%) |
| index.html | 934 líneas (181 IDs) | 776 líneas (138 IDs) |
| styles.css | 13675 chars | 13633 chars |
| Referencias JS | 375 | 138 |
| Huérfanos | 6 | 0 |
| IDs sin uso JS | 41 | 0 |
| Mojibake en app.js | 3 | 0 |
| Backups activos | 4 | 14+ (.bak nuevos en public/ y public/js/) |

### Fixes aplicados en la sesión completa
1. P1 — Eliminación Proforma vieja (199 líneas, −7.5 KB)
2. P1 — Eliminación autocompletarModelo (12 líneas)
3. P2 — Eliminación bloque 1 duplicado + SUPABASE_KEY expuesta (216 líneas, bug double-listener resuelto)
4. P3.1 — 3 mojibake UTF-8 arreglados (L437, L688, L1570)
5. Refactor — descargarReportePDF sin dependencia del DOM (4 líneas)
6. P3.2 Fase A v1 → rollback (regresión rep_periodo/rep_fecha_emision)
7. P3.2 Fase A v2 — 3 bloques PDF legacy + CSS (154 líneas)
8. P3.2 Fase B — 10 IDs sin uso (4 líneas + 8 atributos id)

### Pendientes de acción del usuario
1. 🔴 BLOQUEANTE: Prueba funcional PDF Extracto (validar Fase A v2)
2. Prueba funcional PDFs restantes (Recibo, Retiro, Proforma)
3. Prueba funcional general (login, cliente, catálogo, deudores, editar)
4. Verificar key Supabase `8c8e8c72...` en dashboard (P4 seguridad)

### Pendientes de trabajo (próximas sesiones)
P3.3 — Mojibake `INTEGRACI“N TECNOL“GICA` en PDFs (jsPDF encoding)
P4 — Mover .bak de public/ y public/js/ a _backups/ (después de ≥ 1 día de estabilidad)
P4 — CDN sin defer (L14-18, L930) — performance cosmético
P4 — Ajustar autoTable width (warning `0.9 units width could not fit page`)
P4 — Ajustar mojibake de `INTEGRACIÓN` en strings de jsPDF

## Actualización 2026-12-15 (cont.) — P3.3 RECUPERACIÓN EXTRACTO PROFESIONAL ✅

### Contexto: Extracto volvió a formato viejo (html2canvas)
El usuario recordaba que todos los PDFs tenían formato profesional uniforme. Descubrimos que:
- 4 de 5 PDFs activos ya eran profesionales (Comprobante, Proforma, Retiro, Reporte)
- Solo el Extracto había vuelto a html2canvas (formato tabla viejo)
- En git history: commit `0f43236` (10-Dic-2026) "Mejora: Extracto de Pagos rediseñado en A4 con autoTable y bloque Total Pagado"
- Ese commit tiene la versión profesional (jsPDF + autoTable + header + total verde + footer)
- Se perdió en algún commit posterior (probablemente al agregar LOGO_BASE64 global en bc24391)

### Fix P3.3: Recuperación de descargarExtractoPDF
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-recovery-2026-12-15T22-43-49.bak
- Método: extractFn de 0f43236 sin base64 + reemplazo base64 → LOGO_BASE64
- Función actual: 3283 chars (html2canvas)
- Función nueva: 6692 chars (jsPDF + autoTable + LOGO_BASE64)
- Adaptación: `doc.addImage('data:image/png;base64,<942KB>', 'PNG', ...)` → `doc.addImage(LOGO_BASE64, 'PNG', ...)`
  * Usa la constante global existente (definida en bc24391)
  * NO duplica 942KB de base64
- Verificación pre: todos los IDs (ext_cliente, ext_ci, ext_direccion, ext_equipo, ext_marca, ext_total, extractoTbody, loadingOverlay) existen
- Verificación pre: extractoTbody y ext_total se llenan en el código actual (L798, L816)
- Verificación pre: LOGO_BASE64 declarado en app.js actual
- Verificación post:
  * node -c: sintaxis válida
  * Función final usa jsPDF, autoTable, LOGO_BASE64
  * Función final NO usa html2canvas
  * Función final NO tiene base64 embebido

### Estructura del Extracto profesional recuperado
- Tamaño A4 (portrait)
- Colores corporativos: AZUL [15,76,92], VERDE [15,118,110], ROJO [220,38,38], TEXTO [30,41,59], MUTED [100,116,139], BORDE [203,213,225], FONDO [248,250,252]
- Márgenes: margenX = 14, anchoUtil = 182
- Secciones:
  1. Header: logo (LOGO_BASE64) + "INTEGRACIÓN TECNOLÓGICA" + "TECNOLOGÍA A TU ALCANCE" + "EXTRACTO DE PAGOS" rojo + chip "Emitido: fecha"
  2. Datos cliente: card con CLIENTE, C.I., DIRECCIÓN, EQUIPO / MARCA
  3. Tabla pagos: autoTable con 6 columnas (#, Recibo, Fecha, Mes, Estado, Monto)
  4. Total verde: "TOTAL PAGADO A LA FECHA: XX Bs."
  5. Footer: teléfonos + tagline verde
  6. Save: `Extracto_<nombre_cliente>.pdf`
- Datos fuente: DOM (ext_cliente, ext_ci, ext_direccion, ext_equipo, ext_marca, ext_total, #extractoTbody rows)

### Resultado
- 5/5 PDFs activos ahora con formato profesional uniforme:
  * Comprobante (A5, jsPDF, QR)
  * Proforma (A4, jsPDF, autoTable)
  * Retiro (A5, jsPDF, QR)
  * Reporte (A4, jsPDF, autoTable)
  * **Extracto (A4, jsPDF, autoTable)** ← RECUPERADO

### Pendientes
- ⚠️ Prueba funcional del Extracto tras recuperación (usuario)
- ⚠️ Prueba funcional completa (login, cliente, catálogo, deudores, editar)
- ⚠️ Verificar key Supabase `8c8e8c72...` en dashboard (P4 seguridad)
- P4: Mover .bak a _backups/ (después de ≥ 1 día de estabilidad)
- P4: CDN sin defer (L14-18, L930)
- P4: Mojibake INTEGRACI“N en strings jsPDF
- P4: autoTable warning 0.9 units

## Actualización 2026-12-15 — PENDIENTE DE SEGURIDAD RESUELTO ✅

### Key `8c8e8c72...` (SUPABASE_KEY expuesta en L6 antes del Fix #3a)
- **Estado**: NO existe en API Keys del dashboard de Supabase
- **Verificado**: usuario confirmó que solo hay 2 keys (anon public + service_role secret), ambas JWT (eyJhbGciOi...)
- **Formato de la key original**: 32 hex chars — no coincide con JWT de Supabase
- **Backend**: usa `SUPABASE_SERVICE_ROLE_KEY` (JWT, en .env) — NO usa `8c8e8c72...`
- **Frontend**: nunca la usó (era declaración sin uso) → removida en Fix #3a (commit 10d65f5)

### Hipótesis sobre qué era `8c8e8c72...`
1. Password de DB Postgres (formato 32 hex) — no confirmado
2. API key legacy de Supabase ya deprecada (el dashboard tiene botón "Disable legacy API keys")
3. Key de otro servicio copiada por error

### Riesgo actual: BAJO
- Removida del código activo ✅
- No existe en Supabase API Keys ✅
- No usada por backend ni frontend ✅
- Solo aparece en git history de commits antiguos (repo privado)

### Acción opcional recomendada (2 min)
- Ir a Supabase dashboard → Settings → Database → Connection String
- Verificar si el DB password coincide con 32 hex similar a `8c8e8c72...`
- Si coincide → Reset database password
- Si no coincide → cerrar pendiente como "legacy deprecado, no aplica"

### Pendiente de seguridad: CERRADO ✅
No hay acción urgente. La key expuesta era legacy/deprecada y ya fue removida del código.

## Actualización 2026-12-15 — SEGURIDAD VERIFICADA COMPLETAMENTE

### Key `8c8e8c72...` — Verificación FINAL
- ❌ NO en API Keys de Supabase (solo `anon public` + `service_role secret`, ambas JWT)
- ❌ NO es el DB password de Postgres (no tiene formato 32 hex)
- ❌ NO usada por backend (`SUPABASE_SERVICE_ROLE_KEY` JWT en .env)
- ❌ NO usada por frontend (removida en Fix #3a, commit 10d65f5)
- ❌ NO existe en Supabase actualmente

### Conclusión
**Key legacy/deprecada de versión anterior.** Ya no existe ni está activa.
El Fix #3a (eliminación del código) fue higiene preventiva — limpiar credencial expuesta innecesariamente del frontend, aunque estuviera deprecada.

Riesgo = **0**. Pendiente de seguridad cerrado definitivamente.

### Pendiente restante de la sesión
- ⚠️ Prueba funcional del Extracto post-deploy (usuario, 2 min)
- ⚠️ Verificar que Render haya deployado el commit 7083876

## Actualización 2026-12-15 — PRUEBA FUNCIONAL EXITOSA EN PRODUCCIÓN ✅

### Validación visual del Extracto profesional
- Captura 1: App en `sistema-cobranzas-gy7v.onrender.com` carga OK, login activo, UI completa
- Captura 2: PDF Extracto descargado con formato profesional COMPLETO:
  * Header: logo + "INTEGRACIÓN TECNOLÓGICA" + tagline verde + "EXTRACTO DE PAGOS" rojo + chip "Emitido: 15 de diciembre de 2026"
  * Card cliente: CLIENTE (VICTOR DEMETRIO SEGUNDO), C.I. (7674611), DIRECCIÓN (RESIDENCIA WARNES), EQUIPO (TABLETS / HONOR Pad X9a)
  * Tabla autoTable: headers azules, filas alternas, 7 filas de pagos visibles
  * Bloque verde grande: "TOTAL PAGADO A LA FECHA: 2250.00 Bs."
  * Footer: teléfonos + tagline verde
- Captura 3: Consola DevTools con 0 errores rojos

### Conclusión
**P3.3 100% cerrada en producción.** El Extracto profesional está funcionando en vivo.
Los 5/5 PDFs activos tienen formato profesional uniforme.

### Estado del deploy
- Render deployó el commit 7083876 (auto-deploy activado)
- Producción tiene todos los fixes de la sesión (8 fixes)
- Auditoría 100% limpia en producción

### Commits finales en origin/main
- 1742055 docs: verificacion final seguridad key 8c8e8c72 legacy deprecada
- 7083876 P3.3: recuperado Extracto profesional (jsPDF + autoTable + LOGO_BASE64)
- 10d65f5 Audit: P1-P3 cleanup - 0 huérfanos, 0 IDs sin uso, refactor descargarReportePDF

### SESIÓN COMPLETA — TODOS LOS OBJETIVOS LOGRADOS ✅
- P1-P3.3 cerrados
- Auditoría 100% limpia
- 5/5 PDFs profesionales
- Seguridad verificada (key legacy deprecada, riesgo 0)
- Producción actualizada y validada

### Pendientes P4 (futuras sesiones, baja prioridad)
- Mover .bak de public/ y public/js/ a _backups/ (después de ≥ 1 día de estabilidad)
- CDN sin defer (L14-18, L930) — cosmético
- Mojibake INTEGRACI“N TECNOL“GICA en strings jsPDF — cosmético
- autoTable warning 0.9 units — cosmético
- Prueba funcional completa (login, cliente, catálogo, deudores, editar) — opcional
- Helpers compartidos PDF (idea usuario, opcional)

## Actualización 2026-12-16 — FIX LAYOUT COMPROBANTE + FIX LOGO 5 PDFs ✅

### Fix 1: Layout Comprobante (A5 compactado)
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-receipt-layout-2026-12-15T23-55-27.bak
- 24 cambios quirúrgicos (reducciones de alturas de cards, spacing, QR)
- Firmas dinámicas: `y = Math.max(y + 4, 170)` (reemplaza y = 170 fijo)
- Bug resuelto: firmas se superponían con el bloque resumen
- Resultado: y_max ≈ 202mm (cabe en A5 con 8mm margen)
- node -c: OK
- Prueba funcional local: ✅ OK (firmas debajo del resumen, SALDO PENDIENTE y PRÓXIMA CUOTA visibles)

### Fix 2: Logo en 5 PDFs via cargarLogoPDF()
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-logo-2026-12-16T00-23-12.bak
- Contexto: `LOGO_BASE64` era placeholder 47 chars (nunca se llenó desde commit 4e0f877)
- Contexto: `descargarReportePDF` usaba `loadLogo` (funcional con logoidn.png)
- Contexto: `generarPDFRetiro` y `generarPDFProformaGlobal` usaban `/img/logo.png` (path string, no funciona en jsPDF)
- Fix:
  * Helper global `cargarLogoPDF()` insertado después de `LOGO_BASE64` placeholder
  * 4 funciones ahora hacen `await cargarLogoPDF()` al inicio
  * `generarPDFProformaGlobal`: sync → async
  * 4 usos de `doc.addImage(...)` cambiados a `logoDataUrl` con guard `if (logoDataUrl)`
  * `LOGO_BASE64` placeholder se queda en el código (sin uso, no rompe nada)
- node -c: OK
- Verificación post: 5 usos de `doc.addImage(logoDataUrl)` (4 nuevos + 1 del Reporte original)

### Bug raíz del logo faltante
- `LOGO_BASE64` era placeholder `"data:image/png;base64,iVBORw0KGgoAAAANSUhEUg..."`
- Try/catch silenciaba el error de `doc.addImage` → no se veía el logo en Comp./Extracto
- `doc.addImage('/img/logo.png', ...)` falla en jsPDF (no acepta path string) → Retiro/Proforma sin logo
- Solo Reporte funcionaba (usa Image+canvas+toDataURL con logoidn.png)

### Prueba funcional (usuario)
- [pendiente: 5 PDFs con logo en local + producción]

### Pendiente
- Commit único (layout + logo) + push + deploy
- Prueba funcional en producción

## Actualización 2026-12-16 — FIX COMPLETO PDFs (5/5 profesionales + Reporte rediseñado) ✅

### Fixes aplicados en esta sesión de mejoras PDF

#### Fix 1: Layout Comprobante (A5 compactado)
- Backup: public/js/app.js.pre-fix-receipt-layout-2026-12-15T23-55-27.bak
- 24 cambios quirúrgicos (alturas cards + spacing + QR 30→22mm)
- Firmas dinámicas: `Math.max(y + 4, 170)` (era `y = 170` fijo)
- Bug resuelto: firmas sobre resumen tapando SALDO PENDIENTE y PRÓXIMA CUOTA

#### Fix 2: Logo 5 PDFs via cargarLogoPDF()
- Backup: public/js/app.js.pre-fix-logo-2026-12-16T00-23-12.bak
- Helper global cargarLogoPDF() (Image+canvas+toDataURL con logoidn.png)
- 4 funciones: await cargarLogoPDF() + logoDataUrl con guard
- generarPDFProformaGlobal: sync → async
- LOGO_BASE64 placeholder queda en código (sin uso)

#### Fix 3: Líneas horizontales
- 3 líneas corregidas (y1 = y2 en todas)
- L1807 (divisoria resumen) + L1859/L1860 (firmas)

#### Fix 4: Rediseño Reporte
- Backup: public/js/app.js.pre-fix-reporte-2026-12-16T00-43-44.bak
- Rediseño completo de `descargarReportePDF` (6056 chars)
- Cambios:
  * Header: card con roundedRect + logo + título azul + tagline verde + "REPORTE GENERAL DE COBRANZAS" rojo + chip rojo con periodo/emisión
  * Footer: card con roundedRect + teléfonos + tagline verde
  * Título en rojo (era negro)
  * Tagline "TECNOLOGÍA A TU ALCANCE, PASO A PASO." agregado
  * Chip rojo con borde para periodo/emisión
  * Colores corporativos (AZUL, VERDE, ROJO, TEXTO, MUTED, BORDE, FONDO)
  * margenYSuperior 35 → 38
  * margin.bottom 15 → 25
  * Mojibake corregido: INTEGRACIí“N → INTEGRACIÓN TECNOLÓGICA
  * Fix totalPages: data.totalPages → doc.internal.getNumberOfPages()
  * Fix "Página 1 de undefined" → "Página 1 de 1"
- node -c: OK
- 10/10 verificaciones post OK

### Prueba funcional en local — 5/5 PDFs + Reporte rediseñado ✅

| PDF | Logo | Formato | Estado |
|---|---|---|---|
| Comprobante de Pago | ✅ | A5 compacto + firmas + líneas horizontales | ✅ Confirmado (captura) |
| Extracto de Pagos | ✅ | A4 + autoTable + total verde | ✅ Confirmado (captura) |
| Comprobante de Retiro | ✅ | A5 + resumen + QR | ✅ Confirmado (captura) |
| Proforma / Cotización | ✅ | A4 + autoTable + plan de pago | ✅ Confirmado (captura) |
| Reporte General | ✅ | A4 rediseñado + card header/footer + sin mojibake | ⏳ Por confirmar (fix recién aplicado) |

### Consistencia visual lograda en 5/5 PDFs
- Header: card con roundedRect + logo + "INTEGRACIÓN TECNOLÓGICA" azul + tagline verde
- Colores corporativos uniformes: azul [15,76,92], verde [15,118,110], rojo [220,38,38]
- Footer: card con roundedRect + teléfonos + tagline verde
- Firmas: líneas horizontales
- Sin mojibake
- 0 errores en consola
- node -c: OK

### Próximos pasos
- Prueba funcional del Reporte en local
- Commit único (4 fixes: layout + logo + líneas + Reporte)
- Push a origin/main
- Render auto-deploy
- Prueba funcional en producción (5/5 PDFs)
- Cierre de sesión

### Pendientes anteriores (P4, baja prioridad)
- Mover .bak a _backups/ (después de ≥ 1 día de estabilidad)
- CDN sin defer (L14-18, L930) — cosmético
- autoTable warning 0.9 units — cosmético
- Helpers compartidos PDF (idea usuario, opcional)

## Actualización 2026-12-16 — VERIFICACIÓN EN PRODUCCIÓN ✅

### Deploy en Render
- Commit 403fc5c deployado en producción
- URL: https://sistema-cobranzas-gy7v.onrender.com
- App carga sin errores rojos

### 5/5 PDFs verificados en producción
- Comprobante de Pago: logo + A5 compacto + firmas + líneas horizontales ✅
- Extracto de Pagos: logo + A4 autoTable + total verde ✅
- Comprobante de Retiro: logo + A5 resumen + QR ✅
- Proforma: logo + A4 autoTable + plan de pago ✅
- Reporte General: logo + A4 rediseñado + header card + footer card + sin mojibake ✅

### Warning preexistente
- `Of the table content, 0.9 units width could not fit page` (jspdf.plugin.autotable)
- Es cosmético (warning amarillo, no error rojo)
- Preexistente (no lo introdujo ninguno de los 4 fixes)
- No afecta generación ni visual del PDF
- Decisión: dejar como está (cosmético) o reducir cellWidth 40→39 (fix opcional)

### Estado final de la sesión de mejoras PDF
✅ 5/5 PDFs profesionales y uniformes en producción
✅ 4 fixes aplicados + pusheados + deployados
✅ 0 errores reales

### Pendientes P4 (baja prioridad)
- Mover .bak a _backups/ (después de ≥ 1 día de estabilidad)
- CDN sin defer (L14-18, L930) — cosmético
- autoTable warning 0.9 units — cosmético (opcional)
- Helpers compartidos PDF (opcional)

## Actualización 2026-12-16 — VERIFICACIÓN EN PRODUCCIÓN ✅

### Deploy en Render
- Commit 403fc5c deployado en producción
- URL: https://sistema-cobranzas-gy7v.onrender.com
- App carga sin errores rojos
- 5/5 PDFs verificados: logo, formato, header card, footer card, líneas horizontales

### Warning preexistente (decisión: NO TOCAR)
- `Of the table content, 0.9 units width could not fit page` (jspdf.plugin.autotable)
- Es warning amarillo cosmético, no error rojo
- Preexistente (no lo introdujo ninguno de los 4 fixes)
- No afecta generación ni visual del PDF
- **Decisión: Opción A (dejar como está)** — el PDF sale perfecto, el warning es invisible para el usuario final

### Sesión de mejoras PDF — CERRADA ✅
- 5/5 PDFs profesionales y uniformes en producción
- 4 fixes aplicados + pusheados + deployados
- 0 errores reales

### Próximo objetivo de la sesión: MEJORAR WHATSAPP
- Analizar flujo actual de WhatsApp (botón verde en historial de pagos)
- Identificar mejoras posibles (mensajes, PDFs adjuntos, etc.)

## Actualización 2026-12-16 — MÓDULO DE VENTAS (OPCIÓN B) IMPLEMENTADO ✅

### Resumen
Módulo independiente de Punto de Venta para moto-repuestos, lubricantes y llantas,
conviviendo en el mismo repo/deploy/DB (Supabase) que cobranzas, aislado a nivel de código y permisos.

### Roles (profiles.role)
- `SUPER_USUARIO` → Cobranzas + Ventas + admin
- `USUARIO` → solo Cobranzas (sin cambios)
- `VENTAS` → solo Ventas (`/ventas.html` + `/api/ventas/*`). Redirect automático desde `/` y `/login`.

Constraint migrado: `profiles_role_check` ahora incluye `VENTAS`.

### Base de datos (Supabase, mismo proyecto `jzphjuzluogyciyzlkad`)
Tablas nuevas (prefijo `v_`, RLS deny-all para anon/authenticated; backend usa service_role):
- `v_productos` (id, nombre, descripcion, codigo_sku UNIQUE, categoria, marca, precio_venta, stock, stock_minimo, activo, created_at, updated_at, created_by)
- `v_ventas` (id, numero_venta UNIQUE correlativo V-000001, fecha, cliente_nombre, cliente_ci, cliente_telefono, total, estado pendiente/pagada/anulada, motivo_anulacion, anulada_por, fecha_anulacion, notas, usuario_id, timestamps)
- `v_venta_items` (id, venta_id CASCADE, producto_id, producto_nombre snapshot, cantidad, precio_unitario, subtotal)
- `v_pagos_venta` (id, venta_id CASCADE, monto, fecha, metodo efectivo/transferencia/qr/otro, notas, usuario_id, created_at)

RPCs atómicas (SECURITY DEFINER, EXECUTE solo service_role):
- `v_crear_venta(p_cliente_nombre, p_cliente_ci, p_cliente_telefono, p_notas, p_items JSONB, p_usuario_id)` → lock `FOR UPDATE`, valida stock, inserta venta+items, descuenta stock, genera correlativo.
- `v_anular_venta(p_venta_id, p_motivo, p_usuario_id)` → restaura stock, marca anulada.

Inventario en tiempo real verificado end-to-end (stock 10 → venta 2 → 8 → anular → 10).

### Backend
- `routes/ventas.js` (nuevo): factory `createVentasRouter({ authenticate, authorize })`.
- `server.js`: +4 líneas (require + `app.use('/api/ventas', createVentasRouter({ authenticate, authorize }))` tras `generalLimiter`). Backup: `server.js.pre-ventas-20261216-191810.bak`.
- Endpoints:
  - `GET /api/ventas/ping`
  - `GET/POST /api/ventas/productos`, `PUT/DELETE /api/ventas/productos/:id` (POST/PUT/DELETE solo SUPER_USUARIO; DELETE = soft-delete activo=false)
  - `GET /api/ventas/ventas`, `GET /api/ventas/ventas/:id`, `POST /api/ventas/ventas` (usa RPC), `POST /api/ventas/ventas/:id/anular` (RPC)
  - `POST /api/ventas/ventas/:id/pagos` (valida saldo, auto-pasa a pagada)
  - `GET /api/ventas/reportes/resumen`
- `create-vendedor.js` (nuevo, sibling de create-superuser.js): crea usuario Auth + profile `role = VENTAS`.

### Frontend
- `public/ventas.html` (nuevo): POS con 4 pestañas (Punto de Venta, Historial, Inventario, Reportes). CDN jsPDF+autoTable+QRCode+supabase-js.
- `public/css/ventas.css` (nuevo): estilos propios (no toca styles.css).
- `public/js/ventas.js` (nuevo): bootstrap auth/rol, catálogo filtrable por categoría/búsqueda, carrito con validación de stock, confirmar venta vía RPC, PDF comprobante A5 con logo, historial, pagos parciales, anulación, inventario CRUD (SUPER), reportes.
- `public/login.html`: redirect por rol (VENTAS → /ventas.html, resto → /). Backup: `public/login.html.pre-ventas-20261216-192407.bak`.
- `public/js/app.js`: 2 guards `if (getUserRole() === 'VENTAS') location.replace('/ventas.html')` + botón dinámico `Ventas` solo para SUPER_USUARIO (junto a Catálogo). Backups: `app.js.pre-ventas-20261216-193327.bak`, `app.js.pre-botones-*.bak`.
- `public/ventas.html` + `ventas.js`: botón `Cobranzas` visible solo para SUPER_USUARIO.

### Commits en origin/main
- `f5b266f` feat(ventas): fase 1-5 - tablas/RPC + router ping + create-vendedor + ventas.html/js + login redirect + app.js guard
- `61eae98` feat(ventas): POS completo para moto-repuestos (productos, ventas, pagos, anulacion, reportes, PDF)
- `7047e2f` feat(ventas): boton Ventas en cobranzas para SUPER_USUARIO + boton Cobranzas en ventas

### Lo que NO se tocó (garantía)
- `public/index.html`, `public/css/styles.css`, `db.js`, `create-superuser.js`: 0 bytes modificados.
- Rutas existentes de cobranzas en `server.js`: intactas.
- 5 PDFs de cobranzas: intactos.
- Backups `.bak` NO movidos a `_backups/` todavía (regla TRASPASO: ≥ 1 día de uso real).

### Pendientes / Seguridad
- 🔴 Cambiar password de `vendedor.prueba@tu-dominio.com` (quedó expuesta `Prueba123!` en pruebas) o borrar cuenta y crear vendedores reales con `node create-vendedor.js`.
- P4: QR en PDF de venta (qrcodejs ya cargado en ventas.html, falta implementar en ventasPDFVenta).
- P4: Ajuste manual de stock con motivo (hoy solo mueve por ventas/anulaciones).
- P4: Mover `.bak` de ventas a `_backups/` tras ≥ 1 día de estabilidad.
- P4: Logo embebido base64 en PDF de venta (hoy usa cargarLogoPDF con /logoidn.png).
## Actualización 2026-12-19 — FIX BUG "CUOTAS PAGADAS" (9/10 → 8/10) ✅

### Bug confirmado
- `actualizarResumenCliente()` L8: `const pagosRealizados = historialCompleto.length;`
- Contaba CUOTA INICIAL como si fuera una cuota del crédito
- Víctor: mostraba "9/10" (debería ser "8/10")
- Carmen: mostraba "6/9" (debería ser "5/9")

### Evidencia matemática
- Contrato Víctor: Precio Crédito 3550.095 = 300 inicial + 3250.095 en 10 cuotas de 325
- 10 cuotas del crédito (cláusula TERCERA) + inicial aparte
- 9 pagos registrados = 1 inicial + 8 numeradas (N° 1-8)
- Saldo 650.10 = 2 cuotas × 325 → faltan N° 9 y N° 10
- "9/10" implicaba 1 cuota faltante pero saldo decía 2 → contradicción

### Fix aplicado
- Archivo: public/js/app.js
- Backup: public/js/app.js.pre-fix-cuotas-2026-12-19T13-40-47.bak
- Cambio único en L8 de actualizarResumenCliente:
  * ANTES: `const pagosRealizados = historialCompleto.length;`
  * DESPUÉS: `const pagosRealizados = historialCompleto.filter(h => { const estado = (h.estadoCuota || '').trim().toUpperCase(); return estado && estado !== 'CUOTA INICIAL'; }).length;`

### Verificación post-fix
- node -c: OK
- pagosRealizados excluye CUOTA INICIAL ✅
- totalCuotas sin cambio ✅
- Display sin cambio (sigue usando `${pagosRealizados}/${totalCuotas}`) ✅
- proximaCuota sin cambio (obtenerProximaCuota usa historialCompleto) ✅
- obtenerProximaCuota(): función independiente, no depende de pagosRealizados ✅
- fechaInicio: datosClienteActual.fechaInicio = 20 mayo 2026 (contrato)

### Impacto esperado (Víctor)
- CUOTAS PAGADAS: "9/10" → "8/10" ✅
- Total Pagado: 2900 (sin cambio)
- Saldo Pendiente: 650.10 (sin cambio)
- Próxima Cuota: CUOTA N° 9 (sin cambio)
- Estado: ✅ Al día (sin cambio — cuotasEsperadas=8, pagosRealizados=8, 8>=8)
- Barra de progreso: 90% → 80% (más real)
- PDF del Comprobante: lee del DOM → se actualiza automático

### Edge cases (transparencia)
- Cliente que solo pagó inicial: antes "1/10" → ahora "0/10" + badge "🔍 Sin pagos" (más correcto)
- Cliente adelantado: sin impacto
- Cliente atrasado: sin impacto (más preciso)

### Prueba funcional (pendiente)
- Local: verificar Víctor dice "8/10" + PDF dice "8/10"
- Producción: verificar post-deploy

### Pendientes
- Prueba funcional en local
- Commit + push + deploy
- Verificación en producción
- Fix WhatsApp (link al /verificar) — pendiente

## Actualización 2026-12-19 — M-01 y M-02 corregidos y publicados (`f9971a6`)

### M-01 — Controles de Ventas que no hacían nada
- Causa: `public/ventas.html` llamaba por `onclick`/`oninput` a `window.ventasCargarHistorial`, `ventasCargarInventario` y `ventasCargarReportes`, funciones que no existían en `public/js/ventas.js`.
- Arreglo: se quitaron los handlers inline de los tres controles; quedaron con `id="btnFiltrarHistorial"`, `id="invSearch"` y `id="btnActualizarReportes"`. `initControlesVentas()` en `public/js/ventas.js` los conecta con `addEventListener` a las funciones reales `cargarHistorial`, `cargarInventario` y `cargarReportes`.
- Pruebas: `tests/m01-ventas-ui.test.cjs` (2). Antes fallaban (funciones inexistentes y botón sin listener); ahora pasan y verifican las llamadas a la API con sus filtros.

### M-02 — Anulación devolvía 500 por `role` inexistente
- Causa: `routes/ventas.js:440` usaba `role` en vez de `req.user.role`.
- Arreglo: una línea, `if (req.user.role === 'USUARIO')`. No cambian las reglas de anulación.
- Pruebas: `tests/m02-anulaciones.test.cjs` (8), router real y Supabase simulado. Antes 4 fallaban con 500 (USUARIO, VENTAS fuera de ventana, venta pagada y venta ya anulada); ahora todas pasan: 403 con mensaje y sin RPC; permitidos 200; otro vendedor 403; venta inexistente 404.

### Verificación y publicación
- `npm test` (nuevo script en `package.json`) → 10/10.
- `node --check` de los 5 archivos activos → OK.
- `node correcciones/C-01/pruebas-router.cjs` → 7/7.
- Sin cambios en Supabase ni en datos reales.
- Publicado: commit `f9971a6` en `main`; `git push origin main` completó sin errores.
- Producción: `https://sistema-cobranzas-gy7v.onrender.com/ventas.html` y `/js/ventas.js` respondieron HTTP 200. El HTML contiene `btnFiltrarHistorial` y `btnActualizarReportes` y ya no tiene `window.ventasCargarHistorial()`; el JS contiene `initControlesVentas`. Verificado por HTTP, sin sesión.
- Pendiente: prueba funcional autenticada en navegador (los tres controles y una anulación permitida/denegada). No se hicieron escrituras en Supabase.
- Nota: `correcciones/C-01/verificar.ps1` fija el hash de `routes/ventas.js` de C-01; con M-02 ese hash cambia y el script ya no sirve tal cual. Sus pruebas de router siguen pasando.
- Nota: el fix de cuotas ya está en el commit `5be930d` en `origin/main`; sigue pendiente su prueba funcional en producción.

## Actualización 2026-12-19 — C-02: XSS de salidas HTML + CSP estricta (publicado en `7583dcb`)

### Qué se corrigió
- `server.js` `/verificar/:id`: helper `escapeHtml()` sobre `num_recibo`, `cliente`, `ci`, `cuota`, `estado_cuota` y la fecha. La ruta pública ya no interpola datos crudos en el HTML.
- `public/js/app.js`: helper `escapeHtml()` y todas las interpolaciones dinámicas de `innerHTML` (historial, extracto, reporte general, deudores, aportes, catálogo y proforma) pasan por él.
- `public/js/app.js`: los botones de historial (PDF, WhatsApp, eliminar) y catálogo (editar, eliminar) ya no incrustan datos en `onclick`; usan `data-*` y listeners delegados.
- `public/js/ventas.js`: todas las plantillas dejaron de usar `onclick`/`onchange` inline; usan `data-ventas-accion` / `data-ventas-cambio` y un listener delegado `initAccionesVentas()`. Se mantiene el escape de estado/stock.
- `server.js`: se exportó `app` y `listen` quedó bajo `require.main === module` para poder probar las rutas HTTP sin tocar el puerto de producción.
- `public/index.html`: 33 botones `onclick` pasaron a `data-control` y se atienden en `public/js/controles-cobranzas.js`; los `oninput`/`onchange`/`onfocus`/`onkeypress`/`onkeyup` especiales se conectaron con listeners por id. `public/ventas.html` quedó sin handlers inline.
- `public/login.html`: el script inline pasó a `public/js/login.js`; el `onerror` de la imagen se conectó como listener. No quedan scripts inline en las vistas.
- `server.js`: CSP estricta con Helmet (`useDefaults:false`): `script-src` solo self + cdnjs + jsdelivr, sin `'unsafe-inline'` ni `'unsafe-eval'`; `script-src-attr 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`; `connect-src` incluye la URL https/wss de Supabase; `style-src` conserva `'unsafe-inline'` por los estilos inline existentes.

### Pruebas
- `tests/c02-verificacion.test.cjs` (1): levanta el `app` real con Supabase simulado y comprueba que `/verificar/:id` devuelve el payload `<img src=x onerror=...>` como texto escapado. Antes falló (payload crudo); ahora pasa.
- `tests/c02-app-ui.test.cjs` (7): ejecuta `public/js/app.js` real en un DOM simulado y verifica historial, extracto, reporte, deudores, aportes, catálogo y proforma, más la delegación de botones. Antes fallaron las 6 pruebas de render; ahora pasan las 7.
- `tests/c02-csp-estatico.test.cjs` (3): las vistas no tienen handlers ni `<script>` inline, los JS no generan atributos `on*`, todos los `data-control` tienen función y los ids especiales existen. La prueba de `/verificar` valida también la cabecera CSP (`script-src` sin unsafe-inline/eval y `script-src-attr 'none'`).
- `npm test` → 21/21. `node --check` de los archivos activos → OK. Las pruebas npm no usan red ni tocan Supabase real.
- Navegador: Chrome headless con el servidor local y la CSP nueva cargó jsPDF + autoTable, html2canvas, QR y Supabase en una página temporal servida por la app; generó PDF/canvas/QR sin violaciones CSP. `/login`, `/` y `/ventas.html` redirigieron al login sin errores JS ni violaciones. La página temporal se borró.

### Publicación y verificación en producción
- Publicado: commit `7583dcb` en `main`; `git push origin main` completó sin errores.
- Producción: `/login`, `/` y `/ventas.html` respondieron HTTP 200 sin handlers inline; `/js/login.js`, `/js/controles-cobranzas.js`, `/js/ventas.js` y `/js/app.js` respondieron 200 con el código nuevo. La cabecera `Content-Security-Policy` está presente: `script-src` sin `'unsafe-inline'` ni `'unsafe-eval'` y `script-src-attr 'none'`; `/verificar/000000000` respondió 404 con CSP. Verificado sin sesión.
- Pendiente: prueba funcional autenticada en navegador (clic real en los controles de Cobranzas, Ventas y PDFs). La validación de fondo de `/guardar-recibo` sigue correspondiendo a M-03.

## Actualización 2026-12-19 — A-01: verificación pública firmada con constancia completa (publicada en `a59f3b1`)

### Qué se cambió
- `lib/verificacion.js`: firma HMAC-SHA256 del id del recibo. La clave se deriva de `VERIFICACION_SECRET` o, si no existe, de `SUPABASE_SERVICE_ROLE_KEY`. `rutaVerificacionRecibo(id)` genera `/verificar/<id>?firma=<hex>`; la comparación usa `timingSafeEqual`.
- `server.js`: `/historial/:ci` y `/todas-cobranzas` agregan `verificacion_path` firmado por recibo (en `mapearCobranza`). El QR del PDF de recibo en `public/js/app.js` usa `item.verificacion_path` y `window.location.origin`, ya no el número de recibo.
- `/verificar/:id`: valida formato del id y firma **antes** de consultar. Sin firma, firma alterada o link viejo → 404 genérico. Con firma válida consulta `id, num_recibo, cliente, ci, cuota, estado_cuota, fecha` y muestra la **misma constancia completa que antes** (Recibo N°, Cliente, C.I., Monto, Estado/cuota, Fecha/hora). Cabecera `Cache-Control: no-store`.
- Decisión del propietario (2026-12-19): la primera versión local enmascaraba recibo y monto, pero los clientes no la entendían (capturas aportadas). Se restauró la constancia completa **solo detrás del enlace firmado**; los enlaces sin firma siguen dando 404.
- Limitador de intentos por IP en `/verificar`: 60 por 15 minutos por defecto; configurable con `VERIFICACION_MAX_INTENTOS`.
- Se ajustó `tests/c02-verificacion.test.cjs` para pedir un enlace firmado (y comprobar el escape de los campos completos) y se agregó `tests/a01-verificacion.test.cjs` (8 pruebas): HMAC, 404 sin firma/sin consulta, constancia completa con firma válida, firma alterada/ajena, id inexistente, 429, `verificacion_path` en `/historial` y uso del path en el QR. `npm test` → 29/29.

### Compatibilidad y secreto
- Los QR impresos antes de este cambio (URL `/verificar/<num_recibo>` sin firma) ya no muestran datos; hay que regenerar el comprobante. El QR del comprobante de retiro no forma parte de A-01 y no se tocó.
- El enlace firmado funciona como credencial: quien lo tiene ve la constancia completa (nombre, CI, monto, estado y fecha). No publicarlo; si se filtra, rotar `VERIFICACION_SECRET` invalida todos los QR firmados.
- Si se rota `SUPABASE_SERVICE_ROLE_KEY` sin definir `VERIFICACION_SECRET`, cambia la clave derivada y los QR firmados anteriores dejan de validar. Antes de la rotación de C-03 conviene definir `VERIFICACION_SECRET` fijo en Render y en `.env` local.

### Publicación
- Publicado en `a59f3b1` (junto con las correcciones de créditos). Verificado por HTTP: un enlace sin firma devuelve 404 y uno firmado devuelve 200 con la constancia actualizada.
- El QR del retiro no se verificó; queda fuera de A-01.

## Actualización 2026-12-19 — auditoría de datos, corrección y publicación

### Contexto de la auditoría
- Se revisó una exportación local de solo lectura de Supabase (153 filas: 15 productos, 94 cobranzas, 4 aportes, 5 retiros y tablas de Ventas). El archivo contiene datos personales reales: **no se agregó a Git y no se copiaron sus registros a este documento**.
- Hallazgos confirmados en los datos: el “Capital Abonado disponible” da **−2,868.80 Bs**; la “ganancia disponible” de **766.14 Bs** usa utilidad esperada aún no cobrada; ocho créditos tienen planes que no coinciden con su monto total; las cuotas iniciales cobradas no se guardaban en `productos.cuota_inicial`; y las fechas de retiro muestran el desfase UTC/La Paz de A-03.
- La revisión inicial fue de solo lectura. Después, con autorización expresa del propietario, se aplicó la corrección acotada que se detalla más abajo. No se modificaron saldos, montos de cuotas, orígenes, fechas ni cuentas de clientes.

### Cambios de código publicados en `a59f3b1`
- `lib/creditos.js`: `validarPlanCredito` rechaza planes imposibles (cuotas no positivas, cuota inicial negativa o igual al total, o cuotas que superan el saldo). Permite que la **última cuota absorba el redondeo**. `capitalRequerido` calcula el respaldo completo cuando cambia el origen y solo el aumento cuando el origen se mantiene.
- `server.js`: `/agregar-cliente` guarda `cuota_inicial` y valida el plan; `mapearProducto` devuelve `cuotaInicial`; `/actualizar-cliente` acepta y persiste cuota inicial, número de cuotas, monto de cuota y fechas. La comprobación de A-02 usa `capitalRequerido`.
- `public/js/app.js`: el alta y la edición envían la cuota inicial y todo el plan; la próxima cuota se calcula por el **primer número faltante** (acepta `CUOTA N°1` sin espacio); el estado “Pagado” exige saldo cero; si ya no hay saldo no se sugiere otra cuota y se bloquea el registro desde la interfaz; con todas las cuotas pagadas pero saldo pendiente se muestra “⚠️ Saldo pendiente”.
- `public/index.html`: nuevo campo obligatorio `nc_cuota_inicial` (valor inicial 0).
- Pruebas nuevas: `tests/creditos-reglas.test.cjs` (10) y `tests/creditos-ui.test.cjs` (7). Usan Supabase simulado o DOM simulado; ninguna usa red. `npm test` → **46/46**.
- `node --check` de `server.js`, `lib/creditos.js`, `public/js/app.js`, `tests/creditos-reglas.test.cjs` y `tests/creditos-ui.test.cjs` → OK.

### Publicación y verificación en producción
- Commit `a59f3b1` creado en `main` y enviado a `origin/main` el 2026-12-19. Antes de publicar se guardó el parche en el respaldo privado; la suite estaba 46/46 y `git diff --check` pasó.
- Por HTTP, `/js/app.js` ya contiene la nueva lógica de próxima cuota, saldo y QR firmado; `/index.html` contiene `nc_cuota_inicial`. Un enlace `/verificar/<id>` sin firma devuelve 404; el mismo id con firma válida devuelve 200 y muestra `PAGO AL CONTADO` en el recibo reclasificado. La cabecera CSP mantiene `script-src-attr 'none'`.
- Pendiente: prueba funcional autenticada en navegador (formulario de cliente, edición, resumen y cobro). El despliegue se verificó por HTTP y con pruebas simuladas, no con una sesión real.

### Corrección de datos aplicada en producción (autorizada)
- El propietario confirmó que las dos ventas ya cobradas al 100% (una ya inactiva y la otra todavía activa) son **ventas al contado sin contrato**. También confirmó, después de revisar, que **no hay ningún crédito otorgado sin cuota inicial**, y que no tiene los valores contractuales de los planes que no cuadran.
- En una transacción se completó `productos.cuota_inicial` de los **13 créditos activos** con el único recibo `CUOTA INICIAL` cobrado a cada uno: cuatro de Bs 300, seis de Bs 350, uno de Bs 400, uno de Bs 372 y uno de Bs 1,000. Total: **Bs 5,072.00**.
- La venta al contado que seguía activa se inactivó y su único recibo (000133, Bs 3,900) pasó de `CUOTA INICIAL` a `PAGO AL CONTADO`, con observación de venta al contado sin contrato. El importe no cambió. La otra venta al contado ya estaba inactiva y correcta; no se tocó.
- No se tocaron `monto_total`, `cuota_monto`, `total_cuotas`, fechas, saldos, aportes, retiros ni Ventas. La comparación completa contra el respaldo solo muestra: 13 campos `cuota_inicial`, un campo `activo` y dos campos del recibo reclasificado.
- Verificación posterior: 13 créditos activos y 2 inactivos; 13 recibos iniciales por Bs 5,072.00; 2 recibos al contado por Bs 7,800.00; 79 cuotas mensuales por Bs 28,683.00; total cobrado **Bs 41,555.00** sin cambios; saldo pendiente **Bs 20,206.94** sin cambios; ningún crédito activo con saldo cero.
- Evidencia privada (ignorada por Git): `_backup_auditoria-20261219-152013/`, con `pre-correccion.json`, `post-correccion.json`, ambos SHA-256, `cambios-aplicados.json` y `diferencias.json`. El respaldo previo se verificó antes de escribir.

### Límites y pendientes importantes
- **No se cerró A-02**: se corrigió la regla de cuánto capital se exige, pero la lectura de saldos y la actualización aún no son una transacción atómica con bloqueo. Falta llevar la edición a una RPC que valide y actualice bajo el mismo bloqueo, con migración reversible y pruebas.
- **No se corrigieron los montos ni las fechas de los planes observados**, porque el propietario no tiene todavía los valores contractuales. Tampoco se tocaron los retiros de prueba ni las ventas/pagos del POS. No conviene recalcular deudas automáticamente.
- La validación del plan permite una última cuota distinta por redondeo; por eso no rechaza todos los planes que la auditoría marcó como sospechosos. Con los datos actuales, el plan de total Bs 4,460, inicial Bs 372 y 12 cuotas de Bs 372 es imposible (última cuota −4.00) y quedará rechazado al intentar guardar una edición hasta que se confirme y corrija. Cada caso sigue requiriendo verificación con el contrato.
- El archivo CSV de la auditoría quedó en la raíz del proyecto, ignorado por Git pero **no seguro para commit**: debe borrarse o moverse a un lugar privado al terminar.
- Los cambios de código se publicaron y verificaron por HTTP, pero no se probaron todavía con una sesión autenticada en un navegador real. La corrección de datos sí se aplicó y verificó en Supabase real en la fecha indicada.

## Actualización 2026-12-19 — A-03: fechas en UTC y hora local de La Paz

### Qué se corrigió
- `lib/fechas.js` (nuevo): interpreta como UTC los timestamps de `cobranzas` que llegan sin zona, formatea fecha y hora en `America/La_Paz`, y construye rangos semirrecta de día y mes local. Un día local `D` va de `D 04:00 UTC` inclusive a `(D+1) 04:00 UTC` exclusivo. Bolivia no tiene horario de verano.
- `server.js`: `/historial`, `/todas-cobranzas` y los demás usos de `mapearCobranza` entregan `fecha` como ISO UTC con sufijo `Z`. `/verificar/:id` interpreta la fecha de la base como UTC antes de mostrarla. `/deudores` usa el mes local actual por defecto y compara `fecha >= inicio local UTC` y `fecha < inicio del día siguiente`; antes usaba el día en UTC y un límite superior inclusivo a medianoche que perdía cobros del último día. La validación de “solo del día actual” al eliminar un recibo usa el mismo helper local.
- `routes/ventas.js`: las listas y reportes con `desde`/`hasta` usan los mismos límites UTC de La Paz y `<` el día siguiente. Antes comparaban un `timestamptz` contra `T00:00:00`/`T23:59:59` sin zona.
- `public/js/app.js`: valores por defecto de fechas de reporte, deudores y retiros, hora de retiro y nombre de PDF se calculan en La Paz; el filtro del reporte compara el día local (no el UTC); “es hoy” y los meses transcurridos del resumen usan el día local; las emisiones de PDF/WhatsApp muestran la zona de La Paz.
- `public/js/ventas.js`: `fmtFecha` formatea fecha y hora en `America/La_Paz`.
- Pruebas nuevas: `tests/fechas-zona.test.cjs` (7) con utilidades puras, servidor real con Supabase simulado, filtros de Ventas y DOM simulado. `npm test` → **53/53**; `node --check` de los archivos modificados → OK. No hubo cambios de esquema ni de datos por A-03.

### Límites
- No se corrigieron fechas históricas ya guardadas (por ejemplo, retiros con `fecha` un día adelantada); el arreglo evita que se sigan generando y corrige la visualización/filtros. Las fechas de inicio/fin de créditos siguen pendientes de verificación contractual.
- La normalización supone que los `timestamp without time zone` de `cobranzas` fueron guardados en UTC, como hace el código actual. No se migró la columna a `timestamptz`.

### Publicación y verificación en producción
- Commit `84178ce` publicado en `main` el 2026-12-19. `npm test` → **53/53** antes de publicar; `git diff --check` y `node --check` → OK.
- Por HTTP, `/js/app.js` ya contiene `fechaLocalISO` y `horaLocalHHMM`; `/js/ventas.js` usa `timeZone: 'America/La_Paz'`. Ya no quedan conversiones de “hoy” con `toISOString().split('T')[0]` en `app.js`.
- Prueba con un recibo cuya `fecha` UTC cae entre las 00:00 y las 03:59: el enlace firmado de producción devuelve 200 y muestra la fecha/hora de Bolivia esperada (día anterior). Antes del despliegue se veía la hora UTC cruda.
- No se modificaron datos ni esquema en esta corrección. Pendiente: prueba autenticada en navegador de filtros de deudores, reportes y retiros; y verificación contractual de fechas históricas de inicio/fin de créditos.

## Actualización 2026-12-19 — A-02: edición de crédito con control de capital atómico

### Qué se cambió
- Se creó en Supabase la RPC `public.v_actualizar_cliente`, con `SECURITY DEFINER`, `search_path=public`, y ejecución restringida a `service_role` (revocada a `PUBLIC`, `anon` y `authenticated`). Código de la migración: `correcciones/A-02/migracion.sql`; rollback: `correcciones/A-02/reversion.sql`; explicación: `correcciones/A-02/LEEME.md`.
- La RPC valida el plan (última cuota ajustable por redondeo, sin planes negativos), toma un bloqueo global (`pg_advisory_xact_lock(837462915)`), bloquea la fila del crédito y calcula la disponibilidad desde los datos de la base. Cambiar de origen exige respaldar el **costo completo** en el origen nuevo; mantener el origen exige solo el aumento sobre el costo ya utilizado. Permite cambiar teléfono u otros datos sin bloquear un crédito que ya venía con déficit si no aumenta el uso de capital.
- `PUT /actualizar-cliente/:id` ya no calcula disponibilidad ni hace un `UPDATE` directo: completa los campos omitidos para mantener la API parcial, valida el plan como primera barrera y llama a `v_actualizar_cliente`. Un error de negocio de la RPC (código `P0001`) responde 400; “Cliente no encontrado” responde 404; los errores inesperados no exponen detalle y responden 500.
- Las pruebas de servidor simulan la RPC y verifican parámetros, rechazos y edición no financiera. `npm test` → **54/54**.

### Verificación en la base real
- Respaldo previo verificado: `_backup_auditoria-20261219-152013/pre-a02.json` (SHA-256 en `pre-a02-manifest.json`); la RPC no existía.
- Antes de aplicarla se ejecutó dentro de `BEGIN ... ROLLBACK`: compiló, cumplió metadatos/ACL, rechazó plan imposible, ambos cambios de origen sin respaldo, ambos aumentos de costo sin respaldo y fecha invertida; aceptó ambos cambios de origen con respaldo y una edición de teléfono con déficit histórico. Tras el rollback no quedaron función ni productos de prueba.
- Aplicada en una transacción el 2026-12-19. Se verificó que `productos`, `capital_aportes` y `retiros_ganancias` no cambiaron respecto del respaldo. Evidencia: `_backup_auditoria-20261219-152013/a02-aplicacion.json`.
- Prueba de bloqueo real: una conexión mantuvo el advisory lock y una segunda llamada a la RPC, con `lock_timeout=500ms`, falló con código `55P03`; no se guardaron datos.

### Límites
- A-02 queda corregido para el cambio de origen y la edición concurrente de créditos. El alta (`/agregar-cliente`) y los retiros (`/retirar-ganancia`) todavía usan su comprobación separada y no comparten este bloqueo; conviene extender el mismo patrón transaccional a esas rutas en un cambio posterior.
- La RPC conserva la definición actual de “ganancia disponible” (utilidad esperada menos reinversiones y retiros); la política contable de esa utilidad sigue pendiente. No se modificaron los datos de créditos, saldos, fechas ni retiros.
- Publicado: commit `654c5e5` en `main` y `origin/main`. La RPC fue aplicada **antes** del despliegue del servidor, por compatibilidad. Se comprobó desde el cliente Supabase del backend (PostgREST) que la función es visible y que un plan inválido devuelve error `P0001` con el mensaje controlado, sin cambiar datos. También se confirmó que las cuatro tablas del respaldo quedaron idénticas. No se hizo una edición autenticada desde producción; esa verificación funcional queda pendiente.

## Actualización 2026-12-19 — A-02 segunda parte: alta y retiros bajo el mismo bloqueo

### Qué se cambió
- `correcciones/A-02/migracion-alta-retiro.sql` agrega dos RPC con el mismo bloqueo global (`pg_advisory_xact_lock(837462915)`) que `v_actualizar_cliente`:
  - `v_crear_cliente_con_capital`: valida CI, montos, plan y fechas; calcula el capital/ganancia disponible del origen; inserta el crédito con ID generado dentro del bloqueo y devuelve la fila. La llama `POST /agregar-cliente`, que ya no hace control de saldo en JavaScript ni `INSERT` directo.
  - `v_retirar_ganancia`: recalcula la ganancia disponible bajo el bloqueo, valida el monto, genera un código único con reintento si choca y registra el retiro. El id lo genera la columna identidad de `retiros_ganancias`. Devuelve `retiro`, `saldoAntes` y `saldoDespues`, la misma forma que espera el PDF. La llama `POST /retirar-ganancia`.
- Ambas RPC son `SECURITY DEFINER`, `search_path=public`, con ejecución solo para `service_role`. El rollback está en `correcciones/A-02/reversion-alta-retiro.sql` y debe aplicarse después de revertir el servidor.
- No cambia la fórmula de ganancia esperada ni la definición contable; solo se serializa el control y la escritura.
- Las pruebas del servidor simulan las tres RPC. `npm test` → **57/57**.

### Verificación en la base real
- Respaldo previo: `_backup_auditoria-20261219-152013/pre-a02b.json` con su SHA-256; ninguna de las dos RPC existía.
- Ensayo dentro de `BEGIN ... ROLLBACK`: 10 comprobaciones (ACL/metadatos, plan imposible, alta sin capital, alta en Reinversión con y sin disponible, alta en Capital con aporte temporal, retiro permitido, retiro excedido, monto inválido y CI no numérico). El primer ensayo detectó que `retiros_ganancias.id` es identidad generada y no acepta valor manual; se corrigió la RPC para dejar que la base lo genere. El ensayo corregido pasó y el rollback no dejó funciones ni filas.
- Aplicada en una transacción. Se verificó que las tablas quedaron idénticas al respaldo. Prueba real de bloqueo: con una conexión reteniendo el advisory lock, las llamadas de alta y de retiro desde otra conexión agotaron `lock_timeout=500ms` con código `55P03`; no se guardaron datos.
- Por PostgREST con `service_role` se confirmó que ambas RPC son visibles: un plan inválido devolvió `P0001` con el mensaje de plan, y un retiro de Bs 999,999,999 devolvió `Ganancia insuficiente (disponible: 766.14, requerido: 999999999.00)`. No se insertaron filas.

### Límites
- El control de capital ya es compartido por alta, edición y retiros. `/capital/aporte` no toma el bloqueo porque solo aumenta el capital; una carrera con un retiro/alta podría provocar un rechazo transitorio, no una sobreasignación.
- La ganancia disponible sigue basada en ganancias esperadas; la política contable queda para definición del propietario/contador. Pendiente prueba autenticada de alta y retiro reales tras el despliegue.
- Publicado: commit `8103653` en `main` y `origin/main` (2026-12-19), con las RPC ya aplicadas en Supabase. `npm test` → **57/57**; `git diff --check` y `node --check` → OK. Las tres RPC quedaron visibles por PostgREST y con ejecución únicamente para `service_role`. No se hizo una prueba autenticada de alta/retiro en Render.

## Actualización 2026-12-19 — M-03: recibos con correlativo atómico y datos validados

### Qué se cambió
- Se verificó que `cobranzas` tenía 94 recibos, 0 vacíos, 0 duplicados y todos con seis dígitos (máximo `000155`). La migración agrega `NOT NULL` y `UNIQUE (num_recibo)` y crea `public.v_guardar_recibo` (solo `service_role`).
- La RPC toma bajo bloqueo el siguiente número libre, genera el id y la fecha UTC, y copia cliente, CI, dirección, equipo, marca/modelo, IMEI y teléfono desde el producto activo. Exige que el producto exista, esté activo y que el CI recibido coincida.
- `POST /guardar-recibo` valida monto positivo y estado no vacío, y llama a la RPC. Ya no lee ni confía en `num_recibo`, cliente, dirección, equipo, marca, IMEI, teléfono ni fecha del body. Un conflicto de unicidad hipotético (`23505`) responde 409; los errores de negocio `P0001` responden 400; crédito inexistente 404.
- El frontend envía `productoId`, deja de mandar el número de recibo y los campos de cliente falseables, y evita un doble envío simultáneo desde la misma pestaña con una bandera de guardado.
- Migración: `correcciones/M-03/migracion.sql`; rollback: `reversion.sql`; explicación: `LEEME.md`. Scripts de servidor actualizados; pruebas nuevas en `tests/recibos-integridad.test.cjs` (4). `npm test` → **61/61**.

### Verificación en la base real
- Respaldo previo: `_backup_auditoria-20261219-152013/pre-m03.json` (SHA-256 en `pre-m03-manifest.json`).
- Ensayo dentro de `BEGIN ... ROLLBACK`: 11 comprobaciones. Se crearon dos recibos temporales con números `000156` y `000157` consecutivos; los datos de cliente/producto salieron del producto y el CI/estado se normalizaron. Se rechazaron producto inexistente/inactivo, CI que no corresponde, monto 0/negativo, estado vacío, un número duplicado (restricción UNIQUE) y un número nulo (NOT NULL). El rollback eliminó la RPC, la restricción y los datos temporales.
- Migración aplicada y comparada contra el respaldo: las cuatro tablas quedaron idénticas. Prueba de bloqueo real: mientras otra conexión retenía el advisory lock de recibos, la segunda recibió código `55P03`; no se insertó nada.
- Por PostgREST con `service_role`, `v_guardar_recibo` existe y rechaza CI incorrecto y monto cero con `P0001`, sin insertar. `num_recibo` es `NOT NULL` y la restricción única está presente.
- **Numeración de ventas (segunda parte de M-03):** se reemplazó `v_crear_venta_con_pago` conservando su lógica de precios, stock, pago y cambio, agregando `pg_advisory_xact_lock(837462917)` justo antes del `MAX+1` que genera `v_ventas.numero_venta`. Migración y reversión en `correcciones/M-03/migracion-ventas.sql` y `reversion-ventas.sql`. Ensayo en transacción revertida: dos ventas consecutivas recibieron `V-000008` y `V-000009`, total Bs 100 cada una, stock del producto de prueba de 10 a 8 y dos ítems; el rollback restauró la función original y las 7 ventas. Aplicada; las tablas de Ventas quedaron idénticas al respaldo y la prueba de bloqueo real entre dos conexiones devolvió `55P03` sin guardar datos.

### Límites
- M-03 cubre la numeración, unicidad y validación básica de recibos de Cobranzas, y la numeración atómica de `v_ventas.numero_venta`. La venta concurrente de productos con bloqueos en distinto orden puede seguir teniendo deadlocks normales de PostgreSQL; no hay reintento automático.
- La RPC no impide registrar dos pagos distintos para la misma cuota con números de recibo diferentes; falta ligar cada recibo a un calendario explícito de cuotas. Tampoco valida que un pago exceda el saldo, no modifica recibos históricos y no verifica el monto en letras.
- Publicado: `5a76e0c` (recibos, servidor/frontend y pruebas; migración `correcciones/M-03/migracion.sql`) y `95b4f1a` (migración/reversión de numeración de ventas y evidencia). `npm test` → **61/61**. Verificado por HTTP que `/js/app.js` de producción ya envía `productoId` y no el número/datos de cliente; `v_guardar_recibo` y `v_crear_venta_con_pago` responden por PostgREST y rechazan entradas inválidas con `P0001`. Pendiente la prueba autenticada de un cobro y una venta reales después del despliegue.

## Actualización 2026-12-19 — M-04 parcial: scripts de verificación

- `npm run verify` ya no llama al inexistente `_verify-sistema.ps1`: ejecuta `node --check` sobre `server.js`, `db.js`, `routes/ventas.js`, `public/js/app.js`, `public/js/ventas.js` y las utilidades `lib/verificacion.js`, `lib/creditos.js`, `lib/fechas.js`, y después `npm test`.
- Se eliminó `npm run fix`, que apuntaba al inexistente `_fix-sistema.ps1` y no tenía una reparación automática segura. M-04 sigue parcial porque falta cobertura de todos los flujos y pruebas autenticadas; la suite actual es de 61 pruebas.
- Verificado: `npm run verify` → sintaxis OK y **61/61** pruebas. Publicado en `79f7463` (`main` y `origin/main`).

## Actualización 2026-12-21 — Ventas de Repuestos: zoom y ancho en celular

### Problema reproducido
- La vista `/ventas.html` se veía reducida y cortaba parte del encabezado en un celular. Se midió con Chrome DevTools en emulación móvil real (viewport móvil, no una ventana angosta de escritorio) usando una copia local de la vista con datos de muestra y sin sesión ni acceso a Supabase.
- Antes del arreglo: a un viewport de **360 px** el layout se estiraba a **454 px** (`innerWidth=454`, `scrollWidth=454`); a **390 px** seguía en 454 px. El culpable era `.user-info` (correo, rol y botones sin salto de línea) y los botones de salida que llegaban hasta `right=454`. El navegador móvil reduce entonces toda la página para que entre ese ancho extra: por eso se veía como un zoom raro y se cortaban Cobranzas, Salir y la última pestaña.
- Además, el `meta viewport` tenía `maximum-scale=1.0` (bloqueaba el zoom táctil) y los campos tenían 14 px (13.33 px en la cantidad); en iPhone enfocar un campo de menos de 16 px dispara zoom automático.

### Corrección aplicada
- `public/ventas.html`: viewport `width=device-width, initial-scale=1.0`, sin `maximum-scale` ni `user-scalable`.
- `public/css/ventas.css`:
  - `.user-info` permite salto de línea y el correo se puede partir; en móvil ocupa el ancho propio.
  - En ≤980 px, todos los `input`, `select`, `textarea` y la cantidad del carrito miden 16 px.
  - En ≤600 px el encabezado se apila, se reducen rellenos, el catálogo usa una columna, la cantidad mide 60 px y las pestañas se ajustan para entrar las cuatro; controles táctiles usan `touch-action: manipulation`. Se agrega `text-size-adjust: 100%`.

### Verificación
- Después: a **360 px** y **390 px**, `innerWidth = clientWidth = scrollWidth = 360/390`, sin elementos fuera del viewport en Punto de Venta, Historial, Inventario ni Reportes. Las cuatro pestañas quedan visibles en 360 px (`scrollWidth=clientWidth=360`).
- Los 14 controles medidos (búsqueda, cliente, CI, teléfono, notas, filtros, fechas, categoría y cantidad) quedaron en **16 px**. El viewport ya no tiene límites de escala.
- Capturas locales ignoradas por Git: `_backup_auditoria-20261219-152013/ventas-mobile-{360,390}-{antes,despues,final}.png`. La prueba es con Chromium móvil emulado y HTML de muestra; falta confirmación en un iPhone/Android real.
- Nueva prueba de regresión: `tests/ventas-movil.test.cjs` (3 pruebas: viewport, 16 px y encabezado/pestañas). `npm run verify` → **64/64**.
- Publicado en `80236b9` (`main` y `origin/main`). Verificado por HTTP que Render ya sirve `/ventas.html` sin `maximum-scale` y `/css/ventas.css` con las reglas móviles nuevas.

## Actualización 2026-12-21 — Cobranzas: deudores de todos los meses (criterio reemplazado por vencimientos)

> **Nota:** este criterio de saldo total fue corregido el mismo día. El propietario aclaró que solo son deudores quienes tienen **cuotas vencidas hasta hoy**; no se debe listar el saldo de cuotas futuras. Ver la sección siguiente, que prevalece.

### Problema
- `GET /deudores` no calculaba la deuda: tomaba los productos activos y excluía a quien tuviera **algún pago dentro del mes consultado** (por defecto, el mes actual). Un cliente que pagó una cuota de diciembre pero seguía debiendo no aparecía; uno que no pagó en diciembre aparecía aunque hubiera quedado al día. La interfaz también sumaba `cuotaMonto` como “Monto Adeudado”, es decir, la cuota mensual y no el saldo real.
- Lectura real de control (solo lectura): 15 productos, 13 activos y todos con saldo pendiente por **Bs 20,206.94**; 11 de esos 13 hicieron algún pago en diciembre. El criterio anterior habría mostrado solo 2 de los 13 deudores reales.

### Corrección
- `server.js` `/deudores`: ignora mes/año; lee todos los productos activos y **todas** las cobranzas históricas, agrupa los pagos por CI y calcula `saldoPendiente = redondear2(monto_total − suma de cuotas pagadas)`. Devuelve solo saldos mayores a Bs 0.009 y agrega `saldoPendiente` a cada producto mapeado. Los créditos inactivos no se listan. Se quitaron las importaciones de fechas que quedaron sin uso.
- `public/js/app.js`: `consultarDeudores` llama a `/deudores` sin parámetros; ya no exige mes/año. `mostrarDeudores` suma `saldoPendiente` (no `cuotaMonto`), agrega una columna de saldo por cliente y cambia los mensajes. `window.onload` ya no busca `deudores_mes`/`deudores_anio`.
- `public/index.html`: el modal pasa a “Clientes Deudores”, explica que incluye saldo acumulado de todos los meses, muestra saldo por fila y botón “Actualizar”.

### Verificación
- Pruebas de servidor con un cliente que pagó en diciembre y aún debe, otro con pagos en meses anteriores, uno saldado y uno inactivo: aparecen todos los activos con saldo y se excluyen saldado/inactivo. Pasar el mes/año viejo ya no cambia el resultado.
- Prueba de interfaz: consulta exactamente `/deudores` y suma `600 + 700 = 1300.00` como deuda, no las cuotas mensuales.
- `npm run verify` → **65/65** (se agregó una prueba dentro de `tests/fechas-zona.test.cjs`). No se modificaron datos en Supabase.
- Publicado en `a38fdec` (`main` y `origin/main`). Verificado por HTTP que Render sirve el modal “Clientes Deudores” con columna de saldo y sin selectores de mes; `/js/app.js` consulta `/deudores` sin parámetros. La ruta sigue protegida: sin sesión responde 401.

## Actualización 2026-12-21 — Cobranzas: deudores solo con cuotas vencidas al día de hoy

### Regla corregida
- El propietario envió un contrato de referencia (PDF local, fuera del repositorio): préstamo con cuota inicial, **cuotas mensuales pagaderas entre los días 7 y 10 de cada mes**. Solo se debe considerar deudor a quien tiene cuotas vencidas a la fecha actual; el saldo de cuotas futuras no es deuda exigible.
- Se tomó como día de vencimiento el **10 de cada mes**. La primera cuota vence el día 10 del mes de `fecha_inicio` si el crédito empezó antes o el día 10; si `fecha_inicio` es posterior al día 10, vence el día 10 del mes siguiente. Las cuotas se limitan a `total_cuotas`. No se usa `fecha_fin` porque los datos históricos no coinciden con el calendario de pagos.
- Fórmula: `deudaVencida = cuota_inicial + cuotasExigiblesAlDia × cuota_monto − totalPagado`; si es negativa queda en cero. Se listan solo créditos activos con `deudaVencida > 0.009`. `cuotasVencidas` es la cantidad estimada de cuotas atrasadas (`ceil` de la deuda vencida sobre la cuota).
- Implementado en `lib/creditos.js` (`DIA_VENCIMIENTO_CUOTA`, `cuotasExigiblesAlDia`, `calcularDeudaVencida`) y usado por `GET /deudores` con la fecha local de La Paz (`fechaLocalISO(new Date())`).
- `public/index.html` y `public/js/app.js`: el modal pasa a “Clientes con Cuotas Vencidas”; muestra columnas **Cuotas vencidas** y **Deuda vencida** y suma `deudaVencida`, no el saldo total del crédito.

### Resultado real al 2026-12-21 (solo lectura, fecha de La Paz)
- De los 13 créditos activos, **5 tienen cuotas vencidas** por un total de **Bs 1,929.00**: 1 cuota de Bs68, 1 de Bs350, 1 de Bs341, 2 de Bs670 y 1 de Bs500 (cuatro clientes con una cuota vencida cada uno y uno con dos).
- Los otros 8 créditos activos no tienen cuotas vencidas aunque conserven saldo futuro. La clienta del contrato de referencia ya pagó las 8 cuotas exigibles al 21-dic y no aparece.
- No se modificaron datos de la base. El texto extraído del PDF de referencia quedó solo en el directorio local ignorado `_backup_auditoria-20261219-152013/`; no se versionó el contrato ni datos personales.

### Excepciones de datos que hay que revisar con contratos
- Un crédito tiene registrada una cuota de **Bs271**, pero sus 7 recibos regulares son de Bs300; el sistema calcula Bs68 vencidos con la cuota guardada. El monto real puede variar al corregir el plan.
- Un crédito tiene cuota registrada de Bs350 y un recibo de Bs359; el cálculo de vencido da Bs341 usando el total pagado real.
- Un crédito tiene cuota registrada de Bs372, pero dos recibos de Bs1,000; por lo pagado, no tiene deuda vencida. Su plan también había sido señalado como inconsistente en la auditoría.
- Sin los contratos de esos casos no se deben inventar ni cambiar cuotas, fechas o importes.

### Pruebas
- `tests/creditos-reglas.test.cjs`: 2 pruebas nuevas para cuotas exigibles (días 5, 10, 21, cambio de mes, tope total) y deuda vencida con pagos parciales/adelantados.
- `tests/deudores-vencidos.test.cjs` (nuevo, 2 pruebas): servidor con fecha fija al 21-dic-2026 (atrasado, al día, pagos adelantados, cuota futura, inactivo, fecha inválida) e interfaz que suma solo `deudaVencida`.
- `tests/fechas-zona.test.cjs` conserva las pruebas de zona horaria/filtros; se retiraron las 2 pruebas del criterio anterior de saldo total. `npm run verify` → **67/67**.
- Publicado en `ba85bbd` (`main` y `origin/main`). Por HTTP se confirmó que Render sirve el modal “Clientes con Cuotas Vencidas” con columnas de cuotas y deuda vencida; `/deudores` sin sesión sigue respondiendo 401.

## Actualización 2026-12-21 — Deudores: detalle de meses adeudados (asignación FIFO reemplazada por Mes Afectado)

> **Nota:** la asignación FIFO descrita aquí fue reemplazada el mismo día tras el reclamo del propietario: Daniela y Norberto figuraban debiendo diciembre pero sus recibos de diciembre estaban pagados. El criterio vigente está en la sección siguiente.

- El propietario pidió ver **de qué mes debe cada cliente y cuánto falta de ese mes**. Se agregó en `lib/creditos.js`:
  - `vencimientoCuota(fechaInicio, numeroCuota)`: fecha 10 del mes que corresponde a cada cuota, respetando la ventana 7-10 y el corrimiento al mes siguiente si el crédito inicia después del día 10.
  - `mesesVencidosImpagos(...)`: recorre las cuotas ya exigibles y aplica los pagos disponibles en orden (primero cuota inicial, luego cuotas más antiguas). Devuelve cada mes pendiente con número de cuota, año, mes, fecha de vencimiento y `montoPendiente` (FIFO). Si no hay pagos o hay cuotas futuras, no inventa mora en meses no vencidos.
- `GET /deudores` agrega `mesesAdeudados` a cada deudor. La interfaz reemplazó la columna “Cuotas vencidas” por **“Meses adeudados”** y muestra cada mes con su saldo pendiente, por ejemplo `Diciembre 2026: Bs. 341.00`. “Deuda vencida” sigue siendo el total por cobrar al día; el resumen suma lo mismo que los meses.
- Resultado real al 21-dic-2026 (solo lectura): 5 deudores por **Bs 1,929.00**. Cuatro deben solo diciembre (Bs68, Bs350, Bs341 y Bs500) y uno debe noviembre y diciembre (Bs335 + Bs335). La suma de los meses coincide exactamente con la deuda vencida (Bs1,929.00). No se modificaron datos.
- Pruebas: `tests/creditos-reglas.test.cjs` añade el desglose de vencimientos (mayo/diciembre, corrimiento al mes siguiente, cruce de año, FIFO con pagos parciales, pagos adelantados y futuro); `tests/deudores-vencidos.test.cjs` verifica `mesesAdeudados` en servidor y que la interfaz muestre los nombres de los meses. `npm run verify` → **68/68**.
- Publicado en `683daf8` (`main` y `origin/main`). Verificado por HTTP que Render sirve `/` con la columna “Meses adeudados” y `/js/app.js` con `mesesAdeudados` y `montoPendiente`; `/deudores` sin sesión responde 401.

## Actualización 2026-12-21 — Mes adeudado según el campo “Mes Afectado” del recibo (ajustado luego para la cuota inicial)

> **Nota:** la parte de esta sección que excluía la `CUOTA INICIAL` del calendario fue reemplazada por la sección siguiente, a pedido del propietario tras corregir internamente los recibos de Carmen Daniela y Norberto.

### Error detectado por el propietario
- Daniela aparecía debiendo diciembre (Bs500) y Norberto diciembre (Bs350), aunque ambos tienen recibos con **Mes Afectado = diciembre**. El cálculo anterior asignaba los pagos en orden FIFO (a las cuotas más antiguas) y por eso desplazaba diciembre al mes no pagado.
- Se revisó el formulario: el campo se llama **“Mes Afectado”** y se precarga con el mes en curso, pero es editable. Los recibos guardan allí el mes que cubren. Se revisaron además los contratos disponibles en `D:\AÑO 26\TABLETS\BASE DE DATOS\CONTRATOS` (solo lectura; los PDF y su texto extraído no se versionan).

### Regla corregida
- `lib/creditos.js`: `numeroMesEspanol()` normaliza el nombre del mes; `mesesVencidosImpagos()` ahora recibe `pagosRegulares` (cada uno con `mes` y `monto`) y:
  1. genera los meses vencidos del calendario del crédito;
  2. asigna cada pago regular al mes indicado en su recibo (no infiere por fecha de pago);
  3. si un mes tiene saldo a favor, lo usa para cubrir los meses descubiertos más antiguos;
  4. devuelve cada mes pendiente con su monto.
- Se excluyen del calendario los recibos `CUOTA INICIAL` y `PAGO AL CONTADO`. `GET /deudores` ahora consulta también `mes` y `estado_cuota` y envía `pagosRegulares` al helper.
- La deuda vencida total no cambia; su desglose mensual ahora coincide con los meses realmente cubiertos.

### Resultado real al 21-dic-2026 (solo lectura, sin cambios de datos)
- **0124 — Diciembre 2026: Bs68.00**
- **0128 (Norberto) — Junio 2026: Bs350.00**
- **0131 — Diciembre 2026: Bs341.00**
- **0132 — Octubre 2026: Bs335.00 + Diciembre 2026: Bs335.00**
- **0133 (Daniela) — Julio 2026: Bs500.00**
- Total: 5 deudores, **Bs1,929.00**; cada desglose suma exactamente su deuda vencida.

### Aclaraciones sobre Daniela y Norberto
- **Norberto:** su contrato es del 21-mayo-2026, 11 cuotas de Bs350 y ventana de pago días7-10; la primera cuota vence el 10 de junio. Sus recibos regulares tienen Mes Afectado julio a diciembre; no hay recibo regular con Mes Afectado junio. Por eso ahora figura **junio**, no diciembre. Si el recibo que se pagó en julio en realidad corresponde a junio, hay que corregir su campo “Mes Afectado”, no el cálculo.
- **Daniela:** no se encontró su contrato en la carpeta; se usó su ficha (inicio 14-jun y primera cuota 10-jul). Solo hay un recibo inicial con Mes Afectado julio; los recibos regulares van de agosto a diciembre. Por eso ahora figura **julio**, no diciembre. Si su contrato realmente inicia en julio o la inicial cubre ese mes, hay que corregir la fecha o el mes afectado de la ficha/recibo.

### Pruebas
- `tests/creditos-reglas.test.cjs`: desglose por Mes Afectado con casos de referencia, Daniela (julio), Norberto (junio), Candela (diciembre Bs341), Javier (octubre+diciembre), doble pago de diciembre que cubre noviembre, pago parcial y pago por adelantado.
- `tests/deudores-vencidos.test.cjs`: fixtures con `mes` y dos créditos adicionales que reproducen a Daniela y Norberto; verifican `mesesAdeudados` reales.
- `npm run verify` → **68/68**. No se modificaron datos en Supabase.
- Publicado en `3111471` (`main` y `origin/main`). El backend corregido usa ahora `mes` y `estado_cuota` de cada recibo; el modal ya mostraba `mesesAdeudados`, así que el cambio se refleja al recargar una vez que Render aplique el commit.

## Actualización 2026-12-21 — La cuota inicial cubre su Mes Afectado; Daniela y Norberto fuera de deudores

- El propietario indicó que **Carmen Daniela y Norberto ya fueron arreglados internamente y no deben salir como deudores**.
- Lectura de control en Supabase: el recibo `CUOTA INICIAL` de Norberto cambió su `mes` de “Mayo” a **“Junio”**; el de Daniela ya tenía **“Julio”**. Sus recibos regulares cubren julio-diciembre y agosto-diciembre respectivamente. Al excluir la inicial del calendario, el cálculo seguía marcando junio/julio como pendientes.
- Corrección: `GET /deudores` ahora reúne por CI los `meses` de los recibos `CUOTA INICIAL` y los pasa a `mesesVencidosImpagos` como `mesesIniciales`. El helper descarta de los pendientes cualquier mes cubierto por esa inicial. La inicial **no** se usa como sobrante monetario para otros meses.
- `deudaVencida` devuelta por la ruta ahora es la suma de los meses pendientes; si no hay meses pendientes el crédito no se lista. La interfaz no necesitó cambios.
- Resultado real al 21-dic-2026 (solo lectura): **3 deudores, Bs1,079.00**:
  - **0124 — Diciembre 2026: Bs68.00**
  - **0131 — Diciembre 2026: Bs341.00**
  - **0132 — Octubre 2026: Bs335.00 + Diciembre 2026: Bs335.00**
- **Carmen Daniela y Norberto ya no aparecen.** Sus cuotas iniciales (julio y junio respectivamente, según el Mes Afectado corregido) cubren su primer mes y los recibos regulares cubren los meses siguientes. No se excluyó por nombre ni se modificó ningún dato de la base.
- Pruebas: `tests/creditos-reglas.test.cjs` prueba que sin la inicial Daniela debería julio y Norberto junio, y que con la inicial desaparecen; también que Alejandra, con inicial en mayo, conserva diciembre por Bs68 y que otras iniciales no borran sus saldos. `tests/deudores-vencidos.test.cjs` actualiza los fixtures (inicial de Norberto en junio) y verifica que Daniela, Norberto y el crédito que solo pagó inicial no aparecen. `npm run verify` → **68/68**.
- Publicado en `3382802` (`main` y `origin/main`). Solo cambió el backend; la interfaz ya mostraba los meses. No se hizo una llamada autenticada a producción; el resultado real se verificó con la misma lógica contra Supabase en solo lectura.

## Actualización 2026-12-22 — Capital de caja: retiros y reinversión con dinero realmente cobrado

### Problema
- El propietario reportó `Capital Disponible = −2,868.80` en Reporte General y que no podía crear un cliente con costo **Bs1,130** y origen **Reinversión** porque el sistema respondía “Ganancia insuficiente (disponible: 766.14, requerido: 1130.00)”, aunque había dinero en efectivo.
- Causa: `gananciaDisponible` se calculaba con la ganancia **esperada** de todos los créditos (suma de `productos.ganancia` − reinversiones − retiros), no con los pagos cobrados. `capitalDisponible` restaba los aportes sin considerar que compras de Capital Abonado superaban a los aportes, por lo que quedaba negativo.

### Regla implementada
- Nueva función `public.v_resumen_fondos()` (solo `service_role`):
  - `usadoAbonado`: suma de `capital_utilizado` con origen Capital Abonado.
  - `usadoReinversion`: suma de `capital_utilizado` con origen Reinversion.
  - `deficitAbonado = max(0, usadoAbonado − aportes)`.
  - `capitalDisponible = max(0, aportes − usadoAbonado)`; nunca negativo.
  - `totalReinvertido = usadoReinversion + deficitAbonado`.
  - `cobradoTotal = suma de cobranzas.cuota`; `totalRetirado = suma de retiros_ganancias.monto`.
  - `gananciaDisponible = max(0, cobradoTotal − totalReinvertido − totalRetirado)`, el dinero realmente disponible para volver a prestar o retirar.
  - `gananciaTotal` sigue siendo la suma de ganancias esperadas y se muestra como **Ganancia Total Esperada**.
- Las RPC `v_crear_cliente_con_capital`, `v_actualizar_cliente` y `v_retirar_ganancia` fueron reemplazadas para usar estos fondos manteniendo el mismo bloqueo `837462915`. Capital Abonado usa `capitalDisponible`; Reinversión y retiros usan `gananciaDisponible`.
- `GET /resumen-financiero` ahora lee directamente `v_resumen_fondos()`. En la interfaz se cambió “Ganancia Total Generada” por “Ganancia Total Esperada” y “Ganancia Disponible para Reinversión” por “Dinero Disponible para Reinversión”; la opción de Reinversión dice “Dinero cobrado disponible”.
- Migración y rollback: `correcciones/capital-caja/migracion.sql` y `reversion.sql`; explicación en `LEEME.md`.

### Valores reales (solo lectura; migración aplicada UTC 2026-12-22T07:55:07Z)

| Concepto | Valor |
|---|---:|
| Capital total aportado | 30,477.00 |
| Usado de Capital Abonado | 33,345.80 |
| Déficit de aportes cubierto con cobros | 2,868.80 |
| Capital Disponible | **0.00** |
| Usado de Reinversión | 13,800.00 |
| Total Reinvertido | **16,668.80** |
| Total cobrado en recibos | 41,555.00 |
| Total retirado | 50.00 |
| Dinero disponible para Reinversión | **24,836.20** |
| Ganancia total esperada (informativa) | 14,616.14 |

### Verificación
- Ensayo en `BEGIN ... ROLLBACK`: resumen real, ACL, Capital Abonado rechazado con disponible 0, alta de prueba con costo **1,130** y origen Reinversión **permitida**, disponible rebajado a **23,706.20**, Total Reinvertido a **17,798.80**, retiro excedido rechazado con el disponible nuevo y edición no financiera permitida. El rollback dejó 15 productos, 94 cobranzas, 4 aportes, 5 retiros y las funciones anteriores.
- Migración aplicada; productos, cobranzas, aportes y retiros comparados contra `pre-caja.json`: idénticos. No se creó ningún cliente real.
- PostgREST: `v_resumen_fondos()` devuelve los valores nuevos; retiro de Bs999,999 → `P0001` “Ganancia insuficiente (disponible: 24836.20, requerido: 999999.00)”; alta con Capital Abonado → `P0001` “Capital insuficiente (disponible: 0.00, requerido: 100.00)”. No insertó datos.
- Pruebas: se actualizaron las simulaciones de las tres RPC a la regla de caja; `tests/creditos-reglas.test.cjs` tiene 3 pruebas nuevas (resumen no negativo, Alta con Reinversión usando cobros, Capital Abonado sigue bloqueado). `npm run verify` → **71/71**.
- Los retiros de prueba registrados (5 × Bs10) siguen restando Bs50 del disponible; no se eliminaron ni reclasificaron.
- Publicado en `b68add3` (`main` y `origin/main`). Render ya sirve las etiquetas nuevas y `/resumen-financiero` sin sesión responde 401. No se hizo una prueba autenticada del reporte en producción; la lectura por PostgREST y la prueba de las RPC sí se hicieron contra la base real.

## Actualización 2026-12-22 — WhatsApp con mensaje corto y enlace firmado del comprobante

- El botón de WhatsApp descargaba el PDF, esperaba 2 segundos y abría un texto largo que pedía “adjunte el archivo PDF”. Ahora **no descarga el PDF ni pide adjuntos**: abre WhatsApp inmediatamente con un mensaje corto y el enlace firmado del recibo. El botón **PDF** sigue independiente y sin cambios.
- Mensaje nuevo: saludo al cliente, monto pagado y una frase “Consulta su comprobante aquí:” seguida del enlace; cierra con “Constancia digital de pago.” Ya no enumera recibo, mes, estado ni fecha, porque esos datos están en la página de verificación.
- **Enlace corto:** `rutaVerificacionRecibo(id)` ahora devuelve `/r/<id-base36>.<firma>`, donde la firma es un HMAC-SHA256 truncado a 128 bits codificado en base64url. Antes devolvía `/verificar/<id>?firma=<64hex>`. El frontend valida que la ruta sea propia y la convierte a URL absoluta con el origen actual.
- **Compatibilidad:** los QR ya impresos y los enlaces largos anteriores siguen funcionando porque `/verificar/:id?firma=...` se conserva. Ambos caminos comparten el mismo limitador de intentos y la misma constancia. Los QR nuevos usan el enlace corto porque consumen `verificacion_path`.
- **Vista previa:** la página firmada ahora incluye Open Graph/Twitter para WhatsApp: título `Pago verificado | Recibo N° …`, descripción de marca e imagen `public/og-pago-verificado.png` (PNG 1200×630, ~175 KB, sin datos personales). La imagen se sirve público sin sesión y la URL absoluta usa `PUBLIC_BASE_URL` o el dominio de producción.
- Pruebas: `tests/a01-verificacion.test.cjs` sube a 10 (firma corta, manipulación, compatibilidad del enlace largo, metadatos OG y dimensiones de la imagen). Nuevo `tests/whatsapp-recibo.test.cjs` (3): mensaje corto con enlace, sin PDF ni adjuntos; rechazo de enlaces ausentes o ajenos; teléfono sin formato y compatibilidad con ruta larga. `npm run verify` → **76/76**.
- No se modificó la base de datos, PDFs, recibos ni teléfonos.
