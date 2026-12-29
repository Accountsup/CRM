import secrets
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from app.database.session import get_db
from app.models.models import AndroidDevice, User
from app.schemas.schemas import DevicePairRequest, DevicePairResponse
from app.security.auth import get_current_user, require_admin, log_audit, get_client_ip, hash_device_token
from app.websocket.manager import manager

router = APIRouter(prefix="/api/devices", tags=["Android Devices"])


@router.post("/pair", response_model=DevicePairResponse)
def pair_device(payload: DevicePairRequest, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    existing = db.query(AndroidDevice).filter(AndroidDevice.device_uid == payload.device_uid).first()
    token = secrets.token_urlsafe(48)
    token_hash = hash_device_token(token)
    stored_placeholder = f"sha256:{token_hash}"

    if existing:
        if existing.user_id != current_user.id:
            manager.disconnect(existing.user_id, existing.id)
        existing.user_id = current_user.id
        existing.device_name = payload.device_name
        existing.device_model = payload.device_model
        existing.device_token = stored_placeholder
        existing.device_token_hash = token_hash
        existing.is_active = True
        existing.paired_at = datetime.now(timezone.utc)
        device = existing
    else:
        device = AndroidDevice(
            user_id=current_user.id,
            device_name=payload.device_name,
            device_model=payload.device_model,
            device_uid=payload.device_uid,
            device_token=stored_placeholder,
            device_token_hash=token_hash,
            is_active=True,
        )
        db.add(device)

    db.commit()
    db.refresh(device)
    log_audit(db, current_user.id, "PAIR_DEVICE", "AndroidDevice", device.id, f"Paired {device.device_name}", get_client_ip(request))
    return DevicePairResponse(
        device_id=device.id,
        device_token=token,
        user_id=current_user.id,
        username=current_user.username,
        full_name=current_user.full_name,
    )


@router.get("")
def list_devices(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    query = db.query(AndroidDevice)
    if current_user.role.name != "ADMIN":
        query = query.filter(AndroidDevice.user_id == current_user.id)
    devices = query.order_by(AndroidDevice.paired_at.desc()).all()
    return [
        {
            "id": d.id,
            "user_id": d.user_id,
            "username": d.user.username if d.user else "",
            "full_name": d.user.full_name if d.user else "",
            "device_name": d.device_name,
            "device_model": d.device_model,
            "device_uid": d.device_uid,
            "is_active": d.is_active,
            "is_online": manager.is_user_online(d.user_id) and d.is_active,
            "last_seen_at": d.last_seen_at,
            "paired_at": d.paired_at,
        }
        for d in devices
    ]


@router.post("/{device_id}/revoke")
def revoke_device(device_id: int, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    device = db.query(AndroidDevice).filter(AndroidDevice.id == device_id).first()
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    device.is_active = False
    device.is_online = False
    manager.disconnect(device.user_id, device.id)
    db.commit()
    log_audit(db, admin.id, "REVOKE_DEVICE", "AndroidDevice", device.id, f"Revoked {device.device_name}", get_client_ip(request))
    return {"message": "Device revoked."}
