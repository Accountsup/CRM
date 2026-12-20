import csv
import io
from datetime import date, datetime, timedelta, timezone
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database.session import get_db
from app.models.models import Lead, FollowUp, CallRequest, CallLog, User, Role
from app.security.auth import get_current_user, require_admin
from app.websocket.manager import manager

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


def _fmt_hhmmss(seconds: int) -> str:
    s = max(0, int(seconds or 0))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def _build_staff_activity(db: Session) -> list[dict]:
    today = date.today()
    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)
    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    staff_users = db.query(User).filter(User.role_id == staff_role.id).all() if staff_role else []
    rows = []
    for u in staff_users:
        u_leads = db.query(Lead).filter(Lead.assigned_to_id == u.id).count()
        u_calls_q = db.query(CallRequest).filter(CallRequest.staff_id == u.id, CallRequest.requested_at >= today_start)
        u_calls = u_calls_q.count()
        u_talk_sec = (
            db.query(func.coalesce(func.sum(CallRequest.duration_seconds), 0))
            .filter(CallRequest.staff_id == u.id, CallRequest.requested_at >= today_start)
            .scalar()
        ) or 0
        u_pending_fu = db.query(FollowUp).filter(FollowUp.assigned_to_id == u.id, FollowUp.is_completed == False).count()
        u_converted = db.query(Lead).filter(Lead.assigned_to_id == u.id, Lead.lead_status.in_(["Converted", "Success"])).count()
        rows.append({
            "id": u.id,
            "full_name": u.full_name,
            "username": u.username,
            "assigned_leads": u_leads,
            "calls_today": u_calls,
            "talk_time_seconds": int(u_talk_sec),
            "talk_time_formatted": _fmt_hhmmss(int(u_talk_sec)),
            "pending_followups": u_pending_fu,
            "converted_leads": u_converted,
            "last_activity": u.last_activity_at,
            "device_online": manager.is_user_online(u.id),
            "is_active": u.is_active,
        })
    return rows


