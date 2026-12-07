//CONNECTER OF WOLF WORKSPACE AND WOLF AI//
import { UniversalAIClient } from "./aiClient.js";
import {
  getActiveWorkspaceUser,
  handleWorkspaceAction,
  buildWorkspaceContextForAI,
} from "../wolf_workspace_bridge.js";
const WOLF_API_BASE_URL =
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "localhost"
    ? "http://127.0.0.1:8000"
    : "https://wolf-workspace-production.up.railway.app";

const aiClient = new UniversalAIClient({
  baseUrl: WOLF_API_BASE_URL,
  appId: "wolf_workspace",
  userId: getActiveWorkspaceUser(),
  sessionId: "default",
  systemRole:
    "You are Wolf AI, a sharp, clear, and helpful assistant inside Wolf Workspace. You have full read/action access to the active user's workspace projects, tasks, notes, and uploaded files.",
    availableActions: [
    {
      action: "create_task",
      params: {
        title: "string",
        due: "optional string",
        priority: "optional high|medium|low",
        projectId: "optional string",
        projectName: "optional string",
      },
    },
    {
      action: "create_project",
      description: "Create a new workspace project.",
      params: {
        name: "string (required)",
        description: "string (optional)",
      },
    }, 
    {
      action: "create_note",
      params: {
        title: "string",
        body: "string",
        category: "optional string",
        projectId: "optional string",
        projectName: "optional string",
      },
    },
  ],
  onAction(actionName, params) {
    handleWorkspaceAction(actionName, params);
  },
});

//LIBRARY API ROUTE CONNECTOR
const LIBRARY_API_BASE =
  (typeof aiClient !== "undefined" && aiClient.baseUrl
    ? aiClient.baseUrl.replace(/\/+$/, "")
    : WOLF_API_BASE_URL) + "/ai/library";
const SYNC_AI_LIBRARY = false;

//EXTERNAL URLS CONTROLLER//
const WOLF_URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"')\]\]]+)/gi;

