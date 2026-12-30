"""Phase 14D regression tests for backend SQL consolidation, caching,
PostgreSQL pool safety, storage HTTP client reuse, and non-blocking incident intake.
"""

from __future__ import annotations

import asyncio
from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import time

from fastapi import BackgroundTasks
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, engine as app_engine, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import hash_password
from app.main import app
from app.models import (
    AccountStatus,
    Department,
    Incident,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    Investigation,
    InvestigationPriority,
    InvestigationReviewStatus,
    InvestigationSourceType,
    LoginHistory,
    RecommendationStatus,
    ResponseRecommendation,
    User,
    UserRole,
)
from app.schemas.auth import LoginRequest
from app.services import analytics_service, auth_service, dashboard_service, prediction_service
from app.services.storage_service import SupabasePrivateStorage


@pytest.fixture()
def perf_env() -> Generator[
    tuple[TestClient, Session, list[str], Institution, Department, User, User],
    None,
    None,
]:
    test_engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    sql_log: list[str] = []

    @event.listens_for(test_engine, "before_cursor_execute")
    def _record_sql(_conn, _cursor, statement, _params, _ctx, _many) -> None:
        sql_log.append(statement.strip())

    @event.listens_for(test_engine, "connect")
    def _fk_on(dbapi_conn, _record) -> None:
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=test_engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    db = TestingSession()

    inst = Institution(
        name="Phase 14D Benchmark Campus",
        code="P14D",
        email_domain="p14d.edu",
        is_active=True,
    )
    db.add(inst)
    db.flush()
    dept = Department(institution_id=inst.id, name="Computer Science")
    try:
        db.add(dept)
        db.flush()

        pw = hash_password("Phase14dPass1!")
        admin = User(
            institution_id=inst.id,
            department_id=dept.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Perf Admin",
            email="admin@p14d.edu",
            password_hash=pw,
            email_verified=True,
        )
        student = User(
            institution_id=inst.id,
            department_id=dept.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Perf Student",
            email="student@p14d.edu",
            password_hash=pw,
            email_verified=True,
        )
        db.add_all([admin, student])
        db.flush()

        now = datetime.now(timezone.utc)
        for idx in range(6):
            is_resolved = idx >= 4
            db.add(
                Incident(
                    institution_id=inst.id,
                    department_id=dept.id,
                    reporter_id=student.id,
                    reference=f"INC-2026-{idx + 1:04d}",
                    type=IncidentType.PHISHING if idx % 2 == 0 else IncidentType.MALWARE,
                    severity=IncidentSeverity.HIGH if idx < 2 else IncidentSeverity.LOW,
                    status=IncidentStatus.RESOLVED if is_resolved else IncidentStatus.NEW,
                    description=f"Synthetic telemetry item #{idx + 1} for query consolidation check.",
                    created_at=now - timedelta(days=idx + 1),
                    resolved_at=(now - timedelta(days=1)) if is_resolved else None,
                )
            )
        db.flush()

        inv = Investigation(
            institution_id=inst.id,
            reference="INV-2026-0001",
            title="Consolidated Summary Investigation",
            source_type=InvestigationSourceType.INCIDENT,
            source_incident_ids=[],
            created_by=admin.id,
            priority=InvestigationPriority.HIGH,
            priority_score=78,
            why_this_priority="Multiple overlapping phishing reports.",
            review_status=InvestigationReviewStatus.ACTIVE,
            evidence_fingerprint="fp-p14d-0001",
            threat_classification="phishing",
            executive_summary="Investigating phishing escalation.",
            ml_risk_scores={},
            shared_indicators=[],
            related_incident_refs=[],
            affected_departments=["Computer Science"],
            potential_impact="Credential phishing.",
            false_positive_explanations=[],
            uncertainty_limitations="Initial report triage only.",
            analysis_method="local_deterministic",
            model_version="m5-test-v1",
        )
        db.add(inv)
        db.flush()
        db.add(
            ResponseRecommendation(
                institution_id=inst.id,
                investigation_id=inv.id,
                investigation_version=1,
                reference="REC-2026-0001",
                catalog_key="WARN_CAMPUS",
                title="Issue awareness notice",
                explanation="Recent phishing surge observed across reports.",
                supporting_evidence_refs=[],
                suggested_priority=InvestigationPriority.HIGH,
                expected_benefit="Awareness lift.",
                limitations="Advisory only.",
                approval_status=RecommendationStatus.PENDING,
            )
        )
        db.commit()

        def _override_db() -> Generator[Session, None, None]:
            try:
                yield db
            finally:
                pass

        analytics_service.clear_all_analytics_cache()
        app.dependency_overrides[get_db] = _override_db
        rate_limiter.reset()
        login_attempt_limiter.reset()

        with TestClient(app) as client:
            yield client, db, sql_log, inst, dept, admin, student
    finally:
        analytics_service.clear_all_analytics_cache()
        app.dependency_overrides.clear()
        rate_limiter.reset()
        login_attempt_limiter.reset()
        db.close()
        Base.metadata.drop_all(bind=test_engine)
        test_engine.dispose()


