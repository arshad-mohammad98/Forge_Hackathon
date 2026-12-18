"""Idempotent development seed script.

Usage:
    python -m scripts.seed_dev
    python -m scripts.seed_dev --institutions-only

Requires SEED_DEFAULT_PASSWORD to be set in the environment or `.env` unless
running with `--institutions-only` (recommended for initial production onboarding).
"""

import argparse
import os
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import PLACEHOLDER_SEED_PASSWORD, settings
from app.core.database import SessionLocal
from app.core.security import hash_password, hash_token
from app.models import (
    AccountStatus,
    AdminInvitation,
    AuditLog,
    Department,
    Institution,
    InstitutionType,
    StaffProfile,
    StudentProfile,
    User,
    UserRole,
)


@dataclass
class SeedResult:
    """Summary of entities created during a seed run."""

    institutions_created: int = 0
    departments_created: int = 0
    users_created: int = 0
    invitation_created: bool = False
    plain_invitation_code: str | None = None


INSTITUTIONS_DATA: list[tuple[str, str, str, list[str]]] = [
    (
        "Demo Institute of Technology",
        "DIT",
        "demo-it.edu",
        [
            "Computer Science & Engineering",
            "Information Technology",
            "Cybersecurity & Digital Forensics",
            "Electronics & Communication",
            "Campus IT & Security Operations",
        ],
    ),
    (
        "Sample University",
        "SU",
        "sample-uni.edu",
        [
            "Computer Science",
            "Data Science & Mathematics",
            "Electrical Engineering",
            "University Information Security",
        ],
    ),
]


def _get_or_create_institution(
    db: Session,
    name: str,
    code: str,
    email_domain: str,
    result: SeedResult,
) -> Institution:
    inst = db.scalar(select(Institution).where(Institution.code == code))
    if inst is None:
        inst = Institution(
            name=name,
            code=code,
            email_domain=email_domain,
            institution_type=InstitutionType.STANDARD,
            is_active=True,
            is_demo=False,
            is_evaluation=False,
        )
        db.add(inst)
        db.flush()
        result.institutions_created += 1
    return inst


def _get_or_create_department(
    db: Session,
    institution_id: str,
    name: str,
    result: SeedResult,
) -> Department:
    dept = db.scalar(
        select(Department).where(
            Department.institution_id == institution_id,
            Department.name == name,
        )
    )
    if dept is None:
        dept = Department(institution_id=institution_id, name=name)
        db.add(dept)
        db.flush()
        result.departments_created += 1
    return dept


def _get_or_create_user(
    db: Session,
    *,
    email: str,
    full_name: str,
    role: UserRole,
    institution_id: str | None,
    department_id: str | None,
    default_password: str,
    result: SeedResult,
) -> User:
    normalized_email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        now = datetime.now(timezone.utc)
        user = User(
            institution_id=institution_id,
            department_id=department_id,
            role=role,
            status=AccountStatus.ACTIVE,
            full_name=full_name,
            email=normalized_email,
            password_hash=hash_password(default_password),
            email_verified=True,
            consented_at=now,
        )
        db.add(user)
        db.flush()
        result.users_created += 1
    return user


def seed_institutions_only(db: Session) -> SeedResult:
    """Idempotently seed base active institutions and departments without creating users."""
    result = SeedResult()
    for name, code, domain, dept_names in INSTITUTIONS_DATA:
        inst = _get_or_create_institution(db, name, code, domain, result)
        for dept_name in dept_names:
            _get_or_create_department(db, inst.id, dept_name, result)
    db.commit()
    return result


