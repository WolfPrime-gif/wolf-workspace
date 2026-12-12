import os
import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from universal_ai import (
    library_router,
    tracker_router,
    add_notebook_entry,
    add_session_documents,
    ask_ai,
    delete_notebook_entry,
    delete_user_session,
    extract_document_text,
    get_user_notebooks,
    list_user_sessions,
    load_user_session,
    update_notebook_entry,
)


app = FastAPI(title="Universal Wolf AI API", version="0.3.0")

allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "")
allowed_origins = [
    origin.strip()
    for origin in allowed_origins_env.split(",")
    if origin.strip()
] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=allowed_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount library_router AFTER `app` is created
app.include_router(library_router)
app.include_router(tracker_router)


# Ensure ask_ai is imported from universal_ai


class ChatRequest(BaseModel):
    app_id: str = Field(..., min_length=1)
    user_id: str = Field(..., min_length=1)
    prompt: str = Field(..., min_length=1)
    session_id: str = "default"
    mode: str = "chat"
    system_role: str = "You are a helpful universal AI assistant."
    available_actions: list[dict] | None = None
    workspace_context: dict | None = None


@app.get("/health")
def health_check() -> dict:
    return {"status": "ok"}


@app.post("/api/chat")
def chat_endpoint(req: ChatRequest) -> dict:
    result = ask_ai(
        app_id=req.app_id,
        user_id=req.user_id,
        prompt=req.prompt,
        session_id=req.session_id,
        mode=req.mode,
        system_role=req.system_role,
        available_actions=req.available_actions,
        workspace_context=req.workspace_context,
    )

    if not result.get("ok"):
        error_code = result.get("error_code") or "AI_UNAVAILABLE"

        if error_code == "QUOTA_EXCEEDED":
            raise HTTPException(status_code=429, detail=result)

        status_map = {
            "MISSING_IDENTITY": 400,
            "AUTH_CONFIG_ERROR": 500,
            "AI_BUSY": 503,
            "AI_UNAVAILABLE": 503,
            "NETWORK_OFFLINE": 503,
            "NETWORK_TIMEOUT": 504,
            "NETWORK_ERROR": 502,
            "INVALID_AI_FORMAT": 502,
        }
        raise HTTPException(
            status_code=status_map.get(error_code, 502),
            detail=result,
        )

    return result

class NotebookEntryRequest(BaseModel):
    app_id: str = Field(..., min_length=1)
    user_id: str = Field(..., min_length=1)
    notebook: str = Field(..., min_length=1)
    title: str = ""
    content: str = ""
    doc: dict | None = None


@app.get("/api/notebooks")
def get_notebooks_endpoint(
    app_id: str = Query(..., min_length=1),
    user_id: str = Query(..., min_length=1),
) -> dict:
    return {"ok": True, "notebooks": get_user_notebooks(app_id, user_id)}


@app.post("/api/notebooks")
def add_notebook_entry_endpoint(req: NotebookEntryRequest) -> dict:
    try:
        notebooks = add_notebook_entry(
            app_id=req.app_id,
            user_id=req.user_id,
            notebook_name=req.notebook,
            title=req.title,
            content=req.content,
            doc=req.doc,
        )
        return {"ok": True, "notebooks": notebooks}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

class NotebookUpdateRequest(BaseModel):
    app_id: str = Field(..., min_length=1)
    user_id: str = Field(..., min_length=1)
    notebook: str = Field(..., min_length=1)
    item_id: str = Field(..., min_length=1)
    title: str = ""
    content: str = Field(..., min_length=1)


@app.put("/api/notebooks")
def update_notebook_entry_endpoint(req: NotebookUpdateRequest) -> dict:
    try:
        notebooks = update_notebook_entry(
            app_id=req.app_id,
            user_id=req.user_id,
            notebook_name=req.notebook,
            item_id=req.item_id,
            title=req.title,
            content=req.content,
        )
        return {"ok": True, "notebooks": notebooks}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/notebooks")
def delete_notebook_entry_endpoint(
    app_id: str = Query(..., min_length=1),
    user_id: str = Query(..., min_length=1),
    notebook: str = Query(..., min_length=1),
    item_id: str | None = Query(default=None),
    doc_id: str | None = Query(default=None),
    delete_collection: bool = Query(default=False),
) -> dict:
    clean_item_id = (item_id or "").strip() or None
    clean_doc_id = (doc_id or "").strip() or None

    if not delete_collection and not clean_item_id and not clean_doc_id:
        raise HTTPException(
            status_code=400,
            detail="Provide item_id, doc_id, or delete_collection=true.",
        )

    try:
        notebooks = delete_notebook_entry(
            app_id=app_id,
            user_id=user_id,
            notebook_name=notebook,
            item_id=clean_item_id,
            doc_id=clean_doc_id,
            delete_collection=delete_collection,
        )
        return {"ok": True, "notebooks": notebooks}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@app.post("/api/upload-doc")
async def upload_documents(
    app_id: str = Form(...),
    user_id: str = Form(...),
    session_id: str = Form("default"),
    files: list[UploadFile] = File(...),
) -> dict:
    if not files:
        return {
            "ok": False,
            "error_code": "NO_FILES",
            "message": "Please select at least one file.",
        }

    prepared_docs: list[dict] = []
    errors: list[str] = []
  
    for up_file in files:
        filename = up_file.filename or "document.txt"
        try:
            raw_bytes = await up_file.read()
            text_content, err = extract_document_text(filename, raw_bytes)
            if err or not text_content:
                errors.append(err or f"Could not extract text from '{filename}'.")
                continue
            prepared_docs.append({
                "filename": filename,
                "content": text_content,
            })
        except Exception as exc:
            errors.append(f"Could not process '{filename}': {exc}")
            continue
    if not prepared_docs:
        return {
            "ok": False,
            "error_code": "UPLOAD_FAILED",
            "message": " ".join(errors) or "Could not process uploaded files.",
        }

    saved_meta = add_session_documents(app_id, user_id, session_id, prepared_docs)
    return {
        "ok": True,
        "session_id": session_id,
        "documents": saved_meta,
        "warnings": errors,
    }

@app.get("/api/sessions")
def get_sessions(
    app_id: str = Query(..., min_length=1),
    user_id: str = Query(..., min_length=1),
) -> dict:
    sessions = list_user_sessions(app_id, user_id)
    return {"ok": True, "sessions": sessions}


@app.get("/api/sessions/{session_id}")
def get_session_messages(
    session_id: str,
    app_id: str = Query(..., min_length=1),
    user_id: str = Query(..., min_length=1),
) -> dict:
    messages = load_user_session(app_id, user_id, session_id)
    return {"ok": True, "session_id": session_id, "messages": messages}


@app.delete("/api/sessions/{session_id}")
def remove_session(
    session_id: str,
    app_id: str = Query(..., min_length=1),
    user_id: str = Query(..., min_length=1),
) -> dict:
    deleted = delete_user_session(app_id, user_id, session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"ok": True, "session_id": session_id, "deleted": True}

#BACKEND LOADER
if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    print("=" * 45)
    print("Universal Wolf AI Server STARTING...")
    print(f"Health check : http://0.0.0.0:{port}/health")
    print(f"API Docs     : http://0.0.0.0:{port}/docs")
    print(f"Chat Endpoint: http://0.0.0.0:{port}/api/chat")
    print(f"Doc Upload   : http://0.0.0.0:{port}/api/upload-doc")
    print("=" * 45)
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
