"""Tests for Scan API, incident AI triage, background explanations, and reanalyze."""

from collections.abc import Generator
import hashlib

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
    IncidentEventType,
    Institution,
    Notification,
    NotificationType,
    ScanResult,
    User,
    UserRole,
)
from app.services import analysis_service, incident_service

TEST_PASSWORD = "ScanAiTestPass1"


@pytest.fixture()
def scan_ai_env() -> Generator[
    tuple[TestClient, Session, dict[str, Institution], dict[str, User]],
    None,
    None,
]:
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

    dit_cse = Department(institution_id=dit.id, name="CSE")
    su_it = Department(institution_id=su.id, name="IT")
    db.add_all([dit_cse, su_it])
    db.flush()

    pw_hash = hash_password(TEST_PASSWORD)
    users = {
        "dit_student": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Alice DIT",
            email="alice@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_student2": User(
            institution_id=dit.id,
            department_id=dit_cse.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Bob DIT",
            email="bob@demo-it.edu",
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
        yield client, db, {"dit": dit, "su": su}, users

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


def test_scan_endpoint_stores_preview_and_hash_scopes_history_and_rate_limits(
    scan_ai_env: tuple,
) -> None:
    client, db, _insts, users = scan_ai_env
    alice_hdr = _hdr(users["dit_student"])
    bob_hdr = _hdr(users["dit_student2"])

    assert client.post("/api/scan", json={"url": "https://library.example.test"}).status_code == 401
    assert client.post("/api/scan", headers=alice_hdr, json={}).status_code == 422
    assert (
        client.post(
            "/api/scan",
            headers=alice_hdr,
            json={"url": "https://library.example.test", "extra_field": "bad"},
        ).status_code
        == 422
    )

    long_msg = ("Urgent: verify your campus portal password immediately! " * 12).strip()
    assert len(long_msg) > 400
    phish_url = "http://login-verify-01.example.test/auth/confirm"

    res = client.post(
        "/api/scan",
        headers=alice_hdr,
        json={"content": long_msg, "url": phish_url},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["input_type"] == "combined"
    assert 0 <= body["risk_score"] <= 100
    assert body["classification"] in ("safe", "suspicious", "phishing")
    assert len(body["explanation"]) >= 10
    assert len(body["input_preview"]) == 200

    raw_expected = f"URL: {phish_url}\n{long_msg}"
    expected_sha = hashlib.sha256(raw_expected.encode("utf-8")).hexdigest()
    assert body["input_sha256"] == expected_sha

    saved = db.get(ScanResult, body["id"])
    assert saved is not None
    assert len(saved.input_preview) == 200
    assert saved.input_sha256 == expected_sha

    audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "scan.executed",
            AuditLog.entity_id == saved.id,
        )
    )
    assert audit is not None
    assert "content" not in audit.metadata_json
    assert "url" not in audit.metadata_json
    assert audit.metadata_json["risk_score"] == body["risk_score"]

    # History is user-scoped
    alice_hist = client.get("/api/scan/history", headers=alice_hdr)
    assert alice_hist.status_code == 200
    assert alice_hist.json()["total"] == 1

    bob_hist = client.get("/api/scan/history", headers=bob_hdr)
    assert bob_hist.status_code == 200
    assert bob_hist.json()["total"] == 0

    # Rate limit: 20 per hour per user -> 21st returns 429
    for _ in range(19):
        ok = client.post(
            "/api/scan",
            headers=alice_hdr,
            json={"url": "https://campus.example.test/schedule"},
        )
        assert ok.status_code == 200
    limited = client.post(
        "/api/scan",
        headers=alice_hdr,
        json={"url": "https://campus.example.test/schedule"},
    )
    assert limited.status_code == 429


def test_model_info_is_admin_only_and_reports_set_e_metadata(
    scan_ai_env: tuple,
) -> None:
    client, _db, _insts, users = scan_ai_env
    assert client.get("/api/scan/model-info", headers=_hdr(users["dit_student"])).status_code == 403

    res = client.get("/api/scan/model-info", headers=_hdr(users["dit_admin"]))
    assert res.status_code == 200, res.text
    info = res.json()
    assert info["data_source"] in ("real", "synthetic")
    assert info["feature_set"] == "E"
    assert "is_https" in info["removed_features"]
    assert info["removal_reason"]
    assert "urls" in info["metrics"]


def test_incident_ai_severity_upgrade_background_summary_reporter_redaction_and_reanalyze(
    scan_ai_env: tuple,
) -> None:
    client, db, insts, users = scan_ai_env
    student_hdr = _hdr(users["dit_student"])
    admin_hdr = _hdr(users["dit_admin"])
    su_admin_hdr = _hdr(users["su_admin"])

    # Strongly phishing URL + lure should score >= 70 (upgrade phishing-no-url or phishing+url >= 70)
    res = client.post(
        "/api/incidents",
        headers=student_hdr,
        data={
            "type": "phishing",
            "description": (
                "URGENT security alert! Your campus SSO password expires today. "
                "Verify account credentials immediately to prevent suspension: "
                "http://198.51.100.44/verify/login/paypal-campus.tk?session=free"
            ),
            "suspicious_url": "http://198.51.100.44/verify/login/paypal-campus.tk?session=free",
        },
    )
    assert res.status_code == 201, res.text
    created = res.json()
    inc_id = created["id"]
    assert created["severity"] in ("high", "critical")

    db.expire_all()
    saved = db.get(Incident, inc_id)
    assert saved is not None
    assert saved.ai_risk_score is not None and saved.ai_risk_score >= 70
    assert saved.ai_classification == "phishing"
    assert saved.ai_summary is not None and len(saved.ai_summary) >= 10
    assert saved.ai_signals

    # System-assigned severity_changed event exists
    sev_evt = db.scalar(
        select(IncidentEvent).where(
            IncidentEvent.incident_id == inc_id,
            IncidentEvent.event_type == IncidentEventType.SEVERITY_CHANGED,
        )
    )
    assert sev_evt is not None
    assert sev_evt.actor_id is None
    assert "system-assigned" in (sev_evt.to_value or "")

    # Critical alert notification fired for institution admin because final severity is high/critical
    admin_alert = db.scalar(
        select(Notification).where(
            Notification.institution_id == insts["dit"].id,
            Notification.user_id == users["dit_admin"].id,
            Notification.type == NotificationType.CRITICAL_ALERT,
        )
    )
    assert admin_alert is not None

    # Reporter view never exposes scores/signals/summary, only priority_notice
    rep_res = client.get(f"/api/incidents/{inc_id}", headers=student_hdr)
    assert rep_res.status_code == 200
    rep_body = rep_res.json()
    assert rep_body["priority_notice"] == "Our system flagged this report for priority review."
    for forbidden in (
        "ai_risk_score",
        "ai_classification",
        "ai_signals",
        "ai_summary",
        "ai_analysis",
        "score",
        "signals",
    ):
        assert forbidden not in rep_body

    # Admin view exposes structured ai_analysis with disclaimer
    adm_res = client.get(f"/api/admin/incidents/{inc_id}", headers=admin_hdr)
    assert adm_res.status_code == 200
    adm_body = adm_res.json()
    assert adm_body["ai_analysis"]["score"] == saved.ai_risk_score
    assert adm_body["ai_analysis"]["classification"] == "phishing"
    assert adm_body["ai_analysis"]["signals"]
    assert adm_body["ai_analysis"]["summary"] == saved.ai_summary
    assert adm_body["ai_analysis"]["model_version"] == saved.ai_model_version
    assert "advisory" in adm_body["ai_analysis"]["disclaimer"].lower()
    assert any(evt["actor_name"] == "system-assigned" for evt in adm_body["events"])

    # Reanalyze permissions & audit log
    assert client.post(f"/api/admin/incidents/{inc_id}/reanalyze", headers=student_hdr).status_code == 403
    assert client.post(f"/api/admin/incidents/{inc_id}/reanalyze", headers=su_admin_hdr).status_code == 404

    re_res = client.post(f"/api/admin/incidents/{inc_id}/reanalyze", headers=admin_hdr)
    assert re_res.status_code == 200, re_res.text
    re_body = re_res.json()
    assert any(evt["event_type"] == "ai_reanalyzed" for evt in re_body["events"])
    re_audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "incident.ai_reanalyzed",
            AuditLog.entity_id == inc_id,
        )
    )
    assert re_audit is not None


