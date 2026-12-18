[CmdletBinding()]
param(
    [string]$ProjectRoot = '',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$hashBase = '68ee3ef5040d7813224b327fc278328a70d3dcf36213fbf370e6aa5fbb81dd8b'
$hashNuevo = '8b7d3cf2a000580fade2c4cd4145df0e1a1ca960ed2902cf80f368e0a302b0ff'
$esSimulacion = ($env:C01_DRY_RUN -eq '1')

function Write-Paso([string]$texto) {
    Write-Host ('[C-01] ' + $texto)
}

try {
    if (-not $ProjectRoot) {
        $ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
    } else {
        $ProjectRoot = [System.IO.Path]::GetFullPath($ProjectRoot)
    }

    $archivoVentas = Join-Path $ProjectRoot 'routes\ventas.js'
    $archivoDb = Join-Path $PSScriptRoot 'db.cjs'
    $archivoParche = Join-Path $PSScriptRoot 'parche-codigo.cjs'

    foreach ($req in @('server.js', 'package.json', 'db.js', 'routes\ventas.js')) {
        if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot $req))) {
            throw ("No se encontró {0} dentro de {1}. No se hizo ningún cambio." -f $req, $ProjectRoot)
        }
    }
    if (-not (Test-Path -LiteralPath $archivoDb) -or -not (Test-Path -LiteralPath $archivoParche)) {
        throw 'Faltan los auxiliares de C-01 en la carpeta correcciones\C-01.'
    }

    $hashActual = (Get-FileHash -Algorithm SHA256 -LiteralPath $archivoVentas).Hash.ToLowerInvariant()
    if ($hashActual -eq $hashBase) {
        $requiereParche = $true
    } elseif ($hashActual -eq $hashNuevo) {
        $requiereParche = $false
    } else {
        throw ("routes/ventas.js no coincide con la versión base revisada ni con la versión C-01. Hash actual: {0}. No se tocó nada." -f $hashActual)
    }

    # Cliente PostgreSQL aislado en _backups\C01-herramientas. No toca package.json,
    # package-lock.json ni el node_modules principal de la aplicación.
    $herramientasDir = Join-Path $ProjectRoot '_backups\C01-herramientas'
    $pgDir = Join-Path $herramientasDir 'node_modules\pg\package.json'
    if (-not (Test-Path -LiteralPath $pgDir)) {
        Write-Paso 'Instalando cliente PostgreSQL 8.23.1 en carpeta temporal de herramientas.'
        $cacheDir = Join-Path $herramientasDir 'npm-cache'
        New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
        & npm install --prefix $herramientasDir --no-save --no-package-lock --ignore-scripts --no-audit --no-fund --loglevel=error --cache $cacheDir 'pg@8.23.1'
        if ($LASTEXITCODE -ne 0) { throw 'Falló la instalación temporal de pg@8.23.1. No se hizo ningún cambio en la base.' }
        if (-not (Test-Path -LiteralPath $pgDir)) { throw 'pg@8.23.1 no quedó disponible en la carpeta temporal de herramientas.' }
    }
    $rutasNode = @((Join-Path $herramientasDir 'node_modules'))
    if ($env:NODE_PATH) { $rutasNode += $env:NODE_PATH }
    $env:NODE_PATH = $rutasNode -join ';'

    & node --check $archivoDb
    if ($LASTEXITCODE -ne 0) { throw 'db.cjs no pasó la comprobación de sintaxis.' }

    $sello = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $backupDir = Join-Path $ProjectRoot ('_backups\C01-' + $sello)
    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    $stagedFile = Join-Path $backupDir 'routes-ventas.patched.js'
    $backupVentas = Join-Path $backupDir 'routes-ventas.original.js'

    if ($requiereParche) {
        Write-Paso 'Generando copia parcheada de routes/ventas.js y validándola antes de aplicarla.'
        Copy-Item -LiteralPath $archivoVentas -Destination $backupVentas -Force
        $salidaParche = & node $archivoParche $ProjectRoot $stagedFile 2>&1
        if ($LASTEXITCODE -ne 0) { throw ("El parche de código no pudo generarse: {0}" -f ($salidaParche -join ' ')) }
        $hashStaged = (Get-FileHash -Algorithm SHA256 -LiteralPath $stagedFile).Hash.ToLowerInvariant()
        if ($hashStaged -ne $hashNuevo) { throw 'La copia parcheada no coincide con la huella revisada. No se aplicó nada.' }
        & node --check $stagedFile
        if ($LASTEXITCODE -ne 0) { throw 'La copia parcheada de routes/ventas.js no pasó node --check. No se aplicó nada.' }
    } else {
        Write-Paso 'routes/ventas.js ya tiene el parche C-01. Se omite el parche local.'
    }

    Write-Host ''
    Write-Host 'Cambios que se aplicarán:'
    Write-Host '  1. Supabase: nueva RPC v_crear_venta_con_pago (precio de catálogo, pago y stock atómicos).'
    Write-Host '  2. Supabase: v_crear_venta queda como envoltorio seguro para el despliegue actual.'
    if ($requiereParche) {
        Write-Host '  3. Local: routes/ventas.js pasa a llamar la RPC nueva y deja de confiar en el precio del cliente.'
    } else {
        Write-Host '  3. Local: routes/ventas.js ya estaba actualizado.'
    }
    Write-Host ("Backup de esta ejecución: {0}" -f $backupDir)
    Write-Host ''

    if ($esSimulacion) {
        Write-Paso 'MODO SIMULACIÓN (C01_DRY_RUN=1): la base hará ROLLBACK y el proyecto de prueba sí se parchea.'
    } elseif (-not $Force) {
        $respuesta = Read-Host 'Escribe APLICAR (mayúsculas) para continuar; cualquier otra cosa cancela'
        if ($respuesta -cne 'APLICAR') {
            Write-Host 'Cancelado. No se modificó la base ni routes/ventas.js.'
            exit 2
        }
    }

    Write-Paso 'Aplicando y validando la migración SQL en una transacción.'
    & node $archivoDb 'apply' $ProjectRoot $backupDir
    if ($LASTEXITCODE -ne 0) {
        throw 'La migración SQL falló o fue rechazada. La transacción se revirtió y routes/ventas.js no se modificó.'
    }

    if ($requiereParche) {
        Write-Paso 'Instalando la copia parcheada de routes/ventas.js.'
        $tmpDestino = Join-Path (Split-Path -Parent $archivoVentas) ('.ventas.js.c01.' + [guid]::NewGuid().ToString('N') + '.tmp')
        try {
            Copy-Item -LiteralPath $stagedFile -Destination $tmpDestino -Force
            Move-Item -LiteralPath $tmpDestino -Destination $archivoVentas -Force
            $hashFinal = (Get-FileHash -Algorithm SHA256 -LiteralPath $archivoVentas).Hash.ToLowerInvariant()
            if ($hashFinal -ne $hashNuevo) { throw 'La huella de routes/ventas.js no coincide con la esperada después de instalar el parche.' }
            & node --check $archivoVentas
            if ($LASTEXITCODE -ne 0) { throw 'routes/ventas.js no pasó node --check después del parche.' }
        } catch {
            $errorLocal = $_
            if (Test-Path -LiteralPath $backupVentas) {
                Copy-Item -LiteralPath $backupVentas -Destination $archivoVentas -Force
            }
            if (Test-Path -LiteralPath $tmpDestino) { Remove-Item -LiteralPath $tmpDestino -Force -ErrorAction SilentlyContinue }
            Write-Host 'Falló la instalación local; intentando revertir la base a la versión original...' -ForegroundColor Yellow
            & node $archivoDb 'rollback' $ProjectRoot $backupDir
            if ($LASTEXITCODE -eq 0) {
                Write-Host 'La base y routes/ventas.js quedaron restaurados a la versión original.' -ForegroundColor Yellow
            } else {
                Write-Host ("No se pudo confirmar el rollback automático de la base. Backup SQL: {0}\r\nerror local: {1}" -f $backupDir, $errorLocal.Exception.Message) -ForegroundColor Red
            }
            throw
        }
    }

    Write-Host ''
    Write-Host 'C-01 aplicado y validado correctamente.' -ForegroundColor Green
    Write-Host ("Backup disponible en: {0}" -f $backupDir)
    Write-Host 'Siguiente paso: ejecutá verificar.ps1. Después, si todo pasa, revisá el diff y recién entonces hacé commit/push para que Render despliegue el código nuevo.'
} catch {
    Write-Host ''
    Write-Host ('ERROR C-01: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
