"""Tests for login anomaly rules, Isolation Forest scoring, dedup, admin API, and seeder."""

from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models import (
    AccountStatus,
    AuditLog,
    Department,
    Institution,
    LoginAnomaly,
    LoginHistory,
    Notification,
    NotificationType,
    User,
    UserRole,
)
from scripts.seed_demo_logins import SYNTHETIC_UA_PREFIX, seed_demo_logins

TEST_PASSWORD = "AnomalyTestPass1"


@pytest.fixture()
def anomaly_env() -> Generator[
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
    login_attempt_limiter.reset()

    with TestClient(app) as client:
        yield client, db, {"dit": dit, "su": su}, users

    app.dependency_overrides.clear()
    rate_limiter.reset()
    login_attempt_limiter.reset()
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


def test_normal_logins_produce_zero_false_positives_and_respect_min_prior_successes(
    anomaly_env: tuple,
) -> None:
    client, db, _insts, users = anomaly_env
    alice = users["dit_student"]
    now = datetime.now(timezone.utc)

    # 4 prior normal logins (< 5 prior successes) -> switching IP after 4 must NOT trigger NEW_IP
    for day_offset in range(6, 2, -1):
        ts = (now - timedelta(days=day_offset)).replace(hour=10, minute=15)
        db.add(
            LoginHistory(
                user_id=alice.id,
                email_attempted=alice.email,
                success=True,
                ip_address="198.51.100.10",
                created_at=ts,
            )
        )
    db.add(
        LoginHistory(
            user_id=alice.id,
            email_attempted=alice.email,
            success=True,
            ip_address="198.51.100.11",
            created_at=(now - timedelta(days=1)).replace(hour=11, minute=0),
        )
    )
    db.commit()

    scan_res = client.post(
        "/api/admin/security/login-anomalies/scan",
        headers=_hdr(users["dit_admin"]),
    )
    assert scan_res.status_code == 200, scan_res.text
    assert scan_res.json()["anomalies_created"] == 0
    assert scan_res.json()["used_isolation_forest"] is False


def test_all_six_detectors_isolation_forest_dedup_alerts_review_and_scoping(
    anomaly_env: tuple,
) -> None:
    client, db, insts, users = anomaly_env
    alice = users["dit_student"]
    bob = users["dit_student2"]
    dit_admin = users["dit_admin"]
    su_admin = users["su_admin"]
    now = datetime.now(timezone.utc)

    # Create 12 distinct daily baselines for Alice & Bob (>= 10 -> enables Isolation Forest)
    # Normal daytime logins around 10:00-14:00 UTC from steady campus IPs.
    for day in range(20, 8, -1):
        day_ts = (now - timedelta(days=day)).replace(hour=11, minute=0, second=0, microsecond=0)
        db.add_all(
            [
                LoginHistory(
                    user_id=alice.id,
                    email_attempted=alice.email,
                    success=True,
                    ip_address="198.51.100.10",
                    created_at=day_ts,
                ),
                LoginHistory(
                    user_id=bob.id,
                    email_attempted=bob.email,
                    success=True,
                    ip_address="198.51.100.20",
                    created_at=day_ts + timedelta(minutes=15),
                ),
            ]
        )

    # 1 + 3: Brute force (>= 5 failures in 10 min) followed by success after failures
    bf_base = (now - timedelta(days=3)).replace(hour=12, minute=0, second=0, microsecond=0)
    for i in range(6):
        db.add(
            LoginHistory(
                user_id=alice.id,
                email_attempted=alice.email,
                success=False,
                ip_address="203.0.113.10",
                created_at=bf_base + timedelta(minutes=i),
            )
        )
    db.add(
        LoginHistory(
            user_id=alice.id,
            email_attempted=alice.email,
            success=True,
            ip_address="198.51.100.10",
            created_at=bf_base + timedelta(minutes=7),
        )
    )

    # 2: Password spray (1 IP trying >= 4 distinct accounts in 15 min)
    spray_base = (now - timedelta(days=2)).replace(hour=13, minute=0, second=0, microsecond=0)
    for idx, email in enumerate(
        [alice.email, bob.email, dit_admin.email, "ghost@demo-it.edu", "ghost2@demo-it.edu"]
    ):
        db.add(
            LoginHistory(
                user_id=None if "ghost" in email else (
                    alice.id if email == alice.email else (bob.id if email == bob.email else dit_admin.id)
                ),
                email_attempted=email,
                success=False,
                ip_address="203.0.113.99",
                created_at=spray_base + timedelta(minutes=idx),
            )
        )

    # 4 + 5 + 6: Bob has multiple IPs in 60 min + unseen IP + unusual hour (03:00 UTC)
    travel_base = (now - timedelta(days=1)).replace(hour=3, minute=0, second=0, microsecond=0)
    for idx, ip in enumerate(["192.0.2.10", "192.0.2.11", "192.0.2.12"]):
        db.add(
            LoginHistory(
                user_id=bob.id,
                email_attempted=bob.email,
                success=True,
                ip_address=ip,
                created_at=travel_base + timedelta(minutes=idx * 10),
            )
        )

    db.commit()

    # Non-admin roles blocked
    assert client.post("/api/admin/security/login-anomalies/scan", headers=_hdr(alice)).status_code == 403
    assert client.get("/api/admin/security/login-anomalies", headers=_hdr(alice)).status_code == 403

    scan_res = client.post("/api/admin/security/login-anomalies/scan", headers=_hdr(dit_admin))
    assert scan_res.status_code == 200, scan_res.text
    scan_data = scan_res.json()
    assert scan_data["used_isolation_forest"] is True
    assert scan_data["anomalies_created"] >= 3
    assert scan_data["critical_alerts_sent"] >= 1

    # Immediate re-scan deduplicates within 1h -> 0 new open anomalies created
    rescan = client.post("/api/admin/security/login-anomalies/scan", headers=_hdr(dit_admin))
    assert rescan.status_code == 200
    assert rescan.json()["anomalies_created"] == 0

    # Verify all 6 signal codes were observed
    listed = client.get("/api/admin/security/login-anomalies?limit=50", headers=_hdr(dit_admin))
    assert listed.status_code == 200
    items = listed.json()["items"]
    seen_codes = {sig["code"] for item in items for sig in item["signals"]}
    expected_codes = {
        "LOGIN_BRUTE_FORCE_ACCOUNT",
        "LOGIN_PASSWORD_SPRAY",
        "LOGIN_SUCCESS_AFTER_FAILURES",
        "LOGIN_NEW_IP",
        "LOGIN_UNUSUAL_HOUR",
        "LOGIN_MULTIPLE_IPS_SHORT_WINDOW",
    }
    assert expected_codes <= seen_codes

    # Critical alert & audit log created for >= 70 anomalies, and accounts NEVER auto-locked
    alerts = list(
        db.scalars(
            select(Notification).where(
                Notification.institution_id == insts["dit"].id,
                Notification.user_id == dit_admin.id,
                Notification.type == NotificationType.CRITICAL_ALERT,
            )
        ).all()
    )
    assert len(alerts) >= 1
    db.refresh(alice)
    db.refresh(bob)
    assert alice.status == AccountStatus.ACTIVE
    assert bob.status == AccountStatus.ACTIVE

    # Cross-institution isolation: SU admin sees 0 DIT anomalies and gets 404 reviewing one
    assert (
        client.get("/api/admin/security/login-anomalies", headers=_hdr(su_admin)).json()["total"]
        == 0
    )
    target_id = items[0]["id"]
    assert (
        client.post(
            f"/api/admin/security/login-anomalies/{target_id}/review",
            headers=_hdr(su_admin),
            json={"status": "dismissed", "note": "Cross-tenant attempt"},
        ).status_code
        == 404
    )

    # Valid review by DIT admin
    rev = client.post(
        f"/api/admin/security/login-anomalies/{target_id}/review",
        headers=_hdr(dit_admin),
        json={"status": "reviewed", "note": "Confirmed legitimate travel after MFA check."},
    )
    assert rev.status_code == 200, rev.text
    rev_body = rev.json()
    assert rev_body["status"] == "reviewed"
    assert rev_body["reviewed_by"] == dit_admin.id
    assert rev_body["review_note"] == "Confirmed legitimate travel after MFA check."

    review_audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action == "security.login_anomaly_reviewed",
            AuditLog.entity_id == target_id,
        )
    )
    assert review_audit is not None

    # Summary + filters
    summary = client.get("/api/admin/security/login-anomalies/summary", headers=_hdr(dit_admin))
    assert summary.status_code == 200
    s_data = summary.json()
    assert s_data["total"] == len(items)
    assert s_data["by_status"]["reviewed"] == 1
    assert s_data["high_risk_count"] >= 1


