import uuid
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.config import BASE_DIR
from app.database.session import get_db
from app.models.models import CallRequest, CallLog, Lead, User
from app.schemas.schemas import CallRequestCreate, CallOutcomeCreate
from app.security.auth import get_current_user
from app.websocket.manager import manager

router = APIRouter(prefix="/api/calls", tags=["Calling System"])
RECORDINGS_DIR = BASE_DIR / "recordings"
RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)


@router.post("/request")
async def request_call(payload: CallRequestCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    phone = payload.phone_number.strip()
    if len(phone) < 7:
        raise HTTPException(status_code=400, detail="Invalid phone number.")

    if payload.lead_id is not None:
        lead = db.query(Lead).filter(Lead.id == payload.lead_id).first()
        if not lead:
            raise HTTPException(status_code=404, detail="Lead not found.")
        if current_user.role.name != "ADMIN" and lead.assigned_to_id != current_user.id:
            raise HTTPException(status_code=403, detail="You can only call leads assigned to you.")
    else:
        lead = db.query(Lead).filter(Lead.mobile_number == phone).first()
        if lead:
            if current_user.role.name != "ADMIN" and lead.assigned_to_id != current_user.id:
                raise HTTPException(status_code=403, detail="This number belongs to a lead assigned to another staff member.")
        else:
            lead = Lead(
                customer_name=f"Unknown ({phone})",
                mobile_number=phone,
                lead_source="Direct Dial",
                lead_status="New",
                assigned_to_id=current_user.id,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            db.add(lead)
            db.commit()
            db.refresh(lead)

    request_uid = str(uuid.uuid4())
    is_online = manager.is_user_online(current_user.id)

    call_req = CallRequest(
        request_uid=request_uid,
        lead_id=lead.id,
        staff_id=current_user.id,
        customer_name=lead.customer_name,
        phone_number=phone,
        status="Requested" if is_online else "Device Offline",
    )
    db.add(call_req)
    db.commit()
    db.refresh(call_req)

    if not is_online:
        return {
            "id": call_req.id,
            "request_uid": request_uid,
            "lead_id": lead.id,
            "customer_name": lead.customer_name,
            "status": "Device Offline",
            "message": "Your paired Android device is offline. Open the AMAN CRM Android app and ensure it is connected.",
        }

    ws_payload = {
        "event": "CALL_REQUEST",
        "request_id": request_uid,
        "call_request_id": call_req.id,
        "lead_id": lead.id,
        "customer_name": lead.customer_name,
        "phone_number": phone,
    }
    device_id = await manager.send_call_request(current_user.id, ws_payload)
    if device_id:
        call_req.device_id = device_id
        call_req.status = "Delivered"
        call_req.delivered_at = datetime.now(timezone.utc)
    else:
        call_req.status = "Device Offline"

    db.commit()
    return {
        "id": call_req.id,
        "request_uid": request_uid,
        "lead_id": lead.id,
        "customer_name": lead.customer_name,
        "status": call_req.status,
        "message": "Call request sent to your Android device." if device_id else "Device went offline.",
    }


@router.post("/{call_request_id}/outcome")
def log_call_outcome(call_request_id: int, payload: CallOutcomeCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    existing = db.query(CallLog).filter(CallLog.call_request_id == call_req.id).first()
    if existing:
        existing.outcome = payload.outcome
        existing.remarks = payload.remarks
        existing.next_followup_date = payload.next_followup_date
    else:
        db.add(CallLog(
            call_request_id=call_req.id,
            lead_id=call_req.lead_id,
            staff_id=current_user.id,
            outcome=payload.outcome,
            remarks=payload.remarks,
            next_followup_date=payload.next_followup_date,
        ))

    lead = db.query(Lead).filter(Lead.id == call_req.lead_id).first()
    if lead:
        lead.last_contact_date = datetime.now(timezone.utc)
        if payload.remarks:
            lead.remarks = payload.remarks
        if payload.next_followup_date:
            lead.next_followup_date = payload.next_followup_date

    db.commit()
    return {"message": "Call outcome saved."}


@router.get("/history")
def call_history(limit: int = 50, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    query = db.query(CallRequest)
    if current_user.role.name != "ADMIN":
        query = query.filter(CallRequest.staff_id == current_user.id)

    items = query.order_by(CallRequest.requested_at.desc()).limit(limit).all()
    return [
        {
            "id": c.id,
            "request_uid": c.request_uid,
            "lead_id": c.lead_id,
            "customer_name": c.customer_name,
            "phone_number": c.phone_number,
            "staff_id": c.staff_id,
            "status": c.status,
            "requested_at": c.requested_at,
            "delivered_at": c.delivered_at,
            "dialler_opened_at": c.dialler_opened_at,
            "outcome": c.call_log.outcome if c.call_log else None,
            "remarks": c.call_log.remarks if c.call_log else None,
            "has_recording": bool(c.call_log and c.call_log.recording_filename),
        }
        for c in items
    ]


@router.post("/{call_request_id}/recording")
async def upload_recording(
    call_request_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    ext = Path(file.filename or "audio.m4a").suffix.lower() or ".m4a"
    safe_name = f"call_{call_request_id}_{uuid.uuid4().hex[:8]}{ext}"
    dest = RECORDINGS_DIR / safe_name
    content = await file.read()
    dest.write_bytes(content)

    log = db.query(CallLog).filter(CallLog.call_request_id == call_req.id).first()
    if not log:
        log = CallLog(
            call_request_id=call_req.id,
            lead_id=call_req.lead_id,
            staff_id=current_user.id,
            outcome="Connected",
        )
        db.add(log)
    log.recording_filename = safe_name
    db.commit()
    return {"message": "Recording uploaded.", "filename": safe_name}


@router.get("/{call_request_id}/recording")
def get_recording(call_request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req or not call_req.call_log or not call_req.call_log.recording_filename:
        raise HTTPException(status_code=404, detail="Recording not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    target = (RECORDINGS_DIR / call_req.call_log.recording_filename).resolve()
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Recording file missing.")
    return FileResponse(target, filename=target.name)
