from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from typing import List
from app.database.session import get_db
from app.models.models import User, Role
from app.schemas.schemas import UserCreate, UserUpdate, ResetPasswordRequest, UserOut
from app.security.auth import require_admin, hash_password, log_audit, get_client_ip
from app.api.auth import _user_to_out

router = APIRouter(prefix="/api/users", tags=["Staff Management"])


@router.get("", response_model=List[UserOut])
def list_users(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    users = db.query(User).order_by(User.id.asc()).all()
    return [_user_to_out(u) for u in users]


@router.post("", response_model=UserOut, status_code=201)
def create_user(payload: UserCreate, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    username = payload.username.strip().lower()
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=400, detail="Username already exists.")

    role = db.query(Role).filter(Role.name == payload.role).first()
    if not role:
        role = Role(name=payload.role, description=f"{payload.role} role")
        db.add(role)
        db.flush()

    user = User(
        username=username,
        full_name=payload.full_name.strip(),
        email=payload.email,
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    log_audit(db, admin.id, "CREATE_USER", "User", user.id, f"Created {username} ({payload.role})", get_client_ip(request))
    return _user_to_out(user)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, payload: UserUpdate, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.email is not None:
        user.email = payload.email
    if payload.phone is not None:
        user.phone = payload.phone
    if payload.is_active is not None:
        if user.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="You cannot disable your own Admin account.")
        user.is_active = payload.is_active

    db.commit()
    db.refresh(user)
    log_audit(db, admin.id, "UPDATE_USER", "User", user.id, f"Updated user {user.username}", get_client_ip(request))
    return _user_to_out(user)


@router.post("/{user_id}/reset-password")
def reset_password(user_id: int, payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    log_audit(db, admin.id, "RESET_PASSWORD", "User", user.id, f"Password reset for {user.username}", get_client_ip(request))
    return {"message": "Password reset successfully."}
