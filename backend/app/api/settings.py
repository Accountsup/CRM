import json
import shutil
from datetime import datetime
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session
from app.config import settings, BASE_DIR
from app.database.session import get_db
from app.models.models import ApplicationSetting, AuditLog, User, Lead, FollowUp, CallRequest, CallLog
from app.schemas.schemas import SettingUpdate
from app.security.auth import get_current_user, require_admin, log_audit, get_client_ip

router = APIRouter(prefix="/api/settings", tags=["Settings & Audit"])

DEFAULT_ADVISOR_UI = {
    "show_leads": True,
    "show_contacts": True,
    "show_dialed": True,
    "show_followups": True,
    "show_account_opened": True,
    "show_filters": True,
    "mask_numbers": False,
    "allow_add_lead": True,
    "allow_whatsapp": True,
    "allow_direct_dial": True,
    "allow_export": False,
    "allow_delete": False,
}


@router.get("/advisor-ui")
def get_advisor_ui_config(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Return the Admin-controlled Advisor UI & permissions configuration."""
    row = db.query(ApplicationSetting).filter(ApplicationSetting.key == "advisor_ui_config").first()
    if not row or not row.value:
        return DEFAULT_ADVISOR_UI
    try:
        saved = json.loads(row.value)
        return {**DEFAULT_ADVISOR_UI, **saved}
    except Exception:
        return DEFAULT_ADVISOR_UI


@router.post("/advisor-ui")
def save_advisor_ui_config(payload: dict, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    """Admin-only: update what Advisors can see and do across MO CRM."""
    clean = {k: bool(payload.get(k, DEFAULT_ADVISOR_UI[k])) for k in DEFAULT_ADVISOR_UI}
    row = db.query(ApplicationSetting).filter(ApplicationSetting.key == "advisor_ui_config").first()
    if row:
        row.value = json.dumps(clean)
    else:
        db.add(ApplicationSetting(key="advisor_ui_config", value=json.dumps(clean)))
    db.commit()
    log_audit(db, admin.id, "UPDATE_ADVISOR_UI", "ApplicationSetting", "advisor_ui_config", "Updated advisor interface controls", get_client_ip(request))
    return clean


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
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    db_path = BASE_DIR / "aman_crm.db"
    if db_path.exists() and settings.DATABASE_URL.startswith("sqlite"):
        backup_file = settings.BACKUP_DIR / f"aman_crm_backup_{timestamp}.db"
        shutil.copy2(db_path, backup_file)
    else:
        backup_file = settings.BACKUP_DIR / f"aman_crm_backup_{timestamp}.json"
        snapshot = {
            "exported_at": datetime.now().isoformat(),
            "users": [
                {"id": u.id, "username": u.username, "full_name": u.full_name, "email": u.email, "phone": u.phone, "role_id": u.role_id, "is_active": u.is_active}
                for u in db.query(User).all()
            ],
            "leads": [
                {"id": l.id, "customer_name": l.customer_name, "mobile_number": l.mobile_number, "city": l.city, "lead_source": l.lead_source, "product_interest": l.product_interest, "lead_priority": l.lead_priority, "lead_status": l.lead_status, "assigned_to_id": l.assigned_to_id, "remarks": l.remarks, "created_at": l.created_at.isoformat() if l.created_at else None}
                for l in db.query(Lead).all()
            ],
            "followups": [
                {"id": f.id, "lead_id": f.lead_id, "assigned_to_id": f.assigned_to_id, "followup_date": f.followup_date.isoformat() if f.followup_date else None, "followup_type": f.followup_type, "remarks": f.remarks, "is_completed": f.is_completed}
                for f in db.query(FollowUp).all()
            ],
            "call_requests": [
                {"id": c.id, "request_uid": c.request_uid, "lead_id": c.lead_id, "staff_id": c.staff_id, "customer_name": c.customer_name, "phone_number": c.phone_number, "status": c.status, "requested_at": c.requested_at.isoformat() if c.requested_at else None}
                for c in db.query(CallRequest).all()
            ],
            "call_logs": [
                {"id": cl.id, "call_request_id": cl.call_request_id, "lead_id": cl.lead_id, "staff_id": cl.staff_id, "outcome": cl.outcome, "remarks": cl.remarks, "recording_filename": cl.recording_filename, "logged_at": cl.logged_at.isoformat() if cl.logged_at else None}
                for cl in db.query(CallLog).all()
            ],
        }
        backup_file.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")

    log_audit(db, admin.id, "BACKUP_DB", "Database", backup_file.name, "Created manual backup", get_client_ip(request))
    return {"filename": backup_file.name, "path": str(backup_file)}


@router.get("/backups")
def list_backups(admin: User = Depends(require_admin)):
    files = sorted(
        list(settings.BACKUP_DIR.glob("*.db")) + list(settings.BACKUP_DIR.glob("*.json")),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return [{"filename": f.name, "size_bytes": f.stat().st_size, "created_at": datetime.fromtimestamp(f.stat().st_mtime).isoformat()} for f in files]


@router.get("/backup/download")
def stream_backup_download(request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    """Generate and stream a full JSON backup directly to the browser (persists even on ephemeral cloud hosts)."""
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"mo_crm_backup_{timestamp}.json"
    snapshot = {
        "exported_at": datetime.now().isoformat(),
        "users": [
            {"id": u.id, "username": u.username, "full_name": u.full_name, "email": u.email, "phone": u.phone, "role_id": u.role_id, "is_active": u.is_active}
            for u in db.query(User).all()
        ],
        "leads": [
            {
                "id": l.id, "customer_name": l.customer_name, "mobile_number": l.mobile_number,
                "alternate_mobile": l.alternate_mobile, "city": l.city, "lead_source": l.lead_source,
                "product_interest": l.product_interest, "lead_priority": l.lead_priority,
                "lead_status": l.lead_status, "client_code": l.client_code,
                "account_sub_status": l.account_sub_status, "assigned_to_id": l.assigned_to_id,
                "remarks": l.remarks, "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in db.query(Lead).all()
        ],
        "followups": [
            {
                "id": f.id, "lead_id": f.lead_id, "assigned_to_id": f.assigned_to_id,
                "followup_date": f.followup_date.isoformat() if f.followup_date else None,
                "followup_time": f.followup_time.isoformat() if f.followup_time else None,
                "followup_type": f.followup_type, "remarks": f.remarks, "is_completed": f.is_completed,
            }
            for f in db.query(FollowUp).all()
        ],
        "call_requests": [
            {
                "id": c.id, "request_uid": c.request_uid, "lead_id": c.lead_id, "staff_id": c.staff_id,
                "customer_name": c.customer_name, "phone_number": c.phone_number, "status": c.status,
                "duration_seconds": c.duration_seconds, "requested_at": c.requested_at.isoformat() if c.requested_at else None,
            }
            for c in db.query(CallRequest).all()
        ],
        "call_logs": [
            {
                "id": cl.id, "call_request_id": cl.call_request_id, "lead_id": cl.lead_id, "staff_id": cl.staff_id,
                "outcome": cl.outcome, "remarks": cl.remarks, "recording_filename": cl.recording_filename,
                "logged_at": cl.logged_at.isoformat() if cl.logged_at else None,
            }
            for cl in db.query(CallLog).all()
        ],
    }
    payload = json.dumps(snapshot, indent=2)
    log_audit(db, admin.id, "BACKUP_DOWNLOAD", "Database", filename, "Downloaded live JSON backup", get_client_ip(request))
    return StreamingResponse(
        iter([payload]),
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/backups/{filename}")
def download_backup(filename: str, admin: User = Depends(require_admin)):
    target = (settings.BACKUP_DIR / filename).resolve()
    if not target.is_file() or target.parent != settings.BACKUP_DIR.resolve():
        raise HTTPException(status_code=404, detail="Backup not found.")
    return FileResponse(target, filename=filename, media_type="application/octet-stream")
