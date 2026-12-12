import json
import os
import re
from datetime import datetime, timezone
import time
import zlib

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from pathlib import Path
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

#WOLF TRACKER IMPORTS
from threading import RLock
from typing import List, Literal, Optional
import asyncio
import hmac
import secrets
import smtplib
import time
from email.message import EmailMessage

from fastapi import Depends, HTTPException
from fastapi.responses import HTMLResponse

import threading

from fastapi import Depends, Header
from fastapi.responses import StreamingResponse

def load_local_env(env_path: str = ".env") -> None:
    path = Path(env_path)
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


load_local_env(str(Path(__file__).resolve().parent / ".env"))


library_router = APIRouter(prefix="/ai/library", tags=["ai-library"])

LIBRARY_STORAGE_DIR = Path(
    os.getenv(
        "WOLF_LIBRARY_STORAGE_DIR",
        Path(__file__).resolve().parent / "data" / "library_vault",
    )
)
LIBRARY_STORAGE_DIR.mkdir(parents=True, exist_ok=True)

#ETERNL URLs FEATURES
from html.parser import HTMLParser
import ipaddress
import socket
from urllib.parse import urlparse


URL_REGEX = re.compile(r"https?://[^\s<>\"')\]]+", re.IGNORECASE)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()

GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-3.8-flash",
]


TIMEOUT = (8, 35)
MEMORY_DIR = Path(
    os.getenv(
        "WOLF_MEMORY_STORAGE_DIR",
        Path(__file__).resolve().parent / "data" / "ai_memory_store",
    )
)

MAX_HISTORY = 6
MAX_DOC_CHARS = 24000

SUPPORTED_TEXT_EXTS = {
    ".txt", ".md", ".markdown", ".csv", ".json",
    ".py", ".js", ".ts", ".html", ".css", ".log", ".yaml", ".yml",
    ".pdf",
}

MAX_TOTAL_DOC_CHARS = 36000


def extract_document_text(filename: str, raw_bytes: bytes) -> tuple[str | None, str | None]:
    ext = os.path.splitext(filename.lower())[1]
    if ext not in SUPPORTED_TEXT_EXTS:
        return None, f"Unsupported file type '{ext or 'unknown'}'."

    if ext == ".pdf":
        # Lightweight pure-Python extraction for text/Flate streams in PDFs
        text_chunks: list[str] = []
        for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw_bytes, re.DOTALL):
            chunk = match.group(1)
            candidate = None
            try:
                candidate = zlib.decompress(chunk)
            except zlib.error:
                candidate = chunk

            # Pull readable text strings inside PDF text operators like (Hello) Tj
            literals = re.findall(rb"\(([^()\\]{1,500})\)", candidate)
            if literals:
                cleaned_parts = [
                    lit.decode("latin-1", errors="ignore").strip()
                    for lit in literals
                    if lit.strip()
                ]
                if cleaned_parts:
                    text_chunks.append(" ".join(cleaned_parts))

        extracted = "\n".join(text_chunks).strip()
        if not extracted:
            return (
                None,
                f"Could not extract readable text from '{filename}' (it may be scanned or image-based).",
            )
        return extracted, None

    try:
        return raw_bytes.decode("utf-8"), None
    except UnicodeDecodeError:
        return raw_bytes.decode("latin-1", errors="replace"), None


def add_session_documents(
    app_id: str,
    user_id: str,
    session_id: str,
    new_docs: list[dict],
) -> list[dict]:
    """
    new_docs items: {"filename": str, "content": str}
    Stores up to MAX_TOTAL_DOC_CHARS across attached docs in the session.
    """
    store = _read_user_store(app_id, user_id)
    safe_sid = _safe_id(session_id)

    entry = store.setdefault("sessions", {}).get(safe_sid)
    if not isinstance(entry, dict):
        first_name = new_docs[0]["filename"] if new_docs else "Document"
        entry = {
            "session_id": safe_sid,
            "title": _make_title(f"Docs: {first_name}"),
            "updated_at": _now_iso(),
            "messages": [],
        }

    existing_docs = entry.get("documents")
    docs: list[dict] = existing_docs if isinstance(existing_docs, list) else []

    # Backward compatibility if single "document" existed
    if not docs and isinstance(entry.get("document"), dict):
        docs.append(entry["document"])

    for item in new_docs:
        fname = item["filename"]
        content = item["content"]
        # Replace if same filename re-uploaded
        docs = [d for d in docs if d.get("filename") != fname]
        docs.append({
            "filename": fname,
            "content": content,
            "uploaded_at": _now_iso(),
        })

    # Enforce total character budget across attached docs
    used_chars = 0
    trimmed_docs: list[dict] = []
    for d in docs:
        remaining = MAX_TOTAL_DOC_CHARS - used_chars
        if remaining <= 0:
            break
        raw_c = d.get("content", "")
        sliced = raw_c[:remaining]
        used_chars += len(sliced)
        trimmed_docs.append({
            "filename": d.get("filename", "document"),
            "content": sliced,
            "truncated": len(raw_c) > len(sliced),
            "char_count": len(sliced),
            "uploaded_at": d.get("uploaded_at") or _now_iso(),
        })

    entry["documents"] = trimmed_docs
    entry.pop("document", None)
    entry["updated_at"] = _now_iso()
    store["sessions"][safe_sid] = entry
    _write_user_store(app_id, user_id, store)

    return [
        {
            "filename": d["filename"],
            "truncated": d["truncated"],
            "char_count": d["char_count"],
        }
        for d in trimmed_docs
    ]


def get_session_documents(
    app_id: str, user_id: str, session_id: str = "default"
) -> list[dict]:
    store = _read_user_store(app_id, user_id)
    entry = store.get("sessions", {}).get(_safe_id(session_id))
    if not isinstance(entry, dict):
        return []
    if isinstance(entry.get("documents"), list):
        return entry["documents"]
    if isinstance(entry.get("document"), dict):
        return [entry["document"]]
    return []

AI_MODES = {
    "chat": "Respond naturally and helpfully.",
    "summarize": (
        "Provide a clear, well-structured summary highlighting the main ideas, "
        "purpose, and conclusions. Keep it easy to scan."
    ),
    "key_points": (
        "Extract the most important key points and facts as a clean, concise "
        "bulleted list."
    ),
    "action_items": (
        "Extract clear, actionable tasks, decisions, or next steps. If the user "
        "asks to create tasks and an action is available, also include it in 'actions'."
    ),
    "explain": (
        "Explain the topic or attached document simply, clearly, and in plain "
        "language without unnecessary jargon."
    ),
}

# Enforces {"reply": "...", "actions": [{"action": "...", "params_json": "{...}"}]}
AI_OUTPUT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "reply": {
            "type": "STRING",
            "description": "Natural conversational response shown to the user.",
        },
        "actions": {
            "type": "ARRAY",
            "description": (
                "App actions to trigger based on the user's request. "
                "Return an empty list [] when no action is requested."
            ),
            "items": {
                "type": "OBJECT",
                "properties": {
                    "action": {
                        "type": "STRING",
                        "description": "Exact action name from available_actions.",
                    },
                    "params_json": {
                        "type": "STRING",
                        "description": (
                            "JSON-encoded string of parameters for this action, "
                            "for example '{\"title\": \"Finish WQL parser\"}'."
                        ),
                    },
                },
                "required": ["action", "params_json"],
            },
        },
    },
    "required": ["reply", "actions"],
}


# --- 1. Resilient HTTP Session ---

def _build_http_session() -> requests.Session:
    retry_policy = Retry(
        total=1,
        connect=1,
        read=0,
        backoff_factor=0.3,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET", "POST"],
    )
    adapter = HTTPAdapter(max_retries=retry_policy)
    session = requests.Session()
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session

HTTP = _build_http_session()


