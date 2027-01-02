from datetime import date, datetime, time, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload
from app.database.session import get_db
from app.models.models import FollowUp, Lead, LeadRemark, User
from app.schemas.schemas import FollowUpCreate, FollowUpUpdate, FollowUpRemarkComplete
from app.security.auth import get_current_user, get_advisor_ui_config_dict
from app.utils.time_utils import IST, ist_now, ist_today, mask_phone

router = APIRouter(prefix="/api/followups", tags=["Follow-ups"])


def _normalize_minute(t: Optional[time]) -> Optional[time]:
    if t is None:
        return None
    return time(t.hour, t.minute, 0)


def _format_time_12h(t: time) -> str:
    ampm = "PM" if t.hour >= 12 else "AM"
    h12 = 12 if t.hour % 12 == 0 else t.hour % 12
    return f"{h12:02d}:{t.minute:02d} {ampm}"


def _find_slot_conflict(
    db: Session,
    user_id: int,
    target_date: date,
    target_time: Optional[time],
    exclude_id: Optional[int] = None,
) -> Optional[FollowUp]:
    """Return an existing pending FollowUp for the same advisor at the same date & HH:MM, if any."""
    if target_time is None:
        return None
    norm = _normalize_minute(target_time)
    query = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .filter(
            FollowUp.assigned_to_id == user_id,
            FollowUp.followup_date == target_date,
            FollowUp.is_completed == False,
            FollowUp.followup_time.isnot(None),
        )
    )
    if exclude_id is not None:
        query = query.filter(FollowUp.id != exclude_id)
    for row in query.all():
        if row.followup_time and row.followup_time.hour == norm.hour and row.followup_time.minute == norm.minute:
            return row
    return None


def _conflict_message(conflict: FollowUp, target_date: date, target_time: time) -> str:
    name = conflict.lead.customer_name if conflict.lead and conflict.lead.customer_name else "another lead"
    date_label = target_date.strftime("%d %b %Y")
    time_label = _format_time_12h(target_time)
    return (
        f"You already have a follow-up scheduled on {date_label} at {time_label} "
        f"with {name}. Only one follow-up is allowed per time slot — please choose a different time."
    )


def _resolve_slot_owner_id(db: Session, current_user: User, lead_id: Optional[int]) -> int:
    if lead_id is not None and current_user.role.name == "ADMIN":
        lead = db.query(Lead).filter(Lead.id == lead_id).first()
        if lead and lead.assigned_to_id:
            return lead.assigned_to_id
    return current_user.id


@router.get("/booked-slots")
def get_booked_slots(
    followup_date: date,
    exclude_id: Optional[int] = None,
    lead_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    owner_id = _resolve_slot_owner_id(db, current_user, lead_id)
    query = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .filter(
            FollowUp.assigned_to_id == owner_id,
            FollowUp.followup_date == followup_date,
            FollowUp.is_completed == False,
            FollowUp.followup_time.isnot(None),
        )
    )
    if exclude_id is not None:
        query = query.filter(FollowUp.id != exclude_id)
    rows = query.order_by(FollowUp.followup_time.asc()).all()
    return {
        "date": followup_date.isoformat(),
        "slots": [
            {
                "id": r.id,
                "time": f"{r.followup_time.hour:02d}:{r.followup_time.minute:02d}",
                "customer_name": r.lead.customer_name if r.lead else "Scheduled Lead",
            }
            for r in rows
            if r.followup_time is not None
        ],
    }


