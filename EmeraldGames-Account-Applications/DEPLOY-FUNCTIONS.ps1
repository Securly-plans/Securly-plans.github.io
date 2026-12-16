$ErrorActionPreference = 'Stop'

$project = 'securly-plans-main'
$origin = 'https://securly-plans.monroecorp.org'
$preflightUrl = 'https://us-central1-securly-plans-main.cloudfunctions.net/egListApplicationsHttpV2'
$functions = @(
  'functions:egApplicationsHealthHttpV2',
  'functions:egSubmitApplicationHttpV2',
  'functions:egGetApplicationStatusHttpV2',
  'functions:egListApplicationsHttpV2',
  'functions:egReviewApplicationHttpV2',
  'functions:egAutoApproveApplicationsV2'
) -join ','

if (-not (Get-Command firebase -ErrorAction SilentlyContinue)) {
  throw 'Firebase CLI was not found. Install it and sign in with: firebase login'
}
if (-not (Test-Path '.\firebase.json')) {
  throw 'Run this script from the Firebase project root (the folder containing firebase.json).'
}
if (-not (Test-Path '.\functions\index.js')) {
  throw 'functions\index.js was not found. Copy/merge this package''s functions folder first.'
}

Write-Host "Deploying new, versioned Emerald Games endpoints to $project..." -ForegroundColor Cyan
& firebase deploy --project $project --only $functions
if ($LASTEXITCODE -ne 0) {
  throw 'Firebase deployment failed. Read the deployment error above; do not publish the new browser files yet.'
}

Write-Host 'Checking CORS preflight on the new admin endpoint...' -ForegroundColor Cyan
$headers = & curl.exe -sS -D - -o NUL -X OPTIONS $preflightUrl `
  -H "Origin: $origin" `
  -H 'Access-Control-Request-Method: POST' `
  -H 'Access-Control-Request-Headers: content-type'
if ($LASTEXITCODE -ne 0) {
  throw 'The preflight request could not reach the new endpoint.'
}
$headerText = $headers -join "`n"
$headerText | Write-Host
if ($headerText -notmatch '(?im)^HTTP/\S+ 2\d\d' -or $headerText -notmatch '(?im)^Access-Control-Allow-Origin:\s*https://securly-plans\.monroecorp\.org\s*$') {
  throw 'The new endpoint did not return a successful CORS preflight. Do not publish the browser files; inspect Firebase deployment and function logs.'
}

Write-Host 'Deployment and CORS preflight passed.' -ForegroundColor Green
Write-Host 'Now publish all five files from public\ to the website root, then reload the admin page.' -ForegroundColor Green