# --- 2. Strict User- & App-Isolated Memory Storage ---

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_title(prompt: str) -> str:
    cleaned = " ".join(prompt.strip().split())
    if len(cleaned) <= 36:
        return cleaned or "New Chat"
    return cleaned[:33].rstrip() + "..."


def _safe_id(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "_", value.strip())
    if not cleaned:
        raise ValueError("Invalid empty identifier.")
    return cleaned[:100]


def _user_memory_path(app_id: str, user_id: str) -> str:
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    return os.path.join(MEMORY_DIR,   f"{_safe_id(app_id)}__{_safe_id(user_id)}.json")

def _read_user_store(app_id: str, user_id: str) -> dict:
    path = _user_memory_path(app_id, user_id)
    default_store = {"app_id": app_id, "user_id": user_id, "sessions": {}, "notebooks": {}}
    if not os.path.exists(path):
        return default_store
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            if not isinstance(data.get("sessions"), dict):
                data["sessions"] = {}
            if not isinstance(data.get("notebooks"), dict):
                data["notebooks"] = {}
            return data
    except (json.JSONDecodeError, OSError):
        pass
    return default_store

def _write_user_store(app_id: str, user_id: str, store: dict) -> None:
    path = _user_memory_path(app_id, user_id)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(store, f, indent=2, ensure_ascii=False)


def load_user_session(app_id: str, user_id: str, session_id: str = "default") -> list[dict]:
    store = _read_user_store(app_id, user_id)
    entry = store.get("sessions", {}).get(_safe_id(session_id))
    if isinstance(entry, list):
        return entry
    if isinstance(entry, dict) and isinstance(entry.get("messages"), list):
        return entry["messages"]
    return []

def save_user_session(
    app_id: str,
    user_id: str,
    history: list[dict],
    session_id: str = "default",
    title_seed: str | None = None,
) -> None:
    store = _read_user_store(app_id, user_id)
    safe_sid = _safe_id(session_id)
    existing = store.setdefault("sessions", {}).get(safe_sid)

    existing_title = existing.get("title") if isinstance(existing, dict) else None
    existing_docs = existing.get("documents") if isinstance(existing, dict) else None
    existing_doc = existing.get("document") if isinstance(existing, dict) else None
    existing_nb = existing.get("notebook") if isinstance(existing, dict) else None

    title = existing_title or _make_title(
        title_seed or (history[0]["content"] if history else "New Chat")
    )

    session_obj = {
        "session_id": safe_sid,
        "title": title,
        "updated_at": _now_iso(),
        "messages": history,
    }
    if isinstance(existing_docs, list):
        session_obj["documents"] = existing_docs
    elif isinstance(existing_doc, dict):
        session_obj["document"] = existing_doc
    if isinstance(existing_nb, str) and existing_nb.strip():
        session_obj["notebook"] = existing_nb.strip()

    store["sessions"][safe_sid] = session_obj
    _write_user_store(app_id, user_id, store)

def list_user_sessions(app_id: str, user_id: str) -> list[dict]:
    store = _read_user_store(app_id, user_id)
    items = []
    for sid, entry in store.get("sessions", {}).items():
        if isinstance(entry, dict):
            msgs = entry.get("messages", [])
            items.append({
                "session_id": entry.get("session_id", sid),
                "title": entry.get("title") or "New Chat",
                "updated_at": entry.get("updated_at") or "",
                "message_count": len(msgs) if isinstance(msgs, list) else 0,
            })
        elif isinstance(entry, list):
            items.append({
                "session_id": sid,
                "title": "Chat",
                "updated_at": "",
                "message_count": len(entry),
            })

    items.sort(key=lambda x: x["updated_at"], reverse=True)
    return items


def delete_user_session(app_id: str, user_id: str, session_id: str) -> bool:
    store = _read_user_store(app_id, user_id)
    safe_sid = _safe_id(session_id)
    if safe_sid in store.get("sessions", {}):
        del store["sessions"][safe_sid]
        _write_user_store(app_id, user_id, store)
        return True
    return False


def set_session_document(
    app_id: str,
    user_id: str,
    session_id: str,
    filename: str,
    content: str,
) -> dict:
    store = _read_user_store(app_id, user_id)
    safe_sid = _safe_id(session_id)
    trimmed = content[:MAX_DOC_CHARS]
    truncated = len(content) > MAX_DOC_CHARS

    entry = store.setdefault("sessions", {}).get(safe_sid)
    if not isinstance(entry, dict):
        entry = {
            "session_id": safe_sid,
            "title": _make_title(f"Doc: {filename}"),
            "updated_at": _now_iso(),
            "messages": [],
        }

    entry["document"] = {
        "filename": filename,
        "content": trimmed,
        "truncated": truncated,
        "char_count": len(trimmed),
        "uploaded_at": _now_iso(),
    }
    entry["updated_at"] = _now_iso()
    store["sessions"][safe_sid] = entry
    _write_user_store(app_id, user_id, store)

    return {
        "filename": filename,
        "truncated": truncated,
        "char_count": len(trimmed),
    }


def get_session_document(
    app_id: str, user_id: str, session_id: str = "default"
) -> dict | None:
    store = _read_user_store(app_id, user_id)
    entry = store.get("sessions", {}).get(_safe_id(session_id))
    if isinstance(entry, dict) and isinstance(entry.get("document"), dict):
        return entry["document"]
    return None


# --- 3. Universal Role + Mode + Document + Actions Prompt Builder ---

def _build_effective_role(
    system_role: str,
    available_actions: list[dict] | None,
    mode: str = "chat",
    attached_docs: list[dict] | None = None,
    notebooks_context: str = "",
    memory_context: str = "",
    workspace_context_str: str = "",
    url_context: str = "",
) -> str:
    base = (system_role or "You are a helpful universal AI assistant.").strip()
    mode_key = (mode or "chat").strip().lower()
    mode_instruction = AI_MODES.get(mode_key, AI_MODES["chat"])

    parts: list[str] = [
        base,
        f"Active Mode ({mode_key}): {mode_instruction}",
        "Keep 'reply' clear, direct, and concise by default unless the user asks for a deep dive or long breakdown.",
    ]

    if attached_docs:
        doc_blocks = []
        for doc in attached_docs:
            if doc and doc.get("content"):
                doc_name = doc.get("filename", "uploaded_document")
                doc_body = doc["content"]
                doc_blocks.append(
                    f"Document: '{doc_name}'\n--- BEGIN ---\n{doc_body}\n--- END ---"
                )
        if doc_blocks:
            parts.append("Attached Documents:\n\n" + "\n\n".join(doc_blocks))

    if notebooks_context:
        parts.append(notebooks_context)

    if memory_context:
        parts.append(memory_context)

    if workspace_context_str:
        parts.append(workspace_context_str)

    if url_context:
        parts.append(url_context)

    if not available_actions:
        parts.append(
            "No external app actions are available for this request. "
            "Always set 'actions' to []."
        )
    else:
        actions_spec = json.dumps(available_actions, indent=2)
        parts.append(
            "You are connected to an external app. Only use actions listed below "
            "when the user clearly asks to perform one of them. If no action fits, "
            "set 'actions' to [] and still write a helpful 'reply'.\n"
            f"Available actions:\n{actions_spec}"
        )

    parts.append(
        "Project Targeting & Creation Rules:\n"
        "- When creating a task or note for an existing project, match the project mentioned "
        "by the user in 'Wolf Workspace Data' and include its exact 'id' as 'projectId' "
        "and its name as 'projectName' in params_json. Do NOT default to the first project "
        "unless the user asks for it or no other project is specified/active.\n"
        "- If the user asks to create a new project, emit a 'create_project' action with "
        "'name' (and optional 'description') in params_json.\n"
        "- If the user asks to create a new project AND add a task or note to it in the same "
        "request, emit 'create_project' first, then 'create_task' / 'create_note' with "
        "'projectName' set to that new project's name."
    )

    return "\n\n".join(parts)

