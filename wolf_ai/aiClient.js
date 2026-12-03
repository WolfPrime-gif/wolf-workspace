export class UniversalAIClient {
  /**
   * @param {Object} config

   * @param {Object} config
   * @param {string} [config.baseUrl="https://wolf-workspace-production.up.railway.app"] - e.g. "https://wolf-workspace-production.up.railway.app" or "http://127.0.0.1:8000[span_0](start_span)"[span_0](end_span)
 

   * @param {string} config.appId - e.g. "wolf_workspace" or "future_store"
   * @param {string} config.userId - Current authenticated user ID
   * @param {string} [config.sessionId="default"]
   * @param {string} [config.systemRole="You are Wolf AI, a sharp, clear, and helpful assistant inside Wolf Workspace."]
   * @param {Array<Object>} [config.availableActions=[]]
   * @param {Function} [config.onAction] - Called as (actionName, params) => void
   * @param {number} [config.timeoutMs=180000]
   */
  constructor(config) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.appId = config.appId;
    this.userId = config.userId;
    this.sessionId = config.sessionId || "default";
    this.systemRole =
      config.systemRole || "You are Wolf AI, a sharp, clear, and helpful assistant inside Wolf Workspace.";
    this.availableActions = config.availableActions || [];
    this.onAction = typeof config.onAction === "function" ? config.onAction : null;
    this.timeoutMs = config.timeoutMs || 180000;
  }

  setUser(userId, sessionId = "default") {
    this.userId = userId;
    this.sessionId = sessionId;
  }

  setSession(sessionId) {
    this.sessionId = sessionId;
  }

  startNewChat() {
    const newId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.sessionId = newId;
    return newId;
  }

  _queryParams() {
    const params = new URLSearchParams({
      app_id: this.appId,
      user_id: this.userId,
    });
    return params.toString();
  }

  async listSessions() {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/sessions?${this._queryParams()}`
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) {
        return {
          ok: false,
          sessions: [],
          message: (data && data.message) || "Could not load chat history.",
        };
      }
      return {
        ok: true,
        sessions: Array.isArray(data.sessions) ? data.sessions : [],
      };
    } catch {
      return {
        ok: false,
        sessions: [],
        message: "Network error while loading chat history.",
      };
    }
  }

  async loadSession(sessionId = this.sessionId) {
    const targetId = sessionId || this.sessionId;
    try {
      const res = await fetch(
        `${this.baseUrl}/api/sessions/${encodeURIComponent(targetId)}?${this._queryParams()}`
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) {
        return {
          ok: false,
          messages: [],
          message: (data && data.message) || "Could not load selected chat.",
        };
      }
      this.sessionId = targetId;
      return {
        ok: true,
        sessionId: targetId,
        messages: Array.isArray(data.messages) ? data.messages : [],
      };
    } catch {
      return {
        ok: false,
        messages: [],
        message: "Network error while loading chat messages.",
      };
    }
  }

  async deleteSession(sessionId) {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/sessions/${encodeURIComponent(sessionId)}?${this._queryParams()}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) {
        return {
          ok: false,
          message: (data && data.message) || "Could not delete chat.",
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        message: "Network error while deleting chat.",
      };
    }
  }

  async uploadDocuments(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) {
      return {
        ok: false,
        message: "Please choose one or more files first.",
      };
    }

    const formData = new FormData();
    formData.append("app_id", this.appId);
    formData.append("user_id", this.userId);
    formData.append("session_id", this.sessionId);
    for (const file of files) {
      formData.append("files", file);
    }

    try {
      const res = await fetch(`${this.baseUrl}/api/upload-doc`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        return {
          ok: false,
          message: (data && data.message) || "Could not upload documents.",
        };
      }
      if (!data.ok) {
        return {
          ok: false,
          message: data.message || "Document upload failed.",
        };
      }
      return {
        ok: true,
        documents: Array.isArray(data.documents) ? data.documents : [],
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      };
    } catch {
      return {
        ok: false,
        message: "Network error while uploading documents.",
      };
    }
  }

  async sendMessage(prompt, mode = "chat", extra = {}) {
    const trimmed = (prompt || "").trim();
    if (!trimmed) {
      return {
        ok: false,
        error_code: "EMPTY_PROMPT",
        message: "Please type a message first.",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const payload = {
        app_id: this.appId,
        user_id: this.userId,
        session_id: this.sessionId,
        mode: mode || "chat",
        prompt: trimmed,
        system_role: this.systemRole,
        available_actions: this.availableActions,
      };

      if (extra && extra.workspaceContext) {
        payload.workspace_context = extra.workspaceContext;
      }

           const reqStart = performance.now();
      console.log("[AIClient] POST /api/chat ->", {
        baseUrl: this.baseUrl,
        userId: this.userId,
        sessionId: this.sessionId,
        mode: mode || "chat",
        promptChars: trimmed.length,
        hasWorkspaceContext: Boolean(payload.workspace_context),
      });

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => null);
      console.log("[AIClient] Response JSON:", {
        ok: data?.ok,
        error_code: data?.error_code,
        hasReply: Boolean(data?.reply),
        actionsCount: Array.isArray(data?.actions) ? data.actions.length : 0,
        elapsedMs: Math.round(performance.now() - reqStart),
      });

      if (!response.ok || !data) {
        return {
          ok: false,
          error_code: `HTTP_${response.status}`,
          message:
            (data && data.message) ||
            "Could not reach the AI server. Check that it is running.",
        };
      }

      if (!data.ok) {
        return {
          ok: false,
          error_code: data.error_code || "AI_ERROR",
          message: data.message || "The AI couldn't complete that request.",
        };
      }
 

      const actions = Array.isArray(data.actions) ? data.actions : [];
      if (this.onAction) {
        for (const item of actions) {
          if (item && item.action) {
            this.onAction(item.action, item.params || {});
          }
        }
      }

      return {
        ok: true,
        reply: data.reply || "",
        actions,
        raw: data,
      };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return {
          ok: false,
          error_code: "CLIENT_TIMEOUT",
          message: "Request took too long. Please try again.",
        };
      }
      return {
        ok: false,
        error_code: "NETWORK_ERROR",
        message: "Network interrupted while talking to the AI.",
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
