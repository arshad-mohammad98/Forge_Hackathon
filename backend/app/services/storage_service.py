"""Attachment storage abstraction supporting local disk and private Supabase Storage."""

from __future__ import annotations

from dataclasses import dataclass
import logging
from pathlib import Path
import re
from typing import Protocol
from urllib.parse import quote

from fastapi import HTTPException
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

UPLOADS_ROOT = Path(__file__).resolve().parents[2] / "uploads"
PLACEHOLDER_SUPABASE_URL = "https://your-project.supabase.co"
PLACEHOLDER_SUPABASE_SERVICE_KEY = "your-supabase-service-role-key"
PLACEHOLDER_SUPABASE_SECRET_KEYS = frozenset(
    {
        PLACEHOLDER_SUPABASE_SERVICE_KEY,
        "your-supabase-secret-key",
    }
)

_SAFE_SCOPE_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_SAFE_STORED_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def get_uploads_root() -> Path:
    """Resolve persistent local attachment root (UPLOAD_DIR override when set)."""
    configured = settings.UPLOAD_DIR.strip()
    if configured:
        return Path(configured).resolve()
    return UPLOADS_ROOT.resolve()


def build_incident_object_key(institution_id: str, stored_filename: str) -> str:
    """Build a strict tenant-scoped object key preventing path traversal."""
    if not _SAFE_SCOPE_RE.match(institution_id):
        raise HTTPException(status_code=400, detail="Invalid institution scope.")
    if (
        not stored_filename
        or ".." in stored_filename
        or not _SAFE_STORED_NAME_RE.match(stored_filename)
    ):
        raise HTTPException(status_code=400, detail="Invalid attachment reference.")
    return f"incidents/{institution_id}/{stored_filename}"


@dataclass(frozen=True)
class AttachmentDownload:
    """Resolved attachment payload served exclusively behind backend RBAC checks."""

    content_type: str
    local_path: Path | None = None
    content_bytes: bytes | None = None


class AttachmentStorage(Protocol):
    """Protocol for institution-scoped private incident attachment storage."""

    def save_bytes(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        data: bytes,
        content_type: str,
    ) -> Path | None:
        """Persist attachment bytes and return local Path when stored on disk."""

    def read_for_download(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        content_type: str,
    ) -> AttachmentDownload:
        """Retrieve an attachment privately after access checks pass."""

    def delete_object(self, *, institution_id: str, stored_filename: str) -> None:
        """Best-effort delete when cleaning up failed database transactions."""


class LocalAttachmentStorage:
    """Local filesystem backend for development and tests."""

    def __init__(self, root_dir: Path | None = None) -> None:
        self._root_dir = root_dir

    def _effective_root(self) -> Path:
        if self._root_dir is not None:
            return self._root_dir.resolve()
        return get_uploads_root()

    def _institution_dir(self, institution_id: str) -> Path:
        if not _SAFE_SCOPE_RE.match(institution_id):
            raise HTTPException(status_code=400, detail="Invalid institution scope.")
        root_dir = self._effective_root()
        inst_dir = (root_dir / "incidents" / institution_id).resolve()
        if not inst_dir.is_relative_to(root_dir):
            raise HTTPException(status_code=400, detail="Invalid storage path.")
        return inst_dir

    def resolve_path(self, institution_id: str, stored_filename: str) -> Path:
        """Resolve an existing attachment disk path while blocking traversal."""
        build_incident_object_key(institution_id, stored_filename)
        inst_dir = self._institution_dir(institution_id)
        candidate = (inst_dir / stored_filename).resolve()
        if candidate.parent != inst_dir or not candidate.is_file():
            raise HTTPException(status_code=404, detail="Attachment not found.")
        return candidate

    def save_bytes(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        data: bytes,
        content_type: str,  # noqa: ARG002 - parity with cloud storage backend
    ) -> Path:
        build_incident_object_key(institution_id, stored_filename)
        inst_dir = self._institution_dir(institution_id)
        inst_dir.mkdir(parents=True, exist_ok=True)
        disk_path = (inst_dir / stored_filename).resolve()
        if disk_path.parent != inst_dir:
            raise HTTPException(status_code=400, detail="Invalid file storage path.")
        disk_path.write_bytes(data)
        return disk_path

    def read_for_download(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        content_type: str,
    ) -> AttachmentDownload:
        disk_path = self.resolve_path(institution_id, stored_filename)
        return AttachmentDownload(content_type=content_type, local_path=disk_path)

    def delete_object(self, *, institution_id: str, stored_filename: str) -> None:
        try:
            build_incident_object_key(institution_id, stored_filename)
            candidate = (self._institution_dir(institution_id) / stored_filename).resolve()
            candidate.unlink(missing_ok=True)
        except (HTTPException, OSError):
            pass