#EXTERNAL URLs FEATURES
class _TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self._chunks: list[str] = []
        self._skip = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() in ("script", "style", "noscript"):
            self._skip = True

    def handle_endtag(self, tag):
        if tag.lower() in ("script", "style", "noscript"):
            self._skip = False

    def handle_data(self, data):
        if not self._skip:
            cleaned = " ".join(data.split())
            if cleaned:
                self._chunks.append(cleaned)

    def text(self) -> str:
        return "\n".join(self._chunks)


def extract_urls_from_text(text: str, limit: int = 25) -> list[str]:
    if not text:
        return []
    found = URL_REGEX.findall(text)
    seen: set[str] = set()
    urls: list[str] = []
    for raw in found:
        clean = raw.rstrip(".,;:!?")
        if clean and clean not in seen:
            seen.add(clean)
            urls.append(clean)
            if len(urls) >= limit:
                break
    return urls


def _is_safe_public_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        host = parsed.hostname.lower()
        if host in ("localhost", "127.0.0.1", "::1"):
            return False
        infos = socket.getaddrinfo(host, None)
        for info in infos:
            addr = ipaddress.ip_address(info[4][0])
            if addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved:
                return False
        return True
    except Exception:
        return False


def fetch_external_url_text(url: str, max_chars: int = 12000) -> dict:
    clean_url = (url or "").strip()
    if not _is_safe_public_url(clean_url):
        return {
            "ok": False,
            "url": clean_url,
            "error": "URL scheme or host is not allowed.",
            "text": "",
        }
    try:
        res = HTTP.get(
            clean_url,
            headers={"User-Agent": "WolfAI-Fetcher/1.0"},
            timeout=(6, 15),
        )
        res.raise_for_status()
        content_type = (res.headers.get("Content-Type") or "").lower()
        raw_body = res.text or ""
        if "html" in content_type or "<html" in raw_body[:400].lower():
            parser = _TextExtractor()
            parser.feed(raw_body)
            extracted = parser.text()
        else:
            extracted = raw_body
        return {
            "ok": True,
            "url": clean_url,
            "text": extracted[:max_chars],
            "found_urls": extract_urls_from_text(raw_body),
        }
    except Exception as exc:
        return {
            "ok": False,
            "url": clean_url,
            "error": str(exc),
            "text": "",
        }


def _build_url_context(prompt: str, attached_docs: list[dict] | None = None) -> str:
    doc_url_blocks: list[str] = []
    all_doc_urls: list[str] = []

    for doc in attached_docs or []:
        if not isinstance(doc, dict):
            continue
        fname = str(doc.get("filename") or "document").strip()
        content = str(doc.get("content") or "")
        found_in_doc = extract_urls_from_text(content, limit=20)
        if found_in_doc:
            all_doc_urls.extend(found_in_doc)
            doc_url_blocks.append(
                f"- {fname}: " + ", ".join(found_in_doc)
            )

    prompt_urls = extract_urls_from_text(prompt or "", limit=5)

    # Fetch URLs mentioned directly in the user's prompt when they ask to open/read/check/fetch/pull them
    wants_fetch = bool(
        re.search(r"\b(open|read|fetch|pull|visit|check|summarize|inspect|browse)\b", prompt or "", re.I)
    )
    urls_to_fetch: list[str] = []
    for u in prompt_urls:
        if u not in urls_to_fetch:
            urls_to_fetch.append(u)

    if not urls_to_fetch and wants_fetch and all_doc_urls:
        # If user says "open the link in the doc" without repeating the URL, pull the first doc URL
        urls_to_fetch.append(all_doc_urls[0])

    fetched_blocks: list[str] = []
    for target_url in urls_to_fetch[:2]:
        fetched = fetch_external_url_text(target_url, max_chars=8000)
        if fetched.get("ok") and fetched.get("text"):
            fetched_blocks.append(
                f"Fetched URL: {target_url}\n--- PAGE CONTENT ---\n{fetched['text']}\n--- END PAGE CONTENT ---"
            )
        elif fetched.get("error"):
            fetched_blocks.append(
                f"Fetched URL: {target_url}\n[Could not fetch page: {fetched['error']}]"
            )

    sections: list[str] = []
    if doc_url_blocks:
        sections.append(
            "URLs Found in Attached Documents:\n"
            + "\n".join(doc_url_blocks)
            + "\n(When the user asks for links/URLs, include the exact URLs so they can click to open them.)"
        )
    if prompt_urls:
        sections.append("URLs in User Prompt:\n- " + "\n- ".join(prompt_urls))
    if fetched_blocks:
        sections.append("\n\n".join(fetched_blocks))

    return "\n\n".join(sections)


def _decode_actions(raw_actions: object, allowed_names: set[str] | None) -> list[dict]:
    if not isinstance(raw_actions, list):
        return []

    decoded: list[dict] = []
    for item in raw_actions:
        if not isinstance(item, dict):
            continue
        action_name = str(item.get("action", "")).strip()
        if not action_name:
            continue
        if allowed_names is not None and action_name not in allowed_names:
            continue

        raw_params = item.get("params_json", "{}")
        if isinstance(raw_params, dict):
            params = raw_params
        elif isinstance(raw_params, str):
            try:
                parsed_params = json.loads(raw_params)
                params = parsed_params if isinstance(parsed_params, dict) else {}
            except json.JSONDecodeError:
                params = {}
        else:
            params = {}

        decoded.append({"action": action_name, "params": params})

    return decoded


# --- 4. Gemini Call with Structured JSON Schema ---

def _call_gemini(
    messages: list[dict], effective_role: str, user_id: str = ""
) -> tuple[dict | None, str | None]:
    if not GEMINI_API_KEY:
        return None, "AUTH_CONFIG_ERROR"

    clean_user = (user_id or "").strip().lower()
    if clean_user:
        allowed, _, _ = check_user_token_quota(clean_user)
        if not allowed:
            return None, "QUOTA_EXCEEDED"

    gemini_contents = [
        {
            "role": "model" if msg["role"] == "assistant" else "user",
            "parts": [{"text": msg["content"]}],
        }
        for msg in messages
    ]

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY,
    }
    payload = {
        "system_instruction": {"parts": [{"text": effective_role}]},
        "contents": gemini_contents,
        "generationConfig": {
            "maxOutputTokens": 600,
            "responseMimeType": "application/json",
            "responseJsonSchema": AI_OUTPUT_SCHEMA,
        },
    }

    last_error_code = "AI_UNAVAILABLE"
    for model in GEMINI_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        m_start = time.perf_counter()
        try:
            print(f"[WolfAI] Calling Gemini model: {model} ...")
            res = HTTP.post(url, headers=headers, json=payload, timeout=TIMEOUT)
            elapsed_ms = (time.perf_counter() - m_start) * 1000
            print(f"[WolfAI] {model} -> status={res.status_code} in {elapsed_ms:.0f}ms")

            if res.ok:
                resp_json = res.json()
                if clean_user:
                    record_user_gemini_usage(
                        clean_user,
                        model,
                        resp_json.get("usageMetadata"),
                    )

                candidates = resp_json.get("candidates") or []
                parts = (
                    ((candidates[0] or {}).get("content") or {}).get("parts") or []
                    if candidates
                    else []
                )
                raw_text = (parts[0] or {}).get("text", "") if parts else ""
                parsed = json.loads(raw_text)
                if isinstance(parsed, dict) and "reply" in parsed:
                    return parsed, None
                last_error_code = "INVALID_AI_FORMAT"
                continue

            if res.status_code in (429, 503):
                last_error_code = "AI_BUSY"
                continue
            if res.status_code in (401, 403):
                return None, "AUTH_CONFIG_ERROR"
            last_error_code = f"HTTP_{res.status_code}"
        except json.JSONDecodeError:
            last_error_code = "INVALID_AI_FORMAT"
        except requests.Timeout:
            last_error_code = "NETWORK_TIMEOUT"
        except requests.ConnectionError:
            last_error_code = "NETWORK_OFFLINE"
        except requests.RequestException:
            last_error_code = "NETWORK_ERROR"

    return None, last_error_code

