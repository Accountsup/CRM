from datetime import datetime, timezone
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text
from app.config import settings
from app.database.session import engine, Base, SessionLocal
from app.models.models import Role, AndroidDevice, DeviceSession, CallRequest, Lead
from app.security.auth import find_active_device_by_token, hash_device_token
from app.utils.time_utils import normalize_phone_last10
from app.websocket.manager import manager
from app.api import auth, users, leads, followups, calls, devices, dashboard, chat, settings as settings_api

app = FastAPI(title=settings.APP_NAME, version=settings.APP_VERSION)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    return response

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(leads.router)
app.include_router(followups.router)
app.include_router(calls.router)
app.include_router(devices.router)
app.include_router(dashboard.router)
app.include_router(chat.router)
app.include_router(settings_api.router)


def _ensure_call_request_columns():
    """Safely add new CallRequest columns to existing SQLite/PostgreSQL tables without data loss."""
    inspector = inspect(engine)
    if "call_requests" not in inspector.get_table_names():
        return
    existing = {col["name"] for col in inspector.get_columns("call_requests")}
    is_pg = engine.dialect.name == "postgresql"
    dt_type = "TIMESTAMP WITH TIME ZONE" if is_pg else "DATETIME"
    alters = []
    if "connected_at" not in existing:
        alters.append(f"ALTER TABLE call_requests ADD COLUMN connected_at {dt_type}")
    if "ended_at" not in existing:
        alters.append(f"ALTER TABLE call_requests ADD COLUMN ended_at {dt_type}")
    if "duration_seconds" not in existing:
        alters.append("ALTER TABLE call_requests ADD COLUMN duration_seconds INTEGER NOT NULL DEFAULT 0")
    if "recording_status" not in existing:
        alters.append("ALTER TABLE call_requests ADD COLUMN recording_status VARCHAR(32) NOT NULL DEFAULT 'Not Available'")
    if "recording_error" not in existing:
        alters.append("ALTER TABLE call_requests ADD COLUMN recording_error VARCHAR(255)")
    if alters:
        with engine.begin() as conn:
            for stmt in alters:
                conn.execute(text(stmt))

    if "leads" in inspector.get_table_names():
        lead_cols = {col["name"] for col in inspector.get_columns("leads")}
        lead_alters = []
        if "client_code" not in lead_cols:
            lead_alters.append("ALTER TABLE leads ADD COLUMN client_code VARCHAR(64)")
        if "account_sub_status" not in lead_cols:
            lead_alters.append("ALTER TABLE leads ADD COLUMN account_sub_status VARCHAR(32) DEFAULT 'Working'")
        if "phone_last10" not in lead_cols:
            lead_alters.append("ALTER TABLE leads ADD COLUMN phone_last10 VARCHAR(12)")
        if lead_alters:
            with engine.begin() as conn:
                for stmt in lead_alters:
                    conn.execute(text(stmt))
            try:
                with engine.begin() as conn:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_leads_phone_last10 ON leads (phone_last10)"))
            except Exception:
                pass

    if "android_devices" in inspector.get_table_names():
        dev_cols = {col["name"] for col in inspector.get_columns("android_devices")}
        if "device_token_hash" not in dev_cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE android_devices ADD COLUMN device_token_hash VARCHAR(64)"))
            try:
                with engine.begin() as conn:
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_android_devices_device_token_hash ON android_devices (device_token_hash)"))
            except Exception:
                pass


def _backfill_synced_call_durations(db):
    """Copy real seconds from 'Synced ... call (Ns)' remarks into CallRequest.duration_seconds when 0."""
    import re
    from app.models.models import CallLog
    try:
        pattern = re.compile(r"\((\d+)s\)")
        rows = (
            db.query(CallLog.call_request_id, CallLog.remarks)
            .join(CallRequest, CallLog.call_request_id == CallRequest.id)
            .filter(CallRequest.duration_seconds == 0, CallLog.remarks.ilike("%(%s)%"))
            .all()
        )
        updated = 0
        for call_request_id, remarks in rows:
            m = pattern.search(remarks or "")
            if m:
                sec = int(m.group(1))
                if sec > 0:
                    cr = db.query(CallRequest).filter(CallRequest.id == call_request_id).first()
                    if cr:
                        cr.duration_seconds = sec
                        updated += 1
        if updated:
            db.commit()
    except Exception:
        db.rollback()


def _fix_merged_recording_numbers(db):
    """Repair existing 14-16 digit merged numbers created from 'Auto-uploaded recording: <num>-<ts>.awb'."""
    import re
    from app.models.models import CallLog, Lead
    try:
        rows = (
            db.query(CallLog, CallRequest)
            .join(CallRequest, CallLog.call_request_id == CallRequest.id)
            .filter(CallLog.remarks.ilike("Auto-uploaded recording:%"))
            .all()
        )
        fixed = 0
        for cl, cr in rows:
            raw_num = (cr.phone_number or "").strip()
            if len(raw_num) <= 12:
                continue
            fname = (cl.remarks or "").split("Auto-uploaded recording:", 1)[-1].strip()
            stem = re.sub(r"[-_]\d{6,14}([-_]\d{4,6})?\.[^.]+$", "", fname).strip()
            m = re.search(r"(\+?91[\s-]?)?([6-9]\d{9})\b", stem) or re.search(r"(\+?\d{10,12})", stem)
            if m:
                clean_phone = re.sub(r"[^0-9+]", "", m.group(0))
                cr.phone_number = clean_phone[:20]
                if cr.lead_id:
                    lead = db.query(Lead).filter(Lead.id == cr.lead_id).first()
                    if lead:
                        lead.mobile_number = clean_phone[:20]
                        if (lead.customer_name or "").startswith("Unknown ("):
                            lead.customer_name = f"Unknown ({clean_phone})"
                fixed += 1
            elif stem and cr.lead_id:
                lead = db.query(Lead).filter(Lead.id == cr.lead_id).first()
                if lead and (lead.customer_name or "").startswith("Unknown ("):
                    lead.customer_name = stem[:120]
                    cr.customer_name = stem[:120]
                    fixed += 1
        if fixed:
            db.commit()
    except Exception:
        db.rollback()


