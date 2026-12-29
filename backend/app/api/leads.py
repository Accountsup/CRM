import csv
import io
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, UploadFile, File
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_
import openpyxl

from app.database.session import get_db
from app.models.models import Lead, LeadAssignment, LeadRemark, FollowUp, CallRequest, CallLog, User
from app.schemas.schemas import LeadCreate, LeadUpdate, LeadOut, LeadAssignRequest, LeadRemarkCreate, PhoneSyncRequest
from app.security.auth import (
    get_current_user, require_admin, log_audit, get_client_ip,
    get_advisor_ui_config_dict,
)
from app.utils.time_utils import normalize_phone_last10, mask_phone
from app.api.calls import _resolve_user_or_device

router = APIRouter(prefix="/api/leads", tags=["Leads"])

OPENED_STATUSES = {"Account Opened", "Converted", "Success"}
OTHERS_STATUSES = {
    "Busy / Switched Off", "Not Reachable", "Call Cut", "Not Picked",
    "Regular Client", "Not Connected", "Not Contacted", "Busy", "Switched Off",
}


def _lead_to_out(lead: Lead, mask_numbers: bool = False) -> LeadOut:
    return LeadOut(
        id=lead.id,
        customer_name=lead.customer_name,
        mobile_number=mask_phone(lead.mobile_number) if mask_numbers else lead.mobile_number,
        alternate_mobile=(mask_phone(lead.alternate_mobile) if (mask_numbers and lead.alternate_mobile) else lead.alternate_mobile),
        email=lead.email,
        city=lead.city,
        state=lead.state,
        address=lead.address,
        lead_source=lead.lead_source,
        campaign_name=lead.campaign_name,
        product_interest=lead.product_interest,
        lead_priority=lead.lead_priority,
        lead_status=lead.lead_status,
        client_code=lead.client_code,
        account_sub_status=lead.account_sub_status,
        assigned_to_id=lead.assigned_to_id,
        assigned_to_name=lead.assigned_to.full_name if lead.assigned_to else None,
        last_contact_date=lead.last_contact_date,
        next_followup_date=lead.next_followup_date,
        next_followup_time=lead.next_followup_time,
        remarks=lead.remarks,
        created_at=lead.created_at,
        updated_at=lead.updated_at,
    )


def _check_lead_access(lead: Lead, user: User):
    if user.role.name != "ADMIN" and lead.assigned_to_id != user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to access this lead.")


@router.get("")
def list_leads(
    search: Optional[str] = None,
    source: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    assigned_to_id: Optional[int] = None,
    unassigned_only: bool = False,
    filter_mode: Optional[str] = None,
    sort_by: str = Query(default="created_at"),
    sort_dir: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    limit: Optional[int] = Query(default=None, ge=1, le=500),
    paginated: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    is_admin = current_user.role.name == "ADMIN"
    should_mask = (not is_admin) and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))

    query = db.query(Lead).options(joinedload(Lead.assigned_to))
    if not is_admin:
        query = query.filter(Lead.assigned_to_id == current_user.id)
    else:
        if unassigned_only or filter_mode == "unassigned":
            query = query.filter(Lead.assigned_to_id.is_(None))
        elif assigned_to_id is not None:
            query = query.filter(Lead.assigned_to_id == assigned_to_id)

    if filter_mode == "contacts":
        query = query.filter(Lead.lead_source == "Phone Sync", ~Lead.customer_name.like("Unknown (%"))
    elif filter_mode == "interested":
        query = query.filter(Lead.lead_status == "Interested")
    elif filter_mode == "not_interested":
        query = query.filter(Lead.lead_status == "Not Interested")
    elif filter_mode == "others":
        query = query.filter(Lead.lead_status.in_(list(OTHERS_STATUSES)))
    elif filter_mode == "hot":
        query = query.filter(Lead.lead_status == "Hot Lead")
    elif filter_mode == "all":
        query = query.filter(~Lead.lead_source.in_(["Phone Sync", "Direct Dial"]), Lead.lead_status == "New")
    elif filter_mode == "account_opened":
        query = query.filter(Lead.lead_status.in_(list(OPENED_STATUSES)))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Lead.customer_name.ilike(term),
                Lead.mobile_number.ilike(term),
                Lead.alternate_mobile.ilike(term),
                Lead.city.ilike(term),
                Lead.client_code.ilike(term),
            )
        )
    if source:
        query = query.filter(Lead.lead_source == source)
    if status:
        query = query.filter(Lead.lead_status == status)
    if priority:
        query = query.filter(Lead.lead_priority == priority)

    sort_col = getattr(Lead, sort_by, Lead.created_at)
    query = query.order_by(sort_col.asc() if sort_dir == "asc" else sort_col.desc())

    if paginated:
        effective_limit = limit or 50
        total = query.count()
        items = query.offset((page - 1) * effective_limit).limit(effective_limit).all()
        return {
            "items": [_lead_to_out(l, mask_numbers=should_mask) for l in items],
            "total": total,
            "page": page,
            "page_size": effective_limit,
        }

    if limit is not None:
        query = query.offset((page - 1) * limit).limit(limit)
    return [_lead_to_out(l, mask_numbers=should_mask) for l in query.all()]


