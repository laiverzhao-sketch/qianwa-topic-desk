$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$cloudflared = Join-Path $root "data\cloudflared.exe"
$urlFile = Join-Path $root "data\public-url.txt"

function Test-TopicServer {
  try {
    $res = Invoke-WebRequest -Uri "http://127.0.0.1:3780/" -UseBasicParsing -TimeoutSec 3
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (-not (Test-TopicServer)) {
  Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $root -WindowStyle Hidden
  Start-Sleep -Seconds 1
}

if (-not (Test-Path $cloudflared)) {
  Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cloudflared
}

Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$log = Join-Path $root "data\tunnel.log"
if (Test-Path $log) { Remove-Item $log -Force }
Start-Process -FilePath $cloudflared -ArgumentList @("tunnel", "--url", "http://127.0.0.1:3780", "--protocol", "http2", "--no-autoupdate") -WorkingDirectory $root -RedirectStandardError $log -WindowStyle Hidden

$url = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $log) {
    $text = Get-Content $log -Raw -ErrorAction SilentlyContinue
    if ($text -match "https://[a-z0-9-]+\.trycloudflare\.com") {
      $url = $Matches[0]
      break
    }
  }
}

if (-not $url) {
  Write-Host "公开链接还没生成，请查看 data\tunnel.log"
  exit 1
}

Set-Content -Path $urlFile -Value $url -Encoding UTF8
Write-Host "公开网页：$url"
Write-Host "同一 WiFi 也可打开：http://10.94.238.120:3780"
