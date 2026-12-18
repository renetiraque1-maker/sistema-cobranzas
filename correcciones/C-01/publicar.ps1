[CmdletBinding()]
param(
    [string]$ProjectRoot = '',
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

$archivosC01 = @(
    'routes/ventas.js',
    'correcciones/C-01/LEEME.md',
    'correcciones/C-01/aplicar.ps1',
    'correcciones/C-01/db.cjs',
    'correcciones/C-01/handler-ventas.js',
    'correcciones/C-01/migracion.sql',
    'correcciones/C-01/parche-codigo.cjs',
    'correcciones/C-01/publicar.ps1',
    'correcciones/C-01/pruebas-router.cjs',
    'correcciones/C-01/verificar.ps1'
)
$mensajeCommit = 'fix(ventas): C-01 calcula precio y pago de la venta en el servidor'

function Write-Paso([string]$texto) {
    Write-Host ('[C-01 publicar] ' + $texto)
}

try {
    if (-not $ProjectRoot) {
        $ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
    } else {
        $ProjectRoot = [System.IO.Path]::GetFullPath($ProjectRoot)
    }
    $verificador = Join-Path $PSScriptRoot 'verificar.ps1'
    if (-not (Test-Path -LiteralPath $verificador)) { throw 'No se encontró verificar.ps1.' }

    Push-Location $ProjectRoot
    try {
        $raizGitSalida = @(& git rev-parse --show-toplevel 2>$null)
        if ($LASTEXITCODE -ne 0 -or $raizGitSalida.Count -eq 0) { throw 'La carpeta del proyecto no es un repositorio Git.' }
        $raizGit = [string]$raizGitSalida[0]
        if ([System.IO.Path]::GetFullPath($raizGit).TrimEnd('\') -ne $ProjectRoot.TrimEnd('\')) {
            throw ("El repositorio Git está en {0}, no en {1}." -f $raizGit, $ProjectRoot)
        }

        $rama = (& git branch --show-current).Trim()
        if ($LASTEXITCODE -ne 0 -or $rama -ne 'main') { throw ("La rama actual es '{0}'; este script solo publica desde main." -f $rama) }
        $upstreamSalida = @(& git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>$null)
        if ($LASTEXITCODE -ne 0 -or $upstreamSalida.Count -eq 0 -or [string]$upstreamSalida[0] -ne 'origin/main') { throw 'La rama main no tiene el upstream esperado origin/main.' }
        $enStaging = @(& git diff --cached --name-only)
        if ($enStaging.Count -gt 0) { throw 'Ya hay archivos preparados en el staging. Revisalos o quitalos antes de ejecutar este script.' }

        foreach ($rel in $archivosC01) {
            if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot $rel))) { throw ("Falta el archivo {0}. No se publicó nada." -f $rel) }
        }
        $hashVentas = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $ProjectRoot 'routes\ventas.js')).Hash.ToLowerInvariant()
        if ($hashVentas -ne '8b7d3cf2a000580fade2c4cd4145df0e1a1ca960ed2902cf80f368e0a302b0ff') { throw 'routes/ventas.js no es la versión C-01 verificada.' }

        Write-Host 'Publicación C-01:'
        Write-Host '  - Se ejecutará primero la verificación completa.'
        Write-Host '  - Se prepararán SOLO routes/ventas.js y correcciones/C-01/*.'
        Write-Host '  - AGENTS.md y crear-AGENTS.ps1 NO se suben (el repositorio es público y contienen hallazgos abiertos).'
        Write-Host '  - Se hará commit en main y push a origin/main.'
        Write-Host '  - El push activa el auto-deploy configurado en Render.'
        Write-Host ''

        Write-Paso 'Ejecutando verificación previa a la publicación.'
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $verificador -ProjectRoot $ProjectRoot
        if ($LASTEXITCODE -ne 0) { throw 'La verificación previa falló. No se hizo commit ni push.' }
        Write-Paso 'Verificación previa OK.'

        if (-not $Force) {
            $respuesta = Read-Host 'Escribe PUBLICAR (mayúsculas) para hacer commit y push; cualquier otra cosa cancela'
            if ($respuesta -cne 'PUBLICAR') {
                Write-Host 'Cancelado. No se hizo commit ni push.'
                exit 2
            }
        }

        Write-Paso 'Preparando archivos exactos del cambio C-01.'
        & git add -- @archivosC01
        if ($LASTEXITCODE -ne 0) { throw 'git add falló.' }

        $staged = @(& git diff --cached --name-only | Sort-Object)
        $esperados = @($archivosC01 | Sort-Object)
        if (($staged -join "`n") -ne ($esperados -join "`n")) {
            throw ("El staging no coincide con los archivos C-01 esperados. Staging actual: {0}" -f ($staged -join ', '))
        }
        & git diff --cached --check
        if ($LASTEXITCODE -ne 0) { throw 'git diff --cached --check detectó problemas de espacios o formato. No se hizo commit.' }

        Write-Host ''
        & git diff --cached --stat
        Write-Host ''

        Write-Paso 'Haciendo commit.'
        & git commit -m $mensajeCommit
        if ($LASTEXITCODE -ne 0) { throw 'git commit falló. Los archivos pueden haber quedado preparados en staging; revisá el mensaje de Git.' }

        Write-Paso 'Haciendo push a origin/main (esto inicia el deploy de Render).'
        & git push origin main
        if ($LASTEXITCODE -ne 0) {
            throw 'git push falló. El commit local quedó creado, pero todavía no se publicó. No reintentes a ciegas: revisá la salida de Git.'
        }

        $ultimo = (& git log -1 --oneline).Trim()
        Write-Host ''
        Write-Host ('C-01 PUBLICADO: ' + $ultimo) -ForegroundColor Green
        Write-Host 'Render iniciará el despliegue automático. Cuando termine, confirmá una venta de prueba controlada en producción.'
    } finally {
        Pop-Location
    }
} catch {
    Write-Host ''
    Write-Host ('PUBLICACIÓN C-01: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
