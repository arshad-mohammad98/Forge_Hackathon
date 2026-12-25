"""Module M9 Predictive Security Intelligence API routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_institution_scope, require_roles
from app.core.database import get_db
from app.models import User, UserRole
from app.schemas.predictions import (
    FacultyDepartmentPredictionsResponse,
    PredictionOverviewResponse,
)
from app.services import prediction_service

router = APIRouter(prefix="/predictions", tags=["predictions"])
faculty_predictions_router = APIRouter(prefix="/faculty", tags=["faculty-predictions"])


@router.get("/overview", response_model=PredictionOverviewResponse)
def get_predictions_overview(
    horizon_days: int = Query(default=7),
    history_days: int = Query(default=60),
    actor: User = Depends(require_roles(UserRole.ADMIN)),
    institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> PredictionOverviewResponse:
    """Return administrator-only statistical reporting forecast, backtest, and attention insights."""
    if horizon_days not in (7, 30):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="horizon_days must be 7 or 30.",
        )
    if history_days not in (30, 60, 90, 180):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="history_days must be one of 30, 60, 90, or 180.",
        )
    assert institution_scope is not None
    return prediction_service.get_admin_predictions_overview(
        db,
        actor=actor,
        institution_id=institution_scope,
        horizon_days=horizon_days,
        history_days=history_days,
    )


@faculty_predictions_router.get(
    "/department-predictions",
    response_model=FacultyDepartmentPredictionsResponse,
)
def get_faculty_department_predictions(
    actor: User = Depends(require_roles(UserRole.FACULTY)),
    _institution_scope: str | None = Depends(get_institution_scope),
    db: Session = Depends(get_db),
) -> FacultyDepartmentPredictionsResponse:
    """Return faculty member's own department attention aggregate and awareness guidance."""
    return prediction_service.get_faculty_department_predictions(db, user=actor)
