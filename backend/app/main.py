from datetime import datetime, timezone
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.database.session import engine, Base, SessionLocal
from app.models.models import Role, AndroidDevice, DeviceSession, CallRequest
from app.websocket.manager import manager
from app.api import auth, users, leads, followups, calls, devices, dashboard, settings as settings_api

app = FastAPI(title=settings.APP_NAME, version=settings.APP_VERSION)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(leads.router)
app.include_router(followups.router)
app.include_router(calls.router)
app.include_router(devices.router)
app.include_router(dashboard.router)
app.include_router(settings_api.router)


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        for role_name, desc in [("ADMIN", "Full system administrator"), ("STAFF", "Sales & telecalling staff")]:
            if not db.query(Role).filter(Role.name == role_name).first():
                db.add(Role(name=role_name, description=desc))
        db.commit()
    finally:
        db.close()


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": settings.APP_NAME, "version": settings.APP_VERSION}


@app.websocket("/ws/device")
async def device_websocket(websocket: WebSocket, token: str = Query(...)):
    db = SessionLocal()
    device = db.query(AndroidDevice).filter(AndroidDevice.device_token == token, AndroidDevice.is_active == True).first()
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
            elif event_type in ("CALL_ACK", "DIALLER_OPENED"):
                req_uid = data.get("request_id")
                if req_uid:
                    call_req = db.query(CallRequest).filter(CallRequest.request_uid == req_uid).first()
                    if call_req:
                        call_req.status = "Dialler Opened" if event_type == "DIALLER_OPENED" else "Delivered"
                        if event_type == "DIALLER_OPENED":
                            call_req.dialler_opened_at = datetime.now(timezone.utc)
                        db.commit()
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(user_id, device_id)
        device.is_online = False
        device.last_seen_at = datetime.now(timezone.utc)
        session_row.disconnected_at = datetime.now(timezone.utc)
        db.commit()
        db.close()
