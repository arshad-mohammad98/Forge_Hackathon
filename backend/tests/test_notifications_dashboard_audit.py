"""Integration tests for notifications, announcements, dashboard stats, audit logs, and demo seeder."""

from collections.abc import Generator
import csv
import io
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import rate_limiter
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models import (
    AccountStatus,
    AuditLog,
    Department,
    Incident,
    Notification,
    NotificationType,
    User,
    UserRole,
    Institution,
)
from scripts.seed_demo_incidents import seed_demo_incidents_data
from scripts.seed_dev import seed_dev_data

TEST_PASSWORD = "DashTestPassword1"


@pytest.fixture()
def platform_env() -> Generator[
    tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User]],
    None,
    None,
]:
    """Create isolated multi-institution SQLite database and multi-role users."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_conn: object, _record: object) -> None:
        cursor = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSession()

    dit = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="demo-it.edu",
        is_active=True,
    )
    su = Institution(
        name="Sample University",
        code="SU",
        email_domain="sample-uni.edu",
        is_active=True,
    )
    db.add_all([dit, su])
    db.flush()

    dit_cse = Department(institution_id=dit.id, name="Computer Science & Engineering")
    dit_it = Department(institution_id=dit.id, name="Information Technology")
    su_it = Department(institution_id=su.id, name="University Security")
    db.add_all([dit_cse, dit_it, su_it])
    db.flush()

    pw_hash = hash_password(TEST_PASSWORD)
    users = {
        "dit_student": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Alice Student",
            email="alice@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_student_pending": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.PENDING_VERIFICATION,
            full_name="Pending Student",
            email="pending@demo-it.edu",
            password_hash=pw_hash,
            email_verified=False,
        ),
        "dit_faculty": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.FACULTY,
            status=AccountStatus.ACTIVE,
            full_name="Prof. Carol",
            email="carol@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin1": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Dana Admin",
            email="dana@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin2": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Evan Admin",
            email="evan@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_student": User(
            institution_id=su.id,
            department_id=su_it.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Frank SU Student",
            email="frank@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_admin": User(
            institution_id=su.id,
            department_id=su_it.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Grace SU Admin",
            email="grace@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "super_admin": User(
            institution_id=None,
            department_id=None,
            role=UserRole.SUPER_ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Platform Super Admin",
            email="superadmin@cyberplatform.local",
            password_hash=pw_hash,
            email_verified=True,
        ),
    }
    db.add_all(users.values())
    db.commit()

    def _override_get_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    rate_limiter.reset()

    with TestClient(app) as client:
        yield (
            client,
            db,
            {"dit": dit, "su": su},
            {"dit_cse": dit_cse, "dit_it": dit_it, "su_it": su_it},
            users,
        )

    app.dependency_overrides.clear()
    rate_limiter.reset()
    db.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _hdr(user: User) -> dict[str, str]:
    token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {token}"}


def test_incident_notifications_critical_alerts_and_isolation(
    platform_env: tuple,
) -> None:
    """Verify notifications for reporter/admins, no leaked note bodies, and user scoping."""
    client, _db, _insts, _depts, users = platform_env

    # 1. Submit low-severity incident -> reporter gets confirmation, admins get NO critical_alert
    res_low = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_student"]),
        data={"type": "other", "description": "Minor notice board spam message reported."},
    )
    assert res_low.status_code == 201
    low_id = res_low.json()["id"]

    stu_notifs = client.get("/api/notifications", headers=_hdr(users["dit_student"])).json()
    assert stu_notifs["total"] == 1
    assert stu_notifs["items"][0]["type"] == "incident_submitted"
    assert stu_notifs["items"][0]["link"] == f"/app/reports/{low_id}"

    assert (
        client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin1"])).json()[
            "unread_count"
        ]
        == 0
    )

    # 2. Submit high-severity incident (malware) -> ALL active DIT admins get critical_alert, SU admin gets 0
    res_high = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_student"]),
        data={"type": "malware", "description": "Ransomware dropper binary found in lab folder."},
    )
    assert res_high.status_code == 201
    high_id = res_high.json()["id"]

    adm1_notifs = client.get("/api/notifications", headers=_hdr(users["dit_admin1"])).json()
    adm2_notifs = client.get("/api/notifications", headers=_hdr(users["dit_admin2"])).json()
    su_adm_notifs = client.get("/api/notifications", headers=_hdr(users["su_admin"])).json()
    assert adm1_notifs["total"] == 1
    assert adm2_notifs["total"] == 1
    assert adm1_notifs["items"][0]["type"] == "critical_alert"
    assert adm1_notifs["items"][0]["link"] == f"/app/incidents/{high_id}"
    assert su_adm_notifs["total"] == 0

    # 3. Assign to admin2 -> admin2 gets incident_assigned notification
    assert (
        client.patch(
            f"/api/admin/incidents/{high_id}/assign",
            headers=_hdr(users["dit_admin1"]),
            json={"assignee_id": users["dit_admin2"].id},
        ).status_code
        == 200
    )
    adm2_types = [
        item["type"]
        for item in client.get("/api/notifications", headers=_hdr(users["dit_admin2"])).json()["items"]
    ]
    assert "incident_assigned" in adm2_types

    # 4. Internal note NEVER notifies reporter; reporter_visible note notifies reporter WITHOUT body leak
    secret_note = "INTERNAL_SECRET_DIAGNOSTIC_STRING_XYZ"
    assert (
        client.post(
            f"/api/admin/incidents/{high_id}/notes",
            headers=_hdr(users["dit_admin1"]),
            json={"body": secret_note, "visibility": "internal"},
        ).status_code
        == 201
    )
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_student"])).json()["unread_count"] == 2

    visible_note = "VISIBLE_NOTE_BODY_ABC: Please change your campus SSO password."
    assert (
        client.post(
            f"/api/admin/incidents/{high_id}/notes",
            headers=_hdr(users["dit_admin1"]),
            json={"body": visible_note, "visibility": "reporter_visible"},
        ).status_code
        == 201
    )
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_student"])).json()["unread_count"] == 3

    # 5. Status change notifies reporter
    assert (
        client.post(
            f"/api/admin/incidents/{high_id}/status",
            headers=_hdr(users["dit_admin1"]),
            json={"status": "under_review"},
        ).status_code
        == 200
    )
    stu_all = client.get("/api/notifications", headers=_hdr(users["dit_student"])).json()
    assert stu_all["total"] == 4
    stu_dump = json.dumps(stu_all)
    assert secret_note not in stu_dump
    assert visible_note not in stu_dump

    # 6. Reporter reply notifies assignee (high_id -> admin2 only) AND all admins if unassigned (low_id)
    adm1_before = client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin1"])).json()["unread_count"]
    adm2_before = client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin2"])).json()["unread_count"]
    assert (
        client.post(
            f"/api/incidents/{high_id}/notes",
            headers=_hdr(users["dit_student"]),
            json={"body": "I updated my password."},
        ).status_code
        == 201
    )
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin1"])).json()["unread_count"] == adm1_before
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin2"])).json()["unread_count"] == adm2_before + 1

    assert (
        client.post(
            f"/api/incidents/{low_id}/notes",
            headers=_hdr(users["dit_student"]),
            json={"body": "Added extra context on unassigned report."},
        ).status_code
        == 201
    )
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_admin1"])).json()["unread_count"] == adm1_before + 1

    # 7. Notification isolation & read endpoints
    target_notif_id = stu_all["items"][0]["id"]
    assert (
        client.post(
            f"/api/notifications/{target_notif_id}/read",
            headers=_hdr(users["su_student"]),
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/notifications/{target_notif_id}/read",
            headers=_hdr(users["dit_student"]),
        ).status_code
        == 200
    )
    unread_res = client.get(
        "/api/notifications?unread_only=true",
        headers=_hdr(users["dit_student"]),
    ).json()
    assert unread_res["total"] == 3
    assert all(item["id"] != target_notif_id for item in unread_res["items"])

    read_all = client.post("/api/notifications/read-all", headers=_hdr(users["dit_student"]))
    assert read_all.status_code == 200
    assert read_all.json()["updated_count"] == 3
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_student"])).json()["unread_count"] == 0


def test_announcements_stay_within_institution_and_audit_logged(
    platform_env: tuple,
) -> None:
    """Admin broadcast delivers only to active verified users of their institution."""
    client, db, insts, _depts, users = platform_env

    # Non-admins forbidden
    for non_admin in (users["dit_student"], users["dit_faculty"], users["super_admin"]):
        assert (
            client.post(
                "/api/admin/announcements",
                headers=_hdr(non_admin),
                json={"title": "Test", "body": "Attempted broadcast"},
            ).status_code
            == 403
        )

    res = client.post(
        "/api/admin/announcements",
        headers=_hdr(users["dit_admin1"]),
        json={
            "title": "Campus MFA Maintenance",
            "body": "Expect brief Duo re-authentication tonight at 23:00 UTC.",
        },
    )
    assert res.status_code == 201
    # Active DIT users: dit_student, dit_faculty, dit_admin1, dit_admin2 (4 total; excludes dit_student_pending & SU users)
    assert res.json()["recipient_count"] == 4

    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_student"])).json()["unread_count"] == 1
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["dit_faculty"])).json()["unread_count"] == 1
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["su_student"])).json()["unread_count"] == 0
    assert client.get("/api/notifications/unread-count", headers=_hdr(users["su_admin"])).json()["unread_count"] == 0

    pending_count = db.scalar(
        select(Notification.id).where(Notification.user_id == users["dit_student_pending"].id)
    )
    assert pending_count is None

    audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "announcement.created",
            AuditLog.institution_id == insts["dit"].id,
        )
    )
    assert audit is not None
    assert audit.metadata_json["recipient_count"] == 4


def test_dashboard_metrics_timeseries_department_risk_and_faculty_summary(
    platform_env: tuple,
) -> None:
    """Verify SQL dashboard math, zero-filled timeseries, department risk weights, and role boundaries."""
    client, db, _insts, depts, users = platform_env
    adm_hdr = _hdr(users["dit_admin1"])

    # Known small dataset in DIT:
    # 1) Student (CSE): malware -> high, open (new), created 2 days ago
    # 2) Faculty (IT): phishing+url -> medium, resolved 12h after creation (2 days ago -> resolved yesterday)
    # 3) Student (CSE): other -> low, open (new), created today
    r1 = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_student"]),
        data={"type": "malware", "description": "Malware test incident 1 in CSE."},
    )
    r2 = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_faculty"]),
        data={
            "type": "phishing",
            "description": "Phishing test incident 2 in IT.",
            "suspicious_url": "https://phish.example.test/login",
        },
    )
    r3 = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_student"]),
        data={"type": "other", "description": "Low severity test incident 3 in CSE."},
    )
    # Cross-institution SU incident must NEVER affect DIT counts
    client.post(
        "/api/incidents",
        headers=_hdr(users["su_student"]),
        data={"type": "malware", "description": "Sample University isolated malware report."},
    )

    id1, id2, id3 = r1.json()["id"], r2.json()["id"], r3.json()["id"]

    # Resolve id2 cleanly via workflow endpoints
    assert client.post(f"/api/admin/incidents/{id2}/status", headers=adm_hdr, json={"status": "under_review"}).status_code == 200
    assert client.post(f"/api/admin/incidents/{id2}/status", headers=adm_hdr, json={"status": "investigating"}).status_code == 200
    assert (
        client.post(
            f"/api/admin/incidents/{id2}/status",
            headers=adm_hdr,
            json={
                "status": "resolved",
                "resolution_outcome": "false_alarm",
                "resolution_summary": "Verified false alarm.",
            },
        ).status_code
        == 200
    )

    now = datetime.now(timezone.utc)
    inc1 = db.get(Incident, id1)
    inc2 = db.get(Incident, id2)
    inc3 = db.get(Incident, id3)
    assert inc1 and inc2 and inc3
    inc1.created_at = now - timedelta(days=2)
    inc2.created_at = now - timedelta(days=2)
    inc2.resolved_at = inc2.created_at + timedelta(hours=12)
    inc3.created_at = now
    db.commit()

    # Non-admins forbidden from dashboard
    for caller in (users["dit_student"], users["dit_faculty"], users["super_admin"]):
        assert client.get("/api/admin/dashboard/summary", headers=_hdr(caller)).status_code == 403
        assert client.get("/api/admin/dashboard/timeseries", headers=_hdr(caller)).status_code == 403
        assert client.get("/api/admin/dashboard/by-department", headers=_hdr(caller)).status_code == 403
        assert client.get("/api/admin/dashboard/recent-activity", headers=_hdr(caller)).status_code == 403

    summary = client.get("/api/admin/dashboard/summary", headers=adm_hdr)
    assert summary.status_code == 200
    s_data = summary.json()
    assert s_data["total_incidents"] == 3
    assert s_data["open_incidents"] == 2
    assert s_data["high_critical_open"] == 1
    assert s_data["resolved_last_7_days"] == 1
    assert s_data["avg_resolution_hours"] == pytest.approx(12.0, abs=0.05)
    assert s_data["by_status"]["new"] == 2
    assert s_data["by_status"]["resolved"] == 1
    assert s_data["by_severity"]["high"] == 1
    assert s_data["by_severity"]["medium"] == 1
    assert s_data["by_severity"]["low"] == 1
    assert s_data["by_type"]["malware"] == 1

    # Timeseries has exact length with zero-filled gap day (yesterday == 0)
    ts = client.get("/api/admin/dashboard/timeseries?days=5", headers=adm_hdr).json()
    assert ts["days"] == 5
    assert len(ts["points"]) == 5
    by_day = {pt["date"]: pt["count"] for pt in ts["points"]}
    assert by_day[(now - timedelta(days=2)).date().isoformat()] == 2
    assert by_day[(now - timedelta(days=1)).date().isoformat()] == 0
    assert by_day[now.date().isoformat()] == 1

    # Department risk: CSE has high(6) + low(1) = 7; IT has medium(3) = 3
    dept_risk = client.get("/api/admin/dashboard/by-department", headers=adm_hdr).json()
    by_dept_id = {row["department_id"]: row for row in dept_risk}
    assert by_dept_id[depts["dit_cse"].id]["risk_score"] == 7
    assert by_dept_id[depts["dit_cse"].id]["incident_count"] == 2
    assert by_dept_id[depts["dit_cse"].id]["open_count"] == 2
    assert by_dept_id[depts["dit_it"].id]["risk_score"] == 3
    assert by_dept_id[depts["dit_it"].id]["open_count"] == 0

    # Recent activity returns <= 15 entries with no sensitive data
    recent = client.get("/api/admin/dashboard/recent-activity", headers=adm_hdr).json()
    assert 1 <= len(recent) <= 15
    assert all("metadata" not in item for item in recent)

    # Faculty department summary: aggregate counts ONLY for IT department; forbidden to student/admin
    assert client.get("/api/faculty/department-summary", headers=_hdr(users["dit_student"])).status_code == 403
    assert client.get("/api/faculty/department-summary", headers=adm_hdr).status_code == 403

    fac_res = client.get("/api/faculty/department-summary", headers=_hdr(users["dit_faculty"]))
    assert fac_res.status_code == 200
    fac_data = fac_res.json()
    assert fac_data["department_id"] == depts["dit_it"].id
    assert fac_data["total_incidents"] == 1
    assert fac_data["open_incidents"] == 0
    assert fac_data["resolved_incidents"] == 1
    fac_dump = json.dumps(fac_data)
    assert "Prof. Carol" not in fac_dump
    assert "Phishing test incident" not in fac_dump
    assert "alice@demo-it.edu" not in fac_dump


def test_audit_log_viewer_scoping_and_csv_injection_protection(
    platform_env: tuple,
) -> None:
    """Admin sees only own institution's audit logs; super_admin sees all; CSV formula cells escaped."""
    client, db, insts, _depts, users = platform_env

    # Inject synthetic audit entries across both institutions including formula-injection payloads
    db.add_all(
        [
            AuditLog(
                institution_id=insts["dit"].id,
                actor_user_id=users["dit_admin1"].id,
                action="=CMD|' /C calc'!A0",
                entity_type="+entity",
                entity_id="-id",
                metadata_json={"payload": "@SUM(A1:A2)"},
                ip_address="127.0.0.1",
            ),
            AuditLog(
                institution_id=insts["su"].id,
                actor_user_id=users["su_admin"].id,
                action="su.only.action",
                entity_type="incident",
                entity_id="inc-su-1",
                metadata_json={"note": "SU tenant audit"},
                ip_address="127.0.0.2",
            ),
        ]
    )
    db.commit()

    # Students and faculty cannot read audit logs
    assert client.get("/api/admin/audit-logs", headers=_hdr(users["dit_student"])).status_code == 403
    assert client.get("/api/admin/audit-logs", headers=_hdr(users["dit_faculty"])).status_code == 403

    # Read-only enforcement (no POST/PATCH/DELETE on audit-logs)
    assert client.delete("/api/admin/audit-logs", headers=_hdr(users["super_admin"])).status_code in (404, 405)

    # Admin sees ONLY DIT logs
    dit_logs = client.get("/api/admin/audit-logs", headers=_hdr(users["dit_admin1"]))
    assert dit_logs.status_code == 200
    assert all(item["institution_id"] == insts["dit"].id for item in dit_logs.json()["items"])
    assert not any(item["action"] == "su.only.action" for item in dit_logs.json()["items"])

    # Super admin sees BOTH institutions and can filter by action & actor email
    sa_logs = client.get(
        "/api/admin/audit-logs?action=su.only.action",
        headers=_hdr(users["super_admin"]),
    )
    assert sa_logs.status_code == 200
    assert sa_logs.json()["total"] == 1
    assert sa_logs.json()["items"][0]["institution_id"] == insts["su"].id

    by_actor = client.get(
        f"/api/admin/audit-logs?actor={users['dit_admin1'].email}",
        headers=_hdr(users["super_admin"]),
    ).json()
    assert by_actor["total"] >= 1

    # CSV export prefixes cells starting with =, +, -, or @ with a leading single quote '
    csv_res = client.get(
        "/api/admin/audit-logs/export?entity_type=%2Bentity",
        headers=_hdr(users["dit_admin1"]),
    )
    assert csv_res.status_code == 200
    assert csv_res.headers["x-content-type-options"] == "nosniff"
    rows = list(csv.reader(io.StringIO(csv_res.text)))
    assert len(rows) == 2  # header + 1 row
    data_row = rows[1]
    assert data_row[5].startswith("'=")
    assert data_row[6].startswith("'+")
    assert data_row[7].startswith("'-")


