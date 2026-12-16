const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("node:crypto");

initializeApp();
const db = getFirestore();
const APPLICATIONS = "emeraldGamesApplications";
const LOGS = "emeraldGamesApplicationLogs";
const USERS = "users";
const STAFF = "staffAccounts";
const REVIEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}
function cleanString(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function requireText(value, label, max) {
  const result = cleanString(value, max);
  if (!result) throw new HttpsError("invalid-argument", `${label} is required.`);
  return result;
}
function normalizeUsername(value) {
  return value.toLocaleLowerCase("en-US");
}
async function verifyStaff(staffIdValue, passwordValue) {
  const staffId = requireText(staffIdValue, "Staff ID", 40);
  const password = requireText(passwordValue, "Staff password", 128);
  const snap = await db.collection(STAFF).doc(staffId).get();
  if (!snap.exists) throw new HttpsError("permission-denied", "Staff verification failed.");
  const staff = snap.data();
  if (staff.passwordHash !== sha256(password)) {
    throw new HttpsError("permission-denied", "Staff verification failed.");
  }
  const permissions = staff.permissions || {};
  const isAdmin = String(staff.role || "").toLowerCase() === "admin";
  const canEditUsers = permissions.users?.edit === true;
  if (!isAdmin || !canEditUsers) {
    throw new HttpsError("permission-denied", "Only staff administrators with user-edit permission can review applications.");
  }
  return { staffId, staffName: cleanString(staff.fullName, 100) || staffId };
}

async function usernameIsTaken(tx, username, usernameLower) {
  const usersSnap = await tx.get(db.collection(USERS));
  return usersSnap.docs.some(doc => {
    const data = doc.data();
    return normalizeUsername(data.username || "") === usernameLower;
  });
}
async function createApprovedAccount(tx, applicationRef, application, decision, reviewer) {
  const username = application.username;
  const usernameLower = application.usernameLower || normalizeUsername(username);
  const taken = await usernameIsTaken(tx, username, usernameLower);
  if (taken) {
    throw new HttpsError("already-exists", "That username has since been taken. The application was not changed; an administrator must resolve the username.");
  }
  const userRef = db.collection(USERS).doc();
  const now = Date.now();
  tx.create(userRef, {
    username,
    usernameLower,
    displayName: application.displayName,
    passwordHash: application.passwordHash,
    role: "user",
    locked: false,
    created: now,
    lastUpdated: now,
    accountSource: "approved_application",
    applicationId: applicationRef.id
  });
  tx.update(applicationRef, {
    status: decision === "automatic" ? "automatically_approved" : "approved",
    decidedAt: now,
    decisionType: decision,
    accountCreated: true,
    accountDocumentId: userRef.id,
    reviewedBy: reviewer || "system",
    passwordHash: FieldValue.delete()
  });
  tx.create(db.collection(LOGS).doc(), {
    applicationId: applicationRef.id,
    username,
    action: decision === "automatic" ? "automatically_approved_and_created" : "approved_and_created",
    actor: reviewer || "system",
    accountDocumentId: userRef.id,
    createdAt: now
  });
  return userRef.id;
}

exports.submitEmeraldGamesApplication = onCall({ region: "us-central1", cors: "https://securly-plans.monroecorp.org" }, async request => {
  const data = request.data || {};
  const username = requireText(data.username, "Username", 24);
  if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
    throw new HttpsError("invalid-argument", "Username must be 3–24 characters and use only letters, numbers, dots, underscores, or hyphens.");
  }
  const passwordHash = cleanString(data.passwordHash, 64);
  if (!/^[a-f0-9]{64}$/i.test(passwordHash)) {
    throw new HttpsError("invalid-argument", "A valid password is required.");
  }
  const displayName = requireText(data.displayName, "Display name", 40);
  const reason = requireText(data.reason, "Application response", 1000);
  const intendedUse = requireText(data.intendedUse, "Intended use", 1000);
  const additional = cleanString(data.additional, 1000);
  const usernameLower = normalizeUsername(username);

  const appRef = db.collection(APPLICATIONS).doc();
  const accessKey = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  const reviewDeadline = now + REVIEW_WINDOW_MS;

  await db.runTransaction(async tx => {
    const usersSnap = await tx.get(db.collection(USERS));
    const duplicateUser = usersSnap.docs.some(doc =>
      normalizeUsername(doc.data().username || "") === usernameLower
    );
    if (duplicateUser) throw new HttpsError("already-exists", "That username is already in use.");

    const pendingSnap = await tx.get(
      db.collection(APPLICATIONS).where("usernameLower", "==", usernameLower).where("status", "==", "pending")
    );
    if (!pendingSnap.empty) throw new HttpsError("already-exists", "There is already a pending application for that username.");

    tx.create(appRef, {
      username, usernameLower, displayName, passwordHash,
      reason, intendedUse, additional,
      status: "pending",
      submittedAt: now,
      reviewDeadline,
      statusKeyHash: sha256(accessKey),
      accountCreated: false
    });
    tx.create(db.collection(LOGS).doc(), {
      applicationId: appRef.id,
      username,
      action: "application_submitted",
      actor: "applicant",
      createdAt: now
    });
  });

  return { applicationId: appRef.id, accessKey, reviewDeadline };
});

