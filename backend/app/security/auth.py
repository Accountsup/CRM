from datetime import datetime, timedelta, timezone
from collections import defaultdict
import hashlib
import json
import time
import bcrypt
import jwt
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from app.config import settings
from app.database.session import get_db
from app.models.models import User, AuditLog, AndroidDevice, ApplicationSetting

security_scheme = HTTPBearer(auto_error=False)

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

# In-memory rate limiter keyed by (proxy-aware IP, username) so one user's typos never lock out the whole office
_login_attempts: dict[str, list[float]] = defaultdict(list)
RATE_LIMIT_WINDOW = 60  # seconds
RATE_LIMIT_MAX = 15
ACTIVITY_WRITE_DEBOUNCE_SECONDS = 60


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip
    return request.client.host if request.client else "unknown"


def _rate_key(client_ip: str, username: str = "") -> str:
    return f"{client_ip}|{(username or '').strip().lower()}"


def check_rate_limit(client_ip: str, username: str = ""):
    key = _rate_key(client_ip, username)
    now = time.time()
    attempts = [t for t in _login_attempts[key] if now - t < RATE_LIMIT_WINDOW]
    _login_attempts[key] = attempts
    if len(attempts) >= RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Please wait a minute and try again.",
        )


def record_login_attempt(client_ip: str, username: str = ""):
    _login_attempts[_rate_key(client_ip, username)].append(time.time())


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def hash_device_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def find_active_device_by_token(db: Session, token: str) -> AndroidDevice | None:
    """Backward-compatible lookup: matches SHA-256 hashed token or legacy plaintext token."""
    if not token:
        return None
    token_hash = hash_device_token(token)
    device = (
        db.query(AndroidDevice)
        .filter(AndroidDevice.device_token_hash == token_hash, AndroidDevice.is_active == True)
        .first()
    )
    if device:
        return device
    return (
        db.query(AndroidDevice)
        .filter(AndroidDevice.device_token == token, AndroidDevice.is_active == True)
        .first()
    )


def get_advisor_ui_config_dict(db: Session) -> dict:
    row = db.query(ApplicationSetting).filter(ApplicationSetting.key == "advisor_ui_config").first()
    if not row or not row.value:
        return dict(DEFAULT_ADVISOR_UI)
    try:
        saved = json.loads(row.value)
        return {**DEFAULT_ADVISOR_UI, **saved}
    except Exception:
        return dict(DEFAULT_ADVISOR_UI)


def create_access_token(user_id: int, username: str, role: str, expires_delta: timedelta | None = None) -> str:
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    payload = {
        "sub": str(user_id),
        "username": username,
        "role": role,
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please log in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.")


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    payload = decode_access_token(credentials.credentials)
    user_id = int(payload["sub"])
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account is inactive or not found.")

    # Debounce activity writes to at most once every 60s to prevent DB write contention on polls
    now = datetime.now(timezone.utc)
    last_act = user.last_activity_at
    if last_act is not None and last_act.tzinfo is None:
        last_act = last_act.replace(tzinfo=timezone.utc)
    if last_act is None or (now - last_act).total_seconds() >= ACTIVITY_WRITE_DEBOUNCE_SECONDS:
        user.last_activity_at = now
        db.commit()
    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role.name != "ADMIN":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required.")
    return current_user


def log_audit(
    db: Session,
    user_id: int | None,
    action: str,
    entity_type: str,
    entity_id: str | int | None = None,
    details: str | None = None,
    ip_address: str | None = None,
):
    entry = AuditLog(
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details=details,
        ip_address=ip_address,
    )
    db.add(entry)
    db.commit()
