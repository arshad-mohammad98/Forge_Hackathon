"""Comprehensive tests for Module M7 Security Monitoring Simulator & M2-M6 integrations."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import tracemalloc
import time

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
    Institution,
    InstitutionType,
    MonitoringEvent,
    MonitoringExposure,
    MonitoringWorkspace,
    User,
    UserRole,
)
from app.services import analytics_service
from app.services.email_service import get_email_service
from app.services.threat_graph_service import clear_all_threat_graph_cache

TEST_PW = "MonitoringTestPass123!"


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
def m7_env(monkeypatch: pytest.MonkeyPatch) -> Generator[dict[str, object], None, None]:
    rate_limiter.reset()
    login_attempt_limiter.reset()
    analytics_service.clear_all_analytics_cache()
    clear_all_threat_graph_cache()
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)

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
        email_domain="eval.example.test",
        institution_type=InstitutionType.EVALUATION,
        is_evaluation=True,
        is_active=True,
    )
    db.add_all([dit, su, eval_inst])
    db.flush()

    dept_cs = Department(institution_id=dit.id, name="Computer Science")
    dept_it = Department(institution_id=dit.id, name="Information Technology")
    dept_su = Department(institution_id=su.id, name="Cyber Studies")
    dept_eval = Department(institution_id=eval_inst.id, name="General Computing")
    db.add_all([dept_cs, dept_it, dept_su, dept_eval])
    db.flush()

    dit_admin = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="DIT Admin",
        email="secadmin@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    dit_admin_2 = User(
        institution_id=dit.id,
        department_id=dept_it.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="DIT Reviewer Two",
        email="secadmin2@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    dit_faculty = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.FACULTY,
        status=AccountStatus.ACTIVE,
        full_name="DIT Faculty",
        email="faculty@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    dit_student = User(
        institution_id=dit.id,
        department_id=dept_cs.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        full_name="DIT Student",
        email="student@dit.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    su_admin = User(
        institution_id=su.id,
        department_id=dept_su.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="SU Admin",
        email="secadmin@su.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    eval_stu = User(
        institution_id=eval_inst.id,
        department_id=dept_eval.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        is_evaluation=True,
        full_name="Eval Student",
        email="eval.judge@gmail.example.test",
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
            dit_admin_2,
            dit_faculty,
            dit_student,
            su_admin,
            eval_stu,
            super_admin,
        ]
    )
    db.commit()

    app = create_app()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_email_service] = lambda: _NoopMailer()

    with TestClient(app) as client:
        yield {
            "app": app,
            "db": db,
            "client": client,
            "dit": dit,
            "su": su,
            "dit_admin": dit_admin,
            "dit_admin_2": dit_admin_2,
            "dit_faculty": dit_faculty,
            "dit_student": dit_student,
            "su_admin": su_admin,
            "eval_stu": eval_stu,
            "super_admin": super_admin,
        }

    analytics_service.clear_all_analytics_cache()
    clear_all_threat_graph_cache()
    app.dependency_overrides.clear()
    db.close()
    engine.dispose()


def test_rbac_blocks_non_admins_and_cross_institution_returns_404(
    m7_env: dict[str, object],
) -> None:
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]
    dit_student: User = m7_env["dit_student"]  # type: ignore[assignment]
    dit_faculty: User = m7_env["dit_faculty"]  # type: ignore[assignment]
    su_admin: User = m7_env["su_admin"]  # type: ignore[assignment]
    eval_stu: User = m7_env["eval_stu"]  # type: ignore[assignment]
    super_admin: User = m7_env["super_admin"]  # type: ignore[assignment]

    # Unauthenticated -> 401; non-admin roles -> 403
    assert client.get("/api/admin/security-monitoring/overview").status_code == 401
    for u in (dit_student, dit_faculty, eval_stu, super_admin):
        hdr = _auth_header(u)
        assert client.get("/api/admin/security-monitoring/overview", headers=hdr).status_code == 403
        assert client.post("/api/admin/security-monitoring/scenario", json={"scenario_key": "auth_burst"}, headers=hdr).status_code == 403

    # Admin loads DIT monitoring cleanly
    dit_hdr = _auth_header(dit_admin)
    dit_ov = client.get("/api/admin/security-monitoring/overview", headers=dit_hdr)
    assert dit_ov.status_code == 200
    body = dit_ov.json()
    assert body["telemetry_banner"] == "Simulated Campus Telemetry"
    assert body["ml_claim"] is False
    assert body["can_create_demo_incident"] is False
    evt_id = body["events"][0]["id"]
    exp_id = body["exposures"][0]["id"]

    # Cross-institution SU admin receives 404 on DIT event/exposure IDs
    su_hdr = _auth_header(su_admin)
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_id}/review",
            json={"action": "review", "note": "cross-tenant probe"},
            headers=su_hdr,
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/security-monitoring/exposures/{exp_id}/review",
            json={"review_status": "reviewed", "review_note": "cross-tenant probe"},
            headers=su_hdr,
        ).status_code
        == 404
    )


def test_real_institution_contamination_prevention_and_filtering(
    m7_env: dict[str, object],
) -> None:
    db: Session = m7_env["db"]  # type: ignore[assignment]
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit: Institution = m7_env["dit"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]
    hdr = _auth_header(dit_admin)

    # Switch real-institution simulation to auth_burst
    sw = client.post(
        "/api/admin/security-monitoring/scenario",
        json={"scenario_key": "auth_burst"},
        headers=hdr,
    )
    assert sw.status_code == 200
    data = sw.json()
    assert data["active_scenario"] == "auth_burst"
    assert data["metrics"]["simulated_event_count"] == 4
    assert data["network_anomalies"]["peak_z_score"] > 10.0

    # Verify M6 real analytics & exports stay 0% contaminated
    m6 = client.get("/api/admin/analytics/bundle", headers=hdr).json()
    assert m6["overview"]["headline_stats"]["total_incidents_all_time"] == 0
    assert m6["overview"]["headline_stats"]["incidents_reported_period"] == 0

    # Verify filtering by severity, event_type, search, and pagination
    crit_res = client.get(
        "/api/admin/security-monitoring/overview?severity=critical",
        headers=hdr,
    ).json()
    assert crit_res["total_matching_events"] == 1
    assert crit_res["metrics"]["simulated_event_count"] == 1
    crit_evt_id = crit_res["events"][0]["id"]

    # Search filtering + pagination
    search_res = client.get(
        "/api/admin/security-monitoring/overview?search=scholarship&limit=1&offset=0",
        headers=hdr,
    ).json()
    assert search_res["total_matching_events"] == 1
    assert len(search_res["events"]) == 1

    # Exposure simulator check (includes both exposed and no_exposure fictional personas)
    exposures = data["exposures"]
    assert any(e["exposure_status"] == "exposed" for e in exposures)
    assert any(e["exposure_status"] == "no_exposure" for e in exposures)
    exposed_id = next(e["id"] for e in exposures if e["exposure_status"] == "exposed")
    exp_rev = client.post(
        f"/api/admin/security-monitoring/exposures/{exposed_id}/review",
        json={"review_status": "reviewed", "review_note": "Simulated password awareness note"},
        headers=hdr,
    )
    assert exp_rev.status_code == 200
    assert exp_rev.json()["review_status"] == "reviewed"

    # Reviewing critical event persists status; dismissing without reason returns 422
    bad_dismiss = client.post(
        f"/api/admin/security-monitoring/events/{crit_evt_id}/review",
        json={"action": "dismiss", "dismiss_reason": "no"},
        headers=hdr,
    )
    assert bad_dismiss.status_code == 422

    rev_ok = client.post(
        f"/api/admin/security-monitoring/events/{crit_evt_id}/review",
        json={"action": "review", "note": "Reviewed statistical auth failure burst"},
        headers=hdr,
    )
    assert rev_ok.status_code == 200
    assert rev_ok.json()["review_status"] == "reviewed"

    # Real non-demo institution is BLOCKED (403) from creating demonstration incidents
    block_inc = client.post(
        f"/api/admin/security-monitoring/events/{crit_evt_id}/create-incident",
        json={"confirm": True},
        headers=hdr,
    )
    assert block_inc.status_code == 403
    assert db.scalar(select(func.count(AuditLog.id)).where(AuditLog.institution_id == dit.id, AuditLog.action == "security_monitoring.incident_created")) == 0


def test_judge_demo_end_to_end_m7_to_m4_m5_m6_and_workspace_isolation(
    m7_env: dict[str, object],
) -> None:
    app = m7_env["app"]
    client_a: TestClient = m7_env["client"]  # type: ignore[assignment]
    client_b = TestClient(app)  # Independent browser context B

    # 1. Start independent Demo A and Demo B admin workspaces
    start_a = client_a.post("/api/demo/start", json={"role": "admin"})
    start_b = client_b.post("/api/demo/start", json={"role": "admin"})
    assert start_a.status_code == 200
    assert start_b.status_code == 200
    hdr_a = {"Authorization": f"Bearer {start_a.json()['access_token']}"}
    hdr_b = {"Authorization": f"Bearer {start_b.json()['access_token']}"}

    # Baseline M6 count for Demo A before escalating M7 event
    m6_before = client_a.get("/api/admin/analytics/bundle", headers=hdr_a).json()
    inc_before = m6_before["overview"]["headline_stats"]["incidents_reported_period"]

    # Switch Judge A to auth_burst scenario
    ov_a = client_a.post(
        "/api/admin/security-monitoring/scenario",
        json={"scenario_key": "auth_burst"},
        headers=hdr_a,
    )
    assert ov_a.status_code == 200
    ov_a_data = ov_a.json()
    assert ov_a_data["can_create_demo_incident"] is True
    assert ov_a_data["active_scenario"] == "auth_burst"

    # Judge B remains untouched on initial 'normal' scenario
    ov_b = client_b.get("/api/admin/security-monitoring/overview", headers=hdr_b).json()
    assert ov_b["active_scenario"] == "normal"

    # Target event in auth_burst (MON-AUT-001 with sso-verify-scholarship.example.test)
    target_evt = next(
        e for e in ov_a_data["events"] if e["reference"] == "MON-AUT-001"
    )
    evt_id = target_evt["id"]

    # Must be reviewed before creating incident (unreviewed -> 409)
    unrev_err = client_a.post(
        f"/api/admin/security-monitoring/events/{evt_id}/create-incident",
        json={"confirm": True},
        headers=hdr_a,
    )
    assert unrev_err.status_code == 409

    # Mark reviewed, then create linked demo incident
    assert (
        client_a.post(
            f"/api/admin/security-monitoring/events/{evt_id}/review",
            json={"action": "review", "note": "Escalating synthetic burst to M2 incident"},
            headers=hdr_a,
        ).status_code
        == 200
    )

    inc_res = client_a.post(
        f"/api/admin/security-monitoring/events/{evt_id}/create-incident",
        json={"confirm": True},
        headers=hdr_a,
    )
    assert inc_res.status_code == 201
    inc_id = inc_res.json()["incident_id"]
    inc_ref = inc_res.json()["incident_reference"]

    # Duplicate incident prevention -> 409 Conflict
    dup_res = client_a.post(
        f"/api/admin/security-monitoring/events/{evt_id}/create-incident",
        json={"confirm": True},
        headers=hdr_a,
    )
    assert dup_res.status_code == 409

    # Verify M4 Threat Graph surfaces the newly created incident under genuine shared hostname/campaign
    graph = client_a.get("/api/admin/threat-graph?time_range=30d", headers=hdr_a)
    assert graph.status_code == 200
    graph_refs = {
        n["incident"]["reference"]
        for n in graph.json()["nodes"]
        if n["type"] == "incident" and n.get("incident")
    }
    assert inc_ref in graph_refs

    # Verify M5 investigation creation & approval workflow + automatic link-back to M7 timeline
    inv_res = client_a.post(
        "/api/admin/investigations",
        json={"source_type": "incident", "incident_id": inc_id},
        headers=hdr_a,
    )
    assert inv_res.status_code == 201
    inv_id = inv_res.json()["id"]
    inv_ref = inv_res.json()["reference"]
    rec_id = inv_res.json()["recommendations"][0]["id"]

    sub = client_a.post(
        f"/api/admin/investigations/{inv_id}/recommendations/submit",
        json={"recommendation_ids": [rec_id], "submission_note": "M7 workflow review"},
        headers=hdr_a,
    )
    assert sub.status_code == 200
    dec_ver = sub.json()[0]["decision_version"]

    app_dec = client_a.post(
        f"/api/admin/approvals/{rec_id}/approve",
        json={"confirm": True, "expected_decision_version": dec_ver, "reason": "Verified advisory notice"},
        headers=hdr_a,
    )
    assert app_dec.status_code == 200

    # Reload M7 overview and confirm linked investigation reference populated cleanly
    reloaded = client_a.get("/api/admin/security-monitoring/overview", headers=hdr_a).json()
    reloaded_evt = next(e for e in reloaded["events"] if e["id"] == evt_id)
    assert reloaded_evt["linked_incident_reference"] == inc_ref
    assert reloaded_evt["linked_investigation_id"] == inv_id
    assert reloaded_evt["linked_investigation_reference"] == inv_ref

    # Demo M6 analytics & audit logs reflect the demo incident safely inside Judge A ONLY
    m6_after_a = client_a.get("/api/admin/analytics/bundle", headers=hdr_a).json()
    assert m6_after_a["overview"]["headline_stats"]["incidents_reported_period"] == inc_before + 1
    m6_after_b = client_b.get("/api/admin/analytics/bundle", headers=hdr_b).json()
    assert m6_after_b["overview"]["headline_stats"]["incidents_reported_period"] == inc_before

    # Audit log contains security_monitoring entries
    audit_res = client_a.get("/api/admin/audit-logs?limit=50", headers=hdr_a).json()
    actions = {item["action"] for item in audit_res["items"]}
    assert "security_monitoring.scenario_selected" in actions
    assert "security_monitoring.event_reviewed" in actions
    assert "security_monitoring.incident_created" in actions

    # Resetting Judge A's demo workspace restores clean 'normal' state & never touches Judge B
    reset_res = client_a.post("/api/demo/reset", json={"confirm": True}, headers=hdr_a)
    assert reset_res.status_code == 200
    hdr_a2 = {"Authorization": f"Bearer {reset_res.json()['access_token']}"}
    ov_after_reset = client_a.get("/api/admin/security-monitoring/overview", headers=hdr_a2).json()
    assert ov_after_reset["active_scenario"] == "normal"
    assert ov_after_reset["metrics"]["linked_incidents_count"] == 0


def test_privacy_erasure_and_performance_bounds(m7_env: dict[str, object]) -> None:
    db: Session = m7_env["db"]  # type: ignore[assignment]
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]
    dit_admin_2: User = m7_env["dit_admin_2"]  # type: ignore[assignment]

    hdr2 = _auth_header(dit_admin_2)
    ov = client.get("/api/admin/security-monitoring/overview", headers=hdr2).json()
    evt_id = ov["events"][0]["id"]
    exp_id = ov["exposures"][0]["id"]

    # Admin 2 reviews M7 event & exposure, then erases their account via DPDP /erasure
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_id}/review",
            json={"action": "review", "note": "Admin 2 note"},
            headers=hdr2,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/security-monitoring/exposures/{exp_id}/review",
            json={"review_status": "reviewed", "review_note": "Checked"},
            headers=hdr2,
        ).status_code
        == 200
    )
    er = client.post(
        "/api/privacy/erasure",
        json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PW},
        headers=hdr2,
    )
    assert er.status_code == 200

    evt_row = db.get(MonitoringEvent, evt_id)
    exp_row = db.get(MonitoringExposure, exp_id)
    assert evt_row is not None and evt_row.reviewed_by is None
    assert exp_row is not None and exp_row.reviewed_by is None

    # Performance & memory check on overview load
    hdr1 = _auth_header(dit_admin)
    tracemalloc.start()
    t0 = time.perf_counter()
    res = client.get("/api/admin/security-monitoring/overview", headers=hdr1)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    _cur_m, peak_m = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert res.status_code == 200
    assert elapsed_ms < 2000.0
    assert (peak_m / (1024 * 1024)) < 25.0


def test_all_scenarios_determinism_validation_and_synthetic_distinguishability(
    m7_env: dict[str, object],
) -> None:
    """Verify invalid requests return 400/422, empty searches avoid div-by-zero, and all fixtures stay synthetic."""
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]
    hdr = _auth_header(dit_admin)

    # Invalid scenario -> 422; reset without explicit confirmation -> 400; reversed dates -> 422
    assert (
        client.post(
            "/api/admin/security-monitoring/scenario",
            json={"scenario_key": "invalid_scenario_xyz"},
            headers=hdr,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/admin/security-monitoring/reset",
            json={"confirm": False},
            headers=hdr,
        ).status_code
        == 400
    )
    assert (
        client.get(
            "/api/admin/security-monitoring/overview?date_from=2026-12-30&date_to=2026-12-01",
            headers=hdr,
        ).status_code
        == 422
    )

    # Filter matching zero events must return clean empty counts without zero-division errors
    empty_res = client.get(
        "/api/admin/security-monitoring/overview?search=nonexistent_indicator_99999",
        headers=hdr,
    )
    assert empty_res.status_code == 200
    eb = empty_res.json()
    assert eb["total_matching_events"] == 0
    assert eb["events"] == []
    assert eb["metrics"]["simulated_event_count"] == 0
    assert all(b["count"] == 0 and b["percentage"] == 0.0 for b in eb["severity_distribution"])

    # Walk all 4 predefined scenarios + confirm synthetic-only markers & deterministic reset
    expected_refs_by_scen: dict[str, list[str]] = {}
    for scen in ("normal", "after_hours", "auth_burst", "traffic_spike"):
        sw = client.post(
            "/api/admin/security-monitoring/scenario",
            json={"scenario_key": scen},
            headers=hdr,
        )
        assert sw.status_code == 200, sw.text
        sb = sw.json()
        assert sb["active_scenario"] == scen
        assert sb["telemetry_banner"] == "Simulated Campus Telemetry"
        assert sb["ml_claim"] is False
        assert sb["events"]
        assert sb["exposures"]
        expected_refs_by_scen[scen] = [e["reference"] for e in sb["events"]]

        for exp in sb["exposures"]:
            assert exp["fictional_email"].endswith("@demo-campus.example.test")
            assert "password" not in " ".join(exp["affected_data_categories"]).lower() or "placeholder" in " ".join(exp["affected_data_categories"]).lower() or "category" in " ".join(exp["affected_data_categories"]).lower()

        for ev in sb["events"]:
            joined = f"{ev['explanation']} {' '.join(ev['evidence'])}"
            if "http" in joined:
                assert ".example.test" in joined

    # Reset restores active scenario deterministically
    res_before = expected_refs_by_scen["traffic_spike"]
    rst = client.post(
        "/api/admin/security-monitoring/reset",
        json={"confirm": True},
        headers=hdr,
    )
    assert rst.status_code == 200
    assert [e["reference"] for e in rst.json()["events"]] == res_before

    # Real M6 analytics remain untouched after walking all 4 scenarios
    m6_after = client.get("/api/admin/analytics/bundle", headers=hdr).json()
    assert m6_after["overview"]["headline_stats"]["total_incidents_all_time"] == 0


def test_zero_variance_baseline_and_empty_department_institution(
    m7_env: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Flat zero-variance baselines clamp std dev cleanly, and empty-department tenants use safe defaults."""
    import math
    from app.models import MonitoringScenarioKey
    from app.services import security_monitoring_service

    db: Session = m7_env["db"]  # type: ignore[assignment]
    client: TestClient = m7_env["client"]  # type: ignore[assignment]

    # 1. Zero-variance 24h baseline (pstdev == 0.0) never divides by zero
    monkeypatch.setattr(security_monitoring_service, "_NORMAL_BASELINE_24H", (10.0,) * 24)
    panel = security_monitoring_service._build_network_panel(
        scenario_key=MonitoringScenarioKey.NORMAL,
        dept_breakdown=[],
        events=[],
    )
    assert panel.baseline_stddev == 1.0
    assert all(math.isfinite(pt.z_score) for pt in panel.activity_series)

    # 2. Institution with zero Department rows still renders synthetic monitoring cleanly
    empty_inst = Institution(
        name="No Dept College",
        code="NDC",
        email_domain="ndc.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    db.add(empty_inst)
    db.flush()
    ndc_admin = User(
        institution_id=empty_inst.id,
        department_id=None,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        full_name="NDC Admin",
        email="admin@ndc.edu",
        password_hash=hash_password(TEST_PW),
        email_verified=True,
    )
    db.add(ndc_admin)
    db.commit()

    ov = client.get("/api/admin/security-monitoring/overview", headers=_auth_header(ndc_admin))
    assert ov.status_code == 200
    assert len(ov.json()["department_breakdown"]) >= 3


def test_pagination_filters_dismiss_persistence_and_linked_dismiss_block(
    m7_env: dict[str, object],
) -> None:
    """Pagination, combined filters, and dismiss persistence work reliably across requests."""
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]
    hdr = _auth_header(dit_admin)

    # Switch to after_hours (5 events) and verify pagination limit/offset
    sw = client.post(
        "/api/admin/security-monitoring/scenario",
        json={"scenario_key": "after_hours"},
        headers=hdr,
    )
    assert sw.status_code == 200
    assert sw.json()["total_matching_events"] == 5

    p1 = client.get(
        "/api/admin/security-monitoring/overview?limit=2&offset=0", headers=hdr
    ).json()
    p2 = client.get(
        "/api/admin/security-monitoring/overview?limit=2&offset=2", headers=hdr
    ).json()
    ids_p1 = {e["id"] for e in p1["events"]}
    ids_p2 = {e["id"] for e in p2["events"]}
    assert len(ids_p1) == 2 and len(ids_p2) == 2 and ids_p1.isdisjoint(ids_p2)

    # Combined event_type + date filter
    today_iso = datetime.now(timezone.utc).date().isoformat()
    ah_filtered = client.get(
        f"/api/admin/security-monitoring/overview?event_type=after_hours&date_from={today_iso}&date_to={today_iso}",
        headers=hdr,
    ).json()
    assert ah_filtered["total_matching_events"] == 2
    target_id = ah_filtered["events"][0]["id"]

    # Dismiss persists across overview fetch
    dis = client.post(
        f"/api/admin/security-monitoring/events/{target_id}/review",
        json={"action": "dismiss", "dismiss_reason": "Simulated scheduled maintenance script"},
        headers=hdr,
    )
    assert dis.status_code == 200
    assert dis.json()["review_status"] == "dismissed"

    open_only = client.get(
        "/api/admin/security-monitoring/overview?review_status=dismissed", headers=hdr
    ).json()
    assert [e["id"] for e in open_only["events"]] == [target_id]


