"use strict";

import {
  getActiveWorkspaceUser,
  handleWorkspaceAction,
  registerWorkspaceActionHandler,
} from "./wolf_workspace_bridge.js";

// ========================================
// WOLF WORKSPACE — APPLICATION ENGINE
// ========================================

const $ = (selector) => document.querySelector(selector);

var projects = Array.isArray(window.projects) ? window.projects : [];
window.projects = projects;

var activeProjectId = typeof window.activeProjectId !== "undefined" ? window.activeProjectId : null;
window.activeProjectId = activeProjectId;


// ========================================
// 🐺 BULLETPROOF USER-SCOPED STORAGE KEY GENERATOR
// ========================================
//CONTROLLER TO HELP THE AUTH NEVER FALL BACK TO DEFAULT EMAIL//
function getVerifiedWorkspaceEmail() {
    if (sessionStorage.getItem("wolf_logged_out") === "true") {
        return "";
    }
    const fbUser = typeof auth !== "undefined" && auth ? auth.currentUser : null;
    const rawCached = (localStorage.getItem("wolf_current_user") || "").trim();

    let cachedEmail = rawCached;
    if (rawCached.startsWith("{")) {
        try {
            const parsed = JSON.parse(rawCached);
            cachedEmail = (parsed.email || parsed.userEmail || "").trim();
        } catch (_) {
            cachedEmail = "";
        }
    }

    if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
        return "";
    }
    if (cachedEmail && cachedEmail.toLowerCase() !== fbUser.email.toLowerCase()) {
        return "";
    }
    return fbUser.email.trim();
}

function getUserStorageKey(baseKey) {
    const verifiedEmail =
        typeof getVerifiedWorkspaceEmail === "function" ? getVerifiedWorkspaceEmail() : "";

    if (!verifiedEmail) {
        return `wolf_unauthenticated_${baseKey}`;
    }

    const safeIdentifier = verifiedEmail.trim().toLowerCase().replace(/[@.]/g, "_");
    return `wolf_${safeIdentifier}_${baseKey}`;
}

window.getUserStorageKey = getUserStorageKey;

// ========================================
// 🐺 SAFE LOCAL LOADER (NO PHANTOM DEFAULT PROJECTS)
// ========================================
function loadProjectsFromLocal() {
    if (!getVerifiedWorkspaceEmail()) return [];
    try {
        const STORAGE_KEY = getUserStorageKey("projects");
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return [];
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        console.error("Local storage error:", error);
        return [];
    }
}

