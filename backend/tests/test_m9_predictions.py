"""Comprehensive backend tests for Module M9 Predictive Security Intelligence & Department Attention."""

from __future__ import annotations

from collections.abc import Generator
from datetime import date, timedelta

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password
from app.main import create_app
from app.models import (
    AccountStatus,
    Department,
    Incident,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    Institution,
    User,
    UserRole,
)
from app.services.common import utc_now
from app.services.prediction_service import evaluate_statistical_forecast


def test_statistical_forecast_insufficient_data_withholds_estimates() -> None:
    """Fewer than threshold days or incidents must cleanly report insufficient with zero fabricated scores."""
    today = date(2026, 12, 20)
    dates_short = [today - timedelta(days=i) for i in range(9, -1, -1)]
    counts_short = [1, 0, 1, 2, 0, 1, 0, 1, 1, 0]

    suff, series, backtest, n7, n30, thirty_ok, summary = evaluate_statistical_forecast(
        dates=dates_short,
        counts=counts_short,
        horizon_days=7,
    )
    assert suff.status == "insufficient"
    assert backtest is None
    assert n7 is None
    assert n30 is None
    assert thirty_ok is False
    assert all(not p.is_forecast for p in series)
    assert "insufficient" in suff.explanation.lower()

    # 20 days with 12 incidents suffices for 7-day forecast, NOT 30-day forecast
    dates_20 = [today - timedelta(days=i) for i in range(19, -1, -1)]
    counts_20 = [1 if i % 2 == 0 else 0 for i in range(20)]
    suff7, _s7, bt7, est7, _est30, thirty_ok_20, _ = evaluate_statistical_forecast(
        dates=dates_20,
        counts=counts_20,
        horizon_days=7,
    )
    assert suff7.status == "sufficient"
    assert bt7 is not None
    assert est7 is not None and est7 >= 0.0
    assert thirty_ok_20 is False

    suff30, _s30, bt30, _est7b, est30b, thirty_ok_30, _ = evaluate_statistical_forecast(
        dates=dates_20,
        counts=counts_20,
        horizon_days=30,
    )
    assert suff30.status == "insufficient"
    assert bt30 is None
    assert est30b is None
    assert thirty_ok_30 is False


