"""Pydantic schemas for Module M9 Predictive Security Intelligence & Department Indicators."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict


class ForecastPoint(BaseModel):
    """Single calendar day point on the historical + estimated forecast chart."""

    date: str
    label: str
    is_forecast: bool
    observed_count: int | None = None
    predicted_count: float | None = None
    lower_bound: float | None = None
    upper_bound: float | None = None


class CandidateModelEvaluation(BaseModel):
    """Chronological walk-forward backtesting metrics for one candidate statistical method."""

    model_key: str
    model_label: str
    mae: float
    rmse: float
    beats_baseline: bool
    selected: bool
    formula_summary: str
    limitations: str


class ForecastBacktestSummary(BaseModel):
    """Backtesting methodology & out-of-sample comparison against naive baseline."""

    evaluation_method: str
    holdout_origin_count: int
    total_evaluated_points: int
    naive_baseline_mae: float
    naive_baseline_rmse: float
    selected_model_key: str
    selected_model_label: str
    selected_model_mae: float
    selected_model_rmse: float
    mae_improvement_pct: float | None
    selection_rationale: str
    uncertainty_disclaimer: str
    candidates: list[CandidateModelEvaluation]


class DataSufficiencyCheck(BaseModel):
    """Explicit reporting history checks required before producing an estimate."""

    status: Literal["sufficient", "insufficient"]
    days_observed: int
    days_required: int
    incidents_observed: int
    incidents_required: int
    active_days_observed: int
    active_days_required: int
    explanation: str


class CategoryForecastSlice(BaseModel):
    """Historical category volume and period-over-period shift."""

    category: str
    label: str
    recent_count: int
    previous_count: int
    share_pct: float
    change_delta: int
    trend_direction: Literal["increasing", "steady", "decreasing"]


class DepartmentAttentionSummary(BaseModel):
    """Explainable, privacy-guarded departmental review priority indicator."""

    department_id: str
    department_name: str
    attention_score: int
    attention_level: str
    recent_reports: int
    previous_reports: int
    delta_label: str
    unresolved_open: int
    high_critical_open: int
    population_basis: Literal["population_adjusted", "report_based"]
    active_members_count: int | None = None
    privacy_note: str
    reporting_sufficiency: Literal["sufficient", "limited", "none"]
    contributing_factors: list[str]
    limitations: str


class AwarenessPriorityItem(BaseModel):
    """Recommended educational awareness module linked to historical incident trends."""

    module_slug: str
    module_title: str
    priority: Literal["high", "medium", "routine"]
    rationale: str
    data_basis: str


class PredictionOverviewResponse(BaseModel):
    """Full administrator predictive security intelligence payload."""

    model_config = ConfigDict(from_attributes=True)

    generated_at: datetime
    timezone: str
    horizon_days: int
    history_days: int
    is_synthetic_demo_data: bool
    data_source_label: str
    methodology_disclaimer: str
    non_attack_prediction_notice: str
    sufficiency: DataSufficiencyCheck
    thirty_day_supported: bool
    thirty_day_note: str
    today_partial_observed: int = 0
    today_local_date: str | None = None
    next_7d_estimate: float | None = None
    next_30d_estimate: float | None = None
    recent_7d_observed: int
    previous_7d_observed: int
    plain_language_summary: str
    series: list[ForecastPoint]
    backtest: ForecastBacktestSummary | None = None
    category_distribution: list[CategoryForecastSlice]
    emerging_trends: list[str]
    department_indicators: list[DepartmentAttentionSummary]
    department_interpretation_note: str
    awareness_priorities: list[AwarenessPriorityItem]


class FacultyDepartmentPredictionsResponse(BaseModel):
    """Scoped departmental aggregate + awareness guidance safe for faculty users."""

    generated_at: datetime
    institution_name: str
    department_indicator: DepartmentAttentionSummary | None = None
    privacy_note: str
    awareness_priorities: list[AwarenessPriorityItem]
    disclaimer: str
