# Read-only readiness check. Strict checks are the default.
param([switch]$SelfSignedCommunity)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$out = "dist/v$version"
node tools/provenance.js $out
if ($LASTEXITCODE) { throw 'Rebuild from the current checkout.' }
$record = Get-Content -LiteralPath "$out/provenance.json" -Raw | ConvertFrom-Json
if ($SelfSignedCommunity) {
    if ($record.build.modified -or !$record.build.testCertificateSHA256 -or !$record.build.signer) {
        throw 'A clean checkout and a verified temporary signature are required.'
    }
    powershell.exe -NoProfile -NonInteractive -File tools/verify-local.ps1 -Exe "$out/ARK-Update-Assistant.exe" -PublicCert "$out/test-signer.cer"
    if ($LASTEXITCODE) { throw 'Signature verification failed' }
    $cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path "$out/test-signer.cer").Path)
    if ($cert.Thumbprint -ne $record.build.signer -or $cert.NotAfter -lt (Get-Date)) {
        throw 'Signer mismatch or expired certificate'
    }
    Write-Warning 'Self-signed community build only. No publisher trust, timestamp or repository immutability asserted.'
    return
}
$issues = @()
if ($record.build.testCertificateSHA256) { $issues += 'Local test signatures cannot be released.' }
if ($record.build.modified) { $issues += 'Build came from a modified checkout.' }
$signature = Get-AuthenticodeSignature -LiteralPath "$out/ARK-Update-Assistant.exe"
if ($signature.Status -ne 'Valid' -or !$record.build.signer -or
    $signature.SignerCertificate.Thumbprint -ne $record.build.signer -or !$signature.TimeStamperCertificate) {
    $issues += 'Trusted Authenticode signature and timestamp required.'
}
$policy = gh api --method GET repos/Sylvanysc/ARK-Update-Assistant/immutable-releases
if ($LASTEXITCODE -ne 0 -or ($policy | ConvertFrom-Json).enabled -ne $true) {
    $issues += 'Repository immutable releases not confirmed.'
}
if ($issues.Count) { throw ($issues -join ' ') }
Write-Output 'Local checks passed. No release was created. Verify the hosted attestation after publishing.'
