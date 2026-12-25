# SPDX-License-Identifier: GPL-3.0-or-later
# Installs HopLab for the current user on Windows, without administrator rights:
#   irm https://raw.githubusercontent.com/JonathanHuettmann/hoplab/main/install.ps1 | iex
# Run it again to update. $env:HOPLAB_VERSION = '0.2.0' picks a version. To remove HopLab, delete the folder it prints.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $repo = 'https://github.com/JonathanHuettmann/hoplab'
  $dir = if ($env:HOPLAB_HOME) { $env:HOPLAB_HOME } else { Join-Path $env:LOCALAPPDATA 'Programs\HopLab' }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'amd64' }
  $version = $env:HOPLAB_VERSION
  if (-not $version) {
    # GitHub leaves previews out of "latest": then take the newest preview
    $api = 'https://api.github.com/repos/JonathanHuettmann/hoplab/releases'
    try { $tag = (Invoke-RestMethod "$api/latest").tag_name } catch { $tag = @(Invoke-RestMethod "$api`?per_page=1" | ForEach-Object { $_ })[0].tag_name }
    if (-not $tag) { throw "HopLab: no release found at $repo" }
    $version = $tag.TrimStart('v')
  }
  $from = if ($env:HOPLAB_DOWNLOAD) { $env:HOPLAB_DOWNLOAD } else { "$repo/releases/download/v$version" }
  $file = "hoplab_${version}_windows_$arch.zip"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('hoplab-' + [Guid]::NewGuid())
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Write-Host "HopLab $version for windows/$arch"
    Invoke-WebRequest -UseBasicParsing "$from/$file" -OutFile "$tmp\$file"
    Invoke-WebRequest -UseBasicParsing "$from/checksums.txt" -OutFile "$tmp\checksums.txt"
    $want = Get-Content "$tmp\checksums.txt" | Where-Object { $_ -match "^(\w{64})\s+$([regex]::Escape($file))$" } | ForEach-Object { $Matches[1] }
    if (-not $want -or (Get-FileHash "$tmp\$file" -Algorithm SHA256).Hash -ne $want) { throw 'HopLab: the download is damaged (wrong checksum), nothing was changed' }
    Expand-Archive "$tmp\$file" "$tmp\new"
    if ((Test-Path $dir) -and -not (Test-Path "$dir\hoplab.exe")) { throw "HopLab: $dir exists and is not HopLab, set HOPLAB_HOME to another folder" }
    if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }  # fails while HopLab is running
    New-Item -ItemType Directory -Force (Split-Path $dir) | Out-Null
    Move-Item "$tmp\new" $dir
    $path = [Environment]::GetEnvironmentVariable('Path', 'User')
    if (($path -split ';') -notcontains $dir) { [Environment]::SetEnvironmentVariable('Path', (@($path, $dir) | Where-Object { $_ }) -join ';', 'User') }
    $env:Path += ";$dir"
    Write-Host "Installed: $dir"
    Write-Host 'Start it with: hoplab'
  } finally { Remove-Item -Recurse -Force $tmp }
}