function saveProjectsToLocal() {
    if (!getVerifiedWorkspaceEmail()) return;
    try {
        const STORAGE_KEY = getUserStorageKey("projects");
        localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch (error) {
        console.error("Local storage error:", error);
    }
}


// ========================================
// THEME CUSTOMIZER SYSTEM
// ========================================

const themeSelect = $("#themeSelect");

function applyTheme(themeName) {
    // Remove all possible theme classes from body to prevent overlapping styles
    document.body.classList.remove(
        "theme-wolf-cyber",
        "theme-emerald-hacker",
        "theme-crimson-alpha",
        "theme-golden-alpha",
        "theme-obsidian-black",
    );

    // Add the selected theme class (fallback to wolf-cyber if unknown)
    const validTheme = themeName || "wolf-cyber";
    document.body.classList.add(`theme-${validTheme}`);

    // Saving theme per user
    localStorage.setItem(getUserStorageKey("theme"), validTheme);
}

function initTheme() {
    // Loading theme per user
    const savedTheme = localStorage.getItem(getUserStorageKey("theme")) || "wolf-cyber";
    
    if (themeSelect) {
        themeSelect.value = savedTheme;
        themeSelect.addEventListener("change", (e) => {
            const selectedTheme = e.target.value;
            applyTheme(selectedTheme);
            if (typeof showToast === "function") {
                showToast(`🎨 Theme changed to ${e.target.options[e.target.selectedIndex].text}`);
            }
        });
    }

    applyTheme(savedTheme);
}

// Initialize theme on script load
initTheme();

// Dashboard elements
const dashboardView = $("#dashboardView");
const projectWorkspace = $("#projectWorkspace");
const projectForm = $("#projectForm");
const exportView = $("#exportView");

const exportNoteTitle = $("#exportNoteTitle");
const exportNoteCategory = $("#exportNoteCategory");
const exportNoteTags = $("#exportNoteTags");
const exportNoteDate = $("#exportNoteDate");
const exportNoteContent = $("#exportNoteContent");

const copyExportNote = $("#copyExportNote");
const downloadExportPdf = $("#downloadExportPdf");
const closeExportView = $("#closeExportView");

let currentExportNote = null;
const projectNameInput = $("#projectName");
const projectDescriptionInput = $("#projectDescription");
const projectList = $("#projectList");

// Statistics
const totalProjects = $("#totalProjects");
const totalTasks = $("#totalTasks");
const completedTasks = $("#completedTasks");

// Workspace elements
const backToDashboard = $("#backToDashboard");
const workspaceProjectName = $("#workspaceProjectName");
const workspaceProjectDescription = $("#workspaceProjectDescription");
const editWorkspaceProject = $("#editWorkspaceProject");
const deleteWorkspaceProject = $("#deleteWorkspaceProject");

// Task elements
const workspaceTaskForm = $("#workspaceTaskForm");
const workspaceTaskInput = $("#workspaceTaskInput");
const taskPriority = $("#taskPriority");
const taskDueDate = $("#taskDueDate");
const workspaceTaskList = $("#workspaceTaskList");
const projectProgressText = $("#projectProgressText");
const projectProgressBar = $("#projectProgressBar");

// Project Notes elements
const noteForm = $("#noteForm");
const noteTitle = $("#noteTitle");
const noteContent = $("#noteContent");
const notesList = $("#notesList");
const noteSearch = $("#noteSearch");
const noteCategoryFilter = $("#noteCategoryFilter");
const noteTagFilter = $("#noteTagFilter");
const resetNoteFilters = $("#resetNoteFilters");
const noteCategory = $("#noteCategory");
const noteTags = $("#noteTags");
const noteCount = $("#noteCount");
const noteSort = $("#noteSort");

// Sidebar
const projectSidebar = $("#projectSidebar");
const toggleSidebar = $("#toggleSidebar");
const sidebarOverlay = $("#sidebarOverlay");

// ========================================
// APPLICATION DATA
// ========================================

const STORAGE_KEY = "wolfWorkspaceProjects_v1";


// ========================================
// DATA STORAGE (FIREBASE CLOUD FIRESTORE + LOCAL FALLBACK)
// ========================================

// Optional: Background cloud sync runner to fetch latest from Firebase after login
async function syncProjectsFromCloud() {
    const user = typeof auth !== 'undefined' ? auth.currentUser : null;
    if (!user) return;

    try {
        const docRef = db.collection("users").doc(user.uid).collection("workspace").doc("projectsData");
        const docSnap = await docRef.get();

        if (docSnap.exists) {
            const data = docSnap.data();
            const rawProjects = data.projects || [];
            
            // Run your robust validation pipeline
            const validatedProjects = rawProjects
                .filter(project =>  
                    project &&  
                    typeof project.id === "string" &&  
                    typeof project.name === "string" &&  
                    Array.isArray(project.tasks)  
                )  
                .map(project => ({  
                    id: project.id,  
                    name: project.name,  
                    description: typeof project.description === "string" ? project.description : "",  
                    category: typeof project.category === "string" ? project.category : "Development",  
                    createdAt: project.createdAt || Date.now(),  
                    color: typeof project.color === "string" ? project.color : "#00f0ff",
                    tags: Array.isArray(project.tags) ? project.tags.filter(tag => typeof tag === "string") : [],
                    tasks: project.tasks  
                        .filter(task => task && typeof task.id === "string" && typeof task.text === "string")  
                        .map(task => ({
                            id: task.id,
                            text: task.text,
                            completed: task.completed === true,
                        status: typeof task.status === "string" ? task.status : (task.completed ? "completed" : "todo"),
                        priority: ["high", "medium", "low"].includes(task.priority) ? task.priority : "medium",
                        dueDate: typeof task.dueDate === "string" ? task.dueDate : ""
                    })),
                notes: Array.isArray(project.notes) ? project.notes : [],
                files: Array.isArray(project.files) ? project.files : []
            }));

            if (validatedProjects.length > 0) {
    projects = validatedProjects;
    window.projects = projects;
    saveProjectsToLocal();
    if (typeof renderProjects === 'function') renderProjects();
    if (typeof updateDashboardStats === 'function') updateDashboardStats();

    if (typeof syncWorkspaceActivity === 'function') {
        syncWorkspaceActivity("synced projects & tasks from cloud");
    }
}

        }
    } catch (error) {
        console.error("Cloud sync skipped:", error);
    }
}



// 2. Unified save function (Saves locally first using user-specific key, then syncs to Cloud)
function sanitizeForFirestore(value, insideArray = false) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "string" || typeof value === "boolean") {
        return value;
    }
    if (Array.isArray(value)) {
        // Firestore forbids arrays directly inside another array
        if (insideArray) {
            return value
                .map((item) => (item === null || item === undefined ? "" : String(item)))
                .join(", ");
        }
        return value.map((item) => sanitizeForFirestore(item, true));
    }
    if (typeof value === "object") {
        const cleanObj = {};
        for (const [k, v] of Object.entries(value)) {
            if (typeof v === "function" || v === undefined) continue;
            cleanObj[k] = sanitizeForFirestore(v, false);
        }
        return cleanObj;
    }
    return String(value);
}
async function saveProjects() {
    saveProjectsToLocal(); // Instant local save
    window.projects = projects;

    if (typeof syncWorkspaceActivity === "function") {
        syncWorkspaceActivity("updated projects");
    }

    const user = typeof auth !== 'undefined' ? auth.currentUser : null;
    if (!user) return true;

    try {
        const safeProjects = sanitizeForFirestore(projects, false);
        const docRef = db.collection("users").doc(user.uid).collection("workspace").doc("projectsData");
        await docRef.set({
            projects: safeProjects,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        return true;
    } catch (error) {
        console.error("Unable to save projects to Cloud:", error);
        showToast("⚠️ Cloud sync failed. Changes saved locally.", false);
        return false;
    }
}

function getCurrentActiveProjectId() {
  if (activeProjectId) return activeProjectId;
  try {
    return localStorage.getItem(getUserStorageKey("activeProjectId")) || null;
  } catch {
    return null;
  }
}

// ========================================
// ID GENERATION & UTILS
// ========================================

function createId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;  
    if (text !== undefined) element.textContent = text;  
    return element;
}

function createButton(text, className, onClick) {
    const button = createElement("button", className, text);
    button.type = "button";  
    button.addEventListener("click", onClick);  
    return button;
}

function getActiveProject() {
    return projects.find(project => project.id === activeProjectId) || null;
}

// ========================================
// CUSTOM REUSABLE CONFIRMATION MODAL LOGIC
// ========================================

function showCustomConfirm(title, message, confirmText = "Delete") {
    return new Promise((resolve) => {
        const confirmModal = $("#confirmModal");
        const confirmModalTitle = $("#confirmModalTitle");
        const confirmModalMessage = $("#confirmModalMessage");
        const actionConfirmBtn = $("#actionConfirmBtn");
        const cancelConfirmBtn = $("#cancelConfirmBtn");
        const closeConfirmModal = $("#closeConfirmModal");

        if (!confirmModal) {
            resolve(window.confirm(message));
            return;
        }

        confirmModalTitle.textContent = title;
        confirmModalMessage.textContent = message;
        actionConfirmBtn.textContent = confirmText;
        confirmModal.classList.remove("hidden");

        const cleanup = () => {
            confirmModal.classList.add("hidden");
            actionConfirmBtn.removeEventListener("click", onConfirm);
            cancelConfirmBtn.removeEventListener("click", onCancel);
            if (closeConfirmModal) closeConfirmModal.removeEventListener("click", onCancel);
        };

        const onConfirm = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        actionConfirmBtn.addEventListener("click", onConfirm);
        cancelConfirmBtn.addEventListener("click", onCancel);
        if (closeConfirmModal) closeConfirmModal.addEventListener("click", onCancel);
    });
}

// ========================================
// DASHBOARD & STATS RENDERING
// ========================================

let activeCategoryFilter = "All";

document.querySelectorAll(".category-pill").forEach(pill => {
    pill.addEventListener("click", () => {
        document.querySelectorAll(".category-pill").forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        activeCategoryFilter = pill.dataset.category;
        renderDashboard(globalSearchInput ? globalSearchInput.value.trim().toLowerCase() : "");
    });
});

function renderDashboard(searchQuery = "") {
    if (!projectList) return;
    projectList.replaceChildren();

const safeProjects = Array.isArray(projects) ? projects : (projects ? Object.values(projects) : []);

const filteredProjects = safeProjects.filter(project => {
        const matchesCategory = (activeCategoryFilter === "All") || (project.category === activeCategoryFilter);
        if (!searchQuery) return matchesCategory;

        const matchesName = project.name.toLowerCase().includes(searchQuery);
        const matchesDesc = (project.description || "").toLowerCase().includes(searchQuery);
        const matchesTasks = Array.isArray(project.tasks) && project.tasks.some(t => t.text.toLowerCase().includes(searchQuery));
        
        return matchesCategory && (matchesName || matchesDesc || matchesTasks);
    });

        filteredProjects.forEach(project => {
        const card = createElement("article", "project-card");
        if (project.color) {
            card.style.borderLeftColor = project.color;
        }
        
        const categoryBadge = createElement("span", "project-category-badge", project.category || "General");
        card.appendChild(categoryBadge);

        const title = createElement("h3", "", project.name);
        const desc = createElement("p", "", project.description || "No description provided.");
        
        // Render Tags
        if (Array.isArray(project.tags) && project.tags.length > 0) {
            const tagsContainer = createElement("div", "project-tags-list");
            project.tags.forEach(tag => {
                tagsContainer.appendChild(createElement("span", "project-tag-pill", `#${tag}`));
            });
            card.appendChild(tagsContainer);
        }

        const completed = project.tasks.filter(task => task.completed).length;
        const taskSummary = createElement("p", "", `${completed} of ${project.tasks.length} tasks completed`);

        const openBtn = createElement("button", "", "Open Project →");
        openBtn.type = "button";
        openBtn.addEventListener("click", () => openProject(project.id));

        card.append(title, desc, taskSummary, openBtn);
        projectList.appendChild(card);
    });

    if (filteredProjects.length === 0) {
        const emptyState = createElement("div", "empty-state", "🐺 No matching projects found.");
        projectList.appendChild(emptyState);
    }

    updateDashboardStats();
}

const globalSearchInput = $("#globalSearchInput");
if (globalSearchInput) {
    globalSearchInput.addEventListener("input", (e) => {
        renderDashboard(e.target.value.toLowerCase().trim());
    });
}

function updateDashboardStats() {
    const totalProjectsElem = $("#totalProjects");
    const totalTasksElem = $("#totalTasks");
    const completedTasksElem = $("#completedTasks");
    const overdueElem = $("#overdueTasks");
    const upcomingElem = $("#upcomingTasks");
    const percentageTextElem = $("#missionPercentageText");
    const progressFillElem = $("#missionProgressFill");
    const statusBadgeElem = $("#missionStatusBadge");

    if (!totalProjectsElem) return;

    // Bulletproof array check
    const allProjects = Array.isArray(projects) ? projects : [];
    const allTasks = allProjects.flatMap(p => (p && Array.isArray(p.tasks)) ? p.tasks : []);

    const totalTaskCount = allTasks.length;
    const completedTaskCount = allTasks.filter(t => t && t.completed).length;

    const today = new Date();
    const todayString = today.getFullYear() + "-" +
        String(today.getMonth() + 1).padStart(2, "0") + "-" +
        String(today.getDate()).padStart(2, "0");
    
      // Overdue: Uncompleted tasks with due date strictly before today
    const overdueCount = allTasks.filter(t => t && !t.completed && t.dueDate && t.dueDate < todayString).length;
    
    // Upcoming: Uncompleted tasks due today or in the future (>= todayString)
    const upcomingCount = allTasks.filter(t => t && !t.completed && t.dueDate && t.dueDate >= todayString).length;
    const completionPercentage = totalTaskCount === 0 ? 0 : Math.round((completedTaskCount / totalTaskCount) * 100);
   
    totalProjectsElem.textContent = allProjects.length;
    totalTasksElem.textContent = totalTaskCount;
    completedTasksElem.textContent = completedTaskCount;

    if (overdueElem) overdueElem.textContent = overdueCount;
    if (upcomingElem) upcomingElem.textContent = upcomingCount;

    if (percentageTextElem) percentageTextElem.textContent = `${completionPercentage}%`;
    if (progressFillElem) progressFillElem.style.width = `${completionPercentage}%`;

    if (statusBadgeElem) {
        if (allProjects.length === 0) {
            statusBadgeElem.textContent = "STANDBY MODE";
            statusBadgeElem.style.color = "#94a3b8";
        } else if (overdueCount > 0) {
            statusBadgeElem.textContent = `CRITICAL (${overdueCount} OVERDUE)`;
            statusBadgeElem.style.color = "#ef4444";
        } else {
            statusBadgeElem.textContent = `SYSTEM ACTIVE (${completionPercentage}% COMPLETE)`;
            statusBadgeElem.style.color = "#00f0ff";
        }
    }
}

// ========================================
// CREATE PROJECT
// ========================================

projectForm.addEventListener("submit", event => {
    event.preventDefault();

    const name = projectNameInput.value.trim();  
    const description = projectDescriptionInput.value.trim();  
    const categoryInput = $("#projectCategory");
    const selectedCategory = categoryInput ? categoryInput.value : "Development";
    const projectColor = $("#projectColor") ? $("#projectColor").value : "#00f0ff";
    const projectTagsRaw = $("#projectTags") ? $("#projectTags").value : "";
    const tags = projectTagsRaw.split(",").map(t => t.trim()).filter(Boolean);


    if (!name) {  
        showToast("Enter a project name first.");  
        projectNameInput.focus();  
        return;  
    }  

    const project = {  
        id: createId(),  
        name,  
        description,  
        category: selectedCategory,
        color: projectColor,
        tags: tags,
        createdAt: Date.now(),  
        tasks: [], 
        notes: [],
        files: []
    };
    // Bulletproof array check before pushing the new project
if (!Array.isArray(projects)) {
    projects = projects ? Object.values(projects) : [];
}

projects.push(project);


    if (!saveProjects()) {  
        projects.pop();  
        return;  
    }  
    syncWorkspaceActivity("updated projects");

    projectForm.reset();  
    renderDashboard(); 
    sendTrackerHeartbeat();
    showToast("🐺 Project created successfully!");
    openProject(project.id);
});

// ========================================
// 🐺 SAFE DASHBOARD & WORKSPACE NAVIGATION
// ========================================

function showDashboard() {
    activeProjectId = null;
window.activeProjectId = activeProjectId;
    
    const projectWorkspace = document.getElementById('projectWorkspace');
    const dashboardView = document.getElementById('dashboardView');

    if (projectWorkspace) projectWorkspace.classList.add("hidden");  
    if (dashboardView) dashboardView.classList.remove("hidden");  
    
    if (typeof renderDashboard === 'function') {
        renderDashboard();  
    }
    localStorage.removeItem(getUserStorageKey("activeProjectId"));

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function openProject(projectId) {
    activeProjectId = projectId;
window.activeProjectId = activeProjectId;
    const project = getActiveProject();
    
    if (!project) {
        console.warn("⚠️ Project not found for ID:", projectId);
        showDashboard();
        return;
    }
 if (typeof updateTrashUI === 'function') {
        updateTrashUI(); // <--- Add this here so it updates the moment you switch projects!
    }
    const dashboardView = document.getElementById('dashboardView');
    const projectWorkspace = document.getElementById('projectWorkspace');

    if (dashboardView) dashboardView.classList.add("hidden");
    if (projectWorkspace) projectWorkspace.classList.remove("hidden");
    localStorage.setItem(getUserStorageKey("activeProjectId"), projectId);

    resetWorkspaceToTasks();
    renderWorkspace(); 
}

function resetWorkspaceToTasks() {
    const tasksSection = document.getElementById("tasksSection") || document.querySelector("#tasksSection");
    const notesSection = document.getElementById("notesSection");
    const filesSection = document.getElementById("filesSection");
    const settingsSection = document.getElementById("settingsView");
    const projectDetailsBlock = document.querySelector(".project-details");
    
    if (tasksSection) tasksSection.classList.add("hidden");
    if (notesSection) notesSection.classList.add("hidden");
    if (filesSection) filesSection.classList.add("hidden");
    if (settingsSection) settingsSection.classList.add("hidden");

    if (tasksSection) tasksSection.classList.remove("hidden");
    if (projectDetailsBlock) projectDetailsBlock.classList.remove("hidden");
    if (aiSection) aiSection.classList.add("hidden");
    document.body.classList.remove("ai-fullscreen-active");
     if (quickCaptureFab) {
  quickCaptureFab.classList.remove("hidden");
  quickCaptureFab.style.display = "";
}

    document.querySelectorAll("#projectSidebar .nav-item").forEach(item => {
        item.classList.toggle("active", item.getAttribute("data-section") === "tasks");
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
}

// Safely wired event listener with guard
if (typeof backToDashboard !== 'undefined' && backToDashboard) {
    backToDashboard.addEventListener("click", showDashboard);
} else {
    document.addEventListener("DOMContentLoaded", () => {
        const backBtn = document.getElementById("backToDashboard");
        if (backBtn) backBtn.addEventListener("click", showDashboard);
    });
}

function renderWorkspace() {
    const project = getActiveProject();
    if (!project) {  
        showDashboard();  
        return;  
    }  
    
    // Safely assign text content with fallbacks
    const wsName = document.getElementById("workspaceProjectName");
    const wsDesc = document.getElementById("workspaceProjectDescription");
    const noteTagFilter = document.getElementById("noteTagFilter");

    if (wsName) wsName.textContent = project.name || "Untitled Project";  
    if (wsDesc) wsDesc.textContent = project.description || "No description provided.";  

    // Safely handle notes array even if undefined
    const notesArray = Array.isArray(project.notes) ? project.notes : [];
    const allTags = [...new Set(notesArray.flatMap(note => Array.isArray(note.tags) ? note.tags : []))].sort((a, b) => a.localeCompare(b));
    
    if (noteTagFilter) {
        const previousTag = noteTagFilter.value;
        noteTagFilter.replaceChildren();
        
        const allOption = createElement("option", "", "All Tags");
        allOption.value = "All";
        noteTagFilter.appendChild(allOption);

        allTags.forEach(tag => {
            const option = createElement("option", "", tag);
            option.value = tag;
            noteTagFilter.appendChild(option);
        });

        noteTagFilter.value = allTags.includes(previousTag) ? previousTag : "All";
    }

    if (typeof renderTasks === 'function') renderTasks();  
    if (typeof renderNotes === 'function') renderNotes();  
    if (typeof updateProjectProgress === 'function') updateProjectProgress();
}


// ========================================
// EDIT & DELETE PROJECT MODALS
// ========================================

const editProjectModal = $("#editProjectModal");
const editProjectForm = $("#editProjectForm");
const editProjectName = $("#editProjectName");
const editProjectDescription = $("#editProjectDescription");
const editProjectCategory = $("#editProjectCategory");
const closeEditModal = $("#closeEditModal");
const cancelEditProject = $("#cancelEditProject");

function openEditModal() {
    const project = getActiveProject();
    if (!project) return;  
    editProjectName.value = project.name;  
    editProjectDescription.value = project.description || "";  
    if (editProjectCategory) editProjectCategory.value = project.category || "Development";

        const editColor = $("#editProjectColor");
    const editTags = $("#editProjectTags");
    if (editColor) editColor.value = project.color || "#00f0ff";
    if (editTags) editTags.value = Array.isArray(project.tags) ? project.tags.join(", ") : "";
  
    editProjectModal.classList.remove("hidden");  
    editProjectName.focus();
}

function closeModal() {
    editProjectModal.classList.add("hidden");
    editProjectForm.reset();
    if (editWorkspaceProject) editWorkspaceProject.focus();
}

if (editWorkspaceProject) editWorkspaceProject.addEventListener("click", openEditModal);
if (cancelEditProject) cancelEditProject.addEventListener("click", closeModal);
if (closeEditModal) closeEditModal.addEventListener("click", closeModal);

editProjectModal.addEventListener("click", event => {
    if (event.target === editProjectModal) closeModal();
});

editProjectForm.addEventListener("submit", event => {
    event.preventDefault();
    const project = getActiveProject();  
    if (!project) { closeModal(); return; }  

    const newName = editProjectName.value.trim();  
    const newDescription = editProjectDescription.value.trim();  
    const newCategory = editProjectCategory ? editProjectCategory.value : "Development";
    const editColor = $("#editProjectColor");
    const editTags = $("#editProjectTags");
    
    if (!newName) { showToast("Project name cannot be empty.", false); editProjectName.focus(); return; }  

    project.name = newName;  
    project.description = newDescription;  
    project.category = newCategory;
    if (editColor) project.color = editColor.value;
    if (editTags) project.tags = editTags.value.split(",").map(t => t.trim()).filter(Boolean);
   
    if (!saveProjects()) { showToast("Failed to save changes.", false); return; } 
    syncWorkspaceActivity("updated projects");
    renderWorkspace();  
    renderDashboard();  
    closeModal();  
    showToast("🐺 Project updated successfully!");
});

const deleteProjectModal = $("#deleteProjectModal");
const deleteProjectName = $("#deleteProjectName");
const closeDeleteModal = $("#closeDeleteModal");
const cancelDeleteProject = $("#cancelDeleteProject");
const confirmDeleteProject = $("#confirmDeleteProject");

function openDeleteModal() {
    const project = getActiveProject();
    if (!project) return;  
    deleteProjectName.textContent = project.name;  
    deleteProjectModal.classList.remove("hidden");  
    cancelDeleteProject.focus();
}

function closeDeleteModalWindow() {
    deleteProjectModal.classList.add("hidden");
    deleteWorkspaceProject.focus();
}

deleteWorkspaceProject.addEventListener("click", openDeleteModal);
cancelDeleteProject.addEventListener("click", closeDeleteModalWindow);
closeDeleteModal.addEventListener("click", closeDeleteModalWindow);

deleteProjectModal.addEventListener("click", event => {
    if (event.target === deleteProjectModal) closeDeleteModalWindow();
});

confirmDeleteProject.addEventListener("click", () => {
    const project = getActiveProject();
    if (!project) { closeDeleteModalWindow(); return; }  

    const projectIndex = projects.findIndex(item => item.id === project.id);  
    if (projectIndex === -1) { closeDeleteModalWindow(); return; }  

    // ---> MOVE TO TRASH BIN <---
    moveItemToTrash("project", project);
    projects.splice(projectIndex, 1);  
    saveProjects();
    closeDeleteModalWindow();  
    showDashboard();
    showToast("🗑️ Project moved to trash bin.");
});

// ========================================
// TASKS SYSTEM
// ========================================

workspaceTaskForm.addEventListener("submit", event => {
    event.preventDefault();
    const project = getActiveProject();  
    const text = workspaceTaskInput.value.trim();  

    if (!project) { showToast("Open a project before adding tasks."); return; }  
    if (!text) { workspaceTaskInput.focus(); return; }  

  const task = {
        id: createId(),
        text,
        completed: false,
        status: "todo", // Default status
        priority: taskPriority.value,
        dueDate: taskDueDate.value
    };
    syncWorkspaceActivity("updated tasks");

    project.tasks.push(task);  
    saveProjects();  
    workspaceTaskForm.reset();  
    renderTasks();  
    updateProjectProgress();  
    renderDashboard();  
    workspaceTaskInput.focus();
});

    
function updateProjectProgress() {
    const project = getActiveProject();
    if (!project) {  
        projectProgressText.textContent = "0%";  
        projectProgressBar.value = 0;  
        return;  
    }  

    const total = project.tasks.length;  
    const completed = project.tasks.filter(task => task.completed).length;  
    const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);  

    projectProgressText.textContent = `${percentage}%`;  
    projectProgressBar.value = percentage;  
    syncWorkspaceActivity("updated tasks");
}

// Edit & Delete Task Modal Logic
const editTaskModal = $("#editTaskModal");
const editTaskForm = $("#editTaskForm");
const editTaskText = $("#editTaskText");
const editTaskPriority = $("#editTaskPriority");
const editTaskDueDate = $("#editTaskDueDate");
const closeEditTaskModal = $("#closeEditTaskModal");
const cancelEditTask = $("#cancelEditTask");
let editingTaskId = null;

function openEditTaskModal(taskId) {
    const project = getActiveProject();
    if (!project) return;
    const task = project.tasks.find(item => item.id === taskId);
    if (!task) return;

    editingTaskId = task.id;
    editTaskText.value = task.text;
    editTaskPriority.value = task.priority || "medium";
    editTaskDueDate.value = task.dueDate || "";
    editTaskModal.classList.remove("hidden");
    editTaskText.focus();
}

function closeEditTaskWindow() {
    editTaskModal.classList.add("hidden");
    editTaskForm.reset();
    editingTaskId = null;
}

if (closeEditTaskModal) closeEditTaskModal.addEventListener("click", closeEditTaskWindow);
if (cancelEditTask) cancelEditTask.addEventListener("click", closeEditTaskWindow);

editTaskForm.addEventListener("submit", event => {
    event.preventDefault();
    const project = getActiveProject();
    if (!project || !editingTaskId) { closeEditTaskWindow(); return; }

    const task = project.tasks.find(item => item.id === editingTaskId);
    if (!task) { closeEditTaskWindow(); return; }

    task.text = editTaskText.value.trim();
    task.priority = editTaskPriority.value;
    task.dueDate = editTaskDueDate.value;

    saveProjects();
    closeEditTaskWindow();
    showToast("Task updated successfully!");
    renderTasks();
    updateProjectProgress();
    renderDashboard();
});

const deleteTaskModal = $("#deleteTaskModal");
const deleteTaskName = $("#deleteTaskName");
const closeDeleteTaskModal = $("#closeDeleteTaskModal");
const cancelDeleteTask = $("#cancelDeleteTask");
const confirmDeleteTask = $("#confirmDeleteTask");
let deletingTaskId = null;

function openDeleteTaskModal(taskId) {
    const project = getActiveProject();
    if (!project) return;  
    const task = project.tasks.find(item => item.id === taskId);  
    if (!task) return;  

    deletingTaskId = task.id;  
    deleteTaskName.textContent = task.text;  
    deleteTaskModal.classList.remove("hidden");  
    cancelDeleteTask.focus();
}

function closeDeleteTaskWindow() {
    deleteTaskModal.classList.add("hidden");
    deletingTaskId = null;
}

if (closeDeleteTaskModal) closeDeleteTaskModal.addEventListener("click", closeDeleteTaskWindow);
if (cancelDeleteTask) cancelDeleteTask.addEventListener("click", closeDeleteTaskWindow);

confirmDeleteTask.addEventListener("click", () => {
    const project = getActiveProject();
    if (!project || !deletingTaskId) { closeDeleteTaskWindow(); return; }  

    const taskToDelete = project.tasks.find(task => task.id === deletingTaskId);
    if (taskToDelete) {
        // ---> MOVE TO TRASH BIN <---
     moveItemToTrash("task", taskToDelete, project.id);
    }

    project.tasks = project.tasks.filter(task => task.id !== deletingTaskId);
    saveProjects();  
    closeDeleteTaskWindow();  
    renderTasks();  
    updateProjectProgress();  
    renderDashboard();
    sendTrackerHeartbeat();
    showToast("🗑️ Task moved to trash.");
});

// ========================================
// SIDEBAR & WORKSPACE SECTION SWITCHER
// ========================================

function openSidebar() {
    projectSidebar.classList.add("drawer-open");
    sidebarOverlay.classList.add("visible");
    document.body.classList.add("sidebar-locked");
    toggleSidebar.setAttribute("aria-expanded", "true");  
    sidebarOverlay.setAttribute("aria-hidden", "false");  
}

function closeSidebar() {
    projectSidebar.classList.remove("drawer-open");
    sidebarOverlay.classList.remove("visible");
    document.body.classList.remove("sidebar-locked");
    toggleSidebar.setAttribute("aria-expanded", "false");  
    sidebarOverlay.setAttribute("aria-hidden", "true");  
}

if (toggleSidebar) {
    toggleSidebar.addEventListener("click", () => {
        if (projectSidebar.classList.contains("drawer-open")) closeSidebar();
        else openSidebar();
    });
}
if (sidebarOverlay) sidebarOverlay.addEventListener("click", closeSidebar);

const tasksSection = $("#tasksSection");
const notesSection = $("#notesSection");
const filesSection = $("#filesSection");
const settingsSection = $("#settingsView"); 
const projectDetailsBlock = document.querySelector(".project-details");
const aiSection = $("#aiSection");

function showWorkspaceSection(sectionName) {
    if (tasksSection) tasksSection.classList.add("hidden");
    if (notesSection) notesSection.classList.add("hidden");
    if (filesSection) filesSection.classList.add("hidden");
    if (settingsSection) settingsSection.classList.add("hidden");
    if (aiSection) aiSection.classList.add("hidden");

    if (sectionName === "tasks") {
        if (tasksSection) tasksSection.classList.remove("hidden");
        if (projectDetailsBlock) projectDetailsBlock.classList.remove("hidden");
        if (typeof renderTasks === "function") renderTasks();
    } else if (sectionName === "notes") {
        if (notesSection) notesSection.classList.remove("hidden");
        if (projectDetailsBlock) projectDetailsBlock.classList.add("hidden");
        if (typeof renderNotes === "function") renderNotes();
    } else if (sectionName === "files") {
        if (filesSection) filesSection.classList.remove("hidden");
        if (projectDetailsBlock) projectDetailsBlock.classList.add("hidden");
        if (typeof renderFiles === "function") renderFiles();
    } else if (sectionName === "settings") {
        if (settingsSection) settingsSection.classList.remove("hidden");
        if (projectDetailsBlock) projectDetailsBlock.classList.add("hidden");
        if (typeof renderSettings === "function") renderSettings();
    } else if (sectionName === "ai") {
        if (aiSection) aiSection.classList.remove("hidden");
        if (projectDetailsBlock) projectDetailsBlock.classList.add("hidden");
    }
   // Inside showWorkspaceSection(sectionName):
    const isAiSection = sectionName === "ai";
    document.body.classList.toggle("ai-fullscreen-active", isAiSection);
    if (quickCaptureFab) {
     quickCaptureFab.classList.toggle("hidden", isAiSection);
     quickCaptureFab.style.display = isAiSection ? "none" : "";
}

    if (projectSidebar) {
        projectSidebar.querySelectorAll(".nav-item").forEach(button => {
            button.classList.toggle("active", button.dataset.section === sectionName);
        });
    }
}

projectSidebar.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", (event) => {
        event.preventDefault();
        const targetSection = button.getAttribute("data-section");
        if (!targetSection) return;

        // If settings is clicked
        if (targetSection === "settings") {
            showOnlyMainView('settingsView');
            if (typeof renderSettings === 'function') {
                renderSettings();
            }
        } else {
            showOnlyMainView('projectWorkspace');
            showWorkspaceSection(targetSection);
        }

        // 🐺 Also ensure footers refresh on click event trigger
        if (typeof initWolfFooters === 'function') {
            initWolfFooters();
        }

        closeSidebar();
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
});

const closeSidebarBtn = $("#closeSidebarBtn");
if (closeSidebarBtn) closeSidebarBtn.addEventListener("click", closeSidebar);

// ========================================
// NOTES SYSTEM & EXPORT
// ========================================
function renderNotes() {
    notesList.replaceChildren();
    const project = getActiveProject();
    if (!project) return;
    if (!Array.isArray(project.notes)) project.notes = [];

    if (project.notes.length === 0) {
        notesList.appendChild(createElement("p", "empty-state", "No notes yet. Create your first note!"));
        return;
    }

    const searchTerm = noteSearch.value.trim().toLowerCase();
    
    // Read the current select dropdown value directly
    const sortSelect = document.getElementById("noteSort");
    const activeSort = sortSelect ? sortSelect.value : "newest";

    // 1. Filter notes first
    const filteredNotes = project.notes.filter(note => {
        const matchesSearch = note.title.toLowerCase().includes(searchTerm) || note.content.toLowerCase().includes(searchTerm);
        const matchesCategory = noteCategoryFilter.value === "All" || (note.category || "General") === noteCategoryFilter.value;
        const matchesTag = noteTagFilter.value === "All" || (Array.isArray(note.tags) && note.tags.includes(noteTagFilter.value));
        return matchesSearch && matchesCategory && matchesTag;
    });

    // 2. Sort notes (Pinned top priority, then matching dropdown selection)
    filteredNotes.sort((a, b) => {
        // Pinned notes float to the top
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;

        // Apply dropdown filter rules based on value attributes ("newest", "oldest", "title")
        if (activeSort === "oldest") {
            return (a.updatedAt || 0) - (b.updatedAt || 0);
        } else if (activeSort === "title") {
            return (a.title || "").localeCompare(b.title || "");
        } else {
            // "newest" (default)
            return (b.updatedAt || 0) - (a.updatedAt || 0);
        }
    });

    noteCount.textContent = `${filteredNotes.length} of ${project.notes.length} notes`;

    filteredNotes.forEach(note => {
        const card = createElement("article", note.pinned ? "note-card pinned-note collapsed" : "note-card collapsed");
        
        // Card click handler for collapsing/expanding (ignores action buttons & header)
        card.addEventListener("click", (e) => {
            if (e.target.closest("button") || e.target.closest(".note-actions") || e.target.closest(".note-header")) return;
            card.classList.toggle("collapsed");
            const indicator = card.querySelector(".expand-indicator");
            if (indicator) {
                indicator.textContent = card.classList.contains("collapsed") ? "Read more ▾" : "Show less ▴";
            }
        });

        const title = createElement("h3", "", note.title);
        const content = createElement("p", "note-content", note.content);
        const category = createElement("span", "note-category", note.category || "General");

        const tagsContainer = createElement("div", "note-tags");
        (note.tags || []).forEach(tag => tagsContainer.appendChild(createElement("span", "note-tag", tag)));

        const updated = createElement("small", "note-updated", "Last updated: " + new Date(note.updatedAt || Date.now()).toLocaleString());
        const actions = createElement("div", "note-actions");  
        const noteHeader = createElement("div", "note-header");

        const editButton = createButton("Edit", "edit-note-button", () => {
            noteTitle.value = note.title;
            noteContent.value = note.content;
            noteCategory.value = note.category || "General";
            noteTags.value = (note.tags || []).join(", ");
            noteForm.dataset.editingNoteId = note.id;
            const saveButton = noteForm.querySelector('button[type="submit"]');
            if (saveButton) saveButton.textContent = "Update Note";
            cancelNoteEdit.hidden = false;
            noteTitle.focus();
        });

        // Delete button safely calling delete handler with current note object
        const deleteButton = createButton("Delete", "delete-note-button", () => {
            openDeleteNoteModal(note.id);
        });
  
        async function openDeleteNoteModal(noteId) {
            const project = getActiveProject();
            if (!project) return;

            const noteToDelete = (project.notes || []).find(n => n.id === noteId);
            if (!noteToDelete) return;

            // 🔒 GUARD: Prevent deleting pinned notes
            if (noteToDelete.pinned) {
                showToast("⚠️ You cannot delete a pinned note unless you unpin it first.", false);
                return;
            }

            const confirmed = typeof showCustomConfirm === 'function' 
                ? await showCustomConfirm(`Are you sure you want to delete note "${noteToDelete.title || 'Untitled'}"?`)
                : window.confirm(`Are you sure you want to delete note "${noteToDelete.title || 'Untitled'}"?`);

            if (confirmed) {
                moveItemToTrash("note", noteToDelete, project.id);
                showToast(`🗑️ "${noteToDelete.title || 'Untitled'}" moved to trash!`, true);
                
                project.notes = project.notes.filter(n => n.id !== noteId);
                saveProjects();
                renderNotes();
            }
        }

             const exportButton = createButton("📥 Export", "export-note-button", (e) => {
    if (e) e.preventDefault();

    const view = document.getElementById("exportView");
    const titleElem = document.getElementById("exportNoteTitle");
    const catElem = document.getElementById("exportNoteCategory");
    const tagsElem = document.getElementById("exportNoteTags");
    const dateElem = document.getElementById("exportNoteDate");
    const contentElem = document.getElementById("exportNoteContent");
    
    const dash = document.getElementById("dashboardView");
    const workspace = document.getElementById("projectWorkspace");

    if (!view) {
        console.error("Export view element not found in DOM!");
        return;
    }

    // Set the global tracker note
    currentExportNote = note;

    // Remove any leftover blue download button from a previous export view
    const oldBtn = document.getElementById("dynamic-pdf-download-btn");
    if (oldBtn) oldBtn.remove();

    // Populate fields
    if (titleElem) titleElem.textContent = note.title || "Untitled Note";
    if (catElem) catElem.textContent = note.category || "General";
    if (tagsElem) tagsElem.textContent = (note.tags || []).join(", ") || "None";
    if (dateElem) {
        dateElem.textContent = note.updatedAt 
            ? new Date(Number(note.updatedAt)).toLocaleString() 
            : "Unknown";
    }
    if (contentElem) contentElem.textContent = note.content || "";

    // Toggle views
    if (dash) dash.classList.add("hidden");
    if (workspace) workspace.classList.add("hidden");
    
    view.hidden = false;
    view.classList.remove("hidden");
    window.scrollTo(0, 0);
});

        const pinButton = createButton(
            note.pinned ? "📌 Unpin" : "📌 Pin",
            "pin-note-button",
            () => {
                note.pinned = !Boolean(note.pinned);
                saveProjects();
                renderNotes();
                showToast(note.pinned ? "Note pinned to the top!" : "Note unpinned.");
            }
        );

        const expandIndicator = createElement("span", "expand-indicator", "Read more ▾");

        noteHeader.append(title, pinButton);
        actions.append(exportButton, editButton, deleteButton);
        card.append(noteHeader, category, content, expandIndicator, tagsContainer, updated, actions);
        notesList.appendChild(card);
    });

}

if (noteSearch) noteSearch.addEventListener("input", renderNotes);
if (noteCategoryFilter) noteCategoryFilter.addEventListener("change", renderNotes);
if (noteTagFilter) noteTagFilter.addEventListener("change", renderNotes);
if (resetNoteFilters) resetNoteFilters.addEventListener("click", () => {
    noteSearch.value = "";
    noteCategoryFilter.value = "All";
    noteTagFilter.value = "All";
    renderNotes();
});

if (noteSort) noteSort.addEventListener("change", renderNotes);

noteForm.addEventListener("submit", event => {
    event.preventDefault();
    const project = getActiveProject();
    if (!project) { showToast("Open a project before saving notes."); return; }

    const title = noteTitle.value.trim();
    let content = noteContent.value.trim();
    const editingId = noteForm.dataset.editingNoteId;
    const category = noteCategory.value;
    const tags = noteTags.value.split(",").map(tag => tag.trim()).filter(Boolean);

    if (!title || !content) { showToast("Enter both title and content."); return; }
    
    if (!Array.isArray(project.notes)) project.notes = [];

    if (editingId) {
        const note = project.notes.find(item => item.id === editingId);
        if (note) {
            note.title = title;
            note.content = content;
            note.category = category;
            note.tags = tags;
           
            note.updatedAt = Date.now();
            saveProjects();
        }
        delete noteForm.dataset.editingNoteId;
        noteForm.reset();
        cancelNoteEdit.hidden = true;
        const saveButton = noteForm.querySelector('button[type="submit"]');
        if (saveButton) saveButton.textContent = "Save Note";
        renderNotes();
        showToast("Note updated successfully!");
        return;
    }

    project.notes.push({ 
        id: createId(), 
        title, 
        content, 
        category, 
        tags, 
        updatedAt: Date.now() 
    });
    
    saveProjects();
    noteForm.reset();
    renderNotes();
    showToast("Note saved successfully!");
});


const cancelNoteEdit = createButton("Cancel Edit", "cancel-note-edit", () => {
    noteForm.reset();
    delete noteForm.dataset.editingNoteId;
    const saveButton = noteForm.querySelector('button[type="submit"]');
    if (saveButton) saveButton.textContent = "Save Note";
    cancelNoteEdit.hidden = true;
});
cancelNoteEdit.hidden = true;
noteForm.appendChild(cancelNoteEdit);

//EXPORT NOTES HANDLER (Copy note text)
copyExportNote.addEventListener("click", async () => {
    if (!currentExportNote) return;

    const note = currentExportNote;  
    const text = [
        "🐺 WOLF WORKSPACE",
        "Your projects. Your mission. Your progress.",
        "",
        "📄 NOTE DETAILS",
        "----------------------------------------",
        "Title: " + (note.title || "Untitled Note"),
        "Category: " + (note.category || "General"),
        "Tags: " + ((note.tags || []).join(", ") || "None"),
        "Last Updated: " + (
            note.updatedAt
            ? new Date(Number(note.updatedAt)).toLocaleString()
            : "Unknown"
        ),
        "",
        "💻 NOTE CONTENT",
        "----------------------------------------",
        note.content || "",
        "",
        "🐾 ORGANIZE • PLAN • ACHIEVE",
        "Built for Bigger Goals."
    ].join("\n");

    try {  
        await navigator.clipboard.writeText(text);  
        showToast("🐺 Wolf note copied!");  
    } catch (error) {  
        window.prompt("Copy your note:", text);  
    }
});

// ==========================================
// 📄 PDF EXPORT HANDLER
// WOLF WORKSPACE
// ==========================================

if (typeof downloadExportPdf !== 'undefined' && downloadExportPdf) {

    downloadExportPdf.addEventListener("click", () => {

        if (!currentExportNote) {
            showToast("No note selected for export.");
            return;
        }

        if (!window.jspdf || !window.jspdf.jsPDF) {
            showToast("PDF library unavailable. Check your internet.");
            return;
        }

        const note = currentExportNote;

        const safeTitle = String(note.title || "Wolf_Note")
            .replace(/[^a-z0-9_-]/gi, "_")
            .slice(0, 60);

        try {

            const { jsPDF } = window.jspdf;

            const pdf = new jsPDF({
                orientation: "portrait",
                unit: "mm",
                format: "a4"
            });

            const pageWidth = pdf.internal.pageSize.getWidth();
            const pageHeight = pdf.internal.pageSize.getHeight();

            const margin = 18;
            const contentWidth = pageWidth - margin * 2;

            let y = 49;

            // PAGE MANAGEMENT
            function addPageIfNeeded(height) {

                if (y + height > pageHeight - margin) {
                    pdf.addPage();
                    y = 20;
                }
            }

            // SECTION LABEL
            function addLabel(text) {

                addPageIfNeeded(10);

                pdf.setTextColor(22, 140, 255);
                pdf.setFont("helvetica", "bold");
                pdf.setFontSize(10);

                pdf.text(text, margin, y);

                y += 7;
            }

            // CONTENT TEXT
            function addText(text, fontSize = 11) {

                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(fontSize);
                pdf.setTextColor(35, 45, 60);

                const lines = pdf.splitTextToSize(
                    String(text || ""),
                    contentWidth
                );

                for (const line of lines) {

                    addPageIfNeeded(6);

                    pdf.text(line, margin, y);

                    y += 6;
                }

                y += 2;
            }

            // ==================================
            // WOLF WORKSPACE BRANDING
            // ==================================

            pdf.setFillColor(16, 28, 48);

            pdf.rect(
                0,
                0,
                pageWidth,
                38,
                "F"
            );

            pdf.setTextColor(69, 163, 255);
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(20);

            pdf.text(
                "WOLF WORKSPACE",
                margin,
                17
            );

            pdf.setTextColor(230, 240, 255);
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(10);

            pdf.text(
                "Your projects. Your mission. Your progress.",
                margin,
                27
            );

            // ==================================
            // NOTE INFORMATION
            // ==================================

            addLabel("NOTE TITLE");

            addText(
                note.title || "Untitled Note",
                16
            );

            addLabel("CATEGORY");

            addText(
                note.category || "General"
            );

            addLabel("TAGS");

            const tags = Array.isArray(note.tags)
                ? note.tags.join(", ")
                : String(note.tags || "None");

            addText(tags || "None");

            addLabel("LAST UPDATED");

            addText(
                note.updatedAt
                    ? new Date(Number(note.updatedAt)).toLocaleString()
                    : "Unknown"
            );

            addLabel("NOTE CONTENT");

            addText(
                note.content || "No content."
            );

            // ==================================
            // FOOTER ON EVERY PAGE
            // ==================================

            const pageCount = pdf.getNumberOfPages();

            for (let page = 1; page <= pageCount; page++) {

                pdf.setPage(page);

                pdf.setDrawColor(22, 119, 255);

                pdf.line(
                    margin,
                    pageHeight - 13,
                    pageWidth - margin,
                    pageHeight - 13
                );

                pdf.setTextColor(70, 110, 150);
                pdf.setFont("helvetica", "normal");
                pdf.setFontSize(8);

                pdf.text(
                    "WOLF WORKSPACE | Built for Bigger Goals.",
                    margin,
                    pageHeight - 8
                );

                pdf.text(
                    `Page ${page} of ${pageCount}`,
                    pageWidth - margin,
                    pageHeight - 8,
                    { align: "right" }
                );
            }
                 // ==================================
            // PDF DOWNLOAD (Mobile-Optimized)
            // ==================================

            const pdfBlob = pdf.output("blob");
            const pdfUrl = URL.createObjectURL(pdfBlob);

            // 1. Try native mobile anchor download first
            const link = document.createElement("a");
            link.href = pdfUrl;
            link.download = `${safeTitle}.pdf`;
            link.target = "_blank";
            
            // Append temporarily to DOM so mobile browsers recognize user intent context
            document.body.appendChild(link);
            
            // Give a tiny timeout so the DOM registers the element before clicking
            setTimeout(() => {
                link.click();
                document.body.removeChild(link);
            }, 100);

            // 2. Fallback: If webview blocks it, open blob in a new tab/window directly
            setTimeout(() => {
                window.open(pdfUrl, "_blank");
            }, 300);

            // Release memory after a safe delay
            setTimeout(() => {
                URL.revokeObjectURL(pdfUrl);
            }, 15000);

            showToast("📄 PDF downloaded successfully!");

        } catch (error) {

            console.error(
                "WOLF PDF EXPORT ERROR:",
                error
            );

            showToast(
                "PDF export failed. Check the console."
            );
        }

    });

}

const closeExportBtn = document.getElementById("closeExportView");
if (closeExportBtn) {
    closeExportBtn.addEventListener("click", (e) => {
        e.preventDefault();
        const view = document.getElementById("exportView");
        const workspace = document.getElementById("projectWorkspace");
        
        // Clean up any lingering dynamic download button when closing view
        const existingBtn = document.getElementById("dynamic-pdf-download-btn");
        if (existingBtn) existingBtn.remove();
        
        if (view) {
            view.hidden = true;
            view.classList.add("hidden");
        }
        if (workspace && activeProjectId) {
            workspace.classList.remove("hidden");
        } else {
            const dash = document.getElementById("dashboardView");
            if (dash) dash.classList.remove("hidden");
        }
        window.scrollTo(0, 0);
    });
}

// ========================================
// PROJECT FILES & MULTI-UPLOAD SYSTEM (WITH DUPLICATE CHECKER)
// ========================================

const projectFileInput = $("#projectFileInput");
const projectFilesList = $("#projectFilesList");

// Handle multiple file selection & conversion to Base64
if (projectFileInput) {
    projectFileInput.addEventListener("change", (event) => {
        const files = event.target.files;
        if (!files || files.length === 0) return;

        const project = getActiveProject();
        if (!project) return;
        if (!project.files) project.files = [];

        let addedCount = 0;
        let duplicateCount = 0;

        // Loop through all selected files
        Array.from(files).forEach((file) => {
            // Optional: Limit individual file size to 2MB
            if (file.size > 2 * 1024 * 1024) {
                showToast(`⚠️ "${file.name}" is too large (Max 2MB).`, false);
                return;
            }

            // 🐺 CHECK FOR DUPLICATE FILENAME IN THE SAME PROJECT
            const isDuplicate = project.files.some(existingFile => 
                existingFile.name.toLowerCase() === file.name.toLowerCase()
            );

            if (isDuplicate) {
                duplicateCount++;
                console.warn(`⚠️ Duplicate file skipped: "${file.name}" already exists in this project.`);
                return;
            }

            const reader = new FileReader();
            reader.onload = (e) => {
                project.files.push({
                    id: Date.now().toString() + Math.random().toString(36).substring(2, 5),
                    name: file.name,
                    type: file.type || "application/octet-stream",
                    size: formatFileSize(file.size),
                    data: e.target.result,
                    uploadedAt: new Date().toLocaleDateString()
                });

                saveProjects();
                renderFiles();
            };

            reader.readAsDataURL(file);
            addedCount++;
        });

        projectFileInput.value = "";

        // Notify user about results
        if (duplicateCount > 0) {
            showToast(`⚠️ Skipped ${duplicateCount} duplicate file(s).`, false);
        }
        if (addedCount > 0) {
            showToast(`📎 Successfully attached ${addedCount} file(s)!`);
        }
    });
}

function formatFileSize(bytes) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

function renderFiles() {
    if (!projectFilesList) return;
    projectFilesList.replaceChildren();

    const project = getActiveProject();
    const files = (project && project.files) ? project.files : [];

    const fileCountBadge = $("#fileCountBadge");
    if (fileCountBadge) fileCountBadge.textContent = `${files.length} ${files.length === 1 ? "File" : "Files"}`;

    if (files.length === 0) {
        projectFilesList.appendChild(createElement("div", "empty-state", "📭 No files attached yet."));
        return;
    }

    files.forEach(file => {
        const fileItem = createElement("div", "file-item");
        const infoDiv = createElement("div", "file-info");
        infoDiv.style.cursor = "pointer";
        infoDiv.addEventListener("click", () => openFilePreview(file));

        let iconSymbol = "📄";
        if (file.type.startsWith("image/")) iconSymbol = "🖼️";
        else if (file.type.includes("pdf")) iconSymbol = "📑";

        const details = createElement("div", "file-details");
        details.append(createElement("span", "file-name", file.name), createElement("span", "file-meta", `${file.size} • Added ${file.uploadedAt}`));
        infoDiv.append(createElement("span", "file-icon", iconSymbol), details);

        const actionsDiv = createElement("div", "file-actions");
        const downloadBtn = createButton("Download", "file-download-btn", () => {
            const link = document.createElement("a");
            link.href = file.data;
            link.download = file.name;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        });
        
                const deleteBtn = createButton("Delete", "file-delete-btn", async () => {
            const confirmed = await showCustomConfirm("🗑️ Delete File", `Are you sure you want to delete "${file.name}"?`);
            if (confirmed) {
                // ---> MOVE TO TRASH BIN <---
                moveItemToTrash("file", file, project.id);

                project.files = project.files.filter(f => f.id !== file.id);
                saveProjects();
                renderFiles();
                showToast(`🗑️ "${file.name}" moved to trash!`);
            }

        });

        actionsDiv.append(downloadBtn, deleteBtn);
        fileItem.append(infoDiv, actionsDiv);
        projectFilesList.appendChild(fileItem);
    });
}

// ========================================
// REFINED FILE PREVIEW MODAL LOGIC (PDFs, Images, Code)
// ========================================

const filePreviewModal = $("#filePreviewModal");
const closePreviewModal = $("#closePreviewModal");
const previewModalTitle = $("#previewModalTitle");
const filePreviewBody = $("#filePreviewBody");
const previewFileMeta = $("#previewFileMeta");
const previewDownloadBtn = $("#previewDownloadBtn");

function openFilePreview(file) {
    if (!filePreviewModal) return;

    previewModalTitle.textContent = file.name;
    previewFileMeta.textContent = `${file.size} • ${file.type || "Unknown Type"}`;
    filePreviewBody.replaceChildren();

    // 1. Image Preview
    if (file.type.startsWith("image/")) {
        const img = document.createElement("img");
        img.src = file.data;
        img.alt = file.name;
        img.style.cssText = "max-width: 100%; max-height: 50vh; display: block; margin: 0 auto; border-radius: 8px;";
        filePreviewBody.appendChild(img);
    } 
    // 2. PDF Preview via Iframe
    else if (file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf")) {
        const iframe = document.createElement("iframe");
        iframe.src = file.data;
        iframe.style.cssText = "width: 100%; height: 50vh; border: none; border-radius: 8px; background: #fff;";
        filePreviewBody.appendChild(iframe);
    }
    // 3. Text / Code Files (.js, .html, .css, .txt, .json, .md)
    else if (file.type.includes("text") || file.name.match(/\.(js|html|css|json|txt|md)$/i)) {
        try {
            const base64Content = file.data.split(",")[1];
            const decodedText = atob(base64Content);
            const pre = document.createElement("pre");
            pre.className = "file-preview-text";
            pre.style.cssText = "max-height: 50vh; overflow-y: auto; background: var(--bg); padding: 12px; border-radius: 8px; font-size: 0.85rem; color: var(--text); text-align: left;";
            pre.textContent = decodedText;
            filePreviewBody.appendChild(pre);
        } catch (e) {
            const fallbackMsg = createElement("p", "settings-desc", "Unable to decode text preview.");
            filePreviewBody.appendChild(fallbackMsg);
        }
    } 
    // 4. Fallback for other formats
    else {
        const unsupportedMsg = createElement("p", "settings-desc", "📁 Preview not available for this file type. Click download below to view it.");
        unsupportedMsg.style.textAlign = "center";
        unsupportedMsg.style.padding = "20px";
        filePreviewBody.appendChild(unsupportedMsg);
    }

    // Bind download action inside preview modal
    previewDownloadBtn.onclick = () => {
        const link = document.createElement("a");
        link.href = file.data;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast(`📥 Downloading ${file.name}`);
    };

    filePreviewModal.classList.remove("hidden");
}

if (closePreviewModal) {
    closePreviewModal.addEventListener("click", () => {
        filePreviewModal.classList.add("hidden");
    });
}

if (filePreviewModal) {
    filePreviewModal.addEventListener("click", (e) => {
        if (e.target === filePreviewModal) {
            filePreviewModal.classList.add("hidden");
        }
    });
}

// =================================
// WOLF WORKSPACE - FIREBASE AUTH LOGIC
// =================================

document.addEventListener('DOMContentLoaded', () => {
    const loginView = document.getElementById('loginView');
    const signupView = document.getElementById('signupView');
    const verifyView = document.getElementById('verifyView');

    const showSignupBtn = document.getElementById('showSignupBtn');
    const showLoginBtn = document.getElementById('showLoginBtn');
    const backToLoginBtn = document.getElementById('backToLoginBtn');

    const loginForm = document.getElementById('loginForm');
    const signupForm = document.getElementById('signupForm');
    const displayUserEmail = document.getElementById('displayUserEmail');

    // 1. View Switching Handlers
    if (showSignupBtn) {
        showSignupBtn.addEventListener('click', (e) => {
            e.preventDefault();
            loginView?.classList.add('hidden');
            verifyView?.classList.add('hidden');
            signupView?.classList.remove('hidden');
        });
    }

    if (showLoginBtn) {
        showLoginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            signupView?.classList.add('hidden');
            verifyView?.classList.add('hidden');
            loginView?.classList.remove('hidden');
        });
    }

    if (backToLoginBtn) {
        backToLoginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            verifyView?.classList.add('hidden');
            signupView?.classList.add('hidden');
            loginView?.classList.remove('hidden');
        });
    }

    // 2. Password Visibility Toggles
    setupPasswordToggles();



 // Helper: Set user session and render dashboard (fixes blank screen)
