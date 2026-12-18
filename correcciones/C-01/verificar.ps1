[CmdletBinding()]
param(
    [string]$ProjectRoot = ''
)

$ErrorActionPreference = 'Stop'
$hashNuevo = '8b7d3cf2a000580fade2c4cd4145df0e1a1ca960ed2902cf80f368e0a302b0ff'

function Write-Paso([string]$texto) {
    Write-Host ('[C-01 verificación] ' + $texto)
}

function Assert-UltimoComando([string]$mensaje) {
    if ($LASTEXITCODE -ne 0) { throw $mensaje }
}

try {
    if (-not $ProjectRoot) {
        $ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
    } else {
        $ProjectRoot = [System.IO.Path]::GetFullPath($ProjectRoot)
    }

    $archivoVentas = Join-Path $ProjectRoot 'routes\ventas.js'
    $archivoDb = Join-Path $PSScriptRoot 'db.cjs'
    $archivoPruebas = Join-Path $PSScriptRoot 'pruebas-router.cjs'

    foreach ($req in @('server.js', 'package.json', 'routes\ventas.js', 'public\js\app.js', 'public\js\ventas.js')) {
        if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot $req))) {
            throw ("Falta el archivo esperado {0} en {1}." -f $req, $ProjectRoot)
        }
    }
    if (-not (Test-Path -LiteralPath $archivoDb) -or -not (Test-Path -LiteralPath $archivoPruebas)) {
        throw 'Faltan los auxiliares de verificación de C-01.'
    }

    Write-Paso '1/5 Comprobando que routes/ventas.js es exactamente la versión C-01 revisada.'
    $hashActual = (Get-FileHash -Algorithm SHA256 -LiteralPath $archivoVentas).Hash.ToLowerInvariant()
    if ($hashActual -ne $hashNuevo) {
        throw ("routes/ventas.js no tiene la huella C-01 esperada. Hash actual: {0}. ¿Se ejecutó aplicar.ps1?" -f $hashActual)
    }
    Write-Paso '   Huella local OK.'

    # Cliente PostgreSQL aislado; no altera las dependencias declaradas ni el node_modules principal.
    $herramientasDir = Join-Path $ProjectRoot '_backups\C01-herramientas'
    $pgDir = Join-Path $herramientasDir 'node_modules\pg\package.json'
    if (-not (Test-Path -LiteralPath $pgDir)) {
        Write-Paso 'Instalando cliente PostgreSQL 8.23.1 en carpeta temporal de herramientas para verificar la base.'
        $cacheDir = Join-Path $herramientasDir 'npm-cache'
        New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
        & npm install --prefix $herramientasDir --no-save --no-package-lock --ignore-scripts --no-audit --no-fund --loglevel=error --cache $cacheDir 'pg@8.23.1'
        Assert-UltimoComando 'No se pudo instalar pg@8.23.1 para la verificación.'
    }
    $rutasNode = @((Join-Path $herramientasDir 'node_modules'))
    if ($env:NODE_PATH) { $rutasNode += $env:NODE_PATH }
    $env:NODE_PATH = $rutasNode -join ';'

    Write-Paso '2/5 Validando sintaxis JavaScript.'
    foreach ($js in @('server.js', 'db.js', 'routes\ventas.js', 'public\js\app.js', 'public\js\ventas.js', 'correcciones\C-01\db.cjs', 'correcciones\C-01\pruebas-router.cjs')) {
        $rutaJs = Join-Path $ProjectRoot $js
        if (Test-Path -LiteralPath $rutaJs) {
            & node --check $rutaJs
            Assert-UltimoComando ("node --check falló en {0}." -f $js)
        }
    }
    Write-Paso '   Sintaxis OK.'

    Write-Paso '3/5 Ejecutando pruebas del router con Supabase simulado (sin producción).'
    & node $archivoPruebas $ProjectRoot
    Assert-UltimoComando 'Fallaron las pruebas del router C-01.'
    Write-Paso '   Router OK.'

    Write-Paso '4/5 Verificando Supabase: funciones, hashes, permisos y conducta en esquema aislado.'
    & node $archivoDb 'verify' $ProjectRoot
    Assert-UltimoComando 'Falló la verificación de C-01 en Supabase.'
    Write-Paso '   Base OK.'

    Write-Paso '5/5 Comprobando que no quede la escritura separada de pago en el handler.'
    $codigo = [System.IO.File]::ReadAllText($archivoVentas, [System.Text.Encoding]::UTF8)
    if (-not $codigo.Contains("rpc('v_crear_venta_con_pago'") -or
        $codigo.Contains("rpc('v_crear_venta'") -or
        $codigo -match '(?m)^\s*pago_recibido:\s*pagoCliente\s*,') {
        throw 'El handler de routes/ventas.js no cumple la comprobación estructural final.'
    }
    Write-Paso '   Estructura OK.'

    Write-Host ''
    Write-Host 'VERIFICACIÓN C-01 COMPLETA: OK' -ForegroundColor Green
    Write-Host 'No se modificaron datos de producción: las pruebas de base corrieron dentro de transacciones revertidas.'
    Write-Host 'Siguiente paso: revisar git diff, hacer commit y push para que Render despliegue el backend nuevo.'
} catch {
    Write-Host ''
    Write-Host ('VERIFICACIÓN C-01: FALLÓ - ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