def test_dashboard_summary_consolidated_query_count_and_parity(perf_env: tuple) -> None:
    _client, db, sql_log, inst, _dept, _admin, _student = perf_env
    sql_log.clear()

    summary = dashboard_service.get_dashboard_summary(db, institution_id=inst.id)
    assert len(sql_log) <= 4, f"Expected consolidated dashboard queries <= 4, got {len(sql_log)}"
    assert summary.total_incidents == 6
    assert summary.open_incidents == 4
    assert summary.high_critical_open == 2
    assert summary.resolved_last_7_days == 2
    assert summary.avg_resolution_hours is not None and summary.avg_resolution_hours > 0
    assert summary.by_status["new"] == 4
    assert summary.by_status["resolved"] == 2
    assert summary.by_severity["high"] == 2
    assert summary.by_severity["low"] == 4
    assert summary.active_investigations == 1
    assert summary.high_priority_investigations == 1
    assert summary.pending_recommendations == 1


def test_predictions_overview_ttl_cache_and_invalidation(perf_env: tuple) -> None:
    _client, db, sql_log, inst, _dept, admin, _student = perf_env
    analytics_service.clear_all_analytics_cache()

    sql_log.clear()
    first = prediction_service.get_admin_predictions_overview(
        db, actor=admin, institution_id=inst.id
    )
    first_queries = len(sql_log)
    assert first_queries >= 1

    sql_log.clear()
    second = prediction_service.get_admin_predictions_overview(
        db, actor=admin, institution_id=inst.id
    )
    assert len(sql_log) == 0
    assert first.generated_at == second.generated_at

    # Invalidation evicts predictions cache alongside analytics cache.
    analytics_service.invalidate_institution_analytics_cache(inst.id)
    sql_log.clear()
    third = prediction_service.get_admin_predictions_overview(
        db, actor=admin, institution_id=inst.id
    )
    assert len(sql_log) >= 1
    assert third.generated_at >= first.generated_at


def test_login_avoids_post_commit_refresh_and_schedules_bg_on_main_engine(
    perf_env: tuple, monkeypatch: pytest.MonkeyPatch
) -> None:
    _client, db, sql_log, _inst, _dept, admin, _student = perf_env
    # Add 120 prior successes to verify prior_successes LIMIT 100 bounding.
    now = datetime.now(timezone.utc)
    for idx in range(120):
        db.add(
            LoginHistory(
                user_id=admin.id,
                email_attempted=admin.email,
                success=True,
                ip_address="198.51.100.5",
                created_at=now - timedelta(hours=idx + 1),
            )
        )
    db.commit()

    # In inline mode (test engine + background_tasks=None), anomaly evaluation runs inline cleanly.
    sql_log.clear()
    bg = BackgroundTasks()
    res, _raw = auth_service.login_user(
        db,
        LoginRequest(email=admin.email, password="Phase14dPass1!"),
        "198.51.100.5",
        "pytest-agent",
        background_tasks=bg,
    )
    assert res.user.email == admin.email
    assert len(bg.tasks) == 0  # Test DB engine stays inline for fixture isolation
    # Verify no post-commit `SELECT users` reload after UPDATE/COMMIT.
    assert not any("FROM users" in s and "WHERE users.id" in s for s in sql_log[-2:])

    # When db.get_bind() IS the application engine, anomaly hook is offloaded to BackgroundTasks.
    monkeypatch.setattr("app.core.database.engine", db.get_bind())
    bg_prod = BackgroundTasks()
    res2, _raw2 = auth_service.login_user(
        db,
        LoginRequest(email=admin.email, password="Phase14dPass1!"),
        "198.51.100.5",
        "pytest-agent",
        background_tasks=bg_prod,
    )
    assert res2.user.email == admin.email
    assert len(bg_prod.tasks) == 1


