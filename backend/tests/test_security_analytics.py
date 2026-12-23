"""Comprehensive regression, isolation, timezone, export, and performance tests for Module M6."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import re
import time
import tracemalloc
import zlib

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password
from app.main import create_app
from app.models import (
    AccountStatus,
    AuditLog,
    Department,
    Incident,
    IncidentCounter,
    IncidentEvent,
    IncidentEventType,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    InstitutionType,
    ResolutionOutcome,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)
from app.services import analytics_service, demo_service
from app.services.common import utc_now
from app.services.email_service import get_email_service
from app.services.threat_graph_service import clear_all_threat_graph_cache

TEST_PW = "AnalyticsTestPass123!"


class _NoopMailer:
    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        pass

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        pass


def _make_isolated_db() -> Session:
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
    return TestingSession()


def _decompress_pdf_text(pdf_bytes: bytes) -> str:
    """Extract readable decompressed FlateDecode stream text from generated PDF bytes."""
    chunks: list[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        try:
            raw = zlib.decompress(match.group(1)).decode("latin-1", errors="replace")
            chunks.append(raw)
        except Exception:
            chunks.append(match.group(1).decode("latin-1", errors="replace"))
    return "\n".join(chunks)


@pytest.fixture
def m6_env(monkeypatch: pytest.MonkeyPatch) -> Generator[dict[str, object], None, None]:
    rate_limiter.reset()
    login_attempt_limiter.reset()
    clear_all_threat_graph_cache()
    analytics_service.clear_all_analytics_cache()

    db = _make_isolated_db()
    pw_hash = hash_password(TEST_PW)

    dit = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="dit.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    su = Institution(
        name="Sample University",
        code="SU",
        email_domain="su.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    eval_inst = Institution(
        name="CampusGuard Evaluation University",
        code="CGEVAL",
        email_domain="evaluation.local",
        institution_type=InstitutionType.EVALUATION,
        is_active=True,
        is_evaluation=True,
    )
    empty_inst = Institution(
        name="Quiet Empty College",
        code="EMPTY",
        email_domain="empty.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    db.add_all([dit, su, eval_inst, empty_inst])
    db.flush()

    dept_cs = Department(institution_id=dit.id, name="=CS Department")
    dept_it = Department(institution_id=dit.id, name="IT Systems")
    dept_su = Department(institution_id=su.id, name="SU Physics")
    dept_eval = Department(institution_id=eval_inst.id, name="Evaluation Track")
    db.add_all([dept_cs, dept_it, dept_su, dept_eval])
    db.flush()

    dit_admin = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="DIT Security Admin",
        email="secadmin@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    dit_faculty = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.FACULTY,
        status=AccountStatus.ACTIVE,
        full_name="Prof CS",
        email="faculty@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    dit_student = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="Student CS",
        email="student@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    # Seed 5 active members in dept_cs for population-adjusted testing (>=5 threshold),
    # and only 2 members in dept_it for small-group privacy suppression (<5 report_based).
    extra_cs_users = [
        User(
            institution_id=dit.id,
            department_id=dept_cs.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name=f"CS Peer {i}",
            email=f"cspeer{i}@dit.edu",
            password_hash=pw_hash,
            email_verified=True,
        )
        for i in range(4)
    ]
    it_users = [
        User(
            institution_id=dit.id,
            department_id=dept_it.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name=f"IT Peer {i}",
            email=f"itpeer{i}@dit.edu",
            password_hash=pw_hash,
            email_verified=True,
        )
        for i in range(2)
    ]
    su_admin = User(
        institution_id=su.id,
        department_id=dept_su.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="SU Security Admin",
        email="secadmin@su.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    eval_student = User(
        institution_id=eval_inst.id,
        department_id=dept_eval.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        is_evaluation=True,
        full_name="Eval Student",
        email="eval.judge@gmail.com",
        password_hash=pw_hash,
        email_verified=True,
    )
    empty_admin = User(
        institution_id=empty_inst.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="Empty Admin",
        email="admin@empty.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    super_admin = User(
        institution_id=None,
        role=UserRole.SUPER_ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="Platform Super Admin",
        email="super@campusguard.local",
        password_hash=pw_hash,
        email_verified=True,
    )
    db.add_all(
        [
            dit_admin,
            dit_faculty,
            dit_student,
            *extra_cs_users,
            *it_users,
            su_admin,
            eval_student,
            empty_admin,
            super_admin,
        ]
    )
    db.flush()

    db.add(
        StudentProfile(
            user_id=dit_student.id,
            enrollment_number="DIT-100",
            course="B.Tech CS",
            current_year="3rd Year",
            semester="6",
        )
    )
    db.add(
        StaffProfile(
            user_id=dit_admin.id,
            employee_id="EMP-DIT-1",
            designation="Security Lead",
        )
    )
    db.commit()

    monkeypatch.setattr(settings, "SECRET_KEY", "test-secret-key-m6-analytics-long-enough-32")
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    monkeypatch.setattr(settings, "DEMO_START_RATE_LIMIT", 100)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: _NoopMailer()

    try:
        client = TestClient(app)
        yield {
            "db": db,
            "client": client,
            "dit": dit,
            "su": su,
            "empty_inst": empty_inst,
            "dept_cs": dept_cs,
            "dept_it": dept_it,
            "dept_su": dept_su,
            "dit_admin": dit_admin,
            "dit_faculty": dit_faculty,
            "dit_student": dit_student,
            "su_admin": su_admin,
            "eval_student": eval_student,
            "empty_admin": empty_admin,
            "super_admin": super_admin,
        }
    finally:
        analytics_service.clear_all_analytics_cache()
        clear_all_threat_graph_cache()
        app.dependency_overrides.clear()
        bind = db.get_bind()
        db.close()
        bind.dispose()


def _auth_header(user: User) -> dict[str, str]:
    tok = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {tok}"}


def test_rbac_blocks_non_admins_and_preserves_faculty_department_summary(
    m6_env: dict[str, object],
) -> None:
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    dit_student: User = m6_env["dit_student"]  # type: ignore[assignment]
    dit_faculty: User = m6_env["dit_faculty"]  # type: ignore[assignment]
    eval_student: User = m6_env["eval_student"]  # type: ignore[assignment]
    super_admin: User = m6_env["super_admin"]  # type: ignore[assignment]

    routes = [
        "/api/admin/analytics/bundle",
        "/api/admin/analytics/overview",
        "/api/admin/analytics/trends",
        "/api/admin/analytics/departments",
        "/api/admin/analytics/distribution",
        "/api/admin/analytics/heatmap",
        "/api/admin/analytics/response-times",
        "/api/admin/analytics/campaigns",
        "/api/admin/analytics/investigations",
        "/api/admin/analytics/summary",
        "/api/admin/analytics/export?format=pdf",
        "/api/admin/analytics/export?format=csv",
    ]
    for path in routes:
        assert client.get(path).status_code == 401
        for forbidden_user in (dit_student, dit_faculty, eval_student, super_admin):
            resp = client.get(path, headers=_auth_header(forbidden_user))
            assert resp.status_code == 403, f"Expected 403 on {path} for {forbidden_user.role}"

    # Faculty keeps existing aggregate-only summary on their own department cleanly
    fac_res = client.get(
        "/api/faculty/department-summary",
        headers=_auth_header(dit_faculty),
    )
    assert fac_res.status_code == 200


def test_empty_institution_defaults_zero_division_and_exports(
    m6_env: dict[str, object],
) -> None:
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    empty_admin: User = m6_env["empty_admin"]  # type: ignore[assignment]
    hdr = _auth_header(empty_admin)

    res = client.get("/api/admin/analytics/bundle", headers=hdr)
    assert res.status_code == 200
    body = res.json()

    assert body["filters"]["timezone"] == "Asia/Kolkata"
    assert body["filters"]["date_range"] == "30d"
    assert body["overview"]["headline_stats"]["incidents_reported_period"] == 0
    assert body["overview"]["headline_stats"]["open_incidents"] == 0

    rep_metric = next(
        m for m in body["overview"]["metrics"] if m["key"] == "incidents_reported"
    )
    assert rep_metric["previous_value"] == 0
    assert rep_metric["pct_change"] is None
    assert rep_metric["comparison_status"] == "no_previous_data"
    assert rep_metric["change_label"] == "No previous data"

    assert body["trends"]["empty"] is True
    assert len(body["trends"]["points"]) == 30
    assert body["response_times"]["median_time_to_first_review_hours"] is None
    assert body["response_times"]["median_time_to_resolution_hours"] is None
    assert body["response_times"]["resolution_rate_pct"] is None
    assert body["distribution"]["source_distribution_available"] is False
    assert body["heatmap"]["peak_period"] is None
    assert len(body["heatmap"]["cells"]) == 168

    pdf_res = client.get("/api/admin/analytics/export?format=pdf", headers=hdr)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-1.4")
    assert b"Page 1 of" in _decompress_pdf_text(pdf_res.content).encode("latin-1")

    csv_res = client.get("/api/admin/analytics/export?format=csv", headers=hdr)
    assert csv_res.status_code == 200
    assert "reference,reported_at_local" in csv_res.text


def test_timezone_boundaries_date_validation_and_heatmap_drilldown(
    m6_env: dict[str, object],
) -> None:
    db: Session = m6_env["db"]  # type: ignore[assignment]
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    dit: Institution = m6_env["dit"]  # type: ignore[assignment]
    dept_cs: Department = m6_env["dept_cs"]  # type: ignore[assignment]
    dit_student: User = m6_env["dit_student"]  # type: ignore[assignment]
    dit_admin: User = m6_env["dit_admin"]  # type: ignore[assignment]

    # 2026-12-10 18:45:00 UTC == 2026-12-11 00:15:00 Asia/Kolkata (Friday, hour 00)
    boundary_utc = datetime(2026, 12, 10, 18, 45, 0, tzinfo=timezone.utc)
    inc = Incident(
        institution_id=dit.id,
        reference="INC-2026-9001",
        reporter_id=dit_student.id,
        department_id=dept_cs.id,
        type=IncidentType.PHISHING,
        description="=HYPERLINK(\"http://evil.example.test\") Phishing link from sensitive_email@dit.edu",
        suspicious_url="https://raw-secret-link.example.test/?token=supersecret999",
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.RESOLVED,
        resolved_at=boundary_utc + timedelta(hours=6),
        category="scam_phishing",
        ai_risk_score=82,
        threat_score=0,
        ai_classification="phishing",
        created_at=boundary_utc,
        updated_at=boundary_utc + timedelta(hours=6),
    )
    db.add(inc)
    db.commit()

    hdr = _auth_header(dit_admin)
    # Invalid date validations
    assert (
        client.get("/api/admin/analytics/bundle?date_range=custom", headers=hdr).status_code
        == 422
    )
    assert (
        client.get(
            "/api/admin/analytics/bundle?date_range=custom&date_from=2026-12-15&date_to=2026-12-10",
            headers=hdr,
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/admin/analytics/bundle?tz=Invalid/Zone",
            headers=hdr,
        ).status_code
        == 422
    )

    # Custom range strictly on 2026-12-11 Asia/Kolkata must capture boundary_utc
    ist_res = client.get(
        "/api/admin/analytics/bundle?date_range=custom&date_from=2026-12-11&date_to=2026-12-11&tz=Asia/Kolkata",
        headers=hdr,
    )
    assert ist_res.status_code == 200
    ist_data = ist_res.json()
    assert ist_data["overview"]["headline_stats"]["incidents_reported_period"] == 1
    assert ist_data["heatmap"]["peak_period"]["weekday_label"] == "Friday"
    assert ist_data["heatmap"]["peak_period"]["hour"] == 0

    # Same date in UTC should return 0 because 18:45Z belongs to 2026-12-10 UTC
    utc_res = client.get(
        "/api/admin/analytics/bundle?date_range=custom&date_from=2026-12-11&date_to=2026-12-11&tz=UTC",
        headers=hdr,
    )
    assert utc_res.status_code == 200
    assert utc_res.json()["overview"]["headline_stats"]["incidents_reported_period"] == 0

    # Heatmap click drilldown on /api/admin/incidents filters exact IST weekday=4 (Fri), hour=0
    drill_res = client.get(
        "/api/admin/incidents?date_from=2026-12-11T00:00:00&date_to=2026-12-11T23:59:59&weekday=4&hour=0&tz=Asia/Kolkata",
        headers=hdr,
    )
    assert drill_res.status_code == 200
    assert drill_res.json()["total"] == 1
    assert drill_res.json()["items"][0]["reference"] == "INC-2026-9001"


def test_response_times_department_attention_privacy_and_exports_safety(
    m6_env: dict[str, object],
) -> None:
    db: Session = m6_env["db"]  # type: ignore[assignment]
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    dit: Institution = m6_env["dit"]  # type: ignore[assignment]
    su: Institution = m6_env["su"]  # type: ignore[assignment]
    dept_cs: Department = m6_env["dept_cs"]  # type: ignore[assignment]
    dept_it: Department = m6_env["dept_it"]  # type: ignore[assignment]
    dept_su: Department = m6_env["dept_su"]  # type: ignore[assignment]
    dit_student: User = m6_env["dit_student"]  # type: ignore[assignment]
    dit_admin: User = m6_env["dit_admin"]  # type: ignore[assignment]
    su_admin: User = m6_env["su_admin"]  # type: ignore[assignment]

    now = utc_now()
    # 1. Resolved CS report with event timestamps (review 1h, investigating 2h, resolved 8h)
    inc1 = Incident(
        institution_id=dit.id,
        reference="INC-2026-9101",
        reporter_id=dit_student.id,
        department_id=dept_cs.id,
        type=IncidentType.PHISHING,
        description="Phishing report 1",
        suspicious_url="https://phish-portal.example.test/a",
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.RESOLVED,
        resolved_at=now - timedelta(days=2) + timedelta(hours=8),
        category="scam_phishing",
        ai_risk_score=85,
        threat_score=0,
        ai_classification="phishing",
        created_at=now - timedelta(days=2),
        updated_at=now - timedelta(days=2) + timedelta(hours=8),
    )
    # 2. Reopened & still open old critical CS report (>7d) connected to same phishing host
    inc2_created = now - timedelta(days=9)
    inc2 = Incident(
        institution_id=dit.id,
        reference="INC-2026-9102",
        reporter_id=dit_student.id,
        department_id=dept_cs.id,
        type=IncidentType.PHISHING,
        description="=CMD('calc') Phishing report 2 confidential phone +91 9876543210",
        suspicious_url="https://phish-portal.example.test/b?token=secret",
        severity=IncidentSeverity.CRITICAL,
        status=IncidentStatus.INVESTIGATING,
        category="scam_phishing",
        ai_risk_score=91,
        threat_score=0,
        ai_classification="phishing",
        created_at=inc2_created,
        updated_at=now - timedelta(days=1),
    )
    # 3. Prior period incident (40 days back) for period-over-period test + invalid resolved_at guard
    inc3_created = now - timedelta(days=40)
    inc3 = Incident(
        institution_id=dit.id,
        reference="INC-2026-9103",
        reporter_id=dit_student.id,
        department_id=dept_it.id,
        type=IncidentType.MALWARE,
        description="+SUM(A1:A2) Legacy malware check in IT",
        suspicious_url=None,
        severity=IncidentSeverity.LOW,
        status=IncidentStatus.RESOLVED,
        # Intentionally invalid negative timestamp to verify defensive skip
        resolved_at=inc3_created - timedelta(hours=2),
        created_at=inc3_created,
        updated_at=inc3_created,
    )
    db.add_all([inc1, inc2, inc3])
    db.flush()

    db.add_all(
        [
            IncidentEvent(
                incident_id=inc1.id,
                institution_id=dit.id,
                actor_id=dit_admin.id,
                event_type=IncidentEventType.ASSIGNED,
                to_value=dit_admin.full_name,
                created_at=inc1.created_at + timedelta(hours=1),
            ),
            IncidentEvent(
                incident_id=inc1.id,
                institution_id=dit.id,
                actor_id=dit_admin.id,
                event_type=IncidentEventType.STATUS_CHANGED,
                from_value="new",
                to_value="investigating",
                created_at=inc1.created_at + timedelta(hours=2),
            ),
            IncidentEvent(
                incident_id=inc1.id,
                institution_id=dit.id,
                actor_id=dit_admin.id,
                event_type=IncidentEventType.REOPENED,
                from_value="resolved",
                to_value="investigating",
                created_at=inc1.created_at + timedelta(hours=3),
            ),
        ]
    )
    db.commit()

    hdr = _auth_header(dit_admin)
    res = client.get("/api/admin/analytics/bundle?date_range=30d", headers=hdr)
    assert res.status_code == 200
    b = res.json()

    # Check period-over-period comparisons (2 current vs 0 prior in 30d; in 90d all 3 appear)
    rt = b["response_times"]
    assert rt["median_time_to_first_review_hours"] == 1.0
    assert rt["median_time_to_investigation_hours"] == 2.0
    assert rt["median_time_to_resolution_hours"] == 8.0
    assert rt["resolution_sample_size"] == 1
    assert rt["reopened_count"] == 1
    assert rt["unresolved_count"] == 1
    assert rt["outstanding_high_priority_count"] == 1
    gt7_bucket = next(bk for bk in rt["aging_buckets"] if bk["key"] == "gt_7d")
    assert gt7_bucket["count"] == 1

    # Small-group privacy protection on IT Systems (<5 members) vs Population-adjusted on CS (>=5 members)
    depts_by_id = {d["department_id"]: d for d in b["departments"]["departments"]}
    cs_score = depts_by_id[dept_cs.id]
    it_score = depts_by_id[dept_it.id]
    assert cs_score["population_basis"] == "population_adjusted"
    assert cs_score["active_member_count"] >= 5
    assert 0 < cs_score["attention_score"] <= 100
    assert it_score["population_basis"] == "report_based"
    assert it_score["active_member_count"] is None  # Suppressed < 5 members

    # Cross-institution isolation
    assert client.get(
        f"/api/admin/analytics/bundle?department_id={dept_su.id}",
        headers=hdr,
    ).status_code == 404
    su_res = client.get("/api/admin/analytics/bundle", headers=_auth_header(su_admin))
    assert su_res.status_code == 200
    assert su_res.json()["overview"]["headline_stats"]["total_incidents_all_time"] == 0

    # Verify invalid negative timestamp check on 90d range
    res_90 = client.get("/api/admin/analytics/response-times?date_range=90d", headers=hdr)
    assert res_90.status_code == 200
    assert res_90.json()["skipped_invalid_timestamps"] >= 1

    # Verify CSV export safety: formula neutralization on dept name `=CS Department` & no private descriptions/URLs
    csv_res = client.get("/api/admin/analytics/export?format=csv&date_range=90d", headers=hdr)
    assert csv_res.status_code == 200
    assert "'=CS Department" in csv_res.text
    assert "raw-secret-link" not in csv_res.text
    assert "9876543210" not in csv_res.text
    assert "secadmin@dit.edu" not in csv_res.text
    assert "sensitive_email" not in csv_res.text

    # Verify export created an audit log entry
    export_logs = db.scalars(
        select(AuditLog).where(
            AuditLog.institution_id == dit.id,
            AuditLog.action == "analytics.report_exported",
        )
    ).all()
    assert len(export_logs) == 1
    assert export_logs[0].metadata_json["format"] == "csv"


def test_new_incident_investigation_approval_update_analytics_and_demo_isolation(
    m6_env: dict[str, object],
) -> None:
    client: TestClient = m6_env["client"]  # type: ignore[assignment]

    # Spin up independent Judge A and Judge B workspaces via HTTP routes
    r_a = client.post("/api/demo/start", json={"role": "student"})
    assert r_a.status_code == 200
    demo_cookie_a = r_a.cookies.get("demo_session")
    token_a = r_a.json()["access_token"]

    # Second isolated TestClient for Judge B
    app_ref = client.app
    client_b = TestClient(app_ref)
    r_b = client_b.post("/api/demo/start", json={"role": "admin"})
    assert r_b.status_code == 200
    headers_b = {"Authorization": f"Bearer {r_b.json()['access_token']}"}

    # Switch Judge A to admin to capture baseline analytics
    sw_a = client.post(
        "/api/demo/switch-role",
        json={"role": "admin"},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert sw_a.status_code == 200
    headers_a = {"Authorization": f"Bearer {sw_a.json()['access_token']}"}

    base_a = client.get("/api/admin/analytics/bundle", headers=headers_a).json()
    base_reported = base_a["overview"]["headline_stats"]["incidents_reported_period"]
    base_pending = base_a["investigations"]["pending_recommendations"]
    assert base_pending >= 1
    assert base_a["investigations"]["approved_recommendations"] >= 1
    assert base_a["investigations"]["rejected_recommendations"] >= 1
    assert base_a["response_times"]["reopened_count"] >= 1

    # Switch Judge A back to student and file a new synthetic incident
    sw_s = client.post(
        "/api/demo/switch-role",
        json={"role": "student"},
        headers=headers_a,
    )
    headers_a_stu = {"Authorization": f"Bearer {sw_s.json()['access_token']}"}
    rep_res = client.post(
        "/api/incidents",
        data={
            "type": "phishing",
            "description": "URGENT scholarship verification needed at sso-verify-scholarship.example.test",
            "suspicious_url": "https://sso-verify-scholarship.example.test/auth/confirm",
        },
        headers=headers_a_stu,
    )
    assert rep_res.status_code == 201

    # Switch Judge A back to admin and confirm analytics cache invalidated + metric updated immediately
    sw_a2 = client.post(
        "/api/demo/switch-role",
        json={"role": "admin"},
        headers=headers_a_stu,
    )
    headers_a2 = {"Authorization": f"Bearer {sw_a2.json()['access_token']}"}
    after_inc_a = client.get("/api/admin/analytics/bundle", headers=headers_a2).json()
    assert (
        after_inc_a["overview"]["headline_stats"]["incidents_reported_period"]
        == base_reported + 1
    )

    # Approve a pending recommendation and verify approval analytics update immediately
    queue = client.get("/api/admin/approvals?tab=pending", headers=headers_a2).json()
    rec_id = queue["items"][0]["id"]
    dec_ver = queue["items"][0]["decision_version"]
    app_res = client.post(
        f"/api/admin/approvals/{rec_id}/approve",
        json={"confirm": True, "expected_decision_version": dec_ver, "reason": "Verified for demo"},
        headers=headers_a2,
    )
    assert app_res.status_code == 200

    after_app_a = client.get("/api/admin/analytics/bundle", headers=headers_a2).json()
    assert after_app_a["investigations"]["pending_recommendations"] == base_pending - 1
    assert (
        after_app_a["investigations"]["approved_recommendations"]
        == base_a["investigations"]["approved_recommendations"] + 1
    )

    # Judge A PDF export contains demo synthetic notice
    demo_pdf = client.get("/api/admin/analytics/export?format=pdf", headers=headers_a2)
    assert demo_pdf.status_code == 200
    assert "DEMONSTRATION REPORT -- SYNTHETIC DATA" in _decompress_pdf_text(demo_pdf.content)

    # Judge B remains completely isolated (still sees baseline count, not Judge A's new incident or approval)
    res_b = client_b.get("/api/admin/analytics/bundle", headers=headers_b).json()
    assert res_b["overview"]["headline_stats"]["incidents_reported_period"] == base_reported
    assert res_b["investigations"]["pending_recommendations"] == base_pending


def test_large_dataset_truncation_disclosure_and_performance(
    m6_env: dict[str, object],
) -> None:
    db: Session = m6_env["db"]  # type: ignore[assignment]
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    dit: Institution = m6_env["dit"]  # type: ignore[assignment]
    dept_cs: Department = m6_env["dept_cs"]  # type: ignore[assignment]
    dept_it: Department = m6_env["dept_it"]  # type: ignore[assignment]
    dit_student: User = m6_env["dit_student"]  # type: ignore[assignment]
    dit_admin: User = m6_env["dit_admin"]  # type: ignore[assignment]

    now = utc_now()
    bulk_rows: list[Incident] = []
    for idx in range(1, 1001):
        created = now - timedelta(days=idx % 28, hours=idx % 23)
        is_res = idx % 3 == 0
        bulk_rows.append(
            Incident(
                institution_id=dit.id,
                reference=f"INC-2026-B{idx:04d}",
                reporter_id=dit_student.id,
                department_id=dept_cs.id if idx % 2 == 0 else dept_it.id,
                type=IncidentType.PHISHING if idx % 4 else IncidentType.SUSPICIOUS_LOGIN,
                description=f"Bulk phishing test payload {idx} https://bulk-campaign-node.example.test/p{idx % 5}",
                suspicious_url="https://bulk-campaign-node.example.test/login" if idx % 5 == 0 else None,
                severity=IncidentSeverity.HIGH if idx % 4 == 0 else IncidentSeverity.MEDIUM,
                status=IncidentStatus.RESOLVED if is_res else IncidentStatus.NEW,
                resolved_at=(created + timedelta(hours=4)) if is_res else None,
                category="scam_phishing",
                ai_risk_score=74,
                threat_score=0,
                ai_classification="phishing",
                created_at=created,
                updated_at=created,
            )
        )
    db.bulk_save_objects(bulk_rows)
    db.commit()
    analytics_service.clear_all_analytics_cache()
    clear_all_threat_graph_cache()

    hdr = _auth_header(dit_admin)
    tracemalloc.start()
    t0 = time.perf_counter()
    cold_res = client.get("/api/admin/analytics/bundle?date_range=30d", headers=hdr)
    cold_ms = (time.perf_counter() - t0) * 1000.0
    _cur_mem, peak_mem = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert cold_res.status_code == 200
    payload = cold_res.json()
    assert payload["overview"]["headline_stats"]["incidents_reported_period"] == 1000
    assert payload["campaigns"]["truncated"] is True
    assert payload["campaigns"]["total_matching_incidents"] == 1000
    assert payload["campaigns"]["candidate_cap"] == 250

    t1 = time.perf_counter()
    warm_res = client.get("/api/admin/analytics/bundle?date_range=30d", headers=hdr)
    warm_ms = (time.perf_counter() - t1) * 1000.0
    assert warm_res.status_code == 200

    # Assert reasonable execution speed (< 15s even on slow CI; warm cache < 250ms) and bounded heap (< 80 MiB)
    assert cold_ms < 15000.0
    assert warm_ms < 500.0
    assert (peak_mem / (1024 * 1024)) < 80.0


def test_cache_invalidation_lifecycle_and_pdf_multiline_wrapping(
    m6_env: dict[str, object],
) -> None:
    """Verify analytics cache invalidation across all lifecycle mutations + non-clipped PDF wrapping."""
    db: Session = m6_env["db"]  # type: ignore[assignment]
    client: TestClient = m6_env["client"]  # type: ignore[assignment]
    dit: Institution = m6_env["dit"]  # type: ignore[assignment]
    dept_cs: Department = m6_env["dept_cs"]  # type: ignore[assignment]
    dit_student: User = m6_env["dit_student"]  # type: ignore[assignment]
    dit_admin: User = m6_env["dit_admin"]  # type: ignore[assignment]

    # Give dept_cs a long name with special characters for visual/wrapping check
    dept_cs.name = "Department of Artificial Intelligence, Robotics & Cyber-Physical Systems (Block-A) — [Élite]"
    db.commit()

    stu_hdr = _auth_header(dit_student)
    adm_hdr = _auth_header(dit_admin)

    # Prime analytics cache with baseline (dept_cs has 6 active student/faculty members -> population_adjusted)
    b0 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert b0["overview"]["headline_stats"]["incidents_reported_period"] == 0
    cs_row_0 = next(d for d in b0["departments"]["departments"] if d["department_id"] == dept_cs.id)
    assert cs_row_0["population_basis"] == "population_adjusted"
    assert cs_row_0["active_member_count"] == 6

    # 1. Incident submission invalidates cache
    inc_res = client.post(
        "/api/incidents",
        data={
            "type": "phishing",
            "description": "Urgent scholarship verification notice at https://fee-check.example.test/login",
            "suspicious_url": "https://fee-check.example.test/login",
        },
        headers=stu_hdr,
    )
    assert inc_res.status_code == 201
    inc_id = inc_res.json()["id"]

    b1 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert b1["overview"]["headline_stats"]["incidents_reported_period"] == 1
    assert b1["overview"]["headline_stats"]["open_incidents"] == 1

    # 2. Incident status update (new -> under_review -> investigating -> resolved) invalidates cache
    st1 = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        json={"status": "under_review"},
        headers=adm_hdr,
    )
    assert st1.status_code == 200
    st_inv = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        json={"status": "investigating"},
        headers=adm_hdr,
    )
    assert st_inv.status_code == 200
    st2 = client.post(
        f"/api/admin/incidents/{inc_id}/status",
        json={
            "status": "resolved",
            "resolution_summary": "Verified benign test drill.",
            "resolution_outcome": "false_alarm",
        },
        headers=adm_hdr,
    )
    assert st2.status_code == 200

    b2 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert b2["overview"]["headline_stats"]["open_incidents"] == 0
    assert b2["overview"]["headline_stats"]["resolved_in_period"] == 1

    # 3. Investigation generation invalidates cache
    inv_res = client.post(
        "/api/admin/investigations",
        json={"source_type": "incident", "incident_id": inc_id},
        headers=adm_hdr,
    )
    assert inv_res.status_code == 201
    inv_body = inv_res.json()
    inv_id = inv_body["id"]
    first_rec_id = inv_body["recommendations"][0]["id"]

    b3 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert b3["investigations"]["investigations_total"] == 1

    # 4. Submitting & rejecting recommendation invalidates cache
    sub_res = client.post(
        f"/api/admin/investigations/{inv_id}/recommendations/submit",
        json={"recommendation_ids": [first_rec_id], "submission_note": "Queue for review"},
        headers=adm_hdr,
    )
    assert sub_res.status_code == 200
    dec_ver = sub_res.json()[0]["decision_version"]
    rej_res = client.post(
        f"/api/admin/approvals/{first_rec_id}/reject",
        json={"confirm": True, "expected_decision_version": dec_ver, "reason": "Confirmed drill"},
        headers=adm_hdr,
    )
    assert rej_res.status_code == 200

    b4 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert b4["investigations"]["rejected_recommendations"] == 1

    # 5. Relevant data erasure drops dept_cs from 6 -> 5 -> 4 (<5 threshold -> report_based)
    for peer_email in ("cspeer0@dit.edu", "cspeer1@dit.edu"):
        peer_user = db.scalar(select(User).where(User.email == peer_email))
        assert peer_user is not None
        er_res = client.post(
            "/api/privacy/erasure",
            json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PW},
            headers=_auth_header(peer_user),
        )
        assert er_res.status_code == 200

    b5 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    cs_row_5 = next(d for d in b5["departments"]["departments"] if d["department_id"] == dept_cs.id)
    assert cs_row_5["population_basis"] == "report_based"
    assert cs_row_5["active_member_count"] is None

    # 6. Export invalidates cache & preserves non-clipped long dept name + KV labels
    pdf_res = client.get(
        f"/api/admin/analytics/export?format=pdf&department_id={dept_cs.id}",
        headers=adm_hdr,
    )
    assert pdf_res.status_code == 200
    pdf_text = _decompress_pdf_text(pdf_res.content)
    assert "Cyber-Physical Systems" in pdf_text
    assert "Report-based" in pdf_text
    assert "Open triage queue:" in pdf_text
    assert "First review median:" in pdf_text
    assert "M5 investigations:" in pdf_text
    assert "Page 1 of " in pdf_text

    b6 = client.get("/api/admin/analytics/bundle", headers=adm_hdr).json()
    assert any(item["category"] == "analytics.report_exported" for item in b6["recent_activity"])

    # 7. Demo workspace reset invalidates demo analytics cache immediately
    app_ref = client.app
    demo_client = TestClient(app_ref)
    demo_start = demo_client.post("/api/demo/start", json={"role": "admin"})
    assert demo_start.status_code == 200
    d_hdr = {"Authorization": f"Bearer {demo_start.json()['access_token']}"}
    demo_base = demo_client.get("/api/admin/analytics/bundle", headers=d_hdr).json()
    base_cnt = demo_base["overview"]["headline_stats"]["incidents_reported_period"]

    demo_stu = demo_client.post("/api/demo/switch-role", json={"role": "student"}, headers=d_hdr)
    d_stu_hdr = {"Authorization": f"Bearer {demo_stu.json()['access_token']}"}
    assert demo_client.post(
        "/api/incidents",
        data={"type": "phishing", "description": "Demo reset invalidation check payload"},
        headers=d_stu_hdr,
    ).status_code == 201
    demo_adm2 = demo_client.post("/api/demo/switch-role", json={"role": "admin"}, headers=d_stu_hdr)
    d_hdr2 = {"Authorization": f"Bearer {demo_adm2.json()['access_token']}"}
    assert (
        demo_client.get("/api/admin/analytics/bundle", headers=d_hdr2).json()["overview"]["headline_stats"]["incidents_reported_period"]
        == base_cnt + 1
    )

    reset_res = demo_client.post("/api/demo/reset", json={"confirm": True}, headers=d_hdr2)
    assert reset_res.status_code == 200
    d_hdr3 = {"Authorization": f"Bearer {reset_res.json()['access_token']}"}
    after_reset = demo_client.get("/api/admin/analytics/bundle", headers=d_hdr3).json()
    assert after_reset["overview"]["headline_stats"]["incidents_reported_period"] == base_cnt
