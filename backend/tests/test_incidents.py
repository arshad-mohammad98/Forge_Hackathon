"""Integration and security tests for reporter-side incident APIs and attachment handling."""

from collections.abc import Generator
from datetime import datetime, timezone
from pathlib import Path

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
    IncidentAttachment,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    User,
    UserRole,
)
from app.services import file_service
from app.services.incident_rules import INCIDENT_STATUS_TRANSITIONS, can_transition_incident_status
from app.services.severity_rules import determine_initial_severity

TEST_PASSWORD = "IncidentTestPass1"

VALID_PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
VALID_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
VALID_WEBP = b"RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x00\x10\x00\x00\x00\x00\x00\x00\x00"


@pytest.fixture()
def incident_env(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[
    tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User], Path],
    None,
    None,
]:
    """Provide an isolated SQLite DB, temp uploads dir, and multi-institution user fixtures."""
    uploads_dir = tmp_path / "uploads"
    monkeypatch.setattr(file_service, "UPLOADS_ROOT", uploads_dir)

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
    su_it = Department(institution_id=su.id, name="Information Security")
    db.add_all([dit_cse, su_it])
    db.flush()

    pw_hash = hash_password(TEST_PASSWORD)
    users = {
        "dit_student1": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Alice Student",
            email="alice@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_student2": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Bob Student",
            email="bob@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_faculty": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.FACULTY,
            status=AccountStatus.ACTIVE,
            full_name="Dr. Carol Faculty",
            email="carol@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Dana Admin",
            email="dana@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_student": User(
            institution_id=su.id,
            department_id=su_it.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Eve SU Student",
            email="eve@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_admin": User(
            institution_id=su.id,
            department_id=su_it.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Frank SU Admin",
            email="frank@sample-uni.edu",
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
            {"dit_cse": dit_cse, "su_it": su_it},
            users,
            uploads_dir,
        )

    app.dependency_overrides.clear()
    rate_limiter.reset()
    db.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _auth_header(user: User) -> dict[str, str]:
    token = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {token}"}


def test_severity_and_status_transition_rules() -> None:
    """Pure severity heuristics and lifecycle transition map behave as defined."""
    assert determine_initial_severity(IncidentType.PHISHING, "https://phish.test") == IncidentSeverity.MEDIUM
    assert determine_initial_severity(IncidentType.PHISHING, None) == IncidentSeverity.LOW
    assert determine_initial_severity(IncidentType.MALWARE) == IncidentSeverity.HIGH
    assert determine_initial_severity(IncidentType.DATA_EXPOSURE) == IncidentSeverity.HIGH
    assert determine_initial_severity(IncidentType.SUSPICIOUS_LOGIN) == IncidentSeverity.MEDIUM
    assert determine_initial_severity(IncidentType.OTHER) == IncidentSeverity.LOW

    assert IncidentStatus.UNDER_REVIEW in INCIDENT_STATUS_TRANSITIONS[IncidentStatus.NEW]
    assert can_transition_incident_status(IncidentStatus.NEW, IncidentStatus.UNDER_REVIEW) is True
    assert can_transition_incident_status(IncidentStatus.NEW, IncidentStatus.INVESTIGATING) is False
    assert can_transition_incident_status(IncidentStatus.INVESTIGATING, IncidentStatus.UNDER_REVIEW) is True
    assert can_transition_incident_status(IncidentStatus.RESOLVED, IncidentStatus.INVESTIGATING) is True
    assert can_transition_incident_status(IncidentStatus.CLOSED, IncidentStatus.NEW) is False


def test_student_and_faculty_can_submit_while_admin_and_superadmin_blocked(
    incident_env: tuple,
) -> None:
    """Students and faculty can submit incidents with attachments; admins/super_admins get 403."""
    client, db, insts, depts, users, uploads_dir = incident_env

    # Student submission with PNG + suspicious URL
    res_student = client.post(
        "/api/incidents",
        headers=_auth_header(users["dit_student1"]),
        data={
            "type": "phishing",
            "description": "Received credential-harvesting email impersonating campus SSO portal.",
            "suspicious_url": "https://login-demo-it.example.com/auth",
        },
        files=[("files", ("../../screenshot\".png", VALID_PNG, "image/png"))],
    )
    assert res_student.status_code == 201, res_student.text
    payload = res_student.json()
    year = datetime.now(timezone.utc).year
    assert payload["reference"] == f"INC-{year:04d}-0001"
    assert payload["status"] == "new"
    assert payload["severity"] == "medium"
    assert payload["attachment_count"] == 1

    saved_inc = db.get(Incident, payload["id"])
    assert saved_inc is not None
    db.refresh(saved_inc)
    assert saved_inc.institution_id == insts["dit"].id
    assert saved_inc.reporter_id == users["dit_student1"].id
    assert saved_inc.department_id == depts["dit_cse"].id
    assert isinstance(saved_inc.ai_risk_score, int)
    assert 0 <= saved_inc.ai_risk_score <= 100
    assert saved_inc.ai_classification in ("safe", "suspicious", "phishing")
    assert saved_inc.ai_summary is not None and len(saved_inc.ai_summary) >= 10

    # Audit log writes metadata without description text
    audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "incident.created",
            AuditLog.entity_id == saved_inc.id,
        )
    )
    assert audit is not None
    assert audit.entity_type == "incident"
    assert audit.metadata_json == {
        "type": "phishing",
        "reference": payload["reference"],
        "severity": payload["severity"],
        "ai_risk_score": saved_inc.ai_risk_score,
    }

    # Stored attachment uses UUID name inside uploads/incidents/<institution_id>/
    att = db.scalar(
        select(IncidentAttachment).where(IncidentAttachment.incident_id == saved_inc.id)
    )
    assert att is not None
    assert att.stored_filename.endswith(".png")
    assert att.stored_filename != "screenshot.png"
    assert (uploads_dir / "incidents" / insts["dit"].id / att.stored_filename).is_file()

    # Faculty submission with JPEG + WEBP
    res_faculty = client.post(
        "/api/incidents",
        headers=_auth_header(users["dit_faculty"]),
        data={
            "type": "malware",
            "description": "Lab workstation launched unexpected unsigned binary payload.",
        },
        files=[
            ("files", ("evidence1.jpg", VALID_JPEG, "image/jpeg")),
            ("files", ("evidence2.webp", VALID_WEBP, "image/webp")),
        ],
    )
    assert res_faculty.status_code == 201, res_faculty.text
    assert res_faculty.json()["reference"] == f"INC-{year:04d}-0002"
    assert res_faculty.json()["severity"] == "high"
    assert res_faculty.json()["attachment_count"] == 2

    # Admin and super_admin rejected with 403
    res_admin = client.post(
        "/api/incidents",
        headers=_auth_header(users["dit_admin"]),
        data={"type": "other", "description": "Admin attempting to submit on reporter route."},
    )
    assert res_admin.status_code == 403

    res_sa = client.post(
        "/api/incidents",
        headers=_auth_header(users["super_admin"]),
        data={"type": "other", "description": "Super admin attempting to submit incident."},
    )
    assert res_sa.status_code == 403


