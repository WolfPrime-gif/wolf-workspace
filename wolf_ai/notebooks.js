// CONNECTOR FOR WOLF WORKSPACE AND WOLF AI //
import {
  getActiveWorkspaceUser,
  handleWorkspaceAction,
} from "../wolf_workspace_bridge.js";

const BASE_URL =
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "localhost"
    ? "http://127.0.0.1:8000"
    : "https://wolf-workspace-production.up.railway.app";

const APP_ID = "wolf_workspace";

const ACCEPTED_DOC_EXTENSIONS =
  /\.(pdf|txt|md|markdown|json|csv|js|mjs|cjs|ts|jsx|tsx|py|html|htm|css|scss|sql|yaml|yml|xml|sh|bash|c|cpp|h|hpp|java|kt|go|rs|php|rb|swift|env|toml|ini|log)$/i;

function getCurrentUserId() {
  return getActiveWorkspaceUser();
}

function notifyWorkspaceTracker(label) {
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
    console.warn("Tracker notify skipped:", err);
  }
}

function getChatMetaKey() {
  return `wolf_ai_chat_meta__${APP_ID}__${getCurrentUserId()}`;
}

function getMsgsCacheKey() {
  return `wolf_ai_msgs_cache__${APP_ID}__${getCurrentUserId()}`;
}

function getNotebooksCacheKey() {
  window.getNotebooksCacheKey = getNotebooksCacheKey;
  return `wolf_ai_notebooks_cache__${APP_ID}__${getCurrentUserId()}`;
}

const nbSelectEl = document.getElementById("nb-select");
const addNoteForm = document.getElementById("add-note-form");
const nbTitleInput = document.getElementById("nb-item-title");
const nbContentInput = document.getElementById("nb-item-content");
const nbDocInput = document.getElementById("nb-doc-input");
const nbUploadDocBtn = document.getElementById("nb-upload-doc-btn");
const collectionsListEl = document.getElementById("notebook-collections-list");
const nbSessionLabel = document.getElementById("session-label");

const deleteBackdropEl = document.getElementById("delete-modal-backdrop");
const deleteModalEl = document.getElementById("delete-modal");
const deleteModalDescEl = document.getElementById("delete-modal-desc");
const cancelDeleteBtn = document.getElementById("cancel-delete-btn");
const confirmDeleteBtn = document.getElementById("confirm-delete-btn");

const editBackdropEl = document.getElementById("edit-modal-backdrop");
const editModalEl = document.getElementById("edit-modal");
const editTitleInput = document.getElementById("edit-note-title");
const editContentInput = document.getElementById("edit-note-content");
const cancelEditBtn = document.getElementById("cancel-edit-btn");
const saveEditBtn = document.getElementById("save-edit-btn");

