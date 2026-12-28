"""Public institution and department lookup routes for onboarding forms."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.public_cache import get_cached_public_value, set_cached_public_value
from app.models import Department, Institution
from app.schemas.institution import DepartmentPublic, InstitutionPublic

router = APIRouter(prefix="/institutions", tags=["institutions"])


@router.get("", response_model=list[InstitutionPublic])
def list_institutions(
    response: Response,
    db: Session = Depends(get_db),
) -> list[InstitutionPublic]:
    """Return active institutions (excluding temporary demo workspaces) for registration."""
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    bind = db.get_bind()
    cached = get_cached_public_value(bind, "institutions:active")
    if cached is not None:
        return cached

    rows = list(
        db.scalars(
            select(Institution)
            .where(
                Institution.is_active.is_(True),
                Institution.is_demo.is_(False),
                Institution.is_evaluation.is_(False),
            )
            .order_by(Institution.name.asc())
        ).all()
    )
    items = [InstitutionPublic.model_validate(row) for row in rows]
    set_cached_public_value(bind, "institutions:active", items)
    return items


@router.get("/{institution_id}/departments", response_model=list[DepartmentPublic])
def list_institution_departments(
    institution_id: str,
    response: Response,
    db: Session = Depends(get_db),
) -> list[DepartmentPublic]:
    """Return departments belonging to a specific active non-demo institution."""
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=60"
    bind = db.get_bind()
    cache_key = f"departments:{institution_id}"
    cached = get_cached_public_value(bind, cache_key)
    if cached is not None:
        return cached

    rows = list(
        db.scalars(
            select(Department)
            .join(Institution, Institution.id == Department.institution_id)
            .where(
                Department.institution_id == institution_id,
                Institution.is_active.is_(True),
                Institution.is_demo.is_(False),
                Institution.is_evaluation.is_(False),
            )
            .order_by(Department.name.asc())
        ).all()
    )
    if not rows:
        institution = db.scalar(
            select(Institution.id).where(
                Institution.id == institution_id,
                Institution.is_active.is_(True),
                Institution.is_demo.is_(False),
                Institution.is_evaluation.is_(False),
            )
        )
        if institution is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Institution not found.",
            )

    items = [DepartmentPublic.model_validate(row) for row in rows]
    set_cached_public_value(bind, cache_key, items)
    return items
