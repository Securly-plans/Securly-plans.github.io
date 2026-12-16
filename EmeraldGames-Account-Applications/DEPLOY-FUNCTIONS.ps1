$ErrorActionPreference = 'Stop'

$project = 'securly-plans-main'
$origin = 'https://securly-plans.monroecorp.org'
$baseUrl = 'https://us-central1-securly-plans-main.cloudfunctions.net'
$healthUrl = "$baseUrl/egApplicationsHealthHttpV2"
$listUrl = "$baseUrl/egListApplicationsHttpV2"
$codebase = 'emerald-games-applications'
$functionNames = @(
  'egApplicationsHealthHttpV2',
  'egSubmitApplicationHttpV2',
  'egGetApplicationStatusHttpV2',
  'egListApplicationsHttpV2',
  'egReviewApplicationHttpV2',
  'egAutoApproveApplicationsV2'
)

$packageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $packageRoot
try {
  if (-not (Get-Command firebase -ErrorAction SilentlyContinue)) {
    throw 'Firebase CLI was not found. Install it with npm install -g firebase-tools, then run firebase login.'
  }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'Node.js/npm was not found. Install Node.js 22 and reopen PowerShell.'
  }
  if (-not (Test-Path '.\firebase.json')) {
    throw 'Package firebase.json is missing. Download the complete EmeraldGames-Account-Applications folder from the main branch.'
  }
  if (-not (Test-Path '.\functions\index.js') -or -not (Test-Path '.\functions\package.json')) {
    throw 'The functions/index.js or functions/package.json file is missing.'
  }

  $config = Get-Content '.\firebase.json' -Raw | ConvertFrom-Json
  $functionConfig = $config.functions
  if (-not $functionConfig -or $functionConfig.codebase -ne $codebase -or $functionConfig.source -ne 'functions') {
    throw "firebase.json must define source 'functions' and codebase '$codebase'."
  }
  if ($functionConfig.runtime -ne 'nodejs22') {
    throw 'The Functions runtime must be nodejs22.'
  }

  Write-Host 'Installing function dependencies...' -ForegroundColor Cyan
  & npm install --prefix '.\functions'
  if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }

  $selectors = ($functionNames | ForEach-Object { "functions:" + $codebase + ":" + $_ }) -join ','
  Write-Host "Deploying the Emerald Games Functions codebase to '$project'..." -ForegroundColor Cyan
  Write-Host "Deployment is isolated to codebase '$codebase' to avoid replacing unrelated Functions." -ForegroundColor DarkCyan
  & firebase deploy --project $project --only $selectors
  if ($LASTEXITCODE -ne 0) {
    throw 'Firebase deployment failed. Review the first Firebase CLI error above.'
  }

  Write-Host ''
  Write-Host 'Listing deployed functions...' -ForegroundColor Cyan
  & firebase functions:list --project $project
  if ($LASTEXITCODE -ne 0) {
    throw 'Could not list deployed functions. Check Firebase CLI login and project permissions.'
  }

  function Test-Preflight([string]$Url, [string]$Label) {
    Write-Host ''
    Write-Host "CORS preflight: $Label" -ForegroundColor Cyan
    $headers = & curl.exe -sS -D - -o NUL -X OPTIONS $Url -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type'
    if ($LASTEXITCODE -ne 0) { throw "Could not reach $Url." }
    $headerText = $headers -join [Environment]::NewLine
    $headerText | Write-Host
    if ($headerText -notmatch '(?im)^HTTP/\S+ 2\d\d' -or $headerText -notmatch '(?im)^Access-Control-Allow-Origin:\s*https://securly-plans\.monroecorp\.org\s*$') {
      throw "$Label did not return a successful CORS preflight with the production origin. The function may not have deployed or may not be publicly invokable."
    }
  }

  Test-Preflight $healthUrl 'health endpoint'
  Test-Preflight $listUrl 'administrator list endpoint'

  Write-Host ''
  Write-Host 'Testing health endpoint POST...' -ForegroundColor Cyan
  $healthResponse = & curl.exe -sS -i -X POST $healthUrl -H "Origin: $origin" -H 'Content-Type: text/plain;charset=UTF-8' --data-binary '{}'
  if ($LASTEXITCODE -ne 0) { throw 'Could not call the health endpoint.' }
  $healthText = $healthResponse -join [Environment]::NewLine
  $healthText | Write-Host
  if ($healthText -notmatch '(?im)^HTTP/\S+ 200' -or $healthText -notmatch '(?im)^Access-Control-Allow-Origin:\s*https://securly-plans\.monroecorp\.org\s*$' -or $healthText -notmatch '"ok"\s*:\s*true') {
    throw 'Health endpoint did not return HTTP 200, the production CORS header, and ok=true.'
  }

  Write-Host ''
  Write-Host 'Deployment and live CORS checks passed.' -ForegroundColor Green
}
finally {
  Pop-Location
}
