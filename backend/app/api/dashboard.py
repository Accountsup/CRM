import calendar
import csv
import io
from datetime import date, datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func
from app.database.session import get_db
from app.models.models import Lead, FollowUp, CallRequest, CallLog, User, Role
from app.security.auth import get_current_user, require_admin, get_advisor_ui_config_dict
from app.utils.time_utils import (
    IST, ist_today, ist_today_start_utc, ist_range_bounds_utc,
    ist_day_bounds_utc, mask_phone,
)
from app.websocket.manager import manager

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])

OPENED_STATUSES = ("Account Opened", "Converted", "Success")
OTHERS_STATUSES = (
    "Busy / Switched Off", "Not Reachable", "Call Cut", "Not Picked",
    "Regular Client", "Not Connected", "Not Contacted", "Busy", "Switched Off",
)


def _fmt_hhmmss(seconds: int) -> str:
    s = max(0, int(seconds or 0))
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def _build_staff_activity(db: Session) -> list[dict]:
    today_start = ist_today_start_utc()
    staff_role = db.query(Role).filter(Role.name == "STAFF").first()
    admin_role = db.query(Role).filter(Role.name == "ADMIN").first()
    all_users = db.query(User).order_by(User.id.asc()).all()

    # Pre-aggregate all metrics in single grouped SQL queries (zero N+1 loops!)
    lead_counts = dict(
        db.query(Lead.assigned_to_id, func.count(Lead.id))
        .filter(Lead.assigned_to_id.isnot(None))
        .group_by(Lead.assigned_to_id)
        .all()
    )
    converted_counts = dict(
        db.query(Lead.assigned_to_id, func.count(Lead.id))
        .filter(Lead.assigned_to_id.isnot(None), Lead.lead_status.in_(OPENED_STATUSES))
        .group_by(Lead.assigned_to_id)
        .all()
    )
    total_calls_map = dict(
        db.query(CallRequest.staff_id, func.count(CallRequest.id))
        .filter(CallRequest.staff_id.isnot(None))
        .group_by(CallRequest.staff_id)
        .all()
    )
    today_calls_rows = (
        db.query(
            CallRequest.staff_id,
            func.count(CallRequest.id),
            func.coalesce(func.sum(CallRequest.duration_seconds), 0),
        )
        .filter(CallRequest.staff_id.isnot(None), CallRequest.requested_at >= today_start)
        .group_by(CallRequest.staff_id)
        .all()
    )
    today_calls_map = {r[0]: int(r[1] or 0) for r in today_calls_rows}
    today_talk_map = {r[0]: int(r[2] or 0) for r in today_calls_rows}
    pending_fu_map = dict(
        db.query(FollowUp.assigned_to_id, func.count(FollowUp.id))
        .filter(FollowUp.assigned_to_id.isnot(None), FollowUp.is_completed == False)
        .group_by(FollowUp.assigned_to_id)
        .all()
    )

    rows = []
    for u in all_users:
        is_staff = bool(staff_role and u.role_id == staff_role.id)
        is_admin = bool(admin_role and u.role_id == admin_role.id)
        if not is_staff and not is_admin:
            continue
        u_calls = today_calls_map.get(u.id, 0)
        u_total_calls = total_calls_map.get(u.id, 0)
        u_online = manager.is_user_online(u.id)
        if is_admin and not (u_calls > 0 or u_total_calls > 0 or u_online):
            continue
        u_talk_sec = today_talk_map.get(u.id, 0)
        rows.append({
            "id": u.id,
            "full_name": u.full_name,
            "username": u.username,
            "role": "ADMIN" if is_admin else "ADVISOR",
            "assigned_leads": lead_counts.get(u.id, 0),
            "calls_today": u_calls,
            "talk_time_seconds": u_talk_sec,
            "talk_time_formatted": _fmt_hhmmss(u_talk_sec),
            "pending_followups": pending_fu_map.get(u.id, 0),
            "converted_leads": converted_counts.get(u.id, 0),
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
            r["full_name"], r["username"], r["assigned_leads"], r["calls_today"],
            r["talk_time_formatted"], r["pending_followups"], r["converted_leads"],
            "Online" if r["device_online"] else "Offline",
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=mo_crm_daily_report_{ist_today().isoformat()}.csv"},
    )


@router.get("/admin")
def admin_dashboard(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    today = ist_today()
    today_start = ist_today_start_utc()

    # Fast SQL aggregates — zero full-table Lead loads into Python memory!
    # "total_leads" matches the Sidebar "All Leads" badge and "All Leads" page (New non-sync CRM leads)
    new_crm_leads = (
        db.query(func.count(Lead.id))
        .filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), Lead.lead_status == "New")
        .scalar()
    ) or 0
    total_crm_leads = (
        db.query(func.count(Lead.id))
        .filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), ~Lead.lead_status.in_(OPENED_STATUSES))
        .scalar()
    ) or 0
    contact_list_count = (
        db.query(func.count(Lead.id))
        .filter(Lead.lead_source == "Phone Sync", ~Lead.customer_name.like("Unknown (%"))
        .scalar()
    ) or 0
    unassigned_leads = db.query(func.count(Lead.id)).filter(Lead.assigned_to_id.is_(None)).scalar() or 0
    assigned_leads = (
        db.query(func.count(Lead.id))
        .filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), ~Lead.lead_status.in_(OPENED_STATUSES), Lead.assigned_to_id.isnot(None))
        .scalar()
    ) or 0
    leads_added_today = (
        db.query(func.count(Lead.id))
        .filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), Lead.created_at >= today_start)
        .scalar()
    ) or 0
    total_calls = db.query(func.count(CallRequest.id)).scalar() or 0
    calls_today = db.query(func.count(CallRequest.id)).filter(CallRequest.requested_at >= today_start).scalar() or 0
    pending_callbacks = db.query(func.count(FollowUp.id)).filter(FollowUp.is_completed == False).scalar() or 0
    followups_due_today = db.query(func.count(FollowUp.id)).filter(FollowUp.followup_date == today, FollowUp.is_completed == False).scalar() or 0
    overdue_followups = db.query(func.count(FollowUp.id)).filter(FollowUp.followup_date < today, FollowUp.is_completed == False).scalar() or 0
    hot_leads = db.query(func.count(Lead.id)).filter(Lead.lead_status == "Hot Lead").scalar() or 0
    converted_leads = db.query(func.count(Lead.id)).filter(Lead.lead_status.in_(OPENED_STATUSES)).scalar() or 0
    denom = total_crm_leads + converted_leads
    conversion_rate = round((converted_leads / denom) * 100, 1) if denom > 0 else 0.0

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

    daily_calls = []
    for days_ago in range(6, -1, -1):
        d = today - timedelta(days=days_ago)
        d_start, d_end = ist_day_bounds_utc(d)
        cnt = db.query(func.count(CallRequest.id)).filter(CallRequest.requested_at >= d_start, CallRequest.requested_at < d_end).scalar() or 0
        daily_calls.append({"name": d.strftime("%a"), "date": d.isoformat(), "calls": cnt})

    source_rows = db.query(Lead.lead_source, func.count(Lead.id)).group_by(Lead.lead_source).all()
    status_rows = db.query(Lead.lead_status, func.count(Lead.id)).group_by(Lead.lead_status).all()
    outcome_rows = db.query(CallLog.outcome, func.count(CallLog.id)).group_by(CallLog.outcome).all()
    staff_activity = _build_staff_activity(db)
    active_staff = sum(1 for s in staff_activity if s["is_active"])

    return {
        "cards": {
            "total_leads": new_crm_leads,
            "total_crm_leads": total_crm_leads,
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
    today = ist_today()
    today_start = ist_today_start_utc()

    my_leads_count = (
        db.query(func.count(Lead.id))
        .filter(Lead.assigned_to_id == user_id, ~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), Lead.lead_status == "New")
        .scalar()
    ) or 0
    contacts_count = (
        db.query(func.count(Lead.id))
        .filter(Lead.assigned_to_id == user_id, Lead.lead_source == "Phone Sync", ~Lead.customer_name.like("Unknown (%"))
        .scalar()
    ) or 0
    status_counts = dict(
        db.query(Lead.lead_status, func.count(Lead.id))
        .filter(Lead.assigned_to_id == user_id)
        .group_by(Lead.lead_status)
        .all()
    )
    interested_count = status_counts.get("Interested", 0)
    not_interested_count = status_counts.get("Not Interested", 0)
    others_count = sum(status_counts.get(s, 0) for s in OTHERS_STATUSES)
    opened_count = sum(status_counts.get(s, 0) for s in OPENED_STATUSES)

    followups_today = db.query(func.count(FollowUp.id)).filter(
        FollowUp.assigned_to_id == user_id, FollowUp.followup_date == today, FollowUp.is_completed == False
    ).scalar() or 0
    followups_pending = db.query(func.count(FollowUp.id)).filter(
        FollowUp.assigned_to_id == user_id, FollowUp.is_completed == False
    ).scalar() or 0
    overdue_followups = db.query(func.count(FollowUp.id)).filter(
        FollowUp.assigned_to_id == user_id, FollowUp.followup_date < today, FollowUp.is_completed == False
    ).scalar() or 0

    calls_today_row = (
        db.query(func.count(CallRequest.id), func.coalesce(func.sum(CallRequest.duration_seconds), 0))
        .filter(CallRequest.staff_id == user_id, CallRequest.requested_at >= today_start)
        .first()
    )
    calls_today = int(calls_today_row[0] or 0) if calls_today_row else 0
    talk_today_sec = int(calls_today_row[1] or 0) if calls_today_row else 0

    return {
        "cards": {
            "my_total_leads": my_leads_count,
            "new_leads": my_leads_count,
            "contact_list": contacts_count,
            "interested_leads": interested_count,
            "not_interested_leads": not_interested_count,
            "others_leads": others_count,
            "hot_leads": status_counts.get("Hot Lead", 0),
            "followups_today": followups_today,
            "followups_pending": followups_pending,
            "overdue_followups": overdue_followups,
            "calls_today": calls_today,
            "talk_time_seconds": talk_today_sec,
            "talk_time_formatted": _fmt_hhmmss(talk_today_sec),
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
        raise HTTPException(status_code=404, detail="Staff member not found.")
    result = _build_staff_dashboard(db, staff.id)
    result["staff"] = {"id": staff.id, "full_name": staff.full_name, "username": staff.username}
    return result


@router.get("/sidebar-counts")
def sidebar_counts(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    is_admin = current_user.role.name == "ADMIN"
    today_start = ist_today_start_utc()

    base_lead = db.query(Lead)
    call_today_q = db.query(func.count(CallRequest.id)).filter(CallRequest.requested_at >= today_start)
    call_total_q = db.query(func.count(CallRequest.id))
    fu_q = db.query(func.count(FollowUp.id)).filter(FollowUp.is_completed == False)

    if not is_admin:
        base_lead = base_lead.filter(Lead.assigned_to_id == current_user.id)
        call_today_q = call_today_q.filter(CallRequest.staff_id == current_user.id)
        call_total_q = call_total_q.filter(CallRequest.staff_id == current_user.id)
        fu_q = fu_q.filter(FollowUp.assigned_to_id == current_user.id)

    my_leads_count = base_lead.filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), Lead.lead_status == "New").count()
    contacts_count = base_lead.filter(Lead.lead_source == "Phone Sync", ~Lead.customer_name.like("Unknown (%")).count()
    unassigned_count = base_lead.filter(Lead.assigned_to_id.is_(None)).count() if is_admin else 0

    status_q = db.query(Lead.lead_status, func.count(Lead.id))
    if not is_admin:
        status_q = status_q.filter(Lead.assigned_to_id == current_user.id)
    status_counts = dict(status_q.group_by(Lead.lead_status).all())

    calls_today_count = call_today_q.scalar() or 0
    calls_total_count = call_total_q.scalar() or 0

    return {
        "leads": my_leads_count,
        "contacts": contacts_count,
        # Sidebar Call History badge shows TODAY'S IST dialed calls only!
        "calls": calls_today_count,
        "calls_today": calls_today_count,
        "calls_total": calls_total_count,
        "unassigned": unassigned_count,
        "followups": fu_q.scalar() or 0,
        "interested": status_counts.get("Interested", 0),
        "not_interested": status_counts.get("Not Interested", 0),
        "others": sum(status_counts.get(s, 0) for s in OTHERS_STATUSES),
        "hot": status_counts.get("Hot Lead", 0),
        "account_opened": sum(status_counts.get(s, 0) for s in OPENED_STATUSES),
    }


def _parse_iso_date(val: str | None) -> date:
    if not val:
        return ist_today()
    try:
        return date.fromisoformat(val)
    except Exception:
        return ist_today()


@router.get("/activity")
def get_activity_analytics(
    mode: str = "week",
    date_str: str | None = None,
    step_hours: int = 1,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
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

    s_dt, e_dt = ist_range_bounds_utc(start_d, end_d)
    # Single DB query for timestamps inside the period — grouped in Python (zero loop queries!)
    ts_q = db.query(CallRequest.requested_at).filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    if not is_admin:
        ts_q = ts_q.filter(CallRequest.staff_id == current_user.id)
    period_timestamps = [r[0] for r in ts_q.all() if r[0] is not None]
    total_calls = len(period_timestamps)

    if mode == "month":
        last_day = calendar.monthrange(anchor.year, anchor.month)[1]
        week_num = 1
        cur = 1
        while cur <= last_day:
            w_end = min(cur + 6, last_day)
            ws = date(anchor.year, anchor.month, cur)
            we = date(anchor.year, anchor.month, w_end)
            cnt = sum(
                1 for dt in period_timestamps
                if cur <= (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).astimezone(IST).day <= w_end
            )
            buckets.append({
                "name": f"Week {week_num}",
                "range": f"{ws.strftime('%d %b')}–{we.strftime('%d %b')}",
                "calls": cnt,
                "start_date": ws.isoformat(),
                "end_date": we.isoformat(),
                "drill_mode": "week",
                "drill_date": ws.isoformat(),
            })
            cur += 7
            week_num += 1
    elif mode == "day":
        hour_counts: dict[int, int] = {}
        for dt in period_timestamps:
            h = (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).astimezone(IST).hour
            b = (h // step_hours) * step_hours
            hour_counts[b] = hour_counts.get(b, 0) + 1
        for h in range(0, 24, step_hours):
            slot_label = f"{h:02d}:00" if step_hours == 1 else f"{h:02d}–{min(h + step_hours - 1, 23):02d}"
            buckets.append({
                "name": slot_label,
                "calls": hour_counts.get(h, 0),
                "start_date": anchor.isoformat(),
                "end_date": anchor.isoformat(),
            })
    else:
        day_counts: dict[date, int] = {}
        for dt in period_timestamps:
            d_ist = (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).astimezone(IST).date()
            day_counts[d_ist] = day_counts.get(d_ist, 0) + 1
        for i in range(7):
            d = start_d + timedelta(days=i)
            buckets.append({
                "name": d.strftime("%a"),
                "range": d.strftime("%d %b"),
                "calls": day_counts.get(d, 0),
                "start_date": d.isoformat(),
                "end_date": d.isoformat(),
                "drill_mode": "day",
                "drill_date": d.isoformat(),
            })

    disp_q = (
        db.query(CallLog.outcome, func.count(CallLog.id))
        .join(CallRequest, CallLog.call_request_id == CallRequest.id)
        .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    )
    if not is_admin:
        disp_q = disp_q.filter(CallRequest.staff_id == current_user.id)
    dispositions = [{"name": r[0] or "Other", "value": r[1]} for r in disp_q.group_by(CallLog.outcome).all()]

    advisor_calls = []
    if is_admin:
        staff_role = db.query(Role).filter(Role.name == "STAFF").first()
        staff_users = db.query(User).filter(User.role_id == staff_role.id).all() if staff_role else []
        agg_rows = (
            db.query(
                CallRequest.staff_id,
                func.count(CallRequest.id),
                func.coalesce(func.sum(CallRequest.duration_seconds), 0),
            )
            .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
            .group_by(CallRequest.staff_id)
            .all()
        )
        agg_map = {r[0]: (int(r[1] or 0), int(r[2] or 0)) for r in agg_rows}
        for u in staff_users:
            cnt, talk = agg_map.get(u.id, (0, 0))
            advisor_calls.append({
                "id": u.id,
                "name": u.full_name,
                "calls": cnt,
                "talk_time_formatted": _fmt_hhmmss(talk),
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
    is_admin = current_user.role.name == "ADMIN"
    should_mask = (not is_admin) and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))
    sd = _parse_iso_date(start_date)
    ed = _parse_iso_date(end_date)
    s_dt, e_dt = ist_range_bounds_utc(sd, ed)

    q = (
        db.query(CallRequest)
        .options(joinedload(CallRequest.lead), joinedload(CallRequest.staff), joinedload(CallRequest.call_log))
        .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    )
    if not is_admin:
        q = q.filter(CallRequest.staff_id == current_user.id)
    if outcome:
        q = q.join(CallLog, CallLog.call_request_id == CallRequest.id).filter(CallLog.outcome == outcome)

    rows = q.order_by(CallRequest.requested_at.desc()).limit(200).all()
    return [
        {
            "id": c.id,
            "customer_name": c.lead.customer_name if c.lead else c.customer_name,
            "phone_number": mask_phone(c.phone_number) if should_mask else c.phone_number,
            "advisor_name": c.staff.full_name if c.staff else "-",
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
    is_admin = current_user.role.name == "ADMIN"
    should_mask = (not is_admin) and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))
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

    s_dt, e_dt = ist_range_bounds_utc(start_d, end_d)
    q = (
        db.query(CallRequest)
        .options(joinedload(CallRequest.lead), joinedload(CallRequest.staff))
        .filter(CallRequest.requested_at >= s_dt, CallRequest.requested_at < e_dt)
    )
    if not is_admin:
        q = q.filter(CallRequest.staff_id == current_user.id)
    calls = q.all()

    total_calls = len(calls)
    total_seconds = sum(max(0, int(c.duration_seconds or 0)) for c in calls)
    connected_calls = sum(1 for c in calls if (c.duration_seconds or 0) > 0)
    avg_seconds = int(round(total_seconds / connected_calls)) if connected_calls > 0 else 0

    dir_stats = {
        "Outgoing": {"calls": 0, "seconds": 0},
        "Incoming": {"calls": 0, "seconds": 0},
        "Missed": {"calls": 0, "seconds": 0},
    }
    for c in calls:
        st = (c.status or "").lower()
        dur = max(0, int(c.duration_seconds or 0))
        bucket = "Incoming" if "incoming" in st else ("Missed" if "missed" in st else "Outgoing")
        dir_stats[bucket]["calls"] += 1
        dir_stats[bucket]["seconds"] += dur

    direction_breakdown = [
        {"name": k, "calls": v["calls"], "seconds": v["seconds"], "minutes": round(v["seconds"] / 60.0, 1), "formatted": _fmt_hhmmss(v["seconds"])}
        for k, v in dir_stats.items()
    ]

    buckets = []
    if mode == "day":
        hour_sec: dict[int, int] = {}
        hour_cnt: dict[int, int] = {}
        for c in calls:
            if not c.requested_at:
                continue
            dt = c.requested_at.replace(tzinfo=timezone.utc) if c.requested_at.tzinfo is None else c.requested_at
            h = dt.astimezone(IST).hour
            hour_sec[h] = hour_sec.get(h, 0) + max(0, int(c.duration_seconds or 0))
            hour_cnt[h] = hour_cnt.get(h, 0) + 1
        for h in range(24):
            buckets.append({
                "name": f"{h:02d}:00", "seconds": hour_sec.get(h, 0),
                "minutes": round(hour_sec.get(h, 0) / 60.0, 1), "calls": hour_cnt.get(h, 0),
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
            ws_dt, we_dt = ist_range_bounds_utc(ws_d, we_d)
            w_calls = [
                c for c in calls
                if c.requested_at and ws_dt <= (c.requested_at.replace(tzinfo=timezone.utc) if c.requested_at.tzinfo is None else c.requested_at) < we_dt
            ]
            sec = sum(max(0, int(c.duration_seconds or 0)) for c in w_calls)
            buckets.append({
                "name": f"Week {wk}", "range": f"{ws_d.strftime('%d %b')}–{we_d.strftime('%d %b')}",
                "seconds": sec, "minutes": round(sec / 60.0, 1), "calls": len(w_calls), "formatted": _fmt_hhmmss(sec),
            })
            cur += 7
            wk += 1
    else:
        for i in range(7):
            d = start_d + timedelta(days=i)
            ds_dt, de_dt = ist_day_bounds_utc(d)
            d_calls = [
                c for c in calls
                if c.requested_at and ds_dt <= (c.requested_at.replace(tzinfo=timezone.utc) if c.requested_at.tzinfo is None else c.requested_at) < de_dt
            ]
            sec = sum(max(0, int(c.duration_seconds or 0)) for c in d_calls)
            buckets.append({
                "name": d.strftime("%a"), "range": d.strftime("%d %b"),
                "seconds": sec, "minutes": round(sec / 60.0, 1), "calls": len(d_calls), "formatted": _fmt_hhmmss(sec),
            })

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
            "phone_number": mask_phone(raw_num) if should_mask else raw_num,
            "customer_name": name, "calls": 0, "seconds": 0,
        })
        if entry["customer_name"] == "Unknown" and name != "Unknown":
            entry["customer_name"] = name
        entry["calls"] += 1
        entry["seconds"] += max(0, int(c.duration_seconds or 0))

    top_numbers = sorted(by_number.values(), key=lambda x: (x["seconds"], x["calls"]), reverse=True)[:15]
    for tn in top_numbers:
        tn["formatted"] = _fmt_hhmmss(tn["seconds"])
        tn["minutes"] = round(tn["seconds"] / 60.0, 1)

    advisor_breakdown = []
    if is_admin:
        by_adv: dict[int, dict] = {}
        for c in calls:
            sid = c.staff_id
            if not sid:
                continue
            name = c.staff.full_name if c.staff else f"User #{sid}"
            entry = by_adv.setdefault(sid, {"id": sid, "name": name, "calls": 0, "seconds": 0})
            entry["calls"] += 1
            entry["seconds"] += max(0, int(c.duration_seconds or 0))
        advisor_breakdown = sorted(by_adv.values(), key=lambda x: x["seconds"], reverse=True)
        for ab in advisor_breakdown:
            ab["formatted"] = _fmt_hhmmss(ab["seconds"])
            ab["minutes"] = round(ab["seconds"] / 60.0, 1)

    return {
        "mode": mode, "label": label, "anchor_date": anchor.isoformat(),
        "total_calls": total_calls, "connected_calls": connected_calls,
        "total_seconds": total_seconds, "total_formatted": _fmt_hhmmss(total_seconds),
        "avg_seconds": avg_seconds, "avg_formatted": _fmt_hhmmss(avg_seconds),
        "buckets": buckets, "direction_breakdown": direction_breakdown,
        "top_numbers": top_numbers, "advisor_breakdown": advisor_breakdown,
    }