def test_demo_incidents_seeder_idempotency_env_guard_and_dashboard_readiness() -> None:
    """Demo seeder populates 60 synthetic DIT incidents safely and idempotently, never in production."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_conn: object, _record: object) -> None:
        cursor = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSession()

    try:
        with pytest.raises(RuntimeError, match="production"):
            seed_demo_incidents_data(db, TEST_PASSWORD, app_env="production")

        seed_dev_data(db, TEST_PASSWORD)
        first = seed_demo_incidents_data(db, TEST_PASSWORD, app_env="development")
        assert first.skipped_already_seeded is False
        assert first.users_created == 3
        assert first.incidents_created == 60
        assert first.notes_created > 0
        assert first.events_created >= 60

        second = seed_demo_incidents_data(db, TEST_PASSWORD, app_env="development")
        assert second.skipped_already_seeded is True
        assert second.users_created == 0
        assert second.incidents_created == 0

        dit_admin = db.scalar(select(User).where(User.email == "admin@demo-it.edu"))
        assert dit_admin is not None

        def _override() -> Generator[Session, None, None]:
            try:
                yield db
            finally:
                pass

        app.dependency_overrides[get_db] = _override
        with TestClient(app) as client:
            summary = client.get("/api/admin/dashboard/summary", headers=_hdr(dit_admin))
            assert summary.status_code == 200
            assert summary.json()["total_incidents"] == 60
            assert summary.json()["resolved_last_7_days"] >= 1

            ts = client.get(
                "/api/admin/dashboard/timeseries?days=30",
                headers=_hdr(dit_admin),
            )
            assert ts.status_code == 200
            assert len(ts.json()["points"]) == 30
    finally:
        app.dependency_overrides.clear()
        db.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
