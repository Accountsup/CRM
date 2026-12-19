import shutil
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.config import settings, BASE_DIR
from app.database.session import get_db
from app.models.models import ApplicationSetting, AuditLog, User
from app.schemas.schemas import SettingUpdate
from app.security.auth import require_admin, log_audit, get_client_ip

router = APIRouter(prefix="/api/settings", tags=["Settings & Audit"])


@router.get("")
def get_settings(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rows = db.query(ApplicationSetting).all()
    return {r.key: r.value for r in rows}


@router.post("")
def update_setting(payload: SettingUpdate, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    row = db.query(ApplicationSetting).filter(ApplicationSetting.key == payload.key).first()
    if row:
        row.value = payload.value
    else:
        row = ApplicationSetting(key=payload.key, value=payload.value)
        db.add(row)
    db.commit()
    log_audit(db, admin.id, "UPDATE_SETTING", "ApplicationSetting", payload.key, f"Value updated", get_client_ip(request))
    return {"message": "Setting saved."}


@router.get("/audit-logs")
def get_audit_logs(limit: int = 100, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": l.id,
            "user_id": l.user_id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": l.details,
            "ip_address": l.ip_address,
            "created_at": l.created_at,
        }
        for l in logs
    ]


@router.post("/backup")
def create_backup(request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    db_path = BASE_DIR / "aman_crm.db"
    if not db_path.exists():
        raise HTTPException(status_code=404, detail="SQLite database file not found.")
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_file = settings.BACKUP_DIR / f"aman_crm_backup_{timestamp}.db"
    shutil.copy2(db_path, backup_file)
    log_audit(db, admin.id, "BACKUP_DB", "Database", backup_file.name, "Created manual backup", get_client_ip(request))
    return {"filename": backup_file.name, "path": str(backup_file)}


@router.get("/backups")
def list_backups(admin: User = Depends(require_admin)):
    files = sorted(settings.BACKUP_DIR.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [{"filename": f.name, "size_bytes": f.stat().st_size, "created_at": datetime.fromtimestamp(f.stat().st_mtime).isoformat()} for f in files]


@router.get("/backups/{filename}")
def download_backup(filename: str, admin: User = Depends(require_admin)):
    target = (settings.BACKUP_DIR / filename).resolve()
    if not target.is_file() or target.parent != settings.BACKUP_DIR.resolve():
        raise HTTPException(status_code=404, detail="Backup not found.")
    return FileResponse(target, filename=filename, media_type="application/octet-stream")
