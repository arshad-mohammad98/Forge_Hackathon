"""Integration and security tests for admin incident triage, workflow, notes, and isolation."""

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import json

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
    IncidentEvent,
    Institution,
    User,
    UserRole,
)

TEST_PASSWORD = "AdminIncidentsPass1"


@pytest.fixture()
def admin_inc_env() -> Generator[
    tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User]],
    None,
    None,
]:
    """Create isolated multi-institution SQLite database and users for incident workflow tests."""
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
        "dit_student1": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Alice Reporter",
            email="alice@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_student2": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Bob Peer",
            email="bob@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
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
            email="dana.admin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin2": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Evan Admin",
            email="evan.admin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin_suspended": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.ADMIN,
            status=AccountStatus.SUSPENDED,
            full_name="Suspended Admin",
            email="suspended.admin@demo-it.edu",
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
            email="grace.admin@sample-uni.edu",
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


def _submit_incident(
    client: TestClient,
    reporter: User,
    *,
    inc_type: str = "phishing",
    description: str = "Suspicious credential login page reported on campus network.",
    suspicious_url: str | None = "https://campus-login-check.example.com/auth",
) -> str:
    data = {"type": inc_type, "description": description}
    if suspicious_url is not None:
        data["suspicious_url"] = suspicious_url
    res = client.post("/api/incidents", headers=_hdr(reporter), data=data)
    assert res.status_code == 201, res.text
    return str(res.json()["id"])


