"""Module M9 Statistical Forecasting & Department Attention Intelligence service.

SCIENTIFIC & ETHICAL BOUNDARIES:
- Operates strictly on institution-scoped daily aggregated submission counts.
- Never forecasts individual attackers, specific future cyberattacks, or specific users.
- Zero future-data leakage: chronological walk-forward backtesting fits candidate models
  exclusively on prefix observations `series[:t]` before predicting held-out `t..`.
- Enforces justified minimum history thresholds before emitting any forecast or residual range.
- Compares candidate models cleanly against a 7-day seasonal naive baseline (parsimony gate).
- Prevents negative predictions via strict `max(0.0, y_hat)` clamping.
- Qualifies historical error bands cleanly as illustrative residual ranges (not formal CIs).
- Judge Demo workspaces (`is_demo=True`) evaluate deterministic isolated synthetic series in memory
  with visible `"Synthetic Demo Observations"` labels, never contaminating real tenant analytics.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta, timezone
import hashlib
import math
import threading
import time
from typing import Sequence

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Department, Incident, IncidentSeverity, IncidentStatus, IncidentType, Institution, User
from app.schemas.predictions import (
    AwarenessPriorityItem,
    CandidateModelEvaluation,
    CategoryForecastSlice,
    DataSufficiencyCheck,
    DepartmentAttentionSummary,
    FacultyDepartmentPredictionsResponse,
    ForecastBacktestSummary,
    ForecastPoint,
    PredictionOverviewResponse,
)
from app.services import analytics_service
from app.services.common import ensure_utc, plural_count, utc_now

MIN_DAYS_FOR_7D = 14
MIN_INCIDENTS_FOR_7D = 7
MIN_ACTIVE_DAYS_FOR_7D = 4

MIN_DAYS_FOR_30D = 45
MIN_INCIDENTS_FOR_30D = 20
MIN_ACTIVE_DAYS_FOR_30D = 8

PREDICTIONS_CACHE_TTL_SECONDS = 30.0
PREDICTIONS_CACHE_MAX_ENTRIES = 64
_PREDICTIONS_LOCK = threading.Lock()
_PREDICTIONS_CACHE: dict[tuple[int, str, int, int], tuple[float, PredictionOverviewResponse]] = {}


def invalidate_institution_predictions_cache(institution_id: str | None) -> None:
    """Evict cached statistical forecasts for one institution."""
    if not institution_id:
        return
    with _PREDICTIONS_LOCK:
        for k in [k for k in _PREDICTIONS_CACHE if k[1] == institution_id]:
            _PREDICTIONS_CACHE.pop(k, None)


def clear_all_predictions_cache() -> None:
    """Clear all cached forecast responses (for tests)."""
    with _PREDICTIONS_LOCK:
        _PREDICTIONS_CACHE.clear()

_CATEGORY_LABELS: dict[IncidentType, str] = {
    IncidentType.PHISHING: "Phishing & suspicious links",
    IncidentType.SUSPICIOUS_LOGIN: "Suspicious login & MFA alerts",
    IncidentType.MALWARE: "Malware & risky downloads",
    IncidentType.DATA_EXPOSURE: "Credential / data exposure",
    IncidentType.OTHER: "Payment scam & other reports",
}

_SENSITIVE_CATEGORY_AWARENESS_MAP: dict[IncidentType, tuple[str, str]] = {
    IncidentType.PHISHING: ("phishing", "Recognizing phishing messages"),
    IncidentType.SUSPICIOUS_LOGIN: ("mfa", "Multi-factor authentication"),
    IncidentType.MALWARE: ("wifi_device_safety", "Public Wi-Fi and device safety"),
    IncidentType.DATA_EXPOSURE: ("passwords", "Safe password practices"),
    IncidentType.OTHER: ("upi_payments", "Safe online payments and UPI awareness"),
}


# ---------------------------------------------------------------------------
# Pure deterministic time-series forecasting primitives
# ---------------------------------------------------------------------------


def _linear_quantile(sorted_vals: Sequence[float], q: float) -> float:
    """Compute linear-interpolated empirical quantile over non-empty sorted residuals."""
    n = len(sorted_vals)
    if n == 0:
        return 0.0
    if n == 1:
        return float(sorted_vals[0])
    pos = max(0.0, min(1.0, q)) * (n - 1)
    lo_idx = int(math.floor(pos))
    hi_idx = min(n - 1, lo_idx + 1)
    frac = pos - lo_idx
    return float(sorted_vals[lo_idx]) * (1.0 - frac) + float(sorted_vals[hi_idx]) * frac


def _mae(actuals: Sequence[float], preds: Sequence[float]) -> float:
    if not actuals:
        return 0.0
    return sum(abs(a - p) for a, p in zip(actuals, preds)) / len(actuals)


def _rmse(actuals: Sequence[float], preds: Sequence[float]) -> float:
    if not actuals:
        return 0.0
    return math.sqrt(sum((a - p) ** 2 for a, p in zip(actuals, preds)) / len(actuals))


def _forecast_seasonal_naive(train: Sequence[float], steps: int) -> list[float]:
    n = len(train)
    if n == 0:
        return [0.0] * steps
    if n >= 7:
        week_slice = train[-7:]
        return [max(0.0, float(week_slice[(k - 1) % 7])) for k in range(1, steps + 1)]
    avg = max(0.0, sum(train) / n)
    return [avg] * steps


def _forecast_moving_average_7d(train: Sequence[float], steps: int) -> list[float]:
    if not train:
        return [0.0] * steps
    tail = train[-7:] if len(train) >= 7 else train
    mean_val = max(0.0, sum(tail) / len(tail))
    return [mean_val] * steps


def _forecast_exp_smoothing(train: Sequence[float], steps: int) -> list[float]:
    """Single exponential smoothing selecting alpha strictly inside the training prefix."""
    n = len(train)
    if n == 0:
        return [0.0] * steps
    if n == 1:
        val = max(0.0, float(train[0]))
        return [val] * steps

    best_alpha = 0.35
    best_in_prefix_mae = float("inf")
    for alpha in (0.2, 0.35, 0.5):
        level = float(train[0])
        err_sum = 0.0
        for i in range(1, n):
            err_sum += abs(float(train[i]) - level)
            level = alpha * float(train[i]) + (1.0 - alpha) * level
        in_mae = err_sum / (n - 1)
        if in_mae < best_in_prefix_mae:
            best_in_prefix_mae = in_mae
            best_alpha = alpha

    final_level = float(train[0])
    for i in range(1, n):
        final_level = best_alpha * float(train[i]) + (1.0 - best_alpha) * final_level
    val = max(0.0, final_level)
    return [val] * steps


def _forecast_damped_trend(train: Sequence[float], steps: int) -> list[float]:
    """Regularized linear regression over <=28 trailing days with 0.90 damping factor."""
    window = [float(v) for v in (train[-28:] if len(train) >= 28 else train)]
    m = len(window)
    if m == 0:
        return [0.0] * steps
    if m < 3:
        mean_val = max(0.0, sum(window) / m)
        return [mean_val] * steps

    mean_x = (m - 1) / 2.0
    mean_y = sum(window) / m
    denom = sum((i - mean_x) ** 2 for i in range(m))
    if denom <= 1e-9:
        return [max(0.0, mean_y)] * steps
    numer = sum((i - mean_x) * (window[i] - mean_y) for i in range(m))
    raw_slope = numer / denom
    # Shrink slope safely on noisy low-volume series
    slope = raw_slope * 0.55
    base_end = max(0.0, mean_y + slope * ((m - 1) - mean_x))

    preds: list[float] = []
    accum_step = 0.0
    for k in range(1, steps + 1):
        accum_step += 0.85 ** (k - 1)
        preds.append(max(0.0, base_end + slope * accum_step))
    return preds


_CANDIDATE_SPECS: tuple[tuple[str, str, object, str, str], ...] = (
    (
        "seasonal_naive_7d",
        "7-day seasonal naive baseline",
        _forecast_seasonal_naive,
        "y_hat(t + k) = max(0, y(t + k - 7)) repeating weekly campus rhythm",
        "Assumes next week repeats the prior week directly; sensitive to single-week holidays.",
    ),
    (
        "moving_average_7d",
        "7-day trailing moving average",
        _forecast_moving_average_7d,
        "y_hat(t + k) = max(0, mean(y[t-6..t])) smoothing daily spikes",
        "Produces flat estimates that lag sharp multi-week shifts and smooth out weekday dips.",
    ),
    (
        "exp_smoothing",
        "Simple exponential smoothing (SES)",
        _forecast_exp_smoothing,
        "L_t = alpha * y_t + (1 - alpha) * L_{t-1}, alpha fitted strictly on training prefix",
        "Reacts faster to recent shifts than unweighted averages but does not model day-of-week cycles.",
    ),
    (
        "damped_trend_regression",
        "Damped trailing linear trend",
        _forecast_damped_trend,
        "OLS slope fitted on trailing <=28 days with 0.55 shrinkage and 0.85^k step damping",
        "Assumes gradual linear momentum; clamped non-negative and damped to prevent overshoot.",
    ),
)


def evaluate_statistical_forecast(
    *,
    dates: Sequence[date],
    counts: Sequence[int],
    horizon_days: int,
) -> tuple[
    DataSufficiencyCheck,
    list[ForecastPoint],
    ForecastBacktestSummary | None,
    float | None,
    float | None,
    bool,
    str,
]:
    """Run threshold check, leakage-free rolling backtesting, and horizon forecast cleanly."""
    assert len(dates) == len(counts)
    n = len(counts)
    total_inc = sum(counts)
    active_days = sum(1 for c in counts if c > 0)

    req_days = MIN_DAYS_FOR_30D if horizon_days == 30 else MIN_DAYS_FOR_7D
    req_inc = MIN_INCIDENTS_FOR_30D if horizon_days == 30 else MIN_INCIDENTS_FOR_7D
    req_active = MIN_ACTIVE_DAYS_FOR_30D if horizon_days == 30 else MIN_ACTIVE_DAYS_FOR_7D

    thirty_day_supported = (
        n >= MIN_DAYS_FOR_30D
        and total_inc >= MIN_INCIDENTS_FOR_30D
        and active_days >= MIN_ACTIVE_DAYS_FOR_30D
    )

    is_sufficient = n >= req_days and total_inc >= req_inc and active_days >= req_active

    history_points = [
        ForecastPoint(
            date=d.isoformat(),
            label=d.strftime("%b %d"),
            is_forecast=False,
            observed_count=int(c),
        )
        for d, c in zip(dates, counts)
    ]

    if not is_sufficient:
        reasons: list[str] = []
        if n < req_days:
            reasons.append(f"{n}/{req_days} daily history points observed")
        if total_inc < req_inc:
            reasons.append(f"{total_inc}/{req_inc} total submitted incidents")
        if active_days < req_active:
            reasons.append(f"{active_days}/{req_active} non-zero reporting days")
        explanation = (
            f"Forecast withheld for the {horizon_days}-day horizon due to insufficient history ("
            + "; ".join(reasons)
            + "). CampusGuard does not fabricate trend estimates or accuracy scores when data is below threshold."
        )
        return (
            DataSufficiencyCheck(
                status="insufficient",
                days_observed=n,
                days_required=req_days,
                incidents_observed=total_inc,
                incidents_required=req_inc,
                active_days_observed=active_days,
                active_days_required=req_active,
                explanation=explanation,
            ),
            history_points,
            None,
            None,
            None,
            thirty_day_supported,
            "Additional reporting days and incidents are required before generating reliable forecasts.",
        )

    sufficiency = DataSufficiencyCheck(
        status="sufficient",
        days_observed=n,
        days_required=req_days,
        incidents_observed=total_inc,
        incidents_required=req_inc,
        active_days_observed=active_days,
        active_days_required=req_active,
        explanation=(
            f"Verified {n} days and {total_inc} total observations across {active_days} active days, "
            f"satisfying minimum thresholds for {horizon_days}-day statistical evaluation."
        ),
    )

    # Walk-forward chronological rolling evaluation matched to the requested horizon (zero leakage)
    eval_horizon = 30 if horizon_days == 30 else 7
    min_train = 14 if eval_horizon == 30 else 7
    max_origins = 15
    earliest_origin = max(min_train, n - eval_horizon - (max_origins - 1))
    last_origin = n - eval_horizon
    origins = list(range(earliest_origin, last_origin + 1))
    float_series = [float(c) for c in counts]

    eval_records: dict[str, dict[str, object]] = {}
    for key, label, fn, formula_desc, limits in _CANDIDATE_SPECS:
        actual_vals: list[float] = []
        pred_vals: list[float] = []
        residuals: list[float] = []
        residuals_by_step: dict[int, list[float]] = {s: [] for s in range(1, eval_horizon + 1)}
        for origin in origins:
            train_prefix = float_series[:origin]
            f_preds = fn(train_prefix, eval_horizon)  # type: ignore[operator]
            for step_idx in range(eval_horizon):
                actual = float_series[origin + step_idx]
                pred = max(0.0, float(f_preds[step_idx]))
                resid = actual - pred
                actual_vals.append(actual)
                pred_vals.append(pred)
                residuals.append(resid)
                residuals_by_step[step_idx + 1].append(resid)

        eval_records[key] = {
            "key": key,
            "label": label,
            "fn": fn,
            "formula": formula_desc,
            "limits": limits,
            "mae": round(_mae(actual_vals, pred_vals), 3),
            "rmse": round(_rmse(actual_vals, pred_vals), 3),
            "residuals": residuals,
            "residuals_by_step": residuals_by_step,
            "n_points": len(actual_vals),
        }

    baseline = eval_records["seasonal_naive_7d"]
    baseline_mae = float(baseline["mae"])
    baseline_rmse = float(baseline["rmse"])

    # Parsimonious model selection: only replace baseline if out-of-sample MAE beats baseline cleanly (> 0.02 gain)
    selected_key = "seasonal_naive_7d"
    best_mae = baseline_mae
    best_rmse = baseline_rmse
    for key, rec in eval_records.items():
        if key == "seasonal_naive_7d":
            continue
        cand_mae = float(rec["mae"])
        cand_rmse = float(rec["rmse"])
        if cand_mae < best_mae - 0.02 or (
            abs(cand_mae - best_mae) <= 1e-6 and cand_rmse < best_rmse - 0.02
        ):
            selected_key = key
            best_mae = cand_mae
            best_rmse = cand_rmse

    candidates: list[CandidateModelEvaluation] = []
    for key, _, _, _, _ in _CANDIDATE_SPECS:
        rec = eval_records[key]
        c_mae = float(rec["mae"])
        candidates.append(
            CandidateModelEvaluation(
                model_key=key,
                model_label=str(rec["label"]),
                mae=round(c_mae, 2),
                rmse=round(float(rec["rmse"]), 2),
                beats_baseline=(key != "seasonal_naive_7d" and c_mae < baseline_mae - 0.02),
                selected=(key == selected_key),
                formula_summary=str(rec["formula"]),
                limitations=str(rec["limits"]),
            )
        )

    winner = eval_records[selected_key]
    winner_fn = winner["fn"]
    future_preds = winner_fn(float_series, horizon_days)  # type: ignore[operator]

    # Prefer empirical horizon-specific residual quantiles (p15/p85) when >=10 samples exist per step;
    # fall back cleanly to empirical RMS scaling when holdout origin count is small (<10).
    winner_resids: list[float] = list(winner["residuals"])  # type: ignore[arg-type]
    winner_step_resids: dict[int, list[float]] = dict(winner["residuals_by_step"])  # type: ignore[arg-type]
    if len(winner_resids) >= 5:
        resid_rms = math.sqrt(sum(r * r for r in winner_resids) / len(winner_resids))
    else:
        resid_rms = float(winner["rmse"])

    empirical_steps_used = 0
    last_date = dates[-1]
    forecast_points: list[ForecastPoint] = []
    for lead in range(1, horizon_days + 1):
        d = last_date + timedelta(days=lead)
        y_hat = round(max(0.0, float(future_preds[lead - 1])), 2)
        step_list = sorted(winner_step_resids.get(lead, ()))
        if len(step_list) >= 10:
            err_lo = min(0.0, _linear_quantile(step_list, 0.15))
            err_hi = max(0.0, _linear_quantile(step_list, 0.85))
            lo: float | None = round(max(0.0, y_hat + err_lo), 2)
            hi: float | None = round(max(y_hat, y_hat + err_hi), 2)
            empirical_steps_used += 1
        elif resid_rms > 0:
            spread = round(0.85 * resid_rms * math.sqrt(min(lead, eval_horizon)), 2)
            lo = round(max(0.0, y_hat - spread), 2)
            hi = round(y_hat + spread, 2)
        else:
            lo = None
            hi = None
        forecast_points.append(
            ForecastPoint(
                date=d.isoformat(),
                label=d.strftime("%b %d"),
                is_forecast=True,
                predicted_count=y_hat,
                lower_bound=lo,
                upper_bound=hi,
            )
        )

    mae_improvement = (
        round(((baseline_mae - best_mae) / baseline_mae) * 100.0, 1)
        if baseline_mae > 1e-6 and selected_key != "seasonal_naive_7d"
        else None
    )
    if selected_key == "seasonal_naive_7d":
        rationale = (
            f"Retained the 7-day seasonal naive baseline (MAE {baseline_mae:.2f}) across {eval_horizon}-day "
            "evaluation horizons because no more complex candidate demonstrated >0.02 out-of-sample MAE reduction."
        )
    else:
        rationale = (
            f"Selected {winner['label']} (MAE {best_mae:.2f} vs naive baseline MAE {baseline_mae:.2f}, "
            f"{mae_improvement}% lower holdout error across {winner['n_points']} evaluated {eval_horizon}-day steps)."
        )

    if empirical_steps_used == horizon_days:
        uncertainty_text = (
            f"Shaded upper/lower bounds reflect empirical 15th–85th percentile residuals observed at each exact "
            f"{eval_horizon}-day lead step across {len(origins)} chronological splits (illustrative only; not a calibrated confidence interval)."
        )
    else:
        uncertainty_text = (
            f"Shaded upper/lower range uses empirical RMS dispersion (0.85 × RMS × sqrt(min(lead, {eval_horizon}))) "
            f"because <10 per-step splits existed at this horizon (illustrative only; not a formal confidence interval)."
        )

    backtest = ForecastBacktestSummary(
        evaluation_method=(
            f"Chronological walk-forward holdout across {len(origins)} origin cutoffs at exact {eval_horizon}-day horizons "
            "(strictly prefix-fitted; zero future-data leakage)"
        ),
        holdout_origin_count=len(origins),
        total_evaluated_points=int(winner["n_points"]),
        naive_baseline_mae=round(baseline_mae, 2),
        naive_baseline_rmse=round(baseline_rmse, 2),
        selected_model_key=selected_key,
        selected_model_label=str(winner["label"]),
        selected_model_mae=round(best_mae, 2),
        selected_model_rmse=round(best_rmse, 2),
        mae_improvement_pct=mae_improvement,
        selection_rationale=rationale,
        uncertainty_disclaimer=uncertainty_text,
        candidates=candidates,
    )

    next_7d_est = round(
        sum(float(p.predicted_count or 0.0) for p in forecast_points[:7]),
        2,
    )
    next_30d_est = (
        round(sum(float(p.predicted_count or 0.0) for p in forecast_points[:30]), 2)
        if horizon_days == 30 and thirty_day_supported
        else None
    )

    if thirty_day_supported and horizon_days == 30 and next_30d_est is not None:
        summary_text = (
            f"Based on available reporting history ({n} days, {total_inc} incidents), approximately "
            f"{round(next_30d_est)} incident reports are estimated over the next 30 days "
            f"(about {round(next_7d_est)} in the next 7 days) using {winner['label']}."
        )
    else:
        summary_text = (
            f"Based on available reporting history ({n} days, {total_inc} incidents), approximately "
            f"{round(next_7d_est)} incident reports are estimated next week using {winner['label']}."
        )

    return (
        sufficiency,
        history_points + forecast_points,
        backtest,
        next_7d_est,
        next_30d_est,
        thirty_day_supported,
        summary_text,
    )


# ---------------------------------------------------------------------------
# Deterministic isolated demo synthetic baseline series generator
# ---------------------------------------------------------------------------


def _synthetic_demo_daily_counts(
    *,
    institution_id: str,
    dates: Sequence[date],
    live_counts: Counter[date],
) -> list[int]:
    """Generate deterministic, reproducible synthetic campus daily observations in memory for Demo Mode."""
    seed_bytes = hashlib.sha256(institution_id.encode("utf-8")).digest()
    offset = seed_bytes[0] % 3
    counts: list[int] = []
    n = len(dates)
    for idx, d in enumerate(dates):
        # Realistic weekday academic rhythm + gentle recent phishing/exam-season rise, never raw live tenant bleed
        wd = d.weekday()
        base = 2 if wd < 5 else 1
        seasonal_bump = 1 if wd in (1, 3) else 0
        recent_bump = 1 if idx >= n - 14 and ((idx + offset) % 2 == 0) else 0
        jitter = (seed_bytes[(idx + offset) % len(seed_bytes)] % 2) if wd < 5 else 0
        synthetic_val = max(0, base + seasonal_bump + recent_bump + jitter - (1 if wd == 6 else 0))
        # Reflect newly submitted live demo incidents on the most recent day without polluting real DB rows
        if idx == n - 1:
            synthetic_val += live_counts.get(d, 0)
        counts.append(synthetic_val)
    return counts


# ---------------------------------------------------------------------------
# Service entry points for Admin & Faculty endpoints
# ---------------------------------------------------------------------------


def _build_awareness_priorities(
    *,
    cat_slices: Sequence[CategoryForecastSlice],
    open_backlog_total: int,
) -> list[AwarenessPriorityItem]:
    priorities: list[AwarenessPriorityItem] = []
    top_categories = sorted(
        cat_slices,
        key=lambda c: (c.recent_count + max(0, c.change_delta)),
        reverse=True,
    )
    seen_slugs: set[str] = set()
    for slice_item in top_categories:
        if slice_item.recent_count == 0:
            continue
        inc_type = IncidentType(slice_item.category)
        slug, title = _SENSITIVE_CATEGORY_AWARENESS_MAP[inc_type]
        if slug in seen_slugs:
            continue
        seen_slugs.add(slug)
        prio = "high" if slice_item.share_pct >= 30.0 or slice_item.change_delta >= 2 else "medium"
        priorities.append(
            AwarenessPriorityItem(
                module_slug=slug,
                module_title=title,
                priority=prio,
                rationale=(
                    f"{slice_item.label} represents {slice_item.share_pct:.0f}% of recent reporting "
                    f"({slice_item.recent_count} recent vs {slice_item.previous_count} prior)."
                ),
                data_basis=f"Observed {slice_item.category} category share",
            )
        )
        if len(priorities) >= 3:
            break

    if open_backlog_total > 0 and "incident_reporting" not in seen_slugs:
        priorities.append(
            AwarenessPriorityItem(
                module_slug="incident_reporting",
                module_title="Reporting suspicious campus activity",
                priority="routine",
                rationale=(
                    f"{open_backlog_total} open incident reports underscore the value of concise initial "
                    "URL/message evidence when students submit alerts."
                ),
                data_basis="Institution unresolved queue summary",
            )
        )

    if not priorities:
        priorities.append(
            AwarenessPriorityItem(
                module_slug="phishing",
                module_title="Recognizing phishing messages",
                priority="routine",
                rationale=(
                    "Baseline preventive training recommended across campus departments even during low-volume periods."
                ),
                data_basis="Preventive campus cybersecurity baseline",
            )
        )
    return priorities


def get_admin_predictions_overview(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    horizon_days: int = 7,
    history_days: int = 60,
) -> PredictionOverviewResponse:
    """Return authorized institution-scoped statistical forecast, department indicators, and priorities."""
    horizon = 30 if horizon_days == 30 else 7
    hist_window = history_days if history_days in (30, 60, 90, 180) else 60

    bind_id = id(db.get_bind())
    cache_key = (bind_id, institution_id, horizon, hist_window)
    now_mono = time.monotonic()
    with _PREDICTIONS_LOCK:
        cached_entry = _PREDICTIONS_CACHE.get(cache_key)
        if cached_entry is not None:
            cached_at, cached_payload = cached_entry
            if now_mono - cached_at <= PREDICTIONS_CACHE_TTL_SECONDS:
                return cached_payload
            _PREDICTIONS_CACHE.pop(cache_key, None)

    inst = db.get(Institution, institution_id)
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    tz_name, tz = analytics_service._resolve_timezone(None)
    now_utc = utc_now()
    today_local = ensure_utc(now_utc).astimezone(tz).date()
    # Exclude today's unfinished calendar day from model fitting and backtest evaluation
    last_complete_date = today_local - timedelta(days=1)
    requested_start_local = last_complete_date - timedelta(days=hist_window - 1)

    inc_rows = db.execute(
        select(
            Incident.type,
            Incident.severity,
            Incident.status,
            Incident.department_id,
            Incident.created_at,
        ).where(Incident.institution_id == institution_id)
    ).all()

    daily_map: Counter[date] = Counter()
    recent_cat: Counter[IncidentType] = Counter()
    prev_cat: Counter[IncidentType] = Counter()
    open_backlog_total = 0
    today_partial_observed = 0
    earliest_inc_local: date | None = None

    recent_cutoff = today_local - timedelta(days=29)
    prev_cutoff = recent_cutoff - timedelta(days=30)

    for i_type, _sev, st, _dept_id, created_at in inc_rows:
        if created_at is None:
            continue
        local_d = ensure_utc(created_at).astimezone(tz).date()
        if earliest_inc_local is None or local_d < earliest_inc_local:
            earliest_inc_local = local_d
        if local_d == today_local:
            today_partial_observed += 1
        elif requested_start_local <= local_d <= last_complete_date:
            daily_map[local_d] += 1
        if recent_cutoff <= local_d <= today_local:
            recent_cat[i_type] += 1
        elif prev_cutoff <= local_d < recent_cutoff:
            prev_cat[i_type] += 1
        if st in (IncidentStatus.NEW, IncidentStatus.UNDER_REVIEW, IncidentStatus.INVESTIGATING):
            open_backlog_total += 1

    if inst.is_demo:
        dates = [
            requested_start_local + timedelta(days=i) for i in range(hist_window)
        ]
        counts = _synthetic_demo_daily_counts(
            institution_id=institution_id,
            dates=dates,
            live_counts=daily_map,
        )
        data_source_label = "Synthetic Demo Observations (CampusGuard Demo University)"
    else:
        inst_created_local = ensure_utc(inst.created_at).astimezone(tz).date()
        monitoring_start = (
            min(inst_created_local, earliest_inc_local)
            if earliest_inc_local is not None
            else inst_created_local
        )
        effective_start = max(requested_start_local, monitoring_start)
        if effective_start <= last_complete_date:
            num_days = (last_complete_date - effective_start).days + 1
            dates = [effective_start + timedelta(days=i) for i in range(num_days)]
            counts = [daily_map.get(d, 0) for d in dates]
        else:
            dates = [last_complete_date]
            counts = [0]
        data_source_label = f"Observed Institutional Reporting History ({inst.name})"

    (
        sufficiency,
        series,
        backtest,
        next_7d_est,
        next_30d_est,
        thirty_day_supported,
        summary_text,
    ) = evaluate_statistical_forecast(
        dates=dates,
        counts=counts,
        horizon_days=horizon,
    )

    recent_7d = sum(counts[-7:])
    prev_7d = sum(counts[-14:-7]) if len(counts) >= 14 else sum(counts[:-7])

    total_recent_cat = sum(recent_cat.values())
    cat_slices: list[CategoryForecastSlice] = []
    emerging_trends: list[str] = []
    for t in IncidentType:
        rc = recent_cat.get(t, 0)
        pc = prev_cat.get(t, 0)
        delta = rc - pc
        share = round((rc / total_recent_cat) * 100.0, 1) if total_recent_cat > 0 else 0.0
        direction: str = "increasing" if delta >= 2 else ("decreasing" if delta <= -2 else "steady")
        label = _CATEGORY_LABELS[t]
        cat_slices.append(
            CategoryForecastSlice(
                category=t.value,
                label=label,
                recent_count=rc,
                previous_count=pc,
                share_pct=share,
                change_delta=delta,
                trend_direction=direction,  # type: ignore[arg-type]
            )
        )
        if delta >= 2:
            emerging_trends.append(
                f"{label} increased by +{plural_count(delta, 'report')} over the last 30 days ({rc} vs {pc} prior)."
            )

    if not emerging_trends:
        emerging_trends.append(
            "No sharp category-level spike (+2 or more reports vs prior 30 days) detected in the recent window."
        )

    # Reuse M6 Analytics department prioritization with privacy threshold
    m6_bundle = analytics_service.build_analytics_bundle(
        db,
        actor=actor,
        institution_id=institution_id,
        date_range="30d",
        granularity="day",
        use_ai_summary=False,
    )
    dept_indicators: list[DepartmentAttentionSummary] = []
    for d in m6_bundle.departments.departments:
        tot_hist = d.report_count + d.previous_period_reports
        rep_suff = "sufficient" if tot_hist >= 4 else ("limited" if tot_hist >= 1 else "none")
        privacy_note = (
            f"Headcount shown ({d.active_member_count} members, >= {analytics_service.PRIVACY_SMALL_GROUP_THRESHOLD} privacy threshold)."
            if d.active_member_count is not None
            else f"Headcount suppressed (< {analytics_service.PRIVACY_SMALL_GROUP_THRESHOLD} privacy threshold); report-based weighting applied."
        )
        dept_indicators.append(
            DepartmentAttentionSummary(
                department_id=d.department_id,
                department_name=d.department_name,
                attention_score=d.attention_score,
                attention_level=d.attention_label,
                recent_reports=d.report_count,
                previous_reports=d.previous_period_reports,
                delta_label=d.trend_label,
                unresolved_open=d.open_count,
                high_critical_open=d.open_high_critical_count,
                population_basis=d.population_basis,  # type: ignore[arg-type]
                active_members_count=d.active_member_count,
                privacy_note=privacy_note,
                reporting_sufficiency=rep_suff,  # type: ignore[arg-type]
                contributing_factors=[
                    f"{f.label}: {f.detail}" for f in d.contributing_factors[:3]
                ]
                or ["Zero open unresolved backlog in period."],
                limitations=(
                    "Indicators reflect reported incident volume and triage backlog only. "
                    "Higher reporting frequently indicates proactive user awareness rather than higher compromise rates."
                ),
            )
        )

    awareness_priorities = _build_awareness_priorities(
        cat_slices=cat_slices,
        open_backlog_total=open_backlog_total,
    )

    thirty_note = (
        f"30-day statistical horizon satisfied (>={MIN_DAYS_FOR_30D} complete days, "
        f">={MIN_INCIDENTS_FOR_30D} reports, >={MIN_ACTIVE_DAYS_FOR_30D} active days)."
        if thirty_day_supported
        else (
            f"Validated 30-day forecasts require >={MIN_DAYS_FOR_30D} complete historical days "
            f"(>=14-day warmup + 30-day holdout), >={MIN_INCIDENTS_FOR_30D} reports, and >={MIN_ACTIVE_DAYS_FOR_30D} active days."
        )
    )

    response = PredictionOverviewResponse(
        generated_at=now_utc,
        timezone=tz_name,
        horizon_days=horizon,
        history_days=hist_window,
        is_synthetic_demo_data=bool(inst.is_demo),
        data_source_label=data_source_label,
        methodology_disclaimer=(
            "Statistical estimates evaluate complete trailing calendar days in institutional reporting timezone "
            f"({tz_name}), excluding today's partial day ({plural_count(today_partial_observed, 'report')} on {today_local.isoformat()}) "
            "and pre-onboarding dates, via zero-leakage walk-forward holdout."
        ),
        non_attack_prediction_notice=(
            "Forecasts estimate expected incident report submission volume for administrative readiness planning only; "
            "they never predict specific future cyberattacks, attackers, or compromised accounts."
        ),
        sufficiency=sufficiency,
        thirty_day_supported=thirty_day_supported,
        thirty_day_note=thirty_note,
        today_partial_observed=today_partial_observed,
        today_local_date=today_local.isoformat(),
        next_7d_estimate=next_7d_est,
        next_30d_estimate=next_30d_est,
        recent_7d_observed=recent_7d,
        previous_7d_observed=prev_7d,
        plain_language_summary=summary_text,
        series=series,
        backtest=backtest,
        category_distribution=cat_slices,
        emerging_trends=emerging_trends,
        department_indicators=dept_indicators,
        department_interpretation_note=(
            "Departments are never labeled as inherently unsafe; higher reporting rates can reflect strong awareness and trust in reporting."
        ),
        awareness_priorities=awareness_priorities,
    )
    with _PREDICTIONS_LOCK:
        if len(_PREDICTIONS_CACHE) >= PREDICTIONS_CACHE_MAX_ENTRIES:
            oldest_key = min(_PREDICTIONS_CACHE.items(), key=lambda item: item[1][0])[0]
            _PREDICTIONS_CACHE.pop(oldest_key, None)
        _PREDICTIONS_CACHE[cache_key] = (time.monotonic(), response)
    return response


def get_faculty_department_predictions(
    db: Session,
    *,
    user: User,
) -> FacultyDepartmentPredictionsResponse:
    """Return authorized department-scoped summary and non-sensitive awareness priorities for faculty."""
    assert user.institution_id is not None
    inst = db.get(Institution, user.institution_id)
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    dept_indicator: DepartmentAttentionSummary | None = None
    if user.department_id:
        m6_dept = analytics_service.build_analytics_bundle(
            db,
            actor=user,
            institution_id=user.institution_id,
            date_range="30d",
            granularity="day",
            department_id=user.department_id,
            use_ai_summary=False,
        )
        for d in m6_dept.departments.departments:
            if d.department_id != user.department_id:
                continue
            tot_hist = d.report_count + d.previous_period_reports
            rep_suff = "sufficient" if tot_hist >= 4 else ("limited" if tot_hist >= 1 else "none")
            dept_indicator = DepartmentAttentionSummary(
                department_id=d.department_id,
                department_name=d.department_name,
                attention_score=d.attention_score,
                attention_level=d.attention_label,
                recent_reports=d.report_count,
                previous_reports=d.previous_period_reports,
                delta_label=d.trend_label,
                unresolved_open=d.open_count,
                high_critical_open=d.open_high_critical_count,
                population_basis=d.population_basis,  # type: ignore[arg-type]
                active_members_count=d.active_member_count,
                privacy_note=(
                    f"Scoped exclusively to your department ({d.active_member_count} members)."
                    if d.active_member_count is not None
                    else f"Department headcount suppressed (< {analytics_service.PRIVACY_SMALL_GROUP_THRESHOLD} privacy threshold)."
                ),
                reporting_sufficiency=rep_suff,  # type: ignore[arg-type]
                contributing_factors=[
                    f"{f.label}: {f.detail}" for f in d.contributing_factors[:3]
                ]
                or ["No open departmental backlog recorded in window."],
                limitations=(
                    "Aggregate indicator covers only your assigned department; other departments and reporter identities remain restricted."
                ),
            )
            break

    # General non-identifying top awareness priorities scoped by institution categories
    now_utc = utc_now()
    cutoff_30 = now_utc - timedelta(days=30)
    inc_types = db.scalars(
        select(Incident.type).where(
            Incident.institution_id == user.institution_id,
            Incident.created_at >= cutoff_30,
        )
    ).all()
    counts = Counter(inc_types)
    tot = sum(counts.values())
    slices = [
        CategoryForecastSlice(
            category=t.value,
            label=_CATEGORY_LABELS[t],
            recent_count=counts.get(t, 0),
            previous_count=0,
            share_pct=round((counts.get(t, 0) / tot) * 100.0, 1) if tot > 0 else 0.0,
            change_delta=0,
            trend_direction="steady",
        )
        for t in IncidentType
    ]
    priorities = _build_awareness_priorities(cat_slices=slices, open_backlog_total=0)

    return FacultyDepartmentPredictionsResponse(
        generated_at=now_utc,
        institution_name=inst.name,
        department_indicator=dept_indicator,
        privacy_note=(
            "Faculty access is strictly scoped to aggregate insights for your assigned department and campus-wide awareness themes."
        ),
        awareness_priorities=priorities,
        disclaimer=(
            "CampusGuard estimates never identify individual reporters or predict specific attacks."
        ),
    )
