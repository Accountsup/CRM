from datetime import date, datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database.session import get_db
from app.models.models import FollowUp, Lead, User
from app.schemas.schemas import FollowUpCreate, FollowUpUpdate
from app.security.auth import get_current_user

router = APIRouter(prefix="/api/followups", tags=["Follow-ups"])


@router.get("")
def list_followups(
    filter_type: Optional[str] = None,  # today, upcoming, overdue, completed
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(FollowUp).join(Lead, FollowUp.lead_id == Lead.id)
    if current_user.role.name != "ADMIN":
        query = query.filter(FollowUp.assigned_to_id == current_user.id)

    today = date.today()
    if filter_type == "today":
        query = query.filter(FollowUp.followup_date == today, FollowUp.is_completed == False)
    elif filter_type == "upcoming":
        query = query.filter(FollowUp.followup_date > today, FollowUp.is_completed == False)
    elif filter_type == "overdue":
        query = query.filter(FollowUp.followup_date < today, FollowUp.is_completed == False)
    elif filter_type == "completed":
        query = query.filter(FollowUp.is_completed == True)

    items = query.order_by(FollowUp.followup_date.asc()).all()
    return [
        {
            "id": f.id,
            "lead_id": f.lead_id,
            "customer_name": f.lead.customer_name if f.lead else "",
            "mobile_number": f.lead.mobile_number if f.lead else "",
            "assigned_to_id": f.assigned_to_id,
            "followup_date": f.followup_date,
            "followup_time": f.followup_time,
            "followup_type": f.followup_type,
            "remarks": f.remarks,
            "is_completed": f.is_completed,
            "completed_at": f.completed_at,
        }
        for f in items
    ]


@router.post("", status_code=201)
def create_followup(payload: FollowUpCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    lead = db.query(Lead).filter(Lead.id == payload.lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    if current_user.role.name != "ADMIN" and lead.assigned_to_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this lead.")

    fu = FollowUp(
        lead_id=lead.id,
        assigned_to_id=lead.assigned_to_id or current_user.id,
        followup_date=payload.followup_date,
        followup_time=payload.followup_time,
        followup_type=payload.followup_type,
        remarks=payload.remarks,
        created_by_id=current_user.id,
    )
    lead.next_followup_date = payload.followup_date
    lead.next_followup_time = payload.followup_time
    db.add(fu)
    db.commit()
    db.refresh(fu)
    return {"id": fu.id, "message": "Follow-up scheduled."}


@router.patch("/{followup_id}")
def update_followup(followup_id: int, payload: FollowUpUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    fu = db.query(FollowUp).filter(FollowUp.id == followup_id).first()
    if not fu:
        raise HTTPException(status_code=404, detail="Follow-up not found.")
    if current_user.role.name != "ADMIN" and fu.assigned_to_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(fu, k, v)
    if payload.is_completed is True and not fu.completed_at:
        fu.completed_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Follow-up updated."}
