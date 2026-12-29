from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ist_now() -> datetime:
    return datetime.now(IST)


def ist_today() -> date:
    return ist_now().date()


def ist_day_bounds_utc(target_date: date | None = None) -> tuple[datetime, datetime]:
    """Return [start_utc, end_utc_exclusive) for the given IST calendar day (12:00 AM–11:59:59.999 PM IST)."""
    d = target_date or ist_today()
    start_ist = datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=IST)
    end_ist = start_ist + timedelta(days=1)
    return start_ist.astimezone(timezone.utc), end_ist.astimezone(timezone.utc)


def ist_today_start_utc() -> datetime:
    start_utc, _ = ist_day_bounds_utc(ist_today())
    return start_utc


def ist_range_bounds_utc(start_d: date, end_d: date) -> tuple[datetime, datetime]:
    """Return [start_utc, end_utc_exclusive) covering start_d..end_d in IST."""
    s_ist = datetime(start_d.year, start_d.month, start_d.day, 0, 0, 0, tzinfo=IST)
    e_ist = datetime(end_d.year, end_d.month, end_d.day, 0, 0, 0, tzinfo=IST) + timedelta(days=1)
    return s_ist.astimezone(timezone.utc), e_ist.astimezone(timezone.utc)


def normalize_phone_last10(phone: str | None) -> str:
    if not phone:
        return ""
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    if len(digits) >= 4:
        return f"XXXXXX{digits[-4:]}"
    return "XXXXXX"


def as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