function handleLogin(email) {
    const cleanEmail = String(email || "").trim();
    const verifiedEmail = getVerifiedWorkspaceEmail();
    console.log("[WOLF-AUTH] handleLogin called:", {
        passedEmail: cleanEmail,
        verifiedEmail,
        loggedOutFlag: sessionStorage.getItem("wolf_logged_out"),
        fbEmail: typeof auth !== "undefined" && auth.currentUser ? auth.currentUser.email : null,
        fbVerified: typeof auth !== "undefined" && auth.currentUser ? auth.currentUser.emailVerified : null,
    });

    if (!verifiedEmail || verifiedEmail.toLowerCase() !== cleanEmail.toLowerCase()) {
        console.warn("[WOLF-AUTH] handleLogin aborted: email mismatch or unverified.");
        return;
    }

    localStorage.setItem("wolf_current_user", verifiedEmail);

    const authModal = document.getElementById("authModal");
    const dashboardView = document.getElementById("dashboardView");
    const projectWorkspace = document.getElementById("projectWorkspace");

    if (authModal) {
        authModal.classList.add("hidden");
        authModal.style.display = "none";
    }
    if (projectWorkspace) projectWorkspace.classList.add("hidden");
    if (dashboardView) {
        dashboardView.classList.remove("hidden");
        dashboardView.style.display = "block";
    }

    projects = loadProjectsFromLocal();
    if (typeof loadTrash === "function") loadTrash();
    if (typeof renderDashboard === "function") renderDashboard();
    console.log("[WOLF-AUTH] handleLogin finished. dashboardHidden:", dashboardView?.classList.contains("hidden"));
}

