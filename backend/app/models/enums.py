"""Shared domain enums for user roles and account lifecycle statuses."""

from enum import Enum


class UserRole(str, Enum):
    """Platform authorization roles."""

    STUDENT = "student"
    FACULTY = "faculty"
    ADMIN = "admin"
    SUPER_ADMIN = "super_admin"


class AccountStatus(str, Enum):
    """User account onboarding and access statuses."""

    PENDING_VERIFICATION = "pending_verification"
    PENDING_APPROVAL = "pending_approval"
    ACTIVE = "active"
    SUSPENDED = "suspended"