# --- 5. Public Universal Entry Point ---

def ask_ai(
    app_id: str,
    user_id: str,
    prompt: str,
    session_id: str = "default",
    mode: str = "chat",
    system_role: str = "You are a helpful universal AI assistant.",
    available_actions: list[dict] | None = None,
    workspace_context: dict | None = None,
) -> dict:

    if not app_id or not user_id:
        return {
            "ok": False,
            "error_code": "MISSING_IDENTITY",
            "message": "Both app_id and user_id are required.",
        }

    clean_user = str(user_id).strip().lower()
    allowed, used_today, quota_limit = check_user_token_quota(clean_user)
    if not allowed:
        return {
            "ok": False,
            "error_code": "QUOTA_EXCEEDED",
            "message": (
                f"Daily AI token quota reached ({used_today:,} / {quota_limit:,} tokens). "
                "Please try again tomorrow."
            ),
            "used_today": used_today,
            "quota_limit": quota_limit,
        }

    t_start = time.perf_counter()
    print(f"[WolfAI] ask_ai start | user={user_id} session={session_id} mode={mode}")

    history = load_user_session(app_id, user_id, session_id)
    messages = history[-MAX_HISTORY:] + [{"role": "user", "content": prompt}]
    store = _read_user_store(app_id, user_id)
    attached_docs = get_session_documents(app_id, user_id, session_id)
    notebooks_ctx = _build_notebooks_context(store)
    memory_ctx = _build_prior_chat_memory(store, session_id)
    workspace_ctx_str = _build_workspace_context(workspace_context)
    url_ctx = _build_url_context(prompt, attached_docs=attached_docs)

    effective_role = _build_effective_role(
        system_role=system_role,
        available_actions=available_actions,
        mode=mode,
        attached_docs=attached_docs,
        notebooks_context=notebooks_ctx,
        memory_context=memory_ctx,
        workspace_context_str=workspace_ctx_str,
        url_context=url_ctx,
    )

    parsed, error_code = _call_gemini(messages, effective_role, user_id=clean_user)

    if error_code or not parsed:
        _, latest_used, latest_limit = check_user_token_quota(clean_user)
        friendly_messages = {
            "QUOTA_EXCEEDED": (
                f"Daily AI token quota reached ({latest_used:,} / {latest_limit:,} tokens). "
                "Please try again tomorrow."
            ),
            "NETWORK_OFFLINE": "No internet connection. Please check your network and retry.",
            "NETWORK_TIMEOUT": "The connection was too slow and timed out. Tap to retry.",
            "AI_BUSY": "The AI is temporarily busy. Please try again in a moment.",
            "AUTH_CONFIG_ERROR": "Server AI key configuration error.",
            "INVALID_AI_FORMAT": "AI returned an unreadable format. Please retry.",
        }
        result = {
            "ok": False,
            "error_code": error_code or "UNKNOWN_ERROR",
            "message": friendly_messages.get(
                error_code, "Something went wrong reaching the AI. Please retry."
            ),
        }
        if error_code == "QUOTA_EXCEEDED":
            result["used_today"] = latest_used
            result["quota_limit"] = latest_limit
        return result

    reply_text = str(parsed.get("reply", "")).strip()
    allowed_names = (
        {a["action"] for a in available_actions if isinstance(a, dict) and "action" in a}
        if available_actions
        else None
    )
    decoded_actions = _decode_actions(parsed.get("actions"), allowed_names)

    updated_history = history + [
        {"role": "user", "content": prompt},
        {"role": "assistant", "content": reply_text},
    ]
    save_user_session(app_id, user_id, updated_history, session_id, title_seed=prompt)
    total_ms = (time.perf_counter() - t_start) * 1000
    print(f"[WolfAI] ask_ai complete in {total_ms:.0f}ms | ok=True actions={len(decoded_actions)}")
    return {
        "ok": True,
        "app_id": app_id,
        "user_id": user_id,
        "session_id": session_id,
        "reply": reply_text,
        "actions": decoded_actions,
    }

    
MAX_WORKSPACE_CHARS = 2500


def _build_workspace_context(workspace_context: dict | None) -> str:
    if not isinstance(workspace_context, dict):
        return ""

    projects = workspace_context.get("projects")
    if not isinstance(projects, list):
        projects = []

    library_items = workspace_context.get("library")
    if not isinstance(library_items, list):
        library_items = []

    active_proj_id = str(
        workspace_context.get("active_project_id")
        or workspace_context.get("activeProjectId")
        or ""
    ).strip()

    blocks: list[str] = []
    used = 0

    if active_proj_id:
        header_active = f"Active Project ID: {active_proj_id}\n\n"
        blocks.append(header_active)
        used += len(header_active)

    for proj in projects:
        if not isinstance(proj, dict):
            continue
        proj_id = str(proj.get("id") or "").strip()
        name = str(proj.get("name") or "Untitled Project").strip()
        desc = str(proj.get("description") or "").strip()
        cat = str(proj.get("category") or "").strip()

        id_tag = f" (id: {proj_id})" if proj_id else ""
        active_tag = " [ACTIVE]" if proj_id and proj_id == active_proj_id else ""
        lines = [f"Project: {name}{id_tag}{active_tag}" + (f" [{cat}]" if cat else "")]
        if desc:
            lines.append(f"  Description: {desc[:250]}")

        tasks = proj.get("tasks") if isinstance(proj.get("tasks"), list) else []
        if tasks:
            task_strs = [
                f"{t.get('text', '')} ({t.get('status', 'todo')})"
                for t in tasks[:12]
                if isinstance(t, dict) and t.get("text")
            ]
            if task_strs:
                lines.append("  Tasks: " + "; ".join(task_strs))

        notes = proj.get("notes") if isinstance(proj.get("notes"), list) else []
        if notes:
            note_strs = [
                f"{n.get('title', 'Note')}: {str(n.get('content') or '')[:180].strip()}"
                for n in notes[:8]
                if isinstance(n, dict)
            ]
            if note_strs:
                lines.append("  Notes: " + " | ".join(note_strs))

        files = proj.get("files") if isinstance(proj.get("files"), list) else []
        if files:
            file_strs = []
            for f in files[:8]:
                if not isinstance(f, dict) or not f.get("name"):
                    continue
                preview = str(f.get("textPreview") or "").strip()[:300]
                if preview:
                    file_strs.append(f"{f['name']} [preview: {preview}]")
                else:
                    file_strs.append(f"{f['name']} ({f.get('type') or 'file'})")
            if file_strs:
                lines.append("  Uploaded Files: " + "; ".join(file_strs))

        block_text = "\n".join(lines)
        if used + len(block_text) > MAX_WORKSPACE_CHARS:
            break
        used += len(block_text)
        blocks.append(block_text)

    if library_items:
        lib_lines = ["Library Items:"]
        for item in library_items[:15]:
            if not isinstance(item, dict):
                lib_lines.append(f"- {str(item)[:200]}")
                continue
            title = str(item.get("title") or item.get("name") or "Item").strip()
            summary = str(
                item.get("summary") or item.get("textPreview") or item.get("content") or ""
            ).strip()[:250]
            lib_lines.append(f"- {title}: {summary}" if summary else f"- {title}")

        lib_text = "\n".join(lib_lines)
        if used + len(lib_text) <= MAX_WORKSPACE_CHARS:
            used += len(lib_text)
            blocks.append(lib_text)

    if not blocks:
        return ""
    return "Wolf Workspace Data (Projects, Tasks, Notes, Files & Library):\n" + "\n\n".join(blocks)


#NOTEBOOK AND CHAT MEMORY ACCESS
MAX_MEMORY_TURNS = 10
MAX_NOTEBOOK_CHARS = 2000


