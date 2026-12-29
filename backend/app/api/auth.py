from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session
from app.database.session import get_db
from app.models.models import User, Role
from app.schemas.schemas import LoginRequest, SetupAdminRequest, TokenResponse, UserOut
from app.security.auth import (
    verify_password, hash_password, create_access_token,
    get_current_user, require_admin, check_rate_limit, record_login_attempt,
    log_audit, get_client_ip
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _user_to_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        role=user.role.name,
        is_active=user.is_active,
        last_login_at=user.last_login_at,
        last_activity_at=user.last_activity_at,
        created_at=user.created_at,
    )


@router.get("/setup-status")
def setup_status(db: Session = Depends(get_db)):
    """Check if initial admin account has been created."""
    user_count = db.query(User).count()
    return {"needs_setup": user_count == 0}


@router.post("/setup-admin", response_model=TokenResponse)
def setup_initial_admin(payload: SetupAdminRequest, request: Request, db: Session = Depends(get_db)):
    """One-time setup to create the first Admin account when database is empty."""
    if db.query(User).count() > 0:
        raise HTTPException(status_code=400, detail="Initial setup already completed.")

    admin_role = db.query(Role).filter(Role.name == "ADMIN").first()
    if not admin_role:
        admin_role = Role(name="ADMIN", description="Full system administrator")
        db.add(admin_role)
        db.flush()

    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    if not staff_role:
        db.add(Role(name="STAFF", description="Sales & telecalling staff"))
        db.flush()

    user = User(
        username=payload.username.strip().lower(),
        full_name=payload.full_name.strip(),
        email=payload.email,
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        role_id=admin_role.id,
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
        last_activity_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    log_audit(db, user.id, "SETUP_ADMIN", "User", user.id, "Initial admin created", get_client_ip(request))
    token = create_access_token(user.id, user.username, "ADMIN")
    return TokenResponse(access_token=token, user=_user_to_out(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = get_client_ip(request)
    username = payload.username.strip().lower()
    check_rate_limit(client_ip, username)

    user = db.query(User).filter(User.username == username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        record_login_attempt(client_ip, username)
        log_audit(db, None, "LOGIN_FAILED", "User", username, "Invalid credentials", client_ip)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been disabled by Admin.")

    user.last_login_at = datetime.now(timezone.utc)
    user.last_activity_at = datetime.now(timezone.utc)
    db.commit()

    log_audit(db, user.id, "LOGIN_SUCCESS", "User", user.id, f"Role: {user.role.name}", client_ip)
    token = create_access_token(user.id, user.username, user.role.name)
    return TokenResponse(access_token=token, user=_user_to_out(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return _user_to_out(current_user)


@router.post("/impersonate/{user_id}", response_model=TokenResponse)
def impersonate_staff(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Allow Admin to switch into a staff member's full dashboard view without needing their password."""
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    if not target.is_active:
        raise HTTPException(status_code=400, detail="Cannot switch into a disabled account.")

    log_audit(
        db, admin.id, "IMPERSONATE_USER", "User", target.id,
        f"Admin @{admin.username} switched to view @{target.username}", get_client_ip(request)
    )
    token = create_access_token(target.id, target.username, target.role.name)
    return TokenResponse(access_token=token, user=_user_to_out(target))
