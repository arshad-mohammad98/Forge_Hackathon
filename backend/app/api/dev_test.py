"""Development-only RBAC verification endpoints.

Mounted ONLY when ENV=development. Never enabled in production.
"""

from fastapi import APIRouter, Depends

from app.api.deps import get_institution_scope, require_roles
from app.models import User, UserRole

router = APIRouter(prefix="/_test", tags=["dev-rbac-test"])


@router.get("/student-only")
def student_only_route(
    current_user: User = Depends(require_roles(UserRole.STUDENT)),
    institution_id: str | None = Depends(get_institution_scope),
) -> dict[str, str | None]:
    """Verify student-only RBAC dependency."""
    return {
        "ok": "true",
        "role": current_user.role.value,
        "institution_id": institution_id,
    }


@router.get("/admin-only")
def admin_only_route(
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
    institution_id: str | None = Depends(get_institution_scope),
) -> dict[str, str | None]:
    """Verify admin-only RBAC dependency."""
    return {
        "ok": "true",
        "role": current_user.role.value,
        "institution_id": institution_id,
    }


@router.get("/super-admin-only")
def super_admin_only_route(
    current_user: User = Depends(require_roles(UserRole.SUPER_ADMIN)),
    institution_id: str | None = Depends(get_institution_scope),
) -> dict[str, str | None]:
    """Verify super-admin-only RBAC dependency."""
    return {
        "ok": "true",
        "role": current_user.role.value,
        "institution_id": institution_id,
    }
