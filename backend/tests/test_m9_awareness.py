"""Comprehensive backend tests for Module M9 Awareness Centre, quiz engine, privacy, and demo lifecycle."""

from __future__ import annotations

from collections.abc import Generator
from datetime import timedelta
import json
from pathlib import Path

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, func, inspect, select, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.rate_limit import login_attempt_limiter, rate_limiter
from app.core.security import create_access_token, hash_password
from app.main import create_app
from app.models import (
    AccountStatus,
    AwarenessModuleProgress,
    AwarenessPreference,
    AwarenessQuizAttempt,
    Department,
    Institution,
    User,
    UserRole,
)
from app.services.awareness_catalog import AWARENESS_MODULES, MODULE_BY_SLUG
from app.services.common import utc_now
from app.services.retention_service import apply_retention_policies

TEST_PASS = "AwarePass123!"


def test_awareness_catalog_meets_module_and_question_requirements() -> None:
    """Catalog provides 8 modules and >=40 diverse questions covering MC, scenario, and true/false."""
    assert len(AWARENESS_MODULES) == 8
    total_q = sum(len(m.questions) for m in AWARENESS_MODULES)
    assert total_q >= 40
    q_types = {q.question_type for m in AWARENESS_MODULES for q in m.questions}
    assert q_types == {"multiple_choice", "scenario", "true_false"}
    # Ensure zero non-.example.test domain leaks inside examples
    for m in AWARENESS_MODULES:
        excerpt = str(m.campus_example["excerpt"]).lower()
        assert "gmail.com" not in excerpt and "sbi.co.in" not in excerpt

    # Verify M9 educational accuracy rewrite on phish_q1 (URL hierarchy & ownership)
    phishing_mod = MODULE_BY_SLUG["phishing"]
    phish_q1 = next(q for q in phishing_mod.questions if q.id == "phish_q1")
    assert "campus-login.security-check.example.test" in phish_q1.prompt
    assert phish_q1.correct_option_id == "b"
    assert phish_q1.topic_tag == "URL structure & domains"
    exp_lower = phish_q1.explanation.lower()
    assert "subdomain" in exp_lower
    assert "controlling domain" in exp_lower
    assert "official address" in exp_lower


@pytest.fixture()
def m9_aware_env() -> Generator[tuple[TestClient, Session, dict[str, Institution], dict[str, Department], dict[str, User]], None, None]:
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

    inst_a = Institution(name="Alpha University", code="ALPHA", email_domain="alpha.edu", is_active=True)
    inst_b = Institution(name="Beta University", code="BETA", email_domain="beta.edu", is_active=True)
    db.add_all([inst_a, inst_b])
    db.flush()

    dept_big = Department(institution_id=inst_a.id, name="Computer Science")
    dept_tiny = Department(institution_id=inst_a.id, name="Robotics Lab")
    db.add_all([dept_big, dept_tiny])
    db.flush()

    pw = hash_password(TEST_PASS)
    admin_a = User(institution_id=inst_a.id, role=UserRole.ADMIN, status=AccountStatus.ACTIVE, full_name="Admin Alpha", email="admin@alpha.edu", password_hash=pw, email_verified=True)
    faculty_a = User(institution_id=inst_a.id, department_id=dept_big.id, role=UserRole.FACULTY, status=AccountStatus.ACTIVE, full_name="Faculty Alpha", email="fac@alpha.edu", password_hash=pw, email_verified=True)
    student_a = User(institution_id=inst_a.id, department_id=dept_big.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name="Riya Verma", email="riya@alpha.edu", password_hash=pw, email_verified=True, optional_analytics_consent=True)
    student_b = User(institution_id=inst_b.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name="Beta Learner", email="bob@beta.edu", password_hash=pw, email_verified=True)
    tiny_student = User(institution_id=inst_a.id, department_id=dept_tiny.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name="Tiny Dept Stu", email="tiny@alpha.edu", password_hash=pw, email_verified=True)

    big_peers = [
        User(institution_id=inst_a.id, department_id=dept_big.id, role=UserRole.STUDENT, status=AccountStatus.ACTIVE, full_name=f"Peer {i}", email=f"peer{i}@alpha.edu", password_hash=pw, email_verified=True)
        for i in range(4)
    ]
    db.add_all([admin_a, faculty_a, student_a, student_b, tiny_student, *big_peers])
    db.commit()

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as client:
        yield (
            client,
            db,
            {"alpha": inst_a, "beta": inst_b},
            {"big": dept_big, "tiny": dept_tiny},
            {"admin_a": admin_a, "faculty_a": faculty_a, "student_a": student_a, "student_b": student_b, "tiny_stu": tiny_student, "peers": big_peers},  # type: ignore[dict-item]
        )