def test_cross_institution_returns_404_and_non_admins_get_403(
    admin_inc_env: tuple,
) -> None:
    """Admins from other institutions get 404; students, faculty, and super_admin get 403."""
    client, _db, _insts, _depts, users = admin_inc_env
    dit_inc_id = _submit_incident(client, users["dit_student1"])

    for caller in (users["dit_student1"], users["dit_faculty"], users["super_admin"]):
        h = _hdr(caller)
        assert client.get("/api/admin/incidents", headers=h).status_code == 403
        assert client.get(f"/api/admin/incidents/{dit_inc_id}", headers=h).status_code == 403
        assert (
            client.patch(
                f"/api/admin/incidents/{dit_inc_id}/assign",
                headers=h,
                json={"assignee_id": None},
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/admin/incidents/{dit_inc_id}/severity",
                headers=h,
                json={"severity": "high", "reason": "Escalated"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/admin/incidents/{dit_inc_id}/status",
                headers=h,
                json={"status": "under_review"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/admin/incidents/{dit_inc_id}/notes",
                headers=h,
                json={"body": "Attempted admin note", "visibility": "internal"},
            ).status_code
            == 403
        )

    su_hdr = _hdr(users["su_admin"])
    su_list = client.get("/api/admin/incidents", headers=su_hdr)
    assert su_list.status_code == 200
    assert su_list.json()["total"] == 0

    assert client.get(f"/api/admin/incidents/{dit_inc_id}", headers=su_hdr).status_code == 404
    assert (
        client.patch(
            f"/api/admin/incidents/{dit_inc_id}/assign",
            headers=su_hdr,
            json={"assignee_id": users["su_admin"].id},
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/admin/incidents/{dit_inc_id}/severity",
            headers=su_hdr,
            json={"severity": "critical", "reason": "Cross tenant probe"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/incidents/{dit_inc_id}/status",
            headers=su_hdr,
            json={"status": "under_review"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/incidents/{dit_inc_id}/notes",
            headers=su_hdr,
            json={"body": "Cross tenant note", "visibility": "internal"},
        ).status_code
        == 404
    )


def test_assignment_and_severity_override_rules(admin_inc_env: tuple) -> None:
    """Validate same-institution active admin assignment and required severity override reason."""
    client, db, _insts, _depts, users = admin_inc_env
    inc_id = _submit_incident(client, users["dit_student1"])
    adm_hdr = _hdr(users["dit_admin1"])

    # Opening detail must NOT auto-advance status from 'new'
    detail = client.get(f"/api/admin/incidents/{inc_id}", headers=adm_hdr)
    assert detail.status_code == 200
    assert detail.json()["status"] == "new"

    # Cross-institution assignee -> 404
    assert (
        client.patch(
            f"/api/admin/incidents/{inc_id}/assign",
            headers=adm_hdr,
            json={"assignee_id": users["su_admin"].id},
        ).status_code
        == 404
    )

    # Non-admin or suspended admin assignees -> 422
    for invalid_user in (
        users["dit_student1"],
        users["dit_faculty"],
        users["dit_admin_suspended"],
    ):
        res = client.patch(
            f"/api/admin/incidents/{inc_id}/assign",
            headers=adm_hdr,
            json={"assignee_id": invalid_user.id},
        )
        assert res.status_code == 422

    # Assign to active same-institution admin, then unassign
    assigned = client.patch(
        f"/api/admin/incidents/{inc_id}/assign",
        headers=adm_hdr,
        json={"assignee_id": users["dit_admin2"].id},
    )
    assert assigned.status_code == 200
    assert assigned.json()["assignee_id"] == users["dit_admin2"].id
    assert assigned.json()["assignee_name"] == "Evan Admin"

    unassigned = client.patch(
        f"/api/admin/incidents/{inc_id}/assign",
        headers=adm_hdr,
        json={"assignee_id": None},
    )
    assert unassigned.status_code == 200
    assert unassigned.json()["assignee_id"] is None

    # Severity override requires reason
    assert (
        client.patch(
            f"/api/admin/incidents/{inc_id}/severity",
            headers=adm_hdr,
            json={"severity": "critical"},
        ).status_code
        == 422
    )
    sev_ok = client.patch(
        f"/api/admin/incidents/{inc_id}/severity",
        headers=adm_hdr,
        json={"severity": "critical", "reason": "Confirmed active campus-wide lure."},
    )
    assert sev_ok.status_code == 200
    assert sev_ok.json()["severity"] == "critical"

    actions = set(
        db.scalars(select(AuditLog.action).where(AuditLog.entity_id == inc_id)).all()
    )
    assert {"incident.created", "incident.assigned", "incident.severity_overridden"} <= actions


def test_status_workflow_invalid_transitions_resolution_and_reopen(
    admin_inc_env: tuple,
) -> None:
    """Enforce strict status map, reject missing resolution fields, and verify reopen flow."""
    client, db, _insts, _depts, users = admin_inc_env
    inc_id = _submit_incident(client, users["dit_student1"])
    adm_hdr = _hdr(users["dit_admin1"])

    # Cannot skip new -> resolved, new -> investigating, or new -> closed
    for invalid_target in ("resolved", "investigating", "closed"):
        res = client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": invalid_target},
        )
        assert res.status_code == 409

    # new -> under_review
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "under_review"},
        ).status_code
        == 200
    )
    # Cannot close unresolved incident
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "closed"},
        ).status_code
        == 409
    )

    # under_review -> investigating -> under_review -> investigating
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "investigating"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "under_review"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "investigating"},
        ).status_code
        == 200
    )

    # Cannot resolve without summary and outcome
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "resolved", "resolution_outcome": "confirmed_threat"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "resolved", "resolution_summary": "Blocked sender domain."},
        ).status_code
        == 422
    )

    # Resolve cleanly
    resolved = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        headers=adm_hdr,
        json={
            "status": "resolved",
            "resolution_outcome": "resolved_with_action",
            "resolution_summary": "Domain sinkholed and targeted accounts forced to reset passwords.",
        },
    )
    assert resolved.status_code == 200
    res_body = resolved.json()
    assert res_body["status"] == "resolved"
    assert res_body["resolved_at"] is not None

    # Reopen: resolved -> investigating clears resolved_at and logs reopened event
    reopened = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        headers=adm_hdr,
        json={"status": "investigating"},
    )
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "investigating"
    assert reopened.json()["resolved_at"] is None
    event_types = [e["event_type"] for e in reopened.json()["events"]]
    assert "reopened" in event_types

    # Resolve again and close
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={
                "status": "resolved",
                "resolution_outcome": "confirmed_threat",
                "resolution_summary": "Verified follow-up IOC cleanup complete.",
            },
        ).status_code
        == 200
    )
    closed = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        headers=adm_hdr,
        json={"status": "closed"},
    )
    assert closed.status_code == 200
    assert closed.json()["status"] == "closed"
    assert closed.json()["closed_at"] is not None

    # Cannot transition out of closed
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "investigating"},
        ).status_code
        == 409
    )

    inc_db = db.get(Incident, inc_id)
    assert inc_db is not None
    assert inc_db.closed_at is not None