@router.get("/check-duplicate")
def check_duplicate(mobile: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    cleaned = mobile.strip()
    p10 = normalize_phone_last10(cleaned)
    query = db.query(Lead).filter(or_(Lead.mobile_number == cleaned, Lead.phone_last10 == p10) if p10 else Lead.mobile_number == cleaned)
    # Never leak another advisor's leads/contacts
    if current_user.role.name != "ADMIN":
        query = query.filter(Lead.assigned_to_id == current_user.id)
    existing = query.all()
    return {
        "is_duplicate": len(existing) > 0,
        "count": len(existing),
        "leads": [{"id": l.id, "customer_name": l.customer_name, "lead_status": l.lead_status} for l in existing],
    }


@router.post("", response_model=LeadOut, status_code=201)
def create_lead(payload: LeadCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    assigned_id = payload.assigned_to_id
    if current_user.role.name != "ADMIN":
        # Staff-created leads are assigned to themselves
        assigned_id = current_user.id

    lead = Lead(
        customer_name=payload.customer_name.strip(),
        mobile_number=payload.mobile_number.strip(),
        phone_last10=normalize_phone_last10(payload.mobile_number),
        alternate_mobile=payload.alternate_mobile,
        email=payload.email,
        city=payload.city,
        state=payload.state,
        address=payload.address,
        lead_source=payload.lead_source,
        campaign_name=payload.campaign_name,
        product_interest=payload.product_interest,
        lead_priority=payload.lead_priority,
        lead_status=payload.lead_status,
        client_code=payload.client_code,
        account_sub_status=payload.account_sub_status or "Working",
        assigned_to_id=assigned_id,
        next_followup_date=payload.next_followup_date,
        next_followup_time=payload.next_followup_time,
        remarks=payload.remarks,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    log_audit(db, current_user.id, "CREATE_LEAD", "Lead", lead.id, f"{lead.customer_name} ({lead.mobile_number})", get_client_ip(request))
    return _lead_to_out(lead)


@router.get("/{lead_id}")
def get_lead_detail(lead_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    _check_lead_access(lead, current_user)

    remarks = db.query(LeadRemark).filter(LeadRemark.lead_id == lead.id).order_by(LeadRemark.created_at.desc()).all()
    assignments = db.query(LeadAssignment).filter(LeadAssignment.lead_id == lead.id).order_by(LeadAssignment.assigned_at.desc()).all()
    followups = db.query(FollowUp).filter(FollowUp.lead_id == lead.id).order_by(FollowUp.followup_date.desc()).all()
    calls = db.query(CallRequest).filter(CallRequest.lead_id == lead.id).order_by(CallRequest.requested_at.desc()).all()

    should_mask = (current_user.role.name != "ADMIN") and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))
    return {
        "lead": _lead_to_out(lead, mask_numbers=should_mask),
        "remarks": [
            {"id": r.id, "remark": r.remark, "user_id": r.user_id, "created_at": r.created_at}
            for r in remarks
        ],
        "assignments": [
            {
                "id": a.id,
                "previous_user_id": a.previous_user_id,
                "new_user_id": a.new_user_id,
                "assigned_by_id": a.assigned_by_id,
                "remarks": a.remarks,
                "assigned_at": a.assigned_at,
            }
            for a in assignments
        ],
        "followups": [
            {
                "id": f.id,
                "followup_date": f.followup_date,
                "followup_time": f.followup_time,
                "followup_type": f.followup_type,
                "remarks": f.remarks,
                "is_completed": f.is_completed,
            }
            for f in followups
        ],
        "calls": [
            {
                "id": c.id,
                "request_uid": c.request_uid,
                "phone_number": c.phone_number,
                "status": c.status,
                "requested_at": c.requested_at,
                "outcome": c.call_log.outcome if c.call_log else None,
                "remarks": c.call_log.remarks if c.call_log else None,
            }
            for c in calls
        ],
    }


@router.patch("/{lead_id}", response_model=LeadOut)
def update_lead(lead_id: int, payload: LeadUpdate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    _check_lead_access(lead, current_user)

    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        if field in ("mobile_number", "alternate_mobile") and isinstance(value, str) and value.upper().startswith("X"):
            # Do not overwrite real phone number with a masked placeholder
            continue
        setattr(lead, field, value)
    if "mobile_number" in update_data and lead.mobile_number:
        lead.phone_last10 = normalize_phone_last10(lead.mobile_number)
    lead.updated_by_id = current_user.id
    db.commit()
    db.refresh(lead)
    log_audit(db, current_user.id, "UPDATE_LEAD", "Lead", lead.id, f"Updated fields: {list(update_data.keys())}", get_client_ip(request))
    should_mask = (current_user.role.name != "ADMIN") and bool(get_advisor_ui_config_dict(db).get("mask_numbers"))
    return _lead_to_out(lead, mask_numbers=should_mask)


@router.delete("/{lead_id}")
def delete_lead(lead_id: int, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    name = lead.customer_name
    db.delete(lead)
    db.commit()
    log_audit(db, admin.id, "DELETE_LEAD", "Lead", lead_id, f"Deleted lead {name}", get_client_ip(request))
    return {"message": "Lead deleted successfully."}


@router.post("/assign")
def assign_leads(payload: LeadAssignRequest, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    if payload.assigned_to_id is not None:
        target_user = db.query(User).filter(User.id == payload.assigned_to_id, User.is_active == True).first()
        if not target_user:
            raise HTTPException(status_code=404, detail="Target staff member not found or inactive.")

    updated_count = 0
    for lid in payload.lead_ids:
        lead = db.query(Lead).filter(Lead.id == lid).first()
        if not lead:
            continue
        prev_id = lead.assigned_to_id
        lead.assigned_to_id = payload.assigned_to_id
        lead.updated_by_id = admin.id
        db.add(LeadAssignment(
            lead_id=lead.id,
            previous_user_id=prev_id,
            new_user_id=payload.assigned_to_id,
            assigned_by_id=admin.id,
            remarks=payload.remarks,
        ))
        updated_count += 1

    db.commit()
    log_audit(
        db, admin.id, "ASSIGN_LEADS", "Lead", ",".join(map(str, payload.lead_ids)),
        f"Assigned {updated_count} leads to user_id={payload.assigned_to_id}", get_client_ip(request)
    )
    return {"message": f"Updated assignment for {updated_count} lead(s)."}


@router.post("/{lead_id}/remarks")
def add_remark(lead_id: int, payload: LeadRemarkCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    _check_lead_access(lead, current_user)

    remark = LeadRemark(lead_id=lead.id, user_id=current_user.id, remark=payload.remark.strip())
    lead.remarks = payload.remark.strip()
    lead.last_contact_date = datetime.now(timezone.utc)
    db.add(remark)
    db.commit()
    return {"message": "Remark added."}


@router.post("/import")
async def import_leads(file: UploadFile = File(...), request: Request = None, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    content = await file.read()
    filename = (file.filename or "").lower()
    rows = []

    if filename.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        rows = list(reader)
    elif filename.endswith(".xlsx"):
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True)
        ws = wb.active
        headers = [str(cell.value).strip() if cell.value is not None else "" for cell in next(ws.iter_rows(min_row=1, max_row=1))]
        for row in ws.iter_rows(min_row=2, values_only=True):
            rows.append(dict(zip(headers, row)))
    else:
        raise HTTPException(status_code=400, detail="Unsupported file format. Upload .csv or .xlsx")

    imported = 0
    for r in rows:
        name = str(r.get("customer_name") or r.get("Customer Name") or r.get("Name") or "").strip()
        mobile = str(r.get("mobile_number") or r.get("Mobile Number") or r.get("Phone") or "").strip()
        if not name or not mobile:
            continue
        lead = Lead(
            customer_name=name,
            mobile_number=mobile,
            phone_last10=normalize_phone_last10(mobile),
            email=str(r.get("email") or r.get("Email") or "").strip() or None,
            city=str(r.get("city") or r.get("City") or "").strip() or None,
            lead_source=str(r.get("lead_source") or r.get("Lead Source") or "Manual").strip() or "Manual",
            product_interest=str(r.get("product_interest") or r.get("Product Interest") or "").strip() or None,
            lead_priority=str(r.get("lead_priority") or r.get("Priority") or "Medium").strip() or "Medium",
            lead_status=str(r.get("lead_status") or r.get("Status") or "New").strip() or "New",
            created_by_id=admin.id,
            updated_by_id=admin.id,
        )
        db.add(lead)
        imported += 1

    db.commit()
    log_audit(db, admin.id, "IMPORT_LEADS", "Lead", None, f"Imported {imported} leads from {file.filename}", get_client_ip(request) if request else None)
    return {"imported": imported}


def dedupe_phone_sync_for_db(db: Session, user_id: Optional[int] = None) -> tuple[int, int]:
    """Automatically merge & remove duplicate Phone Sync rows sharing (assigned_to_id, last_10_digits).
    Re-links any calls, follow-ups, remarks, or assignments onto the surviving row so zero data is lost."""
    query = db.query(Lead).filter(Lead.lead_source == "Phone Sync")
    if user_id is not None:
        query = query.filter(Lead.assigned_to_id == user_id)
    rows = query.order_by(Lead.id.asc()).all()

    groups: dict[tuple[int | None, str], list[Lead]] = {}
    for l in rows:
        d = _normalize_digits(l.mobile_number)
        if len(d) < 7:
            continue
        groups.setdefault((l.assigned_to_id, d), []).append(l)

    removed = 0
    for items in groups.values():
        if len(items) <= 1:
            continue
        # Prefer the record that already has activity or non-New status
        keep = items[0]
        for l in items:
            has_activity = (
                db.query(CallRequest).filter(CallRequest.lead_id == l.id).first() is not None
                or db.query(FollowUp).filter(FollowUp.lead_id == l.id).first() is not None
                or db.query(LeadRemark).filter(LeadRemark.lead_id == l.id).first() is not None
                or l.lead_status != "New"
            )
            if has_activity:
                keep = l
                break

        for dup in items:
            if dup.id == keep.id:
                continue
            # Merge useful fields if missing on keep
            if not keep.alternate_mobile and dup.alternate_mobile:
                keep.alternate_mobile = dup.alternate_mobile
            if not keep.email and dup.email:
                keep.email = dup.email
            if not keep.city and dup.city:
                keep.city = dup.city
            if keep.customer_name.startswith("Unknown (") and not dup.customer_name.startswith("Unknown ("):
                keep.customer_name = dup.customer_name

            # Re-link all child records onto keep so zero history is ever lost
            db.query(CallRequest).filter(CallRequest.lead_id == dup.id).update({CallRequest.lead_id: keep.id}, synchronize_session=False)
            db.query(CallLog).filter(CallLog.lead_id == dup.id).update({CallLog.lead_id: keep.id}, synchronize_session=False)
            db.query(FollowUp).filter(FollowUp.lead_id == dup.id).update({FollowUp.lead_id: keep.id}, synchronize_session=False)
            db.query(LeadRemark).filter(LeadRemark.lead_id == dup.id).update({LeadRemark.lead_id: keep.id}, synchronize_session=False)
            db.query(LeadAssignment).filter(LeadAssignment.lead_id == dup.id).update({LeadAssignment.lead_id: keep.id}, synchronize_session=False)

            db.delete(dup)
            removed += 1

    if removed:
        db.commit()
    return removed, len(groups)


@router.post("/dedupe-contacts")
def dedupe_phone_sync_contacts(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    """Admin manual trigger for merging duplicate Phone Sync rows."""
    removed, unique_groups = dedupe_phone_sync_for_db(db)
    return {"removed_duplicates": removed, "unique_groups": unique_groups}


@router.get("/export/csv")
def export_leads_csv(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    leads = db.query(Lead).order_by(Lead.id.desc()).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["ID", "Customer Name", "Mobile Number", "Email", "City", "Source", "Priority", "Status", "Assigned To", "Created At"])
    for l in leads:
        writer.writerow([
            l.id, l.customer_name, l.mobile_number, l.email or "", l.city or "",
            l.lead_source, l.lead_priority, l.lead_status,
            l.assigned_to.full_name if l.assigned_to else "Unassigned",
            l.created_at.isoformat(),
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=aman_crm_leads.csv"},
    )


def _normalize_digits(phone: str) -> str:
    digits = "".join(ch for ch in phone if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def _split_phones(raw: str) -> tuple[str, Optional[str]]:
    """Handle cells with two numbers like '9846941370 9810273460' or '9846941370, 9810273460'."""
    import re
    parts = [p.strip() for p in re.split(r"[,;/\s]+", (raw or "").strip()) if sum(ch.isdigit() for ch in p) >= 7]
    if not parts:
        cleaned = (raw or "").strip()[:20]
        return cleaned, None
    primary = parts[0][:20]
    alt = parts[1][:20] if len(parts) > 1 else None
    return primary, alt


@router.post("/sync-phone")
def sync_phone_contacts_and_calls(
    payload: PhoneSyncRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_resolve_user_or_device),
):
    """Sync saved Android phone contacts and recent call logs STRICTLY for this advisor.
    Never shares/leaks contacts across advisors. When the phone's contact list changes or the
    advisor switches phones, untouched stale Phone Sync contacts are replaced automatically."""
    existing_leads = db.query(Lead).filter(Lead.assigned_to_id == current_user.id).all()
    by_digits: dict[str, Lead] = {}
    for l in existing_leads:
        d = _normalize_digits(l.mobile_number)
        if d:
            by_digits[d] = l

    incoming_contact_digits: set[str] = set()
    contacts_added = 0
    contacts_updated = 0
    for c in payload.contacts:
        digits = _normalize_digits(c.phone)
        name = c.name.strip()
        if len(digits) < 7 or not name:
            continue
        incoming_contact_digits.add(digits)
        existing = by_digits.get(digits)
        if existing:
            if existing.customer_name.startswith("Unknown ("):
                existing.customer_name = name
                existing.updated_by_id = current_user.id
                contacts_updated += 1
        else:
            lead = Lead(
                customer_name=name,
                mobile_number=c.phone.strip(),
                phone_last10=digits,
                lead_source="Phone Sync",
                lead_status="New",
                assigned_to_id=current_user.id,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            db.add(lead)
            db.flush()
            by_digits[digits] = lead
            contacts_added += 1

    # Remove untouched stale Phone Sync contacts no longer on this advisor's active phone
    if incoming_contact_digits:
        for l in existing_leads:
            if l.lead_source != "Phone Sync" or l.lead_status != "New":
                continue
            if l.customer_name.startswith("Unknown ("):
                continue
            d = _normalize_digits(l.mobile_number)
            if d in incoming_contact_digits:
                continue
            has_calls = db.query(CallRequest).filter(CallRequest.lead_id == l.id).first() is not None
            has_fu = db.query(FollowUp).filter(FollowUp.lead_id == l.id).first() is not None
            has_remarks = db.query(LeadRemark).filter(LeadRemark.lead_id == l.id).first() is not None
            if not has_calls and not has_fu and not has_remarks:
                db.delete(l)

    calls_synced = 0
    for cl in payload.call_logs:
        digits = _normalize_digits(cl.phone)
        if len(digits) < 7:
            continue
        req_uid = f"sync_{current_user.id}_{cl.timestamp_ms}_{digits}"
        existing_req = db.query(CallRequest).filter(CallRequest.request_uid == req_uid).first()
        real_dur = max(0, int(cl.duration_sec or 0))
        if existing_req:
            if real_dur > 0 and (existing_req.duration_seconds or 0) != real_dur:
                existing_req.duration_seconds = real_dur
            continue

        call_dt = datetime.fromtimestamp(cl.timestamp_ms / 1000.0, tz=timezone.utc)
        # If this exact call was initiated from CRM within +/- 120s, update its duration instead of duplicating
        crm_match = (
            db.query(CallRequest)
            .filter(
                CallRequest.staff_id == current_user.id,
                CallRequest.requested_at >= call_dt - timedelta(seconds=120),
                CallRequest.requested_at <= call_dt + timedelta(seconds=120),
                ~CallRequest.request_uid.startswith("sync_"),
            )
            .all()
        )
        matched_crm = next((cr for cr in crm_match if _normalize_digits(cr.phone_number) == digits), None)
        if matched_crm:
            matched_crm.duration_seconds = real_dur
            continue

        lead = by_digits.get(digits)
        if not lead:
            c_name = (cl.name or "").strip() or f"Unknown ({cl.phone.strip()})"
            lead = Lead(
                customer_name=c_name,
                mobile_number=cl.phone.strip(),
                phone_last10=digits,
                lead_source="Phone Sync",
                lead_status="Not Connected" if cl.duration_sec <= 0 else "New",
                assigned_to_id=current_user.id,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            db.add(lead)
            db.flush()
            by_digits[digits] = lead

        call_req = CallRequest(
            request_uid=req_uid,
            lead_id=lead.id,
            staff_id=current_user.id,
            customer_name=lead.customer_name,
            phone_number=cl.phone.strip(),
            status=cl.call_type,
            duration_seconds=real_dur,
            requested_at=call_dt,
        )
        db.add(call_req)
        db.flush()

        outcome = "Connected" if cl.duration_sec > 0 else ("No Answer" if cl.call_type != "Missed" else "Missed Call")
        db.add(CallLog(
            call_request_id=call_req.id,
            lead_id=lead.id,
            staff_id=current_user.id,
            outcome=outcome,
            remarks=f"Synced {cl.call_type} call ({cl.duration_sec}s)",
            logged_at=call_dt,
        ))
        if not lead.last_contact_date or call_dt > lead.last_contact_date:
            lead.last_contact_date = call_dt
        calls_synced += 1

    db.commit()
    dedupe_phone_sync_for_db(db, user_id=current_user.id)
    return {
        "contacts_added": contacts_added,
        "contacts_updated": contacts_updated,
        "calls_synced": calls_synced,
    }


@router.post("/google-sheet-webhook")
def google_sheet_webhook(
    payload: dict,
    request: Request,
    db: Session = Depends(get_db),
):
    """Receive new leads from Google Sheets Apps Script and auto-assign round-robin to active staff."""
    import os
    from app.config import settings
    from app.models.models import Role

    expected = settings.GOOGLE_SHEET_SECRET or settings.SECRET_KEY
    provided = request.headers.get("X-Webhook-Secret", "")
    if not provided or provided != expected:
        raise HTTPException(status_code=401, detail="Invalid webhook secret.")

    raw_mobile = str(payload.get("mobile_number") or "").strip()
    mobile, alt_mobile = _split_phones(raw_mobile)
    digits = _normalize_digits(mobile)
    if len(digits) < 7:
        raise HTTPException(status_code=400, detail="valid mobile_number is required.")
    name = str(payload.get("customer_name") or "").strip()[:150] or f"Unknown ({mobile})"

    assigned_id = None
    assigned_username = str(payload.get("assigned_username") or "").strip().lower()
    if assigned_username:
        u = db.query(User).filter(User.username == assigned_username, User.is_active == True).first()
        if u:
            assigned_id = u.id

    existing_lead = db.query(Lead).filter(Lead.phone_last10 == digits).first()

    if existing_lead:
        existing_lead.customer_name = name
        city_val = str(payload.get("city") or "").strip()
        if city_val:
            existing_lead.city = city_val
        prod_val = str(payload.get("product_interest") or "").strip()
        if prod_val:
            existing_lead.product_interest = prod_val
        if assigned_id is not None:
            existing_lead.assigned_to_id = assigned_id
        db.commit()
        return {"status": "updated", "lead_id": existing_lead.id, "assigned_to_id": existing_lead.assigned_to_id}

    if assigned_id is None:
        staff_role = db.query(Role).filter(Role.name == "STAFF").first()
        if staff_role:
            active_staff = (
                db.query(User)
                .filter(User.role_id == staff_role.id, User.is_active == True)
                .order_by(User.id.asc())
                .all()
            )
            if active_staff:
                counts = {u.id: db.query(Lead).filter(Lead.assigned_to_id == u.id).count() for u in active_staff}
                assigned_id = min(counts, key=counts.get)

    lead = Lead(
        customer_name=name,
        mobile_number=mobile,
        phone_last10=digits,
        alternate_mobile=alt_mobile,
        city=str(payload.get("city") or "").strip()[:80] or None,
        product_interest=str(payload.get("product_interest") or "").strip()[:120] or None,
        lead_source="Google Sheet",
        lead_status="New",
        assigned_to_id=assigned_id,
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return {"status": "created", "lead_id": lead.id, "assigned_to_id": assigned_id}


@router.post("/google-sheet-sync")
def google_sheet_full_sync(
    payload: dict,
    request: Request,
    db: Session = Depends(get_db),
):
    """Sync one staff tab (e.g. Staff1..Staff4).
    - Adds/updates rows from the sheet for that staff member.
    - Removes untouched 'Google Sheet' leads (status='New', no calls, no follow-ups, no remarks)
      that were deleted/cleared from that staff tab.
    - Keeps every lead that has been called, followed up, saved with remarks, or status changed.
    """
    import os
    from app.config import settings

    expected = settings.GOOGLE_SHEET_SECRET or settings.SECRET_KEY
    provided = request.headers.get("X-Webhook-Secret", "")
    if not provided or provided != expected:
        raise HTTPException(status_code=401, detail="Invalid webhook secret.")

    assigned_username = str(payload.get("assigned_username") or "").strip().lower()
    if not assigned_username:
        raise HTTPException(status_code=400, detail="assigned_username is required.")

    staff = db.query(User).filter(User.username == assigned_username).first()
    if not staff:
        raise HTTPException(status_code=404, detail=f"Staff user '{assigned_username}' not found.")

    rows = payload.get("rows") or []
    sheet_digits: set[str] = set()
    # Scope to THIS advisor's leads so another advisor's Phone Sync contact never swallows a Google Sheet lead
    all_leads = db.query(Lead).filter(Lead.assigned_to_id == staff.id).all()
    by_digits: dict[str, Lead] = {}
    for l in all_leads:
        d = _normalize_digits(l.mobile_number)
        if not d:
            continue
        # Prefer existing Google Sheet row if both exist
        if d not in by_digits or l.lead_source == "Google Sheet":
            by_digits[d] = l

    created = 0
    updated = 0
    for r in rows:
        raw_mobile = str(r.get("mobile_number") or "").strip()
        mobile, alt_mobile = _split_phones(raw_mobile)
        digits = _normalize_digits(mobile)
        if len(digits) < 7:
            continue
        name = str(r.get("customer_name") or "").strip()[:150] or f"Unknown ({mobile})"
        sheet_digits.add(digits)
        existing = by_digits.get(digits)
        if existing:
            changed = False
            if existing.lead_source in ("Phone Sync", "Direct Dial") and existing.lead_status in ("New", "Not Connected", "Not Contacted"):
                existing.lead_source = "Google Sheet"
                changed = True
            if existing.customer_name != name and not (existing.customer_name and not existing.customer_name.startswith("Unknown (") and name.startswith("Unknown (")):
                existing.customer_name = name
                changed = True
            if alt_mobile and existing.alternate_mobile != alt_mobile:
                existing.alternate_mobile = alt_mobile
                changed = True
            city_val = str(r.get("city") or "").strip()[:80]
            if city_val and existing.city != city_val:
                existing.city = city_val
                changed = True
            prod_val = str(r.get("product_interest") or "").strip()[:120]
            if prod_val and existing.product_interest != prod_val:
                existing.product_interest = prod_val
                changed = True
            if existing.lead_status == "New" and existing.assigned_to_id != staff.id:
                existing.assigned_to_id = staff.id
                changed = True
            if changed:
                updated += 1
        else:
            lead = Lead(
                customer_name=name,
                mobile_number=mobile,
                phone_last10=digits,
                alternate_mobile=alt_mobile,
                city=str(r.get("city") or "").strip()[:80] or None,
                product_interest=str(r.get("product_interest") or "").strip()[:120] or None,
                lead_source="Google Sheet",
                lead_status="New",
                assigned_to_id=staff.id,
            )
            db.add(lead)
            db.flush()
            by_digits[digits] = lead
            created += 1

    # Remove untouched 'Google Sheet' leads for this staff member that are no longer in the sheet
    deleted = 0
    staff_sheet_leads = (
        db.query(Lead)
        .filter(
            Lead.lead_source == "Google Sheet",
            Lead.assigned_to_id == staff.id,
            Lead.lead_status == "New",
        )
        .all()
    )
    for l in staff_sheet_leads:
        d = _normalize_digits(l.mobile_number)
        if d in sheet_digits:
            continue
        has_calls = db.query(CallRequest).filter(CallRequest.lead_id == l.id).first() is not None
        has_followups = db.query(FollowUp).filter(FollowUp.lead_id == l.id).first() is not None
        has_remarks = db.query(LeadRemark).filter(LeadRemark.lead_id == l.id).first() is not None
        if not has_calls and not has_followups and not has_remarks:
            db.delete(l)
            deleted += 1

    db.commit()
    return {"status": "synced", "staff": staff.username, "created": created, "updated": updated, "deleted": deleted}
