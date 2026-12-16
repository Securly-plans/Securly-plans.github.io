import { firebaseConfig } from "./js/firebase-config.js";

const FUNCTIONS_REGION = "us-central1";
const FUNCTIONS_BASE = `https://${FUNCTIONS_REGION}-${firebaseConfig.projectId}.cloudfunctions.net`;

const byId = id => document.getElementById(id);
const sha256 = async value => {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Secure password processing is unavailable. Open this page over HTTPS and try again.");
  }
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
};

async function callApi(functionName, payload = {}) {
  const endpoint = `${FUNCTIONS_BASE}/${functionName}`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      mode: "cors",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    console.error(`Emerald Games API request failed (${endpoint})`, error);
    throw new Error(
      `The Emerald Games server could not be reached at ${endpoint}. Check that the revised HTTP functions were deployed to ${FUNCTIONS_REGION}. If this is a browser CORS error, verify that the deployed function responds to OPTIONS requests.`
    );
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`The server returned an unreadable response (HTTP ${response.status}). Check the Cloud Functions logs.`);
  }

  if (!response.ok || body?.error) {
    const message = body?.error?.message || `Server request failed (HTTP ${response.status}).`;
    const error = new Error(message);
    error.code = body?.error?.code || `http-${response.status}`;
    throw error;
  }
  return body?.data ?? body;
}

function setMessage(element, text, type = "success") {
  if (!element) return;
  element.textContent = text;
  element.className = `notice-message ${type}`;
  element.hidden = false;
}

function formatDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function statusLabel(status) {
  return String(status || "pending").replaceAll("_", " ").replace(/\b\w/g, char => char.toUpperCase());
}

// Public application form
const applicationForm = byId("applicationForm");
if (applicationForm) {
  applicationForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("submitButton");
    const output = byId("message");
    const username = byId("username").value.trim();
    const password = byId("password").value;
    const confirmPassword = byId("confirmPassword").value;

    if (password !== confirmPassword) {
      setMessage(output, "The passwords do not match.", "error");
      byId("confirmPassword").focus();
      return;
    }
    if (password.length < 8) {
      setMessage(output, "Use a password with at least 8 characters.", "error");
      byId("password").focus();
      return;
    }

    button.disabled = true;
    button.textContent = "Submitting application…";
    output.hidden = true;
    try {
      const result = await callApi("submitEmeraldGamesApplication", {
        username,
        displayName: byId("displayName").value.trim(),
        passwordHash: await sha256(password),
        reason: byId("reason").value.trim(),
        intendedUse: byId("intendedUse").value.trim(),
        additional: byId("additional").value.trim()
      });

      applicationForm.reset();
      output.replaceChildren();
      output.className = "notice-message success visible";
      const heading = document.createElement("strong");
      heading.textContent = "Your application has been submitted.";
      const details = document.createElement("p");
      details.textContent = "Save these details. Your private access key is displayed only once.";
      const reference = document.createElement("code");
      reference.textContent = `Reference: ${result.applicationId}`;
      const key = document.createElement("code");
      key.textContent = `Private access key: ${result.accessKey}`;
      const deadline = document.createElement("p");
      deadline.textContent = `Automatic review deadline: ${formatDate(result.reviewDeadline)}`;
      const copyButton = document.createElement("button");
      copyButton.type = "button";
      copyButton.className = "button button-secondary button-small";
      copyButton.textContent = "Copy application details";
      copyButton.addEventListener("click", async () => {
        const copyText = `Application reference: ${result.applicationId}\nPrivate access key: ${result.accessKey}\nAutomatic review deadline: ${formatDate(result.reviewDeadline)}`;
        try {
          await navigator.clipboard.writeText(copyText);
          copyButton.textContent = "Copied";
        } catch {
          copyButton.textContent = "Copy unavailable — select the details above";
        }
      });
      output.append(heading, details, reference, key, deadline, copyButton);
    } catch (error) {
      setMessage(output, error.message || "Your application could not be submitted.", "error");
    } finally {
      button.disabled = false;
      button.textContent = "Submit account application";
    }
  });
}