def test_notes_audit_privacy_and_strict_reporter_redaction(
    admin_inc_env: tuple,
) -> None:
    """Reporters never see internal notes, assignee email, or internal events in JSON."""
    client, db, _insts, _depts, users = admin_inc_env
    inc_id = _submit_incident(client, users["dit_student1"])
    adm_hdr = _hdr(users["dit_admin1"])
    rep_hdr = _hdr(users["dit_student1"])

    # Assign, override severity, advance status, add internal + reporter_visible notes
    assert (
        client.patch(
            f"/api/admin/incidents/{inc_id}/assign",
            headers=adm_hdr,
            json={"assignee_id": users["dit_admin2"].id},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/admin/incidents/{inc_id}/severity",
            headers=adm_hdr,
            json={"severity": "high", "reason": "Manual analyst escalation."},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "under_review"},
        ).status_code
        == 200
    )

    secret_internal_text = "INTERNAL-ONLY-MARKER: IOC matches compromised host 10.20.30.40"
    visible_admin_text = "Please reset your MFA token and reply once done <plain-text-check>."

    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/notes",
            headers=adm_hdr,
            json={"body": secret_internal_text, "visibility": "internal"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/notes",
            headers=adm_hdr,
            json={"body": visible_admin_text, "visibility": "reporter_visible"},
        ).status_code
        == 201
    )

    # Reporter adds follow-up note
    rep_note = client.post(
        f"/api/incidents/{inc_id}/notes",
        headers=rep_hdr,
        json={"body": "I reset my password and attached no extra scripts <b>raw</b>."},
    )
    assert rep_note.status_code == 201
    assert rep_note.json()["visibility"] == "reporter_visible"
    assert "<b>raw</b>" in rep_note.json()["body"]

    # Peer reporter gets 404 adding note
    assert (
        client.post(
            f"/api/incidents/{inc_id}/notes",
            headers=_hdr(users["dit_student2"]),
            json={"body": "Intruder note"},
        ).status_code
        == 404
    )

    # Reporter detail JSON must strictly exclude internal notes, assignee email, and internal events
    rep_detail = client.get(f"/api/incidents/{inc_id}", headers=rep_hdr)
    assert rep_detail.status_code == 200
    rep_json_str = json.dumps(rep_detail.json())

    assert secret_internal_text not in rep_json_str
    assert users["dit_admin2"].email not in rep_json_str
    assert users["dit_admin1"].email not in rep_json_str
    assert visible_admin_text in rep_json_str

    payload = rep_detail.json()
    assert payload["assignee_name"] == "Evan Admin"
    assert "assignee_id" not in payload
    assert [n["body"] for n in payload["notes"]] == [
        visible_admin_text,
        "I reset my password and attached no extra scripts <b>raw</b>.",
    ]
    timeline_types = {evt["event_type"] for evt in payload["timeline"]}
    assert timeline_types == {"status_changed"}
    for forbidden_event in ("assigned", "severity_changed", "note_added", "created"):
        assert forbidden_event not in {e["event_type"] for e in payload["timeline"]}

    # Admin sees BOTH notes and ALL event types
    adm_detail = client.get(f"/api/admin/incidents/{inc_id}", headers=adm_hdr).json()
    assert len(adm_detail["notes"]) == 3
    assert {e["event_type"] for e in adm_detail["events"]} >= {
        "created",
        "assigned",
        "severity_changed",
        "status_changed",
        "note_added",
    }

    # Audit log for notes must NEVER store note body text
    note_audits = list(
        db.scalars(select(AuditLog).where(AuditLog.action == "incident.note_added")).all()
    )
    assert len(note_audits) == 3
    for log_row in note_audits:
        meta_dump = json.dumps(log_row.metadata_json)
        assert secret_internal_text not in meta_dump
        assert visible_admin_text not in meta_dump

    # Move incident through to closed; reporter can no longer add follow-up notes
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "investigating"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={
                "status": "resolved",
                "resolution_outcome": "resolved_with_action",
                "resolution_summary": "Verified safe.",
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=adm_hdr,
            json={"status": "closed"},
        ).status_code
        == 200
    )

    closed_note = client.post(
        f"/api/incidents/{inc_id}/notes",
        headers=rep_hdr,
        json={"body": "Follow up after close"},
    )
    assert closed_note.status_code == 409


