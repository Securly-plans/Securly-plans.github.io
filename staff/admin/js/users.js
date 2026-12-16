import { db } from "../../../js/firebase.js";

import {
  collection,
  getDocs,
  query,
  where,
  doc,
  updateDoc,
  deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

function makeText(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text == null ? "" : String(text);
  return element;
}

function staffActor() {
  return localStorage.getItem("staffName") ||
    localStorage.getItem("staffId") ||
    "admin";
}

export async function loadUsers() {
  const container = document.getElementById("users");
  if (!container) return;

  container.replaceChildren(makeText("p", "", "Loading users..."));

  try {
    const snap = await getDocs(collection(db, "users"));
    container.replaceChildren();

    const activeUsers = snap.docs.filter(userDoc => {
      const user = userDoc.data();
      return user.accountStatus !== "pending" &&
        user.accountStatus !== "denied";
    });

    if (!activeUsers.length) {
      container.append(makeText("p", "muted", "No active user accounts found."));
      return;
    }

    activeUsers.sort((a, b) =>
      String(a.data().username || "").localeCompare(String(b.data().username || ""))
    );

    activeUsers.forEach(userDoc => {
      const user = userDoc.data();
      const row = makeText("div", "user");
      row.append(makeText("strong", "", user.username || "Unknown"));
      row.append(makeText("div", "", `Role: ${user.role || "user"}`));
      row.append(makeText("div", "muted", user.locked ? "Account locked" : "Account active"));
      container.append(row);
    });
  } catch (error) {
    console.error("Could not load users:", error);
    container.replaceChildren(makeText("p", "error", "Users could not be loaded."));
  }
}

export async function loadAccountRequests() {
  const container = document.getElementById("accountRequests");
  if (!container) return;

  container.replaceChildren(makeText("p", "", "Loading account requests..."));

  try {
    const requests = await getDocs(query(
      collection(db, "users"),
      where("accountStatus", "==", "pending")
    ));

    const now = Date.now();
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    const overdue = requests.docs.filter(requestDoc => {
      const request = requestDoc.data();
      const submittedAt = Number(request.requestSubmittedAt || request.created || 0);
      return submittedAt && now - submittedAt >= sevenDays;
    });

    // Process overdue requests when an administrator opens the queue.
    // The applicant's own next login also performs this same seven-day check.
    const autoApprovedIds = new Set();
    for (const requestDoc of overdue) {
      try {
        await updateDoc(doc(db, "users", requestDoc.id), {
          accountStatus: "active",
          locked: false,
          role: "user",
          approvedAt: now,
          approvedBy: "automatic-seven-day",
          lastUpdated: now
        });
        autoApprovedIds.add(requestDoc.id);
      } catch (approvalError) {
        console.error("Automatic seven-day approval failed:", approvalError);
      }
    }

    const pending = requests.docs
      .filter(requestDoc => !autoApprovedIds.has(requestDoc.id))
      .sort((a, b) =>
        Number(a.data().requestSubmittedAt || a.data().created || 0) -
        Number(b.data().requestSubmittedAt || b.data().created || 0)
      );

    container.replaceChildren();
    const count = document.getElementById("accountRequestCount");
    if (count) count.textContent = String(pending.length);

    if (!pending.length) {
      container.append(makeText("p", "muted", "There are no pending account requests."));
      return;
    }

    for (const requestDoc of pending) {
      const request = requestDoc.data();
      const card = makeText("div", "account-request");
      const heading = makeText("div", "request-heading");
      heading.append(makeText("strong", "", request.username || "Unknown username"));
      heading.append(makeText("span", "request-status", "Pending review"));
      card.append(heading);

      card.append(makeText(
        "p",
        "request-reason",
        request.applicationReason || "No reason was provided."
      ));

      const submitted = Number(request.requestSubmittedAt || request.created || 0);
      card.append(makeText(
        "div",
        "muted request-date",
        submitted ? `Requested: ${new Date(submitted).toLocaleString()}` : "Request date unavailable"
      ));

      const actions = makeText("div", "request-actions");
      const approve = makeText("button", "approve-request", "Approve account");
      approve.type = "button";
      approve.addEventListener("click", async () => {
        if (!window.confirm(`Approve the Emerald Games account for ${request.username}?`)) return;
        approve.disabled = true;
        deny.disabled = true;
        try {
          await updateDoc(doc(db, "users", requestDoc.id), {
            accountStatus: "active",
            locked: false,
            role: "user",
            approvedAt: Date.now(),
            approvedBy: staffActor(),
            lastUpdated: Date.now()
          });
          await loadAccountRequests();
          await loadUsers();
        } catch (error) {
          console.error("Account approval failed:", error);
          alert("The account could not be approved. Check Firestore permissions.");
          approve.disabled = false;
          deny.disabled = false;
        }
      });

      const deny = makeText("button", "deny-request", "Deny request");
      deny.type = "button";
      deny.addEventListener("click", async () => {
        if (!window.confirm(`Deny the account request for ${request.username}?`)) return;
        approve.disabled = true;
        deny.disabled = true;
        try {
          await updateDoc(doc(db, "users", requestDoc.id), {
            accountStatus: "denied",
            locked: true,
            passwordHash: deleteField(),
            deniedAt: Date.now(),
            deniedBy: staffActor(),
            lastUpdated: Date.now()
          });
          await loadAccountRequests();
          await loadUsers();
        } catch (error) {
          console.error("Account denial failed:", error);
          alert("The request could not be denied. Check Firestore permissions.");
          approve.disabled = false;
          deny.disabled = false;
        }
      });

      actions.append(approve, deny);
      card.append(actions);
      container.append(card);
    }
  } catch (error) {
    console.error("Could not load account requests:", error);
    container.replaceChildren(makeText(
      "p",
      "error",
      "Account requests could not be loaded. Check Firestore permissions for the users collection."
    ));
  }
}
