import os
import tempfile
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database.session import Base, get_db
from app.models.models import AndroidDevice, User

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


@pytest.fixture(scope="module")
def client():
    app.dependency_overrides[get_db] = override_get_db
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    app.dependency_overrides.clear()
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)


def test_new_upgrades_end_to_end(client):
    # Setup admin & staff
    res = client.post("/api/auth/setup-admin", json={
        "username": "admin_up",
        "full_name": "Admin Upgrade",
        "password": "AdminPassword123!",
    })
    assert res.status_code == 200
    admin_headers = {"Authorization": f"Bearer {res.json()['access_token']}"}

    staff_res = client.post("/api/users", headers=admin_headers, json={
        "username": "staff_up",
        "full_name": "Staff Upgrade",
        "password": "StaffPassword123!",
        "role": "STAFF",
    })
    assert staff_res.status_code == 201
    staff_id = staff_res.json()["id"]

    staff_login = client.post("/api/auth/login", json={"username": "staff_up", "password": "StaffPassword123!"})
    assert staff_login.status_code == 200
    staff_headers = {"Authorization": f"Bearer {staff_login.json()['access_token']}"}

    # 1. Create lead & verify phone_last10 + pagination + sidebar count consistency
    lead = client.post("/api/leads", headers=admin_headers, json={
        "customer_name": "Test Client",
        "mobile_number": "+91 9876543210",
        "assigned_to_id": staff_id,
    }).json()

    paged = client.get("/api/leads?paginated=true&filter_mode=all&page=1&limit=10", headers=admin_headers).json()
    assert paged["total"] == 1
    assert paged["items"][0]["id"] == lead["id"]

    dup = client.get("/api/leads/check-duplicate?mobile=9876543210", headers=staff_headers).json()
    assert dup["is_duplicate"] is True

    # 2. Device token hashing (plaintext token NOT stored in DB, yet works via hash lookup)
    pair = client.post("/api/devices/pair", headers=staff_headers, json={
        "device_name": "Vivo Y20",
        "device_model": "V2027",
        "device_uid": "test-uid-hash-001",
    }).json()
    raw_dev_token = pair["device_token"]
    db = TestingSessionLocal()
    try:
        dev = db.query(AndroidDevice).filter(AndroidDevice.id == pair["device_id"]).first()
        assert dev is not None
        assert dev.device_token != raw_dev_token
        assert dev.device_token.startswith("sha256:")
        assert dev.device_token_hash
    finally:
        db.close()

    # 3. Call history scope=today & scope=all pagination + sidebar counts match
    call_res = client.post("/api/calls/request", headers=staff_headers, json={
        "lead_id": lead["id"],
        "phone_number": "9876543210",
    }).json()
    assert call_res["status"] == "Device Offline"

    today_hist = client.get("/api/calls/history?paginated=true&scope=today&page=1&limit=25", headers=staff_headers).json()
    all_hist = client.get("/api/calls/history?paginated=true&scope=all&page=1&limit=25", headers=staff_headers).json()
    assert today_hist["total"] == 1
    assert all_hist["total"] == 1

    counts = client.get("/api/dashboard/sidebar-counts", headers=staff_headers).json()
    assert counts["calls"] == 1
    assert counts["calls_today"] == 1
    assert counts["calls_total"] == 1

    admin_dash = client.get("/api/dashboard/admin", headers=admin_headers).json()
    assert admin_dash["cards"]["total_leads"] == 1
    assert admin_dash["cards"]["calls_today"] == 1

    # 4. Server-side mask_numbers enforcement
    client.post("/api/settings/advisor-ui", headers=admin_headers, json={"mask_numbers": True})
    masked_leads = client.get("/api/leads?filter_mode=all", headers=staff_headers).json()
    assert masked_leads[0]["mobile_number"] == "XXXXXX3210"
    # Advisor can STILL dial by lead_id with masked number!
    masked_call = client.post("/api/calls/request", headers=staff_headers, json={
        "lead_id": lead["id"],
        "phone_number": "XXXXXX3210",
    })
    assert masked_call.status_code == 200
    # Admin always sees full unmasked number
    admin_leads = client.get("/api/leads?filter_mode=all", headers=admin_headers).json()
    assert "9876543210" in admin_leads[0]["mobile_number"]

    # 5. Chat HTML attachment forced to download with nosniff
    chat_post = client.post(
        "/api/chat/messages",
        headers=staff_headers,
        data={"message": "Check file"},
        files={"file": ("evil.html", b"<script>alert(1)</script>", "text/html")},
    )
    assert chat_post.status_code == 201
    stored = chat_post.json()["file_stored_name"]
    chat_get = client.get(f"/api/chat/files/{stored}", headers=staff_headers)
    assert chat_get.status_code == 200
    assert "attachment" in chat_get.headers.get("content-disposition", "").lower()
    assert chat_get.headers.get("x-content-type-options") == "nosniff"
    # Clean up test chat message & file
    client.delete(f"/api/chat/messages/{chat_post.json()['id']}", headers=admin_headers)

    # 6. Analytics endpoints return 200 cleanly
    assert client.get("/api/dashboard/activity?mode=week", headers=admin_headers).status_code == 200
    assert client.get("/api/dashboard/talk-time?mode=week", headers=admin_headers).status_code == 200
    assert client.get("/api/dashboard/staff", headers=staff_headers).status_code == 200

    # 7. Rate-limit isolation: wrong password for user A shouldn't affect admin login
    for _ in range(15):
        client.post("/api/auth/login", json={"username": "wrong_user_a", "password": "wrongpass"})
    assert client.post("/api/auth/login", json={"username": "wrong_user_a", "password": "wrongpass"}).status_code == 429
    assert client.post("/api/auth/login", json={"username": "admin_up", "password": "AdminPassword123!"}).status_code == 200
