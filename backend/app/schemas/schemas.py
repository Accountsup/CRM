from datetime import datetime, date, time
from typing import Optional, List
from pydantic import BaseModel, Field


# --- Auth & Users ---
class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=4, max_length=128)


class SetupAdminRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    email: Optional[str] = None
    phone: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserOut"


class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    email: Optional[str] = None
    phone: Optional[str] = None
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="STAFF", pattern="^(ADMIN|STAFF)$")


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    role: str
    is_active: bool
    last_login_at: Optional[datetime] = None
    last_activity_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


# --- Leads ---
class LeadCreate(BaseModel):
    customer_name: str = Field(..., min_length=1, max_length=150)
    mobile_number: str = Field(..., min_length=7, max_length=20)
    alternate_mobile: Optional[str] = None
    email: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    lead_source: str = "Manual"
    campaign_name: Optional[str] = None
    product_interest: Optional[str] = None
    lead_priority: str = "Medium"
    lead_status: str = "New"
    client_code: Optional[str] = None
    account_sub_status: Optional[str] = "Working"
    assigned_to_id: Optional[int] = None
    next_followup_date: Optional[date] = None
    next_followup_time: Optional[time] = None
    remarks: Optional[str] = None


class LeadUpdate(BaseModel):
    customer_name: Optional[str] = None
    mobile_number: Optional[str] = None
    alternate_mobile: Optional[str] = None
    email: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    lead_source: Optional[str] = None
    campaign_name: Optional[str] = None
    product_interest: Optional[str] = None
    lead_priority: Optional[str] = None
    lead_status: Optional[str] = None
    client_code: Optional[str] = None
    account_sub_status: Optional[str] = None
    next_followup_date: Optional[date] = None
    next_followup_time: Optional[time] = None
    remarks: Optional[str] = None


class LeadOut(BaseModel):
    id: int
    customer_name: str
    mobile_number: str
    alternate_mobile: Optional[str] = None
    email: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    lead_source: str
    campaign_name: Optional[str] = None
    product_interest: Optional[str] = None
    lead_priority: str
    lead_status: str
    client_code: Optional[str] = None
    account_sub_status: Optional[str] = None
    assigned_to_id: Optional[int] = None
    assigned_to_name: Optional[str] = None
    last_contact_date: Optional[datetime] = None
    next_followup_date: Optional[date] = None
    next_followup_time: Optional[time] = None
    remarks: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class LeadAssignRequest(BaseModel):
    lead_ids: List[int] = Field(..., min_length=1)
    assigned_to_id: Optional[int] = None  # None = move to unassigned queue
    remarks: Optional[str] = None


class LeadRemarkCreate(BaseModel):
    remark: str = Field(..., min_length=1)


# --- Follow-ups ---
class FollowUpCreate(BaseModel):
    lead_id: int
    followup_date: date
    followup_time: Optional[time] = None
    followup_type: str = "Phone Call"
    remarks: Optional[str] = None


class FollowUpUpdate(BaseModel):
    followup_date: Optional[date] = None
    followup_time: Optional[time] = None
    followup_type: Optional[str] = None
    remarks: Optional[str] = None
    is_completed: Optional[bool] = None


class FollowUpRemarkComplete(BaseModel):
    remark: str = Field(..., min_length=1)
    reschedule_date: Optional[date] = None
    reschedule_time: Optional[time] = None
    followup_type: Optional[str] = None


# --- Calls ---
class CallRequestCreate(BaseModel):
    lead_id: Optional[int] = None
    phone_number: str = Field(..., min_length=7, max_length=20)


class CallOutcomeCreate(BaseModel):
    outcome: str = Field(..., min_length=1, max_length=50)
    remarks: Optional[str] = None
    next_followup_date: Optional[date] = None


# --- Android Devices ---
class DevicePairRequest(BaseModel):
    device_name: str = Field(..., min_length=1, max_length=120)
    device_model: Optional[str] = None
    device_uid: str = Field(..., min_length=4, max_length=128)


class DevicePairResponse(BaseModel):
    device_id: int
    device_token: str
    user_id: int
    username: str
    full_name: str


# --- Settings ---
class SettingUpdate(BaseModel):
    key: str
    value: Optional[str] = None


# --- Phone Contacts & Call Log Sync ---
class PhoneContactItem(BaseModel):
    name: str
    phone: str


class PhoneCallLogItem(BaseModel):
    name: Optional[str] = None
    phone: str
    call_type: str = "Outgoing"
    timestamp_ms: int
    duration_sec: int = 0


class PhoneSyncRequest(BaseModel):
    contacts: List[PhoneContactItem] = []
    call_logs: List[PhoneCallLogItem] = []
