param([switch]$Versioned)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$name = "ARK-Update-Assistant-v$version-win-x64.zip"
node tools/notices.js
if ($LASTEXITCODE) { throw 'Missing licenses' }
$out = 'dist'
if ($Versioned) {
  $out = Join-Path 'dist' "v$version"
  New-Item -ItemType Directory -Path $out -Force | Out-Null
  node tools/smoke.js --versioned
} else { node tools/smoke.js }
if ($LASTEXITCODE) { throw 'Portable test failed' }
$exe = Join-Path $out 'ARK-Update-Assistant.exe'
$items = @($exe, 'docs\QuickStart.txt', 'docs\QuickStart.en.txt', 'LICENSE', 'dist\THIRD-PARTY-NOTICES.txt')
Compress-Archive -LiteralPath $items -DestinationPath "$out\$name" -CompressionLevel Optimal -Force
$hash = (Get-FileHash -LiteralPath "$out\$name" -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content -LiteralPath "$out\SHA256SUMS.txt" -Encoding ascii
Get-Content "$out\SHA256SUMS.txt"