exports.getEmeraldGamesApplicationStatus = onCall({ region: "us-central1", cors: "https://securly-plans.monroecorp.org" }, async request => {
  const id = requireText(request.data?.applicationId, "Application reference", 100);
  const key = requireText(request.data?.accessKey, "Access key", 200);
  const snap = await db.collection(APPLICATIONS).doc(id).get();
  if (!snap.exists) throw new HttpsError("not-found", "Application not found.");
  const data = snap.data();
  if (!data.statusKeyHash || data.statusKeyHash !== sha256(key)) {
    throw new HttpsError("permission-denied", "Application reference or access key is incorrect.");
  }
  const status = data.status || "pending";
  const messages = {
    pending: "Your application is awaiting an administrator decision. If no decision is recorded within seven days, it will be automatically approved.",
    approved: "Your application was approved and your Emerald Games account was created.",
    automatically_approved: "Your application was automatically approved after the seven-day review period and your Emerald Games account was created.",
    denied: "Your application was denied. Contact Emerald Games support if you need more information.",
    needs_username_resolution: "Your application reached its deadline, but the requested username is no longer available. An administrator must help resolve it."
  };
  return {
    status,
    message: messages[status] || "Your application is being processed.",
    submittedAt: data.submittedAt,
    reviewDeadline: data.reviewDeadline
  };
});

exports.listEmeraldGamesApplications = onCall({ region: "us-central1", cors: "https://securly-plans.monroecorp.org" }, async request => {
  await verifyStaff(request.data?.staffId, request.data?.staffPassword);
  const snap = await db.collection(APPLICATIONS).where("status", "==", "pending").orderBy("submittedAt", "asc").limit(100).get();
  const applications = snap.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      username: data.username,
      displayName: data.displayName,
      reason: data.reason,
      intendedUse: data.intendedUse,
      additional: data.additional || "",
      submittedAt: data.submittedAt,
      reviewDeadline: data.reviewDeadline
    };
  });
  return { applications };
});

exports.reviewEmeraldGamesApplication = onCall({ region: "us-central1", cors: "https://securly-plans.monroecorp.org" }, async request => {
  const reviewer = await verifyStaff(request.data?.staffId, request.data?.staffPassword);
  const applicationId = requireText(request.data?.applicationId, "Application reference", 100);
  const decision = request.data?.decision;
  if (!["approve", "deny"].includes(decision)) {
    throw new HttpsError("invalid-argument", "Decision must be approve or deny.");
  }
  const ref = db.collection(APPLICATIONS).doc(applicationId);
  let createdAccountId = null;

  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Application not found.");
    const application = snap.data();
    if (application.status !== "pending") throw new HttpsError("failed-precondition", "This application has already been decided.");
    const now = Date.now();
    if (decision === "deny") {
      tx.update(ref, {
        status: "denied",
        decidedAt: now,
        decisionType: "manual",
        reviewedBy: reviewer.staffName,
        passwordHash: FieldValue.delete()
      });
      tx.create(db.collection(LOGS).doc(), {
        applicationId,
        username: application.username,
        action: "application_denied",
        actor: reviewer.staffName,
        createdAt: now
      });
    } else {
      createdAccountId = await createApprovedAccount(tx, ref, application, "manual", reviewer.staffName);
    }
  });

  return {
    success: true,
    message: decision === "approve" ? "Application approved and Emerald Games account created with the standard User role." : "Application denied."
  };
});

exports.autoApproveEmeraldGamesApplications = onSchedule({
  schedule: "every 15 minutes",
  timeZone: "Etc/UTC",
  region: "us-central1",
  maxInstances: 1
}, async () => {
  const now = Date.now();
  const due = await db.collection(APPLICATIONS)
    .where("status", "==", "pending")
    .where("reviewDeadline", "<=", now)
    .limit(100)
    .get();

  for (const docSnap of due.docs) {
    const ref = docSnap.ref;
    try {
      await db.runTransaction(async tx => {
        const fresh = await tx.get(ref);
        if (!fresh.exists || fresh.data().status !== "pending" || fresh.data().reviewDeadline > Date.now()) return;
        const application = fresh.data();
        try {
          await createApprovedAccount(tx, ref, application, "automatic", "system");
        } catch (error) {
          if (error.code === "already-exists") {
            tx.update(ref, {
              status: "needs_username_resolution",
              decidedAt: Date.now(),
              decisionType: "automatic_username_conflict",
              passwordHash: FieldValue.delete()
            });
            tx.create(db.collection(LOGS).doc(), {
              applicationId: ref.id,
              username: application.username,
              action: "automatic_approval_blocked_username_conflict",
              actor: "system",
              createdAt: Date.now()
            });
          } else {
            throw error;
          }
        }
      });
    } catch (error) {
      console.error(`Could not process application ${docSnap.id}`, error);
    }
  }
});