// 3. Signup Form Handler
if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameEl = document.getElementById('signupName');
        const emailEl = document.getElementById('signupEmail');
        const passwordEl = document.getElementById('signupPassword');
        const submitBtn = signupForm.querySelector('button[type="submit"]');

        if (!nameEl || !emailEl || !passwordEl || !submitBtn) return;

        const email = emailEl.value;
        const password = passwordEl.value;

        const originalText = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.style.background = '#f59e0b';
        submitBtn.style.cursor = 'not-allowed';
        submitBtn.innerHTML = `⏳ Sending Verification...`;

        try {
            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            await userCredential.user.sendEmailVerification();
            await notifyTrackerSignup({
  name: newName || newEmail.split("@")[0],
  email: newEmail
});

            if (displayUserEmail) displayUserEmail.textContent = email;
            if (signupView) signupView.classList.add('hidden');
            if (verifyView) verifyView.classList.remove('hidden');

        } catch (err) {
            console.error('Firebase Signup Error:', err);
            alert('Error: ' + err.message);
            nameEl.value = '';
            emailEl.value = '';
            passwordEl.value = '';
            nameEl.focus();
        } finally {
            submitBtn.disabled = false;
            submitBtn.style.background = '';
            submitBtn.style.cursor = 'pointer';
            submitBtn.innerHTML = originalText;
        }
    });
}

// Resend Verification Email Button (Moved Outside)
const resendBtn = document.getElementById('resendEmailBtn');
if (resendBtn) {
    resendBtn.addEventListener('click', async () => {
        const user = auth.currentUser;
        if (user) {
            try {
                await user.sendEmailVerification();
                alert('Verification email re-sent! Please check your inbox and spam folder.');
            } catch (err) {
                alert('Error resending email: ' + err.message);
            }
        } else {
            alert('No active registration session found. Please try logging in.');
        }
    });
}

// Verification Check Button Handler (Moved Outside)
const checkVerifyBtn = document.getElementById('checkVerificationBtn');
if (checkVerifyBtn) {
    checkVerifyBtn.addEventListener('click', async () => {
        const user = auth.currentUser;
        if (user) {    
            await user.reload(); 
            if (auth.currentUser.emailVerified) {
                alert('Email verified successfully! Welcome to Wolf Workspace.');
                handleLogin(auth.currentUser.email);
                if (typeof notifyTrackerSignup === "function") {
    await notifyTrackerSignup({
        name: nameEl.value.trim() || email.split("@")[0],
        email: email.trim(),
        
    });
}

            } else {
                alert('Email is not verified yet. Please check your Gmail inbox/spam and tap the verification link first.');
            }
        } else {
            alert('No active session found. Please log in.');
        }
    });
}

// ========================================
// 🐺 LOGIN FORM HANDLER WITH INLINE FEEDBACK
// ========================================
function getLoginFeedbackEl(form) {
    let banner = form.querySelector('#wolfLoginFeedback');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'wolfLoginFeedback';
        banner.style.display = 'none';
        banner.style.marginTop = '12px';
        banner.style.padding = '10px 12px';
        banner.style.borderRadius = '8px';
        banner.style.fontSize = '0.9rem';
        banner.style.lineHeight = '1.4';
        banner.style.border = '1px solid transparent';

        const submitBtn =
            form.querySelector('button[type="submit"]') ||
            form.querySelector('.btn-primary');

        if (submitBtn && submitBtn.parentNode) {
            submitBtn.parentNode.insertBefore(banner, submitBtn.nextSibling);
        } else {
            form.appendChild(banner);
        }
    }
    return banner;
}

function showLoginFeedback(form, message, type = 'error') {
    const banner = getLoginFeedbackEl(form);
    banner.style.display = 'block';
    banner.textContent = message;

    if (type === 'info') {
        banner.style.background = 'rgba(59, 130, 246, 0.14)';
        banner.style.borderColor = 'rgba(59, 130, 246, 0.45)';
        banner.style.color = '#bfdbfe';
    } else {
        banner.style.background = 'rgba(239, 68, 68, 0.14)';
        banner.style.borderColor = 'rgba(239, 68, 68, 0.45)';
        banner.style.color = '#fecaca';
    }
}

function hideLoginFeedback(form) {
    const banner = form.querySelector('#wolfLoginFeedback');
    if (banner) {
        banner.style.display = 'none';
        banner.textContent = '';
    }
}

function formatFirebaseLoginError(err) {
    switch (err?.code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
        case 'auth/invalid-email':
            return 'Incorrect email or password. Double-check your details and try again.';
        case 'auth/too-many-requests':
            return 'Too many sign-in attempts. Please wait a few minutes and try again.';
        case 'auth/network-request-failed':
            return 'Network error. Check your connection and try again.';
        case 'auth/user-disabled':
            return 'This account has been disabled.';
        default:
            return 'Unable to sign in right now. Please try again.';
    }
}
if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideLoginFeedback(loginForm);

    const email = document.getElementById("loginEmail")?.value?.trim() || "";
    const password = document.getElementById("loginPassword")?.value || "";

    if (!email || !password) {
      showLoginFeedback(loginForm, "Please enter both your email and password.");
      return;
    }

    const submitBtn =
      loginForm.querySelector('button[type="submit"]') ||
      loginForm.querySelector(".btn-primary");

    const originalButtonText = submitBtn ? submitBtn.innerHTML : "Initialize Session";
    let loginSuccessful = false;

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.style.opacity = "0.7";
      submitBtn.style.cursor = "not-allowed";
      submitBtn.innerHTML = "⏳ Authenticating...";
    }

    try {
      // 1. Authenticate with Firebase
      console.log("[WOLF-AUTH] 1. Submitting loginForm for:", email);
const userCredential = await auth.signInWithEmailAndPassword(email, password);
const user = userCredential.user;
console.log("[WOLF-AUTH] 2. Firebase signIn succeeded:", {
    email: user?.email,
    emailVerified: user?.emailVerified,
});

if (!user.emailVerified) {
    console.warn("[WOLF-AUTH] 2b. Email not verified -> signing out.");
    await auth.signOut();
    showLoginFeedback(
        loginForm,
        "Please verify your email address using the link sent to your inbox before logging in.",
        "info"
    );
    return;
}

sessionStorage.removeItem("wolf_logged_out");
localStorage.setItem("wolf_current_user", user.email.trim());

if (typeof notifyTrackerLogin === "function") {
    console.log("[WOLF-AUTH] 3. Calling notifyTrackerLogin...");
    await notifyTrackerLogin({
        name: user.displayName || user.email.split("@")[0],
        email: user.email,
    });
    console.log("[WOLF-AUTH] 4. notifyTrackerLogin passed.");
} else {
    console.warn("[WOLF-AUTH] 3. notifyTrackerLogin is NOT defined.");
}

if (submitBtn) {
    submitBtn.innerHTML = "🐺 Welcome back!";
}
if (typeof startSilentWorkspaceSync === "function") {
  startSilentWorkspaceSync(12000);
} else if (
  typeof window !== "undefined" &&
  typeof window.startSilentWorkspaceSync === "function"
) {
  window.startSilentWorkspaceSync(12000);
}

if (typeof loadProjectsFromLocal === "function") {
    const loaded = loadProjectsFromLocal();
projects = Array.isArray(loaded) ? loaded : [];
window.projects = projects;

    if (typeof projects !== "undefined") projects = loaded;
    window.projects = loaded;
}
if (typeof loadTrash === "function") loadTrash();
if (typeof renderDashboard === "function") renderDashboard();
if (typeof updateTrashUI === "function") updateTrashUI();

if (typeof handleLogin === "function") {
    console.log("[WOLF-AUTH] 5. Calling handleLogin...");
    await handleLogin(user.email);
} else {
    console.log("[WOLF-AUTH] 5. Calling showOnlyMainView('dashboardView')...");
    showOnlyMainView("dashboardView");
}

const dashNow = document.getElementById("dashboardView");
const isDashboardShown = Boolean(dashNow && !dashNow.classList.contains("hidden"));
console.log("[WOLF-AUTH] 6. Post-handleLogin check -> isDashboardShown:", isDashboardShown);
loginSuccessful = isDashboardShown;

    } catch (err) {
      console.error("Login Error:", err);
      // Ensure Firebase doesn't stay signed in if tracker rejected (e.g., suspended)
      try {
        if (auth.currentUser) await auth.signOut();
      } catch (_) {}

      const msg =
        err?.message && err.message.toLowerCase().includes("suspended")
          ? err.message
          : formatFirebaseLoginError(err);
      showLoginFeedback(loginForm, msg, "error");
    } finally {
      if (!loginSuccessful && submitBtn) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = "1";
        submitBtn.style.cursor = "pointer";
        submitBtn.innerHTML = originalButtonText;
      }
    }
  });
}

// ========================================
// 🐺 ROBUST LOGOUT HANDLER (NO BLANK PAGES)
// ========================================
async function handleLogout() {
    try {
        console.log("🐺 Executing clean secure logout...");
        console.warn("[WOLF-AUTH] handleLogout() invoked! Stack trace:", new Error().stack);


        // 1. Set flags and clear cached user
        sessionStorage.setItem('wolf_logged_out', 'true');
        localStorage.removeItem('wolf_current_user');

        // 2. Wipe memory variables completely
        if (typeof projects !== 'undefined') projects = [];
        if (typeof trashBin !== 'undefined') trashBin = [];
        if (typeof activeProjectId !== 'undefined') activeProjectId = null;

        // 3. Sign out from Firebase
        if (typeof auth !== 'undefined' && auth.signOut) {
            await auth.signOut();
        }

        // 4. FIX BLANK SCREEN: Force hide dashboard/workspace & show login view explicitly
        const dashboardView = document.getElementById('dashboardView');
        const projectWorkspace = document.getElementById('projectWorkspace');
        const authModal = document.getElementById('authModal');
        const loginView = document.getElementById('loginView');

        if (dashboardView) dashboardView.classList.add('hidden');
        if (projectWorkspace) projectWorkspace.classList.add('hidden');

        if (authModal) {
            authModal.classList.remove('hidden');
            authModal.style.display = 'block'; // Ensure block display overrides any flex/hidden issues
        }
        if (loginView) {
            loginView.classList.remove('hidden');
        }

        // 5. Reset UI states
        if (typeof renderProjects === 'function') renderProjects();
        if (typeof updateTrashUI === 'function') updateTrashUI();

        if (typeof showToast === 'function') {
            showToast("🔒 Logged out securely.");
        }
        stopSilentWorkspaceSync();
        console.log("🐺 Logout complete. Login view restored.");
        window.handleLogout = handleLogout;
    } catch (err) {
        console.error("❌ Logout error:", err);
        window.location.reload(); // Hard fallback if anything fails
    }
}

async function fallbackLogout() {
    try {
        sessionStorage.setItem("wolf_logged_out", "true");
        localStorage.removeItem("wolf_current_user");

        if (typeof projects !== "undefined") projects = [];
        if (typeof trashBin !== "undefined") trashBin = [];
        if (typeof activeProjectId !== "undefined") activeProjectId = null;

        if (typeof auth !== "undefined" && auth && typeof auth.signOut === "function") {
            await auth.signOut();
        }
    } catch (err) {
        console.warn("Fallback logout cleanup note:", err);
    } finally {
        window.location.reload();
    }
}

// ========================================
// 🐺 ROBUST GLOBAL LOGOUT DELEGATION
// ========================================

