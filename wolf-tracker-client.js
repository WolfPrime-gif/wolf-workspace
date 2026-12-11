// ==========================================
// 🐺 WOLF WORKSPACE -> TRACKER CONNECTOR
// ==========================================

const DEFAULT_RAILWAY_TRACKER_URL = "https://wolf-workspace-production.up.railway.app";
const DEFAULT_LOCAL_TRACKER_URL = "http://127.0.0.1:8000";

function normalizeTrackerBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  return cleaned;
}

function resolveTrackerApiBaseUrl() {
  // 1. Allow explicit runtime or global override if set before loading
  const explicitOverride =
    (typeof window !== "undefined" &&
      (window.WOLF_TRACKER_API_URL || window.WOLF_API_BASE_URL)) ||
    "";
  if (normalizeTrackerBaseUrl(explicitOverride)) {
    return normalizeTrackerBaseUrl(explicitOverride);
  }

  // 2. If running locally (localhost / 127.0.0.1 / file://), use local FastAPI backend
  if (typeof window !== "undefined" && window.location) {
    const host = String(window.location.hostname || "").toLowerCase();
    const protocol = String(window.location.protocol || "").toLowerCase();

    if (
      protocol === "file:" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0"
    ) {
      return DEFAULT_LOCAL_TRACKER_URL;
    }

    // 3. If frontend is served from the same Railway origin as the backend, use same origin
    if (host.endsWith(".up.railway.app") && window.location.origin) {
      return normalizeTrackerBaseUrl(window.location.origin);
    }
  }

  // 4. Default deployed Railway backend URL
  return DEFAULT_RAILWAY_TRACKER_URL;
}

const WOLF_TRACKER_CLIENT = {
  API_BASE_URL: resolveTrackerApiBaseUrl(),
  HEARTBEAT_MS: 20000,
  _timer: null,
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

let _silentRefreshTimer = null;
window._silentRefreshTimer = _silentRefreshTimer;

function startSilentWorkspaceSync(intervalMs = 12000) {
  stopSilentWorkspaceSync();
  _silentRefreshTimer = setInterval(() => {
    if (typeof window !== "undefined" && typeof window.refreshWorkspaceSilently === "function") {
      window.refreshWorkspaceSilently("interval");
    } else if (typeof refreshWorkspaceSilently === "function") {
      refreshWorkspaceSilently("interval");
    }
  }, intervalMs);
  if (typeof window !== "undefined") {
    window._silentRefreshTimer = _silentRefreshTimer;
  }
}

function stopSilentWorkspaceSync() {
  if (typeof _silentRefreshTimer !== "undefined" && _silentRefreshTimer) {
    clearInterval(_silentRefreshTimer);
    _silentRefreshTimer = null;
  }
  if (typeof window !== "undefined") {
    if (window._silentRefreshTimer) {
      clearInterval(window._silentRefreshTimer);
    }
    window._silentRefreshTimer = null;
  }
}

window.startSilentWorkspaceSync = startSilentWorkspaceSync;
window.stopSilentWorkspaceSync = stopSilentWorkspaceSync;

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

function getProjectListForTracker(explicitUserId = "") {
  const safeUser =
    typeof resolveStrictTrackerUser === "function"
      ? resolveStrictTrackerUser(explicitUserId)
      : "";

  if (!safeUser) {
    return [];
  }

  const scopedKeys = [
    `wolf_${safeUser}_projects`,
    `wolf_workspace_${safeUser}_projects`,
  ];

  for (const key of scopedKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((p) => p && typeof p === "object");
      }
    } catch {
      // Ignore malformed JSON in storage
    }
  }

  // Fallback to window.projects only if no scoped key exists yet and window.projects is an array
  if (typeof window !== "undefined" && Array.isArray(window.projects)) {
    return window.projects.filter((p) => p && typeof p === "object");
  }

  return [];
}

function readTaskStatsFromProjects(explicitUserId = "") {
  const list = getProjectListForTracker(explicitUserId);
  let totalTasks = 0;
  let completedTasks = 0;

  for (const proj of list) {
    if (!proj || !Array.isArray(proj.tasks)) continue;
    for (const t of proj.tasks) {
      if (!t || typeof t !== "object") continue;
      // Ignore soft-deleted/trashed tasks if your schema uses deleted/trashed flags
      if (t.deleted === true || t.trashed === true) continue;

      totalTasks += 1;
      const statusNorm = String(t.status || "").trim().toLowerCase();
      if (
        t.completed === true ||
        t.done === true ||
        statusNorm === "completed" ||
        statusNorm === "done"
      ) {
        completedTasks += 1;
      }
    }
  }

  return { projectsCount: list.length, totalTasks, completedTasks };
}

