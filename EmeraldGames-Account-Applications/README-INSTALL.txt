EMERALD GAMES ACCOUNT APPLICATIONS — CORS DIRECT-FIX PACKAGE

This folder is a self-contained Firebase Functions deployment package.
You do NOT need to merge these functions into another repository's root
functions folder. This repository is a GitHub Pages website and does not have
a root firebase.json.

Firebase project: securly-plans-main
Functions region: us-central1
Functions codebase: emerald-games-applications
Runtime: Node.js 22
Production browser origin: https://securly-plans.monroecorp.org

WHAT IS INCLUDED
- firebase.json: standalone Firebase project configuration for this package.
- functions/: six isolated Firebase Functions exports.
- public/: application, status, admin pages, browser client and shared styles.
- DEPLOY-FUNCTIONS.ps1: installs dependencies, deploys only this codebase, and
  verifies the deployed endpoints.
- firestore.rules.snippet and firestore.indexes.json: merge into the existing
  Firestore configuration as described below.

WHY THE PACKAGE HAS ITS OWN CODEBASE
Firebase Functions codebases allow separate source packages/repositories to
deploy to the same Firebase project without deleting functions belonging to
other codebases. This package uses the dedicated name
"emerald-games-applications". Do not remove this codebase name or rename it
without changing the deployment script. Firebase documentation:
https://firebase.google.com/docs/functions/organize-functions

DEPLOY THE BACKEND — THIS IS REQUIRED
Pushing this folder to GitHub Pages does NOT deploy Cloud Functions. The
reported HTTP 404 means the named function does not currently exist at the
requested project/region URL.

1. Install Node.js 22 and Firebase CLI:
     npm install -g firebase-tools

2. Sign in to the Firebase account that has deployment permission:
     firebase login

3. Open PowerShell in the downloaded/cloned repository and enter this folder:
     cd .\EmeraldGames-Account-Applications

4. Run the included deployment script:
     powershell -ExecutionPolicy Bypass -File .\DEPLOY-FUNCTIONS.ps1

The script locates its own firebase.json, installs functions dependencies,
and deploys these six functions in the dedicated codebase:
  egApplicationsHealthHttpV2
  egSubmitApplicationHttpV2
  egGetApplicationStatusHttpV2
  egListApplicationsHttpV2
  egReviewApplicationHttpV2
  egAutoApproveApplicationsV2

It then checks that both the health and administrator endpoints return
successful OPTIONS responses with:
  Access-Control-Allow-Origin: https://securly-plans.monroecorp.org

It also sends a health-check POST and requires HTTP 200 with ok=true. If any
check fails, read the Firebase CLI error. Do not keep changing the frontend:
a 404 means that the function is missing, deployed to another project, or
deployed to another region.

BILLING / SCHEDULER
The seven-day automatic approval uses a scheduled Cloud Function. Firebase
may require the project to be on the Blaze plan and the Cloud Scheduler API
to be enabled for scheduled functions. If the scheduled export is the only
deployment failure, check the Firebase CLI output and enable the required
Google Cloud API/billing for this project before retrying.

FIRESTORE RULES AND INDEXES
Merge firestore.rules.snippet into the project's EXISTING Firestore rules.
Do not replace or remove unrelated rules.
Merge the entries from firestore.indexes.json into the project's existing
indexes file. Do not delete unrelated indexes.
Deploy rules/indexes from the directory where the existing Firestore
firebase.json configuration lives. This package's firebase.json intentionally
contains only the Functions configuration and will not overwrite Firestore
rules or indexes.

PUBLISH / VERIFY THE WEBSITE
The public files are committed in this folder's public/ directory. Copy these
five files to the website document root only if your website is not already
serving the updated versions:
  account-application.html
  application-status.html
  admin-applications.html
  account-application.js
  emerald-applications.css

Keep the existing website js/ folder and js/firebase-config.js in place.
The nested public/js/firebase-config.js file is a compatibility shim that
re-exports the canonical root js/firebase-config.js. Do not create a second
Firebase project configuration.

Open:
  https://securly-plans.monroecorp.org/account-application.html
  https://securly-plans.monroecorp.org/admin-applications.html
  https://securly-plans.monroecorp.org/application-status.html

The admin page does not accept staff credentials in the URL. Enter the staff
ID and password in the form. Change any staff password that was previously
exposed in a URL or screenshot.

TROUBLESHOOTING
- HTTP 404 on egApplicationsHealthHttpV2: deployment has not completed for this
  exact function name, project and region.
- HTTP 403: verify the Cloud Run invoker policy and allowed browser origin.
- HTTP 5xx: inspect the function's runtime logs.
- Missing CORS header on a 404 is expected because the request never reached
  the application handler.
- The browser must call egApplicationsHealthHttpV2 and egListApplicationsHttpV2,
  not the former callable-function names.

This package is source code. It is not deployed to Firebase merely because it
is committed to GitHub.
