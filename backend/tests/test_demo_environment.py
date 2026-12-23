"""Comprehensive security, isolation, lifecycle, and E2E regression tests for Demo Mode."""

from __future__ import annotations

from collections.abc import Generator
from datetime import timedelta
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateTable
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.config import Settings, settings
from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import hash_password
from app.main import create_app
from app.models import (
    AccountStatus,
    AuditLog,
    DemoWorkspace,
    Department,
    Incident,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    ScanResult,
    User,
    UserRole,
)
from app.services import demo_service
from app.services.common import utc_now
from app.services.email_service import get_email_service

TEST_REAL_PASS = "RealInstitutionPass1"


class _SpyEmailService:
    def __init__(self) -> None:
        self.sent_verification: list[str] = []
        self.sent_status: list[str] = []

    def send_verification_email(self, recipient_email: str, raw_token: str) -> None:
        self.sent_verification.append(recipient_email)

    def send_account_status_email(
        self,
        recipient_email: str,
        *,
        full_name: str,
        approved: bool,
        reason: str | None = None,
    ) -> None:
        self.sent_status.append(recipient_email)


@pytest.fixture()
def demo_env(
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[
    tuple[
        object,
        Session,
        dict[str, Institution],
        dict[str, Department],
        dict[str, User],
        _SpyEmailService,
    ],
    None,
    None,
]:
    rate_limiter.reset()
    login_attempt_limiter.reset()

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
        is_demo=False,
    )
    db.add(dit)
    db.flush()

    dit_cse = Department(institution_id=dit.id, name="Computer Science")
    db.add(dit_cse)
    db.flush()

    pw_hash = hash_password(TEST_REAL_PASS)
    real_student = User(
        institution_id=dit.id,
        department_id=dit_cse.id,
        role=UserRole.STUDENT,
        status=AccountStatus.ACTIVE,
        is_demo=False,
        full_name="Real Student",
        email="real.student@demo-it.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    real_admin = User(
        institution_id=dit.id,
        department_id=dit_cse.id,
        role=UserRole.ADMIN,
        status=AccountStatus.ACTIVE,
        is_demo=False,
        full_name="Real Admin",
        email="real.admin@demo-it.edu",
        password_hash=pw_hash,
        email_verified=True,
    )
    real_super = User(
        institution_id=None,
        department_id=None,
        role=UserRole.SUPER_ADMIN,
        status=AccountStatus.ACTIVE,
        is_demo=False,
        full_name="Real Super Admin",
        email="superadmin@cyberplatform.local",
        password_hash=pw_hash,
        email_verified=True,
    )
    db.add_all([real_student, real_admin, real_super])
    db.flush()

    real_incident = Incident(
        institution_id=dit.id,
        reference="INC-2026-9001",
        reporter_id=real_student.id,
        department_id=dit_cse.id,
        type=IncidentType.PHISHING,
        description="Real institutional incident strictly outside any demo workspace.",
        severity=IncidentSeverity.HIGH,
        status=IncidentStatus.NEW,
    )
    db.add(real_incident)
    db.commit()

    spy_email = _SpyEmailService()

    # Enable demo mode inside this isolated fixture (default setting remains False in Settings()).
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    monkeypatch.setattr(settings, "COOKIE_SECURE", False)
    monkeypatch.setattr(settings, "DEMO_SESSION_TTL_MINUTES", 120)
    monkeypatch.setattr(settings, "DEMO_MAX_ACTIVE_WORKSPACES", 50)
    monkeypatch.setattr(settings, "DEMO_START_RATE_LIMIT", 30)
    monkeypatch.setattr(settings, "DEMO_START_RATE_WINDOW_SECONDS", 3600)
    monkeypatch.setattr(settings, "DEMO_ALLOW_EXTERNAL_LLM", False)
    monkeypatch.setattr(settings, "DEMO_ALLOW_ATTACHMENTS", False)

    app_instance = create_app(settings)

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app_instance.dependency_overrides[get_db] = _override_db
    app_instance.dependency_overrides[get_email_service] = lambda: spy_email

    try:
        yield (
            app_instance,
            db,
            {"dit": dit},
            {"dit_cse": dit_cse},
            {"student": real_student, "admin": real_admin, "super": real_super},
            spy_email,
        )
    finally:
        app_instance.dependency_overrides.clear()
        db.close()
        engine.dispose()
        rate_limiter.reset()
        login_attempt_limiter.reset()