def test_reference_uniqueness_across_repeated_and_multi_tenant_submissions(
    incident_env: tuple,
) -> None:
    """Repeated submissions increment atomically and stay unique per institution."""
    client, _db, _insts, _depts, users, _uploads = incident_env
    year = datetime.now(timezone.utc).year

    dit_refs: list[str] = []
    for i in range(4):
        res = client.post(
            "/api/incidents",
            headers=_auth_header(users["dit_student1"]),
            data={
                "type": "suspicious_login",
                "description": f"Unexpected MFA prompt number {i + 1} from overseas IP.",
            },
        )
        assert res.status_code == 201
        dit_refs.append(res.json()["reference"])

    assert dit_refs == [
        f"INC-{year:04d}-0001",
        f"INC-{year:04d}-0002",
        f"INC-{year:04d}-0003",
        f"INC-{year:04d}-0004",
    ]

    # Separate institution starts its own counter cleanly
    res_su = client.post(
        "/api/incidents",
        headers=_auth_header(users["su_student"]),
        data={
            "type": "data_exposure",
            "description": "Public S3 link discovered on student club webpage.",
        },
    )
    assert res_su.status_code == 201
    assert res_su.json()["reference"] == f"INC-{year:04d}-0001"


def test_access_control_scoping_and_attachment_download(incident_env: tuple) -> None:
    """Reporters read only own incidents without internal/AI fields; peers & cross-tenant get 404."""
    client, db, _insts, _depts, users, _uploads = incident_env

    create_res = client.post(
        "/api/incidents",
        headers=_auth_header(users["dit_student1"]),
        data={
            "type": "phishing",
            "description": "Phishing form targeting campus financial aid credentials.",
            "suspicious_url": "http://aid-portal.example.org/signin",
        },
        files=[("files", ("phish_page.png", VALID_PNG, "image/png"))],
    )
    assert create_res.status_code == 201
    inc_id = create_res.json()["id"]

    # Simulate admin assignment + internal AI values in DB to verify reporter field redaction
    inc = db.get(Incident, inc_id)
    assert inc is not None
    inc.assignee_id = users["dit_admin"].id
    inc.ai_risk_score = 92
    inc.ai_classification = "credential_phishing"
    inc.ai_summary = "Internal analyst/LLM summary"
    db.commit()

    # Reporter lists /mine with filters
    mine_res = client.get(
        "/api/incidents/mine?status=new&type=phishing",
        headers=_auth_header(users["dit_student1"]),
    )
    assert mine_res.status_code == 200
    mine_data = mine_res.json()
    assert mine_data["total"] == 1
    assert mine_data["items"][0]["assignee_name"] == "Dana Admin"
    assert "ai_risk_score" not in mine_data["items"][0]
    assert "assignee_id" not in mine_data["items"][0]

    # Another student in same institution sees empty /mine and gets 404 on detail/attachment
    bob_mine = client.get("/api/incidents/mine", headers=_auth_header(users["dit_student2"]))
    assert bob_mine.status_code == 200
    assert bob_mine.json()["total"] == 0
    assert (
        client.get(f"/api/incidents/{inc_id}", headers=_auth_header(users["dit_student2"])).status_code
        == 404
    )

    # Reporter gets 200 detail with attachment metadata, NO AI internals, NO stored_filename/paths
    detail_res = client.get(
        f"/api/incidents/{inc_id}",
        headers=_auth_header(users["dit_student1"]),
    )
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["assignee_name"] == "Dana Admin"
    for forbidden_key in ("assignee_id", "ai_risk_score", "ai_classification", "ai_summary"):
        assert forbidden_key not in detail
    assert len(detail["attachments"]) == 1
    att = detail["attachments"][0]
    assert "stored_filename" not in att
    att_id = att["id"]

    # Same-institution admin gets 200 detail with AI & reporter fields
    admin_res = client.get(
        f"/api/incidents/{inc_id}",
        headers=_auth_header(users["dit_admin"]),
    )
    assert admin_res.status_code == 200
    admin_detail = admin_res.json()
    assert admin_detail["reporter_name"] == "Alice Student"
    assert admin_detail["assignee_id"] == users["dit_admin"].id
    assert admin_detail["ai_risk_score"] == 92

    # Same-institution peer and cross-institution users get 404 on attachment download
    assert (
        client.get(
            f"/api/incidents/{inc_id}/attachments/{att_id}",
            headers=_auth_header(users["dit_student2"]),
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/incidents/{inc_id}",
            headers=_auth_header(users["su_student"]),
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/incidents/{inc_id}",
            headers=_auth_header(users["su_admin"]),
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/incidents/{inc_id}/attachments/{att_id}",
            headers=_auth_header(users["su_admin"]),
        ).status_code
        == 404
    )

    # Reporter and same-institution admin can stream the attachment safely
    for caller in (users["dit_student1"], users["dit_admin"]):
        dl = client.get(
            f"/api/incidents/{inc_id}/attachments/{att_id}",
            headers=_auth_header(caller),
        )
        assert dl.status_code == 200
        assert dl.content == VALID_PNG
        assert dl.headers["content-type"] == "image/png"
        assert dl.headers["x-content-type-options"] == "nosniff"
        assert "attachment;" in dl.headers["content-disposition"]
        assert "phish_page.png" in dl.headers["content-disposition"]


