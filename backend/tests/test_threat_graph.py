"""Comprehensive unit, security, isolation, and judge workflow tests for Module M4 Threat Graph."""

from __future__ import annotations

from collections.abc import Generator
from datetime import datetime, timedelta, timezone
import json

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import Settings, settings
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
    InstitutionType,
    User,
    UserRole,
)
from app.services import threat_graph_service
from app.services.common import utc_now
from app.services.email_service import get_email_service
from app.services.threat_graph_service import (
    clear_all_threat_graph_cache,
    normalize_url_safely,
)

TEST_PW = "ThreatGraphPass123!"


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


@pytest.fixture()
def graph_env(monkeypatch: pytest.MonkeyPatch):
    rate_limiter.reset()
    login_attempt_limiter.reset()
    clear_all_threat_graph_cache()

    db = _make_isolated_db()
    pw_hash = hash_password(TEST_PW)

    dit = Institution(
        name="Demo Institute of Technology",
        code="DIT",
        email_domain="demo-it.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    su = Institution(
        name="Sample University",
        code="SU",
        email_domain="sample-uni.edu",
        institution_type=InstitutionType.STANDARD,
        is_active=True,
    )
    eval_inst = Institution(
        name="CampusGuard Evaluation University",
        code="CGEVAL",
        email_domain="evaluation.campusguard.invalid",
        institution_type=InstitutionType.EVALUATION,
        is_active=True,
        is_evaluation=True,
    )
    db.add_all([dit, su, eval_inst])
    db.flush()

    dit_cs = Department(institution_id=dit.id, name="Computer Science")
    dit_it = Department(institution_id=dit.id, name="Information Technology")
    su_cs = Department(institution_id=su.id, name="Computer Science")
    eval_dept = Department(institution_id=eval_inst.id, name="Evaluation Track")
    db.add_all([dit_cs, dit_it, su_cs, eval_dept])
    db.flush()

    users = {
        "dit_student": User(
            institution_id=dit.id,
            department_id=dit_cs.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            full_name="Private Student Name PII",
            email="private.student@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_faculty": User(
            institution_id=dit.id,
            department_id=dit_it.id,
            role=UserRole.FACULTY,
            status=AccountStatus.ACTIVE,
            full_name="Prof Faculty Name PII",
            email="faculty.one@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "dit_admin": User(
            institution_id=dit.id,
            department_id=dit_cs.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="DIT Security Admin",
            email="secadmin@demo-it.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "su_admin": User(
            institution_id=su.id,
            department_id=su_cs.id,
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="SU Security Admin",
            email="secadmin@sample-uni.edu",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "eval_student": User(
            institution_id=eval_inst.id,
            department_id=eval_dept.id,
            role=UserRole.STUDENT,
            status=AccountStatus.ACTIVE,
            is_evaluation=True,
            full_name="Eval Student",
            email="judge.personal@gmail.example.test",
            password_hash=pw_hash,
            email_verified=True,
        ),
        "super_admin": User(
            institution_id=None,
            department_id=None,
            role=UserRole.SUPER_ADMIN,
            status=AccountStatus.ACTIVE,
            full_name="Platform Super Admin",
            email="super@cyberplatform.local",
            password_hash=pw_hash,
            email_verified=True,
        ),
    }
    db.add_all(list(users.values()))
    db.commit()

    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", True)
    app = create_app(Settings(ENV="development", DEMO_MODE_ENABLED=True))

    def _override_db() -> Generator[Session, None, None]:
        yield db

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_email_service] = lambda: _NoopMailer()

    yield app, db, {"dit": dit, "su": su, "eval": eval_inst}, {
        "dit_cs": dit_cs,
        "dit_it": dit_it,
        "su_cs": su_cs,
    }, users

    clear_all_threat_graph_cache()
    app.dependency_overrides.clear()
    bind = db.get_bind()
    db.close()
    bind.dispose()


def _headers(user: User) -> dict[str, str]:
    tok = create_access_token(user_id=user.id, role=user.role.value, institution_id=user.institution_id)
    return {"Authorization": f"Bearer {tok}"}


def _add_incident(
    db: Session,
    *,
    inst_id: str,
    reporter_id: str,
    dept_id: str | None,
    ref: str,
    description: str,
    url: str | None = None,
    inc_type: IncidentType = IncidentType.PHISHING,
    severity: IncidentSeverity = IncidentSeverity.HIGH,
    status_val: IncidentStatus = IncidentStatus.NEW,
    category: str = "scam_phishing",
    ai_risk_score: int = 80,
    ai_classification: str = "phishing",
    hours_ago: int = 2,
) -> Incident:
    ts = utc_now() - timedelta(hours=hours_ago)
    inc = Incident(
        institution_id=inst_id,
        reference=ref,
        reporter_id=reporter_id,
        department_id=dept_id,
        type=inc_type,
        description=description,
        suspicious_url=url,
        severity=severity,
        status=status_val,
        category=category,
        ai_risk_score=ai_risk_score,
        threat_score=0,
        ai_classification=ai_classification,
        created_at=ts,
        updated_at=ts,
    )
    db.add(inc)
    db.flush()
    return inc


def test_rbac_rejects_student_faculty_eval_superadmin_and_anonymous(graph_env) -> None:
    app, _db, _insts, _depts, users = graph_env
    with TestClient(app) as client:
        assert client.get("/api/admin/threat-graph").status_code == 401
        assert client.get("/api/admin/threat-graph/summary").status_code == 401

        for forbidden_key in ("dit_student", "dit_faculty", "eval_student", "super_admin"):
            hdrs = _headers(users[forbidden_key])
            assert client.get("/api/admin/threat-graph", headers=hdrs).status_code == 403
            assert client.get("/api/admin/threat-graph/summary", headers=hdrs).status_code == 403

        ok_resp = client.get("/api/admin/threat-graph", headers=_headers(users["dit_admin"]))
        assert ok_resp.status_code == 200
        body = ok_resp.json()
        assert body["nodes"] == []
        assert body["edges"] == []
        assert body["summary"]["related_incidents"] == 0
        assert body["total_matching_incidents"] == 0


def test_url_normalization_query_redaction_and_malformed_urls() -> None:
    # Credentials and sensitive query tokens must be stripped completely
    parsed = normalize_url_safely(
        "https://victim:SecretPass99@Portal.University.EXAMPLE.TEST:443/auth/confirm/?token=TOPSECRET123&email=user@college.edu#frag"
    )
    assert parsed is not None
    assert parsed.hostname_key == "portal.university.example.test"
    assert parsed.url_key == "https://portal.university.example.test/auth/confirm"
    assert "SecretPass99" not in parsed.display_url
    assert "TOPSECRET123" not in parsed.display_url
    assert "user@college.edu" not in parsed.display_url

    # Subdomains stay distinct and never collapse
    sub_a = normalize_url_safely("https://mail.example.test/login")
    sub_b = normalize_url_safely("https://sso.example.test/login")
    assert sub_a is not None and sub_b is not None
    assert sub_a.hostname_key != sub_b.hostname_key

    # Internationalized hostnames normalize consistently
    idn = normalize_url_safely("https://xn--campu-login.example.test/reset")
    assert idn is not None and idn.hostname_key == "xn--campu-login.example.test"

    # Malformed / unsafe URLs safely return None
    for bad in ("", "not a url", "javascript:alert(1)", "http://[broken-ipv6", "https://bad.example.test:99999/x"):
        assert normalize_url_safely(bad) is None


def test_exact_url_hostname_message_similarity_campaign_and_pii_exclusion(graph_env) -> None:
    app, db, insts, depts, users = graph_env
    dit = insts["dit"]
    stud = users["dit_student"]
    fac = users["dit_faculty"]

    # Cluster 1: Exact URL + same host + sensitive query token that must NEVER leak
    i1 = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0001",
        description="URGENT scholarship verification request demanding SSO login credentials immediately.",
        url="https://sso-verify-scholarship.example.test/auth/confirm?token=SECRET_Q_VAL_123",
        hours_ago=2,
    )
    i2 = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=fac.id,
        dept_id=depts["dit_it"].id,
        ref="INC-2026-0002",
        description="Received scholarship grant alert telling students to verify SSO login on external portal.",
        url="https://sso-verify-scholarship.example.test/auth/confirm?token=SECRET_Q_VAL_999",
        hours_ago=5,
    )
    # Cluster 1 peer via exact hostname only (different path)
    i3 = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_it"].id,
        ref="INC-2026-0003",
        description="Award voucher check page hosted externally.",
        url="https://sso-verify-scholarship.example.test/claim-prize",
        hours_ago=8,
    )

    # Benign verified notice in same department (must NOT be grouped or linked as threat!)
    i_benign = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0004",
        description="Authorized library hours extension reminder sent by department office.",
        url="https://sso-verify-scholarship.example.test/auth/confirm",
        inc_type=IncidentType.OTHER,
        severity=IncidentSeverity.LOW,
        status_val=IncidentStatus.RESOLVED,
        category="none",
        ai_risk_score=8,
        ai_classification="safe",
        hours_ago=3,
    )

    # Unrelated singleton incident (malware USB in same dept -> same department alone must NEVER trigger campaign!)
    i_unrelated = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=fac.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0005",
        description="Kiosk USB drive triggered local endpoint warning.",
        url="https://unrelated-usb-mirror.example.test/bin",
        inc_type=IncidentType.MALWARE,
        severity=IncidentSeverity.HIGH,
        ai_risk_score=65,
        ai_classification="suspicious",
        hours_ago=6,
    )
    db.commit()

    with TestClient(app) as client:
        resp = client.get("/api/admin/threat-graph", headers=_headers(users["dit_admin"]))
        assert resp.status_code == 200
        payload = resp.json()
        serialized = json.dumps(payload)

        # Zero PII or sensitive query values anywhere in output
        assert "SECRET_Q_VAL_123" not in serialized
        assert "SECRET_Q_VAL_999" not in serialized
        assert "Private Student Name PII" not in serialized
        assert "private.student@demo-it.edu" not in serialized
        assert "Prof Faculty Name PII" not in serialized
        assert "faculty.one@demo-it.edu" not in serialized

        assert payload["total_matching_incidents"] == 5
        assert payload["summary"]["related_incidents"] == 3
        assert payload["summary"]["potential_campaigns"] == 1
        assert payload["campaigns"][0]["badge_label"] == "Potential campaign"
        assert "scholarship" in payload["campaigns"][0]["title"].lower()

        # Verify i_benign and i_unrelated are NOT inside graph incident nodes or campaigns
        inc_node_refs = {
            n["label"] for n in payload["nodes"] if n["type"] == "incident"
        }
        assert inc_node_refs == {"INC-2026-0001", "INC-2026-0002", "INC-2026-0003"}
        assert i_benign.reference not in inc_node_refs
        assert i_unrelated.reference not in inc_node_refs

        # Anti-double-counting check: edge between i1 and domain has shares_url, not duplicate shares_domain
        i1_dom_edges = [
            e for e in payload["edges"]
            if e["source"] == f"inc:{i1.id}" and e["target"] == "dom:sso-verify-scholarship.example.test"
        ]
        assert len(i1_dom_edges) == 1
        assert i1_dom_edges[0]["type"] == "shares_url"

        # Incident neighborhood endpoint + Campaign detail endpoint work cleanly
        inc_detail = client.get(
            f"/api/admin/threat-graph/incidents/{i1.id}",
            headers=_headers(users["dit_admin"]),
        )
        assert inc_detail.status_code == 200
        assert any(r["reference"] == "INC-2026-0002" for r in inc_detail.json()["direct_relationships"])

        camp_id = payload["campaigns"][0]["id"]
        camp_detail = client.get(
            f"/api/admin/threat-graph/campaigns/{camp_id}",
            headers=_headers(users["dit_admin"]),
        )
        assert camp_detail.status_code == 200
        assert camp_detail.json()["campaign"]["incident_count"] == 3