def test_demo_disabled_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Default config disables demo mode, configures bounded 30/hr rate limit, and blocks disabled /start."""
    monkeypatch.delenv("DEMO_MODE_ENABLED", raising=False)
    monkeypatch.delenv("DEMO_START_RATE_LIMIT", raising=False)
    monkeypatch.delenv("DEMO_START_RATE_WINDOW_SECONDS", raising=False)
    monkeypatch.delenv("DEMO_MAX_ACTIVE_WORKSPACES", raising=False)

    fresh_settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert fresh_settings.DEMO_MODE_ENABLED is False
    assert fresh_settings.DEMO_START_RATE_LIMIT == 30
    assert fresh_settings.DEMO_START_RATE_WINDOW_SECONDS == 3600
    assert fresh_settings.DEMO_MAX_ACTIVE_WORKSPACES == 50

    with pytest.raises(ValidationError):
        Settings(_env_file=None, DEMO_START_RATE_LIMIT=0)  # type: ignore[call-arg]
    with pytest.raises(ValidationError):
        Settings(_env_file=None, DEMO_MAX_ACTIVE_WORKSPACES=0)  # type: ignore[call-arg]

    old_val = settings.DEMO_MODE_ENABLED
    settings.DEMO_MODE_ENABLED = False
    try:
        app_instance = create_app(settings)
        with TestClient(app_instance) as client:
            cfg = client.get("/api/demo/config")
            assert cfg.status_code == 200
            assert cfg.json()["enabled"] is False

            res = client.post("/api/demo/start", json={"role": "student"})
            assert res.status_code == 403
    finally:
        settings.DEMO_MODE_ENABLED = old_val


def test_student_faculty_admin_initialization_and_superadmin_rejection(
    demo_env: tuple,
) -> None:
    """Student, Faculty, and Admin initialize clean synthetic workspaces; Super Admin is rejected."""
    app_instance, _db, _insts, _depts, _users, _spy = demo_env

    with TestClient(app_instance) as c_student:
        res_s = c_student.post("/api/demo/start", json={"role": "student"})
        assert res_s.status_code == 200
        body_s = res_s.json()
        assert body_s["user"]["role"] == "student"
        assert body_s["user"]["is_demo"] is True
        assert body_s["workspace"]["institution_name"] == "CampusGuard Demo University"
        assert body_s["workspace"]["current_role"] == "student"
        assert "demo_session" in c_student.cookies
        assert (
            c_student.get(
                "/api/incidents/mine",
                headers={"Authorization": f"Bearer {body_s['access_token']}"},
            ).status_code
            == 200
        )

    with TestClient(app_instance) as c_faculty:
        res_f = c_faculty.post("/api/demo/start", json={"role": "faculty"})
        assert res_f.status_code == 200
        body_f = res_f.json()
        assert body_f["user"]["role"] == "faculty"
        fac_sum = c_faculty.get(
            "/api/faculty/department-summary",
            headers={"Authorization": f"Bearer {body_f['access_token']}"},
        )
        assert fac_sum.status_code == 200

    with TestClient(app_instance) as c_admin:
        res_a = c_admin.post("/api/demo/start", json={"role": "admin"})
        assert res_a.status_code == 200
        body_a = res_a.json()
        assert body_a["user"]["role"] == "admin"
        headers_a = {"Authorization": f"Bearer {body_a['access_token']}"}
        assert c_admin.get("/api/admin/dashboard/summary", headers=headers_a).status_code == 200
        inc_list = c_admin.get("/api/admin/incidents", headers=headers_a)
        assert inc_list.status_code == 200
        assert 12 <= inc_list.json()["total"] <= 20
        anom_list = c_admin.get("/api/admin/security/login-anomalies", headers=headers_a)
        assert anom_list.status_code == 200
        assert anom_list.json()["total"] >= 3

        depts_res = c_admin.get("/api/demo/departments", headers=headers_a)
        assert depts_res.status_code == 200
        assert len(depts_res.json()) == 5

    with TestClient(app_instance) as c_super:
        res_sa = c_super.post("/api/demo/start", json={"role": "super_admin"})
        assert res_sa.status_code == 403


def test_independent_judge_and_real_institution_isolation(
    demo_env: tuple,
) -> None:
    """Two independent judges receive distinct institutions and cannot cross-access or see real DIT data."""
    app_instance, db, insts, _depts, real_users, _spy = demo_env
    real_inc = db.scalar(
        select(Incident).where(Incident.institution_id == insts["dit"].id)
    )
    assert real_inc is not None

    with TestClient(app_instance) as j1, TestClient(app_instance) as j2:
        s1 = j1.post("/api/demo/start", json={"role": "student"}).json()
        s2 = j2.post("/api/demo/start", json={"role": "admin"}).json()

        assert s1["workspace"]["institution_id"] != s2["workspace"]["institution_id"]
        assert s1["workspace"]["institution_id"] != insts["dit"].id

        # Judge 1 creates an incident
        create_res = j1.post(
            "/api/incidents",
            headers={"Authorization": f"Bearer {s1['access_token']}"},
            data={
                "type": "phishing",
                "description": "Judge 1 isolated incident message regarding suspicious scholarship fee.",
            },
        )
        assert create_res.status_code == 201
        j1_inc_id = create_res.json()["id"]

        # Judge 2 Admin cannot read Judge 1 incident or real DIT incident -> 404
        j2_headers = {"Authorization": f"Bearer {s2['access_token']}"}
        assert j2.get(f"/api/admin/incidents/{j1_inc_id}", headers=j2_headers).status_code == 404
        assert j2.get(f"/api/admin/incidents/{real_inc.id}", headers=j2_headers).status_code == 404

        # Real DIT Admin cannot read Judge 1 incident -> 404
        login_real = j1.post(
            "/api/auth/login",
            json={"email": real_users["admin"].email, "password": TEST_REAL_PASS},
        )
        assert login_real.status_code == 200
        real_admin_tok = login_real.json()["access_token"]
        assert (
            j1.get(
                f"/api/admin/incidents/{j1_inc_id}",
                headers={"Authorization": f"Bearer {real_admin_tok}"},
            ).status_code
            == 404
        )


def test_demo_role_switch_and_stale_session_invalidation_and_e2e_workflow(
    demo_env: tuple,
) -> None:
    """Full 17-step judge workflow plus immediate invalidation of prior role JWT and refresh token."""
    app_instance, db, _insts, _depts, _users, _spy = demo_env

    with TestClient(app_instance) as client:
        # 1. Start as Student
        start_res = client.post("/api/demo/start", json={"role": "student"})
        assert start_res.status_code == 200
        student_token = start_res.json()["access_token"]
        ws_id = start_res.json()["workspace"]["workspace_id"]
        student_headers = {"Authorization": f"Bearer {student_token}"}

        # 2. Run actual scan engine on safe synthetic payload
        scan_res = client.post(
            "/api/scan",
            headers=student_headers,
            json={
                "content": "URGENT tuition fee deposit required at sso-verify-fee.example.test immediately!",
                "url": "https://sso-verify-fee.example.test/pay",
            },
        )
        assert scan_res.status_code == 200
        scan_body = scan_res.json()
        assert scan_body["risk_score"] >= 50
        assert "demo" not in scan_body["model_version"].lower()  # Real ML/rules model version

        # 3. Submit incident as Student
        inc_res = client.post(
            "/api/incidents",
            headers=student_headers,
            data={
                "type": "phishing",
                "description": "Judge live test report: Urgent campus tuition portal phishing alert.",
                "suspicious_url": "https://sso-verify-fee.example.test/pay",
            },
        )
        assert inc_res.status_code == 201
        inc_id = inc_res.json()["id"]
        inc_ref = inc_res.json()["reference"]

        # 4. Switch to Administrator (save previous student JWT to test stale invalidation)
        switch_admin = client.post(
            "/api/demo/switch-role",
            headers=student_headers,
            json={"role": "admin"},
        )
        assert switch_admin.status_code == 200
        admin_token = switch_admin.json()["access_token"]
        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        assert switch_admin.json()["user"]["role"] == "admin"

        # Old Student JWT must be invalidated IMMEDIATELY!
        stale_student_call = client.get("/api/incidents/mine", headers=student_headers)
        assert stale_student_call.status_code == 401

        # Super Admin switch must be rejected
        assert (
            client.post(
                "/api/demo/switch-role",
                headers=admin_headers,
                json={"role": "super_admin"},
            ).status_code
            == 403
        )

        # 5. Admin finds incident, opens detail, adds note, updates status, checks audit logs
        queue = client.get(
            f"/api/admin/incidents?search={inc_ref}",
            headers=admin_headers,
        )
        assert queue.status_code == 200
        assert any(row["id"] == inc_id for row in queue.json()["items"])

        detail = client.get(f"/api/admin/incidents/{inc_id}", headers=admin_headers)
        assert detail.status_code == 200

        note_res = client.post(
            f"/api/admin/incidents/{inc_id}/notes",
            headers=admin_headers,
            json={
                "body": "Verified external tuition portal mismatch; notified student reporter.",
                "visibility": "reporter_visible",
            },
        )
        assert note_res.status_code == 201

        s1 = client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=admin_headers,
            json={"status": "under_review"},
        )
        assert s1.status_code == 200
        s2 = client.post(
            f"/api/admin/incidents/{inc_id}/status",
            headers=admin_headers,
            json={"status": "investigating"},
        )
        assert s2.status_code == 200

        audit_res = client.get("/api/admin/audit-logs?limit=50", headers=admin_headers)
        assert audit_res.status_code == 200
        actions = [item["action"] for item in audit_res.json()["items"]]
        assert "demo.role_switched" in actions
        assert "incident.status_changed" in actions

        # 6. Switch back to Student
        switch_back = client.post(
            "/api/demo/switch-role",
            headers=admin_headers,
            json={"role": "student"},
        )
        assert switch_back.status_code == 200
        new_student_headers = {
            "Authorization": f"Bearer {switch_back.json()['access_token']}"
        }

        # Old Admin JWT MUST now fail immediately with 401!
        assert client.get("/api/admin/incidents", headers=admin_headers).status_code == 401

        # 7. Student sees updated status + reporter-visible note + notification
        rep_detail = client.get(f"/api/incidents/{inc_id}", headers=new_student_headers)
        assert rep_detail.status_code == 200
        assert rep_detail.json()["status"] == "investigating"
        assert len(rep_detail.json()["notes"]) == 1

        notifs = client.get("/api/notifications", headers=new_student_headers)
        assert notifs.status_code == 200
        assert any(inc_ref in (n["title"] + " " + n["body"]) for n in notifs.json()["items"])

        # Confirm workspace row integrity
        ws = db.get(DemoWorkspace, ws_id)
        assert ws is not None and ws.session_version == 3


def test_demo_admin_restrictions_and_no_uploads_or_emails_or_llm(
    demo_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Demo Admin cannot alter accounts/invitations/institutions, upload files, send email, or call LLM."""
    app_instance, _db, _insts, _depts, real_users, spy_email = demo_env

    # Trap external LLM call if explainer accidentally tries calling GeminiHttpClient
    from app.ai import explainer

    llm_calls: list[str] = []
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-active-test-key-should-not-fire")

    def _boom_client(*args: object, **kwargs: object) -> object:
        llm_calls.append("called")
        raise AssertionError("External Gemini API must not be invoked in demo mode by default.")

    monkeypatch.setattr(explainer, "GeminiHttpClient", _boom_client)

    with TestClient(app_instance) as client:
        s_res = client.post("/api/demo/start", json={"role": "student"}).json()
        s_headers = {"Authorization": f"Bearer {s_res['access_token']}"}

        # Scan triggers explainer safely WITHOUT calling external LLM
        scan_res = client.post(
            "/api/scan",
            headers=s_headers,
            json={"content": "Verify campus fee deposit urgent transfer now"},
        )
        assert scan_res.status_code == 200
        assert llm_calls == []

        # Attachment upload must be rejected (403) in public demo
        upload_res = client.post(
            "/api/incidents",
            headers=s_headers,
            data={
                "type": "phishing",
                "description": "Attempting to attach a file inside demo environment.",
            },
            files={"files": ("proof.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        )
        assert upload_res.status_code == 403

        # Switch to Admin & check governance restrictions
        a_res = client.post(
            "/api/demo/switch-role",
            headers=s_headers,
            json={"role": "admin"},
        ).json()
        a_headers = {"Authorization": f"Bearer {a_res['access_token']}"}

        assert client.get("/api/admin/users/pending", headers=a_headers).status_code == 403
        assert (
            client.post(
                f"/api/admin/users/{real_users['student'].id}/approve",
                headers=a_headers,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/admin/users/{real_users['student'].id}/suspend",
                headers=a_headers,
            ).status_code
            == 403
        )
        assert client.get("/api/admin/invitations", headers=a_headers).status_code == 403
        assert (
            client.get("/api/superadmin/institutions", headers=a_headers).status_code
            == 403
        )
        assert (
            client.post(
                "/api/auth/change-password",
                headers=a_headers,
                json={
                    "current_password": "ignored",
                    "new_password": "AnotherPassword123",
                    "confirm_new_password": "AnotherPassword123",
                },
            ).status_code
            == 403
        )

        # Ensure zero outbound/console emails fired across entire demo flow
        assert spy_email.sent_verification == []
        assert spy_email.sent_status == []


def test_demo_reset_isolation_and_exit_and_expiration(demo_env: tuple) -> None:
    """Reset clears only the caller's workspace; exit and expiry immediately lock out old tokens."""
    app_instance, db, _insts, _depts, _users, _spy = demo_env

    with TestClient(app_instance) as c1, TestClient(app_instance) as c2:
        s1 = c1.post("/api/demo/start", json={"role": "student"}).json()
        s2 = c2.post("/api/demo/start", json={"role": "student"}).json()

        # Both judges create custom incidents
        r1 = c1.post(
            "/api/incidents",
            headers={"Authorization": f"Bearer {s1['access_token']}"},
            data={"type": "other", "description": "Judge 1 transient incident before reset."},
        )
        r2 = c2.post(
            "/api/incidents",
            headers={"Authorization": f"Bearer {s2['access_token']}"},
            data={"type": "other", "description": "Judge 2 incident must survive Judge 1 reset."},
        )
        assert r1.status_code == 201 and r2.status_code == 201
        j1_inc_id = r1.json()["id"]
        j2_inc_id = r2.json()["id"]

        # Reset without confirm=true fails validation
        assert (
            c1.post(
                "/api/demo/reset",
                headers={"Authorization": f"Bearer {s1['access_token']}"},
                json={"confirm": False},
            ).status_code
            == 422
        )

        # Valid reset restores Judge 1 cleanly without touching Judge 2
        reset_res = c1.post(
            "/api/demo/reset",
            headers={"Authorization": f"Bearer {s1['access_token']}"},
            json={"confirm": True},
        )
        assert reset_res.status_code == 200
        new_j1_headers = {"Authorization": f"Bearer {reset_res.json()['access_token']}"}
        assert c1.get(f"/api/incidents/{j1_inc_id}", headers=new_j1_headers).status_code == 404
        assert (
            c2.get(
                f"/api/incidents/{j2_inc_id}",
                headers={"Authorization": f"Bearer {s2['access_token']}"},
            ).status_code
            == 200
        )

        # Session expiration test on Judge 2
        ws2 = db.get(DemoWorkspace, s2["workspace"]["workspace_id"])
        assert ws2 is not None
        ws2.expires_at = utc_now() - timedelta(minutes=5)
        db.commit()

        assert (
            c2.get(
                "/api/incidents/mine",
                headers={"Authorization": f"Bearer {s2['access_token']}"},
            ).status_code
            == 401
        )
        assert c2.post("/api/auth/refresh").status_code == 401

        # Exit demo test on Judge 1
        exit_res = c1.post("/api/demo/exit", headers=new_j1_headers)
        assert exit_res.status_code == 200
        assert c1.get("/api/incidents/mine", headers=new_j1_headers).status_code == 401
        assert c1.post("/api/auth/refresh").status_code == 401


def test_expired_workspace_cleanup_preserves_real_institutions(demo_env: tuple) -> None:
    """Bounded topological cleanup purges expired/exited demo workspaces while leaving DIT intact."""
    app_instance, db, insts, _depts, _users, _spy = demo_env

    with TestClient(app_instance) as client:
        s = client.post("/api/demo/start", json={"role": "student"}).json()
        demo_inst_id = s["workspace"]["institution_id"]
        ws_id = s["workspace"]["workspace_id"]

    ws = db.get(DemoWorkspace, ws_id)
    assert ws is not None
    ws.expires_at = utc_now() - timedelta(minutes=1)
    db.commit()

    purged = demo_service.cleanup_expired_demo_workspaces(db, limit=10)
    assert purged == 1
    assert db.get(Institution, demo_inst_id) is None
    assert db.get(DemoWorkspace, ws_id) is None
    assert db.scalar(select(User).where(User.institution_id == demo_inst_id)) is None

    # Real DIT institution, users, and incidents must be completely untouched
    assert db.get(Institution, insts["dit"].id) is not None
    assert db.scalar(select(Incident).where(Incident.institution_id == insts["dit"].id)) is not None


def test_demo_excluded_from_registration_and_login_and_real_auth_unaffected(
    demo_env: tuple,
) -> None:
    """Demo institutions/accounts stay excluded from public directory, signup, and password login."""
    app_instance, db, insts, _depts, real_users, _spy = demo_env

    with TestClient(app_instance) as client:
        s = client.post("/api/demo/start", json={"role": "student"}).json()
        demo_inst_id = s["workspace"]["institution_id"]
        demo_email = s["user"]["email"]

        # Public institution list & departments exclude demo institution
        dir_res = client.get("/api/institutions")
        assert dir_res.status_code == 200
        ids = [item["id"] for item in dir_res.json()]
        assert insts["dit"].id in ids
        assert demo_inst_id not in ids

        assert client.get(f"/api/institutions/{demo_inst_id}/departments").status_code == 404

        # Readiness count excludes demo workspaces
        ready = client.get("/api/ready").json()
        assert ready["active_institutions"] == 1

        # Registration against demo institution fails cleanly
        reg_demo = client.post(
            "/api/auth/register/student",
            json={
                "full_name": "Unauthorized Attacker",
                "email": f"attacker@demo-campus.example.test",
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "institution_id": demo_inst_id,
                "department_id": client.get(
                    "/api/demo/departments",
                    headers={"Authorization": f"Bearer {s['access_token']}"},
                ).json()[0]["id"],
                "enrollment_number": "BAD-001",
                "course": "B.Tech",
                "current_year": "1",
                "semester": "1",
                "terms_accepted": True,
            },
        )
        assert reg_demo.status_code == 400

        # Password login against demo identity fails generically even with any string
        demo_login = client.post(
            "/api/auth/login",
            json={"email": demo_email, "password": TEST_REAL_PASS},
        )
        assert demo_login.status_code == 401
        assert demo_login.json()["detail"] == "Invalid email or password."

    # Real user authentication & refresh work cleanly even while demo mode is enabled
    with TestClient(app_instance) as real_client:
        login_res = real_client.post(
            "/api/auth/login",
            json={"email": real_users["student"].email, "password": TEST_REAL_PASS},
        )
        assert login_res.status_code == 200
        assert login_res.json()["user"]["is_demo"] is False
        ref_res = real_client.post("/api/auth/refresh")
        assert ref_res.status_code == 200
        assert ref_res.json()["user"]["email"] == real_users["student"].email


def test_demo_rate_limit_concurrency_and_capacity_quota(
    demo_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rate limiter, double-click idempotency, cookie workspace reuse, and global quota work cleanly."""
    app_instance, _db, _insts, _depts, _users, _spy = demo_env
    monkeypatch.setattr(settings, "DEMO_START_RATE_LIMIT", 4)
    monkeypatch.setattr(settings, "DEMO_MAX_ACTIVE_WORKSPACES", 2)

    # Same-cookie reuse does not consume duplicate workspace quota (rate hit #1)
    with TestClient(app_instance) as client_reused:
        first = client_reused.post("/api/demo/start", json={"role": "student"})
        assert first.status_code == 200
        ws_id_1 = first.json()["workspace"]["workspace_id"]
        second = client_reused.post("/api/demo/start", json={"role": "admin"})
        assert second.status_code == 200
        assert second.json()["workspace"]["workspace_id"] == ws_id_1

    # Duplicate idempotency key in double-click window without cookie returns 409 (rate hit #2)
    with TestClient(app_instance) as c_idem1, TestClient(app_instance) as c_idem2:
        k = "double-click-guard-test-1"
        r_a = c_idem1.post("/api/demo/start", json={"role": "student", "idempotency_key": k})
        assert r_a.status_code == 200
        r_b = c_idem2.post("/api/demo/start", json={"role": "student", "idempotency_key": k})
        assert r_b.status_code == 409

    # Distinct judge hitting global DEMO_MAX_ACTIVE_WORKSPACES=2 receives 503 (rate hit #3)
    with TestClient(app_instance) as c_cap:
        cap_res = c_cap.post("/api/demo/start", json={"role": "faculty"})
        assert cap_res.status_code == 503

    # 4th new request succeeds cleanly; 5th exceeds DEMO_START_RATE_LIMIT=4 -> 429 with helpful error
    monkeypatch.setattr(settings, "DEMO_MAX_ACTIVE_WORKSPACES", 50)
    with TestClient(app_instance) as c_rl1, TestClient(app_instance) as c_rl2:
        assert c_rl1.post("/api/demo/start", json={"role": "student"}).status_code == 200
        blocked = c_rl2.post("/api/demo/start", json={"role": "student"})
        assert blocked.status_code == 429
        assert "4 new workspaces per hour" in blocked.json()["detail"]


def test_demo_trusted_proxy_client_ip_isolation(
    demo_env: tuple,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Only trusted reverse proxy hops resolve X-Forwarded-For for demo rate limits & audit logs."""
    app_instance, db, _insts, _depts, _users, _spy = demo_env
    monkeypatch.setattr(settings, "DEMO_START_RATE_LIMIT", 2)

    proxied_app = ProxyHeadersMiddleware(app_instance, trusted_hosts=["127.0.0.1"])
    trusted_client = TestClient(proxied_app, client=("127.0.0.1", 51001))
    untrusted_client = TestClient(proxied_app, client=("198.51.100.77", 51002))

    # Judge A behind trusted 127.0.0.1 uses 198.51.100.10 -> hits limit of 2 on 3rd start
    assert (
        trusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "198.51.100.10"},
        ).status_code
        == 200
    )
    trusted_client.cookies.clear()
    assert (
        trusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "198.51.100.10"},
        ).status_code
        == 200
    )
    trusted_client.cookies.clear()
    assert (
        trusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "198.51.100.10"},
        ).status_code
        == 429
    )

    # Judge B behind trusted 127.0.0.1 with 203.0.113.20 is NOT impacted by Judge A's limit
    assert (
        trusted_client.post(
            "/api/demo/start",
            json={"role": "admin"},
            headers={"X-Forwarded-For": "203.0.113.20"},
        ).status_code
        == 200
    )

    # Untrusted direct client spoofing X-Forwarded-For still gets tracked by real peer IP 198.51.100.77
    assert (
        untrusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "10.9.8.7"},
        ).status_code
        == 200
    )
    untrusted_client.cookies.clear()
    assert (
        untrusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "10.9.8.8"},
        ).status_code
        == 200
    )
    untrusted_client.cookies.clear()
    assert (
        untrusted_client.post(
            "/api/demo/start",
            json={"role": "student"},
            headers={"X-Forwarded-For": "10.9.8.9"},
        ).status_code
        == 429
    )

    recorded_ips = set(
        db.scalars(select(AuditLog.ip_address).where(AuditLog.action == "demo.session_started")).all()
    )
    assert "198.51.100.10" in recorded_ips
    assert "203.0.113.20" in recorded_ips
    assert "198.51.100.77" in recorded_ips
    assert "10.9.8.7" not in recorded_ips
    assert "127.0.0.1" not in recorded_ips


def test_demo_alembic_migration_and_postgresql_ddl() -> None:
    """Verify Alembic upgrade/downgrade cycle on temp SQLite DB and PostgreSQL DDL compilation."""
    pg_dialect = postgresql.dialect()
    for table in Base.metadata.sorted_tables:
        ddl_sql = str(CreateTable(table).compile(dialect=pg_dialect))
        assert table.name in ddl_sql

    backend_dir = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_db = Path(tmpdir) / "migration_verify.db"
        env = dict(os.environ)
        env["DATABASE_URL"] = f"sqlite:///{tmp_db.as_posix()}"

        for args in (
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            [sys.executable, "-m", "alembic", "downgrade", "a95b555c370e"],
            [sys.executable, "-m", "alembic", "upgrade", "head"],
        ):
            proc = subprocess.run(
                args,
                cwd=str(backend_dir),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            assert proc.returncode == 0, proc.stderr or proc.stdout
