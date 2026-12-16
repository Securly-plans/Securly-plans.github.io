console.log("js/auth.js LOADED."); 
import { collection, addDoc, query, where, getDocs, updateDoc, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js"; 
import { db } from "./firebase.js"; 

/* ================= SYSTEM LOCK CHECK ================= */ 
async function getSystemConfig() { 
    try { 
        const snap = await getDoc(doc(db, "system", "config")); 
        if (!snap.exists()) { 
            return { loginDisabled: false, globalLock: false }; 
        } 
        return snap.data(); 
    } catch (err) { 
        console.error("System config fetch failed:", err); 
        // fail open (safer for uptime) 
        return { loginDisabled: false, globalLock: false }; 
    } 
} 

/* ---------------- PASSWORD HASH ---------------- */ 
async function hashPassword(password) { 
    const msgUint8 = new TextEncoder().encode(password); 
    const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8); 
    const hashArray = Array.from(new Uint8Array(hashBuffer)); 
    return hashArray.map(b => b.toString(16).padStart(2, "0")).join(""); 
} 

/* ---------------- ACCOUNT REQUEST ---------------- */
async function requestAccount(username, password, reason) {
    username = String(username || "").trim();
    reason = String(reason || "").trim();

    if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
        alert("Username must be 3–24 characters and use letters, numbers, dots, underscores, or hyphens.");
        return false;
    }
    if (!password || password.length < 8) {
        alert("Password must be at least 8 characters.");
        return false;
    }
    if (reason.length < 10) {
        alert("Please briefly explain why you would like an Emerald Games account.");
        return false;
    }

    try {
        const config = await getSystemConfig();
        if (config.globalLock === true || config.loginDisabled === true) {
            alert("Account requests are currently disabled by administrators.");
            return false;
        }

        const usernameLower = username.toLowerCase();
        const [exactUsers, normalizedUsers, existingRequests] = await Promise.all([
            getDocs(query(collection(db, "users"), where("username", "==", username))),
            getDocs(query(collection(db, "users"), where("usernameLower", "==", usernameLower))),
            getDocs(query(collection(db, "accountRequests"), where("usernameLower", "==", usernameLower)))
        ]);

        if (!exactUsers.empty || !normalizedUsers.empty) {
            alert("That username already has an Emerald Games account. Please choose another username.");
            return false;
        }

        const pendingRequest = existingRequests.docs.find(item => item.data().status === "pending");
        if (pendingRequest) {
            alert("An account request for that username is already awaiting review.");
            return false;
        }

        const passwordHash = await hashPassword(password);
        const now = Date.now();

        // Requests are stored separately from login accounts. No users document,
        // login session, or redirect is created until an Emerald Games Admin approves.
        await addDoc(collection(db, "accountRequests"), {
            username,
            usernameLower,
            passwordHash,
            applicationReason: reason,
            status: "pending",
            created: now,
            requestSubmittedAt: now,
            lastUpdated: now
        });

        document.getElementById("accountRequestForm")?.reset();
        const modal = document.getElementById("requestModal");
        if (modal) modal.hidden = true;
        const status = document.getElementById("requestStatus");
        if (status) status.textContent = "";
        alert("Your Emerald Games account request was submitted. No account has been created and you have not been signed in. You can sign in after an Emerald Games Admin approves the request.");
        return true;
    } catch (err) {
        console.error("Account request failed:", err);
        const message = err?.code === "permission-denied"
            ? "Firestore rules blocked the account request. The accountRequests collection needs permission for request submission."
            : "Your account request could not be submitted. Please try again.";
        alert(message);
        return false;
    }
}

