// ==========================================
// 🐺 WOLF WORKSPACE -> TRACKER CONNECTOR
// ==========================================

const WOLF_TRACKER_CLIENT = {
  API_BASE_URL: "http://127.0.0.1:8000", // Change to your hosted backend URL when deployed
  HEARTBEAT_MS: 20000,
  _timer: null
};

const TRACKER_DEBUG = true;

function trackerLog(step, detail = "") {
  if (!TRACKER_DEBUG) return;
  console.log(`[WOLF-TRACE][CLIENT][${step}]`, detail);
}

function trackerWarn(step, detail = "") {
  console.warn(`[WOLF-TRACE][CLIENT][${step}]`, detail);
}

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
// ==========================================
// 📊 WORKSPACE PROJECTS, TASKS & PROGRESS SYNC
// ==========================================

function readCollectionCount(candidates = []) {
  for (const item of candidates) {
    if (Array.isArray(item)) return item.length;
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.keys(item).length;
    }
    if (typeof item === "string") {
      try {
        const raw = localStorage.getItem(item);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.length;
        if (parsed && typeof parsed === "object") return Object.keys(parsed).length;
      } catch (_) {}
    }
  }
  return 0;
}

function readTaskStats() {
  const sources = [
    typeof window.tasks !== "undefined" ? window.tasks : null,
    typeof window.wolfTasks !== "undefined" ? window.wolfTasks : null,
    "wolf_tasks",
    "tasks"
  ];

  for (const src of sources) {
    let list = null;
    if (Array.isArray(src)) {
      list = src;
    } else if (typeof src === "string") {
      try {
        const raw = localStorage.getItem(src);
        const parsed = raw ? JSON.parse(raw) : null;
        if (Array.isArray(parsed)) list = parsed;
      } catch (_) {}
    }

    if (Array.isArray(list)) {
      const totalTasks = list.length;
      const completedTasks = list.filter(
        (t) => t && (t.completed === true || t.done === true || t.status === "done" || t.status === "completed")
      ).length;
      return { totalTasks, completedTasks };
    }
  }

  return { totalTasks: 0, completedTasks: 0 };
}
function getNamespacedKey(baseName) {
  if (typeof getUserStorageKey === "function") {
    try {
      return getUserStorageKey(baseName);
    } catch (_) {}
  }
  return baseName;
}

function readCollectionFromKeyOrGlobal(globalVal, baseKey) {
  if (Array.isArray(globalVal)) return globalVal.length;
  if (globalVal && typeof globalVal === "object") {
    return Object.keys(globalVal).length;
  }

  const keysToTry = [getNamespacedKey(baseKey), `wolf_${baseKey}`, baseKey];
  for (const k of keysToTry) {
    if (!k) continue;
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === "object") {
        return Object.keys(parsed).length;
      }
    } catch (_) {}
  }
  return 0;
}

//PROJECT AND TASKS COLLECTOR//
function getProjectListForTracker() {
  if (Array.isArray(window.projects)) return window.projects;
  if (typeof projects !== "undefined" && Array.isArray(projects)) return projects;

  try {
    const key = getNamespacedKey("projects");
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}
function readTaskStatsFromProjects() {
  const list = getProjectListForTracker();
  let totalTasks = 0;
  let completedTasks = 0;

  for (const proj of list) {
    if (!proj || !Array.isArray(proj.tasks)) continue;
    for (const t of proj.tasks) {
      if (!t) continue;
      totalTasks += 1;
      if (
        t.completed === true ||
        t.done === true ||
        t.status === "completed" ||
        t.status === "done"
      ) {
        completedTasks += 1;
      }
    }
  }

  return { projectsCount: list.length, totalTasks, completedTasks };
}

//NOTEBOOK COLLECTION//
function extractCountFromParsed(parsed) {
  if (Array.isArray(parsed)) return parsed.length;
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.notebooks)) return parsed.notebooks.length;
    if (Array.isArray(parsed.collections)) return parsed.collections.length;
    if (Array.isArray(parsed.items)) return parsed.items.length;
  }
  return null;
}

function getNotebookCountForTracker() {
  const candidates = [];

  const fn =
    typeof window.getNotebooksCacheKey === "function"
      ? window.getNotebooksCacheKey
      : window.parent &&
          window.parent !== window &&
          typeof window.parent.getNotebooksCacheKey === "function"
        ? window.parent.getNotebooksCacheKey
        : null;

  let directKey = null;
  if (fn) {
    try {
      directKey = fn();
    } catch (err) {
      trackerWarn("NB_DIRECT_KEY_ERR", String(err));
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();
      if (lower.includes("chatmeta")) continue;

      if (k === directKey || lower.includes("notebook") || lower.includes("_nb")) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          const count = extractCountFromParsed(parsed);
          if (typeof count === "number") {
            let latestTime = 0;
            if (Array.isArray(parsed)) {
              for (const entry of parsed) {
                const t = Date.parse(entry?.updated_at || entry?.created_at || 0);
                if (!Number.isNaN(t) && t > latestTime) latestTime = t;
              }
            }
            candidates.push({
              key: k,
              isDirect: k === directKey,
              count,
              latestTime,
              rawLen: raw.length,
            });
          }
        } catch (_) {}
      }
    }
  } catch (err) {
    trackerWarn("NB_SCAN_ERR", String(err));
  }

  trackerLog("NB_CANDIDATES", JSON.stringify(candidates));

  if (candidates.length > 0) {
    // Prefer direct key if it exists, or highest latestTime / rawLen among matching keys
    candidates.sort((a, b) => {
      if (a.isDirect !== b.isDirect) return a.isDirect ? -1 : 1;
      if (b.latestTime !== a.latestTime) return b.latestTime - a.latestTime;
      return b.rawLen - a.rawLen;
    });
    return candidates[0].count;
  }

  return readCollectionFromKeyOrGlobal(
    typeof window.notebooks !== "undefined" ? window.notebooks : null,
    "notebooks"
  );
}

