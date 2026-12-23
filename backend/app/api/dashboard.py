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
IST = timezone(timedelta(hours=5, minutes=30))


def _ist_today_start_utc() -> datetime:
    now_ist = datetime.now(IST)
    start_ist = datetime(now_ist.year, now_ist.month, now_ist.day, 0, 0, 0, tzinfo=IST)
    return start_ist.astimezone(timezone.utc)


def _fmt_hhmmss(seconds: int) -> str:
    s = max(0, int(seconds or 0))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def _build_staff_activity(db: Session) -> list[dict]:
    today = date.today()
    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)
    opened_statuses = ["Account Opened", "Converted", "Success"]
    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    admin_role = db.query(Role).filter(Role.name == "ADMIN").first()
    all_users = db.query(User).order_by(User.id.asc()).all()
    rows = []
    for u in all_users:
        is_staff = bool(staff_role and u.role_id == staff_role.id)
        is_admin = bool(admin_role and u.role_id == admin_role.id)
        if not is_staff and not is_admin:
            continue
        u_leads = db.query(Lead).filter(Lead.assigned_to_id == u.id).count()
        u_calls_q = db.query(CallRequest).filter(CallRequest.staff_id == u.id, CallRequest.requested_at >= today_start)
        u_calls = u_calls_q.count()
        u_total_calls = db.query(CallRequest).filter(CallRequest.staff_id == u.id).count()
        u_online = manager.is_user_online(u.id)
        # Only include ADMIN in Advisor Performance when they actually have calls, leads, or an active paired device
        if is_admin and not (u_calls > 0 or u_total_calls > 0 or u_online):
            continue
        u_talk_sec = (
            db.query(func.coalesce(func.sum(CallRequest.duration_seconds), 0))
            .filter(CallRequest.staff_id == u.id, CallRequest.requested_at >= today_start)
            .scalar()
        ) or 0
        u_pending_fu = db.query(FollowUp).filter(FollowUp.assigned_to_id == u.id, FollowUp.is_completed == False).count()
        u_converted = db.query(Lead).filter(Lead.assigned_to_id == u.id, Lead.lead_status.in_(opened_statuses)).count()
        rows.append({
            "id": u.id,
            "full_name": u.full_name,
            "username": u.username,
            "role": "ADMIN" if is_admin else "ADVISOR",
            "assigned_leads": u_leads,
            "calls_today": u_calls,
            "talk_time_seconds": int(u_talk_sec),
            "talk_time_formatted": _fmt_hhmmss(int(u_talk_sec)),
            "pending_followups": u_pending_fu,
            "converted_leads": u_converted,
            "last_activity": u.last_activity_at,
            "device_online": u_online,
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

    today_start = _ist_today_start_utc()
    talk_today_sec = (
        db.query(func.coalesce(func.sum(CallRequest.duration_seconds), 0))
        .filter(CallRequest.requested_at >= today_start)
        .scalar()
    ) or 0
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
            "talk_time_today_seconds": int(talk_today_sec),
            "talk_time_today_formatted": _fmt_hhmmss(int(talk_today_sec)),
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

    all_rows = db.query(Lead).filter(Lead.assigned_to_id == user_id).all()
    opened_statuses = {"Account Opened", "Converted", "Success"}
    others_statuses = {"Busy / Switched Off", "Not Reachable", "Call Cut", "Not Picked", "Regular Client", "Not Connected", "Not Contacted", "Busy", "Switched Off"}

    my_leads_count = sum(
        1 for l in all_rows
        if l.lead_source not in ("Phone Sync", "Direct Dial") and l.lead_status == "New"
    )
    contacts_count = sum(
        1 for l in all_rows
        if l.lead_source == "Phone Sync" and not l.customer_name.startswith("Unknown (")
    )
    interested_count = sum(1 for l in all_rows if l.lead_status == "Interested")
    not_interested_count = sum(1 for l in all_rows if l.lead_status == "Not Interested")
    others_count = sum(1 for l in all_rows if l.lead_status in others_statuses)
    opened_count = sum(1 for l in all_rows if l.lead_status in opened_statuses)
    followups_today = db.query(FollowUp).filter(
        FollowUp.assigned_to_id == user_id,
        FollowUp.followup_date == today,
        FollowUp.is_completed == False,
    ).count()
    followups_pending = db.query(FollowUp).filter(
        FollowUp.assigned_to_id == user_id,
        FollowUp.is_completed == False,
    ).count()
    overdue_followups = db.query(FollowUp).filter(
        FollowUp.assigned_to_id == user_id,
        FollowUp.followup_date < today,
        FollowUp.is_completed == False,
    ).count()
    calls_today = db.query(CallRequest).filter(
        CallRequest.staff_id == user_id,
        CallRequest.requested_at >= today_start,
    ).count()
    talk_today_sec = (
        db.query(func.coalesce(func.sum(CallRequest.duration_seconds), 0))
        .filter(CallRequest.staff_id == user_id, CallRequest.requested_at >= today_start)
        .scalar()
    ) or 0

    return {
        "cards": {
            "my_total_leads": my_leads_count,
            "new_leads": my_leads_count,
            "contact_list": contacts_count,
            "interested_leads": interested_count,
            "not_interested_leads": not_interested_count,
            "others_leads": others_count,
            "hot_leads": 0,
            "followups_today": followups_today,
            "followups_pending": followups_pending,
            "overdue_followups": overdue_followups,
            "calls_today": calls_today,
            "talk_time_seconds": int(talk_today_sec),
            "talk_time_formatted": _fmt_hhmmss(int(talk_today_sec)),
            "converted_leads": opened_count,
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
    others_statuses = {"Busy / Switched Off", "Not Reachable", "Call Cut", "Not Picked", "Regular Client", "Not Connected", "Not Contacted", "Busy", "Switched Off"}

    my_leads_count = sum(
        1 for l in all_leads
        if l.lead_source not in ("Phone Sync", "Direct Dial") and l.lead_status == "New"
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
    interested_count = sum(1 for l in all_leads if l.lead_status == "Interested")
    not_interested_count = sum(1 for l in all_leads if l.lead_status == "Not Interested")
    others_count = sum(1 for l in all_leads if l.lead_status in others_statuses)
    hot_count = sum(1 for l in all_leads if l.lead_status == "Hot Lead")
    opened_count = sum(1 for l in all_leads if l.lead_status in opened_statuses)
    calls_count = call_q.count()

    return {
        "leads": my_leads_count,
        "contacts": contacts_count,
        "calls": calls_count,
        "unassigned": unassigned_count,
        "followups": followups_count,
        "interested": interested_count,
        "not_interested": not_interested_count,
        "others": others_count,
        "hot": hot_count,
        "account_opened": opened_count,
    }


def _parse_iso_date(val: str | None) -> date:
    if not val:
        return date.today()
    try:
        return date.fromisoformat(val)
    except Exception:
        return date.today()


def _utc_bounds(start_d: date, end_d: date) -> tuple[datetime, datetime]:
    """Return [start_dt, end_dt_exclusive) in UTC covering 12:00 AM–11:59:59 PM IST for start_d..end_d."""
    s_ist = datetime(start_d.year, start_d.month, start_d.day, 0, 0, 0, tzinfo=IST)
    e_ist = datetime(end_d.year, end_d.month, end_d.day, 0, 0, 0, tzinfo=IST) + timedelta(days=1)
    return s_ist.astimezone(timezone.utc), e_ist.astimezone(timezone.utc)


@router.get("/activity")
def get_activity_analytics(
    mode: str = "week",
    date_str: str | None = None,
    step_hours: int = 1,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Interactive Month / Week (Mon-Sun) / Day (1h, 2h, 3h) call activity analytics.
    Synced with Call Disposition Breakdown and Advisor-wise calls for the exact selected period.
    Advisors strictly see only their own data.
    """
    import calendar

    is_admin = current_user.role.name == "ADMIN"
    anchor = _parse_iso_date(date_str)
    mode = mode.lower() if mode in ("month", "week", "day") else "week"
    step_hours = step_hours if step_hours in (1, 2, 3) else 1

    buckets = []
    if mode == "month":
        last_day = calendar.monthrange(anchor.year, anchor.month)[1]
        start_d = date(anchor.year, anchor.month, 1)
        end_d = date(anchor.year, anchor.month, last_day)
        label = start_d.strftime("%B %Y")

        # Split month into Weeks (1-7, 8-14, 15-21, 22-28, 29-end)
        week_num = 1
        cur = 1
        while cur <= last_day:
            w_end = min(cur + 6, last_day)
            ws = date(anchor.year, anchor.month, cur)
            we = date(anchor.year, anchor.month, w_end)
            ws_dt, we_dt = _utc_bounds(ws, we)
            q = db.query(CallRequest).filter(CallRequest.requested_at >= ws_dt, CallRequest.requested_at < we_dt)
            if not is_admin:
                q = q.filter(CallRequest.staff_id == current_user.id)
            buckets.append({
                "name": f"Week {week_num}",
                "range": f"{ws.strftime('%d %b')}–{we.strftime('%d %b')}",
                "calls": q.count(),
                "start_date": ws.isoformat(),
                "end_date": we.isoformat(),
                "drill_mode": "week",
                "drill_date": ws.isoformat(),
            })
            cur += 7
            week_num += 1
    elif mode == "day":
        start_d = anchor
        end_d = anchor
        label = anchor.strftime("%a, %d %b %Y")
        s_dt, e_dt = _utc_bounds(start_d, end_d)
        q = db.query(CallRequest).filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
        if not is_admin:
            q = q.filter(CallRequest.staff_id == current_user.id)
        day_calls = q.all()
        hour_counts: dict[int, int] = {}
        for c in day_calls:
            dt = c.requested_at
            if dt:
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                h = dt.astimezone(IST).hour
                b = (h // step_hours) * step_hours
                hour_counts[b] = hour_counts.get(b, 0) + 1
        for h in range(0, 24, step_hours):
            if step_hours == 1:
                slot_label = f"{h:02d}:00"
            else:
                slot_label = f"{h:02d}–{min(h + step_hours - 1, 23):02d}"
            buckets.append({
                "name": slot_label,
                "calls": hour_counts.get(h, 0),
                "start_date": anchor.isoformat(),
                "end_date": anchor.isoformat(),
            })
    else:
        # Week: Monday through Sunday
        monday = anchor - timedelta(days=anchor.weekday())
        sunday = monday + timedelta(days=6)
        start_d = monday
        end_d = sunday
        label = f"{monday.strftime('%d %b')} – {sunday.strftime('%d %b %Y')}"
        for i in range(7):
            d = monday + timedelta(days=i)
            ds_dt, de_dt = _utc_bounds(d, d)
            q = db.query(CallRequest).filter(CallRequest.requested_at >= ds_dt, CallRequest.requested_at < de_dt)
            if not is_admin:
                q = q.filter(CallRequest.staff_id == current_user.id)
            buckets.append({
                "name": d.strftime("%a"),
                "range": d.strftime("%d %b"),
                "calls": q.count(),
                "start_date": d.isoformat(),
                "end_date": d.isoformat(),
                "drill_mode": "day",
                "drill_date": d.isoformat(),
            })

    s_dt, e_dt = _utc_bounds(start_d, end_d)
    period_calls_q = db.query(CallRequest).filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    if not is_admin:
        period_calls_q = period_calls_q.filter(CallRequest.staff_id == current_user.id)
    total_calls = period_calls_q.count()

    # Dispositions for this exact period
    disp_q = (
        db.query(CallLog.outcome, func.count(CallLog.id))
        .join(CallRequest, CallLog.call_request_id == CallRequest.id)
        .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    )
    if not is_admin:
        disp_q = disp_q.filter(CallRequest.staff_id == current_user.id)
    disp_rows = disp_q.group_by(CallLog.outcome).all()
    dispositions = [{"name": r[0] or "Other", "value": r[1]} for r in disp_rows]

    # Advisor-wise calls for this exact period (Admin only)
    advisor_calls = []
    if is_admin:
        staff_role = db.query(Role).filter(Role.name == "STAFF").first()
        staff_users = db.query(User).filter(User.role_id == staff_role.id).all() if staff_role else []
        for u in staff_users:
            u_cnt = (
                db.query(CallRequest)
                .filter(
                    CallRequest.staff_id == u.id,
                    CallRequest.requested_at >= s_dt,
                    CallRequest.requested_at < e_dt,
                )
                .count()
            )
            u_talk = (
                db.query(func.coalesce(func.sum(CallRequest.duration_seconds), 0))
                .filter(
                    CallRequest.staff_id == u.id,
                    CallRequest.requested_at >= s_dt,
                    CallRequest.requested_at < e_dt,
                )
                .scalar()
            ) or 0
            advisor_calls.append({
                "id": u.id,
                "name": u.full_name,
                "calls": u_cnt,
                "talk_time_formatted": _fmt_hhmmss(int(u_talk)),
            })

    return {
        "mode": mode,
        "label": label,
        "anchor_date": anchor.isoformat(),
        "start_date": start_d.isoformat(),
        "end_date": end_d.isoformat(),
        "step_hours": step_hours,
        "total_calls": total_calls,
        "buckets": buckets,
        "dispositions": dispositions,
        "advisor_calls": advisor_calls,
    }


@router.get("/activity/calls")
def get_activity_calls(
    start_date: str,
    end_date: str,
    outcome: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Drill-down list of calls for a selected period and optional disposition outcome."""
    is_admin = current_user.role.name == "ADMIN"
    sd = _parse_iso_date(start_date)
    ed = _parse_iso_date(end_date)
    s_dt, e_dt = _utc_bounds(sd, ed)

    q = (
        db.query(CallRequest)
        .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    )
    if not is_admin:
        q = q.filter(CallRequest.staff_id == current_user.id)
    if outcome:
        q = q.join(CallLog, CallLog.call_request_id == CallRequest.id).filter(CallLog.outcome == outcome)

    rows = q.order_by(CallRequest.requested_at.desc()).limit(200).all()
    users_by_id = {u.id: u.full_name for u in db.query(User).all()}
    return [
        {
            "id": c.id,
            "customer_name": c.lead.customer_name if c.lead else c.customer_name,
            "phone_number": c.phone_number,
            "advisor_name": users_by_id.get(c.staff_id, "-"),
            "status": c.status,
            "outcome": c.call_log.outcome if c.call_log else "-",
            "remarks": c.call_log.remarks if c.call_log else "",
            "duration_formatted": _fmt_hhmmss(c.duration_seconds),
            "requested_at": c.requested_at,
        }
        for c in rows
    ]


@router.get("/talk-time")
def get_talk_time_analytics(
    mode: str = "week",
    date_str: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Callyzer-style Talk Time analytics using exact Android CallLog durations (IST 12 AM–11:59 PM)."""
    import calendar

    is_admin = current_user.role.name == "ADMIN"
    anchor = _parse_iso_date(date_str)
    mode = mode.lower() if mode in ("month", "week", "day") else "week"

    if mode == "month":
        last_day = calendar.monthrange(anchor.year, anchor.month)[1]
        start_d = date(anchor.year, anchor.month, 1)
        end_d = date(anchor.year, anchor.month, last_day)
        label = start_d.strftime("%B %Y")
    elif mode == "day":
        start_d = anchor
        end_d = anchor
        label = anchor.strftime("%a, %d %b %Y")
    else:
        monday = anchor - timedelta(days=anchor.weekday())
        sunday = monday + timedelta(days=6)
        start_d = monday
        end_d = sunday
        label = f"{monday.strftime('%d %b')} – {sunday.strftime('%d %b %Y')}"

    s_dt, e_dt = _utc_bounds(start_d, end_d)
    q = db.query(CallRequest).filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    if not is_admin:
        q = q.filter(CallRequest.staff_id == current_user.id)
    calls = q.all()

    total_calls = len(calls)
    total_seconds = sum(max(0, int(c.duration_seconds or 0)) for c in calls)
    connected_calls = sum(1 for c in calls if (c.duration_seconds or 0) > 0)
    avg_seconds = int(round(total_seconds / connected_calls)) if connected_calls > 0 else 0

    # Direction breakdown
    dir_stats = {
        "Outgoing": {"calls": 0, "seconds": 0},
        "Incoming": {"calls": 0, "seconds": 0},
        "Missed": {"calls": 0, "seconds": 0},
    }
    for c in calls:
        st = (c.status or "").lower()
        dur = max(0, int(c.duration_seconds or 0))
        if "incoming" in st:
            bucket = "Incoming"
        elif "missed" in st:
            bucket = "Missed"
        else:
            bucket = "Outgoing"
        dir_stats[bucket]["calls"] += 1
        dir_stats[bucket]["seconds"] += dur

    direction_breakdown = [
        {
            "name": k,
            "calls": v["calls"],
            "seconds": v["seconds"],
            "minutes": round(v["seconds"] / 60.0, 1),
            "formatted": _fmt_hhmmss(v["seconds"]),
        }
        for k, v in dir_stats.items()
    ]

    # Time buckets (IST)
    buckets = []
    if mode == "day":
        hour_sec: dict[int, int] = {}
        hour_cnt: dict[int, int] = {}
        for c in calls:
            dt = c.requested_at
            if not dt:
                continue
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            h = dt.astimezone(IST).hour
            hour_sec[h] = hour_sec.get(h, 0) + max(0, int(c.duration_seconds or 0))
            hour_cnt[h] = hour_cnt.get(h, 0) + 1
        for h in range(24):
            buckets.append({
                "name": f"{h:02d}:00",
                "seconds": hour_sec.get(h, 0),
                "minutes": round(hour_sec.get(h, 0) / 60.0, 1),
                "calls": hour_cnt.get(h, 0),
                "formatted": _fmt_hhmmss(hour_sec.get(h, 0)),
            })
    elif mode == "month":
        last_day = calendar.monthrange(anchor.year, anchor.month)[1]
        cur = 1
        wk = 1
        while cur <= last_day:
            we = min(cur + 6, last_day)
            ws_d = date(anchor.year, anchor.month, cur)
            we_d = date(anchor.year, anchor.month, we)
            ws_dt, we_dt = _utc_bounds(ws_d, we_d)
            w_calls = [
                c for c in calls
                if c.requested_at and ws_dt <= (c.requested_at.replace(tzinfo=timezone.utc) if c.requested_at.tzinfo is None else c.requested_at) < we_dt
            ]
            sec = sum(max(0, int(c.duration_seconds or 0)) for c in w_calls)
            buckets.append({
                "name": f"Week {wk}",
                "range": f"{ws_d.strftime('%d %b')}–{we_d.strftime('%d %b')}",
                "seconds": sec,
                "minutes": round(sec / 60.0, 1),
                "calls": len(w_calls),
                "formatted": _fmt_hhmmss(sec),
            })
            cur += 7
            wk += 1
    else:
        for i in range(7):
            d = start_d + timedelta(days=i)
            ds_dt, de_dt = _utc_bounds(d, d)
            d_calls = [
                c for c in calls
                if c.requested_at and ds_dt <= (c.requested_at.replace(tzinfo=timezone.utc) if c.requested_at.tzinfo is None else c.requested_at) < de_dt
            ]
            sec = sum(max(0, int(c.duration_seconds or 0)) for c in d_calls)
            buckets.append({
                "name": d.strftime("%a"),
                "range": d.strftime("%d %b"),
                "seconds": sec,
                "minutes": round(sec / 60.0, 1),
                "calls": len(d_calls),
                "formatted": _fmt_hhmmss(sec),
            })

    # Top contacts / phone numbers by talk time
    by_number: dict[str, dict] = {}
    for c in calls:
        raw_num = (c.phone_number or "").strip()
        digits = "".join(ch for ch in raw_num if ch.isdigit())
        key = digits[-10:] if len(digits) >= 10 else digits or raw_num
        if not key:
            continue
        name = c.lead.customer_name if c.lead else (c.customer_name or "Unknown")
        if name.startswith("Unknown ("):
            name = "Unknown"
        entry = by_number.setdefault(key, {
            "phone_number": raw_num,
            "customer_name": name,
            "calls": 0,
            "seconds": 0,
        })
        if entry["customer_name"] == "Unknown" and name != "Unknown":
            entry["customer_name"] = name
        entry["calls"] += 1
        entry["seconds"] += max(0, int(c.duration_seconds or 0))

    top_numbers = sorted(by_number.values(), key=lambda x: (x["seconds"], x["calls"]), reverse=True)[:15]
    for tn in top_numbers:
        tn["formatted"] = _fmt_hhmmss(tn["seconds"])
        tn["minutes"] = round(tn["seconds"] / 60.0, 1)

    # Advisor breakdown (Admin only)
    advisor_breakdown = []
    if is_admin:
        users_by_id = {u.id: u.full_name for u in db.query(User).all()}
        by_adv: dict[int, dict] = {}
        for c in calls:
            sid = c.staff_id
            if not sid:
                continue
            entry = by_adv.setdefault(sid, {"id": sid, "name": users_by_id.get(sid, f"User #{sid}"), "calls": 0, "seconds": 0})
            entry["calls"] += 1
            entry["seconds"] += max(0, int(c.duration_seconds or 0))
        advisor_breakdown = sorted(by_adv.values(), key=lambda x: x["seconds"], reverse=True)
        for ab in advisor_breakdown:
            ab["formatted"] = _fmt_hhmmss(ab["seconds"])
            ab["minutes"] = round(ab["seconds"] / 60.0, 1)

    return {
        "mode": mode,
        "label": label,
        "anchor_date": anchor.isoformat(),
        "total_calls": total_calls,
        "connected_calls": connected_calls,
        "total_seconds": total_seconds,
        "total_formatted": _fmt_hhmmss(total_seconds),
        "avg_seconds": avg_seconds,
        "avg_formatted": _fmt_hhmmss(avg_seconds),
        "buckets": buckets,
        "direction_breakdown": direction_breakdown,
        "top_numbers": top_numbers,
        "advisor_breakdown": advisor_breakdown,
    }