def test_admin_incident_list_filters_search_sort_and_pagination(
    admin_inc_env: tuple,
) -> None:
    """Verify filters (status, severity, type, assignee, department, date, search), sort, and paging."""
    client, db, _insts, depts, users = admin_inc_env
    adm_hdr = _hdr(users["dit_admin1"])

    inc_low = _submit_incident(
        client,
        users["dit_student1"],
        inc_type="other",
        description="Minor spam banner on engineering bulletin board.",
        suspicious_url=None,
    )
    inc_high = _submit_incident(
        client,
        users["dit_faculty"],
        inc_type="malware",
        description="Suspicious ransomware executable quarantine alert in IT lab.",
        suspicious_url=None,
    )
    inc_med = _submit_incident(
        client,
        users["dit_student2"],
        inc_type="suspicious_login",
        description="Impossible travel login from unknown VPN endpoint.",
        suspicious_url=None,
    )
    # Cross-tenant incident must never show up in DIT admin listing
    _submit_incident(client, users["su_student"], inc_type="malware", description="SU malware payload")

    # Assign inc_high to dit_admin2 and move status to under_review
    assert (
        client.patch(
            f"/api/admin/incidents/{inc_high}/assign",
            headers=adm_hdr,
            json={"assignee_id": users["dit_admin2"].id},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/incidents/{inc_high}/status",
            headers=adm_hdr,
            json={"status": "under_review"},
        ).status_code
        == 200
    )

    # Adjust created_at to verify newest sort & date_from/date_to deterministically
    now = datetime.now(timezone.utc)
    db.get(Incident, inc_low).created_at = now - timedelta(days=3)  # type: ignore[union-attr]
    db.get(Incident, inc_high).created_at = now - timedelta(days=1)  # type: ignore[union-attr]
    db.get(Incident, inc_med).created_at = now  # type: ignore[union-attr]
    db.commit()

    # Pagination bounds
    assert client.get("/api/admin/incidents?limit=101", headers=adm_hdr).status_code == 422

    paged = client.get("/api/admin/incidents?limit=2&offset=1&sort=newest", headers=adm_hdr)
    assert paged.status_code == 200
    assert paged.json()["total"] == 3
    assert [i["id"] for i in paged.json()["items"]] == [inc_high, inc_low]
    assert paged.json()["items"][0]["reporter_name"] == "Prof. Carol"
    assert paged.json()["items"][0]["department_name"] == "Information Technology"

    # Sort by severity (high -> medium -> low)
    by_sev = client.get("/api/admin/incidents?sort=severity", headers=adm_hdr).json()
    assert [i["id"] for i in by_sev["items"]] == [inc_high, inc_med, inc_low]

    # Filter by assignee, department, status, severity, type
    assert (
        client.get(
            f"/api/admin/incidents?assignee_id={users['dit_admin2'].id}",
            headers=adm_hdr,
        ).json()["total"]
        == 1
    )
    assert client.get("/api/admin/incidents?assignee_id=unassigned", headers=adm_hdr).json()["total"] == 2
    assert (
        client.get(
            f"/api/admin/incidents?department_id={depts['dit_cse'].id}",
            headers=adm_hdr,
        ).json()["total"]
        == 1
    )
    assert client.get("/api/admin/incidents?status=under_review&type=malware", headers=adm_hdr).json()["total"] == 1
    assert client.get("/api/admin/incidents?severity=medium", headers=adm_hdr).json()["total"] == 1

    # Search by description & reference
    ref_med = client.get(f"/api/admin/incidents/{inc_med}", headers=adm_hdr).json()["reference"]
    assert client.get("/api/admin/incidents?search=ransomware", headers=adm_hdr).json()["total"] == 1
    assert client.get(f"/api/admin/incidents?search={ref_med}", headers=adm_hdr).json()["total"] == 1

    # Date range filter (only incidents within last 2 days -> inc_high & inc_med)
    d_from = (now - timedelta(days=2)).isoformat()
    d_to = (now + timedelta(minutes=5)).isoformat()
    date_res = client.get(
        "/api/admin/incidents",
        headers=adm_hdr,
        params={"date_from": d_from, "date_to": d_to},
    )
    assert date_res.status_code == 200
    assert date_res.json()["total"] == 2
