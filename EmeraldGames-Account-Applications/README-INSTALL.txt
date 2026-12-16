EMERALD GAMES ACCOUNT APPLICATIONS
MIGRATION-SAFE HTTP / CORS REBUILD + ADMIN UI REDESIGN

Target Firebase project: securly-plans-main
Target Functions region: us-central1
Production website origin: https://securly-plans.monroecorp.org
Existing user collection: users
Existing staff collection: staffAccounts

IMPORTANT
---------
This revision migrates the browser-facing APIs from Firebase callable functions
(onCall) to ordinary HTTPS request functions (onRequest). Crucially, the new HTTP functions
have NEW names ending in HttpV2. The original package already used 2nd-generation
callable functions (onCall); this redesign changes their trigger type to ordinary
HTTP functions (onRequest). Firebase requires a new function name when changing
a function's trigger type, so the old names cannot simply be reused. The browser
client calls the new names, allowing the old callable endpoints to remain online
during migration without receiving traffic from this redesigned page.

CORS is configured with the Firebase Functions v2 built-in CORS middleware for
the exact production origin. That middleware handles OPTIONS preflight requests.
Do not manually add a second CORS middleware or combine this browser client with
the old callable-function backend.

This is a deployable code package, not an already-deployed service. The CORS fix
will take effect only after you deploy the revised Functions code.

PACKAGE CONTENTS
----------------
public/account-application.html
  Redesigned public account application page.

public/application-status.html
  Redesigned private application status page.

public/admin-applications.html
  Redesigned administrator review dashboard with service connection check,
  pending count, search, refresh, approval and denial actions.

public/account-application.js
  Browser client for the HTTP endpoints. It imports the existing
  ./js/firebase-config.js and reads its projectId. It does not initialize a
  second Firebase app or use the Firebase callable SDK.

public/emerald-applications.css
  Shared responsive Emerald Games styling.

functions/index.js
  Versioned v2 HTTPS endpoints using Firebase's built-in CORS middleware,
  server-side staff verification, Firestore operations, audit logging and
  seven-day auto-approval.

functions/package.json
  Cloud Functions runtime and dependencies.

firestore.rules.snippet
  Rules to merge into the existing Firestore rules.

firestore.indexes.json
  Composite indexes required by the application queries. Merge these entries
  into your existing firestore.indexes.json rather than replacing unrelated
  indexes.

INSTALLATION
------------
1. BACK UP your current functions/index.js and functions/package.json first.

2. Copy ALL FIVE files from public/ into the website's deployed root directory:
     account-application.html
     application-status.html
     admin-applications.html
     account-application.js
     emerald-applications.css
   They must be alongside your existing site pages. The JS imports
   ./js/firebase-config.js, so keep your existing js/ directory in place.

3. Confirm the existing js/firebase-config.js still has:
     projectId: "securly-plans-main"
   Do not replace firebase.js, firebase-config.js or firebase-messaging.js.

4. Replace functions/index.js with this package's functions/index.js if this
   functions directory contains only this feature. If you have other deployed
   functions in the same index.js, merge these exports and helpers into that
   file instead of deleting unrelated exports.

5. Merge the dependencies from this package's functions/package.json into your
   existing functions/package.json. Keep any dependencies used by other
   functions. The functions runtime must be Node.js 22. If root firebase.json sets
   functions.runtime, it must say nodejs22 because that setting overrides
   package.json.

6. If your root firebase.json contains a functions.runtime setting, ensure it is set to nodejs22. The firebase.json runtime setting takes precedence over functions/package.json.

7. Merge firestore.rules.snippet into your EXISTING Firestore rules. Do not
   replace your entire rules file. These collections must remain server-only:
     emeraldGamesApplications
     emeraldGamesApplicationLogs

8. Merge the three indexes from firestore.indexes.json into your existing
   firestore.indexes.json. Do not remove indexes used by other parts of the site.

9. Install the functions dependencies:
     cd functions
     npm install
     cd ..

10. Deploy the NEW, versioned endpoints and scheduled job. You can run the
    included DEPLOY-FUNCTIONS.ps1 from the Firebase project root, or run the
    manual command below. The script deploys only the new functions and then
    checks the CORS preflight. They are additive;
    they do not overwrite the existing callable functions:
     firebase deploy --project securly-plans-main --only functions:egApplicationsHealthHttpV2,functions:egSubmitApplicationHttpV2,functions:egGetApplicationStatusHttpV2,functions:egListApplicationsHttpV2,functions:egReviewApplicationHttpV2,functions:egAutoApproveApplicationsV2

11. Confirm the deployment output reports each new function deployed in
    us-central1. Do not delete the old functions yet. If Firebase asks to delete
    the old callable functions during this deployment, decline that deletion
    until the new site has passed the tests below.

12. Deploy the merged Firestore indexes and rules:
     firebase deploy --project securly-plans-main --only firestore:indexes,firestore:rules

13. Publish the five public files to the website. The HTML pages include a
    cache-busting version on the new JavaScript module. Then open:
     https://securly-plans.monroecorp.org/account-application.html
     https://securly-plans.monroecorp.org/admin-applications.html
     https://securly-plans.monroecorp.org/application-status.html