def _normalize_notebooks(store: dict) -> dict:
    if not isinstance(store, dict):
        return {}

    raw_nb = store.get("notebooks")
    if isinstance(raw_nb, dict):
        notebooks: dict[str, dict] = raw_nb
    else:
        notebooks = {}
        store["notebooks"] = notebooks

    # Clean up any non-dict buckets if present
    for nb_name in list(notebooks.keys()):
        if not isinstance(notebooks[nb_name], dict):
            notebooks[nb_name] = {
                "name": str(nb_name),
                "updated_at": _now_iso(),
                "items": [],
                "docs": [],
            }
        else:
            notebooks[nb_name].setdefault("name", str(nb_name))
            notebooks[nb_name].setdefault("updated_at", _now_iso())
            if not isinstance(notebooks[nb_name].get("items"), list):
                notebooks[nb_name]["items"] = []
            if not isinstance(notebooks[nb_name].get("docs"), list):
                notebooks[nb_name]["docs"] = []

    # Also ensure any notebook names referenced on sessions exist
    sessions = store.get("sessions")
    if isinstance(sessions, dict):
        for sid, entry in sessions.items():
            if not isinstance(entry, dict):
                continue
            nb_name = str(entry.get("notebook") or "").strip()
            if nb_name:
                bucket = notebooks.setdefault(
                    nb_name,
                    {
                        "name": nb_name,
                        "updated_at": _now_iso(),
                        "items": [],
                        "docs": [],
                    },
                )
                items = bucket.setdefault("items", [])
                if not isinstance(items, list):
                    items = []
                    bucket["items"] = items

                ref_id = f"chat:{sid}"
                if not any(isinstance(it, dict) and it.get("ref_id") == ref_id for it in items):
                    msgs = entry.get("messages")
                    msg_count = len(msgs) if isinstance(msgs, list) else 0
                    items.append({
                        "id": f"item_{sid}",
                        "ref_id": ref_id,
                        "title": entry.get("title") or sid,
                        "content": f"Linked chat session ({sid}) with {msg_count} messages.",
                        "created_at": _now_iso(),
                    })

    return notebooks


def get_user_notebooks(app_id: str, user_id: str) -> list[dict]:
    store = _read_user_store(app_id, user_id)
    nb_map = _normalize_notebooks(store)
    result = []

    for name, data in nb_map.items():
        if not isinstance(data, dict):
            continue
        items = data.get("items") if isinstance(data.get("items"), list) else []
        docs = data.get("docs") if isinstance(data.get("docs"), list) else []
        result.append({
            "name": data.get("name") or name,
            "updated_at": data.get("updated_at") or _now_iso(),
            "items": items,
            "docs": docs,
        })

    result.sort(key=lambda x: x["updated_at"], reverse=True)
    return result

def add_notebook_entry(
    app_id: str,
    user_id: str,
    notebook_name: str,
    title: str,
    content: str,
    doc: dict | None = None,
) -> list[dict]:
    clean_nb = (notebook_name or "").strip()
    if not clean_nb:
        raise ValueError("Notebook name is required.")

    clean_title = (title or "Note").strip()
    clean_content = (content or "").strip()

    store = _read_user_store(app_id, user_id)
    nb_map = _normalize_notebooks(store)
    bucket = nb_map.setdefault(
        clean_nb,
        {"name": clean_nb, "updated_at": _now_iso(), "items": [], "docs": []},
    )
    if not isinstance(bucket.get("items"), list):
        bucket["items"] = []
    if not isinstance(bucket.get("docs"), list):
        bucket["docs"] = []

    if clean_content or (title and title.strip()):
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        bucket["items"].insert(0, {
            "id": f"note_{now_ms}",
            "title": clean_title or "Note",
            "content": clean_content,
            "created_at": _now_iso(),
        })

    if isinstance(doc, dict) and str(doc.get("name") or "").strip():
        docs_list = bucket["docs"]
        doc_id = str(
            doc.get("id")
            or f"nbdoc_{int(datetime.now(timezone.utc).timestamp() * 1000)}"
        )
        docs_list.insert(0, {
            "id": doc_id,
            "name": str(doc.get("name")).strip(),
            "type": str(doc.get("type") or "application/octet-stream"),
            "size": int(doc.get("size") or 0),
            "textPreview": str(doc.get("textPreview") or "")[:25000],
            "uploadedAt": str(doc.get("uploadedAt") or _now_iso()),
        })

    bucket["updated_at"] = _now_iso()
    store["notebooks"] = nb_map
    _write_user_store(app_id, user_id, store)
    return get_user_notebooks(app_id, user_id)

def _build_prior_chat_memory(store: dict, current_session_id: str) -> str:
    """Pulls recent context from prior chats/messages so Wolf AI remembers the user."""
    sessions = store.get("sessions") or {}
    safe_cur = _safe_id(current_session_id)
    memory_lines: list[str] = []

    # Recent messages in current session (excluding the newest message just appended)
    cur_entry = sessions.get(safe_cur)
    if isinstance(cur_entry, dict):
        cur_msgs = cur_entry.get("messages") or []
        for m in cur_msgs[-(MAX_MEMORY_TURNS + 1):-1]:
            role = "User" if m.get("role") == "user" else "Wolf AI"
            txt = str(m.get("content") or "").strip()[:400]
            if txt:
                memory_lines.append(f"[Current Chat · {role}] {txt}")

    # Brief snippets from other recent sessions for cross-chat continuity
    other_sessions = [
        s for sid, s in sessions.items()
        if sid != safe_cur and isinstance(s, dict) and (s.get("messages") or [])
    ]
    other_sessions.sort(key=lambda s: str(s.get("updated_at") or ""), reverse=True)

    for s in other_sessions[:4]:
        stitle = s.get("title") or s.get("session_id") or "Past Chat"
        msgs = s.get("messages") or []
        last_user = next(
            (str(m.get("content") or "").strip()[:240] for m in reversed(msgs) if m.get("role") == "user"),
            "",
        )
        if last_user:
            memory_lines.append(f"[Past Chat '{stitle}'] User asked: {last_user}")

    if not memory_lines:
        return ""
    return "User Conversation Memory:\n" + "\n".join(memory_lines[-12:])


def _build_notebooks_context(store: dict) -> str:
    nb_map = _normalize_notebooks(store)
    if not nb_map:
        return ""

    blocks: list[str] = []
    total_chars = 0

    for nb_name, data in nb_map.items():
        if not isinstance(data, dict):
            continue
        lines: list[str] = []

        items = data.get("items") if isinstance(data.get("items"), list) else []
        for it in items[:15]:
            if not isinstance(it, dict):
                continue
            it_title = str(it.get("title") or "Entry").strip()
            it_body = str(it.get("content") or "").strip()
            line = f"- [Note] {it_title}: {it_body}" if it_body else f"- [Note] {it_title}"
            if total_chars + len(line) > MAX_NOTEBOOK_CHARS:
                break
            total_chars += len(line)
            lines.append(line)

        docs = data.get("docs") if isinstance(data.get("docs"), list) else []
        for doc in docs[:10]:
            if not isinstance(doc, dict):
                continue
            doc_name = str(doc.get("name") or "Document").strip()
            preview = str(doc.get("textPreview") or "").strip()[:500]
            line = (
                f"- [Doc] {doc_name}: {preview}"
                if preview
                else f"- [Doc] {doc_name} ({doc.get('type') or 'file'})"
            )
            if total_chars + len(line) > MAX_NOTEBOOK_CHARS:
                break
            total_chars += len(line)
            lines.append(line)

        blocks.append(f"Notebook '{nb_name}':\n" + ("\n".join(lines) if lines else "(empty)"))

    return "Wolf Workspace Notebooks:\n" + "\n\n".join(blocks)