def _auth(user: User) -> dict[str, str]:
    tok = create_access_token(user_id=user.id, role=user.role.value, institution_id=user.institution_id)
    return {"Authorization": f"Bearer {tok}"}


def test_quiz_payload_strips_answer_keys_and_grades_idempotently(m9_aware_env: tuple) -> None:
    """Initial GET omits answer keys; server-side grading deduplicates idempotency keys & unlocks achievements."""
    client, db, _insts, _depts, users = m9_aware_env
    stu: User = users["student_a"]
    hdr = _auth(stu)

    # 1. Inspect GET /api/awareness/modules/qr_safety — MUST NOT leak correct_option_id or question explanations!
    r_detail = client.get("/api/awareness/modules/qr_safety", headers=hdr)
    assert r_detail.status_code == 200
    raw_text = r_detail.text
    assert "correct_option_id" not in raw_text
    detail = r_detail.json()
    assert detail["last_attempt_review"] is None
    for q in detail["questions"]:
        assert "correct_option_id" not in q
        assert "explanation" not in q

    # 2. Complete lesson -> First Lesson Completed unlocked
    r_less = client.post("/api/awareness/modules/qr_safety/complete-lesson", headers=hdr)
    assert r_less.status_code == 200
    assert r_less.json()["lesson_completed"] is True
    assert "First Lesson Completed" in r_less.json()["newly_unlocked_achievements"]

    # 3. Submit quiz missing 2 questions intentionally + test duplicate idempotency submission
    qr_spec = MODULE_BY_SLUG["qr_safety"]
    answers = []
    for idx, q in enumerate(qr_spec.questions):
        if idx < 4:
            answers.append({"question_id": q.id, "selected_option_id": q.correct_option_id})
        else:
            wrong_opt = next(o.id for o in q.options if o.id != q.correct_option_id)
            answers.append({"question_id": q.id, "selected_option_id": wrong_opt})

    payload = {"answers": answers, "idempotency_key": "idem-qr-attempt-01"}
    r_sub1 = client.post("/api/awareness/modules/qr_safety/submit-quiz", headers=hdr, json=payload)
    assert r_sub1.status_code == 200
    res1 = r_sub1.json()
    assert res1["score"] == 4
    assert res1["total_questions"] == 6
    assert res1["passed"] is True
    assert res1["attempt_count"] == 1
    assert res1["duplicate_prevented"] is False
    assert len(res1["missed_topics"]) == 2

    # Replay exact same idempotency key -> attempt_count MUST NOT increment
    r_sub2 = client.post("/api/awareness/modules/qr_safety/submit-quiz", headers=hdr, json=payload)
    assert r_sub2.status_code == 200
    res2 = r_sub2.json()
    assert res2["attempt_count"] == 1
    assert res2["duplicate_prevented"] is True
    assert res2["attempt_id"] == res1["attempt_id"]

    # Personalized overview explains why QR safety is recommended
    r_ov = client.get("/api/awareness/overview", headers=hdr)
    assert r_ov.status_code == 200
    ov = r_ov.json()
    assert any("missed" in r["reason"].lower() and r["module_slug"] == "qr_safety" for r in ov["recommendations"])

    # Unlock Digital Payment Safety only when BOTH qr_safety & upi_payments lessons complete + passed
    assert client.post("/api/awareness/modules/upi_payments/complete-lesson", headers=hdr).status_code == 200
    upi_spec = MODULE_BY_SLUG["upi_payments"]
    r_upi = client.post(
        "/api/awareness/modules/upi_payments/submit-quiz",
        headers=hdr,
        json={"answers": [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in upi_spec.questions]},
    )
    assert r_upi.status_code == 200
    assert "Digital Payment Safety" in r_upi.json()["newly_unlocked_achievements"]