// NOTEBOOK COLLECTION
function extractCountFromParsed(parsed) {
  if (Array.isArray(parsed)) return parsed.length;
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.notebooks)) return parsed.notebooks.length;
    if (Array.isArray(parsed.collections)) return parsed.collections.length;
    if (Array.isArray(parsed.items)) return parsed.items.length;
  }
  return null;
}

function getNotebookCountForTracker(explicitUserId = "") {
  const safeUser =
    typeof resolveStrictTrackerUser === "function"
      ? resolveStrictTrackerUser(explicitUserId)
      : "";

  if (!safeUser) {
    if (typeof trackerLog === "function") {
      trackerLog("NB_CANDIDATES", "[]");
    }
    return 0;
  }

  const candidates = [];

  const fn =
    typeof window !== "undefined" && typeof window.getNotebooksCacheKey === "function"
      ? window.getNotebooksCacheKey
      : typeof window !== "undefined" &&
          window.parent &&
          window.parent !== window &&
          typeof window.parent.getNotebooksCacheKey === "function"
        ? window.parent.getNotebooksCacheKey
        : null;

  let directKey = null;
  if (fn) {
    try {
      const candidateDirect = fn(explicitUserId);
      // Only trust directKey if it belongs to the active user
      if (
        typeof candidateDirect === "string" &&
        candidateDirect.trim() &&
        (typeof keyBelongsToUser !== "function" ||
          keyBelongsToUser(candidateDirect.toLowerCase(), safeUser))
      ) {
        directKey = candidateDirect.trim();
      }
    } catch (err) {
      if (typeof trackerWarn === "function") {
        trackerWarn("NB_DIRECT_KEY_ERR", String(err));
      }
    }
  }

  // Also include the standard user-scoped notebook cache key directly
  const scopedNbKey = `wolf_ai_notebooks_cache__wolf_workspace__${safeUser}`;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();
      if (lower.includes("chatmeta")) continue;

      const isTargetKey =
        k === directKey ||
        lower === scopedNbKey.toLowerCase() ||
        ((lower.includes("notebook") || lower.includes("_nb")) &&
          typeof keyBelongsToUser === "function" &&
          keyBelongsToUser(lower, safeUser));

      if (!isTargetKey) continue;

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
            isDirect: k === directKey || lower === scopedNbKey.toLowerCase(),
            count,
            latestTime,
            rawLen: raw.length,
          });
        }
      } catch (_) {}
    }
  } catch (err) {
    if (typeof trackerWarn === "function") {
      trackerWarn("NB_SCAN_ERR", String(err));
    }
  }

  if (typeof trackerLog === "function") {
    trackerLog("NB_CANDIDATES", JSON.stringify(candidates));
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      if (a.isDirect !== b.isDirect) return a.isDirect ? -1 : 1;
      if (b.latestTime !== a.latestTime) return b.latestTime - a.latestTime;
      return b.rawLen - a.rawLen;
    });
    return candidates[0].count;
  }

  return 0;
}

