# Downloads the pinned rtk-oss (Apache-2.0) build for Windows into binaries/, after checking
# its SHA256 against the release's checksums.txt.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$version = '1.2.1'
$base = "https://github.com/rtk-ai/rtk/releases/download/v$version"
$asset = 'rtk-oss-x86_64-pc-windows-msvc.zip'
$out = Join-Path (Split-Path $PSScriptRoot -Parent) 'binaries'

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("rtk-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    Invoke-WebRequest "$base/checksums.txt" -OutFile "$tmp\checksums.txt" -UseBasicParsing
    Invoke-WebRequest "$base/$asset" -OutFile "$tmp\$asset" -UseBasicParsing

    $line = Get-Content "$tmp\checksums.txt" | Where-Object { ($_ -split '\s+')[1] -eq $asset }
    if (-not $line) { throw "$asset is not in checksums.txt" }
    $want = ($line -split '\s+')[0]
    $got = (Get-FileHash "$tmp\$asset" -Algorithm SHA256).Hash
    if ($got -ne $want.ToUpper()) { throw "checksum mismatch for $asset" }

    Expand-Archive "$tmp\$asset" -DestinationPath "$tmp\x"
    $bin = Get-ChildItem "$tmp\x" -Recurse -Filter rtk.exe | Select-Object -First 1
    if (-not $bin) { throw "no rtk.exe inside $asset" }
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    Copy-Item $bin.FullName (Join-Path $out 'rtk.exe') -Force
    Write-Host "rtk-oss $version -> $out\rtk.exe"
}
finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