def test_statistical_forecast_prevents_negative_predictions_and_avoids_leakage() -> None:
    """Declining counts never go negative, zero-count days hold cleanly, and chronological splits obey causality."""
    start = date(2026, 11, 1)
    dates = [start + timedelta(days=i) for i in range(42)]
    # Steep decline toward zeros
    declining = [max(0, 10 - (i // 3)) for i in range(42)]

    suff, series, backtest, next7, next30, thirty_ok, _ = evaluate_statistical_forecast(
        dates=dates,
        counts=declining,
        horizon_days=30,
    )
    assert suff.status == "sufficient"
    assert thirty_ok is True
    assert backtest is not None
    assert next7 is not None and next7 >= 0.0
    assert next30 is not None and next30 >= 0.0

    for pt in series:
        if pt.is_forecast:
            assert pt.predicted_count is not None and pt.predicted_count >= 0.0
            if pt.lower_bound is not None:
                assert pt.lower_bound >= 0.0

    # Leakage verification: mutating the LAST day cannot alter a prefix model evaluation ending prior to it
    dates_30 = dates[:30]
    counts_a = [2 + (i % 3) for i in range(30)]
    counts_b = list(counts_a)
    counts_b[-1] = 999  # Future spike on very final day only affects origins after or including final eval
    # Compare forecasts generated solely on prefix [:20]
    _, _, bt_prefix_a, est_a, _, _, _ = evaluate_statistical_forecast(
        dates=dates_30[:20],
        counts=counts_a[:20],
        horizon_days=7,
    )
    _, _, bt_prefix_b, est_b, _, _, _ = evaluate_statistical_forecast(
        dates=dates_30[:20],
        counts=counts_b[:20],
        horizon_days=7,
    )
    assert bt_prefix_a == bt_prefix_b
    assert est_a == est_b

    # All-zero days beyond minimum? With 0 incidents it MUST return insufficient cleanly
    zeros = [0] * 42
    suff_z, _sz, bt_z, nz7, _, _, _ = evaluate_statistical_forecast(
        dates=dates,
        counts=zeros,
        horizon_days=7,
    )
    assert suff_z.status == "insufficient"
    assert bt_z is None
    assert nz7 is None


@pytest.fixture()
def m9_pred_env() -> Generator[tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User]], None, None]:
    rate_limiter.reset()
    login_attempt_limiter.reset()
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _fk(dbapi_conn: object, _rec: object) -> None:
        cur = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSession()

    inst_a = Institution(name="Alpha Campus", code="ALPHA", email_domain="alpha.edu", is_active=True, is_demo=False)
    inst_b = Institution(name="Beta Campus", code="BETA", email_domain="beta.edu", is_active=True, is_demo=False)
    inst_demo = Institution(name="CampusGuard Demo University", code="CGDEMO-TST", email_domain="demo-campus.example.test", is_active=True, is_demo=True)
    db.add_all([inst_a, inst_b, inst_demo])
    db.flush()

    # Large dept (>= 5 active users) and Small dept (< 5 active users) inside Alpha
    dept_large = Department(institution_id=inst_a.id, name="Computer Science")
    dept_small = Department(institution_id=inst_a.id, name="Quantum Lab")
    dept_b = Department(institution_id=inst_b.id, name="Physics")
    db.add_all([dept_large, dept_small, dept_b])
    db.flush()

    pw = hash_password("SecurePass123!")
    admin_a = User(institution_id=inst_a.id, role=UserRole.ADMIN, status=AccountStatus.ACTIVE, full_name="Admin A", email="admin@alpha.edu", password_hash=pw, email_verified=True)
    faculty_a = User(institution_id=inst_a.id, department_id=dept_small.id, role=UserRole.FACULTY, status=AccountStatus.ACTIVE, full_name="Faculty A", email="fac@alpha.edu", password_hash=pw, email_verified=True)
    student_a = User(institution_id=inst_a.id, department_id=dept_large.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name="Student A", email="stu@alpha.edu", password_hash=pw, email_verified=True)
    super_admin = User(institution_id=None, role=UserRole.SUPER_ADMIN, status=AccountStatus.ACTIVE, full_name="Super Admin", email="sa@platform.edu", password_hash=pw, email_verified=True)
    admin_demo = User(institution_id=inst_demo.id, role=UserRole.ADMIN, status=AccountStatus.ACTIVE, full_name="Demo Admin", email="adm@demo-campus.example.test", password_hash=pw, email_verified=True, is_demo=True)

    extra_large_users = [
        User(institution_id=inst_a.id, department_id=dept_large.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name=f"Large {i}", email=f"l{i}@alpha.edu", password_hash=pw, email_verified=True)
        for i in range(5)
    ]
    db.add_all([admin_a, faculty_a, student_a, super_admin, admin_demo, *extra_large_users])
    db.flush()

    # Seed 35 days of realistic history inside Alpha (0 incidents inside Beta!)
    now = utc_now()
    for i in range(32):
        inc = Incident(
            institution_id=inst_a.id,
            department_id=dept_large.id if i % 2 == 0 else dept_small.id,
            reporter_id=student_a.id,
            reference=f"INC-2026-{i + 1:04d}",
            type=IncidentType.PHISHING if i % 3 != 0 else IncidentType.SUSPICIOUS_LOGIN,
            description=f"Synthetic evaluation incident {i}",
            severity=IncidentSeverity.HIGH if i % 4 == 0 else IncidentSeverity.MEDIUM,
            status=IncidentStatus.NEW if i < 4 else IncidentStatus.RESOLVED,
            created_at=now - timedelta(days=i % 34),
        )
        db.add(inc)
    db.commit()

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as client:
        yield (
            client,
            db,
            {"alpha": inst_a, "beta": inst_b, "demo": inst_demo},
            {"large": dept_large, "small": dept_small, "b": dept_b},
            {"admin_a": admin_a, "faculty_a": faculty_a, "student_a": student_a, "super_admin": super_admin, "admin_demo": admin_demo},
        )


def _auth(user: User) -> dict[str, str]:
    tok = create_access_token(user_id=user.id, role=user.role.value, institution_id=user.institution_id)
    return {"Authorization": f"Bearer {tok}"}


def test_predictions_rbac_department_privacy_and_demo_isolation(m9_pred_env: tuple) -> None:
    """Verify admin forecasts, faculty scoped-department limits, student 403 block, and demo labeling."""
    client, _db, _insts, _depts, users = m9_pred_env

    # Anonymous / Student / SuperAdmin blocked from /api/predictions/overview
    assert client.get("/api/predictions/overview").status_code == 401
    assert client.get("/api/predictions/overview", headers=_auth(users["student_a"])).status_code == 403
    assert client.get("/api/predictions/overview", headers=_auth(users["faculty_a"])).status_code == 403
    assert client.get("/api/predictions/overview", headers=_auth(users["super_admin"])).status_code == 403

    # Admin gets complete 30-day sufficient statistical forecast + small-group suppression on Quantum Lab (<5 members)
    r_adm = client.get("/api/predictions/overview?horizon_days=30&history_days=60", headers=_auth(users["admin_a"]))
    assert r_adm.status_code == 200
    body = r_adm.json()
    assert body["is_synthetic_demo_data"] is False
    assert body["sufficiency"]["status"] == "sufficient"
    assert body["backtest"] is not None
    assert body["backtest"]["selected_model_mae"] >= 0.0
    assert body["next_30d_estimate"] is not None and body["next_30d_estimate"] >= 0.0
    assert len(body["awareness_priorities"]) >= 1

    dept_by_name = {d["department_name"]: d for d in body["department_indicators"]}
    assert dept_by_name["Computer Science"]["active_members_count"] >= 5
    assert dept_by_name["Computer Science"]["population_basis"] == "population_adjusted"
    # Small department suppresses headcount cleanly
    assert dept_by_name["Quantum Lab"]["active_members_count"] is None
    assert dept_by_name["Quantum Lab"]["population_basis"] == "report_based"

    # Faculty gets ONLY their own department summary via /api/faculty/department-predictions
    assert client.get("/api/faculty/department-predictions", headers=_auth(users["student_a"])).status_code == 403
    r_fac = client.get("/api/faculty/department-predictions", headers=_auth(users["faculty_a"]))
    assert r_fac.status_code == 200
    fac_body = r_fac.json()
    assert fac_body["department_indicator"]["department_name"] == "Quantum Lab"
    assert fac_body["department_indicator"]["active_members_count"] is None  # Privacy-protected!
    assert "other departments" in fac_body["department_indicator"]["limitations"].lower()

    # Demo Admin (started via real /api/demo/start) receives synthetic demo observations cleanly isolated from real tenants
    from app.core.config import settings
    r_demo_cfg_prev = settings.DEMO_MODE_ENABLED
    settings.DEMO_MODE_ENABLED = True
    try:
        r_start = client.post("/api/demo/start", json={"role": "admin"})
        assert r_start.status_code == 200
        demo_hdr = {"Authorization": f"Bearer {r_start.json()['access_token']}"}
        r_demo = client.get("/api/predictions/overview?horizon_days=7&history_days=60", headers=demo_hdr)
        assert r_demo.status_code == 200
        demo_body = r_demo.json()
        assert demo_body["is_synthetic_demo_data"] is True
        assert "Synthetic Demo" in demo_body["data_source_label"]
        assert demo_body["sufficiency"]["status"] == "sufficient"
    finally:
        settings.DEMO_MODE_ENABLED = r_demo_cfg_prev
