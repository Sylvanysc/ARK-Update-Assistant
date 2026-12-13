$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$name = "ARK-Update-Assistant-v$version-win-x64.zip"
node tools/notices.js
if ($LASTEXITCODE) { throw 'Missing licenses' }
node tools/smoke.js
if ($LASTEXITCODE) { throw 'Portable test failed' }
$items = @('dist\ARK-Update-Assistant.exe', 'docs\QuickStart.txt', 'docs\QuickStart.en.txt', 'LICENSE', 'dist\THIRD-PARTY-NOTICES.txt')
Compress-Archive -LiteralPath $items -DestinationPath "dist\$name" -CompressionLevel Optimal -Force
$hash = (Get-FileHash -LiteralPath "dist\$name" -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content -LiteralPath 'dist\SHA256SUMS.txt' -Encoding ascii
Get-Content 'dist\SHA256SUMS.txt'
