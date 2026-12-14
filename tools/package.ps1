param([switch]$Versioned)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$name = "ARK-Update-Assistant-v$version-win-x64.zip"
$out = 'dist'
if ($Versioned) {
  $out = Join-Path 'dist' "v$version"
  New-Item -ItemType Directory -Path $out -Force | Out-Null
}
$audit = npm.cmd audit --json --registry=https://registry.npmjs.org --ignore-scripts --fetch-retries=1 --fetch-timeout=25000
if ($LASTEXITCODE -ne 0 -or ($audit | ConvertFrom-Json).metadata.vulnerabilities.total -ne 0) {
  throw 'Dependency audit failed or reported vulnerabilities. Do not package.'
}
[IO.File]::WriteAllText((Join-Path (Resolve-Path $out).Path 'audit.json'), ($audit -join [Environment]::NewLine))
node tools/notices.js
if ($LASTEXITCODE) { throw 'Missing licenses' }
if ($Versioned) { node tools/smoke.js --versioned } else { node tools/smoke.js }
if ($LASTEXITCODE) { throw 'Portable test failed' }
$exe = Join-Path $out 'ARK-Update-Assistant.exe'
$build = Get-Content -LiteralPath "$out/build.json" -Raw | ConvertFrom-Json
if ($build.testCertificateSHA256) {
  powershell.exe -NoProfile -NonInteractive -File tools/verify-local.ps1 -Exe $exe -PublicCert "$out/test-signer.cer"
  if ($LASTEXITCODE) { throw 'Local signature verification failed' }
}
$items = @($exe, 'docs\QuickStart.txt', 'docs\QuickStart.en.txt', 'LICENSE', 'dist\THIRD-PARTY-NOTICES.txt')
Compress-Archive -LiteralPath $items -DestinationPath "$out\$name" -CompressionLevel Optimal -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path "$out\$name").Path)
try {
  if ($archive.Entries.Count -ne $items.Count) { throw 'Unexpected ZIP contents' }
  foreach ($item in $items) {
    $entry = $archive.GetEntry([IO.Path]::GetFileName($item))
    if (!$entry) { throw 'Missing ZIP entry' }
    $stream = $entry.Open()
    try {
      if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne
          (Get-FileHash -LiteralPath $item -Algorithm SHA256).Hash) { throw 'ZIP verification failed' }
    } finally { $stream.Dispose() }
  }
} finally { $archive.Dispose() }
$hash = (Get-FileHash -LiteralPath "$out\$name" -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $name" | Set-Content -LiteralPath "$out\SHA256SUMS.txt" -Encoding ascii
node tools/provenance.js $out --record
if ($LASTEXITCODE) { throw 'Provenance validation failed' }
Get-Content "$out\SHA256SUMS.txt"