@router.get("/admin/report/csv")
def export_daily_report_csv(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    rows = _build_staff_activity(db)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Employee Name", "Username", "Assigned Leads", "Calls Today", "Talk Time (HH:MM:SS)", "Pending Follow-ups", "Converted", "Device Online"])
    for r in rows:
        writer.writerow([
            r["full_name"],
            r["username"],
            r["assigned_leads"],
            r["calls_today"],
            r["talk_time_formatted"],
            r["pending_followups"],
            r["converted_leads"],
            "Online" if r["device_online"] else "Offline",
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=mo_crm_daily_report_{date.today().isoformat()}.csv"},
    )


@router.get("/admin")
def admin_dashboard(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    today = date.today()
    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)

    opened_statuses = {"Account Opened", "Converted", "Success"}
    all_leads_rows = db.query(Lead).all()

    crm_leads = [
        l for l in all_leads_rows
        if l.lead_source not in ("Phone Sync", "Direct Dial") and l.lead_status not in opened_statuses
    ]
    total_leads = len(crm_leads)
    contact_list_count = sum(
        1 for l in all_leads_rows
        if l.lead_source == "Phone Sync" and not l.customer_name.startswith("Unknown (")
    )
    unassigned_leads = sum(1 for l in all_leads_rows if l.assigned_to_id is None)
    assigned_leads = sum(1 for l in crm_leads if l.assigned_to_id is not None)
    leads_added_today = sum(
        1 for l in crm_leads
        if l.created_at and (l.created_at.replace(tzinfo=timezone.utc) if l.created_at.tzinfo is None else l.created_at) >= today_start
    )
    total_calls = db.query(CallRequest).count()
    calls_today = db.query(CallRequest).filter(CallRequest.requested_at >= today_start).count()
    pending_callbacks = db.query(FollowUp).filter(FollowUp.is_completed == False).count()
    followups_due_today = db.query(FollowUp).filter(FollowUp.followup_date == today, FollowUp.is_completed == False).count()
    overdue_followups = db.query(FollowUp).filter(FollowUp.followup_date < today, FollowUp.is_completed == False).count()
    hot_leads = sum(1 for l in all_leads_rows if l.lead_status == "Hot Lead")
    converted_leads = sum(1 for l in all_leads_rows if l.lead_status in opened_statuses)
    conversion_rate = round((converted_leads / (total_leads + converted_leads)) * 100, 1) if (total_leads + converted_leads) > 0 else 0.0

    avg_dur = (
        db.query(func.avg(CallRequest.duration_seconds))
        .filter(CallRequest.duration_seconds > 0)
        .scalar()
    )
    avg_call_duration_seconds = int(round(float(avg_dur))) if avg_dur else 0

    # Weekly daily call volume (last 7 days)
    daily_calls = []
    for days_ago in range(6, -1, -1):
        d = today - timedelta(days=days_ago)
        d_start = datetime.combine(d, datetime.min.time()).replace(tzinfo=timezone.utc)
        d_end = d_start + timedelta(days=1)
        cnt = (
            db.query(CallRequest)
            .filter(CallRequest.requested_at >= d_start, CallRequest.requested_at < d_end)
            .count()
        )
        daily_calls.append({"name": d.strftime("%a"), "date": d.isoformat(), "calls": cnt})

    # Charts
    source_rows = db.query(Lead.lead_source, func.count(Lead.id)).group_by(Lead.lead_source).all()
    status_rows = db.query(Lead.lead_status, func.count(Lead.id)).group_by(Lead.lead_status).all()
    outcome_rows = db.query(CallLog.outcome, func.count(CallLog.id)).group_by(CallLog.outcome).all()
    staff_activity = _build_staff_activity(db)
    active_staff = sum(1 for s in staff_activity if s["is_active"])

    return {
        "cards": {
            "total_leads": total_leads,
            "contact_list": contact_list_count,
            "total_calls": total_calls,
            "unassigned_leads": unassigned_leads,
            "assigned_leads": assigned_leads,
            "leads_added_today": leads_added_today,
            "calls_today": calls_today,
            "pending_callbacks": pending_callbacks,
            "followups_due_today": followups_due_today,
            "overdue_followups": overdue_followups,
            "hot_leads": hot_leads,
            "converted_leads": converted_leads,
            "active_staff": active_staff,
            "conversion_rate": conversion_rate,
            "avg_call_duration_seconds": avg_call_duration_seconds,
            "avg_call_duration_formatted": _fmt_hhmmss(avg_call_duration_seconds),
        },
        "charts": {
            "daily_calls": daily_calls,
            "dispositions": [{"name": r[0] or "Unknown", "value": r[1]} for r in outcome_rows],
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


@router.get("/sidebar-counts")
def sidebar_counts(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    is_admin = current_user.role.name == "ADMIN"
    lead_q = db.query(Lead)
    call_q = db.query(CallRequest)
    if not is_admin:
        lead_q = lead_q.filter(Lead.assigned_to_id == current_user.id)
        call_q = call_q.filter(CallRequest.staff_id == current_user.id)

    all_leads = lead_q.all()
    opened_statuses = {"Account Opened", "Converted", "Success"}
    mid_journey_statuses = {
        "Contacted", "Interested", "Follow-up Required", "Call Back",
        "Meeting Scheduled", "Onboarding", "No Response", "Busy", "Switched Off",
    }

    if is_admin:
        my_leads_count = sum(
            1 for l in all_leads
            if l.lead_source not in ("Phone Sync", "Direct Dial") and l.lead_status not in opened_statuses
        )
    else:
        my_leads_count = sum(
            1 for l in all_leads
            if l.lead_source not in ("Phone Sync", "Direct Dial") and l.lead_status in ("New", "Not Contacted")
        )

    contacts_count = sum(
        1 for l in all_leads
        if l.lead_source == "Phone Sync" and not l.customer_name.startswith("Unknown (")
    )
    unassigned_count = sum(1 for l in all_leads if l.assigned_to_id is None)
    fu_q = db.query(FollowUp).filter(FollowUp.is_completed == False)
    if not is_admin:
        fu_q = fu_q.filter(FollowUp.assigned_to_id == current_user.id)
    followups_count = fu_q.count()
    hot_count = sum(1 for l in all_leads if l.lead_status == "Hot Lead")
    opened_count = sum(1 for l in all_leads if l.lead_status in opened_statuses)
    calls_count = call_q.count()

    return {
        "leads": my_leads_count,
        "contacts": contacts_count,
        "calls": calls_count,
        "unassigned": unassigned_count,
        "followups": followups_count,
        "hot": hot_count,
        "account_opened": opened_count,
    }