def update_notebook_entry(
    app_id: str,
    user_id: str,
    notebook_name: str,
    item_id: str,
    title: str,
    content: str,
) -> list[dict]:
    clean_nb = (notebook_name or "").strip()
    store = _read_user_store(app_id, user_id)
    nb_map = _normalize_notebooks(store)
    bucket = nb_map.get(clean_nb)
    if not isinstance(bucket, dict):
        raise ValueError("Notebook not found.")

    items = bucket.get("items") if isinstance(bucket.get("items"), list) else []
    updated = False
    for it in items:
        if str(it.get("id")) == str(item_id):
            it["title"] = (title or "Note").strip()
            it["content"] = (content or "").strip()
            it["updated_at"] = _now_iso()
            updated = True
            break

    if not updated:
        raise ValueError("Notebook item not found.")

    bucket["updated_at"] = _now_iso()
    store["notebooks"] = nb_map
    _write_user_store(app_id, user_id, store)
    return get_user_notebooks(app_id, user_id)

def delete_notebook_entry(
    app_id: str,
    user_id: str,
    notebook_name: str,
    item_id: str | None = None,
    doc_id: str | None = None,
    delete_collection: bool = False,
) -> list[dict]:
    clean_nb = (notebook_name or "").strip()
    if not clean_nb:
        raise ValueError("Notebook name is required.")

    store = _read_user_store(app_id, user_id)
    nb_map = _normalize_notebooks(store)

    if delete_collection:
        if clean_nb in nb_map:
            nb_map.pop(clean_nb, None)
            store["notebooks"] = nb_map
            _write_user_store(app_id, user_id, store)
        return get_user_notebooks(app_id, user_id)

    bucket = nb_map.get(clean_nb)
    if not isinstance(bucket, dict):
        raise ValueError("Notebook not found.")

    clean_doc_id = (doc_id or "").strip()
    if clean_doc_id:
        docs = bucket.get("docs") if isinstance(bucket.get("docs"), list) else []
        new_docs = [
            d for d in docs
            if not (isinstance(d, dict) and str(d.get("id")) == clean_doc_id)
        ]
        if len(new_docs) == len(docs):
            raise ValueError("Notebook document not found.")
        bucket["docs"] = new_docs
        bucket["updated_at"] = _now_iso()
        store["notebooks"] = nb_map
        _write_user_store(app_id, user_id, store)
        return get_user_notebooks(app_id, user_id)

    clean_item_id = (item_id or "").strip()
    if not clean_item_id:
        raise ValueError("item_id or doc_id is required.")

    items = bucket.get("items") if isinstance(bucket.get("items"), list) else []
    new_items = [
        it for it in items
        if not (isinstance(it, dict) and str(it.get("id")) == clean_item_id)
    ]
    if len(new_items) == len(items):
        raise ValueError("Notebook item not found.")

    bucket["items"] = new_items
    bucket["updated_at"] = _now_iso()
    store["notebooks"] = nb_map
    _write_user_store(app_id, user_id, store)
    return get_user_notebooks(app_id, user_id)


#FILES SAVES AND HANDLER
class LibraryFileRecord(BaseModel):
    id: str
    name: str
    type: str = "application/octet-stream"
    size: int = 0
    isImage: bool = False
    uploadedAt: str
    sessionId: str = ""
    sessionTitle: str = ""


class LibraryBatchPayload(BaseModel):
    user_id: str = "default"
    items: list[LibraryFileRecord]


def _library_user_path(user_id: str) -> Path:
    safe_user = "".join(
        ch if ch.isalnum() or ch in ("_", "-", "@", ".") else "_"
        for ch in (user_id or "default")
    )
    return LIBRARY_STORAGE_DIR / f"{safe_user}.json"


def _load_library_records(user_id: str) -> list[dict]:
    path = _library_user_path(user_id)
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, list) else []
    except Exception:
        return []


def _save_library_records_atomic(user_id: str, items: list[dict]) -> None:
    path = _library_user_path(user_id)
    tmp_path = path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(items, indent=2), encoding="utf-8")
    os.replace(tmp_path, path)


@library_router.get("")
def list_library_files(user_id: str = Query("default")):
    return {
        "ok": True,
        "storage_path": str(_library_user_path(user_id)),
        "items": _load_library_records(user_id),
    }


@library_router.post("/upsert")
def upsert_library_file(item: LibraryFileRecord, user_id: str = Query("default")):
    payload = item.model_dump()
    existing = _load_library_records(user_id)
    updated = [row for row in existing if row.get("id") != payload["id"]]
    updated.insert(0, payload)
    _save_library_records_atomic(user_id, updated)
    return {"ok": True, "item": payload, "items": updated}


@library_router.put("/sync")
def sync_library_files(payload: LibraryBatchPayload):
    clean_items = [row.model_dump() for row in payload.items]
    _save_library_records_atomic(payload.user_id, clean_items)
    return {"ok": True, "items": clean_items}


@library_router.delete("/{item_id}")
def delete_library_file(item_id: str, user_id: str = Query("default")):
    existing = _load_library_records(user_id)
    remaining = [row for row in existing if row.get("id") != item_id]
    if len(remaining) == len(existing):
        raise HTTPException(status_code=404, detail="Library file not found")
    _save_library_records_atomic(user_id, remaining)
    return {"ok": True, "deleted_id": item_id, "items": remaining}

# ==========================================
# WOLF WORKSPACE TRACKER ROUTER
# ==========================================

tracker_router = APIRouter(prefix="/api/tracker", tags=["wolf-tracker"])

WORKSPACE_DIR = os.getenv(
    "WOLF_WORKSPACE_DIR",
    str(Path(__file__).resolve().parent / "data"),
)
TRACKER_FILE = os.path.join(WORKSPACE_DIR, "tracker_state.json")
_tracker_lock = RLock()


class TrackerSignupPayload(BaseModel):
    user_id: str
    name: str
    email: str


class TrackerLoginPayload(BaseModel):
    user_id: str
    name: Optional[str] = None
    email: Optional[str] = None


class TrackerHeartbeatPayload(BaseModel):
    user_id: str
    session_id: Optional[str] = None
    event_label: Optional[str] = None
    projects: int = 0
    tasks: int = 0
    completedTasks: int = 0
    notebooks: int = 0
    library: int = 0
    chats: int = 0
    progress: int = 0


class TrackerModeratePayload(BaseModel):
    user_id: str
    action: str  # "logout" | "suspend" | "reinstate" | "set_quotas"
    reason: Optional[str] = ""
    max_chats: Optional[int] = None
    max_library: Optional[int] = None


class TrackerAnnouncementPayload(BaseModel):
    message: str = ""
    level: Literal["info", "warning", "critical"] = "info"
    active: bool = True


class EmailRecipient(BaseModel):
    email: str
    name: str = ""


class TrackerEmailRequest(BaseModel):
    mode: str = "all"
    recipients: List[EmailRecipient]
    subject: str
    body: str


def require_admin(x_admin_key: str | None = Header(default=None, alias="X-Admin-Key")) -> None:
    expected_secret = os.getenv("ADMIN_SECRET", "").strip()
    if not expected_secret:
        raise HTTPException(
            status_code=500,
            detail="ADMIN_SECRET is not configured on the server.",
        )
    if not x_admin_key or not hmac.compare_digest(x_admin_key.strip(), expected_secret):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing admin credentials.",
        )


def _default_user_quotas() -> dict:
    return {
        "max_chats": None,
        "max_library": None,
    }


def _default_announcement() -> dict:
    return {
        "id": "",
        "message": "",
        "level": "info",
        "active": False,
        "updated_at": "",
    }


def _default_tracker_state() -> dict:
    return {
        "users": {},
        "events": [],
        "announcement": _default_announcement(),
    }


def load_tracker_state() -> dict:
    if not os.path.isfile(TRACKER_FILE):
        return _default_tracker_state()
    try:
        with open(TRACKER_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return _default_tracker_state()
    if not isinstance(data, dict):
        return _default_tracker_state()
    data.setdefault("users", {})
    data.setdefault("events", [])
    data.setdefault("announcement", _default_announcement())
    return data


def save_tracker_state(state: dict) -> None:
    os.makedirs(WORKSPACE_DIR, exist_ok=True)
    tmp_path = TRACKER_FILE + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=4)
    os.replace(tmp_path, TRACKER_FILE)


