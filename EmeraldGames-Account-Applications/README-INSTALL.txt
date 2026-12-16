EMERALD GAMES ACCOUNT APPLICATIONS

CORS FIX FOR securly-plans.monroecorp.org
The callable functions explicitly allow the production site origin:
https://securly-plans.monroecorp.org
After copying/merging this updated functions/index.js, deploy the callable functions
from the project root with:
  firebase deploy --only functions:submitEmeraldGamesApplication,functions:getEmeraldGamesApplicationStatus,functions:listEmeraldGamesApplications,functions:reviewEmeraldGamesApplication
Do not deploy only the scheduled function for this fix. If you use a different
production hostname, update the cors origin string in functions/index.js to match
that exact https origin (no trailing slash).

==================================

This package is designed for:
  Repository: wyattmonroe2013-hash/Securly-plans.github.io
  Firebase project: securly-plans-main
  Existing account collection: users
  Existing staff collection: staffAccounts

NO REPOSITORY CHANGES WERE MADE. These are local files for you to review and install.

WHAT IS INCLUDED
----------------
public/account-application.html
  Public account request form.

public/application-status.html
  Private status lookup using the application reference + one-time access key.

public/admin-applications.html
  Staff-admin application review page. It re-verifies staff credentials server-side.

public/account-application.js
  Browser-side Firebase callable-function client; reuses the existing js/firebase.js app.

functions/index.js
  Secure callable backend and scheduled seven-day auto-approval task.

functions/package.json
  Cloud Functions dependencies.

firestore.rules.snippet
  Rules to merge into the existing Firestore rules.

INSTALLATION
------------
1. Copy the three HTML files from public/ into the repository root (alongside login.html and home.html).
2. Copy public/account-application.js into the repository root. It imports the existing ./js/firebase.js,
   which in turn uses ./js/firebase-config.js. Do not add or replace either existing Firebase file.
3. Copy the functions/ directory into the repository root. If the repository already has a
   functions directory, MERGE these exports/dependencies into the existing Cloud Functions
   project instead of overwriting it.
4. From the repository root, initialize/configure Firebase Functions if not already configured:
      firebase init functions
   Choose the existing project securly-plans-main and JavaScript. Do not overwrite existing
   function files; merge the code if functions already exist.
5. Install dependencies in functions:
      cd functions
      npm install
6. Deploy only the new functions after reviewing the merged functions entry point:
      firebase deploy --only functions:submitEmeraldGamesApplication,functions:getEmeraldGamesApplicationStatus,functions:listEmeraldGamesApplications,functions:reviewEmeraldGamesApplication,functions:autoApproveEmeraldGamesApplications
7. Merge firestore.rules.snippet into your existing firestore.rules and deploy rules:
      firebase deploy --only firestore:rules
8. Open:
      /account-application.html
   Admin review:
      /admin-applications.html
   Application status:
      /application-status.html

IMPORTANT INTEGRATION NOTES
---------------------------
- Existing login code writes role: "user" (lowercase). This package uses that exact value so
  generated accounts are compatible with the current login.js/auth.js code. It is the standard
  User role, not an elevated role.
- Accounts are created in the existing users collection with an auto-generated Firestore
  document ID. The existing login searches by username + passwordHash and will work with them.
- The suggested password is SHA-256 hashed in the browser, then kept only in the private
  application document while pending. It is copied to users.passwordHash only on approval.
  On denial, it is deleted. On successful approval, the application copy is deleted.
- The applicant receives a random private status key once. Store it safely; the server stores
  only its SHA-256 hash.
- Admin review checks staffAccounts/{staffId}, verifies passwordHash, and requires role "admin"
  plus permissions.users.edit === true. This matches the staff registration code's permission
  model. Moderators cannot approve applications.
- The seven-day job runs every 15 minutes. Automatic approval occurs on the first scheduled run
  after the seven-day deadline, so the actual delay can be up to roughly 15 minutes beyond it.
- If the requested username is taken before approval, the system does not silently rename it.
  The request is moved to needs_username_resolution for an administrator to resolve.
- The existing users collection is scanned for username collisions. This is intentionally simple
  and safe for a modest user base; if the collection becomes large, add a normalized username
  index/registry and migrate legacy usernames.
- The current Emerald Games login uses SHA-256. This package preserves that format for
  compatibility. For a future authentication upgrade, use Firebase Authentication or a
  server-side password hashing algorithm such as scrypt/Argon2 and migrate existing accounts.
- Firebase scheduled functions may require the Blaze billing plan and Cloud Scheduler setup.
  Confirm Firebase billing and deployment prerequisites before deploying.
- Do not expose admin credentials in client code, and do not rely on localStorage role values
  to authorize reviews. The callable function re-checks the staff record and permissions.

TESTING CHECKLIST
-----------------
[ ] Submit a test application with a unique username.
[ ] Confirm the application appears in emeraldGamesApplications as pending.
[ ] Confirm it does NOT yet appear in users.
[ ] Check status using the returned reference and access key.
[ ] Approve it as an administrator and confirm users receives role: "user".
[ ] Sign in using the newly created account on the existing login page.
[ ] Test denial and confirm no user document is created.
[ ] Test the scheduled function in a staging project with an expired reviewDeadline.
[ ] Verify non-admin staff and moderators cannot list or decide applications.

Do not test the seven-day scheduler by changing real applicants' deadlines in production.