function healWrappedUrls(text) {
  return String(text || "").replace(
    /(https?:\/\/[^\s<>"')\]\]]+)\s*\n\s*([^\s<>"')\]\]]+)/gi,
    (_match, startPart, endPart) => {
      const trimmedEnd = endPart.trim();
      if (/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(trimmedEnd)) {
        return `${startPart}${trimmedEnd}`;
      }
      return `${startPart}\n${endPart}`;
    }
  );
}

function populateTextWithLinks(containerEl, rawText) {
  const healed = healWrappedUrls(rawText);
  const parts = healed.split(WOLF_URL_SPLIT_REGEX);

  for (const part of parts) {
    if (!part) continue;

    if (/^https?:\/\//i.test(part)) {
      const cleanUrl = part.replace(/[.,;:!?]+$/, "");
      const trailing = part.slice(cleanUrl.length);

      const link = document.createElement("a");
      link.href = cleanUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "wolf-url-link";
      link.textContent = cleanUrl;

      link.addEventListener("click", (ev) => {
        ev.stopPropagation();
        try {
          window.open(cleanUrl, "_blank", "noopener,noreferrer");
        } catch {
          // Allow default anchor navigation fallback
        }
      });

      containerEl.appendChild(link);
      if (trailing) {
        containerEl.appendChild(document.createTextNode(trailing));
      }
    } else {
      containerEl.appendChild(document.createTextNode(part));
    }
  }
}

//AI CHATS TRACKER COUNT AND NOTIFIER//
function notifyChatTracker(label = "") {
  try {
    if (typeof window.syncWorkspaceActivity === "function") {
      window.syncWorkspaceActivity(label);
    } else if (
      window.parent &&
      window.parent !== window &&
      typeof window.parent.syncWorkspaceActivity === "function"
    ) {
      window.parent.syncWorkspaceActivity(label);
    }
  } catch (err) {
    console.warn("[WolfUI] Tracker notify skipped:", err);
  }
}


const messagesEl = document.getElementById("messages");
const formEl = document.getElementById("chat-form");
const inputEl = document.getElementById("prompt-input");
const expandInputBtn = document.getElementById("expand-input-btn");
const sendBtn = document.getElementById("send-btn");
const attachDocBtn = document.getElementById("attach-doc-btn");
const docFileInput = document.getElementById("doc-file-input");
const docBannerEl = document.getElementById("doc-banner");
const docBannerText = document.getElementById("doc-banner-text");
const modeBarEl = document.getElementById("mode-bar");
const errorBanner = document.getElementById("error-banner");
const errorText = document.getElementById("error-text");
const errorDismiss = document.getElementById("error-dismiss");
const sessionLabel = document.getElementById("session-label");
const sidebarEl = document.getElementById("sidebar");
const backdropEl = document.getElementById("drawer-backdrop");
const openSidebarBtn = document.getElementById("open-sidebar-btn");
const closeSidebarBtn = document.getElementById("close-sidebar-btn");
const newChatBtn = document.getElementById("new-chat-btn");
const sessionListEl = document.getElementById("session-list");

const sidebarNewChatBtn = document.getElementById("sidebar-new-chat-btn");
const toggleSearchBtn = document.getElementById("toggle-search-btn");
const sidebarSearchWrap = document.getElementById("sidebar-search-wrap");
const chatSearchInput = document.getElementById("chat-search-input");
const clearSearchBtn = document.getElementById("clear-search-btn");
const clearDocsBtn = document.getElementById("clear-docs-btn");
const exportChatBtn = document.getElementById("export-chat-btn");

const chatSheetBackdrop = document.getElementById("chat-sheet-backdrop");
const chatActionSheet = document.getElementById("chat-action-sheet");
const sheetChatTitle = document.getElementById("sheet-chat-title");
const sheetShareBtn = document.getElementById("sheet-share-btn");
const sheetPinBtn = document.getElementById("sheet-pin-btn");
const sheetPinLabel = document.getElementById("sheet-pin-label");
const sheetNotebookBtn = document.getElementById("sheet-notebook-btn");
const sheetRenameBtn = document.getElementById("sheet-rename-btn");
const sheetDeleteBtn = document.getElementById("sheet-delete-btn");

const wolfDialogBackdrop = document.getElementById("wolf-dialog-backdrop");
const wolfDialogEl = document.getElementById("wolf-dialog");
const wolfDialogTitleEl = document.getElementById("wolf-dialog-title");
const wolfDialogDescEl = document.getElementById("wolf-dialog-desc");
const wolfDialogInputEl = document.getElementById("wolf-dialog-input");
const wolfDialogCancelBtn = document.getElementById("wolf-dialog-cancel");
const wolfDialogConfirmBtn = document.getElementById("wolf-dialog-confirm");

const chatShellEl = document.querySelector(".chat-shell");
let wordCountPillEl = document.getElementById("word-count-pill");

if (!wordCountPillEl && formEl) {
  const metaRow = document.createElement("div");
  metaRow.className = "composer-meta-row";
  wordCountPillEl = document.createElement("span");
  wordCountPillEl.id = "word-count-pill";
  wordCountPillEl.className = "word-count-pill";
  metaRow.appendChild(wordCountPillEl);
  formEl.parentNode.insertBefore(metaRow, formEl);
}

let activeLoadToken = 0;
let isSending = false;
let currentMode = "chat";
let expandedManually = false;
let latestSessions = [];
let selectedSheetSession = null;
let resolveWolfDialog = null;

function getCurrentUserId() {
  const latestUser = getActiveWorkspaceUser();
  if (aiClient.userId !== latestUser) {
    aiClient.userId = latestUser;
  }
  return latestUser;
}

function getSessionsCacheKey() {
  return `wolf_ai_sessions_cache__${aiClient.appId}__${getCurrentUserId()}`;
}

function getMessagesCachePrefix() {
  return `wolf_ai_msgs_cache__${aiClient.appId}__${getCurrentUserId()}__`;
}

function getChatMetaKey() {
  return `wolf_ai_chat_meta__${aiClient.appId}__${getCurrentUserId()}`;
}

function updateMetaLabel() {
  if (!sessionLabel) return;
  const userId = getCurrentUserId();
  sessionLabel.textContent =
    `App: ${aiClient.appId} · User: ${userId} · Chat: ${aiClient.sessionId}`;
}

window.addEventListener("storage", (event) => {
  if (event.key === "wolf_current_user") {
    getCurrentUserId();
    updateMetaLabel();
    latestSessions = [];
    applySessionFilter();
    renderUploadedFilesList();
    syncLibraryWithBackend();
  }
});

function syncComposerTypingUI() {
  const raw = inputEl ? inputEl.value : "";
  const trimmed = raw.trim();
  const isTyping = trimmed.length > 0;

  document.body.classList.toggle("user-typing", isTyping);
  if (chatShellEl) {
    chatShellEl.classList.toggle("user-typing", isTyping);
  }

  if (wordCountPillEl) {
    if (!isTyping) {
      wordCountPillEl.textContent = "";
      wordCountPillEl.classList.remove("visible");
    } else {
      const words = trimmed.split(/\s+/).filter(Boolean).length;
      const chars = raw.length;
      wordCountPillEl.textContent = `${words} ${words === 1 ? "word" : "words"} · ${chars} chars`;
      wordCountPillEl.classList.add("visible");
    }
  }
}
function syncConversationState() {
  const hasRealMessages = Boolean(
    messagesEl && messagesEl.querySelector(".msg.user, .msg.ai")
  );
  if (chatShellEl) {
    chatShellEl.classList.toggle("has-messages", hasRealMessages);
  }
  document.body.classList.toggle("has-messages", hasRealMessages);
}

function finishWolfDialog(result) {
  if (wolfDialogBackdrop) wolfDialogBackdrop.classList.remove("open");
  if (wolfDialogEl) wolfDialogEl.classList.remove("open");
  if (wolfDialogInputEl) {
    wolfDialogInputEl.classList.remove("visible");
    wolfDialogInputEl.value = "";
  }
  const resolver = resolveWolfDialog;
  resolveWolfDialog = null;
  if (typeof resolver === "function") resolver(result);
}

function openWolfDialog({
  title,
  description = "",
  withInput = false,
  defaultValue = "",
  placeholder = "",
  confirmText = "Confirm",
  danger = false,
}) {
  return new Promise((resolve) => {
    resolveWolfDialog = resolve;
    if (wolfDialogTitleEl) wolfDialogTitleEl.textContent = title || "";
    if (wolfDialogDescEl) wolfDialogDescEl.textContent = description || "";
    if (wolfDialogInputEl) {
      wolfDialogInputEl.classList.toggle("visible", Boolean(withInput));
      wolfDialogInputEl.placeholder = placeholder || "";
      wolfDialogInputEl.value = withInput ? defaultValue : "";
    }
    if (wolfDialogConfirmBtn) {
      wolfDialogConfirmBtn.textContent = confirmText;
      wolfDialogConfirmBtn.classList.toggle("danger", Boolean(danger));
    }
    if (wolfDialogBackdrop) wolfDialogBackdrop.classList.add("open");
    if (wolfDialogEl) wolfDialogEl.classList.add("open");
    if (withInput && wolfDialogInputEl) {
      setTimeout(() => wolfDialogInputEl.focus(), 40);
    }
  });
}

if (wolfDialogCancelBtn) {
  wolfDialogCancelBtn.addEventListener("click", () => finishWolfDialog(null));
}
if (wolfDialogBackdrop) {
  wolfDialogBackdrop.addEventListener("click", () => finishWolfDialog(null));
}
if (wolfDialogConfirmBtn) {
  wolfDialogConfirmBtn.addEventListener("click", () => {
    if (wolfDialogInputEl && wolfDialogInputEl.classList.contains("visible")) {
      finishWolfDialog(wolfDialogInputEl.value);
    } else {
      finishWolfDialog(true);
    }
  });
}

function autoResizeInput() {
  if (expandedManually) return;
  inputEl.style.height = "auto";
  const nextHeight = Math.min(Math.max(inputEl.scrollHeight, 42), 220);
  inputEl.style.height = `${nextHeight}px`;
}

function resetInputSize() {
  expandedManually = false;
  if (expandInputBtn) {
    expandInputBtn.textContent = "⤢";
  }
  inputEl.style.height = "42px";
  syncComposerTypingUI();
}

if (inputEl) {
  inputEl.addEventListener("input", () => {
    autoResizeInput();
    syncComposerTypingUI();
  });
  syncComposerTypingUI();
}

if (expandInputBtn) {
  expandInputBtn.addEventListener("click", () => {
    expandedManually = !expandedManually;
    if (expandedManually) {
      inputEl.style.height = "160px";
      expandInputBtn.textContent = "⤡";
    } else {
      expandInputBtn.textContent = "⤢";
      autoResizeInput();
      syncComposerTypingUI();
    }
    inputEl.focus();
  });
}

function setMode(mode) {
  currentMode = mode || "chat";
  const pills = modeBarEl.querySelectorAll(".mode-pill");
  for (const pill of pills) {
    pill.classList.toggle("active", pill.dataset.mode === currentMode);
  }
}

modeBarEl.addEventListener("click", (e) => {
  const pill = e.target.closest(".mode-pill");
  if (!pill) return;
  setMode(pill.dataset.mode);
});

function setAttachedDocsBanner(docsMeta) {
  if (!Array.isArray(docsMeta) || docsMeta.length === 0) {
    docBannerText.textContent = "";
    docBannerEl.classList.remove("visible");
    return;
  }
  const names = docsMeta.map((d) => d.filename).join(", ");
  const anyTrimmed = docsMeta.some((d) => d.truncated);
  const note = anyTrimmed ? " · trimmed to fit context" : "";
  docBannerText.textContent = `📄 ${docsMeta.length} file(s): ${names}${note}`;
  docBannerEl.classList.add("visible");
}

function readCachedSessions() {
  try {
    const raw = localStorage.getItem(getSessionsCacheKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedSessions(sessions) {
  try {
    localStorage.setItem(getSessionsCacheKey(), JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedMessages(sessionId) {
  try {
    const raw = localStorage.getItem(`${getMessagesCachePrefix()}${sessionId}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedMessages(sessionId, messages) {
  try {
    localStorage.setItem(
      `${getMessagesCachePrefix()}${sessionId}`,
      JSON.stringify(messages)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function removeCachedMessages(sessionId) {
  try {
    localStorage.removeItem(`${getMessagesCachePrefix()}${sessionId}`);
  } catch {
    // Ignore storage errors
  }
}

function readChatMetaMap() {
  try {
    const raw = localStorage.getItem(getChatMetaKey());
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeChatMetaMap(map) {
  try {
    localStorage.setItem(getChatMetaKey(), JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function isAutoDocSession(sessionObj, customTitle = "") {
  if (customTitle && customTitle.trim()) return false;
  const rawTitle = String((sessionObj && sessionObj.title) || "").trim();
  return /^docs\s*:/i.test(rawTitle);
}

function enrichSessionsWithMeta(sessions) {
  const metaMap = readChatMetaMap();
  const merged = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => {
      const m = metaMap[s.session_id] || {};
      return !isAutoDocSession(s, m.customTitle);
    })
    .map((s) => {
      const m = metaMap[s.session_id] || {};
      return {
        ...s,
        title: m.customTitle || s.title || s.session_id,
        pinned: Boolean(m.pinned),
        notebook: m.notebook || "",
      };
    });

  merged.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
  });
  return merged;
}

function reRenderEnrichedSessions() {
  const rawList = readCachedSessions();
  const baseList = rawList.length > 0 ? rawList : latestSessions;
  latestSessions = enrichSessionsWithMeta(baseList);
  applySessionFilter();
}

function setSidebarOpen(open) {
  sidebarEl.classList.toggle("open", open);
  backdropEl.classList.toggle("open", open);
}

function showError(message) {
  errorText.textContent = message;
  errorBanner.classList.add("visible");
}

function clearError() {
  errorBanner.classList.remove("visible");
  errorText.textContent = "";
}

errorDismiss.addEventListener("click", clearError);

function appendMessage(role, text, actions = []) {
  const emptyEl = messagesEl.querySelector(".empty-state");
  if (emptyEl) emptyEl.remove();

  const bubble = document.createElement("div");
  bubble.className = `msg ${role}`;

  if (role === "ai") {
    populateTextWithLinks(bubble, text);
  } else {
    bubble.textContent = text;
  }

  if (role === "ai" && Array.isArray(actions) && actions.length > 0) {
    const row = document.createElement("div");
    row.className = "actions-row";

    for (const act of actions) {
      const badge = document.createElement("span");
      badge.className = "action-badge";
      const detail =
        act.params && Object.keys(act.params).length
          ? ` (${Object.values(act.params).join(" · ")})`
          : "";
      badge.textContent = `⚡ ${act.action}${detail}`;
      row.appendChild(badge);
    }

    bubble.appendChild(row);
  }

  messagesEl.appendChild(bubble);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return bubble;
}

const QUICK_PROMPTS = [
  { label: "Summarize docs", prompt: "Summarize the attached documents clearly." },
  { label: "Key points", prompt: "List the key points from our current context." },
  { label: "Check notebooks", prompt: "What notes and details do I have saved in my notebooks?" },
];

function clearMessagesView(
  emptyHeading = "Wolf AI ready",
  emptySub = "Ask anything, pick a quick prompt below, or tap + to attach files."
) {
  messagesEl.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "empty-state";

  const title = document.createElement("div");
  title.className = "empty-state-title";
  title.textContent = emptyHeading;

  const sub = document.createElement("div");
  sub.className = "empty-state-sub";
  sub.textContent = emptySub;

  const chipsRow = document.createElement("div");
  chipsRow.className = "quick-chips-row";

  for (const chip of QUICK_PROMPTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-chip-btn";
    btn.textContent = chip.label;
    btn.addEventListener("click", () => {
      if (isSending) return;
      inputEl.value = chip.prompt;
      autoResizeInput();
      syncComposerTypingUI();
      inputEl.focus();
    });
    chipsRow.appendChild(btn);
  }

  wrap.appendChild(title);
  wrap.appendChild(sub);
  wrap.appendChild(chipsRow);
  messagesEl.appendChild(wrap);
}

function renderSessionMessages(messages) {
  messagesEl.innerHTML = "";
  if (!Array.isArray(messages) || messages.length === 0) {
    clearMessagesView("No messages in this chat yet.");
    return;
  }
  for (const m of messages) {
    appendMessage(m.role === "assistant" ? "ai" : "user", m.content);
  }
  syncConversationState();

}

function renderSessionsList(sessions, fallbackNotice = "") {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    sessionListEl.innerHTML = `<div class="session-count">${
      fallbackNotice || "No saved chats yet."
    }</div>`;
    return;
  }

  sessionListEl.innerHTML = "";
  for (const s of sessions) {
    const row = document.createElement("div");
    row.className = `session-item ${s.session_id === aiClient.sessionId ? "active" : ""}`;

    const info = document.createElement("div");
    info.className = "session-info";

    info.addEventListener("click", async () => {
      if (isSending) return;
      clearError();
      setSidebarOpen(false);
      setAttachedDocsBanner(null);
      clearPendingLibraryFiles();

      const targetId = s.session_id;
      aiClient.setSession(targetId);
      updateMetaLabel();

      const cachedMsgs = readCachedMessages(targetId);
      if (cachedMsgs) {
        renderSessionMessages(cachedMsgs);
      } else {
        messagesEl.innerHTML = `<div class="empty-state">Loading chat...</div>`;
      }

      const token = ++activeLoadToken;
      const loaded = await aiClient.loadSession(targetId);
      if (token !== activeLoadToken) return;

      if (!loaded.ok) {
        if (!cachedMsgs) {
          clearMessagesView("Could not load chat right now.");
        }
        showError(loaded.message);
        return;
      }

      writeCachedMessages(targetId, loaded.messages);
      renderSessionMessages(loaded.messages);
    });

    const titleDiv = document.createElement("div");
    titleDiv.className = "session-title";
    if (s.pinned) {
      const pinSpan = document.createElement("span");
      pinSpan.className = "session-pin-tag";
      pinSpan.textContent = "📌";
      titleDiv.appendChild(pinSpan);
    }
    titleDiv.appendChild(document.createTextNode(s.title || s.session_id));

    const countDiv = document.createElement("div");
    countDiv.className = "session-count";
    countDiv.textContent = `${s.message_count || 0} messages`;

    info.appendChild(titleDiv);
    info.appendChild(countDiv);

    if (s.notebook) {
      const nbSpan = document.createElement("span");
      nbSpan.className = "session-notebook-tag";
      nbSpan.textContent = `📓 ${s.notebook}`;
      info.appendChild(nbSpan);
    }

    const moreBtn = document.createElement("button");
    moreBtn.className = "session-more-btn";
    moreBtn.type = "button";
    moreBtn.title = "Chat options";
    moreBtn.setAttribute("aria-label", "Chat options");
    moreBtn.textContent = "...";
    moreBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openChatActionSheet(s);
    });

    row.appendChild(info);
    row.appendChild(moreBtn);
    sessionListEl.appendChild(row);
  }
}

function applySessionFilter() {
  const query = (chatSearchInput ? chatSearchInput.value : "").trim().toLowerCase();
  if (!query) {
    renderSessionsList(latestSessions);
    return;
  }
  const filtered = latestSessions.filter((s) => {
    const title = String(s.title || "").toLowerCase();
    const sid = String(s.session_id || "").toLowerCase();
    const nb = String(s.notebook || "").toLowerCase();
    return title.includes(query) || sid.includes(query) || nb.includes(query);
  });
  renderSessionsList(filtered, `No chats matching "${chatSearchInput.value.trim()}".`);
}

async function refreshSessionsList({ forceNetwork = false, showSpinnerIfEmpty = true } = {}) {
  const cached = readCachedSessions();
  if (cached.length > 0) {
    latestSessions = enrichSessionsWithMeta(cached);
    applySessionFilter();
    if (!forceNetwork) {
      return;
    }
  } else if (showSpinnerIfEmpty) {
    sessionListEl.innerHTML = `<div class="session-count">Loading chats...</div>`;
  }

  const res = await aiClient.listSessions();
  if (!res || !res.ok) {
    if (cached.length === 0) {
      renderSessionsList([], (res && res.message) || "Could not load chats.");
    }
    return;
  }

  writeCachedSessions(res.sessions);
  latestSessions = enrichSessionsWithMeta(res.sessions);
  applySessionFilter();
}

function triggerNewChat() {
  if (isSending) return;
  activeLoadToken++;
  clearError();
  setAttachedDocsBanner(null);
  clearPendingLibraryFiles();
  setMode("chat");
  aiClient.startNewChat();
  updateMetaLabel();
  clearMessagesView("Wolf AI ready — Ask anything or tap + to attach files.");
  setSidebarOpen(false);
  inputEl.focus();
  syncConversationState();
}

newChatBtn.addEventListener("click", triggerNewChat);
if (sidebarNewChatBtn) {
  sidebarNewChatBtn.addEventListener("click", triggerNewChat);
}

openSidebarBtn.addEventListener("click", async () => {
  setSidebarOpen(true);
  await refreshSessionsList({ forceNetwork: false, showSpinnerIfEmpty: true });
});

closeSidebarBtn.addEventListener("click", () => setSidebarOpen(false));
backdropEl.addEventListener("click", () => setSidebarOpen(false));

if (toggleSearchBtn && sidebarSearchWrap && chatSearchInput) {
  toggleSearchBtn.addEventListener("click", () => {
    const isOpen = sidebarSearchWrap.classList.toggle("open");
    toggleSearchBtn.classList.toggle("active", isOpen);
    if (isOpen) {
      chatSearchInput.focus();
    } else {
      chatSearchInput.value = "";
      applySessionFilter();
    }
  });

  chatSearchInput.addEventListener("input", applySessionFilter);
}

if (clearSearchBtn && chatSearchInput) {
  clearSearchBtn.addEventListener("click", () => {
    chatSearchInput.value = "";
    applySessionFilter();
    chatSearchInput.focus();
  });
}

if (clearDocsBtn) {
  clearDocsBtn.addEventListener("click", () => {
    setAttachedDocsBanner(null);
    appendMessage("status", "Cleared attached document indicator for this view.");
    setSidebarOpen(false);
  });
}

if (exportChatBtn) {
  exportChatBtn.addEventListener("click", () => {
    const bubbles = Array.from(messagesEl.querySelectorAll(".msg:not(.status)"));
    if (bubbles.length === 0) {
      showError("Nothing to export in this chat yet.");
      return;
    }
    const lines = bubbles.map((b) => {
      const who = b.classList.contains("user") ? "You" : "Wolf AI";
      return `[${who}]\n${b.textContent.trim()}\n`;
    });
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${aiClient.sessionId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

function closeChatActionSheet() {
  selectedSheetSession = null;
  if (chatActionSheet) chatActionSheet.classList.remove("open");
  if (chatSheetBackdrop) chatSheetBackdrop.classList.remove("open");
}

function openChatActionSheet(sessionObj) {
  selectedSheetSession = sessionObj;
  if (sheetChatTitle) {
    sheetChatTitle.textContent = sessionObj.title || sessionObj.session_id;
  }
  if (sheetPinLabel) {
    sheetPinLabel.textContent = sessionObj.pinned ? "Unpin" : "Pin";
  }
  if (chatActionSheet) chatActionSheet.classList.add("open");
  if (chatSheetBackdrop) chatSheetBackdrop.classList.add("open");
}

if (chatSheetBackdrop) {
  chatSheetBackdrop.addEventListener("click", closeChatActionSheet);
}

async function getConversationTextForSession(sessionId) {
  let msgs = readCachedMessages(sessionId);
  if (!msgs && sessionId === aiClient.sessionId) {
    msgs = Array.from(messagesEl.querySelectorAll(".msg:not(.status)")).map((b) => ({
      role: b.classList.contains("user") ? "user" : "assistant",
      content: b.textContent.trim(),
    }));
  }
  if (!msgs || msgs.length === 0) {
    const loaded = await aiClient.loadSession(sessionId);
    if (loaded.ok && Array.isArray(loaded.messages)) {
      msgs = loaded.messages;
      writeCachedMessages(sessionId, msgs);
    }
  }
  if (!msgs || msgs.length === 0) return "";
  return msgs
    .map((m) => `${m.role === "assistant" ? "Wolf AI" : "You"}:\n${m.content}`)
    .join("\n\n");
}

if (sheetShareBtn) {
  sheetShareBtn.addEventListener("click", async () => {
    const target = selectedSheetSession;
    closeChatActionSheet();
    if (!target) return;

    const text = await getConversationTextForSession(target.session_id);
    if (!text) {
      showError("No messages available to share in this chat.");
      return;
    }

    const sharePayload = `${target.title}\n\n${text}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: target.title, text: sharePayload });
        return;
      } catch {
        // Fall through to clipboard copy
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(sharePayload);
      appendMessage("status", `Copied "${target.title}" conversation to clipboard.`);
    } else {
      showError("Sharing isn't supported in this browser preview.");
    }
  });
}

if (sheetPinBtn) {
  sheetPinBtn.addEventListener("click", () => {
    const target = selectedSheetSession;
    closeChatActionSheet();
    if (!target) return;

    const metaMap = readChatMetaMap();
    const current = metaMap[target.session_id] || {};
    metaMap[target.session_id] = {
      ...current,
      pinned: !target.pinned,
    };
    writeChatMetaMap(metaMap);
    reRenderEnrichedSessions();
  });
}

if (sheetNotebookBtn) {
  sheetNotebookBtn.addEventListener("click", async () => {
    const target = selectedSheetSession;
    closeChatActionSheet();
    if (!target) return;

    const entered = await openWolfDialog({
      title: "Add to notebook",
      description: "Enter a notebook collection name (or leave blank to remove).",
      withInput: true,
      defaultValue: target.notebook || "",
      placeholder: "e.g. Wolf collections",
      confirmText: "Save",
    });
    if (entered === null) return;

    const metaMap = readChatMetaMap();
    const current = metaMap[target.session_id] || {};
    metaMap[target.session_id] = {
      ...current,
      notebook: entered.trim(),
    };
    writeChatMetaMap(metaMap);
    reRenderEnrichedSessions();
  });
}

if (sheetRenameBtn) {
  sheetRenameBtn.addEventListener("click", async () => {
    const target = selectedSheetSession;
    closeChatActionSheet();
    if (!target) return;

    const renamed = await openWolfDialog({
      title: "Rename chat",
      withInput: true,
      defaultValue: target.title || "",
      placeholder: "Chat title...",
      confirmText: "Rename",
    });
    if (renamed === null) return;
    const cleanName = renamed.trim();
    if (!cleanName) return;

    const metaMap = readChatMetaMap();
    const current = metaMap[target.session_id] || {};
    metaMap[target.session_id] = {
      ...current,
      customTitle: cleanName,
    };
    writeChatMetaMap(metaMap);
    reRenderEnrichedSessions();
  });
}

if (sheetDeleteBtn) {
  sheetDeleteBtn.addEventListener("click", async () => {
    const target = selectedSheetSession;
    closeChatActionSheet();
    if (!target) return;

    const confirmed = await openWolfDialog({
      title: "Delete chat",
      description: `Delete "${target.title || target.session_id}"? This cannot be undone.`,
      confirmText: "Delete",
      danger: true,
    });
    if (!confirmed) return;

    const delRes = await aiClient.deleteSession(target.session_id);
    if (!delRes.ok) {
      showError(delRes.message);
      return;
    }

    const metaMap = readChatMetaMap();
    delete metaMap[target.session_id];
    writeChatMetaMap(metaMap);
    removeCachedMessages(target.session_id);

    if (target.session_id === aiClient.sessionId) {
      triggerNewChat();
    }
    await refreshSessionsList({ forceNetwork: true, showSpinnerIfEmpty: false });
  });
}

// FILES / LIBRARY SECTION HANDLER //
function getUploadedFilesKey() {
  return `wolf_ai_uploaded_files__${aiClient.appId}__${getCurrentUserId()}`;
}

function readUploadedFilesVault() {
  try {
    const raw = localStorage.getItem(getUploadedFilesKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeUploadedFilesVault(filesList) {
  try {
    localStorage.setItem(getUploadedFilesKey(), JSON.stringify(filesList));
  } catch {
    // Ignore storage quota issues on large files
  }
}

function formatUploadDate(isoString) {
  const d = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(d.getTime())) return "Just now";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

//LIBRARY COUNTS TRACKER HELPERS//
function getLibraryTrackerCounterKey(userId = "") {
  const activeUser =
    userId ||
    (typeof getCurrentUserId === "function" ? getCurrentUserId() : "") ||
    (typeof getActiveWorkspaceUser === "function" ? getActiveWorkspaceUser() : "guest");
  const safeUser = String(activeUser || "guest").trim().toLowerCase();
  return `wolf_${safeUser}_library_total`;
}

function recordLibraryUploadForTracker(entry, userId = "") {
  if (!entry || !entry.id) return 0;

  const key = getLibraryTrackerCounterKey(userId);
  const currentCount = Number(localStorage.getItem(key) || 0) || 0;

  // Seed baseline from existing vault length if this cumulative key hasn't been initialized yet
  const existingVaultCount =
    typeof readUploadedFilesVault === "function" ? readUploadedFilesVault().length : 0;
  const baseline = currentCount > 0 ? currentCount : Math.max(0, existingVaultCount - 1);

  const nextCount = baseline + 1;
  localStorage.setItem(key, String(nextCount));

  if (typeof notifyChatTracker === "function") {
    notifyChatTracker("uploaded library file");
  } else if (typeof sendTrackerHeartbeat === "function") {
    sendTrackerHeartbeat("uploaded library file");
  }

  return nextCount;
}

async function recordChatUploadToFilesSection(file, sourceMeta = {}) {
  if (!file) return null;

  const meta = sourceMeta && typeof sourceMeta === "object" ? sourceMeta : {};
  const isImage = Boolean(file.type && file.type.startsWith("image/"));
  const isText =
    Boolean(file.type && file.type.startsWith("text/")) ||
    /\.(txt|md|markdown|json|csv|js|mjs|cjs|ts|jsx|tsx|py|html|htm|css|scss|sql|yaml|yml|xml|sh|bash|c|cpp|h|hpp|java|kt|go|rs|php|rb|swift|toml|ini|log)$/i.test(
      file.name
    );

  let previewUrl = "";
  let textSnippet = "";

  if (isImage && file.size <= 500 * 1024) {
    previewUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(file);
    });
  } else if (isText && file.size <= 200 * 1024) {
    try {
      const rawText = await file.text();
      textSnippet = rawText.slice(0, 4000);
    } catch {
      textSnippet = "";
    }
  }

  const fallbackSessionId =
    typeof aiClient !== "undefined" && aiClient.sessionId ? aiClient.sessionId : "default";

  const entry = {
    id: `upload_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size || 0,
    isImage,
    previewUrl,
    textSnippet,
    uploadedAt: new Date().toISOString(),
    sessionId: meta.sessionId || fallbackSessionId,
    sessionTitle: meta.sessionTitle || "",
  };

  const current = readUploadedFilesVault();
  const next = [entry, ...current.filter((x) => x && x.id !== entry.id)];
  writeUploadedFilesVault(next);
  renderUploadedFilesList();

      const backendPayload = sanitizeLibraryEntry(entry); 
  if (backendPayload) {
    await persistLibraryItemToBackend(backendPayload);
  }

  incrementCumulativeLibraryCount(entry.id, 1);

  if (typeof incrementLibraryTrackerCount === "function") {
  const newLibTotal = incrementLibraryTrackerCount(1);
  console.log("[WOLF LIBRARY TRACKER] Incremented total to:", newLibTotal);
}

if (typeof notifyChatTracker === "function") {
  notifyChatTracker("archived library file");
} else if (typeof sendTrackerHeartbeat === "function") {
  sendTrackerHeartbeat("archived library file");
}

  return entry;

}

async function deleteUploadedFileEntry(fileId) {
  if (!fileId) return;
  const next = readUploadedFilesVault().filter((item) => item.id !== fileId);
  writeUploadedFilesVault(next);
  renderUploadedFilesList();
  await deleteLibraryItemFromBackend(fileId);
}

let librarySearchQuery = "";
let libraryTypeFilter = "all";

function matchesLibraryFilter(item) {
  if (!item || typeof item !== "object") return false;

  if (libraryTypeFilter === "image" && !item.isImage) {
    return false;
  }
  if (libraryTypeFilter === "doc" && item.isImage) {
    return false;
  }

  const q = librarySearchQuery.trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    item.name,
    item.type,
    item.sessionTitle,
    item.sessionId,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(q);
}

function renderUploadedFilesList() {
  const listEl = document.getElementById("ai-uploaded-files-list");
  const countBadgeEl = document.getElementById("sidebar-files-count");
  const totalLabelEl = document.getElementById("ai-files-total-label");
  const allItems = readUploadedFilesVault();
  const visibleItems = allItems.filter(matchesLibraryFilter);

  if (countBadgeEl) countBadgeEl.textContent = String(allItems.length);
  if (totalLabelEl) {
    totalLabelEl.textContent =
      visibleItems.length === allItems.length
        ? `${allItems.length} ${allItems.length === 1 ? "item" : "items"}`
        : `${visibleItems.length} of ${allItems.length} shown`;
  }
  if (!listEl) return;

  listEl.innerHTML = "";
  if (visibleItems.length === 0) {
    const empty = document.createElement("div");
    empty.className = "ai-files-empty";
    empty.textContent =
      allItems.length === 0
        ? "No files summarized or acted on yet."
        : "No Library files match your current search or filter.";
    listEl.appendChild(empty);
    return;
  }

  for (const item of visibleItems) {
    const row = document.createElement("div");
    row.className = "ai-file-card";
    row.title = item.sessionId
      ? `Open chat "${item.sessionTitle || item.sessionId}"`
      : "Open chat";

    row.addEventListener("click", () => {
      if (item.sessionId) {
        openChatSessionById(item.sessionId);
      }
    });

    const info = document.createElement("div");
    info.className = "ai-file-info";

    const badge = document.createElement("div");
    badge.className = "ai-file-icon-badge";
    if (item.isImage && item.previewUrl) {
      const thumb = document.createElement("img");
      thumb.src = item.previewUrl;
      thumb.alt = item.name;
      thumb.className = "ai-file-thumb";
      badge.appendChild(thumb);
    } else {
      const ext = (item.name.split(".").pop() || "FILE").toUpperCase().slice(0, 4);
      badge.textContent = ext === item.name.toUpperCase() ? "DOC" : ext;
    }
    info.appendChild(badge);

    const meta = document.createElement("div");
    meta.className = "ai-file-meta";

    const nameEl = document.createElement("div");
    nameEl.className = "ai-file-name";
    nameEl.textContent = item.name;

    const subRow = document.createElement("div");
    subRow.className = "ai-file-submeta";

    const dateEl = document.createElement("span");
    dateEl.className = "ai-file-date";
    dateEl.textContent = `Uploaded ${formatUploadDate(item.uploadedAt)}`;
    subRow.appendChild(dateEl);

    if (item.sessionTitle || item.sessionId) {
      const chatTag = document.createElement("span");
      chatTag.className = "ai-file-chat-tag";
      chatTag.textContent = `💬 ${item.sessionTitle || item.sessionId}`;
      subRow.appendChild(chatTag);
    }

    meta.appendChild(nameEl);
    meta.appendChild(subRow);
    info.appendChild(meta);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "ai-file-delete-btn";
    delBtn.title = `Delete ${item.name}`;
    delBtn.setAttribute("aria-label", `Delete ${item.name}`);
    delBtn.textContent = "🗑";
    delBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const confirmed =
        typeof openWolfDialog === "function"
          ? await openWolfDialog({
              title: "Remove file from Library?",
              description: `Remove "${item.name}" from your Library?`,
              confirmText: "Delete",
              danger: true,
            })
          : window.confirm(`Remove "${item.name}" from your Library?`);

      if (!confirmed) return;
      await deleteUploadedFileEntry(item.id);
    });

    row.appendChild(info);
    row.appendChild(delBtn);
    listEl.appendChild(row);
  }
}

function bindLibrarySearchAndFilter() {
  const searchEl = document.getElementById("library-search-input");
  const filterEl = document.getElementById("library-type-filter");

  if (searchEl && !searchEl.dataset.bound) {
    searchEl.dataset.bound = "1";
    searchEl.addEventListener("input", () => {
      librarySearchQuery = searchEl.value || "";
      renderUploadedFilesList();
    });
  }

  if (filterEl && !filterEl.dataset.bound) {
    filterEl.dataset.bound = "1";
    filterEl.addEventListener("change", () => {
      libraryTypeFilter = filterEl.value || "all";
      renderUploadedFilesList();
    });
  }
}

const filesPanelEl = document.getElementById("wolf-files-panel");
const sidebarFilesBtn = document.getElementById("sidebar-files-btn");
const filesBackToChatBtn = document.getElementById("files-back-to-chat-btn");
const filesSessionLabelEl = document.getElementById("files-session-label");

let previousLibraryState = null;

function closeSidebarDrawerBySwipe() {
  setSidebarOpen(false);
}

function captureCurrentSectionState() {
  const chatMainEl = document.querySelector(".chat-main, #chat-main");
  const nbPanelEl = document.getElementById("wolf-notebooks-panel");
  const searchPanelEl = document.getElementById("wolf-search-panel, #search-panel");

  return {
    chatWasHidden: chatMainEl ? chatMainEl.classList.contains("hidden") : false,
    nbWasHidden: nbPanelEl ? nbPanelEl.classList.contains("hidden") : true,
    searchWasHidden: searchPanelEl ? searchPanelEl.classList.contains("hidden") : true,
  };
}

function restorePreviousSectionState(state) {
  const chatMainEl = document.querySelector(".chat-main, #chat-main");
  const nbPanelEl = document.getElementById("wolf-notebooks-panel");
  const searchPanelEl = document.getElementById("wolf-search-panel, #search-panel");

  if (!state) {
    if (chatMainEl) chatMainEl.classList.remove("hidden");
    return;
  }

  if (chatMainEl) chatMainEl.classList.toggle("hidden", state.chatWasHidden);
  if (nbPanelEl) nbPanelEl.classList.toggle("hidden", state.nbWasHidden);
  if (searchPanelEl) searchPanelEl.classList.toggle("hidden", state.searchWasHidden);
}

function updateFilesSessionLabel() {
  if (!filesSessionLabelEl) return;
  filesSessionLabelEl.textContent = `App: ${aiClient.appId} · User: ${getCurrentUserId()}`;
}

function openFilesPanel() {
  if (!previousLibraryState) {
    previousLibraryState = captureCurrentSectionState();
  }

  updateFilesSessionLabel();
  renderUploadedFilesList();
  bindLibrarySearchAndFilter();

  const chatMainEl = document.querySelector(".chat-main, #chat-main");
  const nbPanelEl = document.getElementById("wolf-notebooks-panel");
  const searchPanelEl = document.getElementById("wolf-search-panel, #search-panel");

  if (chatMainEl) chatMainEl.classList.add("hidden");
  if (nbPanelEl) nbPanelEl.classList.add("hidden");
  if (searchPanelEl) searchPanelEl.classList.add("hidden");

  if (filesPanelEl) filesPanelEl.classList.remove("hidden");
  document.body.classList.add("files-panel-open");

  closeSidebarDrawerBySwipe();
}

function closeFilesPanel() {
  if (filesPanelEl) filesPanelEl.classList.add("hidden");
  document.body.classList.remove("files-panel-open");

  restorePreviousSectionState(previousLibraryState);
  previousLibraryState = null;
}

if (sidebarFilesBtn) {
  sidebarFilesBtn.addEventListener("click", openFilesPanel);
}

if (filesBackToChatBtn) {
  filesBackToChatBtn.addEventListener("click", closeFilesPanel);
}

if (attachDocBtn && docFileInput) {
  attachDocBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSending) return;
    docFileInput.click();
  });

  docFileInput.addEventListener("change", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const selected = docFileInput.files ? Array.from(docFileInput.files) : [];
    docFileInput.value = "";
    if (selected.length === 0 || isSending) return;

    clearError();
    setLoading(true);

    try {
      // 1. Save immediately to Library vault so it appears under Library with upload date
      for (const file of selected) {
        await recordChatUploadToFilesSection(file);
      
      }

      // 2. Upload to backend for AI context without inserting status bubbles into #messages
      const upRes = await aiClient.uploadDocuments(selected);
      if (upRes && upRes.ok) {
        setAttachedDocsBanner(upRes.documents);
        setMode("summarize");
        if (upRes.warnings && upRes.warnings.length > 0) {
          showError(upRes.warnings.join(" "));
        }
      } else if (upRes && upRes.message) {
        showError(upRes.message);
      }
    } catch {
      showError("Unexpected error while uploading files.");
    } finally {
      setLoading(false);
      if (inputEl) inputEl.focus();
    }
  });
}

const defaultSendBtnText = sendBtn ? sendBtn.textContent.trim() || "Send" : "Send";

function setLoading(loading) {
  isSending = loading;
  if (sendBtn) {
    sendBtn.disabled = loading;
    sendBtn.classList.toggle("is-sending", loading);
    sendBtn.textContent = loading ? "Sending..." : defaultSendBtnText;
  }
  if (inputEl) inputEl.disabled = loading;
  if (newChatBtn) newChatBtn.disabled = loading;
  if (sidebarNewChatBtn) sidebarNewChatBtn.disabled = loading;
  if (attachDocBtn) attachDocBtn.disabled = loading;
}

let lastSentSignature = "";
let lastSentAt = 0;

function hasRecentDuplicateBubble(text, sessionId) {
  const normalized = (text || "").trim().replace(/\s+/g, " ");
  if (!normalized) return true;

  const sig = `${sessionId || ""}::${normalized}`;
  const now = Date.now();

  if (sig === lastSentSignature && now - lastSentAt < 2500) {
    return true;
  }

  const userBubbles = messagesEl?.querySelectorAll(".msg.user");
  if (userBubbles && userBubbles.length > 0) {
    const lastBubbleText = (userBubbles[userBubbles.length - 1].textContent || "")
      .trim()
      .replace(/\s+/g, " ");
    if (lastBubbleText === normalized && now - lastSentAt < 4000) {
      return true;
    }
  }

  lastSentSignature = sig;
  lastSentAt = now;
  return false;
}

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSending) return;

  closeChatActionSheet();
  clearError();

  const prompt = inputEl.value.trim();
  if (!prompt) return;

  const activeUserId = getCurrentUserId();
  const currentSessionAtSend = aiClient.sessionId;
  const modeAtSend = currentMode;

  if (hasRecentDuplicateBubble(prompt, currentSessionAtSend)) {
    inputEl.value = "";
    resetInputSize();
    return;
  }

  // Clear input and lock UI immediately before async call
  inputEl.value = "";
  resetInputSize();
  setLoading(true);

  const activeProjId =
    localStorage.getItem(`wolf_${activeUserId}_activeProjectId`) || null;
  const workspaceContext = {
    ...buildWorkspaceContextForAI(activeUserId),
    active_project_id: activeProjId,
  };

  appendMessage("user", prompt);
  const typingBubble = appendMessage("status", "Thinking...");

  try {
    const result = await aiClient.sendMessage(prompt, modeAtSend, {
      workspaceContext,
    });

    if (aiClient.sessionId !== currentSessionAtSend) {
      return;
    }

    if (!result || !result.ok) {
      showError(
        result?.message ||
          result?.reply ||
          (result?.error_code
            ? `AI error (${result.error_code}). Please retry.`
            : "Could not reach the AI.")
      );
      return;
    }

    appendUniqueAiMessage(result.reply, result.actions, currentSessionAtSend);
    updateMetaLabel();
    syncConversationState();
    
    
try {
  await archivePendingFilesToLibrary();
} catch (archiveErr) {
  console.warn("[WolfUI] Library archive warning:", archiveErr);
}

    const prevCached = readCachedMessages(currentSessionAtSend) || [];
    writeCachedMessages(currentSessionAtSend, [
      ...prevCached,
      { role: "user", content: prompt },
      { role: "assistant", content: result.reply },
    ]);
    const turnsKey = `wolf_${activeUserId}_ai_turns`;
const nextTurns = (Number(localStorage.getItem(turnsKey) || 0) || 0) + 1;
localStorage.setItem(turnsKey, String(nextTurns));
notifyChatTracker("updated AI chats");


    await refreshSessionsList({ forceNetwork: true, showSpinnerIfEmpty: false });
    notifyChatTracker("updated AI chats");

  } catch (err) {
    console.error("[WolfUI] Submit error:", err);
    showError(err?.message || "Something went wrong while talking to the AI.");
  } finally {
    if (typingBubble && typingBubble.parentNode) {
      typingBubble.remove();
    }
    setLoading(false);
    inputEl.focus();
  }
  
});
let lastAppendedAiSignature = "";
let lastAppendedAiAt = 0;

function appendUniqueAiMessage(replyText, actions = [], sessionId = "") {
  const cleanReply = String(replyText || "").trim();
  const sig = `${sessionId || ""}::${cleanReply}`;
  const now = Date.now();

  if (cleanReply && sig === lastAppendedAiSignature && now - lastAppendedAiAt < 3000) {
    return null;
  }

  lastAppendedAiSignature = sig;
  lastAppendedAiAt = now;
  return appendMessage("ai", replyText, actions);
}

const ctxStart = performance.now();
const activeUserId = typeof getActiveWorkspaceUser === "function"
  ? getActiveWorkspaceUser()
  : null;
const workspaceContext = buildWorkspaceContextForAI(activeUserId);
console.log(
  `[WolfUI] workspaceContext built in ${(performance.now() - ctxStart).toFixed(1)}ms`
);
function mirrorParentWorkspaceTheme() {
  try {
    if (!window.parent || window.parent === window) return;
    const parentDoc = window.parent.document;
    const parentHtml = parentDoc.documentElement;
    const parentBody = parentDoc.body;
    if (!parentBody) return;

    const syncNow = () => {
      // 1. Copy data-* attributes (e.g., data-theme)
      for (const attr of Array.from(parentHtml.attributes)) {
        if (attr.name.startsWith("data-")) {
          document.documentElement.setAttribute(attr.name, attr.value);
        }
      }
      for (const attr of Array.from(parentBody.attributes)) {
        if (attr.name.startsWith("data-")) {
          document.body.setAttribute(attr.name, attr.value);
        }
      }

      // 2. Copy theme/appearance classes (without overwriting chat_ui's own classes)
      const themeClasses = Array.from(parentBody.classList).filter((cls) =>
        /theme|compact|glow|dark|light|blue|emerald|purple|amber|rose/i.test(cls)
      );
      for (const cls of Array.from(document.body.classList)) {
        if (/theme|compact|glow|dark|light|blue|emerald|purple|amber|rose/i.test(cls)) {
          document.body.classList.remove(cls);
        }
      }
      if (themeClasses.length > 0) {
        document.body.classList.add(...themeClasses);
      }

      // 3. Copy computed CSS custom properties (--*) directly from parent :root/body
      const computed = window.parent.getComputedStyle(parentHtml);
for (let i = 0; i < computed.length; i++) {
  const prop = computed[i];
  if (prop.startsWith("--")) {
    const val = computed.getPropertyValue(prop).trim();
    if (val) {
      document.documentElement.style.setProperty(prop, val);
    }
  }
}
syncWorkspaceVarsToAI();
    };

    syncNow();

    // Automatically re-sync whenever parent attributes or classes change
    const observer = new MutationObserver(syncNow);
    observer.observe(parentHtml, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    observer.observe(parentBody, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
  } catch (err) {
    console.warn("[WolfUI] Parent theme mirror skipped:", err);
  }
}
const WORKSPACE_VARS = [
  "--bg",
  "--surface",
  "--surface-light",
  "--border",
  "--text",
  "--muted",
  "--accent",
  "--accent-hover",
  "--danger",
  "--success",
];

function syncWorkspaceVarsToAI() {
  try {
    if (!window.parent || window.parent === window) return;
    const parentDoc = window.parent.document;
    const htmlStyles = window.parent.getComputedStyle(parentDoc.documentElement);
    const bodyStyles = parentDoc.body
      ? window.parent.getComputedStyle(parentDoc.body)
      : null;

    for (const varName of WORKSPACE_VARS) {
      const fromBody = bodyStyles ? bodyStyles.getPropertyValue(varName).trim() : "";
      const fromHtml = htmlStyles.getPropertyValue(varName).trim();
      const value = fromBody || fromHtml;

      if (value) {
        document.documentElement.style.setProperty(varName, value);
      }
    }
  } catch (err) {
    console.warn("[WolfUI] Could not sync CSS variables:", err);
  }
syncNotebooksThemeFromWorkspace();
}
const NOTEBOOK_FALLBACK_VARS = {
  "--nb-bg": "--bg",
  "--nb-panel": "--surface",
  "--nb-panel-2": "--surface-light",
  "--nb-border": "--border",
  "--nb-text": "--text",
  "--nb-muted": "--muted",
  "--nb-accent": "--accent",
  "--nb-accent-hover": "--accent-hover",
  "--nb-danger": "--danger",
  "--nb-success": "--success",
};

function syncNotebooksThemeFromWorkspace() {
  try {
    const nbPanel =
      document.getElementById("wolf-notebooks-panel") ||
      document.querySelector(".wolf-notebooks-panel");
    if (!nbPanel) return;

    const rootStyles = getComputedStyle(document.documentElement);
    const bodyStyles = document.body ? getComputedStyle(document.body) : null;

    // Mirror theme attributes/classes onto the notebooks panel for scoped selectors
    const activeTheme =
      document.documentElement.getAttribute("data-theme") ||
      document.body.getAttribute("data-theme") ||
      "";
    if (activeTheme) {
      nbPanel.setAttribute("data-theme", activeTheme);
    } else {
      nbPanel.removeAttribute("data-theme");
    }

    for (const [nbVar, wsVar] of Object.entries(NOTEBOOK_FALLBACK_VARS)) {
      const explicitNbVal =
        (bodyStyles ? bodyStyles.getPropertyValue(nbVar).trim() : "") ||
        rootStyles.getPropertyValue(nbVar).trim();
      const wsVal =
        (bodyStyles ? bodyStyles.getPropertyValue(wsVar).trim() : "") ||
        rootStyles.getPropertyValue(wsVar).trim();

      const resolved = explicitNbVal || wsVal;
      if (resolved) {
        nbPanel.style.setProperty(nbVar, resolved);
      }
    }
  } catch (err) {
    console.warn("[WolfUI] Notebooks theme sync skipped:", err);
  }
}

console.log({
  htmlClass: document.documentElement.className,
  bodyClass: document.body.className,
  bgVar: getComputedStyle(document.body).getPropertyValue("--bg"),
});

//FILES SECTION HANDLER//

async function handleChatFileSelection(fileList) {
  if (!fileList || fileList.length === 0) return;

  for (const file of Array.from(fileList)) {
    const saved = await recordChatUploadToFilesSection(file);
    if (!saved) continue;

    // Keep attachment reference for the AI prompt payload, without rendering
    // the file/image preview card into the chat message stream (#messages)
    if (Array.isArray(pendingAttachments)) {
      pendingAttachments.push(saved);
    }
  }
}

const chatFormEl = document.getElementById("chat-form");

if (chatFormEl) {
  chatFormEl.addEventListener("change", (e) => {
    if (e.target && e.target.id === "doc-file-input") {
      e.stopPropagation();
    }
  });
}

let pendingLibraryFiles = [];

async function archivePendingFilesToLibrary() {
  if (!Array.isArray(pendingLibraryFiles) || pendingLibraryFiles.length === 0) {
    return;
  }

  const batch = [...pendingLibraryFiles];
  pendingLibraryFiles = [];

  const sourceSessionId =
    typeof aiClient !== "undefined" && aiClient.sessionId ? aiClient.sessionId : "default";
  const metaMap = typeof readChatMetaMap === "function" ? readChatMetaMap() : {};
  const matchedSession = Array.isArray(latestSessions)
    ? latestSessions.find((s) => s.session_id === sourceSessionId)
    : null;
  const sourceSessionTitle =
    (metaMap[sourceSessionId] && metaMap[sourceSessionId].customTitle) ||
    (matchedSession && matchedSession.title) ||
    sourceSessionId;

  for (const file of batch) {
    await recordChatUploadToFilesSection(file, {
      sessionId: sourceSessionId,
      sessionTitle: sourceSessionTitle,
    });
  }
}

function setupCleanDocFileInput() {
  const oldInput = document.getElementById("doc-file-input");
  const oldBtn = document.getElementById("attach-doc-btn");
  if (!oldInput || !oldInput.parentNode) return null;

  const cleanInput = oldInput.cloneNode(true);
  oldInput.parentNode.replaceChild(cleanInput, oldInput);

  let cleanBtn = oldBtn;
  if (oldBtn && oldBtn.parentNode) {
    cleanBtn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(cleanBtn, oldBtn);
  }

  cleanInput.addEventListener("change", async (event) => {
    event.preventDefault();
    event.stopPropagation();

    const files = cleanInput.files ? Array.from(cleanInput.files) : [];
    cleanInput.value = "";
    if (!files.length || isSending) return;

    clearError();
    setLoading(true);

    try {
      // Stage in chat first so you can ask/summarize/act before moving to Library
      pendingLibraryFiles.push(...files);

      if (typeof aiClient !== "undefined" && typeof aiClient.uploadDocuments === "function") {
        const upRes = await aiClient.uploadDocuments(files);
        if (upRes && upRes.ok) {
          if (typeof setAttachedDocsBanner === "function") {
            setAttachedDocsBanner(upRes.documents);
          }
          if (typeof setMode === "function") {
            setMode("summarize");
          }
          const names = (upRes.documents || []).map((d) => d.filename).join(", ");
          if (names && !inputEl.value.trim()) {
            inputEl.value = `Summarize ${names}`;
            autoResizeInput();
            syncComposerTypingUI();
          }
          if (upRes.warnings && upRes.warnings.length > 0) {
            showError(upRes.warnings.join(" "));
          }
        } else if (upRes && upRes.message) {
          showError(upRes.message);
        }
      }
    } catch (err) {
      console.error("[WolfUI] File upload error:", err);
      showError("Unexpected error while uploading files.");
    } finally {
      setLoading(false);
      if (inputEl) inputEl.focus();
    }
  });

  if (cleanBtn) {
    cleanBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isSending) return;
      cleanInput.click();
    });
  }

  return cleanInput;
}

const docFileInputEl = setupCleanDocFileInput();
function clearPendingLibraryFiles() {
  pendingLibraryFiles = [];
}

async function openChatSessionById(sessionId) {
  if (!sessionId) return;

  if (filesPanelEl) filesPanelEl.classList.add("hidden");
  document.body.classList.remove("files-panel-open");
  previousLibraryState = null;

  const chatMainEl = document.querySelector(".chat-main, #chat-main");
  const nbPanelEl = document.getElementById("wolf-notebooks-panel");
  const searchPanelEl = document.getElementById("wolf-search-panel, #search-panel");
  if (chatMainEl) chatMainEl.classList.remove("hidden");
  if (nbPanelEl) nbPanelEl.classList.add("hidden");
  if (searchPanelEl) searchPanelEl.classList.add("hidden");

  if (typeof clearError === "function") clearError();
  if (typeof setSidebarOpen === "function") setSidebarOpen(false);
  if (typeof setAttachedDocsBanner === "function") setAttachedDocsBanner(null);

  aiClient.setSession(sessionId);
  if (typeof updateMetaLabel === "function") updateMetaLabel();
  if (typeof applySessionFilter === "function") applySessionFilter();

  const cachedMsgs =
    typeof readCachedMessages === "function" ? readCachedMessages(sessionId) : null;
  if (cachedMsgs && typeof renderSessionMessages === "function") {
    renderSessionMessages(cachedMsgs);
  } else if (messagesEl) {
    messagesEl.innerHTML = `<div class="empty-state">Loading chat...</div>`;
  }

  const token = ++activeLoadToken;
  const loaded = await aiClient.loadSession(sessionId);
  if (token !== activeLoadToken) return;

  if (!loaded.ok) {
    if (!cachedMsgs && typeof clearMessagesView === "function") {
      clearMessagesView("Could not load source chat right now.");
    }
    if (typeof showError === "function") showError(loaded.message);
    return;
  }

  if (typeof writeCachedMessages === "function") {
    writeCachedMessages(sessionId, loaded.messages);
  }
  if (typeof renderSessionMessages === "function") {
    renderSessionMessages(loaded.messages);
  }
}

//LIBRARY SECTION CONTROLLER //
function getLibraryUserId() {
  return (
    (typeof aiClient !== "undefined" && (aiClient.userId || aiClient.user_id)) ||
    window.__WOLF_USER_ID__ ||
    "default"
  );
}

//LIBRARY COUNTS TRACKER//
function getLibraryTrackerStoragePrefix(userId = "") {
  const rawId =
    userId ||
    (typeof getLibraryUserId === "function" ? getLibraryUserId() : "") ||
    (typeof getCurrentUserId === "function" ? getCurrentUserId() : "default");
  const safeUser = String(rawId || "default").trim().toLowerCase();
  return `wolf_${safeUser}_library`;
}

function getCumulativeLibraryCount(userId = "") {
  const prefix = getLibraryTrackerStoragePrefix(userId);
  const stored = Number(localStorage.getItem(`${prefix}_cumulative_count`) || 0) || 0;
  return stored;
}

function incrementCumulativeLibraryCount(entryId, amount = 1, userId = "") {
  const addNum = Math.max(0, Number(amount) || 0);
  if (addNum === 0) return getCumulativeLibraryCount(userId);

  const prefix = getLibraryTrackerStoragePrefix(userId);
  const seenKey = `${prefix}_seen_ids`;
  const countKey = `${prefix}_cumulative_count`;

  let seenIds = [];
  try {
    const rawSeen = localStorage.getItem(seenKey);
    const parsedSeen = rawSeen ? JSON.parse(rawSeen) : [];
    if (Array.isArray(parsedSeen)) seenIds = parsedSeen;
  } catch {
    seenIds = [];
  }

  if (entryId && seenIds.includes(entryId)) {
    return getCumulativeLibraryCount(userId);
  }
  getWolfTrackerSession().userId;

  const currentCount = Number(localStorage.getItem(countKey) || 0) || 0;
  const vaultLen =
    typeof readUploadedFilesVault === "function" ? readUploadedFilesVault().length : 0;

  // Seed baseline if this is the first time recording for this user
  const baseCount =
    currentCount > 0 ? currentCount : Math.max(0, vaultLen - addNum);

  const nextCount = baseCount + addNum;
  localStorage.setItem(countKey, String(nextCount));

  if (entryId) {
    seenIds.push(entryId);
    // Keep last 500 IDs so localStorage stays compact
    if (seenIds.length > 500) seenIds = seenIds.slice(-500);
    try {
      localStorage.setItem(seenKey, JSON.stringify(seenIds));
    } catch {
      // Ignore quota issues
    }
  }

  return nextCount;
}

function sanitizeLibraryEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  return {
    id: String(entry.id || `upload_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    name: String(entry.name || "Untitled"),
    type: String(entry.type || "application/octet-stream"),
    size: Number(entry.size || 0),
    isImage: Boolean(entry.isImage),
    uploadedAt: String(entry.uploadedAt || new Date().toISOString()),
    sessionId: String(entry.sessionId || ""),
    sessionTitle: String(entry.sessionTitle || ""),
  };
}

function mergeLibraryLists(primaryList = [], fallbackList = []) {
  const seen = new Set();
  const merged = [];
  for (const raw of [...primaryList, ...fallbackList]) {
    const clean = sanitizeLibraryEntry(raw);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    merged.push(clean);
  }
  return merged;
}

async function syncLibraryWithBackend() {
  const userId = encodeURIComponent(getLibraryUserId());
  const localItems = readUploadedFilesVault().map(sanitizeLibraryEntry).filter(Boolean);

  try {
    const res = await fetch(`${LIBRARY_API_BASE}?user_id=${userId}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    const remoteItems = Array.isArray(data.items)
      ? data.items.map(sanitizeLibraryEntry).filter(Boolean)
      : [];

    // If backend is empty but local cache has items, push local items up once
        // If backend has records, treat backend as source of truth and refresh local cache
    if (remoteItems.length > 0) {
      writeUploadedFilesVault(remoteItems);
      renderUploadedFilesList();
      return remoteItems;
    }

    // If backend is empty and local cache has items, seed backend once
    if (localItems.length > 0) {
      await fetch(`${LIBRARY_API_BASE}/sync`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: getLibraryUserId(), items: localItems }),
      });
      writeUploadedFilesVault(localItems);
      renderUploadedFilesList();
      return localItems;
    }

    writeUploadedFilesVault([]);
    renderUploadedFilesList();
    return [];
    
    const merged = mergeLibraryLists(remoteItems, localItems);
    writeUploadedFilesVault(merged);
    renderUploadedFilesList();
    return merged;
  } catch (err) {
    console.warn("[WolfUI] Using localStorage Library cache (backend offline):", err);
    renderUploadedFilesList();
    return localItems;
  }
}

async function persistLibraryItemToBackend(entry) {
  const clean = sanitizeLibraryEntry(entry);
  if (!clean) return;
  const userId = encodeURIComponent(getLibraryUserId());
  try {
    await fetch(`${LIBRARY_API_BASE}/upsert?user_id=${userId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clean),
    });
  } catch (err) {
    console.warn("[WolfUI] Queued in localStorage cache; backend sync pending:", err);
  }
}

async function deleteLibraryItemFromBackend(itemId) {
  if (!itemId) return;
  const userId = encodeURIComponent(getLibraryUserId());
  try {
    await fetch(`${LIBRARY_API_BASE}/${encodeURIComponent(itemId)}?user_id=${userId}`, {
      method: "DELETE",
    });
  } catch (err) {
    console.warn("[WolfUI] Deleted locally; backend delete will retry on sync:", err);
  }
}

function initChat() {
  activeLoadToken++;
  getCurrentUserId();
  aiClient.startNewChat();
  setMode("chat");
  setAttachedDocsBanner(null);
  updateMetaLabel();
  renderUploadedFilesList();
  clearMessagesView("Wolf AI ready — Ask anything or tap + to attach files.");
  syncConversationState();
  const innerAiTitleEl =
  document.getElementById("inner-ai-title") ||
  document.querySelector(".inner-ai-title");
if (innerAiTitleEl) {
  innerAiTitleEl.style.display = "none";
}
mirrorParentWorkspaceTheme();
syncWorkspaceVarsToAI();
syncLibraryWithBackend();
bindLibrarySearchAndFilter();
}

initChat();