def test_file_upload_magic_bytes_size_and_count_validation(incident_env: tuple) -> None:
    """Reject spoofed .png, >5 MB file, and >3 files with 422 and clean disk state."""
    client, db, insts, _depts, users, uploads_dir = incident_env
    headers = _auth_header(users["dit_student1"])

    # 1. Non-image text disguised with .png extension and image/png header
    bad_magic = client.post(
        "/api/incidents",
        headers=headers,
        data={"type": "other", "description": "Testing spoofed PNG content upload rejection."},
        files=[("files", ("fake.png", b"<html><script>alert(1)</script></html>", "image/png"))],
    )
    assert bad_magic.status_code == 422

    # 2. Oversized (> 5 MB) PNG
    oversized = VALID_PNG + (b"\x00" * (file_service.MAX_ATTACHMENT_BYTES + 64))
    bad_size = client.post(
        "/api/incidents",
        headers=headers,
        data={"type": "other", "description": "Testing oversized PNG image rejection."},
        files=[("files", ("huge.png", oversized, "image/png"))],
    )
    assert bad_size.status_code == 422

    # 3. Fourth image rejected (must not leave first 3 orphaned on disk)
    bad_count = client.post(
        "/api/incidents",
        headers=headers,
        data={"type": "other", "description": "Testing fourth image rejection limit."},
        files=[
            ("files", ("1.png", VALID_PNG, "image/png")),
            ("files", ("2.png", VALID_PNG, "image/png")),
            ("files", ("3.png", VALID_PNG, "image/png")),
            ("files", ("4.png", VALID_PNG, "image/png")),
        ],
    )
    assert bad_count.status_code == 422

    assert db.scalar(select(Incident.id)) is None
    inst_upload_dir = uploads_dir / "incidents" / insts["dit"].id
    if inst_upload_dir.exists():
        assert list(inst_upload_dir.iterdir()) == []


