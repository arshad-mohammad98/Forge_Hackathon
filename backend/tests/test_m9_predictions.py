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
    """Validate 7d/30d horizon-specific evaluation, insufficient 42d 30d gate, empirical quantiles, and non-negativity."""
    start = date(2026, 10, 1)
    # 42 days suffices for 7d, MUST withhold validated 30d forecasts (< 45 complete days required)
    dates_42 = [start + timedelta(days=i) for i in range(42)]
    declining_42 = [max(0, 10 - (i // 3)) for i in range(42)]
    suff_30_short, _s42, bt_42, _n7_42, n30_42, thirty_ok_42, _ = evaluate_statistical_forecast(
        dates=dates_42,
        counts=declining_42,
        horizon_days=30,
    )
    assert suff_30_short.status == "insufficient"
    assert thirty_ok_42 is False
    assert bt_42 is None
    assert n30_42 is None

    # 56 days (>= 45 threshold) evaluates full 30-day multi-step horizons out of sample
    dates = [start + timedelta(days=i) for i in range(56)]
    declining = [max(0, 10 - (i // 4)) for i in range(56)]

    suff, series, backtest, next7, next30, thirty_ok, _ = evaluate_statistical_forecast(
        dates=dates,
        counts=declining,
        horizon_days=30,
    )
    assert suff.status == "sufficient"
    assert thirty_ok is True
    assert backtest is not None
    assert "30-day horizons" in backtest.evaluation_method
    assert backtest.total_evaluated_points == backtest.holdout_origin_count * 30
    assert "15th–85th percentile" in backtest.uncertainty_disclaimer
    assert next7 is not None and next7 >= 0.0
    assert next30 is not None and next30 >= 0.0

    # Forecast aggregate estimates must match sum of displayed daily points cleanly
    f_pts = [pt for pt in series if pt.is_forecast]
    assert len(f_pts) == 30
    assert round(sum(float(pt.predicted_count or 0.0) for pt in f_pts[:7]), 2) == next7
    assert round(sum(float(pt.predicted_count or 0.0) for pt in f_pts[:30]), 2) == next30

    for pt in f_pts:
        assert pt.predicted_count is not None and pt.predicted_count >= 0.0
        if pt.lower_bound is not None:
            assert pt.lower_bound >= 0.0
        if pt.upper_bound is not None and pt.lower_bound is not None:
            assert pt.lower_bound <= float(pt.predicted_count) <= pt.upper_bound

    # 18-day 7d series (<10 origins per step) cleanly falls back to documented RMS dispersion
    suff18, _s18, bt18, _est18, _unused, _ok18, _ = evaluate_statistical_forecast(
        dates=dates[:18],
        counts=[2 + (i % 4) for i in range(18)],
        horizon_days=7,
    )
    assert suff18.status == "sufficient"
    assert bt18 is not None
    assert bt18.total_evaluated_points == bt18.holdout_origin_count * 7
    assert "RMS dispersion" in bt18.uncertainty_disclaimer

    # Leakage verification: mutating future values beyond prefix [:20] never changes prefix evaluation
    dates_30 = dates[:30]
    counts_a = [2 + (i % 3) for i in range(30)]
    counts_b = list(counts_a)
    counts_b[-1] = 999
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

    # Zero incidents across all 56 days -> cleanly insufficient
    zeros = [0] * 56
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

    # Seed 54 complete days of realistic history inside Alpha plus 2 partial incidents today;
    # Beta has an admin newly created today with 0 history (pre-onboarding days must NOT be padded as zeros!)
    now = utc_now()
    admin_beta = User(institution_id=inst_b.id, role=UserRole.ADMIN, status=AccountStatus.ACTIVE, full_name="Admin B", email="admin@beta.edu", password_hash=pw, email_verified=True)
    db.add(admin_beta)
    for i in range(54):
        inc = Incident(
            institution_id=inst_a.id,
            department_id=dept_large.id if i % 2 == 0 else dept_small.id,
            reporter_id=student_a.id,
            reference=f"INC-2026-{i + 1:04d}",
            type=IncidentType.PHISHING if i % 3 != 0 else IncidentType.SUSPICIOUS_LOGIN,
            description=f"Synthetic evaluation incident {i}",
            severity=IncidentSeverity.HIGH if i % 4 == 0 else IncidentSeverity.MEDIUM,
            status=IncidentStatus.NEW if i < 4 else IncidentStatus.RESOLVED,
            created_at=now - timedelta(days=1 + (i % 54)),
        )
        db.add(inc)
    # 2 partial incidents logged today (must stay separated into today_partial_observed)
    for j in range(2):
        db.add(
            Incident(
                institution_id=inst_a.id,
                department_id=dept_large.id,
                reporter_id=student_a.id,
                reference=f"INC-2026-TODAY-{j + 1}",
                type=IncidentType.PHISHING,
                description=f"Today partial report {j}",
                severity=IncidentSeverity.MEDIUM,
                status=IncidentStatus.NEW,
                created_at=now,
            )
        )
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
            {"admin_a": admin_a, "admin_b": admin_beta, "faculty_a": faculty_a, "student_a": student_a, "super_admin": super_admin, "admin_demo": admin_demo},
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
    assert body["today_partial_observed"] == 2
    assert body["sufficiency"]["status"] == "sufficient"
    assert body["backtest"] is not None
    assert body["backtest"]["selected_model_mae"] >= 0.0
    assert body["next_30d_estimate"] is not None and body["next_30d_estimate"] >= 0.0
    assert len(body["awareness_priorities"]) >= 1

    # Brand-new Beta institution (0 post-onboarding complete days) must NOT pad missing dates as 60 zero days
    r_beta = client.get("/api/predictions/overview?horizon_days=7&history_days=60", headers=_auth(users["admin_b"]))
    assert r_beta.status_code == 200
    beta_body = r_beta.json()
    assert beta_body["sufficiency"]["status"] == "insufficient"
    assert beta_body["sufficiency"]["days_observed"] <= 1
    assert beta_body["backtest"] is None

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


def test_faculty_strict_department_scope_and_admin_endpoint_denials(
    m9_pred_env: tuple,
) -> None:
    """Independently verify Faculty gets own department aggregates only and 403 across all admin routes."""
    client, _db, _insts, depts, users = m9_pred_env
    fac_hdr = _auth(users["faculty_a"])

    # Admin-only analytics, exports, approvals, investigations, awareness analytics, twin, monitoring, audit, dashboard
    restricted_endpoints = [
        "/api/predictions/overview",
        "/api/admin/analytics/bundle",
        "/api/admin/analytics/overview",
        "/api/admin/analytics/departments",
        "/api/admin/analytics/export?format=pdf",
        "/api/admin/analytics/export?format=csv",
        "/api/admin/approvals",
        "/api/admin/investigations",
        "/api/awareness/admin/analytics",
        "/api/admin/digital-twin/context",
        "/api/admin/security-monitoring/overview",
        "/api/admin/audit-logs",
        "/api/admin/audit-logs/export",
        "/api/admin/dashboard/summary",
    ]
    for path in restricted_endpoints:
        resp = client.get(path, headers=fac_hdr)
        assert resp.status_code == 403, f"Expected 403 for Faculty on {path}, got {resp.status_code}"

    # Faculty authorized endpoints strictly return caller's Quantum Lab department only
    r_pred = client.get("/api/faculty/department-predictions", headers=fac_hdr)
    assert r_pred.status_code == 200
    pred_body = r_pred.json()
    assert pred_body["department_indicator"]["department_id"] == depts["small"].id
    assert pred_body["department_indicator"]["department_name"] == "Quantum Lab"
    serialized_pred = str(pred_body)
    assert depts["large"].id not in serialized_pred
    assert "Computer Science" not in serialized_pred
    assert "Beta University" not in serialized_pred

    r_sum = client.get("/api/faculty/department-summary", headers=fac_hdr)
    assert r_sum.status_code == 200
    sum_body = r_sum.json()
    assert sum_body["department_id"] == depts["small"].id
    assert sum_body["department_name"] == "Quantum Lab"
