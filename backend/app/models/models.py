from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, String, Text, Boolean, DateTime, Date, Time,
    ForeignKey, Index
)
from sqlalchemy.orm import relationship
from app.database.session import Base


def utcnow():
    return datetime.now(timezone.utc)


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(32), unique=True, nullable=False, index=True)  # ADMIN, STAFF
    description = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    users = relationship("User", back_populates="role")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(120), unique=True, nullable=True)
    phone = Column(String(20), nullable=True)
    password_hash = Column(String(255), nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    last_activity_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    role = relationship("Role", back_populates="users")
    assigned_leads = relationship("Lead", foreign_keys="Lead.assigned_to_id", back_populates="assigned_to")
    devices = relationship("AndroidDevice", back_populates="user")


class Lead(Base):
    __tablename__ = "leads"

    id = Column(Integer, primary_key=True, index=True)
    customer_name = Column(String(150), nullable=False, index=True)
    mobile_number = Column(String(20), nullable=False, index=True)
    phone_last10 = Column(String(12), nullable=True, index=True)
    alternate_mobile = Column(String(20), nullable=True)
    email = Column(String(120), nullable=True)
    city = Column(String(80), nullable=True)
    state = Column(String(80), nullable=True)
    address = Column(Text, nullable=True)

    lead_source = Column(String(50), default="Manual", nullable=False, index=True)
    campaign_name = Column(String(120), nullable=True)
    product_interest = Column(String(120), nullable=True)
    lead_priority = Column(String(20), default="Medium", nullable=False, index=True)
    lead_status = Column(String(50), default="New", nullable=False, index=True)
    client_code = Column(String(64), nullable=True, index=True)
    account_sub_status = Column(String(32), nullable=True, default="Working")

    assigned_to_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    last_contact_date = Column(DateTime(timezone=True), nullable=True)
    next_followup_date = Column(Date, nullable=True, index=True)
    next_followup_time = Column(Time, nullable=True)
    remarks = Column(Text, nullable=True)

    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    assigned_to = relationship("User", foreign_keys=[assigned_to_id], back_populates="assigned_leads")
    assignments = relationship("LeadAssignment", back_populates="lead", cascade="all, delete-orphan")
    lead_remarks = relationship("LeadRemark", back_populates="lead", cascade="all, delete-orphan")
    followups = relationship("FollowUp", back_populates="lead", cascade="all, delete-orphan")
    call_requests = relationship("CallRequest", back_populates="lead", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_leads_mobile_status", "mobile_number", "lead_status"),
    )


class LeadAssignment(Base):
    __tablename__ = "lead_assignments"

    id = Column(Integer, primary_key=True, index=True)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=False, index=True)
    previous_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    new_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    assigned_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    remarks = Column(Text, nullable=True)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    lead = relationship("Lead", back_populates="assignments")


class LeadRemark(Base):
    __tablename__ = "lead_remarks"

    id = Column(Integer, primary_key=True, index=True)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    remark = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    lead = relationship("Lead", back_populates="lead_remarks")


class FollowUp(Base):
    __tablename__ = "followups"

    id = Column(Integer, primary_key=True, index=True)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_to_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    followup_date = Column(Date, nullable=False, index=True)
    followup_time = Column(Time, nullable=True)
    followup_type = Column(String(40), default="Phone Call", nullable=False)
    remarks = Column(Text, nullable=True)
    is_completed = Column(Boolean, default=False, nullable=False, index=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    lead = relationship("Lead", back_populates="followups")
    assigned_to = relationship("User", foreign_keys=[assigned_to_id])


class AndroidDevice(Base):
    __tablename__ = "android_devices"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    device_name = Column(String(120), nullable=False)
    device_model = Column(String(120), nullable=True)
    device_uid = Column(String(128), unique=True, nullable=False, index=True)
    device_token = Column(String(255), unique=True, nullable=False, index=True)
    device_token_hash = Column(String(64), unique=True, nullable=True, index=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_online = Column(Boolean, default=False, nullable=False)
    last_seen_at = Column(DateTime(timezone=True), nullable=True)
    paired_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="devices")
    sessions = relationship("DeviceSession", back_populates="device", cascade="all, delete-orphan")


class DeviceSession(Base):
    __tablename__ = "device_sessions"

    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(Integer, ForeignKey("android_devices.id", ondelete="CASCADE"), nullable=False, index=True)
    connected_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    disconnected_at = Column(DateTime(timezone=True), nullable=True)
    ip_address = Column(String(64), nullable=True)

    device = relationship("AndroidDevice", back_populates="sessions")


class CallRequest(Base):
    __tablename__ = "call_requests"

    id = Column(Integer, primary_key=True, index=True)
    request_uid = Column(String(64), unique=True, nullable=False, index=True)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=False, index=True)
    staff_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    device_id = Column(Integer, ForeignKey("android_devices.id", ondelete="SET NULL"), nullable=True)
    customer_name = Column(String(150), nullable=False)
    phone_number = Column(String(20), nullable=False)
    status = Column(String(32), default="Requested", nullable=False, index=True)
    requested_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    dialler_opened_at = Column(DateTime(timezone=True), nullable=True)
    connected_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    duration_seconds = Column(Integer, default=0, nullable=False)
    recording_status = Column(String(32), default="Not Available", nullable=False)
    recording_error = Column(String(255), nullable=True)

    lead = relationship("Lead", back_populates="call_requests")
    staff = relationship("User", foreign_keys=[staff_id])
    call_log = relationship("CallLog", back_populates="call_request", uselist=False, cascade="all, delete-orphan")


class CallLog(Base):
    __tablename__ = "call_logs"

    id = Column(Integer, primary_key=True, index=True)
    call_request_id = Column(Integer, ForeignKey("call_requests.id", ondelete="CASCADE"), unique=True, nullable=False)
    lead_id = Column(Integer, ForeignKey("leads.id", ondelete="CASCADE"), nullable=False, index=True)
    staff_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    outcome = Column(String(50), nullable=False)
    remarks = Column(Text, nullable=True)
    next_followup_date = Column(Date, nullable=True)
    recording_filename = Column(String(255), nullable=True)
    logged_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    call_request = relationship("CallRequest", back_populates="call_log")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(60), nullable=False)
    entity_id = Column(String(64), nullable=True)
    details = Column(Text, nullable=True)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ApplicationSetting(Base):
    __tablename__ = "application_settings"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(80), unique=True, nullable=False, index=True)
    value = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    sender_name = Column(String(120), nullable=False)
    sender_role = Column(String(32), nullable=False, default="ADVISOR")
    message = Column(Text, nullable=True)
    file_name = Column(String(255), nullable=True)
    file_stored_name = Column(String(255), nullable=True)
    file_mime = Column(String(120), nullable=True)
    file_size = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