def test_submit_incident_does_not_block_event_loop(
    perf_env: tuple, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services import file_service, incident_service

    client, _db, _sql_log, _inst, _dept, _admin, student = perf_env
    from app.core.security import create_access_token

    token = create_access_token(
        user_id=student.id,
        role=student.role.value,
        institution_id=student.institution_id,
    )

    class _SlowStorage:
        def save_bytes(self, **kwargs):
            time.sleep(0.25)
            return None

        def delete_object(self, **kwargs):
            return None

    monkeypatch.setattr(
        file_service, "get_attachment_storage", lambda local_root=None: _SlowStorage()
    )

    def _slow_create(db_arg, **kwargs):
        time.sleep(0.25)
        from app.schemas.incident import IncidentCreateResponse

        return IncidentCreateResponse(
            id="inc-nonblock-1",
            reference="INC-2026-9999",
            status=IncidentStatus.NEW,
            severity=IncidentSeverity.MEDIUM,
            type=IncidentType.PHISHING,
            attachment_count=0,
            created_at=datetime.now(timezone.utc),
        )

    monkeypatch.setattr(incident_service, "create_incident", _slow_create)
    monkeypatch.setattr(incident_service, "populate_incident_ai_summary", lambda **kw: None)

    async def _probe_concurrent() -> tuple[int, int, float]:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as ac:
            submit_task = asyncio.create_task(
                ac.post(
                    "/api/incidents",
                    headers={"Authorization": f"Bearer {token}"},
                    data={
                        "type": "phishing",
                        "description": "Urgent scholarship verification notice blocking check.",
                    },
                )
            )
            await asyncio.sleep(0.05)
            t0 = time.perf_counter()
            health_res = await ac.get("/api/health")
            health_ms = (time.perf_counter() - t0) * 1000.0
            submit_res = await submit_task
            return submit_res.status_code, health_res.status_code, health_ms

    sub_status, hlth_status, hlth_ms = asyncio.run(_probe_concurrent())
    assert sub_status == 201
    assert hlth_status == 200
    assert hlth_ms < 180.0, f"/api/health blocked on event loop ({hlth_ms:.1f} ms)"


def test_supabase_storage_reuses_persistent_http_client() -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(f"{request.method} {request.url.path}")
        if request.method == "GET":
            return httpx.Response(200, json={"name": "incident-attachments", "public": False})
        return httpx.Response(200, json={})

    storage = SupabasePrivateStorage(
        supabase_url="https://example.supabase.co",
        service_role_key="sb_secret_test_key",
        bucket="incident-attachments",
        transport=httpx.MockTransport(handler),
    )
    c1 = storage._get_client()
    c2 = storage._get_client()
    assert c1 is c2
    info = storage.inspect_bucket_readonly()
    assert info["connected"] is True
    assert info["bucket_private"] is True
    storage.delete_object(institution_id="inst-1", stored_filename="pic.png")
    assert len(calls) == 2
    assert storage._get_client() is c1
    c1.close()


def test_logging_privacy_filter_preserves_uvicorn_access_tuple() -> None:
    import logging
    from uvicorn.logging import AccessFormatter
    from app.core.logging_filters import SecretAndPIIFilter

    filt = SecretAndPIIFilter()
    formatter = AccessFormatter(fmt='%(client_addr)s - "%(request_line)s" %(status_code)s', use_colors=False)
    record = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %d',
        args=("203.0.113.42:51234", "GET", "/api/auth/verify?token=abc&email=judge@example.com", "1.1", 200),
        exc_info=None,
    )
    assert filt.filter(record) is True
    formatted = formatter.format(record)
    assert "[IP_REDACTED]:51234" in formatted
    assert "judge@example.com" not in formatted
    assert "200" in formatted
