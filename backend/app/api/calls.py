import hashlib
import shutil
import subprocess
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload
from app.config import BASE_DIR
from app.database.session import get_db
from app.models.models import CallRequest, CallLog, Lead, User, AndroidDevice
from app.schemas.schemas import CallRequestCreate, CallOutcomeCreate
from app.security.auth import get_current_user, security_scheme, decode_access_token
from app.websocket.manager import manager
from app.services.r2_storage import is_r2_enabled, upload_bytes_to_r2, r2_object_exists, get_r2_object_bytes

router = APIRouter(prefix="/api/calls", tags=["Calling System"])
RECORDINGS_DIR = BASE_DIR / "recordings"
RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)

BROWSER_SAFE_AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".webm": "audio/webm",
}
MIME_FALLBACKS = {
    **BROWSER_SAFE_AUDIO_TYPES,
    ".amr": "audio/amr",
    ".awb": "audio/amr-wb",
    ".3gp": "audio/3gpp",
    ".3gpp": "audio/3gpp",
    ".aac": "audio/aac",
}


def _get_ffmpeg_exe() -> Optional[str]:
    try:
        import imageio_ffmpeg  # type: ignore
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg")


def _convert_to_mp3_if_needed(src: Path) -> Path:
    """Convert Android-only formats (.amr/.3gp/.aac/etc.) to browser-playable .mp3."""
    ext = src.suffix.lower()
    if ext in BROWSER_SAFE_AUDIO_TYPES:
        return src
    mp3_path = src.with_suffix(".mp3")
    if mp3_path.is_file() and mp3_path.stat().st_size > 0:
        return mp3_path
    ffmpeg = _get_ffmpeg_exe()
    if not ffmpeg:
        return src
    try:
        subprocess.run(
            [ffmpeg, "-y", "-i", str(src), "-vn", "-ar", "22050", "-ac", "1", "-b:a", "48k", str(mp3_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=60,
        )
        if mp3_path.is_file() and mp3_path.stat().st_size > 0:
            return mp3_path
    except Exception:
        pass
    return src


class RecordingStatusUpdate(BaseModel):
    status: str  # Processing, Uploaded, Failed, Not Available
    error: Optional[str] = None


class WhatsAppSendRequest(BaseModel):
    lead_id: Optional[int] = None
    phone_number: str
    message: str


@router.post("/whatsapp")
async def send_whatsapp_to_phone(
    payload: WhatsAppSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Send a pre-filled WhatsApp message intent to the user's paired Android phone."""
    digits = "".join(ch for ch in payload.phone_number if ch.isdigit())
    if len(digits) < 7:
        raise HTTPException(status_code=400, detail="Invalid phone number.")
    formatted = f"91{digits}" if len(digits) == 10 else digits
    msg = payload.message.strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    is_online = manager.is_user_online(current_user.id)
    if is_online:
        device_id = await manager.send_call_request(current_user.id, {
            "event": "WHATSAPP_SEND",
            "phone_number": formatted,
            "message": msg,
        })
        if device_id:
            return {"status": "sent_to_phone", "formatted_phone": formatted}

    return {"status": "device_offline", "formatted_phone": formatted}


def _resolve_user_or_device(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate either a web user JWT or an active Android device_token."""
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = credentials.credentials
    device = db.query(AndroidDevice).filter(AndroidDevice.device_token == token, AndroidDevice.is_active == True).first()
    if device and device.user and device.user.is_active:
        return device.user
    payload = decode_access_token(token)
    user_id = int(payload["sub"])
    user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account is inactive or not found.")
    return user


@router.post("/request")
async def request_call(payload: CallRequestCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    phone = payload.phone_number.strip()
    if len(phone) < 7:
        raise HTTPException(status_code=400, detail="Invalid phone number.")

    lead = None
    if payload.lead_id is not None:
        candidate = db.query(Lead).filter(Lead.id == payload.lead_id).first()
        if candidate and (current_user.role.name == "ADMIN" or candidate.assigned_to_id == current_user.id):
            lead = candidate

    if not lead:
        # Strict advisor privacy, zero dialing boundaries:
        # Only match a lead already assigned to THIS user; otherwise create a private Direct Dial entry.
        # Any advisor can dial any random number without ever being blocked or seeing another advisor's lead.
        lead = (
            db.query(Lead)
            .filter(Lead.mobile_number == phone, Lead.assigned_to_id == current_user.id)
            .first()
        )
        if not lead:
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
        outcome_to_status = {
            "Not Picked": "Not Picked",
            "Not Connected": "Not Picked",
            "Not Contacted": "Not Picked",
            "No Response": "Not Picked",
            "Interested": "Interested",
            "Not Interested": "Not Interested",
            "Follow-up Required": "Follow-up Required",
            "Call Back": "Follow-up Required",
            "Busy / Switched Off": "Busy / Switched Off",
            "Busy": "Busy / Switched Off",
            "Switched Off": "Busy / Switched Off",
            "Not Reachable": "Not Reachable",
            "Call Cut": "Call Cut",
            "Regular Client": "Regular Client",
            "Account Opened": "Account Opened",
            "Converted": "Account Opened",
        }
        mapped_status = outcome_to_status.get(payload.outcome)
        if mapped_status:
            lead.lead_status = mapped_status
        if payload.remarks:
            lead.remarks = payload.remarks
        if payload.next_followup_date:
            lead.next_followup_date = payload.next_followup_date

    db.commit()
    return {"message": "Call outcome saved."}


@router.post("/{call_request_id}/end")
async def end_call(call_request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    now = datetime.now(timezone.utc)
    if call_req.status != "Ended":
        call_req.status = "Ended"
        call_req.ended_at = now
        if call_req.connected_at:
            conn_dt = call_req.connected_at
            if conn_dt.tzinfo is None:
                conn_dt = conn_dt.replace(tzinfo=timezone.utc)
            call_req.duration_seconds = max(0, int((now - conn_dt).total_seconds()))
        if call_req.recording_status == "Not Available":
            call_req.recording_status = "Processing"
        db.commit()

    await manager.send_call_request(current_user.id, {
        "event": "END_CALL",
        "request_id": call_req.request_uid,
        "call_request_id": call_req.id,
    })
    return {
        "id": call_req.id,
        "status": call_req.status,
        "duration_seconds": call_req.duration_seconds,
        "ended_at": call_req.ended_at,
    }


@router.get("/pending-disposition")
def get_pending_disposition(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Return the most recent ended call for this user that does not yet have a saved disposition."""
    recent = (
        db.query(CallRequest)
        .filter(CallRequest.staff_id == current_user.id, CallRequest.status == "Ended")
        .order_by(CallRequest.ended_at.desc())
        .first()
    )
    if not recent or recent.call_log is not None:
        return {"pending": None}
    return {
        "pending": {
            "id": recent.id,
            "lead_id": recent.lead_id,
            "customer_name": recent.customer_name,
            "phone_number": recent.phone_number,
            "duration_seconds": recent.duration_seconds,
            "requested_at": recent.requested_at,
            "ended_at": recent.ended_at,
        }
    }


@router.get("/history")
def call_history(limit: int = 100, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    query = db.query(CallRequest).options(
        joinedload(CallRequest.staff),
        joinedload(CallRequest.lead).joinedload(Lead.assigned_to),
        joinedload(CallRequest.call_log),
    )
    if current_user.role.name != "ADMIN":
        query = query.filter(CallRequest.staff_id == current_user.id)

    items = query.order_by(CallRequest.requested_at.desc()).limit(limit).all()
    return [
        {
            "id": c.id,
            "request_uid": c.request_uid,
            "lead_id": c.lead_id,
            "customer_name": c.lead.customer_name if c.lead else c.customer_name,
            "phone_number": c.phone_number,
            "staff_id": c.staff_id,
            "staff_name": c.staff.full_name if c.staff else (c.lead.assigned_to.full_name if c.lead and c.lead.assigned_to else ""),
            "status": c.status,
            "requested_at": c.requested_at,
            "delivered_at": c.delivered_at,
            "dialler_opened_at": c.dialler_opened_at,
            "connected_at": c.connected_at,
            "ended_at": c.ended_at,
            "duration_seconds": c.duration_seconds,
            "outcome": c.call_log.outcome if c.call_log else None,
            "remarks": c.call_log.remarks if c.call_log else None,
            "recording_status": "Uploaded" if (c.call_log and c.call_log.recording_filename) else c.recording_status,
            "recording_error": c.recording_error,
            "has_recording": bool(c.call_log and c.call_log.recording_filename),
        }
        for c in items
    ]


@router.get("/{call_request_id}")
def get_call_status(call_request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    c = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and c.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")
    return {
        "id": c.id,
        "request_uid": c.request_uid,
        "lead_id": c.lead_id,
        "customer_name": c.lead.customer_name if c.lead else c.customer_name,
        "phone_number": c.phone_number,
        "status": c.status,
        "requested_at": c.requested_at,
        "connected_at": c.connected_at,
        "ended_at": c.ended_at,
        "duration_seconds": c.duration_seconds,
        "recording_status": "Uploaded" if (c.call_log and c.call_log.recording_filename) else c.recording_status,
        "has_disposition": c.call_log is not None,
    }


class ExactDurationUpdate(BaseModel):
    duration_seconds: int
    call_type: Optional[str] = None


@router.post("/{call_request_id}/duration")
def update_exact_call_duration(
    call_request_id: int,
    payload: ExactDurationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_resolve_user_or_device),
):
    """Save the exact call duration read from Android's native CallLog.Calls.DURATION."""
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")
    call_req.duration_seconds = max(0, int(payload.duration_seconds or 0))
    if payload.call_type:
        call_req.status = payload.call_type
    db.commit()
    return {"id": call_req.id, "duration_seconds": call_req.duration_seconds}


@router.post("/{call_request_id}/recording-status")
def update_recording_status(
    call_request_id: int,
    payload: RecordingStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_resolve_user_or_device),
):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")
    if not (call_req.call_log and call_req.call_log.recording_filename):
        call_req.recording_status = payload.status
        call_req.recording_error = payload.error
        db.commit()
    return {"status": call_req.recording_status}


@router.post("/recording-auto")
async def upload_recording_auto(
    file: UploadFile = File(...),
    phone_number: Optional[str] = Form(default=None),
    contact_name: Optional[str] = Form(default=None),
    timestamp_ms: Optional[int] = Form(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(_resolve_user_or_device),
):
    """Auto-upload ANY old or new recording from the phone's recording folder (CRM call or direct call).
    Matches existing CallHistory row by timestamp/phone when possible; deduplicates by content hash."""
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty recording file.")

    digest = hashlib.sha256(content).hexdigest()[:12]
    ext = Path(file.filename or "audio.m4a").suffix.lower() or ".m4a"
    safe_stem = f"auto_{current_user.id}_{digest}"

    # Duplicate check: skip if this exact file hash was already stored (R2 or local)
    if is_r2_enabled():
        for check_ext in (".mp3", ext):
            if r2_object_exists(f"{safe_stem}{check_ext}"):
                return {"message": "Recording already uploaded.", "filename": f"{safe_stem}{check_ext}", "recording_status": "Uploaded", "duplicate": True}
    else:
        for existing_file in RECORDINGS_DIR.glob(f"{safe_stem}.*"):
            if existing_file.is_file():
                return {"message": "Recording already uploaded.", "filename": existing_file.name, "recording_status": "Uploaded", "duplicate": True}

    work_dir = Path(tempfile.gettempdir()) if is_r2_enabled() else RECORDINGS_DIR
    dest = work_dir / f"{safe_stem}{ext}"
    dest.write_bytes(content)
    playable = _convert_to_mp3_if_needed(dest)
    if playable != dest and playable.is_file():
        try:
            dest.unlink(missing_ok=True)
        except Exception:
            pass
        safe_name = playable.name
        final_path = playable
    else:
        safe_name = dest.name
        final_path = dest

    if is_r2_enabled():
        mime = MIME_FALLBACKS.get(final_path.suffix.lower(), "audio/mpeg")
        upload_bytes_to_r2(safe_name, final_path.read_bytes(), content_type=mime)
        try:
            final_path.unlink(missing_ok=True)
        except Exception:
            pass

    rec_dt = (
        datetime.fromtimestamp(timestamp_ms / 1000.0, tz=timezone.utc)
        if timestamp_ms and timestamp_ms > 0
        else datetime.now(timezone.utc)
    )
    phone_digits = "".join(ch for ch in (phone_number or "") if ch.isdigit())
    phone_key = phone_digits[-10:] if len(phone_digits) >= 10 else phone_digits

    # Try to attach to an existing CallRequest for this advisor within +/- 5 minutes
    candidates = (
        db.query(CallRequest)
        .filter(
            CallRequest.staff_id == current_user.id,
            CallRequest.requested_at >= rec_dt - timedelta(minutes=5),
            CallRequest.requested_at <= rec_dt + timedelta(minutes=5),
        )
        .order_by(CallRequest.requested_at.desc())
        .all()
    )
    target_req = None
    if phone_key:
        for cr in candidates:
            cr_d = "".join(ch for ch in (cr.phone_number or "") if ch.isdigit())
            cr_key = cr_d[-10:] if len(cr_d) >= 10 else cr_d
            if cr_key == phone_key:
                target_req = cr
                break
    if not target_req and candidates:
        # Prefer a call without a recording yet, closest in time
        no_rec = [cr for cr in candidates if not (cr.call_log and cr.call_log.recording_filename)]
        pool = no_rec or candidates
        target_req = min(
            pool,
            key=lambda cr: abs(
                ((cr.requested_at.replace(tzinfo=timezone.utc) if cr.requested_at.tzinfo is None else cr.requested_at) - rec_dt).total_seconds()
            ),
        )

    if not target_req:
        clean_name = (contact_name or "").strip()
        display_phone = (phone_number or "").strip() or "Recording"
        lead = None
        if phone_key:
            for l in db.query(Lead).filter(Lead.assigned_to_id == current_user.id).all():
                ld = "".join(ch for ch in (l.mobile_number or "") if ch.isdigit())
                if (ld[-10:] if len(ld) >= 10 else ld) == phone_key:
                    lead = l
                    break
        elif clean_name:
            lead = (
                db.query(Lead)
                .filter(Lead.assigned_to_id == current_user.id, Lead.customer_name.ilike(clean_name))
                .first()
            )
            if lead and lead.mobile_number:
                display_phone = lead.mobile_number
        if not lead:
            lead = Lead(
                customer_name=clean_name if clean_name else (f"Unknown ({display_phone})" if phone_key else Path(file.filename or "Call Recording").stem[:80]),
                mobile_number=display_phone[:20],
                lead_source="Phone Sync",
                lead_status="New",
                assigned_to_id=current_user.id,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            db.add(lead)
            db.flush()

        target_req = CallRequest(
            request_uid=f"rec_{current_user.id}_{digest}",
            lead_id=lead.id,
            staff_id=current_user.id,
            customer_name=lead.customer_name,
            phone_number=display_phone[:20],
            status="Outgoing",
            requested_at=rec_dt,
            recording_status="Uploaded",
        )
        db.add(target_req)
        db.flush()

    log = db.query(CallLog).filter(CallLog.call_request_id == target_req.id).first()
    if not log:
        log = CallLog(
            call_request_id=target_req.id,
            lead_id=target_req.lead_id,
            staff_id=target_req.staff_id or current_user.id,
            outcome="Connected",
            remarks=f"Auto-uploaded recording: {(file.filename or safe_name)[:120]}",
            logged_at=rec_dt,
        )
        db.add(log)
    log.recording_filename = safe_name
    target_req.recording_status = "Uploaded"
    target_req.recording_error = None
    db.commit()
    return {
        "message": "Recording auto-uploaded.",
        "call_request_id": target_req.id,
        "filename": safe_name,
        "recording_status": "Uploaded",
    }


@router.post("/{call_request_id}/recording")
async def upload_recording(
    call_request_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(_resolve_user_or_device),
):
    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req:
        raise HTTPException(status_code=404, detail="Call request not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    if call_req.call_log and call_req.call_log.recording_filename:
        return {"message": "Recording already uploaded.", "filename": call_req.call_log.recording_filename}

    content = await file.read()
    if not content:
        call_req.recording_status = "Failed"
        call_req.recording_error = "Empty recording file"
        db.commit()
        raise HTTPException(status_code=400, detail="Empty recording file.")

    try:
        ext = Path(file.filename or "audio.m4a").suffix.lower() or ".m4a"
        safe_name = f"call_{call_request_id}_{uuid.uuid4().hex[:8]}{ext}"
        work_dir = Path(tempfile.gettempdir()) if is_r2_enabled() else RECORDINGS_DIR
        if not is_r2_enabled():
            RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
        dest = work_dir / safe_name
        dest.write_bytes(content)

        # Convert non-browser-friendly formats (.amr/.3gp/.aac/etc.) to .mp3 automatically
        playable = _convert_to_mp3_if_needed(dest)
        if playable != dest and playable.is_file():
            try:
                dest.unlink(missing_ok=True)
            except Exception:
                pass
            safe_name = playable.name
            final_path = playable
        else:
            final_path = dest

        if is_r2_enabled():
            mime = MIME_FALLBACKS.get(final_path.suffix.lower(), "audio/mpeg")
            upload_bytes_to_r2(safe_name, final_path.read_bytes(), content_type=mime)
            try:
                final_path.unlink(missing_ok=True)
            except Exception:
                pass

        log = db.query(CallLog).filter(CallLog.call_request_id == call_req.id).first()
        if not log:
            log = CallLog(
                call_request_id=call_req.id,
                lead_id=call_req.lead_id,
                staff_id=call_req.staff_id or current_user.id,
                outcome="Connected",
            )
            db.add(log)
        log.recording_filename = safe_name
        call_req.recording_status = "Uploaded"
        call_req.recording_error = None
        db.commit()
        return {"message": "Recording uploaded.", "filename": safe_name, "recording_status": "Uploaded"}
    except Exception as exc:
        db.rollback()
        err_msg = str(exc)[:220]
        try:
            call_req.recording_status = "Failed"
            call_req.recording_error = f"Server error: {err_msg}"[:250]
            db.commit()
        except Exception:
            db.rollback()
        raise HTTPException(status_code=500, detail=err_msg)


@router.get("/{call_request_id}/recording")
def get_recording(
    call_request_id: int,
    token: Optional[str] = Query(default=None),
    download: int = Query(default=0),
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
):
    raw_token = (credentials.credentials if credentials else None) or token
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    payload = decode_access_token(raw_token)
    user_id = int(payload["sub"])
    current_user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if not current_user:
        raise HTTPException(status_code=401, detail="User not found.")

    call_req = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
    if not call_req or not call_req.call_log or not call_req.call_log.recording_filename:
        raise HTTPException(status_code=404, detail="Recording not found.")
    if current_user.role.name != "ADMIN" and call_req.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    target = (RECORDINGS_DIR / call_req.call_log.recording_filename).resolve()
    if target.is_file():
        if not download:
            converted = _convert_to_mp3_if_needed(target)
            if converted != target and converted.is_file():
                call_req.call_log.recording_filename = converted.name
                db.commit()
                target = converted
        media_type = MIME_FALLBACKS.get(target.suffix.lower(), "audio/mpeg")
        return FileResponse(
            target,
            filename=target.name,
            media_type=media_type,
            content_disposition_type="attachment" if download else "inline",
        )

    # Fallback: fetch from Cloudflare R2
    r2_bytes = get_r2_object_bytes(call_req.call_log.recording_filename)
    if r2_bytes is None:
        raise HTTPException(status_code=404, detail="Recording file missing.")
    ext = Path(call_req.call_log.recording_filename).suffix.lower()
    media_type = MIME_FALLBACKS.get(ext, "audio/mpeg")
    disp = "attachment" if download else "inline"
    return Response(
        content=r2_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'{disp}; filename="{call_req.call_log.recording_filename}"'},
    )
