param(
  [Parameter(Mandatory)][string]$Exe,
  [Parameter(Mandatory)][string]$SignTool,
  [Parameter(Mandatory)][string]$PublicCert
)
$ErrorActionPreference='Stop'
Import-Module Microsoft.PowerShell.Security
$exePath=(Resolve-Path -LiteralPath $Exe).Path
$subject='CN=Sylvanysc ARK Update Assistant Self-Signed'
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -CertStoreLocation 'Cert:\CurrentUser\My' -KeyExportPolicy NonExportable -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -NotAfter (Get-Date).AddDays(14)
try {
  $thumb=$cert.Thumbprint
  if ($thumb -notmatch '^[0-9A-F]{40}$') { throw 'Bad certificate identifier' }
  & $SignTool sign /q /sha1 $thumb /fd SHA256 $exePath
  if ($LASTEXITCODE) { throw 'Test signature failed' }
  $sig=Get-AuthenticodeSignature -LiteralPath $exePath
  if ($sig.SignerCertificate.Thumbprint -ne $thumb -or $sig.Status -eq 'HashMismatch') { throw 'Unexpected signer or hash' }
  [IO.File]::WriteAllBytes($PublicCert,$cert.RawData)
  Write-Output $thumb
} finally {
  # Delete only the key created in this invocation. Never install a trusted root.
  $own='Cert:\CurrentUser\My\'+$cert.Thumbprint
  $item=Get-Item -LiteralPath $own
  if ($item.Subject -eq $subject -and $item.Thumbprint -eq $cert.Thumbprint) {
    Remove-Item -LiteralPath $own -DeleteKey -Force
  }
  if (Test-Path -LiteralPath $own) { throw 'Temporary certificate cleanup failed.' }
}
