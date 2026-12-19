from datetime import date, datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database.session import get_db
from app.models.models import Lead, FollowUp, CallRequest, User, Role
from app.security.auth import get_current_user, require_admin
from app.websocket.manager import manager

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/admin")
def admin_dashboard(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    today = date.today()
    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)

    total_leads = db.query(Lead).count()
    unassigned_leads = db.query(Lead).filter(Lead.assigned_to_id.is_(None)).count()
    assigned_leads = db.query(Lead).filter(Lead.assigned_to_id.isnot(None)).count()
    leads_added_today = db.query(Lead).filter(Lead.created_at >= today_start).count()
    calls_today = db.query(CallRequest).filter(CallRequest.requested_at >= today_start).count()
    followups_due_today = db.query(FollowUp).filter(FollowUp.followup_date == today, FollowUp.is_completed == False).count()
    overdue_followups = db.query(FollowUp).filter(FollowUp.followup_date < today, FollowUp.is_completed == False).count()
    hot_leads = db.query(Lead).filter(Lead.lead_status == "Hot Lead").count()
    converted_leads = db.query(Lead).filter(Lead.lead_status.in_(["Converted", "Success"])).count()

    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    staff_users = db.query(User).filter(User.role_id == staff_role.id).all() if staff_role else []
    active_staff = sum(1 for u in staff_users if u.is_active)

    # Charts
    source_rows = db.query(Lead.lead_source, func.count(Lead.id)).group_by(Lead.lead_source).all()
    status_rows = db.query(Lead.lead_status, func.count(Lead.id)).group_by(Lead.lead_status).all()

    staff_activity = []
    for u in staff_users:
        u_leads = db.query(Lead).filter(Lead.assigned_to_id == u.id).count()
        u_calls = db.query(CallRequest).filter(CallRequest.staff_id == u.id, CallRequest.requested_at >= today_start).count()
        u_pending_fu = db.query(FollowUp).filter(FollowUp.assigned_to_id == u.id, FollowUp.is_completed == False).count()
        u_converted = db.query(Lead).filter(Lead.assigned_to_id == u.id, Lead.lead_status.in_(["Converted", "Success"])).count()
        staff_activity.append({
            "id": u.id,
            "full_name": u.full_name,
            "username": u.username,
            "assigned_leads": u_leads,
            "calls_today": u_calls,
            "pending_followups": u_pending_fu,
            "converted_leads": u_converted,
            "last_activity": u.last_activity_at,
            "device_online": manager.is_user_online(u.id),
            "is_active": u.is_active,
        })

    return {
        "cards": {
            "total_leads": total_leads,
            "unassigned_leads": unassigned_leads,
            "assigned_leads": assigned_leads,
            "leads_added_today": leads_added_today,
            "calls_today": calls_today,
            "followups_due_today": followups_due_today,
            "overdue_followups": overdue_followups,
            "hot_leads": hot_leads,
            "converted_leads": converted_leads,
            "active_staff": active_staff,
        },
        "charts": {
            "lead_sources": [{"name": r[0], "value": r[1]} for r in source_rows],
            "lead_statuses": [{"name": r[0], "value": r[1]} for r in status_rows],
            "staff_allocation": [{"name": s["full_name"], "leads": s["assigned_leads"], "calls": s["calls_today"]} for s in staff_activity],
        },
        "staff_activity": staff_activity,
    }


def _build_staff_dashboard(db: Session, user_id: int) -> dict:
    today = date.today()
    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)

    my_leads = db.query(Lead).filter(Lead.assigned_to_id == user_id)
    return {
        "cards": {
            "my_total_leads": my_leads.count(),
            "new_leads": my_leads.filter(Lead.lead_status == "New").count(),
            "interested_leads": my_leads.filter(Lead.lead_status == "Interested").count(),
            "hot_leads": my_leads.filter(Lead.lead_status == "Hot Lead").count(),
            "followups_today": db.query(FollowUp).filter(FollowUp.assigned_to_id == user_id, FollowUp.followup_date == today, FollowUp.is_completed == False).count(),
            "overdue_followups": db.query(FollowUp).filter(FollowUp.assigned_to_id == user_id, FollowUp.followup_date < today, FollowUp.is_completed == False).count(),
            "calls_today": db.query(CallRequest).filter(CallRequest.staff_id == user_id, CallRequest.requested_at >= today_start).count(),
            "converted_leads": my_leads.filter(Lead.lead_status.in_(["Converted", "Success"])).count(),
        },
        "device_online": manager.is_user_online(user_id),
    }


@router.get("/staff")
def staff_dashboard(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _build_staff_dashboard(db, current_user.id)


@router.get("/staff/{staff_id}")
def admin_view_staff_dashboard(staff_id: int, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    staff = db.query(User).filter(User.id == staff_id).first()
    if not staff:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Staff member not found.")
    result = _build_staff_dashboard(db, staff.id)
    result["staff"] = {"id": staff.id, "full_name": staff.full_name, "username": staff.username}
    return result
