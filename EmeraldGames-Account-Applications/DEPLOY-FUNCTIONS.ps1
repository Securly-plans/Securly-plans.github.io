$ErrorActionPreference = 'Stop'

$project = 'securly-plans-main'
$origin = 'https://securly-plans.monroecorp.org'
$baseUrl = 'https://us-central1-securly-plans-main.cloudfunctions.net'
$healthUrl = "$baseUrl/egApplicationsHealthHttpV2"
$listUrl = "$baseUrl/egListApplicationsHttpV2"
$functionNames = @(
  'egApplicationsHealthHttpV2',
  'egSubmitApplicationHttpV2',
  'egGetApplicationStatusHttpV2',
  'egListApplicationsHttpV2',
  'egReviewApplicationHttpV2',
  'egAutoApproveApplicationsV2'
)
$selectors = $null

if (-not (Get-Command firebase -ErrorAction SilentlyContinue)) {
  throw 'Firebase CLI was not found. Install it and sign in with: firebase login'
}
if (-not (Test-Path '.\firebase.json')) {
  throw 'Run this script from the Firebase project root (the folder containing firebase.json).'
}

$config = Get-Content '.\firebase.json' -Raw | ConvertFrom-Json
$functionConfigs = @()
if ($config.functions -is [System.Array]) {
  $functionConfigs = @($config.functions)
} elseif ($null -ne $config.functions) {
  $functionConfigs = @($config.functions)
}
if ($functionConfigs.Count -gt 1) {
  throw 'firebase.json defines multiple Functions codebases. Deploy the Emerald Games functions into the intended codebase and adjust the codebase selector in this script before continuing.'
}
$sourceConfig = if ($functionConfigs.Count -eq 1) { $functionConfigs[0] } else { $null }
$sourcePath = if ($sourceConfig -and $sourceConfig.source) { [string]$sourceConfig.source } else { 'functions' }
$codebase = if ($sourceConfig -and $sourceConfig.codebase) { [string]$sourceConfig.codebase } else { 'default' }
$runtimeOverride = if ($sourceConfig -and $sourceConfig.runtime) { [string]$sourceConfig.runtime } else { $null }
if ($runtimeOverride -and $runtimeOverride -ne 'nodejs22') {
  throw "firebase.json specifies runtime '$runtimeOverride'. Change it to nodejs22 (or remove the runtime override) before deploying this package."
}
$indexPath = Join-Path $sourcePath 'index.js'
$packagePath = Join-Path $sourcePath 'package.json'
if (-not (Test-Path $indexPath)) {
  throw "The Firebase functions source resolved to '$sourcePath', but '$indexPath' was not found. Merge the supplied functions/index.js into the source folder configured in firebase.json, then rerun this script."
}
if (-not (Test-Path $packagePath)) {
  throw "'$packagePath' is missing. Merge the supplied functions/package.json dependencies and Node.js 22 runtime into the configured Functions source."
}

if ($codebase -eq 'default') {
  $selectors = ($functionNames | ForEach-Object { "functions:$_" }) -join ','
} else {
  $selectors = ($functionNames | ForEach-Object { "functions:${codebase}:$_" }) -join ','
}

Write-Host "Deploying Emerald Games HTTP endpoints to Firebase project '$project'..." -ForegroundColor Cyan
Write-Host "Functions source: $sourcePath | codebase: $codebase" -ForegroundColor DarkCyan
& firebase deploy --project $project --only $selectors
if ($LASTEXITCODE -ne 0) {
  throw 'Firebase deployment failed. Do not publish the new browser files. Read the first deployment error above.'
}

Write-Host "`nChecking deployed function names..." -ForegroundColor Cyan
& firebase functions:list --project $project
if ($LASTEXITCODE -ne 0) {
  throw 'Could not list deployed functions. Check Firebase CLI login and project permissions.'
}

function Test-Preflight([string]$Url, [string]$Label) {
  Write-Host "`nCORS preflight: $Label" -ForegroundColor Cyan
  $headers = & curl.exe -sS -D - -o NUL -X OPTIONS $Url `
    -H "Origin: $origin" `
    -H 'Access-Control-Request-Method: POST' `
    -H 'Access-Control-Request-Headers: content-type'
  if ($LASTEXITCODE -ne 0) {
    throw "Could not reach $Url. Check deployment, region, and public invocation permissions."
  }
  $headerText = $headers -join "`n"
  $headerText | Write-Host
  if ($headerText -notmatch '(?im)^HTTP/\S+ 2\d\d' -or $headerText -notmatch '(?im)^Access-Control-Allow-Origin:\s*https://securly-plans\.monroecorp\.org\s*$') {
    throw "$Label did not return a successful CORS preflight with the production origin. Do not publish the browser files. Check the function list and Cloud Functions/Cloud Run logs."
  }
}

Test-Preflight $healthUrl 'health endpoint'
Test-Preflight $listUrl 'administrator list endpoint'

Write-Host "`nTesting the health endpoint POST response..." -ForegroundColor Cyan
$healthResponse = & curl.exe -sS -i -X POST $healthUrl `
  -H "Origin: $origin" `
  -H 'Content-Type: text/plain;charset=UTF-8' `
  --data-binary '{}'
if ($LASTEXITCODE -ne 0) {
  throw 'Could not call the health endpoint after its CORS preflight passed.'
}
$healthText = $healthResponse -join "`n"
$healthText | Write-Host
if ($healthText -notmatch '(?im)^HTTP/\S+ 200' -or $healthText -notmatch '(?im)^Access-Control-Allow-Origin:\s*https://securly-plans\.monroecorp\.org\s*$' -or $healthText -notmatch '"ok"\s*:\s*true') {
  throw 'The health endpoint did not return HTTP 200, the expected CORS header, and data.ok=true. Review the function logs before publishing the browser files.'
}

Write-Host "`nDeployment and live CORS checks passed." -ForegroundColor Green
Write-Host 'Now publish all five files from public\ to your website root. The browser client now uses text/plain JSON to avoid an OPTIONS preflight on normal requests.' -ForegroundColor Green