document.addEventListener("click", async (e) => {
    // Check if the clicked element (or any parent of it) is the logout button
    const logoutBtn = e.target.closest("#logoutBtn");
    
    if (!logoutBtn) return; // If it's not the logout button, ignore

    e.preventDefault();
    console.log("🐺 Logout button clicked!");

    const confirmed = typeof showCustomConfirm === 'function'
        ? await showCustomConfirm("🐺 Security", "Are you sure you want to log out?")
        : confirm("Are you sure you want to log out?");

    if (confirmed) {
        if (typeof handleLogout === 'function') {
            await handleLogout();
        } else {
            console.error("❌ handleLogout function is not defined! Executing fallback logout...");
            await fallbackLogout();
        }
    }
});

});
// Helper: Add Password Show/Hide Toggles
function setupPasswordToggles() {
    const passwordInputs = document.querySelectorAll('input[type="password"]');
    passwordInputs.forEach(input => {
        if (input.parentNode.style.position !== 'relative') {
            input.parentNode.style.position = 'relative';
        }
        
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.innerHTML = '👁️';
        toggleBtn.style.cssText = `
            position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
            background: none; border: none; cursor: pointer; font-size: 1rem; color: #94a3b8; padding: 4px;
        `;

        toggleBtn.addEventListener('click', () => {
            if (input.type === 'password') {
                input.type = 'text';
                toggleBtn.innerHTML = '🙈';
            } else {
                input.type = 'password';
                toggleBtn.innerHTML = '👁️';
            }
        });

        input.parentNode.appendChild(toggleBtn);
    });
}
// Helper: Sync User Profile and Show Dashboard (Fully Diagnostic)
function syncProfileAndHideModal(user) {
    try {
        console.log("🐺 syncProfileAndHideModal triggered with user:", user ? user.email : "null");

        if (!user || !user.email || !user.emailVerified || sessionStorage.getItem("wolf_logged_out") === "true") {
            console.warn("⚠️ syncProfileAndHideModal blocked unverified/logged-out user. Forcing login view.");
            const authModal = document.getElementById("authModal");
            const dashboardView = document.getElementById("dashboardView");
            const projectWorkspace = document.getElementById("projectWorkspace");
            if (dashboardView) dashboardView.classList.add("hidden");
            if (projectWorkspace) projectWorkspace.classList.add("hidden");
            if (authModal) {
                authModal.classList.remove("hidden");
                authModal.style.display = "block";
            }
            return;
        }

        const userEmail = user.email.trim();

        const authModal = document.getElementById('authModal');
        const dashboardView = document.getElementById('dashboardView');
        const projectWorkspace = document.getElementById('projectWorkspace');

        console.log("🐺 DOM Elements check -> authModal:", !!authModal, "| dashboardView:", !!dashboardView, "| projectWorkspace:", !!projectWorkspace);

        // Hide authentication modal safely
        if (authModal) {
            authModal.classList.add('hidden');
            authModal.style.display = 'none';
        } else {
            console.error("❌ Critical: 'authModal' element not found in DOM!");
        }

        // Hide project workspace safely
        if (projectWorkspace) {
            projectWorkspace.classList.add('hidden');
        }

        // Reveal dashboard safely
        if (dashboardView) {
            dashboardView.classList.remove('hidden');
            dashboardView.style.display = 'block';
        } else {
            console.error("❌ Critical: 'dashboardView' element not found in DOM!");
        }

        // Check if user previously saved a custom display name in localStorage
        const savedCustomNames = JSON.parse(localStorage.getItem("wolf_custom_names")) || {};
        let displayName = savedCustomNames[userEmail] || user.displayName || userEmail.split('@')[0] || "Wolf User";

        // Update user profile elements safely
        const userNameEl = document.getElementById('userNameDisplay');
        const userEmailEl = document.getElementById('userEmailDisplay');
        const userAvatarEl = document.getElementById('userAvatar');
        const userNameInput = document.getElementById('userNameInput');

        if (userNameEl) userNameEl.textContent = displayName;
        if (userEmailEl) userEmailEl.textContent = userEmail;
        if (userAvatarEl) userAvatarEl.textContent = displayName.charAt(0).toUpperCase();
        if (userNameInput) userNameInput.value = displayName;

        // Inline Editable Profile Handlers
        const editProfileBtn = document.getElementById('editProfileBtn');
        const saveProfileBtn = document.getElementById('saveProfileBtn');

        if (editProfileBtn && saveProfileBtn && userNameEl && userNameInput) {
            editProfileBtn.onclick = () => {
                userNameInput.value = userNameEl.textContent;
                userNameEl.style.display = 'none';
                userNameInput.style.display = 'inline-block';
                userNameInput.focus();

                editProfileBtn.style.display = 'none';
                saveProfileBtn.style.display = 'inline-block';
            };

            saveProfileBtn.onclick = () => {
                const newName = userNameInput.value.trim();
                if (!newName) {
                    showToast("⚠️ Username cannot be empty.");
                    return;
                }

                userNameEl.textContent = newName;
                if (userAvatarEl) {
                    userAvatarEl.textContent = newName.charAt(0).toUpperCase();
                }

                let customNames = JSON.parse(localStorage.getItem("wolf_custom_names")) || {};
                customNames[userEmail] = newName;
                localStorage.setItem("wolf_custom_names", JSON.stringify(customNames));

                userNameInput.style.display = 'none';
                userNameEl.style.display = 'inline';
                saveProfileBtn.style.display = 'none';
                editProfileBtn.style.display = 'inline-block';

                showToast("✅ Username updated successfully!");
            };
        }

        // Render dashboard safely wrapped in its own try/catch so it can't blank the page
        try {
            if (typeof renderDashboard === 'function') {
                renderDashboard();
                console.log("🐺 renderDashboard() executed successfully.");
            } else {
                console.warn("⚠️ renderDashboard is not a defined function.");
            }
        } catch (renderErr) {
            console.error("❌ Error inside renderDashboard():", renderErr);
        }

        console.log("🐺 Dashboard successfully activated.");
    } catch (err) {
        console.error("❌ Fatal Error inside syncProfileAndHideModal:", err);
    }
}

function renderSettings() {
    // 1. Account-Scoped Storage Calculation
    try {
        let totalBytes = 0;
        const userPrefix = getUserStorageKey(""); // 🐺 Gets the current user's safe prefix (e.g., wolf_user_gmail_com_)

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            
            // Only count keys belonging to this active account
            if (key && key.startsWith(userPrefix)) {
                const value = localStorage.getItem(key);
                totalBytes += key.length + (value ? value.length : 0);
            }
        }

        const totalKB = (totalBytes / 1024).toFixed(1);
        const percentage = Math.min(100, (totalKB / 5120) * 100).toFixed(1);

        const storageUsageText = document.getElementById("storageUsageText");
        const storageBarFill = document.getElementById("storageBarFill");
        if (storageUsageText) storageUsageText.textContent = `${totalKB} KB used`;
        if (storageBarFill) storageBarFill.style.width = `${percentage}%`;
    } catch (e) {
        console.error("Storage calc error:", e);
    }

    // 2. Trash UI Update
    const trashCountText = document.getElementById("trashCountText");
    if (trashCountText && typeof trashBin !== 'undefined') {
        trashCountText.textContent = `${trashBin.length} items in trash`;
    }
}

// Settings buttons
const settingsExportBtn = document.getElementById("settingsExportBtn");
if (settingsExportBtn) {
    settingsExportBtn.addEventListener("click", () => {
        const exportBtn = document.getElementById("exportBackupBtn");
        if (exportBtn) exportBtn.click();
    });
}

// ========================================
// 🐺 FIXED FACTORY RESET & CLEAN INITIALIZATION
// ========================================

const settingsResetBtn = document.getElementById("settingsResetBtn");
if (settingsResetBtn) {
    settingsResetBtn.addEventListener("click", async () => {
        const confirmed = typeof showCustomConfirm === 'function'
            ? await showCustomConfirm("⚠️ Factory Reset", "This will permanently delete all local projects and reset settings for YOUR account only. Proceed?")
            : confirm("This will permanently delete all local projects and reset settings for YOUR account only. Proceed?");
            
        if (confirmed) {
            try {
                // 1. Target and clear the current user's specific storage key
                const projectStorageKey = getUserStorageKey('projects');
                localStorage.removeItem(projectStorageKey);
                
                // 2. Clear active memory variables immediately so nothing lingers on screen
                projects = [];
                activeProjectId = null;
                
                // 3. Immediately clear the UI list so the user sees a blank workspace instantly
                if (typeof renderProjects === 'function') renderProjects();
                if (typeof renderDashboard === 'function') renderDashboard();

                console.log("🐺 Scoped factory reset completed successfully.");
                
                if (typeof showToast === 'function') {
                    showToast("Factory reset successful.", "success");
                }
            } catch (err) {
                console.error("❌ Factory reset error:", err);
            } finally {
                // 4. Force a clean reload after a brief moment
                setTimeout(() => {
                    window.location.reload();
                }, 300);
            }
        }
    });
  console.log("🐺 settingsResetBtn event listener attached.");
}

// Helper: Update Auth UI based on user session status
function updateAuthUI(user) {
    if (user && user.emailVerified) {
        syncProfileAndHideModal(user);
    } else {
        const authModal = document.getElementById('authModal');
        if (authModal) authModal.classList.remove('hidden');
    }
}

// ========================================
// TOAST NOTIFICATIONS & GLOBAL HELPERS
// ========================================

function showToast(message, isSuccess = true) {
    let toast = document.querySelector(".wolf-toast");
    if (!toast) {
        toast = document.createElement("div");
        toast.className = "wolf-toast";
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.background = isSuccess ? "#166534" : "#b91c1c";
    setTimeout(() => toast.classList.add("show"), 50);
    setTimeout(() => toast.classList.remove("show"), 3000);
}

// ========================================
// EMAIL FEEDBACK DISPATCHER
// ========================================

const feedbackForm = $("#feedbackForm");
const feedbackInput = $("#feedbackInput");
const feedbackUserEmail = $("#feedbackUserEmail");
const sendFeedbackBtn = $("#sendFeedbackBtn");

if (feedbackForm) {
    feedbackForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        
        const feedbackText = feedbackInput.value.trim();
        const userEmail = feedbackUserEmail ? feedbackUserEmail.value.trim() : "Anonymous";

        if (!feedbackText) {
            showToast("⚠️ Please enter your feedback message first.", false);
            return;
        }

        const originalBtnText = sendFeedbackBtn.textContent;
        sendFeedbackBtn.textContent = "Sending...";
        sendFeedbackBtn.disabled = true;

        // TARGET DEVELOPER EMAIL
        const developerEmail = "asmoke970@gmail.com"; // <-- REPLACE WITH YOUR EMAIL ADDRESS

        // 1. Optional API Endpoint (e.g., Formspree/Web3Forms)
        const FORM_ENDPOINT = ""; // <-- Add Formspree URL here (e.g. https://formspree.io/f/xyza...)

        if (FORM_ENDPOINT) {
            try {
                const response = await fetch(FORM_ENDPOINT, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        email: userEmail,
                        message: feedbackText,
                        _subject: "Wolf Workspace User Feedback"
                    })
                });

                if (response.ok) {
                    showToast("🚀 Feedback sent successfully to developer!");
                    feedbackForm.reset();
                } else {
                    throw new Error("API dispatch failed");
                }
            } catch (err) {
                console.warn("Direct API failed, switching to mailto fallback...", err);
                triggerMailtoFallback(developerEmail, userEmail, feedbackText);
            }
        } else {
            // 2. Direct Mailto Fallback
            triggerMailtoFallback(developerEmail, userEmail, feedbackText);
        }

        sendFeedbackBtn.textContent = originalBtnText;
        sendFeedbackBtn.disabled = false;
    });
}

function triggerMailtoFallback(destEmail, senderEmail, text) {
    const subject = encodeURIComponent("Wolf Workspace Feedback / Bug Report");
    const body = encodeURIComponent(`Sender Email: ${senderEmail}\n\nFeedback:\n${text}`);
    
    window.location.href = `mailto:${destEmail}?subject=${subject}&body=${body}`;
    showToast("📬 Opening mail client to dispatch feedback...");
    feedbackForm.reset();
}

// ========================================
// REFINED WORKSPACE BACKUP & RESTORE SYSTEM
// ========================================

const importBackupInput = $("#importBackupInput");

// ========================================
// 🐺 ROBUST USER-SCOPED EXPORT HANDLER
// ========================================

const exportBackupBtn = document.getElementById("exportBackupBtn");