def _push_tracker_event(state: dict, text: str) -> None:
    state["events"].insert(0, {
        "text": text,
        "time": time.strftime("%H:%M:%S"),
    })
    state["events"] = state["events"][:25]


def _build_tracker_overview(state: dict) -> dict:
    users_list = list(state.get("users", {}).values())
    online_count = sum(1 for u in users_list if u.get("status") == "online")
    total_count = len(users_list)
    new_count = sum(1 for u in users_list if u.get("isNewToday"))
    avg_progress = (
        round(sum(u.get("progress", 0) for u in users_list) / total_count)
        if total_count
        else 0
    )

    return {
        "status": "success",
        "stats": {
            "online": online_count,
            "total": total_count,
            "newToday": new_count,
            "avgProgress": avg_progress,
        },
        "users": users_list,
        "events": state.get("events", []),
        "announcement": state.get("announcement") or _default_announcement(),
    }


@tracker_router.post("/signup")
def tracker_signup(payload: TrackerSignupPayload):
    with _tracker_lock:
        state = load_tracker_state()
        users = state["users"]
        existing = users.get(payload.user_id)
        quotas = (
            existing.get("quotas")
            if existing and isinstance(existing.get("quotas"), dict)
            else _default_user_quotas()
        )

        users[payload.user_id] = {
            "id": payload.user_id,
            "name": payload.name.strip() or payload.user_id,
            "email": payload.email.strip(),
            "status": "online",
            "isNewToday": True,
            "revoked": False,
            "session_id": secrets.token_urlsafe(10),
            "progress": existing.get("progress", 5) if existing else 5,
            "projects": existing.get("projects", 0) if existing else 0,
            "notebooks": existing.get("notebooks", 0) if existing else 0,
            "library": existing.get("library", 0) if existing else 0,
            "chats": existing.get("chats", 0) if existing else 0,
            "quotas": quotas,
            "lastSeen": "Joined just now",
        }

        _push_tracker_event(state, f"✨ New user {users[payload.user_id]['name']} signed up")
        save_tracker_state(state)

        return {
            "status": "success",
            "session_id": users[payload.user_id]["session_id"],
            "user": users[payload.user_id],
        }


@tracker_router.post("/login")
def tracker_login(payload: TrackerLoginPayload):
    with _tracker_lock:
        state = load_tracker_state()
        user = state["users"].get(payload.user_id)

        if not user:
            user = {
                "id": payload.user_id,
                "name": (payload.name or payload.user_id).strip(),
                "email": (payload.email or "").strip(),
                "status": "online",
                "isNewToday": False,
                "revoked": False,
                "session_id": secrets.token_urlsafe(10),
                "progress": 10,
                "projects": 0,
                "notebooks": 0,
                "library": 0,
                "chats": 0,
                "quotas": _default_user_quotas(),
                "lastSeen": "Active now",
            }
            state["users"][payload.user_id] = user
        else:
            if user.get("status") == "suspended":
                raise HTTPException(
                    status_code=403,
                    detail="Account is suspended by administrator.",
                )
            if payload.name:
                user["name"] = payload.name.strip()
            if payload.email:
                user["email"] = payload.email.strip()
            if not isinstance(user.get("quotas"), dict):
                user["quotas"] = _default_user_quotas()
            user["status"] = "online"
            user["revoked"] = False
            user["session_id"] = secrets.token_urlsafe(10)
            user["lastSeen"] = "Active now"

        _push_tracker_event(state, f"🟢 {user['name']} logged into Wolf Workspace")
        save_tracker_state(state)

        return {
            "status": "success",
            "session_id": user["session_id"],
            "quotas": user["quotas"],
            "user": user,
        }


@tracker_router.post("/heartbeat")
def tracker_heartbeat(payload: TrackerHeartbeatPayload):
    with _tracker_lock:
        state = load_tracker_state()
        user = state["users"].get(payload.user_id)

        if not user:
            return {
                "status": "ok",
                "allowed": True,
                "reason": None,
                "quotas": _default_user_quotas(),
            }

        quotas = (
            user.get("quotas")
            if isinstance(user.get("quotas"), dict)
            else _default_user_quotas()
        )
        user["quotas"] = quotas

        if user.get("status") == "suspended":
            return {
                "status": "blocked",
                "allowed": False,
                "reason": "suspended",
                "quotas": quotas,
            }

        if user.get("revoked"):
            user["status"] = "offline"
            save_tracker_state(state)
            return {
                "status": "revoked",
                "allowed": False,
                "reason": "revoked",
                "quotas": quotas,
            }

        if payload.session_id and user.get("session_id") and user.get("session_id") != payload.session_id:
            print(
                f"[TRACKER SESSION MISMATCH] user={payload.user_id} "
                f"payload_sid={payload.session_id} current_sid={user.get('session_id')}"
            )
            return {
                "status": "revoked",
                "allowed": False,
                "reason": "revoked",
                "quotas": quotas,
            }

        user["status"] = "online"
        user["projects"] = payload.projects
        user["tasks"] = payload.tasks
        user["completedTasks"] = payload.completedTasks
        user["notebooks"] = payload.notebooks
        user["library"] = max(int(user.get("library") or 0), int(payload.library or 0))
        user["chats"] = max(int(user.get("chats") or 0), int(payload.chats or 0))
        user["progress"] = payload.progress
        user["lastSeen"] = "Active now"

        save_tracker_state(state)
        return {
            "status": "ok",
            "allowed": True,
            "reason": None,
            "quotas": quotas,
        }


@tracker_router.get("/overview")
def tracker_overview():
    with _tracker_lock:
        state = load_tracker_state()
        return _build_tracker_overview(state)


@tracker_router.get("/stream")
async def tracker_stream():
    async def event_generator():
        last_signature = None
        while True:
            with _tracker_lock:
                state = load_tracker_state()
                payload = _build_tracker_overview(state)

            raw = json.dumps(payload, sort_keys=True)
            if raw != last_signature:
                last_signature = raw
                yield f"data: {json.dumps(payload)}\n\n"

            await asyncio.sleep(2)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )


@tracker_router.post("/moderate", dependencies=[Depends(require_admin)])
def tracker_moderate(payload: TrackerModeratePayload):
    with _tracker_lock:
        state = load_tracker_state()
        user = state["users"].get(payload.user_id)
        if not user:
            raise HTTPException(status_code=404, detail="User not found in tracker.")

        quotas = user.setdefault("quotas", _default_user_quotas())
        reason_suffix = (
            f" ({payload.reason.strip()})" if payload.reason and payload.reason.strip() else ""
        )

        if payload.action == "logout":
            user["status"] = "offline"
            user["revoked"] = True
            user["session_id"] = None
            user["lastSeen"] = "Logged out by admin"
            _push_tracker_event(state, f"🚪 Forced logout on {user['name']}{reason_suffix}")
        elif payload.action == "suspend":
            user["status"] = "suspended"
            user["revoked"] = True
            user["session_id"] = None
            user["lastSeen"] = "Suspended by admin"
            _push_tracker_event(state, f"⛔ Suspended {user['name']}{reason_suffix}")
        elif payload.action == "reinstate":
            user["status"] = "offline"
            user["revoked"] = False
            user["lastSeen"] = "Reinstated by admin"
            _push_tracker_event(state, f"✅ Reinstated {user['name']}")
        elif payload.action == "set_quotas":
            quotas["max_chats"] = (
                payload.max_chats if payload.max_chats and payload.max_chats > 0 else None
            )
            quotas["max_library"] = (
                payload.max_library if payload.max_library and payload.max_library > 0 else None
            )
            _push_tracker_event(
                state,
                f"📏 Updated quotas for {user['name']} "
                f"(AI chats: {quotas['max_chats'] or '∞'}, Library: {quotas['max_library'] or '∞'})"
                f"{reason_suffix}",
            )
        else:
            raise HTTPException(status_code=400, detail="Unsupported moderation action.")

        save_tracker_state(state)
        return {"status": "success", "user": user}


