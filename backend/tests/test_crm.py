import os
import tempfile
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database.session import Base, get_db

TEST_DB_FD, TEST_DB_PATH = tempfile.mkstemp(suffix=".db")
os.close(TEST_DB_FD)
SQLALCHEMY_DATABASE_URL = f"sqlite:///{TEST_DB_PATH}"

engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(scope="module")
def client():
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)


def test_full_crm_workflow(client):
    # 1. Setup initial admin
    res = client.get("/api/auth/setup-status")
    assert res.status_code == 200
    assert res.json()["needs_setup"] is True

    res = client.post("/api/auth/setup-admin", json={
        "username": "admin",
        "full_name": "Aman Admin",
        "password": "AdminPassword123!",
    })
    assert res.status_code == 200
    admin_token = res.json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # 2. Create staff account
    res = client.post("/api/users", headers=admin_headers, json={
        "username": "staff1",
        "full_name": "Rahul Staff",
        "password": "StaffPassword123!",
        "role": "STAFF",
    })
    assert res.status_code == 201
    staff1_id = res.json()["id"]

    # 3. Staff login
    res = client.post("/api/auth/login", json={"username": "staff1", "password": "StaffPassword123!"})
    assert res.status_code == 200
    staff_token = res.json()["access_token"]
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    # 4. Unauthorized access rejection (staff cannot list users or access admin dashboard)
    assert client.get("/api/users", headers=staff_headers).status_code == 403
    assert client.get("/api/dashboard/admin", headers=staff_headers).status_code == 403

    # 5. Admin creates 2 leads
    l1 = client.post("/api/leads", headers=admin_headers, json={
        "customer_name": "Vikram Mehta",
        "mobile_number": "9876543210",
        "lead_source": "Website",
        "lead_priority": "High",
    }).json()
    l2 = client.post("/api/leads", headers=admin_headers, json={
        "customer_name": "Priya Nair",
        "mobile_number": "9123456789",
        "lead_source": "Referral",
    }).json()

    # Staff sees 0 leads initially
    assert len(client.get("/api/leads", headers=staff_headers).json()) == 0

    # 6. Admin assigns l1 to staff1
    res = client.post("/api/leads/assign", headers=admin_headers, json={
        "lead_ids": [l1["id"]],
        "assigned_to_id": staff1_id,
        "remarks": "Call immediately",
    })
    assert res.status_code == 200

    # Staff now sees only l1
    staff_leads = client.get("/api/leads", headers=staff_headers).json()
    assert len(staff_leads) == 1
    assert staff_leads[0]["id"] == l1["id"]

    # Staff cannot reassign leads
    assert client.post("/api/leads/assign", headers=staff_headers, json={
        "lead_ids": [l1["id"]],
        "assigned_to_id": None,
    }).status_code == 403

    # Staff cannot access l2
    assert client.get(f"/api/leads/{l2['id']}", headers=staff_headers).status_code == 403

    # 7. Follow-up creation
    res = client.post("/api/followups", headers=staff_headers, json={
        "lead_id": l1["id"],
        "followup_date": "2026-12-25",
        "followup_type": "Phone Call",
        "remarks": "Discuss demat account",
    })
    assert res.status_code == 201

    # 8. Call request when device is offline
    res = client.post("/api/calls/request", headers=staff_headers, json={
        "lead_id": l1["id"],
        "phone_number": "9876543210",
    })
    assert res.status_code == 200
    assert res.json()["status"] == "Device Offline"

    # 9. Pair Android device
    res = client.post("/api/devices/pair", headers=staff_headers, json={
        "device_name": "Rahul Redmi Note",
        "device_model": "Redmi Note 12",
        "device_uid": "android-uid-001",
    })
    assert res.status_code == 200
    device_token = res.json()["device_token"]
    assert device_token

    # 10. Direct dial unknown number, end call, check pending disposition, upload recording with device_token
    res = client.post("/api/calls/request", headers=staff_headers, json={
        "phone_number": "9988776655",
    })
    assert res.status_code == 200
    unknown_call_id = res.json()["id"]

    res = client.post(f"/api/calls/{unknown_call_id}/end", headers=staff_headers)
    assert res.status_code == 200
    assert res.json()["status"] == "Ended"

    res = client.get("/api/calls/pending-disposition", headers=staff_headers)
    assert res.status_code == 200
    assert res.json()["pending"]["id"] == unknown_call_id

    res = client.post(
        f"/api/calls/{unknown_call_id}/recording",
        headers={"Authorization": f"Bearer {device_token}"},
        files={"file": ("test_call.m4a", b"FAKEAUDIOBYTES", "audio/mp4")},
    )
    assert res.status_code == 200
    assert res.json()["recording_status"] == "Uploaded"

    res = client.get(f"/api/calls/{unknown_call_id}/recording?token={staff_token}")
    assert res.status_code == 200
    assert res.content == b"FAKEAUDIOBYTES"

    # 11. Admin views staff dashboard
    res = client.get(f"/api/dashboard/staff/{staff1_id}", headers=admin_headers)
    assert res.status_code == 200
    assert res.json()["staff"]["id"] == staff1_id

    # 12. Phone sync
    res = client.post("/api/leads/sync-phone", headers=staff_headers, json={
        "contacts": [{"name": "Suresh Rao", "phone": "9988776655"}],
        "call_logs": [],
    })
    assert res.status_code == 200
    assert res.json()["contacts_updated"] == 1

    # 13. CSV Export
    res = client.get("/api/leads/export/csv", headers=admin_headers)
    assert res.status_code == 200
    assert "Vikram Mehta" in res.text