def test_incident_creation_rollback_concurrency_and_analytics_cache_invalidation(
    m7_env: dict[str, object],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Failed incident escalations roll back cleanly, duplicate/dismissed/concurrent locks return 409, and M6 cache invalidates."""
    from app.models import Incident
    from app.services import notification_service

    db: Session = m7_env["db"]  # type: ignore[assignment]
    client: TestClient = m7_env["client"]  # type: ignore[assignment]

    start_a = client.post("/api/demo/start", json={"role": "admin"})
    assert start_a.status_code == 200
    hdr_a = {"Authorization": f"Bearer {start_a.json()['access_token']}"}
    demo_inst_id = start_a.json()["user"]["institution_id"]

    # Prime M6 analytics cache for this demo workspace BEFORE escalating
    m6_cached = client.get("/api/admin/analytics/bundle", headers=hdr_a).json()
    inc_before = m6_cached["overview"]["headline_stats"]["incidents_reported_period"]
    assert len(analytics_service._ANALYTICS_CACHE) >= 1

    ov_a = client.post(
        "/api/admin/security-monitoring/scenario",
        json={"scenario_key": "auth_burst"},
        headers=hdr_a,
    ).json()
    evt_1 = ov_a["events"][0]["id"]
    evt_2 = ov_a["events"][1]["id"]

    # Dismissed event cannot create demo incident (409)
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_2}/review",
            json={"action": "dismiss", "dismiss_reason": "False positive simulation spike"},
            headers=hdr_a,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_2}/create-incident",
            json={"confirm": True},
            headers=hdr_a,
        ).status_code
        == 409
    )

    # Mark evt_1 reviewed, then fail mid-transaction in notify_incident_submitted -> rollback leaves zero partial Incident
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_1}/review",
            json={"action": "review", "note": "Testing atomic rollback"},
            headers=hdr_a,
        ).status_code
        == 200
    )
    inc_count_before = db.scalar(
        select(func.count(Incident.id)).where(Incident.institution_id == demo_inst_id)
    )

    orig_notify = notification_service.notify_incident_submitted

    def _fail_notify(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("Simulated mid-transaction failure")

    monkeypatch.setattr(notification_service, "notify_incident_submitted", _fail_notify)
    with pytest.raises(RuntimeError, match="Simulated mid-transaction failure"):
        client.post(
            f"/api/admin/security-monitoring/events/{evt_1}/create-incident",
            json={"confirm": True},
            headers=hdr_a,
        )

    db.expire_all()
    assert (
        db.scalar(
            select(func.count(Incident.id)).where(Incident.institution_id == demo_inst_id)
        )
        == inc_count_before
    )
    ev_row = db.get(MonitoringEvent, evt_1)
    assert ev_row is not None and ev_row.linked_incident_id is None

    # Restore notifier -> escalate succeeds (201), invalidates M6 cache, and blocks subsequent dismiss (409)
    monkeypatch.setattr(notification_service, "notify_incident_submitted", orig_notify)
    ok_inc = client.post(
        f"/api/admin/security-monitoring/events/{evt_1}/create-incident",
        json={"confirm": True},
        headers=hdr_a,
    )
    assert ok_inc.status_code == 201
    assert not any(k[0] == demo_inst_id for k in analytics_service._ANALYTICS_CACHE)

    # Simulate CAS concurrency conflict on a second reviewed event where linked_incident_id gets claimed mid-flight
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{ov_a['events'][2]['id']}/review",
            json={"action": "review", "note": "Concurrent CAS check"},
            headers=hdr_a,
        ).status_code
        == 200
    )
    evt_3 = ov_a["events"][2]["id"]
    orig_exec = db.execute

    def _raced_execute(stmt: object, *args: object, **kwargs: object):
        res = orig_exec(stmt, *args, **kwargs)
        if "UPDATE monitoring_events" in str(stmt):
            class _ZeroRow:
                rowcount = 0
            return _ZeroRow()
        return res

    monkeypatch.setattr(db, "execute", _raced_execute)
    cas_conflict = client.post(
        f"/api/admin/security-monitoring/events/{evt_3}/create-incident",
        json={"confirm": True},
        headers=hdr_a,
    )
    assert cas_conflict.status_code == 409
    monkeypatch.undo()
    db.expire_all()
    assert db.get(MonitoringEvent, evt_3).linked_incident_id is None  # type: ignore[union-attr]

    m6_after = client.get("/api/admin/analytics/bundle", headers=hdr_a).json()
    assert m6_after["overview"]["headline_stats"]["incidents_reported_period"] == inc_before + 1

    # Linked event cannot be dismissed (409) or escalated a second time (409)
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_1}/review",
            json={"action": "dismiss", "dismiss_reason": "Attempting post-link dismiss"},
            headers=hdr_a,
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/admin/security-monitoring/events/{evt_1}/create-incident",
            json={"confirm": True},
            headers=hdr_a,
        ).status_code
        == 409
    )


def test_demo_exit_and_expired_workspace_cleanup_purge_m7_tables(
    m7_env: dict[str, object],
) -> None:
    """Exiting or purging an expired demo workspace removes M7 rows cleanly while preserving real tenants."""
    from app.models import DemoWorkspace
    from app.services import demo_service

    db: Session = m7_env["db"]  # type: ignore[assignment]
    client: TestClient = m7_env["client"]  # type: ignore[assignment]
    dit: Institution = m7_env["dit"]  # type: ignore[assignment]
    dit_admin: User = m7_env["dit_admin"]  # type: ignore[assignment]

    # Seed M7 rows on real institution DIT first
    assert (
        client.get(
            "/api/admin/security-monitoring/overview", headers=_auth_header(dit_admin)
        ).status_code
        == 200
    )

    # Launch Demo C -> switch scenario -> verify rows -> Exit invalidates M7 token
    app = m7_env["app"]
    with TestClient(app) as client_c:  # type: ignore[arg-type]
        start_c = client_c.post("/api/demo/start", json={"role": "admin"})
        assert start_c.status_code == 200
        hdr_c = {"Authorization": f"Bearer {start_c.json()['access_token']}"}
        demo_c_inst_id = start_c.json()["user"]["institution_id"]

        assert (
            client_c.post(
                "/api/admin/security-monitoring/scenario",
                json={"scenario_key": "traffic_spike"},
                headers=hdr_c,
            ).status_code
            == 200
        )
        assert (
            db.scalar(
                select(func.count(MonitoringEvent.id)).where(
                    MonitoringEvent.institution_id == demo_c_inst_id
                )
            )
            > 0
        )

        ex = client_c.post("/api/demo/exit", headers=hdr_c)
        assert ex.status_code == 200
        assert (
            client_c.get("/api/admin/security-monitoring/overview", headers=hdr_c).status_code
            == 401
        )

    # Mark Demo C expired in DB & trigger bounded cleanup -> all M7 rows for Demo C removed cleanly, DIT preserved
    ws = db.scalar(
        select(DemoWorkspace).where(DemoWorkspace.institution_id == demo_c_inst_id)
    )
    assert ws is not None
    ws.expires_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    db.commit()

    cleaned = demo_service.cleanup_expired_demo_workspaces(db, limit=10)
    assert cleaned >= 1
    assert (
        db.scalar(
            select(func.count(MonitoringWorkspace.institution_id)).where(
                MonitoringWorkspace.institution_id == demo_c_inst_id
            )
        )
        == 0
    )
    assert (
        db.scalar(
            select(func.count(MonitoringEvent.id)).where(
                MonitoringEvent.institution_id == demo_c_inst_id
            )
        )
        == 0
    )
    assert (
        db.scalar(
            select(func.count(MonitoringExposure.id)).where(
                MonitoringExposure.institution_id == demo_c_inst_id
            )
        )
        == 0
    )
    # Real DIT M7 state remains intact
    assert (
        db.scalar(
            select(func.count(MonitoringEvent.id)).where(
                MonitoringEvent.institution_id == dit.id
            )
        )
        > 0
    )