@tracker_router.post("/announcement", dependencies=[Depends(require_admin)])
def tracker_set_announcement(payload: TrackerAnnouncementPayload):
    with _tracker_lock:
        state = load_tracker_state()
        clean_msg = (payload.message or "").strip()

        if not payload.active or not clean_msg:
            state["announcement"] = _default_announcement()
            _push_tracker_event(state, "📢 Cleared active workspace announcement")
        else:
            state["announcement"] = {
                "id": secrets.token_urlsafe(6),
                "message": clean_msg,
                "level": payload.level,
                "active": True,
                "updated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            }
            _push_tracker_event(
                state, f"📢 Published [{payload.level.upper()}] announcement: {clean_msg}"
            )

        save_tracker_state(state)
        return {"status": "success", "announcement": state["announcement"]}


@tracker_router.post("/auth/verify", dependencies=[Depends(require_admin)])
def verify_tracker_admin():
    return {"ok": True, "authenticated": True}


@tracker_router.post("/email", dependencies=[Depends(require_admin)])
def send_tracker_email(payload: TrackerEmailRequest):
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_pass = os.getenv("SMTP_PASS", "")
    smtp_from = os.getenv("SMTP_FROM", smtp_user)

    if not smtp_user or not smtp_pass:
        raise HTTPException(
            status_code=500,
            detail="SMTP_USER and SMTP_PASS environment variables are not configured.",
        )

    sent = 0
    failed = 0
    errors = []

    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as server:
            server.starttls()
            server.login(smtp_user, smtp_pass)

            for recipient in payload.recipients:
                addr = recipient.email.strip()
                if "@" not in addr:
                    failed += 1
                    continue

                display_name = recipient.name.strip() or addr.split("@")[0]
                personalized_body = payload.body.replace("{{name}}", display_name)

                msg = EmailMessage()
                msg["Subject"] = payload.subject
                msg["From"] = smtp_from
                msg["To"] = addr
                msg.set_content(personalized_body)

                try:
                    server.send_message(msg)
                    sent += 1
                except Exception as exc:
                    failed += 1
                    errors.append(f"{addr}: {exc}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"SMTP connection failed: {exc}")

    return {"ok": True, "sent": sent, "failed": failed, "errors": errors}

#QUOTA CALCULTION FOR AI USAGE COST

# Per-1M-token rates (USD) — update as needed for your active model
MODEL_PRICING_PER_1M = {
    "gemini-3.8-flash": {"input": 0.75, "output": 3.75},
    "gemini-3.6-flash": {"input": 0.75, "output": 3.75},
    "gemini-3.1-flash-lite": {"input": 0.25, "output": 1.50},
    "gemini-4-hydrogen": {"input": 1.50, "output": 7.50},
    "gemini-4-neon": {"input": 3.00, "output": 15.00},
    "gemini-4-carbon": {"input": 4.00, "output": 20.00},
}
DEFAULT_DAILY_TOKEN_QUOTA = int(os.getenv("DAILY_TOKEN_QUOTA", "250000"))
ADMIN_ALERT_EMAIL = os.getenv("ADMIN_ALERT_EMAIL", os.getenv("SMTP_USER", "")).strip()


def _estimate_gemini_cost_usd(
    model_name: str, prompt_tokens: int, output_tokens: int
) -> float:
    key = (model_name or "").strip().lower()
    rates = MODEL_PRICING_PER_1M.get(key, {"input": 0.75, "output": 3.75})
    cost = (prompt_tokens * rates["input"] + output_tokens * rates["output"]) / 1_000_000.0
    return round(cost, 6)


def _today_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def check_user_token_quota(user_id: str) -> tuple[bool, int, int]:
    """Returns (allowed, used_today, quota_limit)."""
    if not user_id:
        return True, 0, DEFAULT_DAILY_TOKEN_QUOTA
    today = _today_utc_str()
    with _TRACKER_LOCK:
        state = load_tracker_state()
        user = state.get("users", {}).get(user_id, {})
        quota = int(user.get("daily_token_quota") or DEFAULT_DAILY_TOKEN_QUOTA)
        daily = user.get("daily_usage", {})
        if daily.get("date") != today:
            return True, 0, quota
        used = int(daily.get("tokens", 0))
        return used < quota, used, quota


def record_user_gemini_usage(
    user_id: str, model_name: str, usage_metadata: dict | None
) -> dict:
    """Extracts usageMetadata from Gemini response and updates user totals + daily bucket."""
    meta = usage_metadata or {}
    prompt_tokens = int(meta.get("promptTokenCount") or 0)
    candidates_tokens = int(meta.get("candidatesTokenCount") or 0)
    thoughts_tokens = int(meta.get("thoughtsTokenCount") or 0)
    billable_output = candidates_tokens + thoughts_tokens
    total_tokens = int(meta.get("totalTokenCount") or (prompt_tokens + billable_output))
    cost_usd = _estimate_gemini_cost_usd(model_name, prompt_tokens, billable_output)
    today = _today_utc_str()

    alert_payload = None
    with _TRACKER_LOCK:
        state = load_tracker_state()
        users = state.setdefault("users", {})
        user = users.setdefault(user_id, {"user_id": user_id})

        user["prompt_tokens"] = int(user.get("prompt_tokens", 0)) + prompt_tokens
        user["output_tokens"] = int(user.get("output_tokens", 0)) + billable_output
        user["total_tokens"] = int(user.get("total_tokens", 0)) + total_tokens
        user["estimated_cost_usd"] = round(
            float(user.get("estimated_cost_usd", 0.0)) + cost_usd, 6
        )

        daily = user.get("daily_usage")
        if not isinstance(daily, dict) or daily.get("date") != today:
            daily = {"date": today, "tokens": 0, "cost_usd": 0.0, "alert_sent": False}
        daily["tokens"] = int(daily.get("tokens", 0)) + total_tokens
        daily["cost_usd"] = round(float(daily.get("cost_usd", 0.0)) + cost_usd, 6)
        user["daily_usage"] = daily

        quota = int(user.get("daily_token_quota") or DEFAULT_DAILY_TOKEN_QUOTA)
        if not daily.get("alert_sent") and daily["tokens"] >= int(quota * 0.85):
            daily["alert_sent"] = True
            alert_payload = (user_id, daily["tokens"], quota, daily["cost_usd"])

        save_tracker_state(state)

    if alert_payload and ADMIN_ALERT_EMAIL:
        u_id, used_t, q_lim, day_cost = alert_payload
        try:
            _send_smtp_email(
                to_email=ADMIN_ALERT_EMAIL,
                subject=f"[Wolf Tracker Alert] High token usage: {u_id}",
                body=(
                    f"User {u_id} reached {used_t:,} / {q_lim:,} daily tokens "
                    f"(~${day_cost:.4f} today)."
                ),
            )
        except Exception:
            pass

    return {
        "prompt_tokens": prompt_tokens,
        "output_tokens": billable_output,
        "total_tokens": total_tokens,
        "cost_usd": cost_usd,
    }

class QuotaUpdatePayload(BaseModel):
    user_id: str
    daily_token_quota: int


_TRACKER_LOCK = threading.Lock()


@tracker_router.post("/admin/quota")
def set_user_quota(payload: QuotaUpdatePayload, _=Depends(require_admin)):
    with _TRACKER_LOCK:
        state = load_tracker_state()
        users_map = state.get("users", {})
        user = users_map.get(payload.user_id)
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        user["daily_token_quota"] = max(100, int(payload.daily_token_quota))
        save_tracker_state(state)
    return {
        "ok": True,
        "user_id": payload.user_id,
        "daily_token_quota": user["daily_token_quota"],
    }