/* ---------------- LOGIN ---------------- */
async function login(username, password) {
    username = String(username || "").trim();
    if (!username || !password) return alert("Enter both your username and password.");

    try {
        const config = await getSystemConfig();
        if (config.globalLock === true) return alert("System locked by administrators");
        if (config.loginDisabled === true) return alert("Login is currently disabled by administrators");

        const passwordHash = await hashPassword(password);
        const userQuery = query(
            collection(db, "users"),
            where("username", "==", username),
            where("passwordHash", "==", passwordHash)
        );
        const userSnap = await getDocs(userQuery);
        let userDoc = userSnap.empty ? null : userSnap.docs[0];
        let data = userDoc ? userDoc.data() : null;

        // New requests live outside users, so they cannot authenticate as accounts.
        if (!userDoc) {
            const requestSnap = await getDocs(query(
                collection(db, "accountRequests"),
                where("usernameLower", "==", username.toLowerCase())
            ));
            const requestDoc = requestSnap.docs.find(item => item.data().passwordHash === passwordHash);
            if (!requestDoc) return alert("Invalid login");

            const request = requestDoc.data();
            if (request.status === "denied") return alert("Your Emerald Games account request was not approved.");
            if (request.status !== "pending") return alert("Your account request has been processed. Please try signing in again.");

            const submittedAt = Number(request.requestSubmittedAt || request.created || 0);
            const sevenDays = 7 * 24 * 60 * 60 * 1000;
            if (!submittedAt || Date.now() - submittedAt < sevenDays) {
                return alert("Your account request is awaiting Emerald Games Admin approval. You cannot sign in yet.");
            }

            // Preserve the previously requested seven-day automatic approval.
            const now = Date.now();
            const userData = {
                username: request.username,
                usernameLower: request.usernameLower || String(request.username).toLowerCase(),
                passwordHash,
                role: "user",
                locked: false,
                accountStatus: "active",
                reputation: 0,
                created: Number(request.created || now),
                approvedAt: now,
                approvedBy: "automatic-seven-day",
                lastUpdated: now
            };
            const createdUser = await addDoc(collection(db, "users"), userData);
            await updateDoc(doc(db, "accountRequests", requestDoc.id), {
                status: "approved",
                passwordHash: null,
                approvedAt: now,
                approvedBy: "automatic-seven-day",
                lastUpdated: now
            });
            userDoc = { id: createdUser.id };
            data = userData;
        }

        // Older pending records created by the previous request implementation
        // remain locked and are never treated as active before approval.
        if (data.accountStatus === "pending") {
            const submittedAt = Number(data.requestSubmittedAt || data.created || 0);
            const sevenDays = 7 * 24 * 60 * 60 * 1000;
            if (submittedAt && Date.now() - submittedAt >= sevenDays) {
                const approvedAt = Date.now();
                await updateDoc(doc(db, "users", userDoc.id), {
                    accountStatus: "active",
                    locked: false,
                    role: "user",
                    approvedAt,
                    approvedBy: "automatic-seven-day",
                    lastUpdated: approvedAt
                });
                data.accountStatus = "active";
                data.locked = false;
            } else {
                return alert("Your account request is awaiting Emerald Games Admin approval. You cannot sign in yet.");
            }
        }
        if (data.accountStatus === "denied") return alert("Your Emerald Games account request was not approved.");
        if (data.locked) return alert("Account locked");
        if (data.accountStatus && data.accountStatus !== "active") {
            return alert("Your account is not active yet. Please contact an Emerald Games Admin.");
        }

        // Only an existing, approved users record reaches this point.
        localStorage.setItem("loggedIn", "true");
        localStorage.setItem("username", data.username);
        localStorage.setItem("role", data.role || "user");

        if (data.username === "Securly-plans") {
            localStorage.setItem("userID", "no3iltjq4tByBTz4WRdD");
        } else if (data.username === "Wmonroe01") {
            localStorage.setItem("userID", "M7ab5EUHvvkmERw9ZwvK");
        }

        await updateDoc(doc(db, "users", userDoc.id), { lastLogin: Date.now() });
        window.location.href = "home.html";
    } catch (err) {
        console.error("Login failed:", err);
        alert(err?.code === "permission-denied"
            ? "Login was blocked by Firestore permissions."
            : "Login failed. Please try again.");
    }
}

/* ---------------- CHAT HELPERS ---------------- */ 
// Create or get DM chat 
export async function getOrCreateDM(otherUser) { 
    const me = localStorage.getItem("username"); 
    const q = query(collection(db, "chats")); 
    const snap = await getDocs(q); 
    let chat = null; 
    snap.forEach(d => { 
        const data = d.data(); 
        if ( 
            data.members?.includes(me) && 
            data.members?.includes(otherUser) && 
            data.members.length === 2 
        ) { 
            chat = { id: d.id, ...data }; 
        } 
    }); 
    if (chat) return chat.id; 
    const newChat = await addDoc(collection(db, "chats"), { 
        members: [me, otherUser], 
        isGroup: false, 
        createdAt: Date.now(), 
        lastMessage: "" 
    }); 
    return newChat.id; 
} 

// Send message 
export async function sendMessage(chatId, text) { 
    const sender = localStorage.getItem("username"); 
    await addDoc(collection(db, "messages"), { chatId, sender, text, time: Date.now() }); 
    await updateDoc(doc(db, "chats", chatId), { lastMessage: text }); 
} 

/* ---------------- UI ---------------- */
function initAuthUI() {
    const loginBtn = document.getElementById("loginBtn");
    const requestToggle = document.getElementById("signupBtn");
    const requestForm = document.getElementById("accountRequestForm");
    const requestCancel = document.getElementById("cancelRequestBtn");
    const requestModal = document.getElementById("requestModal");
    const usernameInput = document.getElementById("user");
    const passwordInput = document.getElementById("pass");
    const requestUsername = document.getElementById("requestUsername");
    const requestPassword = document.getElementById("requestPassword");
    const reasonInput = document.getElementById("requestReason");
    const requestSubmit = document.getElementById("requestSubmitBtn");

    if (loginBtn) {
        loginBtn.onclick = () => login(usernameInput?.value, passwordInput?.value);
    }

    if (requestToggle && requestModal) {
        requestToggle.onclick = () => {
            // Suppress the legacy auto-redirect while the public request dialog is in use.
            window.accountRequestMode = true;
            requestModal.hidden = false;
            requestUsername?.focus();
        };
    }

    if (requestForm) {
        requestForm.addEventListener("submit", async event => {
            event.preventDefault();
            if (!requestSubmit) return;
            requestSubmit.disabled = true;
            requestSubmit.textContent = "Submitting...";
            try {
                await requestAccount(
                    requestUsername?.value,
                    requestPassword?.value,
                    reasonInput?.value
                );
            } finally {
                requestSubmit.disabled = false;
                requestSubmit.textContent = "Submit Request";
            }
        });
    }

    const closeRequestModal = () => {
        if (requestModal) requestModal.hidden = true;
        window.accountRequestMode = false;
    };
    if (requestCancel) requestCancel.onclick = closeRequestModal;
    if (requestModal) {
        requestModal.addEventListener("click", event => {
            if (event.target === requestModal) closeRequestModal();
        });
    }

    [usernameInput, passwordInput].filter(Boolean).forEach(input => {
        input.addEventListener("keydown", event => {
            if (event.key === "Enter") login(usernameInput.value, passwordInput.value);
        });
    });
}
window.addEventListener("DOMContentLoaded", initAuthUI);