@router.get("/due")
def get_due_followups(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return follow-ups assigned to the current user that are due RIGHT NOW (today IST, time <= now)."""
    now_ist = ist_now()
    today = now_ist.date()
    is_admin = current_user.role.name == "ADMIN"
    should_mask = (not is_admin) and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))

    rows = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .join(Lead, FollowUp.lead_id == Lead.id)
        .filter(
            FollowUp.assigned_to_id == current_user.id,
            FollowUp.followup_date == today,
            FollowUp.is_completed == False,
            FollowUp.followup_time.isnot(None),
        )
        .order_by(FollowUp.followup_time.asc(), FollowUp.id.asc())
        .all()
    )

    due_items = []
    next_due_in_ms: Optional[int] = None
    now_hm = (now_ist.hour, now_ist.minute)

    for f in rows:
        if f.followup_time is None:
            continue
        ft_hm = (f.followup_time.hour, f.followup_time.minute)
        if ft_hm <= now_hm:
            due_items.append(
                {
                    "id": f.id,
                    "lead_id": f.lead_id,
                    "customer_name": f.lead.customer_name if f.lead else "",
                    "mobile_number": mask_phone(f.lead.mobile_number) if (should_mask and f.lead) else (f.lead.mobile_number if f.lead else ""),
                    "followup_date": f.followup_date.isoformat(),
                    "followup_time": f"{f.followup_time.hour:02d}:{f.followup_time.minute:02d}",
                    "followup_type": f.followup_type,
                    "remarks": f.remarks,
                }
            )
        else:
            target_dt = datetime(
                today.year, today.month, today.day,
                f.followup_time.hour, f.followup_time.minute, 0,
                tzinfo=IST,
            )
            diff_ms = max(1000, int((target_dt - now_ist).total_seconds() * 1000))
            if next_due_in_ms is None or diff_ms < next_due_in_ms:
                next_due_in_ms = diff_ms

    return {
        "server_now_ist": now_ist.isoformat(),
        "due": due_items,
        "next_due_in_ms": next_due_in_ms,
    }


@router.get("")
def list_followups(
    filter_type: Optional[str] = None,  # today, upcoming, overdue, completed
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    is_admin = current_user.role.name == "ADMIN"
    should_mask = (not is_admin) and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))
    query = (
        db.query(FollowUp)
        .options(
            joinedload(FollowUp.assigned_to),
            joinedload(FollowUp.lead).joinedload(Lead.assigned_to),
        )
        .join(Lead, FollowUp.lead_id == Lead.id)
    )
    if not is_admin:
        query = query.filter(FollowUp.assigned_to_id == current_user.id)

    today = ist_today()
    if filter_type == "today":
        query = query.filter(FollowUp.followup_date == today, FollowUp.is_completed == False)
    elif filter_type == "upcoming":
        query = query.filter(FollowUp.followup_date > today, FollowUp.is_completed == False)
    elif filter_type == "overdue":
        query = query.filter(FollowUp.followup_date < today, FollowUp.is_completed == False)
    elif filter_type == "completed":
        query = query.filter(FollowUp.is_completed == True)

    items = query.order_by(FollowUp.followup_date.asc(), FollowUp.followup_time.asc().nullslast()).all()
    return [
        {
            "id": f.id,
            "lead_id": f.lead_id,
            "customer_name": f.lead.customer_name if f.lead else "",
            "mobile_number": mask_phone(f.lead.mobile_number) if (should_mask and f.lead) else (f.lead.mobile_number if f.lead else ""),
            "assigned_to_id": f.assigned_to_id,
            "assigned_to_name": f.assigned_to.full_name if f.assigned_to else (f.lead.assigned_to.full_name if f.lead and f.lead.assigned_to else ""),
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
async def create_followup(payload: FollowUpCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    from app.websocket.manager import manager

    lead = db.query(Lead).filter(Lead.id == payload.lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    if current_user.role.name != "ADMIN" and lead.assigned_to_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this lead.")

    target_user_id = lead.assigned_to_id or current_user.id
    norm_time = _normalize_minute(payload.followup_time)
    conflict = _find_slot_conflict(db, target_user_id, payload.followup_date, norm_time)
    if conflict and norm_time is not None:
        raise HTTPException(status_code=409, detail=_conflict_message(conflict, payload.followup_date, norm_time))

    fu = FollowUp(
        lead_id=lead.id,
        assigned_to_id=target_user_id,
        followup_date=payload.followup_date,
        followup_time=norm_time,
        followup_type=payload.followup_type,
        remarks=payload.remarks,
        created_by_id=current_user.id,
    )
    lead.next_followup_date = payload.followup_date
    lead.next_followup_time = norm_time
    if lead.lead_status in ("New", "Not Contacted", "Contacted"):
        lead.lead_status = "Call Back"
    db.add(fu)
    db.commit()
    db.refresh(fu)

    await manager.send_call_request(target_user_id, {
        "event": "FOLLOWUP_REMINDER",
        "customer_name": lead.customer_name,
        "phone_number": lead.mobile_number,
        "followup_date": payload.followup_date.isoformat(),
        "followup_time": norm_time.strftime("%H:%M") if norm_time else "",
        "remarks": payload.remarks or "Scheduled Callback",
    })
    return {"id": fu.id, "message": "Callback scheduled."}


@router.post("/{followup_id}/complete-with-remark")
def complete_followup_with_remark(
    followup_id: int,
    payload: FollowUpRemarkComplete,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    fu = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .filter(FollowUp.id == followup_id)
        .first()
    )
    if not fu:
        raise HTTPException(status_code=404, detail="Follow-up not found.")
    if current_user.role.name != "ADMIN" and fu.assigned_to_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    clean_remark = payload.remark.strip()
    if len(clean_remark) < 3:
        raise HTTPException(status_code=400, detail="Please enter a meaningful remark (at least 3 characters).")

    owner_id = fu.assigned_to_id or current_user.id
    new_fu: Optional[FollowUp] = None
    norm_resched_time = _normalize_minute(payload.reschedule_time)

    if payload.reschedule_date is not None:
        if norm_resched_time is None:
            raise HTTPException(status_code=400, detail="Please select a time for the rescheduled follow-up.")
        now_ist = ist_now()
        today = now_ist.date()
        if payload.reschedule_date < today:
            raise HTTPException(status_code=400, detail="Please choose today or a future date for the rescheduled follow-up.")
        if payload.reschedule_date == today and (norm_resched_time.hour, norm_resched_time.minute) <= (now_ist.hour, now_ist.minute):
            raise HTTPException(status_code=400, detail="Please choose a future time slot today for the rescheduled follow-up.")
        conflict = _find_slot_conflict(db, owner_id, payload.reschedule_date, norm_resched_time, exclude_id=fu.id)
        if conflict:
            raise HTTPException(status_code=409, detail=_conflict_message(conflict, payload.reschedule_date, norm_resched_time))

    # Save remark on the FollowUp (preserving original reason) and on the Lead timeline
    prev_note = (fu.remarks or "").strip()
    fu.remarks = f"{prev_note} | Follow-up remark: {clean_remark}" if prev_note else clean_remark
    fu.is_completed = True
    fu.completed_at = datetime.now(timezone.utc)

    db.add(LeadRemark(
        lead_id=fu.lead_id,
        user_id=current_user.id,
        remark=f"[Follow-up] {clean_remark}",
    ))
    if fu.lead:
        fu.lead.last_contact_date = datetime.now(timezone.utc)
        fu.lead.remarks = clean_remark

    if payload.reschedule_date is not None and norm_resched_time is not None:
        new_fu = FollowUp(
            lead_id=fu.lead_id,
            assigned_to_id=owner_id,
            followup_date=payload.reschedule_date,
            followup_time=norm_resched_time,
            followup_type=payload.followup_type or fu.followup_type or "Phone Call",
            remarks=clean_remark,
            created_by_id=current_user.id,
        )
        db.add(new_fu)
        if fu.lead:
            fu.lead.next_followup_date = payload.reschedule_date
            fu.lead.next_followup_time = norm_resched_time
            if fu.lead.lead_status in ("New", "Not Contacted", "Contacted"):
                fu.lead.lead_status = "Call Back"

    db.commit()
    return {
        "message": "Follow-up remark saved and rescheduled." if new_fu else "Follow-up remark saved and completed.",
        "rescheduled_id": new_fu.id if new_fu else None,
    }


@router.patch("/{followup_id}")
def update_followup(followup_id: int, payload: FollowUpUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    fu = (
        db.query(FollowUp)
        .options(joinedload(FollowUp.lead))
        .filter(FollowUp.id == followup_id)
        .first()
    )
    if not fu:
        raise HTTPException(status_code=404, detail="Follow-up not found.")
    if current_user.role.name != "ADMIN" and fu.assigned_to_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized.")

    data = payload.model_dump(exclude_unset=True)
    if "followup_time" in data:
        data["followup_time"] = _normalize_minute(data["followup_time"])

    target_date = data.get("followup_date", fu.followup_date)
    target_time = data.get("followup_time", fu.followup_time)
    target_completed = data.get("is_completed", fu.is_completed)

    slot_changed = (
        target_date != fu.followup_date
        or _normalize_minute(target_time) != _normalize_minute(fu.followup_time)
        or (fu.is_completed is True and target_completed is False)
    )
    if slot_changed and target_completed is False and target_time is not None and fu.assigned_to_id is not None:
        norm_target_time = _normalize_minute(target_time)
        conflict = _find_slot_conflict(db, fu.assigned_to_id, target_date, norm_target_time, exclude_id=fu.id)
        if conflict and norm_target_time is not None:
            raise HTTPException(status_code=409, detail=_conflict_message(conflict, target_date, norm_target_time))

    for k, v in data.items():
        setattr(fu, k, v)
    if payload.is_completed is True and not fu.completed_at:
        fu.completed_at = datetime.now(timezone.utc)
    if payload.is_completed is False:
        fu.completed_at = None
    # Keep parent Lead's next_followup_date/time in sync when rescheduled
    if fu.lead and ("followup_date" in data or "followup_time" in data):
        if "followup_date" in data:
            fu.lead.next_followup_date = fu.followup_date
        if "followup_time" in data:
            fu.lead.next_followup_time = fu.followup_time
    db.commit()
    return {"message": "Follow-up updated."}