//AI CHATS RECORD COLLECTOR//
function normalizeTrackerUserId(rawUser = "") {
  let val = rawUser;
  if (val && typeof val === "object") {
    val = val.email || val.userEmail || val.uid || val.userId || "";
  }
  const cleaned = String(val || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned && cleaned !== "guest" ? cleaned : "";
}

function resolveStrictTrackerUser(explicitUserId = "") {
  const candidates = [
    explicitUserId,
    typeof getWolfTrackerSession === "function" ? getWolfTrackerSession()?.userId : "",
    typeof activeUserId !== "undefined" ? activeUserId : "",
    typeof window !== "undefined" ? window.activeUserId : "",
    typeof getCurrentUserId === "function" ? getCurrentUserId() : "",
    typeof getActiveWorkspaceUser === "function" ? getActiveWorkspaceUser() : "",
    typeof getLibraryUserId === "function" ? getLibraryUserId() : "",
  ];

  for (const cand of candidates) {
    const norm = normalizeTrackerUserId(cand);
    if (norm) return norm;
  }

  try {
    const rawCurrent = localStorage.getItem("wolf_current_user");
    if (rawCurrent) {
      try {
        const parsed = JSON.parse(rawCurrent);
        const normJson = normalizeTrackerUserId(parsed);
        if (normJson) return normJson;
      } catch {
        const normStr = normalizeTrackerUserId(rawCurrent);
        if (normStr) return normStr;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return "";
}

function keyBelongsToUser(keyLower, safeUser) {
  if (!keyLower || !safeUser) return false;
  // Exact scoped patterns like wolf_<user>_..., __wolf_workspace__<user>, or _<user>_
  return (
    keyLower.startsWith(`wolf_${safeUser}_`) ||
    keyLower.endsWith(`__${safeUser}`) ||
    keyLower.includes(`_${safeUser}_`) ||
    keyLower.endsWith(`_${safeUser}`)
  );
}

function getChatCountForTracker(explicitUserId = "") {
  let cumulativeTurns = 0;
  let sessionCount = 0;
  const safeUser = resolveStrictTrackerUser(explicitUserId);

  if (!safeUser) {
    const count = 0;
    if (typeof trackerLog === "function") {
      trackerLog("CHAT_COUNT", JSON.stringify({ cumulativeTurns, sessionCount, count }));
    }
    return count;
  }

  const directKeys = [
    `wolf_${safeUser}_ai_turns`,
    `wolf_${safeUser}_chat_turns`,
  ];
  for (const dk of directKeys) {
    const val = Number(localStorage.getItem(dk) || 0);
    if (!Number.isNaN(val)) {
      cumulativeTurns = Math.max(cumulativeTurns, val);
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const lower = k.toLowerCase();

      // Strictly ignore keys that do not belong to the active user
      if (!keyBelongsToUser(lower, safeUser)) continue;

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
    if (typeof trackerWarn === "function") {
      trackerWarn("CHAT_SCAN_ERR", String(err));
    }
  }

  const count = Math.max(cumulativeTurns, sessionCount);
  if (typeof trackerLog === "function") {
    trackerLog("CHAT_COUNT", JSON.stringify({ cumulativeTurns, sessionCount, count }));
  }
  return count;
}

// UPLOADED STUFF TO AI CHATS COUNT TRACKER
function getLibraryTrackerTotalKey(userId = "") {
  const safeUser = resolveStrictTrackerUser(userId);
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
  return normalizeTrackerUserId(rawUser);
}

function readCumulativeLibraryCountFromStorage(userId = "") {
  const safeUser = resolveStrictTrackerUser(userId);
  if (!safeUser) return 0;

  if (typeof getCumulativeLibraryCount === "function") {
    const externalVal = Number(getCumulativeLibraryCount(safeUser) || 0) || 0;
    if (externalVal > 0) return externalVal;
  }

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

      // Require an exact match to safeUser (never match empty user or substring collisions)
      if (!keyBelongsToUser(lower, safeUser)) continue;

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
  const safeUser = resolveStrictTrackerUser(trackerUserId);
  if (!safeUser) {
    if (typeof trackerLog === "function") {
      trackerLog(
        "LIBRARY_COUNT",
        JSON.stringify({ cumulativeCount: 0, fallbackCount: 0, count: 0 })
      );
    }
    return 0;
  }

  const cumulativeCount = readCumulativeLibraryCountFromStorage(safeUser);

  let fallbackCount = 0;
  try {
    const scopedLibRaw = localStorage.getItem(`wolf_${safeUser}_library`);
    if (scopedLibRaw) {
      const parsedLib = JSON.parse(scopedLibRaw);
      if (Array.isArray(parsedLib)) {
        fallbackCount = parsedLib.length;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  if (
    fallbackCount === 0 &&
    typeof readCollectionFromKeyOrGlobal === "function" &&
    typeof window !== "undefined" &&
    Array.isArray(window.libraryItems)
  ) {
    fallbackCount = readCollectionFromKeyOrGlobal(window.libraryItems, `wolf_${safeUser}_library`);
  }

  const count = Math.max(cumulativeCount, fallbackCount);

  // Persist the highest observed count to wolf_<user>_library_total so deletions never lower it
  if (count > 0) {
    const totalKey = `wolf_${safeUser}_library_total`;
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

function resolveActiveTrackerUserKey() {
  const session = typeof getWolfTrackerSession === "function" ? getWolfTrackerSession() : {};
  const raw =
    session.userId ||
    localStorage.getItem("wolf_current_user") ||
    (typeof window !== "undefined" && window.auth?.currentUser?.email) ||
    "";
  
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
function normalizeTrackerEmailKey(raw) {
  if (!raw) return "";
  let val = raw;
  if (typeof val === "object") {
    val = val.email || val.userEmail || val.uid || val.userId || "";
  }
  const str = String(val).trim().toLowerCase();
  if (!str || str === "guest") return "";
  return str.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function getStrictActiveTrackerUser() {
  const session = typeof getWolfTrackerSession === "function" ? getWolfTrackerSession() : {};
  const fromSession = normalizeTrackerEmailKey(session && session.userId);
  if (fromSession) return fromSession;

  try {
    const rawCurrent = localStorage.getItem("wolf_current_user");
    if (rawCurrent) {
      try {
        const parsed = JSON.parse(rawCurrent);
        const fromJson = normalizeTrackerEmailKey(parsed);
        if (fromJson) return fromJson;
      } catch (_) {
        const fromStr = normalizeTrackerEmailKey(rawCurrent);
        if (fromStr) return fromStr;
      }
    }
  } catch (_) {}

  if (typeof window !== "undefined" && window.auth && window.auth.currentUser) {
    const fromAuth = normalizeTrackerEmailKey(window.auth.currentUser.email || window.auth.currentUser.uid);
    if (fromAuth) return fromAuth;
  }

  return "";
}

function loadScopedProjectsForTracker(userKey) {
  if (!userKey) return [];
  const candidateKeys = [
    `wolf_${userKey}_projects`,
    `wolf_workspace_${userKey}_projects`,
  ];

  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
  }

  if (typeof window !== "undefined" && Array.isArray(window.projects) && window.projects.length > 0) {
    return window.projects;
  }

  return [];
}

function collectWorkspaceProgress() {
  const trackerSession =
    typeof getWolfTrackerSession === "function" ? getWolfTrackerSession() : {};
  const userId = getStrictActiveTrackerUser() || (trackerSession && trackerSession.userId ? String(trackerSession.userId).trim() : "");

  if (!userId || userId.toLowerCase() === "guest") {
    const emptyMetrics = {
      projects: 0,
      tasks: 0,
      completedTasks: 0,
      notebooks: 0,
      library: 0,
      chats: 0,
      progress: 0,
    };
    trackerLog("COLLECT_METRICS", emptyMetrics);
    return emptyMetrics;
  }

  const scopedProjects = loadScopedProjectsForTracker(userId);
  if (typeof window !== "undefined" && Array.isArray(scopedProjects) && scopedProjects.length > 0) {
    window.projects = scopedProjects;
  }

  let totalTasks = 0;
  let completedTasks = 0;
  for (const proj of scopedProjects) {
    const tasks = Array.isArray(proj?.tasks) ? proj.tasks : [];
    totalTasks += tasks.length;
    completedTasks += tasks.filter(
      (t) => Boolean(t?.completed) || t?.status === "completed" || t?.status === "done"
    ).length;
  }

  const projectsCount = scopedProjects.length;
  const notebooks =
    typeof getNotebookCountForTracker === "function"
      ? getNotebookCountForTracker(userId)
      : 0;
  const library =
    typeof getLibraryCountForTracker === "function"
      ? getLibraryCountForTracker(userId)
      : 0;
  const chats =
    typeof getChatCountForTracker === "function"
      ? getChatCountForTracker(userId)
      : 0;

  const score =
    projectsCount * 15 +
    totalTasks * 6 +
    completedTasks * 8 +
    notebooks * 10 +
    library * 7 +
    chats * 4;
  const progress = Math.min(100, score);

  const metrics = {
    projects: projectsCount,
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

  try {
    const res = await fetch(`${WOLF_TRACKER_CLIENT.API_BASE_URL}/api/tracker/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: sentUserId,
        session_id: sentSessionId,
        event_label: eventLabel,
        ...metrics,
      }),
    });

    trackerLog("HEARTBEAT_HTTP", { status: res.status, ok: res.ok });
    if (!res.ok) return;

    const data = await res.json();
    trackerLog("HEARTBEAT_RESPONSE", data);

    const currentSession = getWolfTrackerSession();
    const isStaleHeartbeat =
      !currentSession ||
      currentSession.userId !== sentUserId ||
      currentSession.sessionId !== sentSessionId;

    if (isStaleHeartbeat) {
      console.warn("[WOLF-AUTH] Ignoring stale heartbeat response:", {
        sentUserId,
        sentSessionId,
        currentUserId: currentSession?.userId,
        currentSessionId: currentSession?.sessionId,
        data,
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

  if (typeof window !== "undefined" && typeof window.stopSilentWorkspaceSync === "function") {
    window.stopSilentWorkspaceSync();
  } else if (typeof stopSilentWorkspaceSync === "function") {
    stopSilentWorkspaceSync();
  }

  clearWolfTrackerSession();

  try {
    sessionStorage.setItem("wolf_logged_out", "true");
    localStorage.removeItem("wolf_current_user");
    localStorage.removeItem("wolf_tracker_quotas");
    localStorage.removeItem("wolf_active_user");
  } catch (_) {}

  if (typeof projects !== "undefined") projects = [];
  if (typeof window !== "undefined") window.projects = [];
  if (typeof trashBin !== "undefined") trashBin = [];
  if (typeof activeProjectId !== "undefined") activeProjectId = null;
  if (typeof window !== "undefined") window.activeProjectId = null;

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