// Private application status lookup
const statusForm = byId("statusForm");
if (statusForm) {
  statusForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("checkButton");
    const resultBox = byId("result");
    button.disabled = true;
    button.textContent = "Checking status…";
    resultBox.hidden = true;
    try {
      const data = await callApi("getEmeraldGamesApplicationStatus", {
        applicationId: byId("applicationId").value.trim(),
        accessKey: byId("accessKey").value.trim()
      });
      resultBox.replaceChildren();
      resultBox.className = "result-card";
      const status = document.createElement("div");
      status.className = `status-pill ${data.status === "denied" ? "status-danger" : data.status === "pending" ? "status-pending" : "status-good"}`;
      status.textContent = statusLabel(data.status);
      const description = document.createElement("p");
      description.textContent = data.message;
      const dates = document.createElement("p");
      dates.className = "muted small";
      dates.textContent = `Submitted: ${formatDate(data.submittedAt)} · Review deadline: ${formatDate(data.reviewDeadline)}`;
      resultBox.append(status, description, dates);
      resultBox.hidden = false;
    } catch (error) {
      resultBox.textContent = error.message || "Could not retrieve application status.";
      resultBox.className = "result-card visible error-text";
      resultBox.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = "Check application status";
    }
  });
}

// Administrator dashboard
const adminLoginForm = byId("adminLoginForm");
if (adminLoginForm) {
  let adminCredentials = null;
  let allApplications = [];

  const connectionStatus = byId("connectionStatus");
  const workspace = byId("adminWorkspace");
  const applicationList = byId("applications");
  const message = byId("message");
  const search = byId("applicationSearch");
  const count = byId("pendingCount");

  async function checkBackend() {
    connectionStatus.textContent = "Checking service…";
    connectionStatus.className = "connection-state checking";
    try {
      const health = await callApi("emeraldGamesApplicationsHealth", {});
      if (!health.ok) throw new Error("Health check did not return OK.");
      connectionStatus.textContent = `Service online · ${health.region}`;
      connectionStatus.className = "connection-state online";
    } catch (error) {
      connectionStatus.textContent = "Service unavailable";
      connectionStatus.className = "connection-state offline";
      setMessage(message, error.message, "error");
    }
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function addDetail(parent, label, value, wide = false) {
    const block = makeElement("div", `detail-block${wide ? " detail-wide" : ""}`);
    block.append(makeElement("span", "detail-label", label));
    block.append(makeElement("div", "detail-value", value || "—"));
    parent.append(block);
  }

  function renderApplications() {
    const term = (search?.value || "").trim().toLowerCase();
    const visible = allApplications.filter(item =>
      [item.username, item.displayName, item.reason, item.intendedUse]
        .some(value => String(value || "").toLowerCase().includes(term))
    );

    count.textContent = String(allApplications.length);
    applicationList.replaceChildren();
    if (!visible.length) {
      applicationList.append(makeElement("div", "empty-state",
        allApplications.length ? "No applications match this search." : "There are no pending applications right now."));
      return;
    }

    for (const item of visible) {
      const card = makeElement("article", "application-card");
      const top = makeElement("div", "application-card-top");
      const identity = makeElement("div", "application-identity");
      identity.append(makeElement("h3", "", item.username));
      identity.append(makeElement("p", "muted", item.displayName || "No display name supplied"));
      top.append(identity, makeElement("span", "status-pill status-pending", "Pending"));
      card.append(top);

      const metadata = makeElement("div", "detail-grid");
      addDetail(metadata, "Submitted", formatDate(item.submittedAt));
      addDetail(metadata, "Review deadline", formatDate(item.reviewDeadline));
      addDetail(metadata, "Application reference", item.id, true);
      card.append(metadata);

      card.append(makeElement("h4", "question-label", "Why they want an account"));
      card.append(makeElement("div", "answer-block", item.reason || "No response"));
      card.append(makeElement("h4", "question-label", "Intended use"));
      card.append(makeElement("div", "answer-block", item.intendedUse || "No response"));
      if (item.additional) {
        card.append(makeElement("h4", "question-label", "Additional information"));
        card.append(makeElement("div", "answer-block", item.additional));
      }

      const actions = makeElement("div", "application-actions");
      const approve = makeElement("button", "button button-primary", "Approve and create account");
      approve.type = "button";
      approve.addEventListener("click", () => decide(item, "approve", card, actions));
      const deny = makeElement("button", "button button-danger", "Deny application");
      deny.type = "button";
      deny.addEventListener("click", () => {
        if (window.confirm(`Deny the application for ${item.username}?`)) {
          decide(item, "deny", card, actions);
        }
      });
      actions.append(approve, deny);
      card.append(actions);
      applicationList.append(card);
    }
  }

  async function loadApplications() {
    if (!adminCredentials) return;
    const refreshButton = byId("refreshButton");
    refreshButton.disabled = true;
    refreshButton.textContent = "Refreshing…";
    applicationList.replaceChildren(makeElement("div", "empty-state", "Loading applications…"));
    try {
      const result = await callApi("listEmeraldGamesApplications", adminCredentials);
      allApplications = Array.isArray(result.applications) ? result.applications : [];
      renderApplications();
      setMessage(message, `Administrator verified. ${allApplications.length} pending application(s) loaded.`, "success");
    } catch (error) {
      allApplications = [];
      renderApplications();
      setMessage(message, error.message || "Applications could not be loaded.", "error");
    } finally {
      refreshButton.disabled = false;
      refreshButton.textContent = "Refresh applications";
    }
  }

  async function decide(item, decision, card, actions) {
    if (!adminCredentials) {
      setMessage(message, "Your administrator session has ended. Verify again to continue.", "error");
      return;
    }
    const buttons = [...actions.querySelectorAll("button")];
    buttons.forEach(button => { button.disabled = true; });
    try {
      const result = await callApi("reviewEmeraldGamesApplication", {
        ...adminCredentials,
        applicationId: item.id,
        decision
      });
      card.remove();
      allApplications = allApplications.filter(application => application.id !== item.id);
      count.textContent = String(allApplications.length);
      if (!applicationList.querySelector(".application-card")) renderApplications();
      setMessage(message, result.message || "Application updated.", "success");
    } catch (error) {
      setMessage(message, error.message || "The application could not be updated.", "error");
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  adminLoginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("loadButton");
    const staffId = byId("staffId").value.trim();
    const staffPassword = byId("staffPassword").value;
    if (!staffId || !staffPassword) {
      setMessage(message, "Enter your staff ID and password.", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Verifying administrator…";
    try {
      const credentials = { staffId, staffPassword };
      const result = await callApi("listEmeraldGamesApplications", credentials);
      adminCredentials = credentials;
      allApplications = Array.isArray(result.applications) ? result.applications : [];
      byId("staffPassword").value = "";
      byId("adminLoginPanel").hidden = true;
      workspace.hidden = false;
      byId("verifiedStaff").textContent = `Verified staff account: ${staffId}`;
      renderApplications();
      setMessage(message, `Administrator verified. ${allApplications.length} pending application(s) loaded.`, "success");
    } catch (error) {
      setMessage(message, error.message || "Administrator verification failed.", "error");
    } finally {
      button.disabled = false;
      button.textContent = "Verify administrator";
    }
  });

  byId("refreshButton").addEventListener("click", loadApplications);
  byId("signOutButton").addEventListener("click", () => {
    adminCredentials = null;
    allApplications = [];
    byId("staffId").value = "";
    byId("staffPassword").value = "";
    workspace.hidden = true;
    byId("adminLoginPanel").hidden = false;
    applicationList.replaceChildren();
    count.textContent = "0";
    setMessage(message, "Administrator verification cleared from this page.", "success");
  });
  search?.addEventListener("input", renderApplications);
  byId("testConnectionButton")?.addEventListener("click", checkBackend);
  checkBackend();
}