class SupabasePrivateStorage:
    """Private Supabase Storage REST API backend (never exposes public bucket URLs)."""

    def __init__(
        self,
        *,
        supabase_url: str,
        service_role_key: str,
        bucket: str,
        timeout_seconds: float = 20.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.supabase_url = supabase_url.strip().rstrip("/")
        self.service_role_key = service_role_key.strip()
        self.bucket = bucket.strip() or "incident-attachments"
        self.timeout_seconds = timeout_seconds
        self._transport = transport

        if not self.supabase_url or self.supabase_url == PLACEHOLDER_SUPABASE_URL:
            raise RuntimeError(
                "SUPABASE_URL must be configured when STORAGE_BACKEND=supabase."
            )
        if (
            not self.service_role_key
            or self.service_role_key in PLACEHOLDER_SUPABASE_SECRET_KEYS
        ):
            raise RuntimeError(
                "SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) must be configured when STORAGE_BACKEND=supabase."
            )

    def _auth_headers(self) -> dict[str, str]:
        headers = {
            "apikey": self.service_role_key,
            "User-Agent": "CampusGuard-Backend/1.0",
        }
        # Modern Supabase secret keys (sb_secret_...) are NOT JWTs and must be sent only
        # via `apikey`; legacy service_role JWTs (eyJ...) still accept Bearer auth.
        if not self.service_role_key.startswith("sb_secret_"):
            headers["Authorization"] = f"Bearer {self.service_role_key}"
        return headers

    def _object_endpoint(self, key: str, *, authenticated: bool = False) -> str:
        encoded_bucket = quote(self.bucket, safe="")
        encoded_key = quote(key, safe="/")
        prefix = "object/authenticated" if authenticated else "object"
        return f"{self.supabase_url}/storage/v1/{prefix}/{encoded_bucket}/{encoded_key}"

    def save_bytes(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        data: bytes,
        content_type: str,
    ) -> None:
        object_key = build_incident_object_key(institution_id, stored_filename)
        url = self._object_endpoint(object_key)
        headers = {
            **self._auth_headers(),
            "Content-Type": content_type,
            "x-upsert": "false",
        }
        try:
            with httpx.Client(
                timeout=self.timeout_seconds,
                transport=self._transport,
            ) as client:
                response = client.post(url, headers=headers, content=data)
            if response.status_code >= 400:
                logger.warning(
                    "Supabase private upload failed for %s (HTTP %d).",
                    object_key,
                    response.status_code,
                )
                raise HTTPException(
                    status_code=502,
                    detail="Attachment storage service is temporarily unavailable.",
                )
        except httpx.HTTPError as exc:
            logger.warning(
                "Supabase private upload error for %s (%s).",
                object_key,
                type(exc).__name__,
            )
            raise HTTPException(
                status_code=502,
                detail="Attachment storage service is temporarily unavailable.",
            ) from exc

    def read_for_download(
        self,
        *,
        institution_id: str,
        stored_filename: str,
        content_type: str,
    ) -> AttachmentDownload:
        object_key = build_incident_object_key(institution_id, stored_filename)
        # Modern sb_secret_* keys have no Authorization JWT header and download cleanly
        # via /storage/v1/object/<bucket>/<key>; legacy service_role JWTs use /object/authenticated.
        use_authenticated_route = not self.service_role_key.startswith("sb_secret_")
        url = self._object_endpoint(object_key, authenticated=use_authenticated_route)
        try:
            with httpx.Client(
                timeout=self.timeout_seconds,
                transport=self._transport,
            ) as client:
                response = client.get(url, headers=self._auth_headers())
            if response.status_code == 404:
                raise HTTPException(status_code=404, detail="Attachment not found.")
            if response.status_code >= 400:
                logger.warning(
                    "Supabase private download failed for %s (HTTP %d).",
                    object_key,
                    response.status_code,
                )
                raise HTTPException(
                    status_code=502,
                    detail="Attachment storage service is temporarily unavailable.",
                )
            return AttachmentDownload(
                content_type=content_type,
                content_bytes=response.content,
            )
        except httpx.HTTPError as exc:
            logger.warning(
                "Supabase private download error for %s (%s).",
                object_key,
                type(exc).__name__,
            )
            raise HTTPException(
                status_code=502,
                detail="Attachment storage service is temporarily unavailable.",
            ) from exc

    def delete_object(self, *, institution_id: str, stored_filename: str) -> None:
        try:
            object_key = build_incident_object_key(institution_id, stored_filename)
            url = self._object_endpoint(object_key)
            with httpx.Client(
                timeout=self.timeout_seconds,
                transport=self._transport,
            ) as client:
                client.delete(url, headers=self._auth_headers())
        except (HTTPException, httpx.HTTPError) as exc:
            logger.warning(
                "Supabase private delete skipped (%s).",
                type(exc).__name__,
            )


def get_attachment_storage(local_root: Path | None = None) -> AttachmentStorage:
    """Return active attachment storage backend (local or private Supabase bucket)."""
    backend = settings.STORAGE_BACKEND.strip().lower()
    if backend == "supabase":
        return SupabasePrivateStorage(
            supabase_url=settings.SUPABASE_URL,
            service_role_key=settings.SUPABASE_SERVICE_ROLE_KEY,
            bucket=settings.SUPABASE_STORAGE_BUCKET,
        )
    return LocalAttachmentStorage(root_dir=local_root)
