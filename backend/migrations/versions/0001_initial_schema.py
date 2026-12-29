"""Baseline migration adding phone_last10 and device_token_hash safely

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-29
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())

    if "leads" in tables:
        lead_cols = {c["name"] for c in inspector.get_columns("leads")}
        if "phone_last10" not in lead_cols:
            op.add_column("leads", sa.Column("phone_last10", sa.String(length=12), nullable=True))
            op.create_index("ix_leads_phone_last10", "leads", ["phone_last10"])

    if "android_devices" in tables:
        dev_cols = {c["name"] for c in inspector.get_columns("android_devices")}
        if "device_token_hash" not in dev_cols:
            op.add_column("android_devices", sa.Column("device_token_hash", sa.String(length=64), nullable=True))
            op.create_index("ix_android_devices_device_token_hash", "android_devices", ["device_token_hash"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())

    if "android_devices" in tables:
        dev_cols = {c["name"] for c in inspector.get_columns("android_devices")}
        if "device_token_hash" in dev_cols:
            op.drop_index("ix_android_devices_device_token_hash", table_name="android_devices")
            op.drop_column("android_devices", "device_token_hash")

    if "leads" in tables:
        lead_cols = {c["name"] for c in inspector.get_columns("leads")}
        if "phone_last10" in lead_cols:
            op.drop_index("ix_leads_phone_last10", table_name="leads")
            op.drop_column("leads", "phone_last10")