def seed_dev_data(db: Session, default_password: str) -> SeedResult:
    """Seed institutions, departments, baseline users, and one admin invitation.

    Safe to call repeatedly without creating duplicate rows.
    """
    if not default_password:
        raise ValueError(
            "SEED_DEFAULT_PASSWORD must be set before running seed_dev."
        )
    if (
        settings.ENV.strip().lower() == "production"
        and default_password.strip() == PLACEHOLDER_SEED_PASSWORD
    ):
        raise ValueError(
            "SEED_DEFAULT_PASSWORD cannot use the placeholder value when ENV=production."
        )

    result = SeedResult()
    institutions_by_code: dict[str, Institution] = {}
    departments_by_key: dict[tuple[str, str], Department] = {}

    for name, code, domain, dept_names in INSTITUTIONS_DATA:
        inst = _get_or_create_institution(db, name, code, domain, result)
        institutions_by_code[code] = inst
        for dept_name in dept_names:
            dept = _get_or_create_department(db, inst.id, dept_name, result)
            departments_by_key[(code, dept_name)] = dept

    dit = institutions_by_code["DIT"]
    dit_cse = departments_by_key[("DIT", "Computer Science & Engineering")]
    dit_sec = departments_by_key[("DIT", "Campus IT & Security Operations")]

    super_admin = _get_or_create_user(
        db,
        email="superadmin@cyberplatform.local",
        full_name="Platform Super Admin",
        role=UserRole.SUPER_ADMIN,
        institution_id=None,
        department_id=None,
        default_password=default_password,
        result=result,
    )

    admin_user = _get_or_create_user(
        db,
        email="admin@demo-it.edu",
        full_name="Demo Institute Admin",
        role=UserRole.ADMIN,
        institution_id=dit.id,
        department_id=dit_sec.id,
        default_password=default_password,
        result=result,
    )
    if db.get(StaffProfile, admin_user.id) is None:
        db.add(
            StaffProfile(
                user_id=admin_user.id,
                employee_id="DIT-EMP-001",
                designation="Chief Information Security Officer",
            )
        )

    faculty_user = _get_or_create_user(
        db,
        email="faculty@demo-it.edu",
        full_name="Demo Faculty Member",
        role=UserRole.FACULTY,
        institution_id=dit.id,
        department_id=dit_cse.id,
        default_password=default_password,
        result=result,
    )
    if db.get(StaffProfile, faculty_user.id) is None:
        db.add(
            StaffProfile(
                user_id=faculty_user.id,
                employee_id="DIT-FAC-104",
                designation="Associate Professor",
            )
        )

    student_user = _get_or_create_user(
        db,
        email="student@demo-it.edu",
        full_name="Demo Student Reporter",
        role=UserRole.STUDENT,
        institution_id=dit.id,
        department_id=dit_cse.id,
        default_password=default_password,
        result=result,
    )
    if db.get(StudentProfile, student_user.id) is None:
        db.add(
            StudentProfile(
                user_id=student_user.id,
                enrollment_number="DIT-2026-001",
                course="B.Tech Computer Science",
                current_year="3rd Year",
                semester="Semester 5",
            )
        )

    existing_unused_invite = db.scalar(
        select(AdminInvitation).where(
            AdminInvitation.institution_id == dit.id,
            AdminInvitation.used_at.is_(None),
        )
    )
    if existing_unused_invite is None:
        plain_code = f"DIT-ADM-{secrets.token_hex(6).upper()}"
        invite = AdminInvitation(
            institution_id=dit.id,
            code_hash=hash_token(plain_code),
            designation="Campus Security Administrator",
            created_by=super_admin.id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=14),
        )
        db.add(invite)
        db.flush()

        db.add(
            AuditLog(
                institution_id=dit.id,
                actor_user_id=super_admin.id,
                action="admin_invitation.seeded",
                entity_type="admin_invitation",
                entity_id=invite.id,
                metadata_json={"institution_code": dit.code},
            )
        )
        result.invitation_created = True
        result.plain_invitation_code = plain_code

    db.commit()
    return result


def main() -> None:
    """CLI entrypoint for seeding institutions or full local development data."""
    load_dotenv()
    parser = argparse.ArgumentParser(
        description="Idempotently seed institutions, departments, and optional dev users."
    )
    parser.add_argument(
        "--institutions-only",
        action="store_true",
        help="Seed only active institutions and departments without creating passworded user accounts.",
    )
    args = parser.parse_args()

    if args.institutions_only:
        with SessionLocal() as db:
            result = seed_institutions_only(db)
        print(
            f"Institution seed complete: institutions+={result.institutions_created}, "
            f"departments+={result.departments_created}"
        )
        return

    default_password = os.getenv("SEED_DEFAULT_PASSWORD", "").strip()
    if not default_password:
        raise SystemExit(
            "Error: SEED_DEFAULT_PASSWORD environment variable is required "
            "(set it in .env or shell, or pass --institutions-only)."
        )

    with SessionLocal() as db:
        result = seed_dev_data(db, default_password)

    print(
        f"Seed complete: institutions+={result.institutions_created}, "
        f"departments+={result.departments_created}, "
        f"users+={result.users_created}"
    )
    if result.invitation_created and result.plain_invitation_code:
        print(
            "One-time unused Admin Invitation Code (DIT): "
            f"{result.plain_invitation_code}"
        )
    else:
        print("Unused Admin Invitation for DIT already exists (not regenerated).")


if __name__ == "__main__":
    main()