if (exportBackupBtn) {
    exportBackupBtn.addEventListener("click", () => {
        try {
            // 1. Fetch data strictly from the active user's scoped storage key
            const projectStorageKey = typeof getUserStorageKey === 'function' 
                ? getUserStorageKey('projects') 
                : 'projects';
            
            const rawData = localStorage.getItem(projectStorageKey);
            const userProjects = rawData ? JSON.parse(rawData) : (typeof projects !== 'undefined' ? projects : []);

            // Calculate total tasks and notes across all user projects for summary stats
            let totalTasksCount = 0;
            let totalNotesCount = 0;

            userProjects.forEach(project => {  
                if (Array.isArray(project.tasks)) totalTasksCount += project.tasks.length;  
                if (Array.isArray(project.notes)) totalNotesCount += project.notes.length;  
            });  

            const dataToExport = {  
                app: "Wolf Workspace",  
                version: "1.1",
                userKey: projectStorageKey,
                exportDate: new Date().toLocaleDateString("en-US", {  
                    year: "numeric",  
                    month: "long",  
                    day: "numeric",  
                    hour: "2-digit",  
                    minute: "2-digit"  
                }),  
                summary: {  
                    totalProjects: userProjects.length,  
                    totalTasks: totalTasksCount,  
                    totalNotes: totalNotesCount  
                },  
                projects: userProjects  
            };  

            const jsonString = JSON.stringify(dataToExport, null, 2);  
            const blob = new Blob([jsonString], { type: "application/json" });  
            const url = URL.createObjectURL(blob);  

            const downloadLink = document.createElement("a");  
            downloadLink.href = url;  
            downloadLink.download = `wolf-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;  
              
            document.body.appendChild(downloadLink);  
            downloadLink.click();  
            document.body.removeChild(downloadLink);  
            URL.revokeObjectURL(url);  

            console.log("🐺 Workspace backup exported successfully for key:", projectStorageKey);
            if (typeof showToast === 'function') {
                showToast("📥 Refined workspace backup exported successfully!");
            }
        } catch (error) {  
            console.error("❌ Export failed:", error);  
            if (typeof showToast === 'function') {
                showToast("Failed to export backup.", false);  
            } else {
                alert("Export failed: " + error.message);
            }
        }  
    });
    console.log("🐺 exportBackupBtn event listener attached.");
} else {
    console.warn("⚠️ exportBackupBtn element not found in DOM.");
}

// 2. IMPORT / RESTORE BACKUP FROM JSON FILE
if (importBackupInput) {
importBackupInput.addEventListener("change", (event) => {
const file = event.target.files[0];
if (!file) return;

const reader = new FileReader();  
    reader.onload = (e) => {  
        try {  
            const parsedData = JSON.parse(e.target.result);  

            if (!parsedData.projects || !Array.isArray(parsedData.projects)) {  
                throw new Error("Invalid backup format.");  
            }  

            if ( showCustomConfirm("⚠️ Restoring a backup will overwrite your current workspace projects and tasks. Do you want to proceed?")) {  
                projects = parsedData.projects;  
                saveProjects();  
                renderDashboard();  
                  
                // If we are currently inside a project workspace, return to dashboard or refresh  
                if (typeof showDashboard === "function") {  
                    showDashboard();  
                }  

                showToast("📤 Workspace restored successfully!");  
            }  
        } catch (error) {  
            console.error("Import failed:", error);  
            showToast("Invalid backup file format.", false);  
        } finally {  
            // Reset file input so the same file can be selected again if needed  
            importBackupInput.value = "";  
        }  
    };  

    reader.readAsText(file);  
});

}

// ========================================
// PROJECT-SCOPED TRASH BIN & UI SYSTEM
// ========================================

const trashModal = $("#trashModal");
const closeTrashModal = $("#closeTrashModal");
const closeTrashBtn = $("#closeTrashBtn");
const viewTrashBtn = $("#viewTrashBtn");
const emptyTrashBtn = $("#emptyTrashBtn");
const modalEmptyTrashBtn = $("#modalEmptyTrashBtn");
const trashItemsList = $("#trashItemsList");

let trashBin = JSON.parse(localStorage.getItem(getUserStorageKey("trash"))) || [];

// Function to save trash bin locally with user-scoped key (quota-safe)
function saveTrash() {
    const key = getUserStorageKey("trash");
    const workingList = [...trashBin];

    while (workingList.length >= 0) {
        try {
            localStorage.setItem(key, JSON.stringify(workingList));
            trashBin = workingList;
            break;
        } catch (err) {
            if (workingList.length === 0) {
                console.warn("[Trash] Could not write trash to localStorage:", err);
                break;
            }
            // Remove oldest entry and retry if storage quota is exceeded
            workingList.shift();
        }
    }

    updateTrashUI();
}

// Function to load trash bin with user-scoped key
function loadTrash() {
    trashBin = JSON.parse(localStorage.getItem(getUserStorageKey("trash"))) || [];
    updateTrashUI();
    return trashBin;
}

// 🐺 Scoped Trash UI Counter Updater
function updateTrashUI() {
    const trashCountText = $("#trashCountText");
    if (trashCountText) {
        const currentActiveId = typeof activeProjectId !== 'undefined' ? activeProjectId : null;

        // Count only items belonging to the active project (or deleted projects)
        const visibleCount = trashBin.filter(entry => {
            if (entry.type === "project") return true;
            return entry.originalProjectId === currentActiveId;
        }).length;

        trashCountText.textContent = `${visibleCount} ${visibleCount === 1 ? "item" : "items"} in trash`;
    }
}

// Push deleted item into trash bin with parent project tracking
function sanitizeTrashItemData(type, item) {
    if (!item || typeof item !== "object") return item;
    const copy = { ...item };

    // Strip heavy file payloads so trash stays lightweight in localStorage
    if (type === "file" || copy.dataUrl || copy.base64 || copy.fileData) {
        delete copy.dataUrl;
        delete copy.base64;
        delete copy.fileData;
        if (typeof copy.content === "string" && copy.content.length > 2000) {
            copy.content = copy.content.slice(0, 2000) + "... [trimmed]";
        }
    }

    if (typeof copy.content === "string" && copy.content.length > 10000) {
        copy.content = copy.content.slice(0, 10000) + "... [trimmed]";
    }

    return copy;
}

// Push deleted item into trash bin with parent project tracking
function moveItemToTrash(type, item, parentProjectId = null) {
    trashBin.push({
        trashId: Date.now().toString() + Math.random().toString(36).substring(2, 5),
        type: type, // "project", "task", "note", or "file"
        data: sanitizeTrashItemData(type, item),
        originalProjectId: parentProjectId || (typeof activeProjectId !== 'undefined' ? activeProjectId : null),
        deletedAt: new Date().toLocaleDateString()
    });
    saveTrash();
}

// Render list of deleted items inside trash modal (Project-Scoped)
function renderTrashModal() {
    if (!trashItemsList) return;
    trashItemsList.replaceChildren();

    const currentActiveId = typeof activeProjectId !== 'undefined' ? activeProjectId : null;

    const visibleTrashItems = trashBin.filter(entry => {
        if (entry.type === "project") return true;
        return entry.originalProjectId === currentActiveId;
    });

    if (visibleTrashItems.length === 0) {
        trashItemsList.appendChild(
            createElement("div", "empty-state", "📭 Trash bin is clean and empty for this project.")
        );
        return;
    }

    visibleTrashItems.forEach(entry => {
        const card = createElement("div", "trash-item-card");

        const info = createElement("div", "trash-item-info");
        const titleText = entry.data.name || entry.data.title || entry.data.text || "Unnamed Item";
        const title = createElement("span", "trash-item-title", `[${entry.type.toUpperCase()}] ${titleText}`);
        const meta = createElement("span", "trash-item-meta", `Deleted on ${entry.deletedAt}`);
        info.append(title, meta);

        const actions = createElement("div", "trash-item-actions");
        
        const restoreBtn = createButton("↺ Restore", "restore-btn", () => {
            restoreItemFromTrash(entry.trashId);
        });

        const permDeleteBtn = createButton("Delete", "file-delete-btn", () => {
            trashBin = trashBin.filter(item => item.trashId !== entry.trashId);
            saveTrash();
            renderTrashModal();
            showToast("💥 Item permanently deleted.");
        });

        actions.append(restoreBtn, permDeleteBtn);
        card.append(info, actions);
        trashItemsList.appendChild(card);
    });
}
// ========================================
// REFINED TRASH RESTORE SYSTEM (PROJECT-SCOPED)
// ========================================

function restoreItemFromTrash(trashId) {
    const entry = trashBin.find(item => item.trashId === trashId);
    if (!entry) return;

    // Extract the original item data from the trash wrapper
    const originalData = entry.data;

    if (entry.type === "project") {
        // Restore project directly to dashboard list
        projects.push(originalData);
        saveProjects();
        if (typeof renderDashboard === "function") renderDashboard();
    } 
    else if (entry.type === "task" || entry.type === "note" || entry.type === "file") {
        // 🐺 Find the exact original project using the stored parent ID, falling back to active project if needed
        let targetProject = null;
        
        if (entry.originalProjectId) {
            targetProject = projects.find(p => p.id === entry.originalProjectId);
        }
        
        // If original project was deleted or not found, fall back to current active project
        if (!targetProject) {
            targetProject = getActiveProject();
        }

        if (!targetProject) {
            if (projects.length > 0) {
                targetProject = projects[0]; // Default fallback to first project
            } else {
                showToast("⚠️ The original project no longer exists and no active projects are available.", false);
                return;
            }
        }

        if (entry.type === "task") {
            if (!Array.isArray(targetProject.tasks)) targetProject.tasks = [];
            targetProject.tasks.push(originalData);
        } 
        else if (entry.type === "note") {
            if (!Array.isArray(targetProject.notes)) targetProject.notes = [];
            targetProject.notes.push(originalData);
        }
        else if (entry.type === "file") {
            if (!Array.isArray(targetProject.files)) targetProject.files = [];
            targetProject.files.push(originalData);
        }

        saveProjects();
        
        // Refresh workspace if currently viewing the project it was restored into
        if (typeof renderWorkspace === "function" && activeProjectId === targetProject.id) {
            renderWorkspace(targetProject.id);
            if (entry.type === "file" && typeof renderFiles === "function") renderFiles();
        }
    }

    // Remove item from trash bin
    trashBin = trashBin.filter(item => item.trashId !== trashId);
    saveTrash();
    renderTrashModal();
    
    showToast(`↺ Restored successfully to its original project!`);
}

// Open Trash Modal
if (viewTrashBtn) {
    viewTrashBtn.addEventListener("click", () => {
        renderTrashModal();
        if (trashModal) trashModal.classList.remove("hidden");
    });
}

// ========================================
// PROJECT-SCOPED EMPTY TRASH HANDLER
// ========================================

const handleEmptyTrash = async () => {
    // 🐺 Get the current active project ID
    const currentActiveId = typeof activeProjectId !== 'undefined' ? activeProjectId : null;

    // Filter to find what items would be affected by emptying trash for this view
    const itemsInCurrentContext = trashBin.filter(entry => {
        if (entry.type === "project") return false; // Keep deleted projects safe from quick project-level empty
        return entry.originalProjectId === currentActiveId;
    });

    if (itemsInCurrentContext.length === 0) {
        showToast("🗑️ Trash bin is already empty for this project.");
        return;
    }

    const confirmed = await showCustomConfirm(
        "🗑️ Empty Project Trash",
        "This will permanently remove all deleted tasks, notes, and files for this project. This cannot be undone."
    );

    if (confirmed) {
        // 🐺 Keep items from OTHER projects, remove only items matching the current active project ID
        trashBin = trashBin.filter(entry => {
            if (entry.type === "project") return true; // Preserve deleted projects
            return entry.originalProjectId !== currentActiveId;
        });

        saveTrash();
        renderTrashModal();
        showToast("💥 Project trash bin emptied permanently.");
    }
};

// ========================================
// TRASH BIN MODAL CLOSE HANDLERS
// ========================================

const closeTrashWindow = () => { 
    const trashModal = $("#trashModal");
    if (trashModal) {
        trashModal.classList.add("hidden");
    }
};

// Bind explicit listeners to the trash modal close buttons
const closeTrashModalBtn = $("#closeTrashModal");

if (closeTrashModalBtn) {
    closeTrashModalBtn.addEventListener("click", (e) => {
        e.preventDefault();
        closeTrashWindow();
    });
}

if (closeTrashBtn) {
    closeTrashBtn.addEventListener("click", (e) => {
        e.preventDefault();
        closeTrashWindow();
    });
}

// Ensure clicking outside the trash modal content closes it safely
const trashModalEl = $("#trashModal");
if (trashModalEl) {
    trashModalEl.addEventListener("click", (e) => {
        if (e.target === trashModalEl) {
            closeTrashWindow();
        }
    });
}

if (emptyTrashBtn) emptyTrashBtn.addEventListener("click", handleEmptyTrash);
if (modalEmptyTrashBtn) modalEmptyTrashBtn.addEventListener("click", handleEmptyTrash);

// ========================================
// MARKDOWN PARSER & LIVE PREVIEW SYSTEM
// ========================================

const writeTabBtn = $("#writeTabBtn");
const previewTabBtn = $("#previewTabBtn");
const noteContentInput = $("#noteContent");
const notePreviewPane = $("#notePreviewPane");

// Lightweight secure Markdown parser
function parseMarkdown(markdown) {
    if (!markdown) return "";
    let html = markdown
        // Escape basic HTML entities to prevent XSS
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        // Code blocks
        .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
        // Inline code
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        // Headers
        .replace(/^### (.*$)/gm, "<h3>$1</h3>")
        .replace(/^## (.*$)/gm, "<h2>$1</h2>")
        .replace(/^# (.*$)/gm, "<h1>$1</h1>")
        // Bold
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        // Italic
        .replace(/\*(.*?)\*/g, "<em>$1</em>")
        // Bullet points
        .replace(/^\* (.*$)/gm, "<li>$1</li>")
        // Line breaks
        .replace(/\n/g, "<br>");

    // Wrap consecutive list items in <ul>
    html = html.replace(/(<li>.*<\/li>)+/g, "<ul>$&</ul>");
    return html;
}

// Tab Switcher Event Listeners
if (writeTabBtn && previewTabBtn && noteContentInput && notePreviewPane) {
    writeTabBtn.addEventListener("click", () => {
        writeTabBtn.style.background = "var(--accent)";
        writeTabBtn.style.color = "#07111f";
        previewTabBtn.style.background = "transparent";
        previewTabBtn.style.color = "var(--text)";

        noteContentInput.classList.remove("hidden");
        notePreviewPane.classList.add("hidden");
    });

    previewTabBtn.addEventListener("click", () => {
        previewTabBtn.style.background = "var(--accent)";
        previewTabBtn.style.color = "#07111f";
        writeTabBtn.style.background = "transparent";
        writeTabBtn.style.color = "var(--text)";

        // Render live markdown preview
        const rawText = noteContentInput.value;
        notePreviewPane.innerHTML = parseMarkdown(rawText) || "<em style='color: var(--muted);'>Nothing to preview yet.</em>";

        noteContentInput.classList.add("hidden");
        notePreviewPane.classList.remove("hidden");
    });
}

// ========================================
// KANBAN BOARD & VIEW SWITCHER SYSTEM (Refined)
// ========================================

const tasksListViewBtn = $("#tasksListViewBtn");
const tasksKanbanViewBtn = $("#tasksKanbanViewBtn");
const workspaceKanbanBoard = $("#workspaceKanbanBoard");
const projectProgressCard = document.querySelector(".progress-card");

let activeTaskView = "list"; // "list" or "kanban"

if (tasksListViewBtn && tasksKanbanViewBtn) {
    tasksListViewBtn.addEventListener("click", () => {
        activeTaskView = "list";
        tasksListViewBtn.style.background = "var(--accent)";
        tasksListViewBtn.style.color = "#07111f";
        tasksKanbanViewBtn.style.background = "transparent";
        tasksKanbanViewBtn.style.color = "var(--text)";

        // Show List, Progress Bar, and Add Task Form
        if (workspaceTaskList) workspaceTaskList.classList.remove("hidden");
        if (projectProgressCard) projectProgressCard.classList.remove("hidden");
        if (workspaceTaskForm) workspaceTaskForm.classList.remove("hidden");

        // Hide Kanban Board
        if (workspaceKanbanBoard) workspaceKanbanBoard.classList.add("hidden");
        
        renderTasks();
    });

    tasksKanbanViewBtn.addEventListener("click", () => {
        activeTaskView = "kanban";
        tasksKanbanViewBtn.style.background = "var(--accent)";
        tasksKanbanViewBtn.style.color = "#07111f";
        tasksListViewBtn.style.background = "transparent";
        tasksListViewBtn.style.color = "var(--text)";

        // Hide List, Progress Bar, and Add Task Form
        if (workspaceTaskList) workspaceTaskList.classList.add("hidden");
        if (projectProgressCard) projectProgressCard.classList.add("hidden");
        if (workspaceTaskForm) workspaceTaskForm.classList.add("hidden");

        // Show Kanban Board
        if (workspaceKanbanBoard) workspaceKanbanBoard.classList.remove("hidden");
        
        renderKanban();
    });
}

// Unified render router for tasks
function renderTasks() {
    if (activeTaskView === "kanban") {
        renderKanban();
        return;
    }
updateProjectProgress();
    // Standard List View render
    workspaceTaskList.replaceChildren();
    const project = getActiveProject();
    if (!project) return;

    if (project.tasks.length === 0) {
        workspaceTaskList.appendChild(createElement("div", "empty-state", "No tasks yet. Add your first task above."));
        return;
    }

    const today = new Date();
    const todayString = today.getFullYear() + "-" +
        String(today.getMonth() + 1).padStart(2, "0") + "-" +
        String(today.getDate()).padStart(2, "0");

    project.tasks.forEach(task => {
        const item = createElement("article", task.completed ? "task-item completed" : "task-item");

        const checkbox = createElement("input", "task-checkbox");
        checkbox.type = "checkbox";
        checkbox.checked = task.completed;
        checkbox.addEventListener("change", () => {
            task.completed = checkbox.checked;
            task.status = checkbox.checked ? "completed" : "todo";
            saveProjects();
            renderTasks();
            updateProjectProgress();
            renderDashboard();
        });

        const content = createElement("div", "task-item-content");
        content.appendChild(createElement("div", "task-description", task.text));

        const priority = ["high", "medium", "low"].includes(task.priority) ? task.priority : "medium";
        content.appendChild(createElement("span", `task-priority priority-${priority}`, priority.toUpperCase() + " PRIORITY"));

        if (task.dueDate) {
            const deadline = createElement("div", "task-deadline");
            deadline.textContent = `📅 Due: ${task.dueDate}`;
            if (!task.completed && task.dueDate < todayString) {
                deadline.classList.add("task-overdue");
                deadline.textContent += " — OVERDUE";
            } else if (!task.completed && task.dueDate === todayString) {
                deadline.classList.add("task-due-today");
                deadline.textContent += " — DUE TODAY";
            }
            content.appendChild(deadline);
        }

        const actions = createElement("div", "task-actions");
        actions.append(
            createButton("Edit", "edit-task-button", () => openEditTaskModal(task.id)),
            createButton("Delete", "delete-task-button", () => openDeleteTaskModal(task.id))
        );

        item.append(checkbox, content, actions);
        workspaceTaskList.appendChild(item);
    });
}

// Render Kanban Columns
function renderKanban() {
    const todoCol = $("#kanbanTodoColumn");
    const inProgressCol = $("#kanbanInProgressColumn");
    const completedCol = $("#kanbanCompletedColumn");
    const todoCount = $("#todoCount");
    const inProgressCount = $("#inProgressCount");
    const completedCount = $("#completedCount");

    if (!todoCol || !inProgressCol || !completedCol) return;

    todoCol.replaceChildren();
    inProgressCol.replaceChildren();
    completedCol.replaceChildren();

    const project = getActiveProject();
    if (!project) return;

    const tasks = project.tasks || [];
    const todoTasks = tasks.filter(t => t.status === "todo" || !t.status);
    const inProgressTasks = tasks.filter(t => t.status === "in-progress");
    const completedTasks = tasks.filter(t => t.status === "completed" || t.completed);

    if (todoCount) todoCount.textContent = todoTasks.length;
    if (inProgressCount) inProgressCount.textContent = inProgressTasks.length;
    if (completedCount) completedCount.textContent = completedTasks.length;

    // Helper to populate column cards
    const populateColumn = (container, taskList, targetStatus) => {
        if (taskList.length === 0) {
            container.appendChild(createElement("div", "empty-state", "No tasks"));
            return;
        }

        taskList.forEach(task => {
            const card = createElement("div", "kanban-task-card");
            
            const header = createElement("div", "kanban-card-header");
            const text = createElement("span", "kanban-card-text", task.text);
            const priority = ["high", "medium", "low"].includes(task.priority) ? task.priority : "medium";
            const badge = createElement("span", `task-priority priority-${priority}`, priority.toUpperCase());
            
            header.append(text, badge);
            card.appendChild(header);

            // Footer controls to shift task columns
            const footer = createElement("div", "kanban-card-footer");
            
            // Move left / previous button
            if (targetStatus === "in-progress") {
                const moveBack = createButton("← To Do", "kanban-move-btn", () => {
                    task.status = "todo";
                    task.completed = false;
                    saveProjects();
                    renderKanban();
                    updateProjectProgress();
                });
                footer.appendChild(moveBack);
            } else if (targetStatus === "completed") {
                const moveBack = createButton("← In Progress", "kanban-move-btn", () => {
                    task.status = "in-progress";
                    task.completed = false;
                    saveProjects();
                    renderKanban();
                    updateProjectProgress();
                });
                footer.appendChild(moveBack);
            } else {
                footer.appendChild(createElement("span", "", task.dueDate ? `📅 ${task.dueDate}` : ""));
            }

            // Move right / next button
            if (targetStatus === "todo") {
                const moveForward = createButton("In Progress →", "kanban-move-btn", () => {
                    task.status = "in-progress";
                    task.completed = false;
                    saveProjects();
                    renderKanban();
                    updateProjectProgress();
                });
                footer.appendChild(moveForward);
            } else if (targetStatus === "in-progress") {
                const moveForward = createButton("Complete ✓", "kanban-move-btn", () => {
                    task.status = "completed";
                    task.completed = true;
                    saveProjects();
                    renderKanban();
                    updateProjectProgress();
                    renderDashboard();
                });
                footer.appendChild(moveForward);
            } else {
                // Delete button for completed column
                const delBtn = createButton("Delete", "file-delete-btn", () => {
                    openDeleteTaskModal(task.id);
                });
                delBtn.style.padding = "2px 6px";
                delBtn.style.fontSize = "0.7rem";
                footer.appendChild(delBtn);
            }

            card.appendChild(footer);
            container.appendChild(card);
        });
    };

    populateColumn(todoCol, todoTasks, "todo");
    populateColumn(inProgressCol, inProgressTasks, "in-progress");
    populateColumn(completedCol, completedTasks, "completed");
}

// ========================================
// QUICK CAPTURE FLOATING SYSTEM
// ========================================

const quickCaptureFab = $("#quickCaptureFab");
const quickCaptureModal = $("#quickCaptureModal");
const closeQuickCaptureModal = $("#closeQuickCaptureModal");
const cancelQuickCapture = $("#cancelQuickCapture");
const quickCaptureForm = $("#quickCaptureForm");
const quickCaptureType = $("#quickCaptureType");
const quickCaptureTargetProject = $("#quickCaptureTargetProject");
const quickCaptureTitle = $("#quickCaptureTitle");
const quickCaptureBody = $("#quickCaptureBody");
const quickCaptureNoteBodyGroup = $("#quickCaptureNoteBodyGroup");

function populateQuickCaptureProjects() {
    if (!quickCaptureTargetProject) return;
    quickCaptureTargetProject.replaceChildren();

    if (projects.length === 0) {
        const opt = createElement("option", "", "No active projects available");
        opt.value = "";
        quickCaptureTargetProject.appendChild(opt);
        return;
    }

    // Bulletproof array check for the quick capture dropdown
const safeProjects = Array.isArray(projects) ? projects : (projects ? Object.values(projects) : []);

safeProjects.forEach(project => {
    const opt = createElement("option", "", project.name);
    opt.value = project.id;
    if (project.id === activeProjectId) opt.selected = true;
    quickCaptureTargetProject.appendChild(opt);
});

}

function openQuickCapture() {
    if (projects.length === 0) {
        showToast("⚠️ Please create at least one project first.", false);
        return;
    }
    populateQuickCaptureProjects();
    if (quickCaptureModal) quickCaptureModal.classList.remove("hidden");
    if (quickCaptureTitle) quickCaptureTitle.focus();
}

if (quickCaptureFab) quickCaptureFab.addEventListener("click", openQuickCapture);
if (closeQuickCaptureModal) closeQuickCaptureModal.addEventListener("click", closeQuickCapture);
if (cancelQuickCapture) cancelQuickCapture.addEventListener("click", closeQuickCapture);

if (quickCaptureType) {
    quickCaptureType.addEventListener("change", (e) => {
        if (e.target.value === "note") {
            quickCaptureNoteBodyGroup.classList.remove("hidden");
        } else {
            quickCaptureNoteBodyGroup.classList.add("hidden");
        }
    });
}

if (quickCaptureForm) {
    quickCaptureForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const targetId = quickCaptureTargetProject.value;
        const project = projects.find(p => p.id === targetId);
        
        if (!project) {
            showToast("Target project not found.", false);
            return;
        }

        const type = quickCaptureType.value;
        const titleText = quickCaptureTitle.value.trim();
        const bodyText = quickCaptureBody ? quickCaptureBody.value.trim() : "";

        if (type === "task") {
            if (!Array.isArray(project.tasks)) project.tasks = [];
            project.tasks.push({
                id: createId(),
                text: titleText,
                completed: false,
                status: "todo",
                priority: "medium",
                dueDate: ""
            });
            showToast(`📋 Task added to "${project.name}"!`);
        } else {
            if (!Array.isArray(project.notes)) project.notes = [];
            project.notes.push({
                id: createId(),
                title: titleText,
                content: bodyText || "Quick captured note.",
                category: "General",
                tags: ["quick-capture"],
                updatedAt: Date.now()
            });
            showToast(`📝 Note added to "${project.name}"!`);
        }

        saveProjects();
        closeQuickCapture();

        if (activeProjectId === project.id && typeof renderWorkspace === "function") {
            renderWorkspace();
        }
        renderDashboard();
    });
}

// ========================================
// GLOBAL COMMAND PALETTE, SHORTCUTS & MODAL
// ========================================

const commandPaletteModal = $("#commandPaletteModal");
const cmdInput = $("#cmdInput");
const cmdResultsList = $("#cmdResultsList");

const shortcutsModal = $("#shortcutsModal");
const openShortcutsModalBtn = $("#openShortcutsModal");
const closeShortcutsModalBtn = $("#closeShortcutsModal");
const closeShortcutsBtn = $("#closeShortcutsBtn");

let selectedCmdIndex = 0;
let currentFilteredCmds = [];

const commandRegistry = [
    { title: "🏠 Go to Dashboard", category: "Navigation", shortcut: "Esc", action: () => { if (typeof showDashboard === "function") showDashboard(); } },
    { title: "🔍 Global Search", category: "Navigation", shortcut: "/ or Ctrl+K", action: () => focusGlobalSearch() },
    { title: "📋 Open Project Tasks", category: "Navigation", shortcut: "", action: () => { showOnlyMainView("projectWorkspace"); showWorkspaceSection("tasks"); } },
    { title: "📝 Open Project Notes", category: "Navigation", shortcut: "", action: () => { showOnlyMainView("projectWorkspace"); showWorkspaceSection("notes"); } },
    { title: "📁 Open Project Files", category: "Navigation", shortcut: "", action: () => { showOnlyMainView("projectWorkspace"); showWorkspaceSection("files"); } },
    { title: "⚙️ Open Settings", category: "Navigation", shortcut: "", action: () => { showOnlyMainView("settingsView"); if (typeof renderSettings === "function") renderSettings(); } },

    { title: "➕ Create New Project", category: "Actions", shortcut: "N", action: () => focusNewProjectInput() },
    { title: "⚡ Quick Capture", category: "Actions", shortcut: "Shift+N", action: () => { if (typeof openQuickCapture === "function") openQuickCapture(); } },

    { title: "▶ Start / Pause Focus Timer", category: "Timer", shortcut: "", action: () => (pomoTimerInterval ? pausePomoTimer() : startPomoTimer()) },
    { title: "↺ Reset Focus Timer", category: "Timer", shortcut: "", action: () => resetPomoTimer() },
    { title: "🛑 Stop Timer Alarm", category: "Timer", shortcut: "", action: () => { if (typeof stopAlarmLoop === "function") stopAlarmLoop(); } },

    { title: "🎨 Theme: Wolf Cyber", category: "Theme", shortcut: "", action: () => { applyTheme("wolf-cyber"); if (typeof themeSelect !== "undefined" && themeSelect) themeSelect.value = "wolf-cyber"; } },
    { title: "🐍 Theme: Emerald Hacker", category: "Theme", shortcut: "", action: () => { applyTheme("emerald-hacker"); if (typeof themeSelect !== "undefined" && themeSelect) themeSelect.value = "emerald-hacker"; } },
    { title: "🩸 Theme: Crimson Alpha", category: "Theme", shortcut: "", action: () => { applyTheme("crimson-alpha"); if (typeof themeSelect !== "undefined" && themeSelect) themeSelect.value = "crimson-alpha"; } },

    { title: "📥 Export Backup JSON", category: "Data", shortcut: "", action: () => $("#exportBackupBtn")?.click() },
    { title: "🗑️ View Trash Bin", category: "Data", shortcut: "", action: () => $("#viewTrashBtn")?.click() },
    { title: "⌨️ View Keyboard Shortcuts", category: "Help", shortcut: "?", action: () => openShortcutsModal() },
    { title: "⚡ Open Command Palette", category: "Actions", shortcut: "Ctrl+Shift+P", action: () => openCommandPalette() }
];

function focusGlobalSearch() {
    const searchInput = $("#globalSearchInput");
    if (!searchInput) return;

    if (typeof dashboardView !== "undefined" && dashboardView && dashboardView.classList.contains("hidden")) {
        if (typeof showDashboard === "function") showDashboard();
    }
    searchInput.focus();
    searchInput.select();
    if (typeof showToast === "function") showToast("🔍 Global search focused");
}

function focusNewProjectInput() {
    const projectNameInput = $("#projectName");
    if (!projectNameInput) return;

    if (typeof dashboardView !== "undefined" && dashboardView && dashboardView.classList.contains("hidden")) {
        if (typeof showDashboard === "function") showDashboard();
    }
    projectNameInput.focus();
    if (typeof showToast === "function") showToast("➕ New project input focused");
}

function openShortcutsModal() {
    if (shortcutsModal) shortcutsModal.classList.remove("hidden");
}

function closeShortcutsModal() {
    if (shortcutsModal) shortcutsModal.classList.add("hidden");
}

function openCommandPalette() {
    if (!commandPaletteModal) return;
    closeShortcutsModal();
    commandPaletteModal.classList.remove("hidden");
    selectedCmdIndex = 0;

    if (cmdInput) {
        cmdInput.value = "";
        cmdInput.focus();
    }
    renderCommandResults("");
}

function closeCommandPalette() {
    if (commandPaletteModal) commandPaletteModal.classList.add("hidden");
    selectedCmdIndex = 0;
    currentFilteredCmds = [];
}

function executeCommand(cmd) {
    if (!cmd || typeof cmd.action !== "function") return;
    closeCommandPalette();
    cmd.action();
}

function updateActiveCommandSelection() {
    if (!cmdResultsList) return;
    const items = cmdResultsList.querySelectorAll(".cmd-item");
    items.forEach((item, idx) => {
        const isSelected = idx === selectedCmdIndex;
        item.classList.toggle("active", isSelected);
        item.style.background = isSelected ? "var(--surface)" : "transparent";
        item.style.borderLeft = isSelected ? "3px solid var(--accent)" : "3px solid transparent";
        if (isSelected) {
            item.scrollIntoView({ block: "nearest" });
        }
    });
}

function renderCommandResults(filterText = "") {
    if (!cmdResultsList) return;
    cmdResultsList.replaceChildren();

    const query = filterText.toLowerCase().trim();
    currentFilteredCmds = commandRegistry.filter(cmd =>
        cmd.title.toLowerCase().includes(query) ||
        cmd.category.toLowerCase().includes(query)
    );

    if (currentFilteredCmds.length === 0) {
        selectedCmdIndex = 0;
        cmdResultsList.appendChild(createElement("div", "empty-state", "No matching commands found."));
        return;
    }

    if (selectedCmdIndex >= currentFilteredCmds.length) {
        selectedCmdIndex = 0;
    }

    currentFilteredCmds.forEach((cmd, index) => {
        const item = createElement("div", "cmd-item");
        const titleSpan = createElement("span", "", cmd.title);
        item.appendChild(titleSpan);

        if (cmd.shortcut) {
            const badge = createElement("span", "cmd-shortcut-badge", cmd.shortcut);
            item.appendChild(badge);
        }

        item.addEventListener("mouseenter", () => {
            selectedCmdIndex = index;
            updateActiveCommandSelection();
        });

        item.addEventListener("click", () => {
            executeCommand(cmd);
        });

        cmdResultsList.appendChild(item);
    });

    updateActiveCommandSelection();
}

if (cmdInput) {
    cmdInput.addEventListener("input", (e) => {
        selectedCmdIndex = 0;
        renderCommandResults(e.target.value);
    });

    cmdInput.addEventListener("keydown", (e) => {
        if (!currentFilteredCmds.length) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            selectedCmdIndex = (selectedCmdIndex + 1) % currentFilteredCmds.length;
            updateActiveCommandSelection();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            selectedCmdIndex = (selectedCmdIndex - 1 + currentFilteredCmds.length) % currentFilteredCmds.length;
            updateActiveCommandSelection();
        } else if (e.key === "Enter") {
            e.preventDefault();
            executeCommand(currentFilteredCmds[selectedCmdIndex]);
        }
    });
}

// Unified Global Keyboard Shortcut Listener
document.addEventListener("keydown", (event) => {
    const isPaletteOpen = commandPaletteModal && !commandPaletteModal.classList.contains("hidden");

    // 1. Escape closes sidebar, modals, or command palette and blurs active input
    if (event.key === "Escape") {
        if (typeof closeSidebar === "function") {
            closeSidebar();
        }

        if (isPaletteOpen) {
            closeCommandPalette();
        }

        document.querySelectorAll(".modal").forEach(modal => modal.classList.add("hidden"));

        if (document.activeElement && typeof document.activeElement.blur === "function") {
            document.activeElement.blur();
        }
        return;
    }

    // 2. Command Palette: Ctrl+Shift+P or Cmd+Shift+P
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        if (isPaletteOpen) closeCommandPalette();
        else openCommandPalette();
        return;
    }

    // Skip shortcut triggers while typing inside inputs, textareas, selects, or while palette is open
    const activeTagName = document.activeElement?.tagName?.toLowerCase() || "";
    const isTyping = activeTagName === "input" || activeTagName === "textarea" || activeTagName === "select";
    if (isTyping || isPaletteOpen) return;

    // 3. '/' or 'Ctrl + K': Focus Global Search Bar
    if (event.key === "/" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        focusGlobalSearch();
        return;
    }

    // 4. 'Shift + N': Quick Capture
    if (event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        if (typeof openQuickCapture === "function") openQuickCapture();
        return;
    }

    // 5. 'n' or 'N' (without Shift/Ctrl/Meta): Focus New Project input
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        focusNewProjectInput();
        return;
    }

    // 6. '?': Open Keyboard Shortcuts Modal
    if (event.key === "?") {
        event.preventDefault();
        openShortcutsModal();
    }
});

// Shortcuts Modal Event Listeners
if (openShortcutsModalBtn) openShortcutsModalBtn.addEventListener("click", openShortcutsModal);
if (closeShortcutsModalBtn) closeShortcutsModalBtn.addEventListener("click", closeShortcutsModal);
if (closeShortcutsBtn) closeShortcutsBtn.addEventListener("click", closeShortcutsModal);

if (shortcutsModal) {
    shortcutsModal.addEventListener("click", (e) => {
        if (e.target === shortcutsModal) closeShortcutsModal();
    });
}

if (commandPaletteModal) {
    commandPaletteModal.addEventListener("click", (e) => {
        if (e.target === commandPaletteModal) closeCommandPalette();
    });
}

// ========================================
// FIXED MODAL & VIEW UTILITIES
// ========================================

// 1. Properly hoisted function for Quick Capture close
function closeQuickCapture() {
    const quickCaptureModal = document.getElementById("quickCaptureModal");
    if (quickCaptureModal) {
        quickCaptureModal.classList.add("hidden");
    }
    const quickCaptureForm = document.getElementById("quickCaptureForm");
    if (quickCaptureForm) quickCaptureForm.reset();
    
    const quickCaptureNoteBodyGroup = document.getElementById("quickCaptureNoteBodyGroup");
    if (quickCaptureNoteBodyGroup) quickCaptureNoteBodyGroup.classList.add("hidden");
}

// 2. Properly hoisted function for Universal View Switching
function showOnlyView(targetViewId) {
    const allContainers = [
        'dashboardView', 
        'projectWorkspace', 
        'tasksSection', 
        'notesSection', 
        'filesSection', 
        'settingsView', 
        'trashModal', 
        'quickCaptureModal',
        'authModal',
        'loginView' // Added loginView so it's never accidentally hidden
    ];

    let foundMatch = false;

    allContainers.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            if (id === targetViewId) {
                el.classList.remove('hidden');
                // Ensure modals or special blocks display properly if targeted
                if (id.includes('Modal') || id === 'authModal' || id === 'loginView') {
                    el.style.display = 'block';
                }
                foundMatch = true;
            } else {
                el.classList.add('hidden');
                if (id.includes('Modal') || id === 'authModal' || id === 'loginView') {
                    el.style.display = 'none';
                }
            }
        }
    });

    // 🐺 Refresh project-scoped trash count whenever views shift
    if (typeof updateTrashUI === 'function') {
        updateTrashUI();
    }

    // 🐺 Refresh dynamic footers (Dashboard & Tasks) whenever ANY view changes!
    if (typeof initWolfFooters === 'function') {
        initWolfFooters();
    }

    if (!foundMatch && targetViewId) {
        console.warn(`⚠️ showOnlyView called with unknown or missing targetViewId: "${targetViewId}".`);
    }
}

// ========================================
// 🐺 ROBUST MAIN VIEW & SETTINGS SWITCHER
// ========================================
function showOnlyMainView(targetViewId) {
    const dashboardView = document.getElementById('dashboardView');
    const projectWorkspace = document.getElementById('projectWorkspace');
    const exportView = document.getElementById('exportView');
    const authModal = document.getElementById('authModal');
    const loginView = document.getElementById('loginView');

    // Hide all primary top-level views first
    [dashboardView, projectWorkspace, exportView, authModal, loginView].forEach(el => {
        if (el) {
            el.classList.add('hidden');
            if (el === authModal) el.style.display = 'none';
        }
    });

    // Handle known views safely
    if (targetViewId === 'dashboardView' && dashboardView) {
        dashboardView.classList.remove('hidden');
    } else if (targetViewId === 'settingsView') {
        // Settings belongs inside the workspace wrapper layout
        if (projectWorkspace) projectWorkspace.classList.remove('hidden');
        if (typeof showWorkspaceSection === 'function') {
            showWorkspaceSection('settings');
        }
    } else if (targetViewId === 'projectWorkspace' && projectWorkspace) {
        projectWorkspace.classList.remove('hidden');
    } else if (targetViewId === 'authModal' && authModal) {
        authModal.classList.remove('hidden');
        authModal.style.display = 'block';
    } else if (targetViewId === 'loginView' && loginView) {
        loginView.classList.remove('hidden');
    } else {
        const verifiedEmail = getVerifiedWorkspaceEmail();
        if (verifiedEmail && dashboardView) {
            dashboardView.classList.remove("hidden");
        } else {
            if (loginView) loginView.classList.remove("hidden");
            if (authModal) {
                authModal.classList.remove("hidden");
                authModal.style.display = "block";
            }
        }
    }

    // 🐺 CRITICAL: Force the trash counter to update whenever views change
    if (typeof updateTrashUI === 'function') {
        updateTrashUI();
    }
}

// ========================================
// WOLF WORKSPACE — PASSWORD RECOVERY & AUTH SYSTEM
// ========================================

const showForgotBtn = document.getElementById('showForgotBtn');
const backToLoginFromForgotBtn = document.getElementById('backToLoginFromForgotBtn');
const forgotPasswordView = document.getElementById('forgotPasswordView');
const forgotPasswordForm = document.getElementById('forgotPasswordForm');

if (showForgotBtn) {
    showForgotBtn.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById('loginView')?.classList.add('hidden');
        document.getElementById('signupView')?.classList.add('hidden');
        document.getElementById('verifyView')?.classList.add('hidden');
        forgotPasswordView?.classList.remove('hidden');
    });
}

if (backToLoginFromForgotBtn) {
    backToLoginFromForgotBtn.addEventListener('click', (e) => {
        e.preventDefault();
        forgotPasswordView?.classList.add('hidden');
        document.getElementById('loginView')?.classList.remove('hidden');
    });
}

if (forgotPasswordForm) {
    forgotPasswordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const emailEl = document.getElementById('forgotEmail');
        const submitBtn = forgotPasswordForm.querySelector('button[type="submit"]');

        if (!emailEl || !submitBtn) return;
        const email = emailEl.value.trim();

        const originalText = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = "⏳ Dispatching Recovery Link...";

        try {
            await auth.sendPasswordResetEmail(email);
            if (typeof showToast === 'function') {
                showToast("📬 Password recovery email sent! Check your inbox.");
            }
            forgotPasswordForm.reset();
            forgotPasswordView.classList.add('hidden');
            document.getElementById('loginView')?.classList.remove('hidden');
        } catch (err) {
            console.error('Password Reset Error:', err);
            if (typeof showToast === 'function') {
                showToast("❌ Error: " + err.message, false);
            }
            emailEl.value = '';
            emailEl.focus();
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalText;
        }
    });
}

// ========================================
// UNIFIED DYNAMIC WOLF MISSION FOOTER SYSTEM
// ========================================

const wolfMissionQuotes = [
    "WOLF WORKSPACE | Built for Bigger Goals.",
    "Organize your thoughts. Execute your mission.",
    "High-performance local-first project management.",
    "Stay sharp. Build with purpose.",
    "Every line of code brings you closer to the goal.",
    "Command center active. All systems optimal.",
    "Plan meticulously. Deploy fearlessly.",
    "🐺 Alpha Directive: Local-first architecture fully secured.",
    "⚡ Cyber Protocol: Optimizing node execution & task flow.",
    "🛡️ Stealth Mode: Encrypted local storage active.",
    "🚀 Mission Status: Building software with elite precision."
];

function initWolfFooters() {
    // 1. Target Dashboard Footer (if present)
    const dashboardFooter = document.getElementById("footerQuoteText");
    if (dashboardFooter) {
        const randomQuote = wolfMissionQuotes[Math.floor(Math.random() * wolfMissionQuotes.length)];
        dashboardFooter.textContent = randomQuote;
    }

    // 2. Target Tasks Footer (if present)
    const taskFooter = document.getElementById("taskFooterQuoteText");
    if (taskFooter) {
        const randomQuote = wolfMissionQuotes[Math.floor(Math.random() * wolfMissionQuotes.length)];
        taskFooter.textContent = randomQuote;
    }
}

// Run on initial page load
document.addEventListener("DOMContentLoaded", () => {
    initWolfFooters();
});

// Theme Color Definitions
const cyberThemes = {
    blue: { accent: "#168cff", glow: "rgba(22, 140, 255, 0.25)" },
    red: { accent: "#ff3b30", glow: "rgba(255, 59, 48, 0.25)" },
    gold: { accent: "#ffb703", glow: "rgba(255, 183, 3, 0.25)" },
    green: { accent: "#06d6a0", glow: "rgba(6, 214, 160, 0.25)" },
    purple: { accent: "#9d4edd", glow: "rgba(157, 78, 221, 0.25)" }
};

// Apply saved settings on app load
function applySavedAppearanceSettings() {
    const savedTheme = localStorage.getItem("wolf_theme") || "blue";
    const isCompact = localStorage.getItem("wolf_compact_mode") === "true";
    const hasGlow = localStorage.getItem("wolf_glow_fx") !== "false"; // default true

    // 1. Set Theme Accent
    const themeConfig = cyberThemes[savedTheme] || cyberThemes.blue;
    document.documentElement.style.setProperty("--accent", themeConfig.accent);
    document.documentElement.style.setProperty("--accent-glow", themeConfig.glow);

    // Sync selector dropdown if present
    const themeSelector = document.getElementById("themeSelector");
    if (themeSelector) themeSelector.value = savedTheme;

    // 2. Apply Compact Density
    const compactToggle = document.getElementById("compactModeToggle");
    if (compactToggle) compactToggle.checked = isCompact;
    document.body.classList.toggle("compact-density", isCompact);

    // 3. Apply Glow FX
    const glowToggle = document.getElementById("glowFxToggle");
    if (glowToggle) glowToggle.checked = hasGlow;
    document.body.classList.toggle("disable-glow", !hasGlow);
  
}

// Event Listeners for Appearance Controls
document.addEventListener("DOMContentLoaded", () => {
    applySavedAppearanceSettings();

    const themeSelector = document.getElementById("themeSelector");
    const compactToggle = document.getElementById("compactModeToggle");
    const glowToggle = document.getElementById("glowFxToggle");

    // Theme selector change
    if (themeSelector) {
        themeSelector.addEventListener("change", (e) => {
            const selectedTheme = e.target.value;
            localStorage.setItem("wolf_theme", selectedTheme);
            applySavedAppearanceSettings();
            showToast("🎨 Theme updated successfully!");
        });
    }

    // Compact mode toggle change
    if (compactToggle) {
        compactToggle.addEventListener("change", (e) => {
            const active = e.target.checked;
            localStorage.setItem("wolf_compact_mode", active);
            applySavedAppearanceSettings();
            showToast(active ? "📐 Compact density enabled" : "📐 Spacious density enabled");
        });
    }

    // Glow FX toggle change
    if (glowToggle) {
        glowToggle.addEventListener("change", (e) => {
            const active = e.target.checked;
            localStorage.setItem("wolf_glow_fx", active);
            applySavedAppearanceSettings();
            showToast(active ? "✨ Cyber glow FX enabled" : "✨ Cyber glow FX disabled");
        });
    }
});

// ========================================
// WOLF TIMER AUDIO CHIME (Web Audio API)
// ========================================

function playTimerChime() {
    try {
        // Initialize browser audio context
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();

        // Helper function to play a single smooth tone
        function playTone(frequency, startTime, duration) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = "sine"; // Smooth, clean wave format
            osc.frequency.setValueAtTime(frequency, ctx.currentTime + startTime);

            // Smooth volume fade-in and fade-out to eliminate clicking
            gain.gain.setValueAtTime(0, ctx.currentTime + startTime);
            gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + startTime + 0.05);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startTime + duration);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(ctx.currentTime + startTime);
            osc.stop(ctx.currentTime + startTime + duration);
        }

        // Play a pleasant two-tone cyber chime (e.g., Focus Complete or Break Over)
        playTone(587.33, 0.0, 0.15); // D5 note
        playTone(880.00, 0.18, 0.35); // A5 note (higher ringing finish)

    } catch (e) {
        console.warn("Audio Context blocked or unsupported by browser mobile policy:", e);
    }
}

// ========================================
// WOLF TIMER ALARM SYSTEM (Looping Audio)
// ========================================

let alarmAudioInterval = null;
let sharedAudioCtx = null;

function getAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
}

function playAlarmLoop() {
    if (alarmAudioInterval) return;

    // Play right away
    playSingleChime();

    // Repeat every 1.5 seconds until stopped
    alarmAudioInterval = setInterval(() => {
        playSingleChime();
    }, 1500);

    // Show stop button
    showAlarmStopButton();
}

function stopAlarmLoop() {
    if (alarmAudioInterval) {
        clearInterval(alarmAudioInterval);
        alarmAudioInterval = null;
    }
    hideAlarmStopButton();
}

function playSingleChime() {
    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        function playTone(freq, delay, duration) {
            const now = ctx.currentTime + delay;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = "sine";
            osc.frequency.setValueAtTime(freq, now);

            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.linearRampToValueAtTime(0.3, now + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + duration + 0.02);
        }

        // Two-tone cyber chime
        playTone(587.33, 0.0, 0.22); // D5
        playTone(880.00, 0.24, 0.42); // A5
    } catch (e) {
        console.warn("Audio playback issue:", e);
    }
}

function showAlarmStopButton() {
    const container = document.getElementById("pomoAlarmContainer");
    if (!container) {
        console.error("❌ #pomoAlarmContainer missing from HTML!");
        return;
    }

    container.innerHTML = `
        <button type="button" id="pomoStopAlarmBtn" style="width: 100%; margin-top: 10px; padding: 10px; background: #ef4444; color: #ffffff; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 0.85rem; box-shadow: 0 0 14px rgba(239, 68, 68, 0.45);">
            🛑 Stop Alarm
        </button>
    `;

    const stopBtn = document.getElementById("pomoStopAlarmBtn");
    if (stopBtn) {
        stopBtn.addEventListener("click", () => {
            stopAlarmLoop();
        });
    }
}

function hideAlarmStopButton() {
    const container = document.getElementById("pomoAlarmContainer");
    if (container) {
        container.innerHTML = "";
    }
}


// ========================================
// POMODORO FOCUS TIMER SYSTEM
// ========================================

const pomoTimerDisplay = $("#pomoTimerDisplay");
const pomoStartBtn = $("#pomoStartBtn");
const pomoPauseBtn = $("#pomoPauseBtn");
const pomoResetBtn = $("#pomoResetBtn");
const pomoFocusModeBtn = $("#pomoFocusModeBtn");
const pomoBreakModeBtn = $("#pomoBreakModeBtn");
const pomoModeBadge = $("#pomoModeBadge");

let pomoTimerInterval = null;
let pomoCurrentMode = "focus";
let pomoTimeRemaining = 25 * 60;

function updatePomoDisplay() {
    if (!pomoTimerDisplay) return;
    const minutes = Math.floor(pomoTimeRemaining / 60);
    const seconds = pomoTimeRemaining % 60;
    pomoTimerDisplay.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function startPomoTimer() {
    if (pomoTimerInterval) return;

    // Unlock/resume audio context on user interaction
    getAudioContext();
    stopAlarmLoop();

    pomoTimerInterval = setInterval(() => {
        if (pomoTimeRemaining > 0) {
            pomoTimeRemaining--;
            updatePomoDisplay();
        } else {
            clearInterval(pomoTimerInterval);
            pomoTimerInterval = null;

            if (pomoStartBtn && pomoPauseBtn) {
                pomoStartBtn.classList.remove("hidden");
                pomoPauseBtn.classList.add("hidden");
            }

            // Start continuous alarm & show stop button
            playAlarmLoop();

            if (pomoCurrentMode === "focus") {
                showToast("🔔 Focus session complete! Time to take a 5-minute break.");
                setPomoMode("break", { keepAlarm: true });
            } else {
                showToast("⚡ Break time over! Back into focus mode.");
                setPomoMode("focus", { keepAlarm: true });
            }
        }
    }, 1000);

    if (pomoStartBtn && pomoPauseBtn) {
        pomoStartBtn.classList.add("hidden");
        pomoPauseBtn.classList.remove("hidden");
    }
}

function pausePomoTimer() {
    if (pomoTimerInterval) {
        clearInterval(pomoTimerInterval);
        pomoTimerInterval = null;
    }
    if (pomoStartBtn && pomoPauseBtn) {
        pomoStartBtn.classList.remove("hidden");
        pomoPauseBtn.classList.add("hidden");
    }
}

function resetPomoTimer() {
    pausePomoTimer();
    stopAlarmLoop();
    pomoTimeRemaining = pomoCurrentMode === "focus" ? 25 * 60 : 5 * 60;
    updatePomoDisplay();
}

function setPomoMode(mode, options = {}) {
    const { keepAlarm = false } = options;
    pausePomoTimer();
    if (!keepAlarm) {
        stopAlarmLoop();
    }
    pomoCurrentMode = mode;

    if (mode === "focus") {
        pomoTimeRemaining = 25 * 60;
        if (pomoModeBadge) pomoModeBadge.textContent = "25M FOCUS";
        if (pomoFocusModeBtn) {
            pomoFocusModeBtn.style.background = "var(--accent)";
            pomoFocusModeBtn.style.color = "#07111f";
        }
        if (pomoBreakModeBtn) {
            pomoBreakModeBtn.style.background = "transparent";
            pomoBreakModeBtn.style.color = "var(--text)";
        }
    } else {
        pomoTimeRemaining = 5 * 60;
        if (pomoModeBadge) pomoModeBadge.textContent = "5M BREAK";
        if (pomoBreakModeBtn) {
            pomoBreakModeBtn.style.background = "var(--accent)";
            pomoBreakModeBtn.style.color = "#07111f";
        }
        if (pomoFocusModeBtn) {
            pomoFocusModeBtn.style.background = "transparent";
            pomoFocusModeBtn.style.color = "var(--text)";
        }
    }

    updatePomoDisplay();
}

if (pomoStartBtn) pomoStartBtn.addEventListener("click", startPomoTimer);
if (pomoPauseBtn) pomoPauseBtn.addEventListener("click", pausePomoTimer);
if (pomoResetBtn) pomoResetBtn.addEventListener("click", resetPomoTimer);

if (pomoFocusModeBtn) pomoFocusModeBtn.addEventListener("click", () => setPomoMode("focus"));
if (pomoBreakModeBtn) pomoBreakModeBtn.addEventListener("click", () => setPomoMode("break"));

//CONNECTOR FOR WOLF WORKSPACE AND WOLF AI//

window.addEventListener("wolf-workspace:tasks-updated", (event) => {
  const detail = event.detail || {};
  const currentUserNow = getActiveWorkspaceUser();
  if (detail.userId && detail.userId !== currentUserNow) return;

  if (typeof loadProjectsFromLocal === "function") {
    projects = loadProjectsFromLocal();
  }
  if (typeof sendTrackerHeartbeat === "function") sendTrackerHeartbeat();
  const resolvedProjId = detail.projectId || getCurrentActiveProjectId();
  if (resolvedProjId && !activeProjectId) {
    activeProjectId = resolvedProjId;
  }

  if (activeProjectId && typeof renderTasks === "function") {
    renderTasks();
  }
  if (typeof updateProjectProgress === "function") {
    updateProjectProgress();
  }
  if (typeof renderDashboard === "function") {
    renderDashboard();
  }
});

window.addEventListener("wolf-workspace:notes-updated", (event) => {
  const detail = event.detail || {};
  const currentUserNow = getActiveWorkspaceUser();
  if (detail.userId && detail.userId !== currentUserNow) return;

  if (typeof loadProjectsFromLocal === "function") {
    projects = loadProjectsFromLocal();
  }
  if (typeof sendTrackerHeartbeat === "function") sendTrackerHeartbeat();
  const resolvedProjId = detail.projectId || getCurrentActiveProjectId();
  if (resolvedProjId && !activeProjectId) {
    activeProjectId = resolvedProjId;
  }

  if (activeProjectId && typeof renderNotes === "function") {
    renderNotes();
  }
  if (typeof renderDashboard === "function") {
    renderDashboard();
  }
});

const openWolfAiBtn = document.getElementById("open-wolf-ai-btn");
const closeWolfAiBtn = document.getElementById("close-wolf-ai-btn");
const wolfAiPanel = document.getElementById("wolf-ai-panel");

if (openWolfAiBtn && wolfAiPanel) {
  openWolfAiBtn.addEventListener("click", () => {
    wolfAiPanel.hidden = false;
  });
}

if (closeWolfAiBtn) {
  closeWolfAiBtn.addEventListener("click", () => {
    if (aiSection) aiSection.classList.add("hidden");
    if (typeof showWorkspaceSection === "function") {
      showWorkspaceSection("tasks");
    }
  });
}

registerWorkspaceActionHandler((actionName, params = {}) => {
  const currentProjId =
    typeof getCurrentActiveProjectId === "function"
      ? getCurrentActiveProjectId()
      : activeProjectId;

  const targetProject =
    (currentProjId && Array.isArray(projects) && projects.find((p) => p.id === currentProjId)) ||
    (Array.isArray(projects) && projects.length > 0 ? projects[0] : null);

  if (!targetProject) {
    if (typeof showToast === "function") {
      showToast("⚠️ Create a project first so Wolf AI can save items.", false);
    }
    return false;
  }

  const activeUserNow = getActiveWorkspaceUser();

  if (actionName === "create_task") {
    const text = String(params.title || params.text || "").trim();
    if (!text) return false;
    if (!Array.isArray(targetProject.tasks)) targetProject.tasks = [];

    targetProject.tasks.push({
      id: typeof createId === "function" ? createId() : `task_${Date.now()}`,
      text,
      completed: false,
      status: "todo",
      priority: ["high", "medium", "low"].includes(params.priority) ? params.priority : "medium",
      dueDate: params.due
        ? String(params.due).trim()
        : (params.dueDate ? String(params.dueDate).trim() : ""),
    });

    if (typeof saveProjects === "function") saveProjects();
    if (activeProjectId === targetProject.id) {
      if (typeof renderTasks === "function") renderTasks();
      if (typeof updateProjectProgress === "function") updateProjectProgress();
    }
    if (typeof renderDashboard === "function") renderDashboard();
    if (typeof showToast === "function") showToast(`✅ AI added task: "${text}"`);

    window.dispatchEvent(
      new CustomEvent("wolf-workspace:tasks-updated", {
        detail: {
          userId: activeUserNow,
          projectId: targetProject.id,
          tasks: targetProject.tasks,
        },
      })
    );
    return true;
  }

  if (actionName === "create_note") {
    const title = String(params.title || "AI Note").trim();
    const content = String(params.body || params.content || "").trim();
    if (!title && !content) return false;
    if (!Array.isArray(targetProject.notes)) targetProject.notes = [];

    targetProject.notes.unshift({
      id: typeof createId === "function" ? createId() : `note_${Date.now()}`,
      title,
      content,
      category: params.category ? String(params.category) : "General",
      tags: Array.isArray(params.tags) ? params.tags : ["wolf-ai"],
      updatedAt: Date.now(),
    });

    if (typeof saveProjects === "function") saveProjects();
    if (activeProjectId === targetProject.id && typeof renderNotes === "function") {
      renderNotes();
    }
    if (typeof renderDashboard === "function") renderDashboard();
    if (typeof showToast === "function") showToast(`📝 AI saved note: "${title}"`);

    window.dispatchEvent(
      new CustomEvent("wolf-workspace:notes-updated", {
        detail: {
          userId: activeUserNow,
          projectId: targetProject.id,
          notes: targetProject.notes,
        },
      })
    );
    return true;
  }

  return false;
});


// ========================================
// 🐺 SYNCHRONIZED BOOT & AUTH HANDOFF
// ========================================

function forceShowLoginScreen() {
  console.warn("[WOLF-AUTH] forceShowLoginScreen() called", {
    loggedOutFlag: sessionStorage.getItem("wolf_logged_out"),
    cachedUser: localStorage.getItem("wolf_current_user"),
    fbEmail: typeof auth !== "undefined" && auth && auth.currentUser ? auth.currentUser.email : null,
    fbVerified: typeof auth !== "undefined" && auth && auth.currentUser ? auth.currentUser.emailVerified : null,
    stack: new Error().stack
  });

  const authModal = document.getElementById("authModal");
  const dashboardView = document.getElementById("dashboardView");
  const projectWorkspace = document.getElementById("projectWorkspace");
  const loginView = document.getElementById("loginView");
  const signupView = document.getElementById("signupView");
  const verifyView = document.getElementById("verifyView");
  const forgotPasswordView = document.getElementById("forgotPasswordView");

  if (dashboardView) dashboardView.classList.add("hidden");
  if (projectWorkspace) projectWorkspace.classList.add("hidden");
  if (signupView) signupView.classList.add("hidden");
  if (verifyView) verifyView.classList.add("hidden");
  if (forgotPasswordView) forgotPasswordView.classList.add("hidden");

  if (authModal) {
    authModal.classList.remove("hidden");
    authModal.style.display = "block";
  }
  if (loginView) {
    loginView.classList.remove("hidden");
    loginView.style.display = "block";
  }

  console.log("[WOLF-AUTH] forceShowLoginScreen() applied:", {
    authModalHidden: authModal ? authModal.classList.contains("hidden") : "missing",
    authModalDisplay: authModal ? authModal.style.display : "missing",
    loginViewHidden: loginView ? loginView.classList.contains("hidden") : "missing",
    dashboardHidden: dashboardView ? dashboardView.classList.contains("hidden") : "missing"
  });
}

let bootAuthResolved = false;
let bootFallbackTimer = null;

document.addEventListener("DOMContentLoaded", () => {
    const loader = document.getElementById("appLoader");
    const loggedOut = sessionStorage.getItem("wolf_logged_out") === "true";
    const cachedUser = (localStorage.getItem("wolf_current_user") || "").trim();

    if (loggedOut) {
        localStorage.removeItem("wolf_current_user");
        bootAuthResolved = true;
        forceShowLoginScreen();
    } else if (!cachedUser) {
        // No previous session cached; show login immediately
        bootAuthResolved = true;
        forceShowLoginScreen();
    } else {
        // Cached user exists: keep login hidden while Firebase restores auth state
        const authModal = document.getElementById("authModal");
        if (authModal) {
            authModal.classList.add("hidden");
            authModal.style.display = "none";
        }

        // Fallback in case Firebase doesn't emit onAuthStateChanged in time
        if (bootFallbackTimer) clearTimeout(bootFallbackTimer);
        bootFallbackTimer = setTimeout(() => {
            if (!bootAuthResolved) {
                const fbUser = typeof auth !== "undefined" && auth ? auth.currentUser : null;
                if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
                    console.warn("[WOLF-AUTH] Boot auth timeout; falling back to login screen.");
                    bootAuthResolved = true;
                    forceShowLoginScreen();
                }
            }
        }, 3500);
    }

    if (loader) loader.remove();
});

if (typeof auth !== "undefined") {
    auth.onAuthStateChanged(async (user) => {
        console.log("[WOLF-AUTH] onAuthStateChanged fired:", {
            userEmail: user ? user.email : null,
            emailVerified: user ? user.emailVerified : null,
            loggedOutFlag: sessionStorage.getItem("wolf_logged_out"),
        });

        if (sessionStorage.getItem("wolf_logged_out") === "true") {
            localStorage.removeItem("wolf_current_user");
            if (user && typeof auth.signOut === "function") {
                await auth.signOut().catch(() => {});
            }
            if (bootFallbackTimer) clearTimeout(bootFallbackTimer);
            bootAuthResolved = true;
            forceShowLoginScreen();
            return;
        }

        if (!user || !user.email || !user.emailVerified) {
            localStorage.removeItem("wolf_current_user");
            if (typeof clearWolfTrackerSession === "function") clearWolfTrackerSession();
            if (bootFallbackTimer) clearTimeout(bootFallbackTimer);
            bootAuthResolved = true;
            forceShowLoginScreen();
            return;
        }

        // Verify with tracker backend that account is NOT suspended before opening workspace
        if (typeof notifyTrackerLogin === "function") {
            try {
                await notifyTrackerLogin({
                    name: user.displayName || user.email.split("@")[0],
                    email: user.email,
                });
            } catch (err) {
                console.warn("Session blocked by tracker:", err);
                sessionStorage.setItem("wolf_logged_out", "true");
                localStorage.removeItem("wolf_current_user");
                if (typeof clearWolfTrackerSession === "function") clearWolfTrackerSession();
                await auth.signOut().catch(() => {});
                if (bootFallbackTimer) clearTimeout(bootFallbackTimer);
                bootAuthResolved = true;
                forceShowLoginScreen();
                const loginForm = document.getElementById("loginForm");
                if (loginForm && typeof showLoginFeedback === "function") {
                    showLoginFeedback(
                        loginForm,
                        err?.message || "Account is suspended by administrator.",
                        "error"
                    );
                }
                return;
            }
        }

        if (bootFallbackTimer) clearTimeout(bootFallbackTimer);
        bootAuthResolved = true;

        localStorage.setItem("wolf_current_user", user.email.trim());
        projects = loadProjectsFromLocal();
        if (typeof loadTrash === "function") loadTrash();
        if (typeof renderDashboard === "function") renderDashboard();
        if (typeof updateTrashUI === "function") updateTrashUI();
        if (typeof syncProfileAndHideModal === "function") {
            syncProfileAndHideModal(user);
        }
    });
}

// ========================================
// 🐺 OFFLINE / ONLINE STATUS DETECTOR
// ========================================

window.addEventListener('online', () => {
    console.log("🌐 Connection restored. Cloud services online.");
    showToast ? showToast("Back online - syncing cloud...", "success") : console.log("Back online");
});

window.addEventListener('offline', () => {
    console.log("⚡ Connection lost. Running in local offline mode.");
    showToast ? showToast("Offline mode - using local storage", "info") : console.log("Offline mode");
});
