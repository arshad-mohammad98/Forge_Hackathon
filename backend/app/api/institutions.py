"""Public institution and department lookup routes for onboarding forms."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import Department, Institution
from app.schemas.institution import DepartmentPublic, InstitutionPublic

router = APIRouter(prefix="/institutions", tags=["institutions"])


@router.get("", response_model=list[InstitutionPublic])
def list_institutions(db: Session = Depends(get_db)) -> list[Institution]:
    """Return active institutions (excluding temporary demo workspaces) for registration."""
    return list(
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


@router.get("/{institution_id}/departments", response_model=list[DepartmentPublic])
def list_institution_departments(
    institution_id: str,
    db: Session = Depends(get_db),
) -> list[Department]:
    """Return departments belonging to a specific active non-demo institution."""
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

    return list(
        db.scalars(
            select(Department)
            .where(Department.institution_id == institution_id)
            .order_by(Department.name.asc())
        ).all()
    )