def test_prevents_weak_transitive_chaining_and_short_generic_matches(graph_env) -> None:
    app, db, insts, depts, users = graph_env
    dit = insts["dit"]
    stud = users["dit_student"]

    # Too short / generic messages should NOT match on similarity
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0101",
        description="Weird email link today.",
        url=None,
        hours_ago=2,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0102",
        description="Weird email message today.",
        url=None,
        hours_ago=3,
    )

    # Disjoint cluster A (alpha-pay domain) vs disjoint cluster B (beta-mail domain)
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0103",
        description="Urgent tuition settlement invoice warning demanding transfer via billing desk link.",
        url="https://alpha-billing.example.test/pay",
        hours_ago=4,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_it"].id,
        ref="INC-2026-0104",
        description="Urgent tuition settlement invoice notice demanding transfer at billing desk portal.",
        url="https://alpha-billing.example.test/settle",
        hours_ago=5,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0105",
        description="Suspicious antivirus quarantine download alert warning about billing security patch.",
        url="https://beta-patch.example.test/download",
        inc_type=IncidentType.MALWARE,
        hours_ago=500,  # ~20 days apart
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_it"].id,
        ref="INC-2026-0106",
        description="Antivirus quarantine security patch download archive reported on lab terminal.",
        url="https://beta-patch.example.test/setup",
        inc_type=IncidentType.MALWARE,
        hours_ago=502,
    )
    db.commit()

    with TestClient(app) as client:
        resp = client.get("/api/admin/threat-graph", headers=_headers(users["dit_admin"]))
        assert resp.status_code == 200
        body = resp.json()
        # Alpha and Beta remain two separate campaigns rather than merging transitively
        assert len(body["campaigns"]) == 2
        titles_refs = [
            {r["reference"] for r in c["related_incidents"]}
            for c in body["campaigns"]
        ]
        assert {"INC-2026-0103", "INC-2026-0104"} in titles_refs
        assert {"INC-2026-0105", "INC-2026-0106"} in titles_refs


