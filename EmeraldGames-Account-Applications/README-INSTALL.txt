EMERALD GAMES ACCOUNT APPLICATIONS — CORS DIRECT-FIX PACKAGE

Repository location:
  EmeraldGames-Account-Applications/

Firebase project: securly-plans-main
Functions region: us-central1
Production origin: https://securly-plans.monroecorp.org

WHAT THIS PACKAGE DOES
- Uses versioned Firebase HTTPS v2 endpoints (onRequest), not callable functions.
- Explicitly answers OPTIONS preflight requests and sets CORS headers.
- Sends JSON as text/plain from the browser to avoid the normal JSON preflight.
- Reuses the website's existing js/firebase-config.js.
- Keeps staff authorization on the server.
- Creates approved accounts in the existing users collection with role "user".
- Retains private application status keys and seven-day automatic approval.

IMPORTANT MIGRATION NOTE
The HTTP endpoints have new names ending in HttpV2. The browser client must
call these new names. Keep old callable functions during migration; do not
rename an onCall function to onRequest using the same deployed function name.

DEPLOY BACKEND FIRST
1. Back up the Functions code currently deployed to securly-plans-main.
2. Merge functions/index.js into the Functions source directory configured by
   the project's root firebase.json. Preserve unrelated function exports.
3. Merge functions/package.json dependencies and set the runtime to Node.js 22.
4. Install dependencies in that configured Functions source directory.
5. From the Firebase project root, run:
     powershell -ExecutionPolicy Bypass -File .\EmeraldGames-Account-Applications\DEPLOY-FUNCTIONS.ps1
   The script deploys six versioned functions and verifies live OPTIONS and
   health responses. Do not publish the browser files if verification fails.

FIRESTORE
Merge firestore.rules.snippet into the existing rules; do not replace unrelated
rules. Merge firestore.indexes.json entries into the existing index file;
do not remove unrelated indexes. Then deploy the merged rules and indexes:
  firebase deploy --project securly-plans-main --only firestore:indexes,firestore:rules

PUBLISH WEBSITE
After the backend verification passes, copy the five files from public/ into
the website's document root:
  account-application.html
  application-status.html
  admin-applications.html
  account-application.js
  emerald-applications.css

Keep the existing website js/ folder and js/firebase-config.js in place.
Open:
  https://securly-plans.monroecorp.org/account-application.html
  https://securly-plans.monroecorp.org/admin-applications.html
  https://securly-plans.monroecorp.org/application-status.html

TROUBLESHOOTING
- Confirm firebase functions:list shows all six eg*HttpV2 functions in us-central1.
- A 404 means the function name or region is not deployed at the URL.
- A 403 means invocation permissions or the allowed Origin need checking.
- A 5xx means the function started but failed; inspect its Cloud Functions logs.
- A response without Access-Control-Allow-Origin means the request did not
  reach this package's HTTP wrapper.
- The admin browser request must end in /egListApplicationsHttpV2, not the
  old /listEmeraldGamesApplications endpoint.

Do not put staff IDs or passwords in the URL. The admin page uses a form and
holds entered credentials only in page memory. Rotate any staff password that
has previously been exposed in a URL or shared console output.

This repository package is source code only. It does not deploy Firebase or
publish the website automatically.