const expandedItemIds = new Set();
let pendingDeleteAction = null;
let pendingEditTarget = null;
let latestNotebooks = [];
let nbSearchQuery = "";
let nbSelectedCollection = "all";

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function formatFileSize(bytes) {
  const num = Number(bytes || 0);
  if (!num) return "0 B";
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function syncNoteToWorkspace(notebookName, title, content, extraTags = []) {
  try {
    handleWorkspaceAction("create_note", {
      title: title || "Notebook Note",
      body: content,
      category: notebookName || "General",
      tags: ["wolf-notebook", String(notebookName || "general").toLowerCase(), ...extraTags],
    });
  } catch {
    // Ignore bridge sync errors if no project exists yet
  }
}

function getLinkedChatsByNotebook() {
  const metaMap = readJson(getChatMetaKey(), {});
  const msgsCache = readJson(getMsgsCacheKey(), {});
  const grouped = new Map();

  for (const [sessionId, meta] of Object.entries(metaMap || {})) {
    const nbName = meta && meta.notebook ? String(meta.notebook).trim() : "";
    if (!nbName) continue;

    let preview = "";
    const cachedMsgs = msgsCache && Array.isArray(msgsCache[sessionId]) ? msgsCache[sessionId] : null;
    if (cachedMsgs && cachedMsgs.length > 0) {
      preview = cachedMsgs
        .slice(-4)
        .map((m) => `${m.role === "user" ? "You" : "Wolf AI"}: ${String(m.content || m.text || "").trim()}`)
        .filter(Boolean)
        .join("\n\n");
    }

    if (!preview) {
      preview = meta.summary || meta.preview || `Linked chat session (${sessionId}). Open Wolf AI to continue this chat.`;
    }

    if (!grouped.has(nbName)) grouped.set(nbName, []);
    grouped.get(nbName).push({
      id: `linked_chat_${sessionId}`,
      sessionId,
      title: `💬 ${meta.title || sessionId}`,
      content: preview,
      isLinkedChat: true,
    });
  }

  return grouped;
}

function mergeNotebookEntries(apiNotebooks) {
  const safeList = Array.isArray(apiNotebooks) ? apiNotebooks : [];
  const cachedList = readJson(getNotebooksCacheKey(), []);
  const cachedByName = new Map(
    (Array.isArray(cachedList) ? cachedList : []).map((nb) => [nb.name, nb])
  );
  const linkedChatsByNb = getLinkedChatsByNotebook();
  const allNames = collectNotebookNames(safeList);

  return allNames.map((name) => {
    const apiNb = safeList.find((n) => n.name === name);
    const cachedNb = cachedByName.get(name);

    const baseItems =
      apiNb && Array.isArray(apiNb.items) && apiNb.items.length > 0
        ? [...apiNb.items]
        : cachedNb && Array.isArray(cachedNb.items)
        ? [...cachedNb.items]
        : [];

    const docs =
      apiNb && Array.isArray(apiNb.docs) && apiNb.docs.length > 0
        ? [...apiNb.docs]
        : cachedNb && Array.isArray(cachedNb.docs)
        ? [...cachedNb.docs]
        : [];

    const linkedChats = linkedChatsByNb.get(name) || [];
    const existingIds = new Set(baseItems.map((it) => String(it.id)));
    const existingTitles = new Set(
      baseItems.map((it) => String(it.title || "").replace(/^💬\s*/, "").trim().toLowerCase())
    );

    const mergedItems = [...baseItems];
    for (const chatEntry of linkedChats) {
      const cleanChatTitle = String(chatEntry.title || "").replace(/^💬\s*/, "").trim().toLowerCase();
      if (!existingIds.has(chatEntry.id) && !existingTitles.has(cleanChatTitle)) {
        mergedItems.push(chatEntry);
      }
    }

    return {
      name,
      updated_at: (apiNb && apiNb.updated_at) || (cachedNb && cachedNb.updated_at) || new Date().toISOString(),
      items: mergedItems,
      docs,
    };
  });
}

function updateSessionLabel() {
  const activeUser = getCurrentUserId();
  if (nbSessionLabel) {
    nbSessionLabel.textContent = `App: ${APP_ID} · User: ${activeUser}`;
  }
}

updateSessionLabel();
window.addEventListener("storage", (event) => {
  if (
    event.key === "wolf_current_user" ||
    event.key === getChatMetaKey() ||
    event.key === getNotebooksCacheKey()
  ) {
    updateSessionLabel();
    loadNotebooksData();
  }
});

function renderNotebooksView(notebooks) {
  const merged = mergeNotebookEntries(notebooks);
  latestNotebooks = merged;
  const names = merged.map((nb) => nb.name);
  renderNotebookSelect(names);
  syncNotebookFilterDropdown(names);
  renderCollections(getFilteredNotebooks(latestNotebooks));
}

function bindNotebookSearchControls() {
  const searchEl = document.getElementById("nb-search-input");
  const filterSelect = document.getElementById("nb-filter-select");

  if (searchEl && !searchEl.dataset.bound) {
    searchEl.dataset.bound = "1";
    searchEl.addEventListener("input", () => {
      nbSearchQuery = searchEl.value || "";
      renderCollections(getFilteredNotebooks(latestNotebooks));
    });
  }

  if (filterSelect && !filterSelect.dataset.bound) {
    filterSelect.dataset.bound = "1";
    filterSelect.addEventListener("change", () => {
      nbSelectedCollection = filterSelect.value || "all";
      renderCollections(getFilteredNotebooks(latestNotebooks));
    });
  }
}

bindNotebookSearchControls();


function openDeleteModal({ label, onConfirm }) {
  pendingDeleteAction = onConfirm;
  if (deleteModalDescEl) {
    deleteModalDescEl.textContent = `Delete "${label}"? This cannot be undone.`;
  }
  if (deleteBackdropEl) deleteBackdropEl.classList.add("open");
  if (deleteModalEl) deleteModalEl.classList.add("open");
}

function closeDeleteModal() {
  pendingDeleteAction = null;
  if (deleteBackdropEl) deleteBackdropEl.classList.remove("open");
  if (deleteModalEl) deleteModalEl.classList.remove("open");
}

if (cancelDeleteBtn) cancelDeleteBtn.addEventListener("click", closeDeleteModal);
if (deleteBackdropEl) deleteBackdropEl.addEventListener("click", closeDeleteModal);

if (confirmDeleteBtn) {
  confirmDeleteBtn.addEventListener("click", async () => {
    const action = pendingDeleteAction;
    closeDeleteModal();
    if (typeof action === "function") {
      await action();
    }
    
  });
}

function openEditModal(nbName, item) {
  pendingEditTarget = { nbName, item };
  if (editTitleInput) editTitleInput.value = item.title || "Note";
  if (editContentInput) editContentInput.value = item.content || "";
  if (editBackdropEl) editBackdropEl.classList.add("open");
  if (editModalEl) editModalEl.classList.add("open");
  if (editTitleInput) setTimeout(() => editTitleInput.focus(), 40);
}

function closeEditModal() {
  pendingEditTarget = null;
  if (editBackdropEl) editBackdropEl.classList.remove("open");
  if (editModalEl) editModalEl.classList.remove("open");
}

if (cancelEditBtn) cancelEditBtn.addEventListener("click", closeEditModal);
if (editBackdropEl) editBackdropEl.addEventListener("click", closeEditModal);

if (saveEditBtn) {
  saveEditBtn.addEventListener("click", async () => {
    const current = pendingEditTarget;
    if (!current) return;
    const nextTitle = (editTitleInput ? editTitleInput.value : "").trim() || "Note";
    const nextContent = (editContentInput ? editContentInput.value : "").trim();
    if (!nextContent) return;
    closeEditModal();

    const userId = getCurrentUserId();
    const cacheKey = getNotebooksCacheKey();
    const { nbName, item } = current;

    try {
      const res = await fetch(`${BASE_URL}/api/notebooks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_id: APP_ID,
          user_id: userId,
          notebook: nbName,
          item_id: item.id,
          title: nextTitle,
          content: nextContent,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok && Array.isArray(data.notebooks)) {
        writeJson(cacheKey, data.notebooks);
        renderNotebooksView(data.notebooks);
        return;
      }
    } catch {
      // Offline fallback
    }

    const cached = readJson(cacheKey, []);
    const nb = cached.find((n) => n.name === nbName);
    if (nb && Array.isArray(nb.items)) {
      const target = nb.items.find((x) => x.id === item.id);
      if (target) {
        target.title = nextTitle;
        target.content = nextContent;
        writeJson(cacheKey, cached);
      }
    }
    renderNotebooksView(cached);
  });
}

function renderNotebookSelect(names) {
  if (!nbSelectEl) return;
  const prev = nbSelectEl.value;
  nbSelectEl.innerHTML = "";
  for (const name of names) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    nbSelectEl.appendChild(opt);
  }
  if (prev && names.includes(prev)) {
    nbSelectEl.value = prev;
  }
}

async function performDeleteNotebookItem(nbName, itemId) {
  const userId = getCurrentUserId();
  const cacheKey = getNotebooksCacheKey();

  try {
    const params = new URLSearchParams({
      app_id: APP_ID,
      user_id: userId,
      notebook: nbName,
      item_id: itemId,
    });
    const res = await fetch(`${BASE_URL}/api/notebooks?${params.toString()}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok && Array.isArray(data.notebooks)) {
      expandedItemIds.delete(itemId);
      writeJson(cacheKey, data.notebooks);
      renderNotebooksView(data.notebooks);
      return;
    }
  } catch {
    // Offline fallback
  }

  const cached = readJson(cacheKey, []);
  const nb = cached.find((n) => n.name === nbName);
  if (nb && Array.isArray(nb.items)) {
    nb.items = nb.items.filter((x) => x.id !== itemId);
    writeJson(cacheKey, cached);
  }
  expandedItemIds.delete(itemId);
  renderNotebooksView(cached);
}

function deleteNotebookDoc(nbName, docId) {
  const cacheKey = getNotebooksCacheKey();
  const cached = readJson(cacheKey, []);
  const nb = cached.find((n) => n.name === nbName);
  if (nb && Array.isArray(nb.docs)) {
    nb.docs = nb.docs.filter((d) => d.id !== docId);
    writeJson(cacheKey, cached);
  }
  expandedItemIds.delete(docId);
  renderNotebooksView(cached);
}

async function readUploadedDocument(file, notebookName) {
  const isTextOrCode =
    file.type.startsWith("text/") ||
    file.type.includes("json") ||
    file.type.includes("javascript") ||
    file.type.includes("xml") ||
    ACCEPTED_DOC_EXTENSIONS.test(file.name) && !/\.pdf$/i.test(file.name);

  let textPreview = "";
  let dataUrl = "";

  if (isTextOrCode) {
    const fullText = await file.text();
    textPreview = fullText.slice(0, 25000);
  } else {
    dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  return {
    id: `nbdoc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    type: file.type || "application/octet-stream",
    size: file.size || 0,
    notebook: notebookName,
    textPreview,
    dataUrl,
    uploadedAt: new Date().toISOString(),
  };
}

async function handleNotebookFilesSelected(files) {
  const notebookName = nbSelectEl ? nbSelectEl.value : "";
  if (!notebookName || !files || files.length === 0) return;

  const cacheKey = getNotebooksCacheKey();
  const cached = readJson(cacheKey, []);
  let targetNb = cached.find((n) => n.name === notebookName);
  if (!targetNb) {
    targetNb = {
      name: notebookName,
      updated_at: new Date().toISOString(),
      items: [],
      docs: [],
    };
    cached.unshift(targetNb);
  }
  if (!Array.isArray(targetNb.docs)) {
    targetNb.docs = [];
  }

  for (const file of Array.from(files)) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf && !ACCEPTED_DOC_EXTENSIONS.test(file.name) && !file.type.startsWith("text/")) {
      continue;
    }
    const docRecord = await readUploadedDocument(file, notebookName);
    targetNb.docs.unshift(docRecord);
  }

  targetNb.updated_at = new Date().toISOString();
  writeJson(cacheKey, cached);
  if (nbDocInput) nbDocInput.value = "";
  renderNotebooksView(cached);
  const nbUploadStatusEl = document.getElementById("nb-upload-status");

function setUploadStatus(message) {
  if (!nbUploadStatusEl) return;
  nbUploadStatusEl.textContent = message || "";
  if (message) {
    clearTimeout(setUploadStatus._timer);
    setUploadStatus._timer = setTimeout(() => {
      if (nbUploadStatusEl.textContent === message) {
        nbUploadStatusEl.textContent = "";
      }
    }, 3000);
  }
}

}

if (nbUploadDocBtn && nbDocInput) {
  nbUploadDocBtn.addEventListener("click", () => nbDocInput.click());

}

if (nbDocInput) {
  nbDocInput.addEventListener("change", async (e) => {
    await handleNotebookFilesSelected(e.target.files);
  });
}

function renderCollections(mergedNotebooks) {
  if (!collectionsListEl) return;
  collectionsListEl.innerHTML = "";

  for (const nb of mergedNotebooks) {
    const name = nb.name;
    const items = Array.isArray(nb.items) ? nb.items : [];
    const docs = Array.isArray(nb.docs) ? nb.docs : [];

    const box = document.createElement("div");
    box.className = "nb-collection-box";

    const headerRow = document.createElement("div");
    headerRow.className = "nb-collection-header-row";

    const heading = document.createElement("div");
    heading.className = "nb-collection-name";
    heading.textContent = `📓 ${name}${docs.length ? ` · ${docs.length} file${docs.length > 1 ? "s" : ""}` : ""}`;

    const delCollectionBtn = document.createElement("button");
    delCollectionBtn.type = "button";
    delCollectionBtn.className = "nb-mini-btn del";
    delCollectionBtn.title = `Delete ${name} collection`;
    delCollectionBtn.textContent = "🗑";
    delCollectionBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openDeleteModal({
        label: `"${name}" collection and everything inside it`,
        onConfirm: () => performDeleteNotebookCollection(name),
      });
    });

    headerRow.appendChild(heading);
    headerRow.appendChild(delCollectionBtn);
    box.appendChild(headerRow);

    if (items.length === 0 && docs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "nb-empty-text";
      empty.textContent = "No items added yet.";
      box.appendChild(empty);
    }

    for (const it of items) {
      const card = document.createElement("div");
      const isOpen = expandedItemIds.has(it.id);
      card.className = `nb-entry-card ${isOpen ? "open" : ""}`;

      const header = document.createElement("div");
      header.className = "nb-entry-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "nb-entry-title-wrap";

      const chev = document.createElement("span");
      chev.className = "nb-chevron";
      chev.textContent = isOpen ? "▾" : "▸";

      const t = document.createElement("span");
      t.className = "nb-entry-title";
      t.textContent = it.title || "Untitled Note";

      titleWrap.appendChild(chev);
      titleWrap.appendChild(t);

      const body = document.createElement("div");
      body.className = "nb-entry-body";
      body.textContent = it.content || "(No details)";

      header.addEventListener("click", () => {
        const nowOpen = card.classList.toggle("open");
        if (nowOpen) {
          expandedItemIds.add(it.id);
          chev.textContent = "▾";
        } else {
          expandedItemIds.delete(it.id);
          chev.textContent = "▸";
        }
      });

      const actions = document.createElement("div");
      actions.className = "nb-entry-actions";
      actions.addEventListener("click", (ev) => ev.stopPropagation());

      if (!it.isLinkedChat) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "nb-mini-btn";
        editBtn.title = "Edit note";
        editBtn.textContent = "✎";
        editBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openEditModal(name, it);
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "nb-mini-btn del";
        delBtn.title = "Delete note";
        delBtn.textContent = "🗑";
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openDeleteModal({
            label: it.title || "this note",
            onConfirm: () => performDeleteNotebookItem(name, it.id),
          });
        });

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
      }

      header.appendChild(titleWrap);
      header.appendChild(actions);

      card.appendChild(header);
      card.appendChild(body);
      box.appendChild(card);
    }

    for (const doc of docs) {
      const docCard = document.createElement("div");
      const isOpen = expandedItemIds.has(doc.id);
      docCard.className = `nb-entry-card nb-doc-card ${isOpen ? "open" : ""}`;

      const header = document.createElement("div");
      header.className = "nb-entry-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "nb-entry-title-wrap";

      const chev = document.createElement("span");
      chev.className = "nb-chevron";
      chev.textContent = isOpen ? "▾" : "▸";

      const t = document.createElement("span");
      t.className = "nb-entry-title";
      t.textContent = `📄 ${doc.name} (${formatFileSize(doc.size)})`;

      titleWrap.appendChild(chev);
      titleWrap.appendChild(t);

      const body = document.createElement("div");
      body.className = "nb-entry-body";
      if (doc.textPreview) {
        body.textContent = doc.textPreview;
      } else if (doc.dataUrl) {
        body.innerHTML = `PDF/file stored in notebook (${formatFileSize(doc.size)}). <a href="${doc.dataUrl}" download="${doc.name}">Download file</a>`;
      } else {
        body.textContent = `Stored document: ${doc.name} (${formatFileSize(doc.size)})`;
      }

      header.addEventListener("click", () => {
        const nowOpen = docCard.classList.toggle("open");
        if (nowOpen) {
          expandedItemIds.add(doc.id);
          chev.textContent = "▾";
        } else {
          expandedItemIds.delete(doc.id);
          chev.textContent = "▸";
        }
      });

      const actions = document.createElement("div");
      actions.className = "nb-entry-actions";
      actions.addEventListener("click", (ev) => ev.stopPropagation());

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "nb-mini-btn del";
      delBtn.title = "Remove file";
      delBtn.textContent = "🗑";
      delBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openDeleteModal({
          label: doc.name,
          onConfirm: () => deleteNotebookDoc(name, doc.id),
        });
      });

      actions.appendChild(delBtn);
      header.appendChild(titleWrap);
      header.appendChild(actions);

      docCard.appendChild(header);
      docCard.appendChild(body);
      box.appendChild(docCard);
    }

    collectionsListEl.appendChild(box);
  }
}

//AND NEW NOTEBOOK COLLECTION NAME//
const nbNewCollectionInput = document.getElementById("nb-new-collection-input");
const nbCreateCollectionBtn = document.getElementById("nb-create-collection-btn");
function collectNotebookNames(apiNotebooks) {
  const names = new Set();

  for (const nb of apiNotebooks || []) {
    if (nb && nb.name) names.add(String(nb.name).trim());
  }

  const cachedList = readJson(getNotebooksCacheKey(), []);
  for (const nb of Array.isArray(cachedList) ? cachedList : []) {
    if (nb && nb.name) names.add(String(nb.name).trim());
  }

  const metaMap = readJson(getChatMetaKey(), {});
  for (const m of Object.values(metaMap || {})) {
    if (m && m.notebook) names.add(String(m.notebook).trim());
  }

  if (names.size === 0) {
    names.add("Wolf collections");
  }

  return Array.from(names).filter(Boolean);
}

async function createNotebookCollection(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return;

  const cacheKey = getNotebooksCacheKey();
  const userId = getCurrentUserId();
  const cached = readJson(cacheKey, []);
  const exists =
    Array.isArray(cached) &&
    cached.some((n) => n && String(n.name).trim().toLowerCase() === name.toLowerCase());

  let nextList = Array.isArray(cached) ? [...cached] : [];

  if (!exists) {
    nextList.unshift({
      name,
      updated_at: new Date().toISOString(),
      items: [],
      docs: [],
    });
    writeJson(cacheKey, nextList);
  }

  // Persist collection on the backend so it survives page refreshes
  try {
    const res = await fetch(`${BASE_URL}/api/notebooks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        app_id: APP_ID,
        user_id: userId,
        notebook: name,
        // Adjust or omit fields below if your backend requires a note or accepts an empty collection
        title: "",
        content: "",
        create_collection_only: true,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok && Array.isArray(data.notebooks)) {
      nextList = mergeNotebookEntries(data.notebooks);
      writeJson(cacheKey, nextList);
    }
  } catch {
    // Keep local cache if offline or request fails
  }

  notifyWorkspaceTracker("updated notebooks");
  renderNotebooksView(nextList);

  if (nbSelectEl) {
    nbSelectEl.value = name;
  }
  if (nbNewCollectionInput) {
    nbNewCollectionInput.value = "";
  }
  if (typeof setUploadStatus === "function") {
    setUploadStatus(`Created collection "${name}".`);
  }
}

async function performDeleteNotebookCollection(nbName) {
  const userId = getCurrentUserId();
  const cacheKey = getNotebooksCacheKey();
  const chatMetaKey = getChatMetaKey();

  try {
    const params = new URLSearchParams({
      app_id: APP_ID,
      user_id: userId,
      notebook: nbName,
      delete_collection: "true",
    });
    await fetch(`${BASE_URL}/api/notebooks?${params.toString()}`, {
      method: "DELETE",
    });
  } catch {
    // Offline fallback below
  }

  const cached = readJson(cacheKey, []);
  const filtered = (Array.isArray(cached) ? cached : []).filter(
    (n) => n && n.name !== nbName
  );
  writeJson(cacheKey, filtered);
  notifyWorkspaceTracker("updated notebooks");

  // Also clear any chat tags pointing to this deleted notebook so it doesn't reappear
  const metaMap = readJson(chatMetaKey, {});
  let metaChanged = false;
  for (const [sessionId, meta] of Object.entries(metaMap || {})) {
    if (meta && String(meta.notebook || "").trim() === nbName) {
      metaMap[sessionId] = { ...meta, notebook: "" };
      metaChanged = true;
    }
  }
  if (metaChanged) {
    writeJson(chatMetaKey, metaMap);
  }

  renderNotebooksView(filtered);
  if (typeof setUploadStatus === "function") {
    setUploadStatus(`Deleted collection "${nbName}".`);
  }
}

if (nbCreateCollectionBtn && nbNewCollectionInput) {
  nbCreateCollectionBtn.addEventListener("click", () => {
    createNotebookCollection(nbNewCollectionInput.value);
  });

  nbNewCollectionInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      createNotebookCollection(nbNewCollectionInput.value);
    }
  });
  
}