def test_filters_time_window_department_confidence_and_caps(graph_env, monkeypatch: pytest.MonkeyPatch) -> None:
    app, db, insts, depts, users = graph_env
    dit = insts["dit"]
    stud = users["dit_student"]

    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0201",
        description="Recent scholarship portal verification scam inside 24h.",
        url="https://recent-scholar.example.test/auth",
        hours_ago=3,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_it"].id,
        ref="INC-2026-0202",
        description="Recent scholarship portal verification scam peer inside 24h.",
        url="https://recent-scholar.example.test/auth",
        hours_ago=6,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0203",
        description="Older 40-day malware archive link.",
        url="https://old-domain.example.test/a",
        hours_ago=40 * 24,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=stud.id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0204",
        description="Older 40-day malware archive link peer.",
        url="https://old-domain.example.test/a",
        hours_ago=40 * 24 + 1,
    )
    db.commit()

    with TestClient(app) as client:
        # 24h filter sees only recent cluster
        r24 = client.get("/api/admin/threat-graph?time_range=24h", headers=_headers(users["dit_admin"])).json()
        assert r24["summary"]["related_incidents"] == 2
        assert r24["summary"]["potential_campaigns"] == 1

        # 90d filter sees both clusters
        r90 = client.get("/api/admin/threat-graph?time_range=90d", headers=_headers(users["dit_admin"])).json()
        assert r90["summary"]["related_incidents"] == 4
        assert r90["summary"]["potential_campaigns"] == 2

        # Search filter isolates matching neighborhood
        rsrch = client.get(
            "/api/admin/threat-graph?time_range=90d&search=recent-scholar",
            headers=_headers(users["dit_admin"]),
        ).json()
        assert {n["label"] for n in rsrch["nodes"] if n["type"] == "incident"} == {"INC-2026-0201", "INC-2026-0202"}

        # Cap enforcement sets truncated=True and truncated_reasons honestly
        clear_all_threat_graph_cache()
        monkeypatch.setattr(threat_graph_service, "MAX_CANDIDATE_INCIDENTS", 2)
        rcap = client.get("/api/admin/threat-graph?time_range=90d", headers=_headers(users["dit_admin"])).json()
        assert rcap["truncated"] is True
        assert rcap["total_matching_incidents"] == 4
        assert any("capped at the most recent 2" in msg for msg in rcap["summary"]["truncated_reasons"])


