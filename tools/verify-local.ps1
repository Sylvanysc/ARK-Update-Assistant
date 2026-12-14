param([Parameter(Mandatory)][string]$Exe,[Parameter(Mandatory)][string]$PublicCert)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
# For the pinned x64 PE only. Check the signed content and compare the image
# digest independently. This does not establish a trusted certificate chain.
$data=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Exe).Path)
$optional=[BitConverter]::ToInt32($data,60)+24
if ([BitConverter]::ToUInt16($data,$optional) -ne 523) {throw 'Expected a PE32+ image'}
$sum=$optional+64
$dir=$optional+144
$offset=[BitConverter]::ToInt32($data,$dir)
$size=[BitConverter]::ToInt32($data,$dir+4)
if ($offset -le $dir+8 -or $size -le 8 -or $offset+$size -ne $data.Length) {throw 'Invalid certificate table'}
$cms=[Security.Cryptography.Pkcs.SignedCms]::new()
$cms.Decode([byte[]]$data[($offset+8)..($offset+$size-1)])
$cms.CheckSignature($true)
$cert=[Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path -LiteralPath $PublicCert).Path)
if ($cms.SignerInfos.Count -ne 1 -or $cms.SignerInfos[0].Certificate.Thumbprint -ne $cert.Thumbprint) {throw 'Unexpected signer'}
$hash=[Security.Cryptography.SHA256]::Create()
try {
  [void]$hash.TransformBlock($data,0,$sum,$null,0)
  [void]$hash.TransformBlock($data,$sum+4,$dir-$sum-4,$null,0)
  [void]$hash.TransformBlock($data,$dir+8,$offset-$dir-8,$null,0)
  [void]$hash.TransformFinalBlock([byte[]]@(),0,0)
  $signed=$cms.ContentInfo.Content
  if ([BitConverter]::ToString($hash.Hash) -ne [BitConverter]::ToString($signed,$signed.Length-32)) {throw 'PE digest mismatch'}
} finally { $hash.Dispose() }
Write-Output "Verified local signature and PE SHA256. Signer $($cert.Thumbprint), expiry $($cert.NotAfter.ToString('yyyy-MM-dd')). No system trust asserted."