def test_realtime_login_hook_flags_brute_force_without_locking_account(
    anomaly_env: tuple,
) -> None:
    client, db, insts, users = anomaly_env
    alice = users["dit_student"]

    # 4 failures from 203.0.113.77 via real /api/auth/login -> below brute force threshold (5)
    # Note: rate limiter locks on 5th HTTP attempt from same IP+email unless bypassed on 5th,
    # wait: login_attempt_limiter checks >= 5 failures BEFORE attempt #6! So attempt #5 itself passes lockout!
    for idx in range(5):
        resp = client.post(
            "/api/auth/login",
            json={"email": alice.email, "password": "WrongPassword99"},
            headers={"User-Agent": f"TestClient/{idx}"},
        )
        assert resp.status_code == 401

    anomalies = list(
        db.scalars(
            select(LoginAnomaly).where(
                LoginAnomaly.institution_id == insts["dit"].id,
                LoginAnomaly.user_id == alice.id,
            )
        ).all()
    )
    assert len(anomalies) == 1
    assert anomalies[0].anomaly_score >= 70
    assert any(sig["code"] == "LOGIN_BRUTE_FORCE_ACCOUNT" for sig in anomalies[0].signals)

    db.refresh(alice)
    assert alice.status == AccountStatus.ACTIVE