def test_url_validation_spoofed_fields_and_rate_limit(incident_env: tuple) -> None:
    """Reject bad URLs, ignore spoofed institution/reporter/severity fields, and rate-limit."""
    client, db, insts, _depts, users, _uploads = incident_env
    headers = _auth_header(users["dit_student1"])

    # Invalid URL schemes & credentials
    for bad_url in (
        "javascript:alert(1)",
        "ftp://files.example.com/payload",
        "https://user:pass@evil.example.com/login",
        "https://" + ("a" * 2050) + ".com",
    ):
        res = client.post(
            "/api/incidents",
            headers=headers,
            data={
                "type": "phishing",
                "description": "Testing strict suspicious URL validation rules.",
                "suspicious_url": bad_url,
            },
        )
        assert res.status_code == 422, f"Expected 422 for URL: {bad_url}"

    # Forged institution_id, reporter_id, and severity must never take effect
    forged = client.post(
        "/api/incidents",
        headers=headers,
        data={
            "type": "other",
            "description": "Attempting to spoof institution, reporter, and severity.",
            "institution_id": insts["su"].id,
            "reporter_id": users["dit_student2"].id,
            "severity": "critical",
        },
    )
    assert forged.status_code == 201, forged.text
    forged_data = forged.json()
    assert forged_data["severity"] == "low"
    saved = db.get(Incident, forged_data["id"])
    assert saved is not None
    assert saved.institution_id == insts["dit"].id
    assert saved.reporter_id == users["dit_student1"].id
    assert saved.severity == IncidentSeverity.LOW

    # Rate limit: 10 per hour per user (5 requests already sent above; 5 more succeed, 11th -> 429)
    for idx in range(5):
        ok = client.post(
            "/api/incidents",
            headers=headers,
            data={"type": "other", "description": f"Rate limit verification submission {idx}."},
        )
        assert ok.status_code == 201

    limited = client.post(
        "/api/incidents",
        headers=headers,
        data={"type": "other", "description": "Eleventh submission exceeds hourly limit."},
    )
    assert limited.status_code == 429
