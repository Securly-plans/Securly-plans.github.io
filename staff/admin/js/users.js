import { db } from "../../../js/firebase.js";

import {
  collection,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

function makeText(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text == null ? "" : String(text);
  return element;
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
