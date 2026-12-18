"""Idempotent provisioning for CampusGuard Evaluation University and realistic departments.

This script provisions ONLY the dedicated persistent hackathon evaluation institution
and synthetic academic departments. It never creates admin passwords or demo accounts.
"""

from __future__ import annotations

import logging
import os
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

if __name__ == "__main__" and "app" not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models import Department, Institution, InstitutionType

logger = logging.getLogger("campusguard.seed_evaluation")

EVALUATION_INSTITUTION_NAME = "CampusGuard Evaluation University"
EVALUATION_INSTITUTION_CODE = "CGEVAL"
EVALUATION_INSTITUTION_DOMAIN = "evaluation.campusguard.invalid"

EVALUATION_DEPARTMENTS: tuple[str, ...] = (
    "Computer Science & Engineering",
    "Information Technology",
    "Cybersecurity Operations",
    "Data Science & Analytics",
    "Electronics & Communication Engineering",
    "School of Management",
)


def seed_evaluation_environment(db: Session) -> Institution:
    """Create or verify the evaluation institution and its departments idempotently."""
    institution = db.scalar(
        select(Institution).where(
            (Institution.is_evaluation.is_(True))
            | (Institution.code == EVALUATION_INSTITUTION_CODE)
        )
    )

    if institution is None:
        institution = Institution(
            name=EVALUATION_INSTITUTION_NAME,
            code=EVALUATION_INSTITUTION_CODE,
            email_domain=EVALUATION_INSTITUTION_DOMAIN,
            institution_type=InstitutionType.EVALUATION,
            is_active=True,
            is_demo=False,
            is_evaluation=True,
        )
        db.add(institution)
        db.flush()
    else:
        institution.name = EVALUATION_INSTITUTION_NAME
        institution.code = EVALUATION_INSTITUTION_CODE
        institution.email_domain = EVALUATION_INSTITUTION_DOMAIN
        institution.institution_type = InstitutionType.EVALUATION
        institution.is_active = True
        institution.is_demo = False
        institution.is_evaluation = True
        db.flush()

    existing_depts = {
        dept.name.strip().lower(): dept
        for dept in db.scalars(
            select(Department).where(Department.institution_id == institution.id)
        ).all()
    }
    for dept_name in EVALUATION_DEPARTMENTS:
        if dept_name.lower() not in existing_depts:
            db.add(Department(institution_id=institution.id, name=dept_name))

    db.commit()
    db.refresh(institution)
    return institution


def main() -> None:
    """Provision the evaluation institution without printing credentials."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    db = SessionLocal()
    try:
        inst = seed_evaluation_environment(db)
        dept_count = len(
            db.scalars(
                select(Department).where(Department.institution_id == inst.id)
            ).all()
        )
        logger.info(
            "Seeded evaluation institution %s (%s) with %s departments.",
            inst.name,
            inst.code,
            dept_count,
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
