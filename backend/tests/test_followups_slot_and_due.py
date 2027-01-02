import os
import tempfile
from datetime import timedelta
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database.session import Base, get_db
from app.models.models import LeadRemark
from app.utils.time_utils import ist_now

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


def test_followup_unique_slots_and_mandatory_due_popup(client):
    admin = client.post("/api/auth/setup-admin", json={
        "username": "admin_fu",
        "full_name": "Admin FU",
        "password": "AdminPassword123!",
    }).json()
    admin_h = {"Authorization": f"Bearer {admin['access_token']}"}

    staff1 = client.post("/api/users", headers=admin_h, json={
        "username": "advisor_one",
        "full_name": "Advisor One",
        "password": "Password123!",
        "role": "STAFF",
    }).json()
    staff2 = client.post("/api/users", headers=admin_h, json={
        "username": "advisor_two",
        "full_name": "Advisor Two",
        "password": "Password123!",
        "role": "STAFF",
    }).json()

    s1_tok = client.post("/api/auth/login", json={"username": "advisor_one", "password": "Password123!"}).json()["access_token"]
    s2_tok = client.post("/api/auth/login", json={"username": "advisor_two", "password": "Password123!"}).json()["access_token"]
    s1_h = {"Authorization": f"Bearer {s1_tok}"}
    s2_h = {"Authorization": f"Bearer {s2_tok}"}

    lead1 = client.post("/api/leads", headers=admin_h, json={
        "customer_name": "Rahul Sharma",
        "mobile_number": "9811111111",
        "assigned_to_id": staff1["id"],
    }).json()
    lead2 = client.post("/api/leads", headers=admin_h, json={
        "customer_name": "Priya Verma",
        "mobile_number": "9822222222",
        "assigned_to_id": staff1["id"],
    }).json()
    lead3 = client.post("/api/leads", headers=admin_h, json={
        "customer_name": "Karan Mehta",
        "mobile_number": "9833333333",
        "assigned_to_id": staff2["id"],
    }).json()

    now_ist = ist_now()
    today_str = now_ist.date().isoformat()
    tomorrow_str = (now_ist.date() + timedelta(days=1)).isoformat()

    # 1. Book 17:00 tomorrow for advisor_one -> succeeds
    r1 = client.post("/api/followups", headers=s1_h, json={
        "lead_id": lead1["id"],
        "followup_date": tomorrow_str,
        "followup_time": "17:00",
        "remarks": "Discuss Demat",
    })
    assert r1.status_code == 201
    fu1_id = r1.json()["id"]

    # 2. Same advisor, same date, same minute (with seconds) -> 409 Conflict
    r_dup = client.post("/api/followups", headers=s1_h, json={
        "lead_id": lead2["id"],
        "followup_date": tomorrow_str,
        "followup_time": "17:00:45",
        "remarks": "Second call",
    })
    assert r_dup.status_code == 409
    assert "Rahul Sharma" in r_dup.json()["detail"]
    assert "05:00 PM" in r_dup.json()["detail"]

    # 3. Different advisor, same date & time -> allowed
    r_other_adv = client.post("/api/followups", headers=s2_h, json={
        "lead_id": lead3["id"],
        "followup_date": tomorrow_str,
        "followup_time": "17:00",
        "remarks": "Own call",
    })
    assert r_other_adv.status_code == 201

    # 4. Booked slots endpoint lists 17:00 and respects exclude_id
    booked = client.get(f"/api/followups/booked-slots?followup_date={tomorrow_str}", headers=s1_h).json()
    assert [s["time"] for s in booked["slots"]] == ["17:00"]
    booked_excl = client.get(
        f"/api/followups/booked-slots?followup_date={tomorrow_str}&exclude_id={fu1_id}",
        headers=s1_h,
    ).json()
    assert booked_excl["slots"] == []

    # 5. Same advisor books 17:15 -> succeeds; rescheduling onto 17:00 -> 409 Conflict
    r2 = client.post("/api/followups", headers=s1_h, json={
        "lead_id": lead2["id"],
        "followup_date": tomorrow_str,
        "followup_time": "17:15",
        "remarks": "Follow-up 2",
    })
    assert r2.status_code == 201
    fu2_id = r2.json()["id"]

    resched_conflict = client.patch(f"/api/followups/{fu2_id}", headers=s1_h, json={
        "followup_date": tomorrow_str,
        "followup_time": "17:00",
    })
    assert resched_conflict.status_code == 409

    # Updating fu1's own remark does not conflict with itself
    patch_self = client.patch(f"/api/followups/{fu1_id}", headers=s1_h, json={"remarks": "Updated reason"})
    assert patch_self.status_code == 200

    # Completing fu1 frees 17:00 so fu2 can move into it
    assert client.patch(f"/api/followups/{fu1_id}", headers=s1_h, json={"is_completed": True}).status_code == 200
    assert client.patch(f"/api/followups/{fu2_id}", headers=s1_h, json={
        "followup_date": tomorrow_str,
        "followup_time": "17:00",
    }).status_code == 200

    # 6. Mandatory due pop-up API: create a due follow-up right now for advisor_one
    due_hm = f"{now_ist.hour:02d}:{now_ist.minute:02d}"
    r_due = client.post("/api/followups", headers=s1_h, json={
        "lead_id": lead1["id"],
        "followup_date": today_str,
        "followup_time": due_hm,
        "remarks": "Call at exact time",
    })
    assert r_due.status_code == 201
    due_id = r_due.json()["id"]

    # advisor_one sees it in /due; advisor_two & admin do NOT get blocked by advisor_one's follow-up
    due_s1 = client.get("/api/followups/due", headers=s1_h).json()
    assert len(due_s1["due"]) == 1
    assert due_s1["due"][0]["id"] == due_id
    assert client.get("/api/followups/due", headers=s2_h).json()["due"] == []
    assert client.get("/api/followups/due", headers=admin_h).json()["due"] == []

    # 7. Mandatory remark validation + reschedule conflict check + successful completion
    assert client.post(f"/api/followups/{due_id}/complete-with-remark", headers=s1_h, json={
        "remark": "  ",
    }).status_code == 400

    assert client.post(f"/api/followups/{due_id}/complete-with-remark", headers=s1_h, json={
        "remark": "Client asked to call back",
        "reschedule_date": tomorrow_str,
        "reschedule_time": "17:00",  # Already taken by fu2
    }).status_code == 409

    # Reschedule to a free slot (tomorrow 18:00) succeeds & clears /due
    ok_res = client.post(f"/api/followups/{due_id}/complete-with-remark", headers=s1_h, json={
        "remark": "Spoke to Rahul, will finalize tomorrow evening",
        "reschedule_date": tomorrow_str,
        "reschedule_time": "18:00",
    })
    assert ok_res.status_code == 200
    assert ok_res.json()["rescheduled_id"] is not None
    assert client.get("/api/followups/due", headers=s1_h).json()["due"] == []

    # Confirm remark was persisted on LeadRemark timeline
    db = TestingSessionLocal()
    try:
        remarks = db.query(LeadRemark).filter(LeadRemark.lead_id == lead1["id"]).all()
        assert any("finalize tomorrow evening" in r.remark for r in remarks)
    finally:
        db.close()