def _backfill_indexes_and_hashes(db):
    """Safely backfill phone_last10 and device_token_hash without breaking existing paired phones."""
    try:
        leads_missing = db.query(Lead).filter(Lead.phone_last10.is_(None)).all()
        for l in leads_missing:
            l.phone_last10 = normalize_phone_last10(l.mobile_number)
        if leads_missing:
            db.commit()
    except Exception:
        db.rollback()

    try:
        devs_missing = db.query(AndroidDevice).filter(AndroidDevice.device_token_hash.is_(None)).all()
        for d in devs_missing:
            if d.device_token and not d.device_token.startswith("sha256:"):
                d.device_token_hash = hash_device_token(d.device_token)
        if devs_missing:
            db.commit()
    except Exception:
        db.rollback()


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    _ensure_call_request_columns()
    db = SessionLocal()
    try:
        for role_name, desc in [("ADMIN", "Full system administrator"), ("STAFF", "Sales & telecalling staff")]:
            if not db.query(Role).filter(Role.name == role_name).first():
                db.add(Role(name=role_name, description=desc))
        db.commit()
        _backfill_indexes_and_hashes(db)
        # Automatically merge any duplicate Phone Sync contacts & backfill synced durations
        leads.dedupe_phone_sync_for_db(db)
        _backfill_synced_call_durations(db)
        _fix_merged_recording_numbers(db)
    finally:
        db.close()


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": settings.APP_NAME, "version": settings.APP_VERSION}


@app.get("/api/app/version")
def get_app_version():
    """Latest Android APK version info used by the in-app self-updater."""
    return {
        "version_code": 8,
        "version_name": "1.4.2",
        "apk_url": "https://accountsup.com/CRM/mo-crm.apk",
        "release_notes": "Improved auto call recording upload across all phone brands (90s mobile upload timeout, smarter OEM folder & number detection, retry on failure), reconnect fix, and instant permission-granted sync.",
    }


@app.websocket("/ws/device")
async def device_websocket(websocket: WebSocket, token: str = Query(...)):
    db = SessionLocal()
    device = find_active_device_by_token(db, token)
    if not device:
        db.close()
        await websocket.close(code=4001)
        return

    device.is_online = True
    device.last_seen_at = datetime.now(timezone.utc)
    session_row = DeviceSession(
        device_id=device.id,
        ip_address=websocket.client.host if websocket.client else None,
    )
    db.add(session_row)
    db.commit()
    user_id = device.user_id
    device_id = device.id

    await manager.connect(user_id, device_id, websocket)
    try:
        await websocket.send_json({"event": "CONNECTED", "device_id": device_id, "user_id": user_id})
        while True:
            data = await websocket.receive_json()
            event_type = data.get("event")
            if event_type == "PING":
                device.last_seen_at = datetime.now(timezone.utc)
                db.commit()
                await websocket.send_json({"event": "PONG"})
            elif event_type in ("CALL_ACK", "DIALLER_OPENED", "CALL_CONNECTED", "CALL_ENDED"):
                req_uid = data.get("request_id")
                if req_uid:
                    call_req = db.query(CallRequest).filter(CallRequest.request_uid == req_uid).first()
                    if call_req:
                        now = datetime.now(timezone.utc)
                        if event_type == "CALL_ACK" and call_req.status == "Requested":
                            call_req.status = "Delivered"
                        elif event_type == "DIALLER_OPENED" and call_req.status not in ("Connected", "Ended"):
                            call_req.status = "Dialler Opened"
                            call_req.dialler_opened_at = now
                        elif event_type == "CALL_CONNECTED":
                            call_req.status = "Connected"
                            if not call_req.connected_at:
                                call_req.connected_at = now
                        elif event_type == "CALL_ENDED":
                            call_req.status = "Ended"
                            if not call_req.ended_at:
                                call_req.ended_at = now
                            if call_req.connected_at:
                                conn_dt = call_req.connected_at
                                if conn_dt.tzinfo is None:
                                    conn_dt = conn_dt.replace(tzinfo=timezone.utc)
                                call_req.duration_seconds = max(0, int((call_req.ended_at - conn_dt).total_seconds()))
                            if call_req.recording_status == "Not Available":
                                call_req.recording_status = "Processing"
                        db.commit()
    except (WebSocketDisconnect, Exception):
        pass
    finally:
        manager.disconnect(user_id, device_id, websocket)
        if not manager.is_user_online(user_id):
            device.is_online = False
        device.last_seen_at = datetime.now(timezone.utc)
        session_row.disconnected_at = datetime.now(timezone.utc)
        db.commit()
        db.close()
