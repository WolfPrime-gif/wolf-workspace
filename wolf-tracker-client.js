// ==========================================
// 🐺 WOLF WORKSPACE -> TRACKER CONNECTOR
// ==========================================

const WOLF_TRACKER_CLIENT = {
  API_BASE_URL: "http://127.0.0.1:8000", // Change to your hosted backend URL when deployed
  HEARTBEAT_MS: 20000,
  _timer: null
};

function getWolfTrackerSession() {
  return {
    userId: localStorage.getItem("wolf_tracker_user_id") || "",
    sessionId: localStorage.getItem("wolf_tracker_session_id") || ""
  };
}

function saveWolfTrackerSession(userId, sessionId) {
  if (userId) localStorage.setItem("wolf_tracker_user_id", userId);
  if (sessionId) localStorage.setItem("wolf_tracker_session_id", sessionId);
}

function clearWolfTrackerSession() {
  localStorage.removeItem("wolf_tracker_user_id");
  localStorage.removeItem("wolf_tracker_session_id");
}

function makeTrackerUserId(identifier) {
  return String(identifier || "guest")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .slice(0, 60) || "guest";
}

// Gather user progress safely from existing globals or localStorage
function collectWorkspaceProgress() {
  const countOf = (arr, fallbackKey) => {
    if (Array.isArray(arr)) return arr.length;
    try {
      const raw = localStorage.getItem(fallbackKey);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === "object") return Object.keys(parsed).length;
    } catch (_) {}
    return 0;
  };

  const projects = countOf(
    typeof window.projects !== "undefined" ? window.projects : null,
    "wolf_projects"
  );
  const notebooks = countOf(
    typeof window.notebooks !== "undefined" ? window.notebooks : null,
    "wolf_notebooks"
  );
  const library = countOf(
    typeof window.libraryItems !== "undefined" ? window.libraryItems : null,
    "wolf_library"
  );
  const chats = countOf(
    typeof window.chats !== "undefined" ? window.chats : null,
    "wolf_chats"
  );

  // Simple 0-100 progress score based on workspace activity
  const rawScore =
    projects * 15 + notebooks * 10 + library * 8 + chats * 5;
  const progress = Math.min(100, rawScore);

  return { projects, notebooks, library, chats, progress };
}

function showForcedLogoutNotice(message) {
  const loginForm = document.getElementById("loginForm");
  if (loginForm && typeof showLoginFeedback === "function") {
    showLoginFeedback(loginForm, message, "error");
  }
  if (typeof showOnlyMainView === "function") {
    showOnlyMainView("loginView");
  }
}

async function forceSignOutLocalUser(message = "Your session was ended by an administrator.") {
  stopTrackerHeartbeat();
  clearWolfTrackerSession();
  localStorage.removeItem("wolf_current_user");

  try {
    if (typeof auth !== "undefined" && auth && typeof auth.signOut === "function") {
      await auth.signOut();
    }
  } catch (_) {}

  showForcedLogoutNotice(message);
}

async function notifyTrackerSignup({ name, email }) {
  const userId = makeTrackerUserId(email || name);
  try {
    const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        name: name || email || userId,
        email: email || ""
      })
    });
    if (res.ok) {
      const data = await res.json();
      saveWolfTrackerSession(userId, data.session_id || "");
    }
  } catch (err) {
    console.warn("Tracker signup sync skipped (backend offline):", err);
  }
}

async function notifyTrackerLogin({ name, email }) {
  const userId = makeTrackerUserId(email || name);
  const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: userId,
      name: name || email || userId,
      email: email || ""
    })
  });

  if (res.status === 403) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.detail || "This account has been suspended.");
  }

  if (!res.ok) {
    throw new Error(`Tracker login failed (HTTP ${res.status})`);
  }

  const data = await res.json();
  saveWolfTrackerSession(userId, data.session_id || "");
  startTrackerHeartbeat();
  return data;
}

async function sendTrackerHeartbeat() {
  const { userId, sessionId } = getWolfTrackerSession();
  if (!userId) return;

  const metrics = collectWorkspaceProgress();

  try {
    const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        session_id: sessionId,
        ...metrics
      })
    });

    if (!res.ok) return;
    const data = await res.json();

    if (data.allowed === false) {
      const msg =
        data.reason === "suspended"
          ? "Your account has been suspended by an administrator."
          : "You have been logged out by an administrator.";
      await forceSignOutLocalUser(msg);
    }
  } catch (err) {
    // Keep workspace usable if local backend is temporarily stopped
    console.warn("Tracker heartbeat paused (backend unreachable):", err);
  }
}

function startTrackerHeartbeat() {
  stopTrackerHeartbeat();
  sendTrackerHeartbeat();
  WOLF_TRACKER_CLIENT._timer = setInterval(
    sendTrackerHeartbeat,
    WOLF_TRACKER_CLIENT.HEARTBEAT_MS
  );
}

function stopTrackerHeartbeat() {
  if (WOLF_TRACKER_CLIENT._timer) {
    clearInterval(WOLF_TRACKER_CLIENT._timer);
    WOLF_TRACKER_CLIENT._timer = null;
  }
}