def test_seed_demo_logins_idempotency_production_guard_and_detection(
    anomaly_env: tuple,
) -> None:
    client, db, _insts, users = anomaly_env

    with pytest.raises(RuntimeError):
        seed_demo_logins(db, app_env="production")

    first = seed_demo_logins(db, app_env="development")
    assert first.skipped_already_seeded is False
    assert first.rows_created > 150

    count_after_first = db.scalar(
        select(func.count(LoginHistory.id)).where(
            LoginHistory.user_agent.like(f"{SYNTHETIC_UA_PREFIX}%")
        )
    )
    second = seed_demo_logins(db, app_env="development")
    assert second.skipped_already_seeded is True
    assert second.rows_created == 0
    count_after_second = db.scalar(
        select(func.count(LoginHistory.id)).where(
            LoginHistory.user_agent.like(f"{SYNTHETIC_UA_PREFIX}%")
        )
    )
    assert count_after_first == count_after_second

    scan_res = client.post(
        "/api/admin/security/login-anomalies/scan?lookback_days=30",
        headers=_hdr(users["dit_admin"]),
    )
    assert scan_res.status_code == 200
    assert scan_res.json()["used_isolation_forest"] is True
    assert scan_res.json()["anomalies_created"] >= 3


def test_write_audit_log_preserves_uuid_entity_ids(anomaly_env: tuple) -> None:
    """UUID entity IDs containing phone-like or grouped-digit runs must not be corrupted by log redaction."""
    from app.services.common import write_audit_log

    _client, db, insts, users = anomaly_env
    tricky_uuids = [
        "a7b61234-5678-4123-8abc-fa8123456789",
        "01234567-1234-4567-8901-abcdefabcdef",
    ]
    for uid in tricky_uuids:
        write_audit_log(
            db,
            institution_id=insts["dit"].id,
            actor_user_id=users["dit_admin"].id,
            action="security.login_anomaly_reviewed",
            entity_type="login_anomaly",
            entity_id=uid,
            metadata={"entity_id": uid},
            ip_address="127.0.0.1",
        )
    db.commit()

    stored_ids = set(
        db.scalars(
            select(AuditLog.entity_id).where(
                AuditLog.action == "security.login_anomaly_reviewed",
                AuditLog.entity_id.in_(tricky_uuids),
            )
        ).all()
    )
    assert stored_ids == set(tricky_uuids)

    # Confirm non-UUID entity_ids and free-text metadata still have emails and tokens redacted
    write_audit_log(
        db,
        institution_id=insts["dit"].id,
        actor_user_id=users["dit_admin"].id,
        action="security.redaction_check",
        entity_type="account",
        entity_id="victim@demo-it.edu",
        metadata={"note": "Contact victim@demo-it.edu key xkeysib-1234567890abcdef"},
        ip_address="127.0.0.1",
    )
    db.commit()
    redacted_row = db.scalar(
        select(AuditLog).where(AuditLog.action == "security.redaction_check")
    )
    assert redacted_row is not None
    assert "victim@demo-it.edu" not in redacted_row.entity_id
    assert "[EMAIL_REDACTED]" in redacted_row.entity_id
    assert "victim@demo-it.edu" not in redacted_row.metadata_json["note"]
    assert "xkeysib-" not in redacted_row.metadata_json["note"]
