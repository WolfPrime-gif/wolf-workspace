const WOLF_API_BASE_URL =
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "localhost"
    ? "http://127.0.0.1:8000"
    : "https://wolf-workspace-production.up.railway.app";

const WORKSPACE_USER_KEY = "wolf_workspace_active_user";
const WORKSPACE_TASKS_KEY = "wolf_workspace_tasks";
const WORKSPACE_NOTES_KEY = "wolf_workspace_notes";

function readList(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

// AI TO READ THE LOGGED IN USER DATA (Strict: no "guest" fallback)
export function sanitizeUserId(rawUser) {
  let identifier = "";

  if (!rawUser) {
    return "";
  }

  if (typeof rawUser === "object") {
    identifier = rawUser.email || rawUser.userEmail || rawUser.uid || "";
  } else if (typeof rawUser === "string") {
    const trimmed = rawUser.trim();
    if (!trimmed || trimmed.toLowerCase() === "guest") {
      return "";
    }
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        identifier = parsed.email || parsed.userEmail || parsed.uid || "";
      } catch {
        identifier = trimmed;
      }
    } else {
      identifier = trimmed;
    }
  }

  const cleaned = String(identifier)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return cleaned || "";
}

export function getActiveWorkspaceUser() {
  try {
    const saved = localStorage.getItem("wolf_current_user");
    const sanitizedSaved = sanitizeUserId(saved);
    if (sanitizedSaved) {
      return sanitizedSaved;
    }
  } catch {
    // Ignore storage read errors
  }

  if (typeof window !== "undefined" && window.auth?.currentUser?.email) {
    return sanitizeUserId(window.auth.currentUser.email);
  }

  return "";
}

export function getUserScopedKey(baseKey, userId = getActiveWorkspaceUser()) {
  const safeUser = sanitizeUserId(userId);
  if (!safeUser) return "";
  return `wolf_${safeUser}_${baseKey}`;
}

export function loadUserProjects(userId = getActiveWorkspaceUser()) {
  const safeUser = sanitizeUserId(userId);
  if (!safeUser) return [];
  try {
    const key = getUserScopedKey("projects", safeUser);
    if (!key) return [];
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserProjects(projectsList, userId = getActiveWorkspaceUser()) {
  const safeUser = sanitizeUserId(userId);
  if (!safeUser) return;
  try {
    const key = getUserScopedKey("projects", safeUser);
    if (!key) return;
    const normalized = Array.isArray(projectsList) ? projectsList : [];
    localStorage.setItem(key, JSON.stringify(normalized));

    // Keep global projects & silent UI sync aligned immediately
    if (typeof window !== "undefined") {
      window.projects = normalized;
    }
    if (typeof projects !== "undefined") {
      projects = normalized;
    }
  } catch {
    // Ignore storage quota errors
  }
}

let registeredActionHandler = null;

export function registerWorkspaceActionHandler(fn) {
  registeredActionHandler = typeof fn === "function" ? fn : null;
}

function notifyWorkspaceMutation(eventName, detail = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(eventName, { detail }));
    if (typeof window.refreshWorkspaceSilently === "function") {
      window.refreshWorkspaceSilently(eventName);
    }
    window.refreshWorkspaceSilently;
    if (typeof window.syncWorkspaceActivity === "function") {
      window.syncWorkspaceActivity(eventName).catch(() => {});
      
    }
  }
}

function resolveTargetProject(userProjects, params = {}, activeUser = "") {
  const rawId = String(
    params.projectId || params.project_id || ""
  ).trim();

  if (rawId) {
    const byId = userProjects.find((p) => String(p.id) === rawId);
    if (byId) return byId;
  }

  const rawName = String(
    params.projectName || params.project_name || params.project || ""
  )
    .trim()
    .toLowerCase();

  if (rawName) {
    const byName =
      userProjects.find(
        (p) => String(p.name || p.title || "").trim().toLowerCase() === rawName
      ) ||
      userProjects.find((p) =>
        String(p.name || p.title || "").trim().toLowerCase().includes(rawName)
      );
    if (byName) return byName;
  }

  const storedActiveId =
    params.activeProjectId ||
    params.active_project_id ||
    (activeUser
      ? localStorage.getItem(`wolf_${activeUser}_activeProjectId`)
      : null);

  if (storedActiveId) {
    const byActive = userProjects.find(
      (p) => String(p.id) === String(storedActiveId)
    );
    if (byActive) return byActive;
  }

  return userProjects[0] || null;
}

