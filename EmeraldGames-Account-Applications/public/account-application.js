import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
// Reuse Emerald Games' existing Firebase app initialized by js/firebase.js.
import { app } from "./js/firebase.js";

const functions = getFunctions(app);
const submitApplication = httpsCallable(functions, "submitEmeraldGamesApplication");
const getStatus = httpsCallable(functions, "getEmeraldGamesApplicationStatus");
const listPending = httpsCallable(functions, "listEmeraldGamesApplications");
const reviewApplication = httpsCallable(functions, "reviewEmeraldGamesApplication");

const byId = id => document.getElementById(id);
const message = (el, text, type = "ok") => {
  el.className = type;
  el.textContent = text;
};
const sha256 = async value => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
};
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));
const friendlyError = error => error?.message?.replace(/^Firebase:\s*/,"") || "The request could not be completed.";

const applicationForm = byId("applicationForm");
if (applicationForm) {
  applicationForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("submitButton");
    const output = byId("message");
    const username = byId("username").value.trim();
    const password = byId("password").value;
    const confirm = byId("confirmPassword").value;
    if (password !== confirm) return message(output, "The passwords do not match.", "err");
    if (password.length < 8) return message(output, "Use a password with at least 8 characters.", "err");
    button.disabled = true;
    button.textContent = "Submitting…";
    output.className = "";
    try {
      const result = await submitApplication({
        username,
        displayName: byId("displayName").value.trim(),
        passwordHash: await sha256(password),
        reason: byId("reason").value.trim(),
        intendedUse: byId("intendedUse").value.trim(),
        additional: byId("additional").value.trim()
      });
      const { applicationId, accessKey, reviewDeadline } = result.data;
      output.className = "ok";
      output.innerHTML = "";
      const heading = document.createElement("strong");
      heading.textContent = "Application submitted.";
      const details = document.createElement("p");
      details.textContent = `Reference: ${applicationId}\nPrivate access key: ${accessKey}\nAutomatic approval deadline: ${new Date(reviewDeadline).toLocaleString()}`;
      const warning = document.createElement("p");
      warning.textContent = "Save both the reference and private access key now. The access key is shown only once.";
      output.append(heading, details, warning);
      applicationForm.reset();
    } catch (error) {
      message(output, friendlyError(error), "err");
    } finally {
      button.disabled = false;
      button.textContent = "Submit account application";
    }
  });
}

const statusForm = byId("statusForm");
if (statusForm) {
  statusForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("checkButton");
    const resultBox = byId("result");
    button.disabled = true;
    button.textContent = "Checking…";
    try {
      const result = await getStatus({
        applicationId: byId("applicationId").value.trim(),
        accessKey: byId("accessKey").value.trim()
      });
      const data = result.data;
      resultBox.className = "result show";
      resultBox.replaceChildren();
      const title = document.createElement("strong");
      title.textContent = `Status: ${data.status.replaceAll("_", " ").toUpperCase()}`;
      const info = document.createElement("p");
      info.textContent = data.message;
      const deadline = document.createElement("p");
      deadline.className = "muted";
      deadline.textContent = `Submitted: ${new Date(data.submittedAt).toLocaleString()} · Review deadline: ${new Date(data.reviewDeadline).toLocaleString()}`;
      resultBox.append(title, info, deadline);
    } catch (error) {
      resultBox.className = "result show";
      resultBox.textContent = friendlyError(error);
    } finally {
      button.disabled = false;
      button.textContent = "Check status";
    }
  });
}

const loadButton = byId("loadButton");
if (loadButton) {
  loadButton.addEventListener("click", async () => {
    const staffId = byId("staffId").value.trim();
    const staffPassword = byId("staffPassword").value;
    const output = byId("message");
    const container = byId("applications");
    if (!staffId || !staffPassword) return message(output, "Enter your staff ID and password.", "err");
    loadButton.disabled = true;
    loadButton.textContent = "Verifying…";
    try {
      const result = await listPending({ staffId, staffPassword });
      renderApplications(container, result.data.applications, staffId, staffPassword, output);
      message(output, `Verified. ${result.data.applications.length} pending application(s).`);
    } catch (error) {
      message(output, friendlyError(error), "err");
      container.textContent = "Could not load applications.";
    } finally {
      loadButton.disabled = false;
      loadButton.textContent = "Verify and load pending applications";
    }
  });
}

function renderApplications(container, applications, staffId, staffPassword, output) {
  container.className = "";
  container.replaceChildren();
  if (!applications.length) {
    container.className = "empty";
    container.textContent = "There are no pending applications.";
    return;
  }
  for (const item of applications) {
    const card = document.createElement("article");
    card.className = "application";
    const deadline = new Date(item.reviewDeadline);
    card.innerHTML = `
      <div class="meta">Submitted ${escapeHtml(new Date(item.submittedAt).toLocaleString())} · Deadline ${escapeHtml(deadline.toLocaleString())}</div>
      <h3>${escapeHtml(item.username)} <span class="pill">Pending</span></h3>
      <div class="grid">
        <div><div class="meta">Display name</div><div>${escapeHtml(item.displayName)}</div></div>
        <div><div class="meta">Application reference</div><div>${escapeHtml(item.id)}</div></div>
      </div>
      <div class="meta">Why they want an account</div><div class="answer">${escapeHtml(item.reason)}</div>
      <div class="meta">Intended use</div><div class="answer">${escapeHtml(item.intendedUse)}</div>
      ${item.additional ? `<div class="meta">Additional information</div><div class="answer">${escapeHtml(item.additional)}</div>` : ""}
      <button class="approve">Approve and create account</button>
      <button class="deny">Deny application</button>`;
    card.querySelector(".approve").addEventListener("click", () =>
      decide(item.id, "approve", staffId, staffPassword, card, output));
    card.querySelector(".deny").addEventListener("click", () => {
      if (confirm(`Deny the application for ${item.username}?`))
        decide(item.id, "deny", staffId, staffPassword, card, output);
    });
    container.appendChild(card);
  }
}

async function decide(applicationId, decision, staffId, staffPassword, card, output) {
  const buttons = [...card.querySelectorAll("button")];
  buttons.forEach(button => button.disabled = true);
  try {
    const result = await reviewApplication({ applicationId, decision, staffId, staffPassword });
    card.remove();
    message(output, result.data.message);
    const container = byId("applications");
    if (!container.querySelector(".application")) {
      container.className = "empty";
      container.textContent = "No pending applications remain.";
    }
  } catch (error) {
    message(output, friendlyError(error), "err");
    buttons.forEach(button => button.disabled = false);
  }
}