def test_incident_submission_is_fail_open_when_analysis_raises(
    scan_ai_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, db, _insts, users = scan_ai_env

    def _boom(*_args: object, **_kwargs: object) -> object:
        raise RuntimeError("Simulated analyzer outage")

    monkeypatch.setattr(incident_service, "analyze_content", _boom)

    res = client.post(
        "/api/incidents",
        headers=_hdr(users["dit_student"]),
        data={
            "type": "malware",
            "description": "Unexpected binary execution seen on department lab machine.",
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["severity"] == "high"  # Fallback to rule-based malware severity

    db.expire_all()
    saved = db.get(Incident, body["id"])
    assert saved is not None
    assert saved.ai_risk_score is None
    assert saved.ai_summary == incident_service.FALLBACK_AI_SUMMARY
    assert analysis_service.DISCLAIMER_TEXT  # sanity reference kept intact


def test_scan_api_and_incident_threat_harassment_severity_and_redaction(
    scan_ai_env: tuple,
) -> None:
    """Verify URL pasted in message box, threat category scoring, high/critical severity, and reporter redaction."""
    client, db, _insts, users = scan_ai_env
    student_hdr = _hdr(users["dit_student"])
    admin_hdr = _hdr(users["dit_admin"])

    google_url = (
        "https://www.google.com/search?q=paypal+hackathon&oq=paypal"
        "&gs_lcrp=EgZjaHJvbWUyBggAEEUYOTIHCAEQIRigATIHCAIQIRig&sourceid=chrome&ie=UTF-8"
    )
    g_res = client.post("/api/scan", headers=student_hdr, json={"content": google_url})
    assert g_res.status_code == 200, g_res.text
    g_body = g_res.json()
    assert g_body["input_type"] == "url"
    assert g_body["category"] == "none"
    assert g_body["risk_score"] < 35
    assert g_body["classification"] == "safe"

    money_res = client.post("/api/scan", headers=student_hdr, json={"content": "send me 500 usd"})
    assert money_res.status_code == 200, money_res.text
    assert money_res.json()["category"] == "scam_phishing"
    assert money_res.json()["risk_score"] >= 35

    threat_res = client.post("/api/scan", headers=student_hdr, json={"content": "i will kill you"})
    assert threat_res.status_code == 200, threat_res.text
    t_body = threat_res.json()
    assert t_body["category"] == "threat_harassment"
    assert t_body["classification"] == "threatening"
    assert t_body["threat_score"] >= 65
    assert t_body["threat_model_version"] == "rules-only"

    # Submit direct threat incident -> HIGH severity + priority notice (reporter sees NO scores/category/signals)
    inc_threat = client.post(
        "/api/incidents",
        headers=student_hdr,
        data={"type": "other", "description": "Sender texted me directly: i will kill you outside hostel."},
    )
    assert inc_threat.status_code == 201, inc_threat.text
    t_inc_id = inc_threat.json()["id"]
    assert inc_threat.json()["severity"] == "high"

    rep_view = client.get(f"/api/incidents/{t_inc_id}", headers=student_hdr).json()
    assert rep_view["priority_notice"] == "Our system flagged this report for priority review."
    for hidden in ("category", "threat_score", "ai_risk_score", "ai_classification", "ai_signals", "signals"):
        assert hidden not in rep_view

    adm_view = client.get(f"/api/admin/incidents/{t_inc_id}", headers=admin_hdr).json()
    assert adm_view["category"] == "threat_harassment"
    assert adm_view["threat_score"] >= 65
    assert adm_view["ai_classification"] == "threatening"

    # Weapon + named campus group/place threat -> CRITICAL severity
    inc_weapon = client.post(
        "/api/incidents",
        headers=student_hdr,
        data={"type": "other", "description": "Threat message received: I am bringing a gun to shoot everyone in the auditorium."},
    )
    assert inc_weapon.status_code == 201, inc_weapon.text
    assert inc_weapon.json()["severity"] == "critical"