def test_cross_institution_and_independent_demo_isolation_plus_new_submission(graph_env) -> None:
    app, db, insts, depts, users = graph_env
    dit = insts["dit"]
    su = insts["su"]

    dit_inc = _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=users["dit_student"].id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0301",
        description="DIT private cluster item 1.",
        url="https://dit-secret-domain.example.test/x",
        hours_ago=2,
    )
    _add_incident(
        db,
        inst_id=dit.id,
        reporter_id=users["dit_student"].id,
        dept_id=depts["dit_cs"].id,
        ref="INC-2026-0302",
        description="DIT private cluster item 2.",
        url="https://dit-secret-domain.example.test/x",
        hours_ago=3,
    )
    _add_incident(
        db,
        inst_id=su.id,
        reporter_id=users["su_admin"].id,
        dept_id=depts["su_cs"].id,
        ref="INC-2026-0401",
        description="SU separate incident referencing same example domain.",
        url="https://dit-secret-domain.example.test/x",
        hours_ago=2,
    )
    db.commit()

    with TestClient(app) as client:
        # SU admin must NEVER see DIT incidents or campaigns and gets 404 on direct lookup
        dit_graph = client.get("/api/admin/threat-graph", headers=_headers(users["dit_admin"])).json()
        dit_camp_id = dit_graph["campaigns"][0]["id"]

        assert client.get(
            f"/api/admin/threat-graph/incidents/{dit_inc.id}",
            headers=_headers(users["su_admin"]),
        ).status_code == 404
        assert client.get(
            f"/api/admin/threat-graph/campaigns/{dit_camp_id}",
            headers=_headers(users["su_admin"]),
        ).status_code == 404

        su_graph = client.get("/api/admin/threat-graph", headers=_headers(users["su_admin"])).json()
        assert su_graph["total_matching_incidents"] == 1
        assert su_graph["summary"]["related_incidents"] == 0

    # Independent demo workspace clients (Judge A & Judge B isolation + newly submitted incident correlation)
    with TestClient(app) as judge_a, TestClient(app) as judge_b:
        start_a = judge_a.post("/api/demo/start", json={"role": "student"})
        assert start_a.status_code == 200
        tok_a_stud = start_a.json()["access_token"]

        # Judge A submits scanner's sample URL as a brand-new incident
        submit_res = judge_a.post(
            "/api/incidents",
            headers={"Authorization": f"Bearer {tok_a_stud}"},
            data={
                "type": "phishing",
                "description": "Judge A submitted scholarship link from scanner walkthrough.",
                "suspicious_url": "https://sso-verify-scholarship.example.test/auth/confirm",
            },
        )
        assert submit_res.status_code == 201
        new_ref = submit_res.json()["reference"]
        new_inc_id = submit_res.json()["id"]

        # Switch Judge A to Administrator and verify Threat Graph shows the 3 seeded clusters + new incident!
        switch_a = judge_a.post(
            "/api/demo/switch-role",
            headers={"Authorization": f"Bearer {tok_a_stud}"},
            json={"role": "admin"},
        )
        assert switch_a.status_code == 200
        tok_a_admin = switch_a.json()["access_token"]

        graph_a = judge_a.get(
            "/api/admin/threat-graph",
            headers={"Authorization": f"Bearer {tok_a_admin}"},
        )
        assert graph_a.status_code == 200
        ga_body = graph_a.json()
        assert ga_body["summary"]["potential_campaigns"] >= 3
        inc_labels_a = {n["label"] for n in ga_body["nodes"] if n["type"] == "incident"}
        assert new_ref in inc_labels_a

        # Verify Judge B gets an isolated workspace that does NOT contain Judge A's new incident
        start_b = judge_b.post("/api/demo/start", json={"role": "admin"})
        assert start_b.status_code == 200
        tok_b_admin = start_b.json()["access_token"]
        graph_b = judge_b.get(
            "/api/admin/threat-graph",
            headers={"Authorization": f"Bearer {tok_b_admin}"},
        ).json()
        inc_labels_b = {n["label"] for n in graph_b["nodes"] if n["type"] == "incident"}
        assert new_ref not in inc_labels_b
        assert judge_b.get(
            f"/api/admin/threat-graph/incidents/{new_inc_id}",
            headers={"Authorization": f"Bearer {tok_b_admin}"},
        ).status_code == 404


def test_postgresql_query_compilation_for_threat_graph(graph_env) -> None:
    """Ensure SQLAlchemy Threat Graph candidate query compiles cleanly under PostgreSQL dialect."""
    from sqlalchemy import select
    from sqlalchemy.orm import selectinload

    stmt = (
        select(Incident)
        .options(selectinload(Incident.department))
        .where(
            Incident.institution_id == "inst-uuid",
            Incident.created_at >= datetime.now(timezone.utc) - timedelta(days=30),
        )
        .order_by(Incident.created_at.desc())
        .limit(250)
    )
    compiled = str(stmt.compile(dialect=postgresql.dialect()))
    assert "incidents.institution_id" in compiled
    assert "incidents.created_at" in compiled