export function handleWorkspaceAction(actionName, params = {}) {
  const activeUser = getActiveWorkspaceUser();
  if (!activeUser) {
    console.warn("[WOLF-BRIDGE] Blocked workspace action: no authenticated user.");
    return null;
  }

  if (typeof registeredActionHandler === "function") {
    const result = registeredActionHandler(actionName, params, activeUser);
    notifyWorkspaceMutation("wolf-workspace:action-handled", {
      userId: activeUser,
      actionName,
      params,
    });
    return result;
  }

  let userProjects = loadUserProjects(activeUser);
  if (!Array.isArray(userProjects)) userProjects = [];

  let targetProject = null;

  if (actionName === "create_project") {
    const projName = String(
      params.name || params.title || params.projectName || params.project_name || ""
    ).trim();
    if (!projName) return;

    const existing = userProjects.find(
      (p) => String(p.name || p.title || "").trim().toLowerCase() === projName.toLowerCase()
    );

    if (existing) {
      targetProject = existing;
    } else {
      targetProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: projName,
        description: String(params.description || "").trim(),
        tasks: [],
        notes: [],
        createdAt: Date.now(),
      };
      userProjects.push(targetProject);
      saveUserProjects(userProjects, activeUser);
      localStorage.setItem(`wolf_${activeUser}_activeProjectId`, targetProject.id);
      notifyWorkspaceMutation("wolf-workspace:projects-updated", {
        userId: activeUser,
        projectId: targetProject.id,
        projects: userProjects,
      });
    }
    return targetProject;
  }

  targetProject = resolveTargetProject(userProjects, params, activeUser);
  if (!targetProject) return;

  if (actionName === "create_task") {
    const text = String(params.title || params.text || "").trim();
    if (!text) return;
    if (!Array.isArray(targetProject.tasks)) targetProject.tasks = [];
    targetProject.tasks.push({
      id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      completed: false,
      status: "todo",
      priority: ["high", "medium", "low"].includes(params.priority) ? params.priority : "medium",
      dueDate: params.due ? String(params.due).trim() : (params.dueDate ? String(params.dueDate).trim() : ""),
    });
    saveUserProjects(userProjects, activeUser);
    notifyWorkspaceMutation("wolf-workspace:tasks-updated", {
      userId: activeUser,
      projectId: targetProject.id,
      tasks: targetProject.tasks,
    });
    return;
  }

  if (actionName === "create_note") {
    const title = String(params.title || "AI Note").trim();
    const content = String(params.body || params.content || "").trim();
    if (!title && !content) return;
    if (!Array.isArray(targetProject.notes)) targetProject.notes = [];
    targetProject.notes.unshift({
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      content,
      category: params.category ? String(params.category) : "General",
      tags: Array.isArray(params.tags) ? params.tags : ["wolf-ai"],
      updatedAt: Date.now(),
    });
    saveUserProjects(userProjects, activeUser);
    notifyWorkspaceMutation("wolf-workspace:notes-updated", {
      userId: activeUser,
      projectId: targetProject.id,
      notes: targetProject.notes,
    });
  }
}

function loadUserNotebooksForAI(userId = getActiveWorkspaceUser()) {
  const safeUser = sanitizeUserId(userId);
  if (!safeUser) return [];
  const cacheKey = `wolf_ai_notebooks_cache__wolf_workspace__${safeUser}`;

  try {
    const raw = localStorage.getItem(cacheKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function buildWorkspaceContextForAI(userId = getActiveWorkspaceUser()) {
  const safeUser = sanitizeUserId(userId);
  const userProjects = loadUserProjects(safeUser);
  const userNotebooks = loadUserNotebooksForAI(safeUser);

  const summarizedProjects = userProjects.map((proj) => {
    const tasks = Array.isArray(proj.tasks)
      ? proj.tasks.map((t) => ({
          text: t.text,
          status: t.status || (t.completed ? "completed" : "todo"),
          priority: t.priority || "medium",
          dueDate: t.dueDate || "",
        }))
      : [];

    const notes = Array.isArray(proj.notes)
      ? proj.notes.map((n) => ({
          title: n.title || "Untitled",
          category: n.category || "General",
          tags: Array.isArray(n.tags) ? n.tags : [],
          content: String(n.content || "").slice(0, 1500),
        }))
      : [];

    const files = Array.isArray(proj.files)
      ? proj.files.map((f) => {
          let textPreview = "";
          if (
            typeof f.data === "string" &&
            f.data.includes(",") &&
            (f.type?.includes("text") || /\.(js|html|css|json|txt|md|py)$/i.test(f.name || ""))
          ) {
            try {
              textPreview = atob(f.data.split(",")[1]).slice(0, 1200);
            } catch {
              textPreview = "";
            }
          }
          return {
            name: f.name,
            type: f.type || "unknown",
            size: f.size || "",
            uploadedAt: f.uploadedAt || "",
            textPreview,
          };
        })
      : [];

    return {
      id: proj.id,
      name: proj.name,
      category: proj.category || "General",
      description: proj.description || "",
      tags: Array.isArray(proj.tags) ? proj.tags : [],
      tasks,
      notes,
      files,
    };
  });

  const summarizedNotebooks = userNotebooks.map((nb) => {
    const items = Array.isArray(nb?.items)
      ? nb.items.map((it) => ({
          id: it.id,
          title: it.title || "Untitled Note",
          isLinkedChat: Boolean(it.isLinkedChat),
          content: String(it.content || "").slice(0, 1500),
        }))
      : [];

    const docs = Array.isArray(nb?.docs)
      ? nb.docs.map((doc) => ({
          id: doc.id,
          name: doc.name,
          type: doc.type || "unknown",
          size: doc.size || 0,
          uploadedAt: doc.uploadedAt || "",
          textPreview: String(doc.textPreview || "").slice(0, 1500),
        }))
      : [];

    return {
      name: nb?.name || "Untitled Collection",
      updated_at: nb?.updated_at || "",
      items,
      docs,
    };
  });

  return {
    app_id: "wolf_workspace",
    user_id: safeUser,
    project_count: summarizedProjects.length,
    projects: summarizedProjects,
    notebook_count: summarizedNotebooks.length,
    notebooks: summarizedNotebooks,
  };
}
