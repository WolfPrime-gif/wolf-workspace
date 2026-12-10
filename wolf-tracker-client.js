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
  return String(identifier || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .slice(0, 60) || "";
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

//AI CHATS RECORD COLLECTOR//
function getChatCountForTracker() {
  let cumulativeTurns = 0;
  let sessionCount = 0;
  const resolvedUserId =
    (typeof activeUserId !== "undefined" && activeUserId) ||
    (typeof window !== "undefined" && window.activeUserId) ||
    (typeof getActiveWorkspaceUser === "function" && getActiveWorkspaceUser()) ||
    (typeof getCurrentUserId === "function" && getCurrentUserId()) ||
    (typeof getWolfTrackerSession === "function" && getWolfTrackerSession().userId) ||
    "";

  if (resolvedUserId) {
    const safeUser = String(resolvedUserId).trim().toLowerCase();
    const turnsKey = `wolf_${safeUser}_ai_turns`;
    const aiTurnsCount = Number(localStorage.getItem(turnsKey) || 0) || 0;
    if (!Number.isNaN(aiTurnsCount)) {
      cumulativeTurns = Math.max(cumulativeTurns, aiTurnsCount);
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();

      if (lower.includes("ai_turns") || lower.includes("chat_turns")) {
        const val = Number(localStorage.getItem(k) || 0);
        if (!Number.isNaN(val)) cumulativeTurns = Math.max(cumulativeTurns, val);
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

//UPLOADED STUFF TO AI CHATS COUNT TRACKER//
function getLibraryTrackerTotalKey(userId = "") {
  const activeUser =
    userId ||
    (typeof getWolfTrackerSession === "function" && getWolfTrackerSession().userId) ||
    (typeof getLibraryUserId === "function" ? getLibraryUserId() : "") ||
    (typeof getCurrentUserId === "function" ? getCurrentUserId() : "") ||
    (typeof getActiveWorkspaceUser === "function" ? getActiveWorkspaceUser() : "");
  const safeUser = String(activeUser || "").trim().toLowerCase();
  if (!safeUser) return "";
  return `wolf_${safeUser}_library_total`;
}

function incrementLibraryTrackerCount(addedCount = 1, userId = "") {
  const addNum = Math.max(0, Number(addedCount) || 0);
  const key = getLibraryTrackerTotalKey(userId);
  if (!key) return 0;
  const current = Number(localStorage.getItem(key) || 0) || 0;
  const next = current + addNum;
  localStorage.setItem(key, String(next));
  return next;
}

function normalizeUserSlug(rawUser = "") {
  return String(rawUser || "")
    .trim()
    .toLowerCase()
    .replace(/[@.]/g, "_");
}

function readCumulativeLibraryCountFromStorage(userId = "") {
  if (typeof getCumulativeLibraryCount === "function") {
    const externalVal = Number(getCumulativeLibraryCount(userId) || 0) || 0;
    if (externalVal > 0) return externalVal;
  }

  const rawLower = String(userId || "").trim().toLowerCase();
  const slug = normalizeUserSlug(rawLower);
  const prefix = rawLower ? rawLower.split("@")[0] : "";
  let best = 0;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();

      const isCumulativeKey =
        lower.includes("library_total") || lower.includes("library_cumulative_count");
      const isUploadedFilesKey = lower.startsWith("wolf_ai_uploaded_files__");

      if (!isCumulativeKey && !isUploadedFilesKey) continue;

      const matchesUser =
        !slug ||
        lower.includes(slug) ||
        lower.includes(rawLower) ||
        (prefix && lower.includes(prefix));

      if (!matchesUser) continue;

      const rawVal = localStorage.getItem(k);
      if (!rawVal) continue;

      if (isCumulativeKey) {
        const val = Number(rawVal || 0);
        if (!Number.isNaN(val)) best = Math.max(best, val);
      } else if (isUploadedFilesKey) {
        try {
          const parsed = JSON.parse(rawVal);
          if (Array.isArray(parsed)) {
            best = Math.max(best, parsed.length);
          }
        } catch {
          // Ignore malformed JSON
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return best;
}

function getLibraryCountForTracker(trackerUserId = "") {
  const candidates = [
    trackerUserId,
    typeof getLibraryUserId === "function" ? getLibraryUserId() : "",
    typeof getCurrentUserId === "function" ? getCurrentUserId() : "",
    typeof getActiveWorkspaceUser === "function" ? getActiveWorkspaceUser() : "",
    typeof window !== "undefined" && window.activeUserId ? window.activeUserId : "",
  ].filter(Boolean);

  let cumulativeCount = 0;
  for (const id of candidates) {
    cumulativeCount = Math.max(cumulativeCount, readCumulativeLibraryCountFromStorage(id));
  }

  const fallbackCount =
    typeof readCollectionFromKeyOrGlobal === "function"
      ? readCollectionFromKeyOrGlobal(
          typeof window.libraryItems !== "undefined" ? window.libraryItems : null,
          "library"
        )
      : 0;

  const count = Math.max(cumulativeCount, fallbackCount);

  // Persist the highest observed count to wolf_<user>_library_total so deletions never lower it
  const primaryUser = normalizeUserSlug(candidates[0] || "");
  if (primaryUser && count > 0) {
    const totalKey = `wolf_${primaryUser}_library_total`;
    const prevSaved = Number(localStorage.getItem(totalKey) || 0) || 0;
    if (count > prevSaved) {
      localStorage.setItem(totalKey, String(count));
    }
  }

  if (typeof trackerLog === "function") {
    trackerLog(
      "LIBRARY_COUNT",
      JSON.stringify({ cumulativeCount, fallbackCount, count })
    );
  }
  return count;
}

function collectWorkspaceProgress() {
  const trackerSession =
    typeof getWolfTrackerSession === "function" ? getWolfTrackerSession() : {};
  const userId = trackerSession && trackerSession.userId ? trackerSession.userId : "";

  const projects = readCollectionFromKeyOrGlobal(
    typeof window.projects !== "undefined" ? window.projects : null,
    "projects"
  );

  const notebooks = getNotebookCountForTracker();
  const library = getLibraryCountForTracker(userId);
  const chats =
    typeof getChatCountForTracker === "function"
      ? getChatCountForTracker(userId)
      : readCollectionFromKeyOrGlobal(
          typeof window.chats !== "undefined" ? window.chats : null,
          "chats"
        );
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
  if (!userId || !sessionId) {
    trackerWarn("HEARTBEAT_SKIP", "Missing wolf_tracker_user_id or wolf_tracker_session_id");
    return;
  }

  const sentUserId = userId;
  const sentSessionId = sessionId;

  const metrics = collectWorkspaceProgress();
  trackerLog("COLLECT_METRICS", JSON.stringify(metrics));

  try {
    const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: sentUserId,
        session_id: sentSessionId,
        event_label: eventLabel,
        ...metrics
      })
    });

    trackerLog("HEARTBEAT_HTTP", { status: res.status, ok: res.ok });
    if (!res.ok) return;

    const data = await res.json();
    trackerLog("HEARTBEAT_RESPONSE", data);

    const currentSession = getWolfTrackerSession();
    const isStaleHeartbeat =
      currentSession.userId !== sentUserId ||
      (sentSessionId && currentSession.sessionId && currentSession.sessionId !== sentSessionId);

    if (isStaleHeartbeat) {
      console.warn("[WOLF-AUTH] Ignoring stale heartbeat response:", {
        sentSessionId,
        currentSessionId: currentSession.sessionId,
        data
      });
      return;
    }

    if (data.allowed === false) {
      console.warn("[WOLF-AUTH] Heartbeat rejected session (allowed: false):", data);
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
  if (typeof forceShowLoginScreen === "function") {
    forceShowLoginScreen();
  } else if (typeof showOnlyMainView === "function") {
    showOnlyMainView("loginView");
  }
}

async function forceSignOutLocalUser(message = "Your session was ended by an administrator.") {
  console.warn("[WOLF-AUTH] forceSignOutLocalUser invoked:", message, new Error().stack);
  stopTrackerHeartbeat();
  clearWolfTrackerSession();

  try {
    sessionStorage.setItem("wolf_logged_out", "true");
    localStorage.removeItem("wolf_current_user");
    localStorage.removeItem("wolf_tracker_quotas");
    localStorage.removeItem("wolf_active_user");
  } catch (_) {}

  if (typeof projects !== "undefined") projects = [];
  if (typeof trashBin !== "undefined") trashBin = [];
  if (typeof activeProjectId !== "undefined") activeProjectId = null;

  try {
    if (typeof auth !== "undefined" && auth && typeof auth.signOut === "function") {
      await auth.signOut();
    }
  } catch (_) {}

  showForcedLogoutNotice(message);
}

async function notifyTrackerSignup({ name, email }) {
  const userId = makeTrackerUserId(email || name);
  if (!userId) return;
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
  stopTrackerHeartbeat();
  const userId = makeTrackerUserId(email || name);
  if (!userId) {
    throw new Error("Missing verified user email for tracker login.");
  }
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

//QUOTAS CONTROLLER//
const QUOTA_STORAGE_KEY = "wolf_tracker_quotas";

function saveWolfTrackerQuotas(quotas) {
  try {
    if (quotas && typeof quotas === "object") {
      localStorage.setItem(QUOTA_STORAGE_KEY, JSON.stringify(quotas));
    }
  } catch (_) {}
}

function getWolfTrackerQuotas() {
  try {
    const raw = localStorage.getItem(QUOTA_STORAGE_KEY);
    return raw ? JSON.parse(raw) : { max_chats: null, max_library: null };
  } catch (_) {
    return { max_chats: null, max_library: null };
  }
}

function checkWolfQuota(kind, nextCount) {
  const quotas = getWolfTrackerQuotas();
  if (kind === "chats" && typeof quotas.max_chats === "number" && quotas.max_chats > 0) {
    if (nextCount > quotas.max_chats) {
      return {
        allowed: false,
        message: `AI chat quota reached (${quotas.max_chats} max). Contact an administrator to increase your limit.`,
      };
    }
  }
  if (kind === "library" && typeof quotas.max_library === "number" && quotas.max_library > 0) {
    if (nextCount > quotas.max_library) {
      return {
        allowed: false,
        message: `Library upload quota reached (${quotas.max_library} max). Contact an administrator to increase your limit.`,
      };
    }
  }
  return { allowed: true, message: "" };
}

window.checkWolfQuota = checkWolfQuota;
window.getWolfTrackerQuotas = getWolfTrackerQuotas;

//LIVE UPDATE BANNER CONTROLLER//
const DISMISSED_ANNOUNCEMENT_KEY = "wolf_dismissed_announcement_id";

function getDismissedAnnouncementId() {
  try {
    return sessionStorage.getItem(DISMISSED_ANNOUNCEMENT_KEY) || "";
  } catch (_) {
    return "";
  }
}

function setDismissedAnnouncementId(id) {
  try {
    if (id) sessionStorage.setItem(DISMISSED_ANNOUNCEMENT_KEY, id);
  } catch (_) {}
}

function renderWolfAnnouncementBanner(announcement) {
  let banner = document.getElementById("wolfAnnouncementBanner");
  const isActive = Boolean(announcement && announcement.active && announcement.message);
  const isDismissed = isActive && announcement.id && announcement.id === getDismissedAnnouncementId();

  if (!isActive || isDismissed) {
    if (banner) banner.remove();
    return;
  }

  if (!banner) {
    banner = document.createElement("div");
    banner.id = "wolfAnnouncementBanner";
    banner.setAttribute("role", "status");
    document.body.prepend(banner);
  }

  const level = ["info", "warning", "critical"].includes(announcement.level)
    ? announcement.level
    : "info";

  banner.className = `wolf-announcement-banner wolf-announcement-${level}`;
  banner.innerHTML = `
    <span class="wolf-announcement-text">${escapeAnnouncementHtml(announcement.message)}</span>
    <button type="button" class="wolf-announcement-close" aria-label="Dismiss announcement">&times;</button>
  `;

  banner.querySelector(".wolf-announcement-close")?.addEventListener("click", () => {
    if (announcement.id) setDismissedAnnouncementId(announcement.id);
    banner.remove();
  });
}

function escapeAnnouncementHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function startWolfAnnouncementStream() {
  if (window._wolfAnnouncementEs) {
    window._wolfAnnouncementEs.close();
  }
  const streamUrl = `${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/stream`;
  const es = new EventSource(streamUrl);
  window._wolfAnnouncementEs = es;

  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload && "announcement" in payload) {
        renderWolfAnnouncementBanner(payload.announcement);
      }
    } catch (_) {}
  };
}

document.addEventListener("DOMContentLoaded", () => {
  startWolfAnnouncementStream();
});
