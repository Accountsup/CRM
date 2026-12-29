import uuid
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from app.config import BASE_DIR
from app.database.session import get_db
from app.models.models import ChatMessage, User
from app.security.auth import get_current_user, security_scheme, decode_access_token
from app.services.r2_storage import is_r2_enabled, upload_bytes_to_r2, get_r2_object_bytes, delete_r2_object

router = APIRouter(prefix="/api/chat", tags=["Team Chat"])

CHAT_UPLOAD_DIR = BASE_DIR / "chat_uploads"
CHAT_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_FILE_BYTES = 25 * 1024 * 1024  # 25 MB
R2_CHAT_PREFIX = "chat/"

# Safe inline MIME types; HTML/SVG/JS/XML are always forced to download as attachments (prevents stored XSS)
INLINE_SAFE_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".mp4", ".webm", ".mov",
    ".mp3", ".m4a", ".wav", ".ogg", ".aac", ".opus",
    ".pdf",
}


def _r2_key(stored_name: str) -> str:
    return f"{R2_CHAT_PREFIX}{Path(stored_name).name}"


def _msg_to_dict(m: ChatMessage) -> dict:
    return {
        "id": m.id,
        "sender_id": m.sender_id,
        "sender_name": m.sender_name,
        "sender_role": m.sender_role,
        "message": m.message or "",
        "file_name": m.file_name,
        "file_stored_name": m.file_stored_name,
        "file_mime": m.file_mime,
        "file_size": m.file_size,
        "created_at": m.created_at,
    }


@router.get("/messages")
def list_messages(
    limit: int = Query(default=150, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(ChatMessage)
        .order_by(ChatMessage.created_at.desc())
        .limit(limit)
        .all()
    )
    rows.reverse()
    return [_msg_to_dict(m) for m in rows]


@router.post("/messages", status_code=201)
async def send_message(
    message: Optional[str] = Form(default=""),
    file: Optional[UploadFile] = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    text = (message or "").strip()
    if not text and not file:
        raise HTTPException(status_code=400, detail="Message or attachment is required.")

    orig_name = None
    stored_name = None
    mime_type = None
    size_bytes = None

    if file and file.filename:
        content = await file.read()
        if len(content) > MAX_FILE_BYTES:
            raise HTTPException(status_code=400, detail="File exceeds 25 MB limit.")
        if len(content) > 0:
            orig_name = Path(file.filename).name[:240]
            ext = Path(orig_name).suffix.lower()[:16]
            stored_name = f"chat_{uuid.uuid4().hex[:14]}{ext}"
            mime_type = file.content_type or "application/octet-stream"
            size_bytes = len(content)
            if is_r2_enabled():
                await run_in_threadpool(upload_bytes_to_r2, _r2_key(stored_name), content, mime_type)
            else:
                def _save_local():
                    (CHAT_UPLOAD_DIR / stored_name).write_bytes(content)
                await run_in_threadpool(_save_local)

    role_label = "ADMIN" if current_user.role and current_user.role.name == "ADMIN" else "ADVISOR"
    row = ChatMessage(
        sender_id=current_user.id,
        sender_name=current_user.full_name,
        sender_role=role_label,
        message=text or None,
        file_name=orig_name,
        file_stored_name=stored_name,
        file_mime=mime_type,
        file_size=size_bytes,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _msg_to_dict(row)


@router.get("/files/{stored_name}")
def get_chat_file(
    stored_name: str,
    token: Optional[str] = Query(default=None),
    download: int = Query(default=0),
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
):
    raw_token = (credentials.credentials if credentials else None) or token
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    payload = decode_access_token(raw_token)
    user = db.query(User).filter(User.id == int(payload["sub"]), User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found.")

    safe_name = Path(stored_name).name
    if safe_name != stored_name:
        raise HTTPException(status_code=400, detail="Invalid filename.")

    msg = db.query(ChatMessage).filter(ChatMessage.file_stored_name == safe_name).first()
    ext = Path(safe_name).suffix.lower()
    force_download = bool(download) or (ext not in INLINE_SAFE_EXTS)
    media_type = (msg.file_mime if msg and msg.file_mime else "application/octet-stream")
    if ext not in INLINE_SAFE_EXTS:
        media_type = "application/octet-stream"
    dl_name = (msg.file_name if msg and msg.file_name else safe_name).replace('"', "'")
    disp = "attachment" if force_download else "inline"
    headers = {
        "Content-Disposition": f'{disp}; filename="{dl_name}"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
    }

    # Primary: Cloudflare R2 (persists across cloud redeploys)
    if is_r2_enabled():
        r2_bytes = get_r2_object_bytes(_r2_key(safe_name))
        if r2_bytes is not None:
            return Response(content=r2_bytes, media_type=media_type, headers=headers)

    # Fallback: local disk (LAN mode or pre-R2 uploads)
    target = (CHAT_UPLOAD_DIR / safe_name).resolve()
    if not target.is_file() or target.parent != CHAT_UPLOAD_DIR.resolve():
        raise HTTPException(status_code=404, detail="File not found.")
    return FileResponse(
        target,
        filename=dl_name,
        media_type=media_type,
        content_disposition_type=disp,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300"},
    )


@router.delete("/messages/{message_id}")
def delete_message(
    message_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    msg = db.query(ChatMessage).filter(ChatMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found.")
    is_admin = bool(current_user.role and current_user.role.name == "ADMIN")
    if not is_admin and msg.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own messages.")
    if msg.file_stored_name:
        if is_r2_enabled():
            delete_r2_object(_r2_key(msg.file_stored_name))
        target = (CHAT_UPLOAD_DIR / Path(msg.file_stored_name).name).resolve()
        if target.is_file() and target.parent == CHAT_UPLOAD_DIR.resolve():
            try:
                target.unlink(missing_ok=True)
            except Exception:
                pass
    db.delete(msg)
    db.commit()
    return {"message": "Deleted."}
