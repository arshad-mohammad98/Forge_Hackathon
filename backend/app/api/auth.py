"""Authentication registration and email verification API routes."""

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.schemas.auth import (
    AdminRegister,
    FacultyRegister,
    MessageResponse,
    RegisterResponse,
    ResendVerificationRequest,
    StudentRegister,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.services import auth_service
from app.services.email_service import EmailService, get_email_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post(
    "/register/student",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_student(
    payload: StudentRegister,
    request: Request,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register a student account and trigger email verification."""
    return auth_service.register_student(db, payload, email_service, _client_ip(request))


@router.post(
    "/register/faculty",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_faculty(
    payload: FacultyRegister,
    request: Request,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register a faculty account and trigger email verification."""
    return auth_service.register_faculty(db, payload, email_service, _client_ip(request))


@router.post(
    "/register/admin",
    response_model=RegisterResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth:register", max_requests=10, window_seconds=60))],
)
def register_admin(
    payload: AdminRegister,
    request: Request,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> RegisterResponse:
    """Register an invitation-only institution administrator account."""
    return auth_service.register_admin(db, payload, email_service, _client_ip(request))


@router.post(
    "/verify-email",
    response_model=VerifyEmailResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:verify", max_requests=10, window_seconds=60))],
)
def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> VerifyEmailResponse:
    """Verify an email address using a single-use token."""
    return auth_service.verify_email(db, payload.token, _client_ip(request))


@router.post(
    "/resend-verification",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit("auth:resend", max_requests=10, window_seconds=60))],
)
def resend_verification(
    payload: ResendVerificationRequest,
    db: Session = Depends(get_db),
    email_service: EmailService = Depends(get_email_service),
) -> MessageResponse:
    """Resend email verification instructions without enumerating accounts."""
    return auth_service.resend_verification(db, payload.email, email_service)