//AI CHATS COUNTS TRACKER//
function getChatCountForTracker(trackerUserId = "") {
  const candidateUsers = new Set(
    [
      trackerUserId = "",
      typeof getActiveWorkspaceUser === "function" ? getActiveWorkspaceUser() : "",
      typeof activeUserId !== "undefined" ? activeUserId : "",
    ]
      .filter(Boolean)
      .map((u) => String(u).trim().toLowerCase())
  );

  let cumulativeTurns = 0;
  let sessionCount = 0;

  for (const u of candidateUsers) {
    const val = Number(localStorage.getItem(`wolf_${u}_ai_turns`) || 0) || 0;
    cumulativeTurns = Math.max(cumulativeTurns, val);
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();

      if (lower.includes("ai_turns") || lower.includes("chat_turns")) {
        const matchesUser =
          candidateUsers.size === 0 ||
          Array.from(candidateUsers).some((u) => lower.includes(u));
        if (!matchesUser) continue;

        const val = Number(localStorage.getItem(k) || 0);
        if (!Number.isNaN(val)) {
          cumulativeTurns = Math.max(cumulativeTurns, val);
        }
      } else if (lower.includes("sessions") || lower.includes("chatmeta")) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          sessionCount = Math.max(sessionCount, parsed.length);
        } else if (parsed && typeof parsed === "object") {
          sessionCount = Math.max(sessionCount, Object.keys(parsed).length);
        }
      }
    }
  } catch (err) {
    trackerWarn("CHAT_SCAN_ERR", String(err));
  }

  const count = Math.max(cumulativeTurns, sessionCount);
  trackerLog("CHAT_COUNT", JSON.stringify({ cumulativeTurns, sessionCount, count }));
  return count;
}

function collectWorkspaceProgress() {
  const { userId } =
    typeof getWolfTrackerSession === "function" ? getWolfTrackerSession() : {};

  const projects = readCollectionFromKeyOrGlobal(
    typeof window.projects !== "undefined" ? window.projects : null,
    "projects"
  );

  const notebooks = getNotebookCountForTracker();
  const library = readCollectionFromKeyOrGlobal(
    typeof window.libraryItems !== "undefined" ? window.libraryItems : null,
    "library"
  );
  const chats = getChatCountForTracker(userId);
  const { projectsCount, totalTasks, completedTasks } = readTaskStatsFromProjects();

  const score =
    projects * 15 +
    totalTasks * 6 +
    completedTasks * 8 +
    notebooks * 10 +
    library * 7 +
    chats * 4;
  const progress = Math.min(100, score);

  const metrics = {
    projects,
    tasks: totalTasks,
    completedTasks,
    notebooks,
    library,
    chats,
    progress,
  };

  trackerLog("COLLECT_METRICS", metrics);
  return metrics;
}


async function sendTrackerHeartbeat(eventLabel = "") {
  const { userId, sessionId } = getWolfTrackerSession();
  if (!userId) {
    trackerWarn("HEARTBEAT_SKIP", "Missing wolf_tracker_user_id in localStorage");
    return;
  }

  const metrics = collectWorkspaceProgress();
  trackerLog("COLLECT_METRICS", JSON.stringify(metrics));

  try {
    const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        session_id: sessionId,
        event_label: eventLabel,
        ...metrics
      })
    });

    trackerLog("HEARTBEAT_HTTP", { status: res.status, ok: res.ok });
    if (!res.ok) return;

    const data = await res.json();
    trackerLog("HEARTBEAT_RESPONSE", data);

    if (data.allowed === false) {
      const msg =
        data.reason === "suspended"
          ? "Your account has been suspended by an administrator."
          : "You have been logged out by an administrator.";
      await forceSignOutLocalUser(msg);
    }
  } catch (err) {
    trackerWarn("HEARTBEAT_ERROR", err);
  }
}

// Call this whenever a project, task, notebook, library item, or chat changes
async function syncWorkspaceActivity(eventLabel = "") {
  if (typeof sendTrackerHeartbeat === "function") {
    await sendTrackerHeartbeat(eventLabel);
  }
}

window.syncWorkspaceActivity = syncWorkspaceActivity;
window.sendTrackerHeartbeat = sendTrackerHeartbeat;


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
