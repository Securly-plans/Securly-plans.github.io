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

    if (!username || !password) {
        alert("Enter a username and password.");
        return;
    }
    if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
        alert("Username must be 3–24 characters and use letters, numbers, dots, underscores, or hyphens.");
        return;
    }
    if (password.length < 8) {
        alert("Password must be at least 8 characters.");
        return;
    }
    if (reason.length < 10) {
        alert("Please briefly explain why you would like an Emerald Games account.");
        return;
    }

    try {
        const config = await getSystemConfig();
        if (config.globalLock === true) {
            alert("Account requests are temporarily disabled by administrators.");
            return;
        }
        if (config.loginDisabled === true) {
            alert("Account requests are currently disabled by administrators.");
            return;
        }

        const usernameLower = username.toLowerCase();
        const [exactMatches, normalizedMatches] = await Promise.all([
            getDocs(query(collection(db, "users"), where("username", "==", username))),
            getDocs(query(collection(db, "users"), where("usernameLower", "==", usernameLower)))
        ]);
        const matchingDocs = new Map();
        exactMatches.forEach(item => matchingDocs.set(item.id, item));
        normalizedMatches.forEach(item => matchingDocs.set(item.id, item));

        if (matchingDocs.size) {
            const existing = [...matchingDocs.values()][0].data();
            alert(existing.accountStatus === "pending"
                ? "An account request for that username is already awaiting review."
                : "That username is already in use. Please choose another.");
            return;
        }

        const passwordHash = await hashPassword(password);
        const now = Date.now();

        // Request records use the existing users collection, but remain locked
        // and cannot authenticate until an administrator approves them.
        await addDoc(collection(db, "users"), {
            username,
            usernameLower,
            passwordHash,
            role: "user",
            locked: true,
            accountStatus: "pending",
            applicationReason: reason,
            created: now,
            lastUpdated: now,
            requestSubmittedAt: now
        });

        const passwordInput = document.getElementById("pass");
        const reasonInput = document.getElementById("requestReason");
        if (passwordInput) passwordInput.value = "";
        if (reasonInput) reasonInput.value = "";
        const panel = document.getElementById("requestPanel");
        if (panel) panel.hidden = true;

        alert("Your Emerald Games account request was submitted. You can sign in after an administrator approves it.");
    } catch (err) {
        console.error("Account request failed:", err);
        alert("Your account request could not be submitted. Please try again.");
    }
}

/* ---------------- LOGIN ---------------- */ 
async function login(username, password) {
    username = String(username || "").trim();
    if (!username || !password) return alert("Enter both your username and password."); 
    try { 
        const config = await getSystemConfig(); 
        // 🔴 GLOBAL LOCK OVERRIDE 
        if (config.globalLock === true) { 
            return alert("System locked by administrators"); 
        } 
        // 🔒 LOGIN DISABLED CHECK 
        if (config.loginDisabled === true) { 
            return alert("Login is currently disabled by administrators"); 
        } 
        const passwordHash = await hashPassword(password); 
        const q = query( 
            collection(db, "users"), 
            where("username", "==", username), 
            where("passwordHash", "==", passwordHash) 
        ); 
        const snap = await getDocs(q); 
        if (snap.empty) return alert("Invalid login"); 
        const userDoc = snap.docs[0]; 
        const data = userDoc.data(); 
        if (data.accountStatus === "pending") {
            const submittedAt = Number(data.requestSubmittedAt || data.created || 0);
            const sevenDays = 7 * 24 * 60 * 60 * 1000;

            // Keep the original seven-day fallback without a separate server:
            // an overdue request is unlocked on the first later sign-in attempt.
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
                return alert("Your account request is awaiting administrator approval.");
            }
        }
        if (data.accountStatus === "denied") {
            return alert("Your account request was not approved.");
        }
        if (data.locked) return alert("Account locked"); 

        localStorage.setItem("loggedIn", "true"); 
        localStorage.setItem("username", data.username); 
        localStorage.setItem("role", data.role || "user"); 

        // Set specific userID based on username
        if (data.username === "Securly-plans") {
            localStorage.setItem("userID", "no3iltjq4tByBTz4WRdD");
        } else if (data.username === "Wmonroe01") {
            localStorage.setItem("userID", "M7ab5EUHvvkmERw9ZwvK");
        }

        await updateDoc(doc(db, "users", userDoc.id), { lastLogin: Date.now() }); 
        window.location.href = "home.html"; 
    } catch (err) { 
        console.error(err); 
        alert("Login failed"); 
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
    const requestSubmit = document.getElementById("requestSubmitBtn");
    const requestCancel = document.getElementById("cancelRequestBtn");
    const requestPanel = document.getElementById("requestPanel");
    const usernameInput = document.getElementById("user");
    const passwordInput = document.getElementById("pass");
    const reasonInput = document.getElementById("requestReason");

    if (loginBtn) {
        loginBtn.onclick = () => login(usernameInput.value, passwordInput.value);
    }
    if (requestToggle && requestPanel) {
        requestToggle.onclick = () => {
            requestPanel.hidden = !requestPanel.hidden;
            if (!requestPanel.hidden) reasonInput?.focus();
        };
    }
    if (requestSubmit) {
        requestSubmit.onclick = () => requestAccount(
            usernameInput.value,
            passwordInput.value,
            reasonInput?.value || ""
        );
    }
    if (requestCancel && requestPanel) {
        requestCancel.onclick = () => { requestPanel.hidden = true; };
    }

    [usernameInput, passwordInput].filter(Boolean).forEach(input => {
        input.addEventListener("keydown", event => {
            if (event.key === "Enter") login(usernameInput.value, passwordInput.value);
        });
    });
}
window.addEventListener("DOMContentLoaded", initAuthUI);
