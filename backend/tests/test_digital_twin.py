"""Tests for Module M8 Campus Digital Twin & Security Resilience Simulator API."""

from __future__ import annotations

from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, func, select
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
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    InstitutionType,
    User,
    UserRole,
)
from app.services import analytics_service
from app.services.email_service import get_email_service
from app.services.threat_graph_service import clear_all_threat_graph_cache

TEST_PW = "DigitalTwinTestPass123!"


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


def _auth_header(user: User) -> dict[str, str]:
    tok = create_access_token(
        user_id=user.id,
        role=user.role.value,
        institution_id=user.institution_id,
    )
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture()
def twin_env(monkeypatch: pytest.MonkeyPatch) -> Generator[dict[str, object], None, None]:
    rate_limiter.reset()
    login_attempt_limiter.reset()
    analytics_service.clear_all_analytics_cache()
    clear_all_threat_graph_cache()
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    monkeypatch.setattr(settings, "COOKIE_SECURE", False)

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
        email_domain="sample.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    eval_inst = Institution(
        name="CampusGuard Evaluation University",
        code="CGEVAL",
        email_domain="evaluation.campusguard.invalid",
        institution_type=InstitutionType.EVALUATION,
        is_evaluation=True,
        is_active=True,
    )
    db.add_all([dit, su, eval_inst])
    db.flush()

    dit_cse = Department(institution_id=dit.id, name="Computer Science & Engineering")
    su_it = Department(institution_id=su.id, name="Information Technology")
    eval_dept = Department(institution_id=eval_inst.id, name="Computer Science")
    db.add_all([dit_cse, su_it, eval_dept])
    db.flush()

    dit_admin = User(
        institution_id=dit.id,
        department_id=dit_cse.id,
        full_name="DIT Admin",
        email="admin@dit.edu",
        password_hash=pw_hash,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    dit_student = User(
        institution_id=dit.id,
        department_id=dit_cse.id,
        full_name="DIT Student",
        email="student@dit.edu",
        password_hash=pw_hash,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    dit_faculty = User(
        institution_id=dit.id,
        department_id=dit_cse.id,
        full_name="DIT Faculty",
        email="faculty@dit.edu",
        password_hash=pw_hash,
        role=UserRole.FACULTY,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    su_admin = User(
        institution_id=su.id,
        department_id=su_it.id,
        full_name="SU Admin",
        email="admin@sample.edu",
        password_hash=pw_hash,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    eval_student = User(
        institution_id=eval_inst.id,
        department_id=eval_dept.id,
        full_name="Eval Student",
        email="judge.personal@gmail.example.test",
        password_hash=pw_hash,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    super_admin = User(
        institution_id=None,
        department_id=None,
        full_name="Platform Super Admin",
        email="superadmin@platform.invalid",
        password_hash=pw_hash,
        role=UserRole.SUPER_ADMIN,
        status=AccountStatus.ACTIVE,
        email_verified=True,
    )
    db.add_all(
        [dit_admin, dit_student, dit_faculty, su_admin, eval_student, super_admin]
    )
    db.flush()

    # Non-demo confidential incident in DIT that must NEVER leak into Digital Twin previews.
    confidential_incident = Incident(
        institution_id=dit.id,
        reference="INC-2026-9001",
        reporter_id=dit_student.id,
        department_id=dit_cse.id,
        type=IncidentType.PHISHING,
        description="Real confidential student report from confidential.user@dit.edu",
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.NEW,
    )
    db.add(confidential_incident)
    db.commit()

    def _override_db() -> Generator[Session, None, None]:
        session = TestingSession()
        try:
            yield session
        finally:
            session.close()

    app = create_app()
    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: _NoopMailer()

    with TestClient(app) as client:
        yield {
            "client": client,
            "TestingSession": TestingSession,
            "dit": dit,
            "su": su,
            "dit_admin": dit_admin,
            "dit_student": dit_student,
            "dit_faculty": dit_faculty,
            "su_admin": su_admin,
            "eval_student": eval_student,
            "super_admin": super_admin,
        }

    db.close()
    engine.dispose()


def test_digital_twin_rbac_and_tenant_isolation(twin_env: dict[str, object]) -> None:
    client = twin_env["client"]
    assert isinstance(client, TestClient)

    # Unauthenticated -> 401
    assert client.get("/api/admin/digital-twin/context").status_code == 401
    assert (
        client.post(
            "/api/admin/digital-twin/audit-event",
            json={"event_type": "simulation_started", "scenario_key": "phishing_awareness"},
        ).status_code
        == 401
    )

    # Student, faculty, evaluation student, super_admin -> 403
    for actor_key in ("dit_student", "dit_faculty", "eval_student", "super_admin"):
        actor = twin_env[actor_key]
        assert isinstance(actor, User)
        res = client.get("/api/admin/digital-twin/context", headers=_auth_header(actor))
        assert res.status_code == 403, f"Expected 403 for {actor_key}, got {res.status_code}"

    # Real institution admin -> 200, non-demo, zero non-demo incident previews leaked!
    dit_admin = twin_env["dit_admin"]
    su_admin = twin_env["su_admin"]
    assert isinstance(dit_admin, User)
    assert isinstance(su_admin, User)

    dit_ctx = client.get("/api/admin/digital-twin/context", headers=_auth_header(dit_admin))
    assert dit_ctx.status_code == 200
    body = dit_ctx.json()
    assert body["environment_label"] == "Campus Digital Twin — Simulated Environment"
    assert body["simulated_environment"] is True
    assert body["is_demo"] is False
    assert body["institution_name"] == "Demo Institute of Technology"
    assert body["incident_count"] == 1
    assert body["linked_demo_incidents"] == []
    assert body["linked_demo_investigations"] == []
    assert len(body["available_scenarios"]) == 6

    # Second institution has isolated 0 count
    su_ctx = client.get("/api/admin/digital-twin/context", headers=_auth_header(su_admin))
    assert su_ctx.status_code == 200
    su_body = su_ctx.json()
    assert su_body["institution_name"] == "Sample University"
    assert su_body["incident_count"] == 0

    # Deep-link M7 scenario parameter selects matching twin preset
    m7_mapped = client.get(
        "/api/admin/digital-twin/context?m7_scenario=after_hours",
        headers=_auth_header(dit_admin),
    )
    assert m7_mapped.status_code == 200
    assert m7_mapped.json()["recommended_scenario"] == "unusual_auth_activity"


def test_digital_twin_demo_isolation_and_audit_purity(twin_env: dict[str, object]) -> None:
    app = twin_env["client"].app  # type: ignore[attr-defined]
    TestingSession = twin_env["TestingSession"]

    with TestClient(app) as judge_a, TestClient(app) as judge_b:
        start_a = judge_a.post("/api/demo/start", json={"role": "admin"})
        start_b = judge_b.post("/api/demo/start", json={"role": "admin"})
        assert start_a.status_code == 200
        assert start_b.status_code == 200

        token_a = start_a.json()["access_token"]
        token_b = start_b.json()["access_token"]
        hdr_a = {"Authorization": f"Bearer {token_a}"}
        hdr_b = {"Authorization": f"Bearer {token_b}"}

        ctx_a = judge_a.get("/api/admin/digital-twin/context", headers=hdr_a)
        ctx_b = judge_b.get("/api/admin/digital-twin/context", headers=hdr_b)
        assert ctx_a.status_code == 200
        assert ctx_b.status_code == 200

        data_a = ctx_a.json()
        data_b = ctx_b.json()
        assert data_a["is_demo"] is True
        assert data_b["is_demo"] is True
        assert data_a["institution_id"] != data_b["institution_id"]
        assert len(data_a["linked_demo_incidents"]) >= 1

        # Verify M6 analytics total remains untouched before and after Digital Twin simulation audit events.
        analytics_before = judge_a.get("/api/admin/analytics/overview", headers=hdr_a).json()
        incidents_before = analytics_before["metrics"][0]["value"]

        audit_res = judge_a.post(
            "/api/admin/digital-twin/audit-event",
            headers=hdr_a,
            json={
                "event_type": "simulation_completed",
                "scenario_key": "exam_disruption",
                "decision_id": "offline_fallback_brief",
                "decision_label": "Activate verified offline exam packs and dispatch hall proctors",
                "recovery_score": 88,
            },
        )
        assert audit_res.status_code == 200
        assert audit_res.json()["recorded"] is True
        assert audit_res.json()["action"] == "digital_twin.simulation_completed"

        # M6 Analytics must NOT gain fake incidents from simulation runs
        analytics_after = judge_a.get("/api/admin/analytics/overview", headers=hdr_a).json()
        assert analytics_after["metrics"][0]["value"] == incidents_before

        # Check AuditLog written cleanly for Judge A workspace only
        with TestingSession() as db:  # type: ignore[operator]
            audits_a = db.scalars(
                select(AuditLog).where(
                    AuditLog.institution_id == data_a["institution_id"],
                    AuditLog.action == "digital_twin.simulation_completed",
                )
            ).all()
            audits_b = db.scalars(
                select(AuditLog).where(
                    AuditLog.institution_id == data_b["institution_id"],
                    AuditLog.action == "digital_twin.simulation_completed",
                )
            ).all()
            assert len(audits_a) == 1
            assert audits_b == []
            assert audits_a[0].metadata_json["simulated"] is True
            assert audits_a[0].metadata_json["authoritative"] is False
            assert (
                audits_a[0].metadata_json["telemetry_classification"]
                == "educational_synthetic_simulation"
            )
            assert audits_a[0].metadata_json["scenario_key"] == "exam_disruption"

        # Switching Judge A to student invalidates admin token and blocks Twin API
        switch_res = judge_a.post(
            "/api/demo/switch-role",
            headers=hdr_a,
            json={"role": "student"},
        )
        assert switch_res.status_code == 200
        student_tok = switch_res.json()["access_token"]
        assert (
            judge_a.get("/api/admin/digital-twin/context", headers=hdr_a).status_code == 401
        )
        assert (
            judge_a.get(
                "/api/admin/digital-twin/context",
                headers={"Authorization": f"Bearer {student_tok}"},
            ).status_code
            == 403
        )


def test_digital_twin_input_validation_and_rate_limit(twin_env: dict[str, object]) -> None:
    client = twin_env["client"]
    dit_admin = twin_env["dit_admin"]
    assert isinstance(client, TestClient)
    assert isinstance(dit_admin, User)
    headers = _auth_header(dit_admin)

    # Extra fields forbidden & invalid scenario rejected
    bad_extra = client.post(
        "/api/admin/digital-twin/audit-event",
        headers=headers,
        json={
            "event_type": "simulation_started",
            "scenario_key": "phishing_awareness",
            "institution_id": "hijack",
        },
    )
    assert bad_extra.status_code == 422

    bad_scen = client.post(
        "/api/admin/digital-twin/audit-event",
        headers=headers,
        json={"event_type": "simulation_started", "scenario_key": "real_exploit"},
    )
    assert bad_scen.status_code == 422

    # Zero SQLite table count leak on error
    with twin_env["TestingSession"]() as db:  # type: ignore[operator]
        count_audit = db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.entity_type == "digital_twin_simulation")
        )
        assert count_audit == 0

    # Rate limit enforces 60 req/hr cap per admin workspace
    rate_limiter.reset()
    for _ in range(60):
        res_ok = client.post(
            "/api/admin/digital-twin/audit-event",
            headers=headers,
            json={"event_type": "simulation_started", "scenario_key": "phishing_awareness"},
        )
        assert res_ok.status_code == 200
    res_limited = client.post(
        "/api/admin/digital-twin/audit-event",
        headers=headers,
        json={"event_type": "simulation_started", "scenario_key": "phishing_awareness"},
    )
    assert res_limited.status_code == 429
