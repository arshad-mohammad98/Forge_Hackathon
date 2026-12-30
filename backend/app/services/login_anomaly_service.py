"""Login anomaly detection engine combining rule detectors with Isolation Forest.

SAFETY & POLICY INVARIANTS:
- Read-only telemetry evaluation on ``login_history`` plus advisory ``login_anomalies``.
- NEVER lock, suspend, or mutate user account statuses automatically.
- High anomaly scores (>= 70) only raise in-app admin notifications + audit logs
  so an authorized administrator can review and decide actions.
- All queries and outputs remain strictly scoped per institution.

SCORING FORMULA:
- ``rule_score = min(100, sum(signal["severity_weight"] for signal in rule_signals))``
- When fewer than ``MIN_IF_SAMPLE_DAYS`` (10) per-user-per-day aggregates exist in
  the institution's history, rules alone determine the score:
  ``anomaly_score = rule_score``.
- When ``>= MIN_IF_SAMPLE_DAYS`` aggregates exist, an ``IsolationForest`` (fixed
  ``random_state=42``) scores ``[failure_rate, distinct_ips, hour_spread, attempts]``
  per ``(user_key, utc_date)`` and maps its ``decision_function`` output via:
  ``if_risk = clamp(round(50.0 - decision * 160.0), 0, 100)``.
  - If ``rule_score > 0``:
    ``anomaly_score = clamp(round(0.80 * rule_score + 0.20 * if_risk), 0, 100)``.
  - If ``rule_score == 0`` and ``if_risk >= 75``:
    advisory ``ML_ISOLATION_FOREST_DAILY`` is raised with ``round(0.75 * if_risk)``.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_institution_record
from app.models import (
    AccountStatus,
    AnomalyStatus,
    Institution,
    LoginAnomaly,
    LoginHistory,
    NotificationType,
    User,
    UserRole,
)
from app.schemas.security import (
    AnomalySignalItem,
    LoginAnomalyItem,
    LoginAnomalyReviewRequest,
    LoginAnomalyScanResponse,
    LoginAnomalySummaryResponse,
    PaginatedLoginAnomaliesResponse,
    SignalCountItem,
)
from app.services import notification_service
from app.services.common import ensure_utc, utc_now, write_audit_log

logger = logging.getLogger(__name__)

MIN_IF_SAMPLE_DAYS = 10
IF_CONTAMINATION = 0.10
IF_RANDOM_STATE = 42

CRITICAL_ALERT_THRESHOLD = 70
DEDUP_WINDOW_SECONDS = 3600  # 1 hour

# Transparent rule detector weights (0-100 scale)
WEIGHT_BRUTE_FORCE = 75
WEIGHT_PASSWORD_SPRAY = 80
WEIGHT_SUCCESS_AFTER_FAILURES = 65
WEIGHT_MULTI_IPS_SHORT = 60
WEIGHT_NEW_IP = 35
WEIGHT_UNUSUAL_HOUR = 35

BRUTE_FORCE_WINDOW = timedelta(minutes=10)
BRUTE_FORCE_THRESHOLD = 5

PASSWORD_SPRAY_WINDOW = timedelta(minutes=15)
PASSWORD_SPRAY_THRESHOLD = 4

SUCCESS_AFTER_FAILURES_WINDOW = timedelta(minutes=30)
SUCCESS_AFTER_FAILURES_THRESHOLD = 3

NEW_IP_MIN_PRIOR_SUCCESSES = 5
UNUSUAL_HOUR_MIN_PRIOR_SUCCESSES = 5
UNUSUAL_HOUR_MIN_DISTANCE_HOURS = 5

MULTI_IP_WINDOW = timedelta(minutes=60)
MULTI_IP_THRESHOLD = 3


def _clamp_score(value: float) -> int:
    return max(0, min(100, int(round(value))))


def _circular_hour_distance(h1: int, h2: int) -> int:
    diff = abs(h1 - h2)
    return min(diff, 24 - diff)


def _user_identity_key(user_id: str | None, email_attempted: str) -> tuple[str, str]:
    if user_id is not None:
        return ("user", user_id)
    return ("email", email_attempted.strip().lower())


def _extract_email_domain(email: str) -> str:
    _, _, domain = email.strip().lower().partition("@")
    return domain


def evaluate_attempt_rules(
    attempt: LoginHistory,
    *,
    resolved_user_id: str | None,
    institution_rows: list[LoginHistory],
    prior_user_successes: list[LoginHistory],
) -> list[dict[str, Any]]:
    """Run all 6 transparent rule detectors against a single LoginHistory event."""
    ts = ensure_utc(attempt.created_at)
    email = attempt.email_attempted.strip().lower()
    signals: list[dict[str, Any]] = []

    # 1. >= 5 failed logins for one account within 10 minutes.
    if not attempt.success:
        bf_cutoff = ts - BRUTE_FORCE_WINDOW
        recent_failures = [
            row
            for row in institution_rows
            if not row.success
            and row.email_attempted.strip().lower() == email
            and bf_cutoff <= ensure_utc(row.created_at) <= ts
        ]
        if len(recent_failures) >= BRUTE_FORCE_THRESHOLD:
            signals.append(
                {
                    "code": "LOGIN_BRUTE_FORCE_ACCOUNT",
                    "label": "Repeated failed logins for one account",
                    "severity_weight": WEIGHT_BRUTE_FORCE,
                    "evidence": (
                        f"{len(recent_failures)} failed login attempts for this account within 10 minutes."
                    ),
                }
            )

    # 2. Password spraying: one IP trying >= 4 distinct emails within 15 minutes.
    if attempt.ip_address:
        spray_cutoff = ts - PASSWORD_SPRAY_WINDOW
        distinct_emails = {
            row.email_attempted.strip().lower()
            for row in institution_rows
            if row.ip_address == attempt.ip_address
            and spray_cutoff <= ensure_utc(row.created_at) <= ts
        }
        if len(distinct_emails) >= PASSWORD_SPRAY_THRESHOLD:
            signals.append(
                {
                    "code": "LOGIN_PASSWORD_SPRAY",
                    "label": "Single IP trying multiple distinct accounts",
                    "severity_weight": WEIGHT_PASSWORD_SPRAY,
                    "evidence": (
                        f"IP {attempt.ip_address} attempted {len(distinct_emails)} distinct accounts within 15 minutes."
                    ),
                }
            )

    # 3. Successful login immediately following multiple recent failures.
    if attempt.success:
        fail_cutoff = ts - SUCCESS_AFTER_FAILURES_WINDOW
        prior_failures = [
            row
            for row in institution_rows
            if not row.success
            and row.email_attempted.strip().lower() == email
            and fail_cutoff <= ensure_utc(row.created_at) <= ts
        ]
        if len(prior_failures) >= SUCCESS_AFTER_FAILURES_THRESHOLD:
            signals.append(
                {
                    "code": "LOGIN_SUCCESS_AFTER_FAILURES",
                    "label": "Successful login after repeated failures",
                    "severity_weight": WEIGHT_SUCCESS_AFTER_FAILURES,
                    "evidence": (
                        f"Account succeeded after {len(prior_failures)} failed attempts in the preceding 30 minutes."
                    ),
                }
            )

    # 4 & 5. New IP and unusual UTC hour checks (only after >= 5 prior successful logins).
    if attempt.success and len(prior_user_successes) >= NEW_IP_MIN_PRIOR_SUCCESSES:
        seen_ips = {
            row.ip_address for row in prior_user_successes if row.ip_address
        }
        if attempt.ip_address and seen_ips and attempt.ip_address not in seen_ips:
            signals.append(
                {
                    "code": "LOGIN_NEW_IP",
                    "label": "Login from previously unseen IP address",
                    "severity_weight": WEIGHT_NEW_IP,
                    "evidence": (
                        f"Successful login from {attempt.ip_address} never observed in {len(prior_user_successes)} prior logins."
                    ),
                }
            )

        prior_hours = [ensure_utc(row.created_at).hour for row in prior_user_successes]
        min_distance = min(
            _circular_hour_distance(ts.hour, prev_hour) for prev_hour in prior_hours
        )
        if min_distance >= UNUSUAL_HOUR_MIN_DISTANCE_HOURS:
            signals.append(
                {
                    "code": "LOGIN_UNUSUAL_HOUR",
                    "label": "Login at unusual hour for this user",
                    "severity_weight": WEIGHT_UNUSUAL_HOUR,
                    "evidence": (
                        f"Login at {ts.hour:02d}:00 UTC is {min_distance}h away from user's historical login hours."
                    ),
                }
            )

    # 6. Many distinct IPs for one user in a short 60-minute window.
    multi_cutoff = ts - MULTI_IP_WINDOW
    user_key = _user_identity_key(resolved_user_id, email)
    recent_ips = {
        row.ip_address
        for row in institution_rows
        if row.ip_address
        and multi_cutoff <= ensure_utc(row.created_at) <= ts
        and _user_identity_key(row.user_id, row.email_attempted) == user_key
    }
    if len(recent_ips) >= MULTI_IP_THRESHOLD:
        signals.append(
            {
                "code": "LOGIN_MULTIPLE_IPS_SHORT_WINDOW",
                "label": "Multiple distinct IPs in short window",
                "severity_weight": WEIGHT_MULTI_IPS_SHORT,
                "evidence": (
                    f"{len(recent_ips)} distinct IP addresses observed for this account within 60 minutes."
                ),
            }
        )

    return signals


def _compute_daily_isolation_forest_scores(
    rows: list[LoginHistory],
    *,
    email_to_user: dict[str, User],
) -> tuple[dict[tuple[tuple[str, str], date], float], bool]:
    """Compute per-user, per-day anomaly risks via IsolationForest if data suffices."""
    grouped: dict[tuple[tuple[str, str], date], list[LoginHistory]] = defaultdict(list)
    for row in rows:
        email = row.email_attempted.strip().lower()
        resolved_uid = row.user_id or (
            email_to_user[email].id if email in email_to_user else None
        )
        key = (_user_identity_key(resolved_uid, email), ensure_utc(row.created_at).date())
        grouped[key].append(row)

    if len(grouped) < MIN_IF_SAMPLE_DAYS:
        return {}, False

    import numpy as np
    from sklearn.ensemble import IsolationForest

    keys = sorted(grouped.keys(), key=lambda item: (item[0], item[1]))
    features: list[list[float]] = []
    for key in keys:
        day_rows = grouped[key]
        attempts = len(day_rows)
        failures = sum(1 for r in day_rows if not r.success)
        failure_rate = failures / attempts if attempts else 0.0
        distinct_ips = len({r.ip_address for r in day_rows if r.ip_address})
        hours = [ensure_utc(r.created_at).hour for r in day_rows]
        hour_spread = float(max(hours) - min(hours)) if len(hours) > 1 else 0.0
        features.append([failure_rate, float(distinct_ips), hour_spread, float(attempts)])

    matrix = np.asarray(features, dtype=np.float64)
    model = IsolationForest(
        contamination=IF_CONTAMINATION,
        random_state=IF_RANDOM_STATE,
    )
    model.fit(matrix)
    decisions = model.decision_function(matrix)

    scores: dict[tuple[tuple[str, str], date], float] = {}
    for idx, key in enumerate(keys):
        # Negative IsolationForest decision values indicate outliers; scale to 0..100.
        scores[key] = float(_clamp_score(50.0 - float(decisions[idx]) * 160.0))
    return scores, True


def combine_anomaly_score(
    rule_signals: list[dict[str, Any]],
    *,
    if_risk: float | None,
) -> tuple[int, list[dict[str, Any]]]:
    """Combine rule signal weights and optional Isolation Forest score (0..100)."""
    signals = list(rule_signals)
    rule_score = min(100, sum(int(sig["severity_weight"]) for sig in signals))

    if if_risk is None:
        return rule_score, signals

    if rule_score > 0:
        combined = _clamp_score(0.80 * rule_score + 0.20 * if_risk)
        if if_risk >= 65.0:
            signals.append(
                {
                    "code": "ML_ISOLATION_FOREST_DAILY",
                    "label": "Daily behavior outlier (Isolation Forest)",
                    "severity_weight": 0,
                    "evidence": (
                        f"Daily login aggregate deviated from baseline (IF risk {int(round(if_risk))}/100)."
                    ),
                }
            )
        return combined, signals

    if if_risk >= 75.0:
        advisory_score = _clamp_score(0.75 * if_risk)
        signals.append(
            {
                "code": "ML_ISOLATION_FOREST_DAILY",
                "label": "Daily behavior outlier (Isolation Forest)",
                "severity_weight": advisory_score,
                "evidence": (
                    f"Daily login aggregate deviated strongly from baseline (IF risk {int(round(if_risk))}/100)."
                ),
            }
        )
        return advisory_score, signals

    return 0, []


def _extract_spray_ip(signals: list[dict[str, Any]]) -> str | None:
    for sig in signals:
        if sig.get("code") == "LOGIN_PASSWORD_SPRAY":
            evidence = str(sig.get("evidence", ""))
            if evidence.startswith("IP "):
                parts = evidence.split(" ", 2)
                if len(parts) >= 2:
                    return parts[1]
    return None


def _is_duplicate_open_anomaly(
    open_anomalies: list[LoginAnomaly],
    *,
    user_id: str | None,
    email_attempted: str,
    detected_at: datetime,
    new_signals: list[dict[str, Any]],
) -> bool:
    """Return True if open anomaly already covers the user/signal within 1 hour."""
    new_codes = {str(sig["code"]) for sig in new_signals if sig.get("severity_weight", 0) > 0}
    if not new_codes:
        new_codes = {str(sig["code"]) for sig in new_signals}
    new_spray_ip = _extract_spray_ip(new_signals)
    normalized_email = email_attempted.strip().lower()

    for existing in open_anomalies:
        if existing.status != AnomalyStatus.OPEN:
            continue
        delta = abs((ensure_utc(existing.detected_at) - detected_at).total_seconds())
        if delta > DEDUP_WINDOW_SECONDS:
            continue

        existing_codes = {str(sig.get("code")) for sig in (existing.signals or [])}

        # Deduplicate password spray from the same IP within the same institution within 1 hour.
        if (
            new_spray_ip is not None
            and "LOGIN_PASSWORD_SPRAY" in new_codes
            and "LOGIN_PASSWORD_SPRAY" in existing_codes
            and _extract_spray_ip(existing.signals or []) == new_spray_ip
            and new_codes <= existing_codes
        ):
            return True

        same_user = (
            existing.user_id == user_id
            if (user_id is not None and existing.user_id is not None)
            else existing.email_attempted.strip().lower() == normalized_email
        )
        if same_user and new_codes <= existing_codes:
            return True

    return False


def _notify_critical_login_anomaly(
    db: Session,
    *,
    anomaly: LoginAnomaly,
    signal_codes: list[str],
) -> int:
    """Alert active institution admins without mutating account status or leaking secrets."""
    admin_ids = list(
        db.scalars(
            select(User.id).where(
                User.institution_id == anomaly.institution_id,
                User.role == UserRole.ADMIN,
                User.status == AccountStatus.ACTIVE,
                User.email_verified.is_(True),
            )
        ).all()
    )
    sent = 0
    for admin_id in admin_ids:
        notification_service.create_notification(
            db,
            institution_id=anomaly.institution_id,
            user_id=admin_id,
            notification_type=NotificationType.CRITICAL_ALERT,
            title=f"Critical login anomaly (score {anomaly.anomaly_score})",
            body=(
                f"Suspicious authentication pattern ({', '.join(signal_codes[:3])}) "
                "flagged for administrator review."
            ),
            link="/app/network",
        )
        sent += 1
    return sent


def _persist_anomaly(
    db: Session,
    *,
    institution_id: str,
    user_id: str | None,
    email_attempted: str,
    anomaly_score: int,
    signals: list[dict[str, Any]],
    detected_at: datetime,
    actor_user_id: str | None,
    ip_address: str | None,
) -> tuple[LoginAnomaly, int]:
    anomaly = LoginAnomaly(
        institution_id=institution_id,
        user_id=user_id,
        email_attempted=email_attempted.strip().lower(),
        anomaly_score=anomaly_score,
        signals=signals,
        status=AnomalyStatus.OPEN,
        detected_at=detected_at,
    )
    db.add(anomaly)
    db.flush()

    signal_codes = [str(sig["code"]) for sig in signals]
    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor_user_id,
        action="security.login_anomaly_detected",
        entity_type="login_anomaly",
        entity_id=anomaly.id,
        metadata={
            "anomaly_score": anomaly_score,
            "signal_codes": signal_codes,
            "user_id": user_id,
            "critical_alert": anomaly_score >= CRITICAL_ALERT_THRESHOLD,
        },
        ip_address=ip_address,
    )

    alerts_sent = 0
    if anomaly_score >= CRITICAL_ALERT_THRESHOLD:
        alerts_sent = _notify_critical_login_anomaly(
            db,
            anomaly=anomaly,
            signal_codes=signal_codes,
        )
    return anomaly, alerts_sent


def _load_institution_identity_maps(
    db: Session,
    institution_id: str,
) -> tuple[Institution | None, dict[str, User], set[str]]:
    inst = db.get(Institution, institution_id)
    users = list(
        db.scalars(select(User).where(User.institution_id == institution_id)).all()
    )
    email_to_user = {u.email.strip().lower(): u for u in users}
    inst_user_ids = {u.id for u in users}
    return inst, email_to_user, inst_user_ids


def _row_belongs_to_institution(
    row: LoginHistory,
    *,
    inst: Institution,
    email_to_user: dict[str, User],
    inst_user_ids: set[str],
) -> tuple[bool, str | None]:
    email = row.email_attempted.strip().lower()
    if row.user_id is not None:
        if row.user_id in inst_user_ids:
            return True, row.user_id
        return False, None

    if email in email_to_user:
        return True, email_to_user[email].id

    if _extract_email_domain(email) == inst.email_domain.strip().lower():
        return True, None
    return False, None


def evaluate_recent_login_attempt(db: Session, *, attempt_id: str) -> None:
    """Evaluate fast rule detectors immediately after recording a login attempt.

    Uses rules only (no Isolation Forest refit on the hot path) and never raises
    or alters authentication outcome or account status.
    """
    attempt = db.get(LoginHistory, attempt_id)
    if attempt is None:
        return

    email = attempt.email_attempted.strip().lower()
    user: User | None = (
        db.get(User, attempt.user_id)
        if attempt.user_id is not None
        else db.scalar(select(User).where(User.email == email))
    )

    institution_id: str | None = user.institution_id if user else None
    resolved_user_id: str | None = user.id if user else None

    if institution_id is None:
        if user is not None and user.role == UserRole.SUPER_ADMIN:
            return
        domain = _extract_email_domain(email)
        if not domain:
            return
        inst = db.scalar(select(Institution).where(Institution.email_domain == domain))
        if inst is None:
            return
        institution_id = inst.id

    inst, email_to_user, inst_user_ids = _load_institution_identity_maps(db, institution_id)
    if inst is None:
        return

    ts = ensure_utc(attempt.created_at)
    window_start = ts - timedelta(minutes=60)
    inst_domain = inst.email_domain.strip().lower()
    tenant_filter = (
        or_(
            LoginHistory.user_id.in_(inst_user_ids),
            LoginHistory.email_attempted.ilike(f"%@{inst_domain}"),
        )
        if inst_user_ids
        else LoginHistory.email_attempted.ilike(f"%@{inst_domain}")
    )
    candidate_rows = list(
        db.scalars(
            select(LoginHistory)
            .where(
                LoginHistory.created_at >= window_start,
                LoginHistory.created_at <= ts,
                tenant_filter,
            )
            .order_by(LoginHistory.created_at.asc())
        ).all()
    )
    inst_window_rows = [
        row
        for row in candidate_rows
        if _row_belongs_to_institution(
            row,
            inst=inst,
            email_to_user=email_to_user,
            inst_user_ids=inst_user_ids,
        )[0]
    ]

    prior_successes: list[LoginHistory] = []
    if resolved_user_id is not None:
        prior_successes = list(
            db.scalars(
                select(LoginHistory)
                .where(
                    LoginHistory.user_id == resolved_user_id,
                    LoginHistory.success.is_(True),
                    LoginHistory.created_at < ts,
                )
                .order_by(LoginHistory.created_at.desc())
                .limit(100)
            ).all()
        )
        prior_successes.reverse()

    rule_signals = evaluate_attempt_rules(
        attempt,
        resolved_user_id=resolved_user_id,
        institution_rows=inst_window_rows,
        prior_user_successes=prior_successes,
    )
    if not rule_signals:
        return

    score, combined_signals = combine_anomaly_score(rule_signals, if_risk=None)
    if score <= 0:
        return

    open_anomalies = list(
        db.scalars(
            select(LoginAnomaly).where(
                LoginAnomaly.institution_id == institution_id,
                LoginAnomaly.status == AnomalyStatus.OPEN,
                LoginAnomaly.detected_at >= ts - timedelta(seconds=DEDUP_WINDOW_SECONDS),
            )
        ).all()
    )
    if _is_duplicate_open_anomaly(
        open_anomalies,
        user_id=resolved_user_id,
        email_attempted=email,
        detected_at=ts,
        new_signals=combined_signals,
    ):
        return

    _persist_anomaly(
        db,
        institution_id=institution_id,
        user_id=resolved_user_id,
        email_attempted=email,
        anomaly_score=score,
        signals=combined_signals,
        detected_at=ts,
        actor_user_id=None,
        ip_address=attempt.ip_address,
    )
    db.commit()


def run_batch_login_anomaly_scan(
    db: Session,
    *,
    institution_id: str,
    actor: User,
    lookback_days: int = 30,
    ip_address: str | None = None,
) -> LoginAnomalyScanResponse:
    """Scan institution login history with rule detectors + daily Isolation Forest."""
    inst, email_to_user, inst_user_ids = _load_institution_identity_maps(db, institution_id)
    if inst is None:
        return LoginAnomalyScanResponse(
            scanned_attempts=0,
            anomalies_created=0,
            critical_alerts_sent=0,
            used_isolation_forest=False,
            message="Institution not found.",
        )

    now = utc_now()
    cutoff = now - timedelta(days=lookback_days)

    # Load all login_history chronologically so prior_successes baseline is accurate.
    all_rows = list(
        db.scalars(
            select(LoginHistory).order_by(LoginHistory.created_at.asc())
        ).all()
    )

    inst_rows: list[tuple[LoginHistory, str | None]] = []
    for row in all_rows:
        belongs, resolved_uid = _row_belongs_to_institution(
            row,
            inst=inst,
            email_to_user=email_to_user,
            inst_user_ids=inst_user_ids,
        )
        if belongs:
            inst_rows.append((row, resolved_uid))

    inst_only_rows = [row for row, _ in inst_rows]
    scan_rows = [
        (row, uid) for row, uid in inst_rows if ensure_utc(row.created_at) >= cutoff
    ]

    if_scores, used_if = _compute_daily_isolation_forest_scores(
        [row for row, _ in scan_rows] if len(scan_rows) >= MIN_IF_SAMPLE_DAYS else inst_only_rows,
        email_to_user=email_to_user,
    )

    open_anomalies = list(
        db.scalars(
            select(LoginAnomaly).where(
                LoginAnomaly.institution_id == institution_id,
                LoginAnomaly.status == AnomalyStatus.OPEN,
            )
        ).all()
    )

    # Track prior successful logins incrementally per resolved user.
    prior_success_by_user: dict[str, list[LoginHistory]] = defaultdict(list)
    for row, uid in inst_rows:
        if ensure_utc(row.created_at) < cutoff and row.success and uid is not None:
            prior_success_by_user[uid].append(row)

    anomalies_created = 0
    critical_alerts_sent = 0

    for attempt, resolved_uid in scan_rows:
        ts = ensure_utc(attempt.created_at)
        email = attempt.email_attempted.strip().lower()
        prior_successes = (
            prior_success_by_user[resolved_uid] if resolved_uid is not None else []
        )

        # Restrict sliding-window context to the previous 60 minutes for speed & purity.
        window_start = ts - MULTI_IP_WINDOW
        window_rows = [
            row
            for row in inst_only_rows
            if window_start <= ensure_utc(row.created_at) <= ts
        ]
        rule_signals = evaluate_attempt_rules(
            attempt,
            resolved_user_id=resolved_uid,
            institution_rows=window_rows,
            prior_user_successes=prior_successes,
        )

        if attempt.success and resolved_uid is not None:
            prior_success_by_user[resolved_uid].append(attempt)

        if_key = (_user_identity_key(resolved_uid, email), ts.date())
        if_risk = if_scores.get(if_key) if used_if else None
        score, combined_signals = combine_anomaly_score(rule_signals, if_risk=if_risk)
        if score <= 0 or not combined_signals:
            continue

        if _is_duplicate_open_anomaly(
            open_anomalies,
            user_id=resolved_uid,
            email_attempted=email,
            detected_at=ts,
            new_signals=combined_signals,
        ):
            continue

        created, sent = _persist_anomaly(
            db,
            institution_id=institution_id,
            user_id=resolved_uid,
            email_attempted=email,
            anomaly_score=score,
            signals=combined_signals,
            detected_at=ts,
            actor_user_id=actor.id,
            ip_address=attempt.ip_address,
        )
        open_anomalies.append(created)
        anomalies_created += 1
        critical_alerts_sent += sent

    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor.id,
        action="security.login_anomaly_scan",
        entity_type="institution",
        entity_id=institution_id,
        metadata={
            "lookback_days": lookback_days,
            "scanned_attempts": len(scan_rows),
            "anomalies_created": anomalies_created,
            "used_isolation_forest": used_if,
        },
        ip_address=ip_address,
    )
    db.commit()

    return LoginAnomalyScanResponse(
        scanned_attempts=len(scan_rows),
        anomalies_created=anomalies_created,
        critical_alerts_sent=critical_alerts_sent,
        used_isolation_forest=used_if,
        message=(
            f"Scanned {len(scan_rows)} login attempts; flagged {anomalies_created} anomalies "
            f"({'rules + Isolation Forest' if used_if else 'rules only due to limited history'})."
        ),
    )


def _to_item(row: LoginAnomaly) -> LoginAnomalyItem:
    return LoginAnomalyItem(
        id=row.id,
        institution_id=row.institution_id,
        user_id=row.user_id,
        user_name=row.user.full_name if row.user else None,
        email_attempted=row.email_attempted,
        anomaly_score=row.anomaly_score,
        signals=[AnomalySignalItem.model_validate(s) for s in (row.signals or [])],
        status=row.status,
        detected_at=row.detected_at,
        reviewed_by=row.reviewed_by,
        reviewer_name=row.reviewer.full_name if row.reviewer else None,
        reviewed_at=row.reviewed_at,
        review_note=row.review_note,
    )


def list_login_anomalies(
    db: Session,
    *,
    institution_id: str,
    status_filter: AnomalyStatus | None,
    min_score: int | None,
    date_from: datetime | None,
    date_to: datetime | None,
    limit: int,
    offset: int,
) -> PaginatedLoginAnomaliesResponse:
    """List login anomalies strictly scoped to the admin's institution."""
    filters = [LoginAnomaly.institution_id == institution_id]
    if status_filter is not None:
        filters.append(LoginAnomaly.status == status_filter)
    if min_score is not None:
        filters.append(LoginAnomaly.anomaly_score >= min_score)
    if date_from is not None:
        filters.append(LoginAnomaly.detected_at >= ensure_utc(date_from))
    if date_to is not None:
        filters.append(LoginAnomaly.detected_at <= ensure_utc(date_to))

    total = db.scalar(select(func.count(LoginAnomaly.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(LoginAnomaly)
            .options(joinedload(LoginAnomaly.user), joinedload(LoginAnomaly.reviewer))
            .where(*filters)
            .order_by(LoginAnomaly.detected_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )
    return PaginatedLoginAnomaliesResponse(
        items=[_to_item(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


def review_login_anomaly(
    db: Session,
    *,
    anomaly_id: str,
    actor: User,
    institution_scope: str | None,
    payload: LoginAnomalyReviewRequest,
    ip_address: str | None,
) -> LoginAnomalyItem:
    """Mark an institution login anomaly as reviewed or dismissed and audit it."""
    record = db.scalar(
        select(LoginAnomaly)
        .options(joinedload(LoginAnomaly.user), joinedload(LoginAnomaly.reviewer))
        .where(LoginAnomaly.id == anomaly_id)
    )
    anomaly = require_institution_record(
        record,
        institution_scope,
        detail="Login anomaly not found.",
    )
    previous_status = anomaly.status.value
    anomaly.status = payload.status
    anomaly.reviewed_by = actor.id
    anomaly.reviewed_at = utc_now()
    anomaly.review_note = payload.note

    write_audit_log(
        db,
        institution_id=anomaly.institution_id,
        actor_user_id=actor.id,
        action="security.login_anomaly_reviewed",
        entity_type="login_anomaly",
        entity_id=anomaly.id,
        metadata={
            "previous_status": previous_status,
            "new_status": payload.status.value,
            "anomaly_score": anomaly.anomaly_score,
            "has_note": payload.note is not None,
        },
        ip_address=ip_address,
    )
    db.commit()

    refreshed = db.scalar(
        select(LoginAnomaly)
        .options(joinedload(LoginAnomaly.user), joinedload(LoginAnomaly.reviewer))
        .where(LoginAnomaly.id == anomaly.id)
    )
    assert refreshed is not None
    return _to_item(refreshed)


def get_login_anomaly_summary(
    db: Session,
    *,
    institution_id: str,
    days: int = 30,
) -> LoginAnomalySummaryResponse:
    """Aggregate trailing anomaly counts by status and signal code for an institution."""
    cutoff = utc_now() - timedelta(days=days)
    rows = list(
        db.scalars(
            select(LoginAnomaly).where(
                LoginAnomaly.institution_id == institution_id,
                LoginAnomaly.detected_at >= cutoff,
            )
        ).all()
    )

    by_status: dict[str, int] = {status_val.value: 0 for status_val in AnomalyStatus}
    signal_counts: dict[str, int] = defaultdict(int)
    high_risk_count = 0

    for row in rows:
        by_status[row.status.value] = by_status.get(row.status.value, 0) + 1
        if row.anomaly_score >= CRITICAL_ALERT_THRESHOLD:
            high_risk_count += 1
        for sig in row.signals or []:
            code = str(sig.get("code", "UNKNOWN"))
            signal_counts[code] += 1

    by_signal = [
        SignalCountItem(code=code, count=count)
        for code, count in sorted(
            signal_counts.items(),
            key=lambda item: (-item[1], item[0]),
        )
    ]
    return LoginAnomalySummaryResponse(
        days=days,
        total=len(rows),
        high_risk_count=high_risk_count,
        by_status=by_status,
        by_signal=by_signal,
    )