CORS VERIFICATION (DO THIS BEFORE TESTING THE ADMIN FORM)
---------------------------------------------------------
After deployment, open PowerShell and run this preflight test:

  curl.exe -i -X OPTIONS "https://us-central1-securly-plans-main.cloudfunctions.net/egListApplicationsHttpV2" -H "Origin: https://securly-plans.monroecorp.org" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"

Expected response:
  HTTP 204
  Access-Control-Allow-Origin: https://securly-plans.monroecorp.org
  Access-Control-Allow-Methods: POST, OPTIONS
  Access-Control-Allow-Headers: Content-Type

Then test the public health endpoint:

  curl.exe -i -X POST "https://us-central1-securly-plans-main.cloudfunctions.net/egApplicationsHealthHttpV2" -H "Origin: https://securly-plans.monroecorp.org" -H "Content-Type: application/json" --data "{}"

Expected response: HTTP 200 with data.ok set to true and region set to us-central1.

If the OPTIONS test does not return a successful 2xx response with the exact
allowed-origin header, the new function is not yet active at that URL. Check that
egListApplicationsHttpV2 appears in `firebase functions:list` in us-central1,
then check its deployment output and Cloud Functions logs. Do not change the
browser Firebase configuration or Firestore rules to try to fix a failed preflight.

After publishing the pages, open DevTools Network and confirm the admin page's
request URL ends in `/egListApplicationsHttpV2` — NOT `/listEmeraldGamesApplications`.
The old URL means the old JavaScript is still being served or the new pages were
not published to the site's actual document root.

ORIGIN CONFIGURATION
--------------------
The backend allows:
  https://securly-plans.monroecorp.org
  http://localhost:5000
  http://127.0.0.1:5000

If the website uses a different production hostname, edit ALLOWED_ORIGINS in
functions/index.js to add that exact origin (scheme and hostname, no trailing
slash), then redeploy the HTTP functions.

OLD FUNCTION CLEANUP (ONLY AFTER NEW SITE WORKS)
-------------------------------------------------
Once the redesigned website successfully loads applications and a test approval
works, you can remove the old callable functions if they still exist. First run:

  firebase functions:list --project securly-plans-main

Then, only if these exact old names are listed in us-central1, remove them:

  firebase functions:delete submitEmeraldGamesApplication getEmeraldGamesApplicationStatus listEmeraldGamesApplications reviewEmeraldGamesApplication --region us-central1 --project securly-plans-main

If the old scheduled function autoApproveEmeraldGamesApplications is listed,
remove it only after confirming egAutoApproveApplicationsV2 is deployed and
working, so there is not a gap in automatic approvals:

  firebase functions:delete autoApproveEmeraldGamesApplications --region us-central1 --project securly-plans-main

Do not delete the old functions before the new site is working. Keep any
unrelated functions in your project.

ACCOUNT BEHAVIOR
----------------
- Applicants choose a username, display name and password, and answer the
  application questions.
- Passwords are SHA-256 hashed in the browser to remain compatible with the
  existing Emerald Games login's passwordHash format. The raw password is not
  saved to the application document.
- A random private status key is shown once. Only its SHA-256 hash is stored.
- Pending applications are saved in emeraldGamesApplications.
- Staff review is checked server-side against staffAccounts/{staffId}.
- A reviewer must have role "admin" and permissions.users.edit === true.
- Approval creates the account in users with role "user", locked false, and
  the existing username/passwordHash-style fields.
- Denial does not create a user account and removes the pending password hash.
- The scheduled job checks every 15 minutes and automatically approves pending
  requests after the seven-day deadline.
- All application changes are recorded in emeraldGamesApplicationLogs.
- The application and audit collections are not directly readable or writable
  from the browser.

INTEGRATION NOTES
-----------------
- The existing Firebase client files are intentionally reused and are not
  included in this package. Only firebase-config.js is imported by the page.
- The HTTP endpoints do not use Firebase callable payload wrapping. The client
  and backend in this package both use JSON request and response bodies.
- Firebase Functions v2 built-in CORS middleware handles OPTIONS preflight and
  attaches CORS headers to allowed-origin responses. The new endpoint names are
  intentionally distinct from the previous callable function names.
- The endpoint requires a POST request. It does not accept browser credentials
  or use localStorage role values for administrator authorization.
- Administrator credentials are kept in the admin page's JavaScript memory
  while the dashboard is open and revalidated by the server for each action.
  They are not written to localStorage or Firestore.
- If an automatic approval discovers that the username was taken meanwhile,
  the application is placed into needs_username_resolution rather than creating
  a duplicate account.
- The existing users collection is scanned for username collisions. This is
  suitable for a small/modest account collection; a larger service should use
  a dedicated normalized username registry.
- Cloud Scheduler and scheduled Cloud Functions may require Blaze billing.

TEST CHECKLIST
--------------
[ ] OPTIONS test returns 204 and the exact Access-Control-Allow-Origin header.
[ ] Health POST returns data.ok = true.
[ ] Public form submits a unique test username.
[ ] Application document appears with status pending.
[ ] New account does not appear in users before approval.
[ ] Private status reference and key successfully retrieve the request.
[ ] Authorized admin can load, approve and deny applications.
[ ] Approved test user appears in users with role "user" and can sign in.
[ ] Denied application does not create a user account.
[ ] Unprivileged staff cannot list or review applications.
[ ] Automatic approval is tested in a staging project after seven days.

Do not test automatic approval by changing real applicants' deadlines in
production.
