const { onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("node:crypto");

initializeApp();
const db = getFirestore();

const REGION = "us-central1";
const ALLOWED_ORIGINS = [
  "https://securly-plans.monroecorp.org",
  "http://localhost:5000",
  "http://127.0.0.1:5000"
];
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
  if (!result) throw new ErrorWithCode("invalid-argument", `${label} is required.`);
  return result;
}

function normalizeUsername(value) {
  return String(value || "").toLocaleLowerCase("en-US");
}

class ErrorWithCode extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "ErrorWithCode";
    this.code = code;
    this.details = details;
  }
}

function parseRequestBody(req) {
  // Prefer rawBody because the browser deliberately sends JSON as text/plain
  // to avoid triggering a cross-origin preflight request.
  if (req.rawBody && req.rawBody.length) {
    try {
      const parsed = JSON.parse(req.rawBody.toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      throw new ErrorWithCode("invalid-argument", "Request body must contain valid JSON.");
    }
  }

  let body = req.body;
  if (Buffer.isBuffer(body)) body = body.toString("utf8");
  if (typeof body === "string") {
    if (!body.trim()) return {};
    try {
      body = JSON.parse(body);
    } catch {
      throw new ErrorWithCode("invalid-argument", "Request body must contain valid JSON.");
    }
  }
  if (body && typeof body === "object" && !Array.isArray(body)) return body;
  return {};
}

function httpEndpoint(handler) {
  return onRequest(
    {
      region: REGION,
      // CORS is deliberately handled in this wrapper rather than delegated
      // to middleware, so OPTIONS is answered explicitly at the function.
      invoker: "public",
      maxInstances: 10,
      timeoutSeconds: 60
    },
    async (req, res) => {
      const origin = req.get("Origin");
      const originAllowed = !origin || ALLOWED_ORIGINS.includes(origin);
      res.vary("Origin");

      if (origin && originAllowed) {
        res.set("Access-Control-Allow-Origin", origin);
      }
      res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.set("Access-Control-Max-Age", "3600");

      // Always return an explicit preflight response before any auth or
      // request-body work. This is also used by the deployment verification.
      if (req.method === "OPTIONS") {
        if (!originAllowed) {
          return res.status(403).json({ error: { code: "origin-not-allowed", message: "This website is not permitted to call the Emerald Games service." } });
        }
        return res.status(204).send("");
      }

      if (!originAllowed) {
        return res.status(403).json({
          error: { code: "origin-not-allowed", message: "This website is not permitted to call the Emerald Games service." }
        });
      }

      if (req.method !== "POST") {
        res.set("Allow", "POST, OPTIONS");
        return res.status(405).json({
          error: { code: "method-not-allowed", message: "Use POST for this endpoint." }
        });
      }

      try {
        const data = parseRequestBody(req);
        const result = await handler(data, req);
        return res.status(200).json({ data: result });
      } catch (error) {
        console.error("Emerald Games account endpoint failed:", error);
        const code = error.code || "internal";
        const status = ({
          "invalid-argument": 400,
          "unauthenticated": 401,
          "permission-denied": 403,
          "not-found": 404,
          "already-exists": 409,
          "failed-precondition": 412,
          "resource-exhausted": 429,
          "unavailable": 503
        })[code] || 500;
        return res.status(status).json({
          error: {
            code,
            message: status === 500 ? "The server could not complete the request. Please try again." : error.message,
            ...(error.details ? { details: error.details } : {})
          }
        });
      }
    }
  );
}

async function verifyStaff(staffIdValue, passwordValue) {
  const staffId = requireText(staffIdValue, "Staff ID", 40);
  const password = requireText(passwordValue, "Staff password", 128);
  const snap = await db.collection(STAFF).doc(staffId).get();
  if (!snap.exists) throw new ErrorWithCode("permission-denied", "Staff verification failed.");

  const staff = snap.data();
  if (staff.passwordHash !== sha256(password)) {
    throw new ErrorWithCode("permission-denied", "Staff verification failed.");
  }

  const permissions = staff.permissions || {};
  const isAdmin = String(staff.role || "").toLowerCase() === "admin";
  const canEditUsers = permissions.users?.edit === true;
  if (!isAdmin || !canEditUsers) {
    throw new ErrorWithCode("permission-denied", "Only staff administrators with user-edit permission can review applications.");
  }

  return {
    staffId,
    staffName: cleanString(staff.fullName, 100) || staffId
  };
}

async function usernameIsTaken(tx, usernameLower) {
  const usersSnap = await tx.get(db.collection(USERS));
  return usersSnap.docs.some(userDoc => {
    const user = userDoc.data();
    return normalizeUsername(user.username) === usernameLower;
  });
}

async function createApprovedAccount(tx, applicationRef, application, decision, reviewer) {
  const username = application.username;
  const usernameLower = application.usernameLower || normalizeUsername(username);
  const taken = await usernameIsTaken(tx, usernameLower);
  if (taken) {
    throw new ErrorWithCode(
      "already-exists",
      "That username has since been taken. The application was not approved; an administrator must resolve the username."
    );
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

exports.egApplicationsHealthHttpV2 = httpEndpoint(async () => ({
  ok: true,
  service: "Emerald Games Account Applications",
  region: REGION,
  timestamp: Date.now()
}));

exports.egSubmitApplicationHttpV2 = httpEndpoint(async data => {
  const username = requireText(data.username, "Username", 24);
  if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
    throw new ErrorWithCode("invalid-argument", "Username must be 3–24 characters and use only letters, numbers, dots, underscores, or hyphens.");
  }

  const passwordHash = cleanString(data.passwordHash, 64).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(passwordHash)) {
    throw new ErrorWithCode("invalid-argument", "A valid password is required.");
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
    const duplicateUser = usersSnap.docs.some(userDoc =>
      normalizeUsername(userDoc.data().username) === usernameLower
    );
    if (duplicateUser) {
      throw new ErrorWithCode("already-exists", "That username is already in use.");
    }

    const pendingSnap = await tx.get(
      db.collection(APPLICATIONS)
        .where("usernameLower", "==", usernameLower)
        .where("status", "==", "pending")
    );
    if (!pendingSnap.empty) {
      throw new ErrorWithCode("already-exists", "There is already a pending application for that username.");
    }

    tx.create(appRef, {
      username,
      usernameLower,
      displayName,
      passwordHash,
      reason,
      intendedUse,
      additional,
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

exports.egGetApplicationStatusHttpV2 = httpEndpoint(async data => {
  const id = requireText(data.applicationId, "Application reference", 100);
  const key = requireText(data.accessKey, "Access key", 200);
  const snap = await db.collection(APPLICATIONS).doc(id).get();
  if (!snap.exists) throw new ErrorWithCode("not-found", "Application not found.");

  const application = snap.data();
  if (!application.statusKeyHash || application.statusKeyHash !== sha256(key)) {
    throw new ErrorWithCode("permission-denied", "Application reference or access key is incorrect.");
  }

  const status = application.status || "pending";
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
    submittedAt: application.submittedAt,
    reviewDeadline: application.reviewDeadline
  };
});

exports.egListApplicationsHttpV2 = httpEndpoint(async data => {
  await verifyStaff(data.staffId, data.staffPassword);
  const snap = await db.collection(APPLICATIONS)
    .where("status", "==", "pending")
    .orderBy("submittedAt", "asc")
    .limit(100)
    .get();

  return {
    applications: snap.docs.map(applicationDoc => {
      const application = applicationDoc.data();
      return {
        id: applicationDoc.id,
        username: application.username,
        displayName: application.displayName,
        reason: application.reason,
        intendedUse: application.intendedUse,
        additional: application.additional || "",
        submittedAt: application.submittedAt,
        reviewDeadline: application.reviewDeadline
      };
    })
  };
});

exports.egReviewApplicationHttpV2 = httpEndpoint(async data => {
  const reviewer = await verifyStaff(data.staffId, data.staffPassword);
  const applicationId = requireText(data.applicationId, "Application reference", 100);
  const decision = data.decision;
  if (!["approve", "deny"].includes(decision)) {
    throw new ErrorWithCode("invalid-argument", "Decision must be approve or deny.");
  }

  const applicationRef = db.collection(APPLICATIONS).doc(applicationId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(applicationRef);
    if (!snap.exists) throw new ErrorWithCode("not-found", "Application not found.");
    const application = snap.data();
    if (application.status !== "pending") {
      throw new ErrorWithCode("failed-precondition", "This application has already been decided.");
    }

    const now = Date.now();
    if (decision === "deny") {
      tx.update(applicationRef, {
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
      await createApprovedAccount(tx, applicationRef, application, "manual", reviewer.staffName);
    }
  });

  return {
    success: true,
    message: decision === "approve"
      ? "Application approved and Emerald Games account created with the standard User role."
      : "Application denied."
  };
});

exports.egAutoApproveApplicationsV2 = onSchedule({
  schedule: "every 15 minutes",
  timeZone: "Etc/UTC",
  region: REGION,
  maxInstances: 1
}, async () => {
  const now = Date.now();
  const due = await db.collection(APPLICATIONS)
    .where("status", "==", "pending")
    .where("reviewDeadline", "<=", now)
    .limit(100)
    .get();

  for (const applicationDoc of due.docs) {
    const applicationRef = applicationDoc.ref;
    try {
      await db.runTransaction(async tx => {
        const fresh = await tx.get(applicationRef);
        if (!fresh.exists) return;
        const application = fresh.data();
        if (application.status !== "pending" || application.reviewDeadline > Date.now()) return;

        try {
          await createApprovedAccount(tx, applicationRef, application, "automatic", "system");
        } catch (error) {
          if (error.code !== "already-exists") throw error;
          // Keep the password hash private so an administrator can resolve
          // the username conflict without asking the applicant to reapply.
          tx.update(applicationRef, {
            status: "needs_username_resolution",
            decidedAt: Date.now(),
            decisionType: "automatic_username_conflict"
          });
          tx.create(db.collection(LOGS).doc(), {
            applicationId: applicationRef.id,
            username: application.username,
            action: "automatic_approval_blocked_username_conflict",
            actor: "system",
            createdAt: Date.now()
          });
        }
      });
    } catch (error) {
      console.error(`Could not process application ${applicationDoc.id}`, error);
    }
  }
});