def test_admin_analytics_rbac_privacy_thresholds_and_consent_erasure(m9_aware_env: tuple) -> None:
    """Verify student/faculty 403 on admin analytics, <5 group suppression, preferences consent guard, export & erasure."""
    client, db, _insts, _depts, users = m9_aware_env
    admin_hdr = _auth(users["admin_a"])
    stu: User = users["student_a"]
    stu_hdr = _auth(stu)

    # Students and faculty blocked from admin awareness analytics
    assert client.get("/api/awareness/admin/analytics", headers=stu_hdr).status_code == 403
    assert client.get("/api/awareness/admin/analytics", headers=_auth(users["faculty_a"])).status_code == 403

    # Update optional interests -> works with consent=True
    r_pref = client.put("/api/awareness/preferences", headers=stu_hdr, json={"selected_topics": ["payments_qr"]})
    assert r_pref.status_code == 200
    assert r_pref.json()["selected_topics"] == ["payments_qr"]

    # Seed activity for tiny_stu (<5 dept) and 2 CS students (<5 respondents overall)
    assert client.post("/api/awareness/modules/phishing/complete-lesson", headers=_auth(users["tiny_stu"])).status_code == 200
    phish_spec = MODULE_BY_SLUG["phishing"]
    assert client.post(
        "/api/awareness/modules/phishing/submit-quiz",
        headers=stu_hdr,
        json={"answers": [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in phish_spec.questions]},
    ).status_code == 200

    r_adm = client.get("/api/awareness/admin/analytics", headers=admin_hdr)
    assert r_adm.status_code == 200
    adm = r_adm.json()
    assert adm["eligible_learners"] == 7  # faculty_a + student_a + tiny_stu + 4 big_peers
    assert adm["active_participants"] == 2
    assert adm["average_quiz_score_pct"] is None  # Suppressed (< 5 respondents)
    depts_by_name = {d["department_name"]: d for d in adm["department_participation"]}
    assert depts_by_name["Robotics Lab"]["privacy_suppressed"] is True
    assert depts_by_name["Robotics Lab"]["eligible_learners"] is None  # Hidden <5 members
    assert depts_by_name["Computer Science"]["eligible_learners"] == 6

    # Verify DPDP JSON export includes awareness records for the student
    r_exp = client.get("/api/privacy/export", headers=stu_hdr)
    assert r_exp.status_code == 200
    exported = json.loads(r_exp.text)
    assert len(exported["awareness_progress"]) >= 1
    assert len(exported["awareness_quiz_attempts"]) >= 1

    # Withdrawing optional consent clears AwarenessPreference cleanly and blocks setting new optional interests
    r_wd = client.post("/api/privacy/withdraw-consent", headers=stu_hdr, json={"scope": "optional"})
    assert r_wd.status_code == 200
    assert db.get(AwarenessPreference, stu.id) is None
    assert client.put("/api/awareness/preferences", headers=stu_hdr, json={"selected_topics": ["phishing_scams"]}).status_code == 403

    # Retention deletes aged attempts without touching recent ones
    att = db.scalar(select(AwarenessQuizAttempt).where(AwarenessQuizAttempt.user_id == stu.id))
    assert att is not None
    att.submitted_at = utc_now() - timedelta(days=400)
    db.commit()
    ret = apply_retention_policies(db, dry_run=False)
    assert ret.aged_awareness_attempts >= 1

    # Re-submit attempt + erase account -> awareness tables completely purged for that user
    assert client.post(
        "/api/awareness/modules/phishing/submit-quiz",
        headers=stu_hdr,
        json={"answers": [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in phish_spec.questions]},
    ).status_code == 200
    r_erase = client.post(
        "/api/privacy/erasure",
        headers=stu_hdr,
        json={"confirm_phrase": "DELETE MY DATA", "current_password": TEST_PASS},
    )
    assert r_erase.status_code == 200
    assert db.scalar(select(func.count(AwarenessModuleProgress.id)).where(AwarenessModuleProgress.user_id == stu.id)) == 0
    assert db.scalar(select(func.count(AwarenessQuizAttempt.id)).where(AwarenessQuizAttempt.user_id == stu.id)) == 0