async function loadNotebooksData() {
  updateSessionLabel();
  const userId = getCurrentUserId();
  const cacheKey = getNotebooksCacheKey();
  const notebooks = readJson(cacheKey, []);
  renderNotebooksView(notebooks);

  try {
    const params = new URLSearchParams({ app_id: APP_ID, user_id: userId });
    const res = await fetch(`${BASE_URL}/api/notebooks?${params.toString()}`);
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok && Array.isArray(data.notebooks)) {
      const merged = mergeNotebookEntries(data.notebooks);
      writeJson(cacheKey, merged);
      notifyWorkspaceTracker("updated notebooks");

      renderNotebooksView(merged);
    }
  } catch {
    // Keep local cached notebooks if offline
  }
}

if (addNoteForm) {
  addNoteForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const notebook = nbSelectEl ? nbSelectEl.value : "";
    const title = nbTitleInput ? nbTitleInput.value.trim() : "";
    const content = nbContentInput ? nbContentInput.value.trim() : "";
    if (!notebook || !content) return;

    const cleanTitle = title || "Note";
    const userId = getCurrentUserId();
    const cacheKey = getNotebooksCacheKey();
    let nextNotebooks = null;

    try {
      const res = await fetch(`${BASE_URL}/api/notebooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_id: APP_ID,
          user_id: userId,
          notebook,
          title: cleanTitle,
          content,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.ok && Array.isArray(data.notebooks)) {
        nextNotebooks = data.notebooks;
        writeJson(cacheKey, nextNotebooks);
      }
    } catch {
      // Offline fallback below
    }

    if (!nextNotebooks) {
      const cached = readJson(cacheKey, []);
      let target = cached.find((n) => n.name === notebook);
      if (!target) {
        target = { name: notebook, updated_at: new Date().toISOString(), items: [], docs: [] };
        cached.unshift(target);
      }
      if (!Array.isArray(target.items)) target.items = [];
      target.items.unshift({
        id: `local_${Date.now()}`,
        title: cleanTitle,
        content,
        created_at: new Date().toISOString(),
      });
      writeJson(cacheKey, cached);
      nextNotebooks = cached;
    }

    syncNoteToWorkspace(notebook, cleanTitle, content);

    if (nbTitleInput) nbTitleInput.value = "";
    if (nbContentInput) nbContentInput.value = "";
    renderNotebooksView(nextNotebooks);
    notifyWorkspaceTracker("updated notebooks");
  });
  
}

//CHANGE THEME WITH WORKSPACE//
const NB_WORKSPACE_VARS = [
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

function getTopWorkspaceWindow() {
  try {
    if (window.top && window.top.document) {
      return window.top;
    }
  } catch {
    // Cross-origin fallback below
  }

  let current = window;
  try {
    while (current.parent && current.parent !== current) {
      current = current.parent;
    }
  } catch {
    // Stop at highest accessible ancestor
  }
  return current !== window ? current : null;
}

function copyThemeFromWindow(sourceWin) {
  if (!sourceWin || !sourceWin.document) return false;
  const srcHtml = sourceWin.document.documentElement;
  const srcBody = sourceWin.document.body;
  if (!srcHtml && !srcBody) return false;

  let appliedAny = false;

  if (srcHtml) {
    for (const attr of Array.from(srcHtml.attributes)) {
      if (attr.name.startsWith("data-")) {
        document.documentElement.setAttribute(attr.name, attr.value);
        appliedAny = true;
      }
    }
  }

  if (srcBody) {
    for (const attr of Array.from(srcBody.attributes)) {
      if (attr.name.startsWith("data-")) {
        document.body.setAttribute(attr.name, attr.value);
        appliedAny = true;
      }
    }

    const themeClasses = Array.from(srcBody.classList).filter((cls) =>
      /theme|compact|glow|dark|light|blue|emerald|purple|amber|rose/i.test(cls)
    );
    for (const cls of Array.from(document.body.classList)) {
      if (/theme|compact|glow|dark|light|blue|emerald|purple|amber|rose/i.test(cls)) {
        document.body.classList.remove(cls);
      }
    }
    if (themeClasses.length > 0) {
      document.body.classList.add(...themeClasses);
      appliedAny = true;
    }
  }

  const htmlStyle = srcHtml ? sourceWin.getComputedStyle(srcHtml) : null;
  const bodyStyle = srcBody ? sourceWin.getComputedStyle(srcBody) : null;

  for (const varName of NB_WORKSPACE_VARS) {
    const val =
      (bodyStyle ? bodyStyle.getPropertyValue(varName).trim() : "") ||
      (htmlStyle ? htmlStyle.getPropertyValue(varName).trim() : "");
    if (val) {
      document.documentElement.style.setProperty(varName, val);
      if (document.body) {
        document.body.style.setProperty(varName, val);
      }
      appliedAny = true;
    }
  }

  return appliedAny;
}

function applyNotebooksThemeFromWorkspace() {
  try {
    const topWin = getTopWorkspaceWindow();
    if (topWin && copyThemeFromWindow(topWin)) {
      return;
    }

    // Fallback to direct parent (AI frame) if top isn't accessible
    if (window.parent && window.parent !== window && copyThemeFromWindow(window.parent)) {
      return;
    }

    // Fallback to localStorage theme keys
    const savedTheme =
      localStorage.getItem("wolf_theme") ||
      localStorage.getItem("wolf_workspace_theme") ||
      "";
    if (savedTheme) {
      document.documentElement.setAttribute("data-theme", savedTheme);
      if (document.body) {
        document.body.setAttribute("data-theme", savedTheme);
      }
    }
  } catch (err) {
    console.warn("[Notebooks] Theme sync skipped:", err);
  }
}

applyNotebooksThemeFromWorkspace();
window.addEventListener("storage", applyNotebooksThemeFromWorkspace);
window.addEventListener("focus", applyNotebooksThemeFromWorkspace);

//NOTEBOOK SEARCH AND FILTER//
function populateNotebookFilterOptions(notebooks = []) {
  const selectEl = document.getElementById("notebook-filter-select");
  if (!selectEl) return;

  const previousValue = selectedNotebookFilter;
  selectEl.innerHTML = `<option value="all">All Notebooks</option>`;

  for (const nb of Array.isArray(notebooks) ? notebooks : []) {
    if (!nb || !nb.name) continue;
    const opt = document.createElement("option");
    opt.value = nb.name;
    opt.textContent = nb.name;
    selectEl.appendChild(opt);
  }

  const hasPrev = Array.from(selectEl.options).some((o) => o.value === previousValue);
  selectEl.value = hasPrev ? previousValue : "all";
  selectedNotebookFilter = selectEl.value;
}

function filterNotebooksData(notebooks = []) {
  const q = notebookSearchQuery.trim().toLowerCase();
  const nbFilter = selectedNotebookFilter || "all";

  return (Array.isArray(notebooks) ? notebooks : [])
    .filter((nb) => {
      if (!nb) return false;
      if (nbFilter !== "all" && nb.name !== nbFilter) return false;
      return true;
    })
    .map((nb) => {
      const nbName = String(nb.name || "").toLowerCase();
      const items = Array.isArray(nb.items) ? nb.items : [];

      if (!q) {
        return { ...nb, items };
      }

      // If the notebook's own name matches the query, keep its items;
      // otherwise keep items whose title or content matches.
      if (nbName.includes(q)) {
        return { ...nb, items };
      }

      const matchingItems = items.filter((it) => {
        const title = String((it && it.title) || "").toLowerCase();
        const content = String((it && it.content) || "").toLowerCase();
        return title.includes(q) || content.includes(q);
      });

      return { ...nb, items: matchingItems };
    })
    .filter((nb) => {
      if (!q) return true;
      const nbName = String(nb.name || "").toLowerCase();
      return nbName.includes(q) || (Array.isArray(nb.items) && nb.items.length > 0);
    });
}

function bindNotebookSearchAndFilter(onFilterChange) {
  const searchEl = document.getElementById("notebook-search-input");
  const selectEl = document.getElementById("notebook-filter-select");

  if (searchEl && !searchEl.dataset.bound) {
    searchEl.dataset.bound = "1";
    searchEl.addEventListener("input", () => {
      notebookSearchQuery = searchEl.value || "";
      if (typeof onFilterChange === "function") onFilterChange();
    });
  }

  if (selectEl && !selectEl.dataset.bound) {
    selectEl.dataset.bound = "1";
    selectEl.addEventListener("change", () => {
      selectedNotebookFilter = selectEl.value || "all";
      if (typeof onFilterChange === "function") onFilterChange();
    });
  }
}

function syncNotebookFilterDropdown(names) {
  const filterSelect = document.getElementById("nb-filter-select");
  if (!filterSelect) return;

  const prev = nbSelectedCollection;
  filterSelect.innerHTML = `<option value="all">All Notebooks</option>`;
  for (const name of names) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    filterSelect.appendChild(opt);
  }
  filterSelect.value = names.includes(prev) ? prev : "all";
  nbSelectedCollection = filterSelect.value;
}

function getFilteredNotebooks(notebooks) {
  const q = nbSearchQuery.trim().toLowerCase();
  const colFilter = nbSelectedCollection || "all";

  return (Array.isArray(notebooks) ? notebooks : [])
    .filter((nb) => nb && (colFilter === "all" || nb.name === colFilter))
    .map((nb) => {
      const items = Array.isArray(nb.items) ? nb.items : [];
      const docs = Array.isArray(nb.docs) ? nb.docs : [];
      if (!q) return { ...nb, items, docs };

      const nbMatches = String(nb.name || "").toLowerCase().includes(q);
      if (nbMatches) return { ...nb, items, docs };

      const filteredItems = items.filter((it) => {
        const title = String((it && it.title) || "").toLowerCase();
        const content = String((it && it.content) || "").toLowerCase();
        return title.includes(q) || content.includes(q);
      });

      const filteredDocs = docs.filter((doc) => {
        const name = String((doc && doc.name) || "").toLowerCase();
        const preview = String((doc && doc.textPreview) || "").toLowerCase();
        return name.includes(q) || preview.includes(q);
      });

      return { ...nb, items: filteredItems, docs: filteredDocs };
    })
    .filter((nb) => {
      if (!q) return true;
      const nbMatches = String(nb.name || "").toLowerCase().includes(q);
      return nbMatches || nb.items.length > 0 || nb.docs.length > 0;
    });
}

loadNotebooksData();