def test_demo_workspace_m9_seeding_reset_and_expiry_cleanup(m9_aware_env: tuple, monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify isolated demo M9 seeding, live student completion, demo reset, and expired cleanup preserve real tenants."""
    client, db, insts, _depts, _users = m9_aware_env
    from app.core.config import settings
    from app.models import DemoWorkspace

    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    rate_limiter.reset()

    real_alpha_id = insts["alpha"].id

    # 1. Start Demo Student -> seeded with qr_safety attempted cleanly
    r_start = client.post("/api/demo/start", json={"role": "student"})
    assert r_start.status_code == 200
    start_data = r_start.json()
    demo_inst_id = start_data["workspace"]["institution_id"]
    stu_hdr = {"Authorization": f"Bearer {start_data['access_token']}"}

    r_ov = client.get("/api/awareness/overview", headers=stu_hdr)
    assert r_ov.status_code == 200
    assert r_ov.json()["modules_completed"] == 1
    assert any(r["module_slug"] == "qr_safety" and "missed" in r["reason"].lower() for r in r_ov.json()["recommendations"])

    # Complete phishing lesson + quiz as Demo Student
    assert client.post("/api/awareness/modules/phishing/complete-lesson", headers=stu_hdr).status_code == 200
    ph_spec = MODULE_BY_SLUG["phishing"]
    assert client.post(
        "/api/awareness/modules/phishing/submit-quiz",
        headers=stu_hdr,
        json={"answers": [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in ph_spec.questions]},
    ).status_code == 200

    # Switch to Demo Admin -> inspect M9 Predictive Intelligence + M9 Admin Awareness Analytics
    r_sw = client.post("/api/demo/switch-role", headers=stu_hdr, json={"role": "admin"})
    assert r_sw.status_code == 200
    adm_hdr = {"Authorization": f"Bearer {r_sw.json()['access_token']}"}

    r_pred = client.get("/api/predictions/overview?horizon_days=7&history_days=60", headers=adm_hdr)
    assert r_pred.status_code == 200
    assert r_pred.json()["is_synthetic_demo_data"] is True
    assert r_pred.json()["sufficiency"]["status"] == "sufficient"

    r_aw_adm = client.get("/api/awareness/admin/analytics", headers=adm_hdr)
    assert r_aw_adm.status_code == 200
    aw_adm = r_aw_adm.json()
    assert aw_adm["is_synthetic_demo_data"] is True
    assert aw_adm["eligible_learners"] == 20
    assert aw_adm["active_participants"] >= 11

    # Verify improved department showcase preserving PRIVACY_SMALL_GROUP_THRESHOLD = 5:
    # - CS & IT have >=5 eligible learners and >=5 respondents -> real aggregate scores visible
    # - EC, ME, BA have <5 eligible learners -> strictly privacy-suppressed even when active!
    depts_demo = {d["department_name"]: d for d in aw_adm["department_participation"]}
    assert depts_demo["Computer Science"]["eligible_learners"] == 6
    assert depts_demo["Computer Science"]["active_participants"] == 6
    assert depts_demo["Computer Science"]["privacy_suppressed"] is False
    assert depts_demo["Computer Science"]["average_score_pct"] is not None

    assert depts_demo["Information Technology"]["eligible_learners"] == 6
    assert depts_demo["Information Technology"]["active_participants"] == 5
    assert depts_demo["Information Technology"]["privacy_suppressed"] is False
    assert depts_demo["Information Technology"]["average_score_pct"] is not None

    for small_name in ("Electronics and Communication", "Mechanical Engineering", "Business Administration"):
        assert depts_demo[small_name]["privacy_suppressed"] is True
        assert depts_demo[small_name]["eligible_learners"] is None
        assert depts_demo[small_name]["active_participants"] is None
        assert depts_demo[small_name]["average_score_pct"] is None

    # Reset Demo Workspace -> restores fresh initial M9 fixture (phishing student completion wiped cleanly)
    r_rst = client.post("/api/demo/reset", headers=adm_hdr, json={"confirm": True})
    assert r_rst.status_code == 200
    rst_hdr = {"Authorization": f"Bearer {r_rst.json()['access_token']}"}
    r_sw_stu = client.post("/api/demo/switch-role", headers=rst_hdr, json={"role": "student"})
    assert r_sw_stu.status_code == 200
    r_ov_after = client.get("/api/awareness/overview", headers={"Authorization": f"Bearer {r_sw_stu.json()['access_token']}"})
    assert r_ov_after.status_code == 200
    assert r_ov_after.json()["modules_completed"] == 1

    # Expire workspace -> cleanup purges ALL demo M9 records cleanly without touching Alpha Institution
    ws = db.scalar(select(DemoWorkspace).where(DemoWorkspace.institution_id == demo_inst_id))
    assert ws is not None
    ws.expires_at = utc_now() - timedelta(hours=1)
    db.commit()

    from app.services.demo_service import cleanup_expired_demo_workspaces
    cleaned = cleanup_expired_demo_workspaces(db, limit=10)
    assert cleaned == 1
    assert db.scalar(select(func.count(AwarenessModuleProgress.id)).where(AwarenessModuleProgress.institution_id == demo_inst_id)) == 0
    assert db.scalar(select(func.count(AwarenessQuizAttempt.id)).where(AwarenessQuizAttempt.institution_id == demo_inst_id)) == 0
    assert db.get(Institution, real_alpha_id) is not None


def test_m9_alembic_upgrade_and_downgrade_roundtrip(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify 7b4e9d2c1a05 -> 9c2d4e8a1b07 -> 7b4e9d2c1a05 -> head cleanly preserves pre-existing rows."""
    from app.core.config import settings

    backend_dir = Path(__file__).resolve().parents[1]
    db_file = tmp_path / "m9_alembic_roundtrip.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    monkeypatch.setattr(settings, "DATABASE_URL", db_url)
    monkeypatch.setenv("DATABASE_URL", db_url)

    cfg = AlembicConfig(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    # 1. Initialize clean DB up to M8 revision (7b4e9d2c1a05)
    alembic_command.upgrade(cfg, "7b4e9d2c1a05")

    eng = create_engine(db_url)
    try:
        m9_tables = {
            "awareness_module_progress",
            "awareness_quiz_attempts",
            "awareness_preferences",
        }
        assert not (m9_tables & set(inspect(eng).get_table_names()))

        # Insert pre-existing institution row before applying M9 migration
        with Session(eng) as s:
            s.add(
                Institution(
                    id="inst-pre-m9",
                    name="Pre-M9 University",
                    code="PREM9",
                    email_domain="prem9.edu.example",
                    is_active=True,
                )
            )
            s.commit()
    finally:
        eng.dispose()

    # 2. Upgrade to M9 head (9c2d4e8a1b07)
    alembic_command.upgrade(cfg, "9c2d4e8a1b07")
    eng = create_engine(db_url)
    try:
        assert m9_tables.issubset(set(inspect(eng).get_table_names()))
        with eng.connect() as conn:
            preserved = conn.execute(
                text("SELECT name FROM institutions WHERE id = 'inst-pre-m9'")
            ).scalar_one()
            assert preserved == "Pre-M9 University"
    finally:
        eng.dispose()

    # 3. Downgrade back to 7b4e9d2c1a05 and verify M9 tables dropped & institution intact
    alembic_command.downgrade(cfg, "7b4e9d2c1a05")
    eng = create_engine(db_url)
    try:
        assert not (m9_tables & set(inspect(eng).get_table_names()))
        with eng.connect() as conn:
            preserved = conn.execute(
                text("SELECT name FROM institutions WHERE id = 'inst-pre-m9'")
            ).scalar_one()
            assert preserved == "Pre-M9 University"
    finally:
        eng.dispose()

    # 4. Re-upgrade to Alembic head (9c2d4e8a1b07) cleanly
    alembic_command.upgrade(cfg, "head")
    eng = create_engine(db_url)
    try:
        assert m9_tables.issubset(set(inspect(eng).get_table_names()))
    finally:
        eng.dispose()


def test_all_eight_modules_quizzes_tampering_isolation_and_concurrency(m9_aware_env: tuple) -> None:
    """Validate all 8 modules & 48 questions, block client tampering, isolate learners, and survive concurrent/race submits."""
    client, db, _insts, _depts, users = m9_aware_env
    from sqlalchemy.exc import IntegrityError
    from app.services import awareness_service

    stu_hdr = _auth(users["student_a"])
    peer_hdr = _auth(users["peers"][0])
    other_inst_hdr = _auth(users["student_b"])

    # 1. Tampering rejection: extra client score / passed / achievements fields rejected with 422
    ph_spec = MODULE_BY_SLUG["phishing"]
    ph_answers = [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in ph_spec.questions]
    tamper_res = client.post(
        "/api/awareness/modules/phishing/submit-quiz",
        headers=stu_hdr,
        json={"answers": ph_answers, "score": 6, "passed": True, "achievements": ["Campus Safety Champion"]},
    )
    assert tamper_res.status_code == 422

    # 2. Complete & pass ALL 8 modules across 48 questions cleanly, then earn Campus Safety Champion
    total_checked_q = 0
    for mod in AWARENESS_MODULES:
        detail_res = client.get(f"/api/awareness/modules/{mod.slug}", headers=stu_hdr)
        assert detail_res.status_code == 200
        q_list = detail_res.json()["questions"]
        assert len(q_list) == 6
        total_checked_q += len(q_list)
        assert client.post(f"/api/awareness/modules/{mod.slug}/complete-lesson", headers=stu_hdr).status_code == 200
        sub_res = client.post(
            f"/api/awareness/modules/{mod.slug}/submit-quiz",
            headers=stu_hdr,
            json={
                "answers": [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in mod.questions],
                "idempotency_key": f"full-pass-{mod.slug}-01",
            },
        )
        assert sub_res.status_code == 200
        s_body = sub_res.json()
        assert s_body["score"] == 6
        assert s_body["passed"] is True
        assert all(item["explanation"] for item in s_body["feedback"])

    assert total_checked_q == 48
    ov_full = client.get("/api/awareness/overview", headers=stu_hdr).json()
    assert ov_full["modules_completed"] == 8
    assert ov_full["quizzes_passed"] == 8
    assert ov_full["overall_progress_pct"] == 100.0
    assert any(a["title"] == "Campus Safety Champion" and a["earned"] is True for a in ov_full["achievements"])

    # 3.Retry retains best_score even when later practice attempt scores lower
    fail_answers = [
        {"question_id": q.id, "selected_option_id": next(o.id for o in q.options if o.id != q.correct_option_id)}
        for q in ph_spec.questions
    ]
    retry_res = client.post(
        "/api/awareness/modules/phishing/submit-quiz",
        headers=stu_hdr,
        json={"answers": fail_answers, "idempotency_key": "retry-low-score-02"},
    )
    assert retry_res.status_code == 200
    assert retry_res.json()["score"] == 0
    assert retry_res.json()["best_score"] == 6
    assert retry_res.json()["attempt_count"] == 2

    # 4. Cross-learner and cross-institution isolation: peer/Beta cannot view student_a progress or review
    for hdr_other in (peer_hdr, other_inst_hdr):
        other_mod = client.get("/api/awareness/modules/phishing", headers=hdr_other).json()
        assert other_mod["lesson_completed"] is False
        assert other_mod["attempt_count"] == 0
        assert other_mod["last_attempt_review"] is None

    # 5. Concurrent idempotency IntegrityError path cleanly recovers winning row without double-counting
    real_flush = db.flush
    triggered = {"done": False}
    peer_user = users["peers"][0]
    mfa_spec = MODULE_BY_SLUG["mfa"]
    mfa_answers = [{"question_id": q.id, "selected_option_id": q.correct_option_id} for q in mfa_spec.questions]

    # Pre-insert winning attempt directly, then force first select miss + IntegrityError race simulation cleanly
    assert client.post(
        "/api/awareness/modules/mfa/submit-quiz",
        headers=peer_hdr,
        json={"answers": mfa_answers, "idempotency_key": "race-idem-key-01"},
    ).status_code == 200

    orig_scalar = db.scalar

    def _race_scalar(stmt, *args, **kwargs):
        sql_s = str(stmt)
        if not triggered["done"] and "submission_idempotency_key" in sql_s:
            triggered["done"] = True
            return None
        return orig_scalar(stmt, *args, **kwargs)

    db.scalar = _race_scalar  # type: ignore[method-assign]
    try:
        r_race = client.post(
            "/api/awareness/modules/mfa/submit-quiz",
            headers=peer_hdr,
            json={"answers": mfa_answers, "idempotency_key": "race-idem-key-01"},
        )
    finally:
        db.scalar = orig_scalar  # type: ignore[method-assign]

    assert r_race.status_code == 200
    assert r_race.json()["duplicate_prevented"] is True
    assert r_race.json()["attempt_count"] == 1


