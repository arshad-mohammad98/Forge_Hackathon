"""Attachment storage abstraction supporting local disk and private Supabase Storage."""

from __future__ import annotations

from dataclasses import dataclass
import logging
from pathlib import Path
import re
import threading
from typing import Protocol
from urllib.parse import quote, urlsplit, urlunsplit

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


def normalize_supabase_project_url(raw_url: str) -> str:
    """Normalize SUPABASE_URL, stripping accidental service subpaths like /rest/v1."""
    cleaned = raw_url.strip().rstrip("/")
    if not cleaned:
        return ""
    parsed = urlsplit(cleaned)
    if parsed.scheme and parsed.netloc:
        path = parsed.path.rstrip("/")
        if path in {"/rest/v1", "/auth/v1", "/storage/v1", "/functions/v1", "/realtime/v1"}:
            path = ""
        return urlunsplit((parsed.scheme, parsed.netloc, path, "", "")).rstrip("/")
    return cleaned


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
        self.supabase_url = normalize_supabase_project_url(supabase_url)
        self.service_role_key = service_role_key.strip()
        self.bucket = bucket.strip() or "incident-attachments"
        self.timeout_seconds = timeout_seconds
        self._transport = transport
        self._client_lock = threading.Lock()
        self._shared_client: httpx.Client | None = None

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

    @staticmethod
    def _is_not_found_response(response: httpx.Response) -> bool:
        """Supabase Storage frequently encodes missing objects as HTTP 400 with statusCode='404'."""
        if response.status_code == 404:
            return True
        if response.status_code == 400:
            try:
                payload = response.json()
            except ValueError:
                return False
            if isinstance(payload, dict):
                return (
                    str(payload.get("statusCode") or "") == "404"
                    or str(payload.get("error") or "").lower() == "not_found"
                    or str(payload.get("code") or "") == "NoSuchKey"
                )
        return False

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
            if self._is_not_found_response(response):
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

    def _get_client(self) -> httpx.Client:
        with self._client_lock:
            if self._shared_client is None or self._shared_client.is_closed:
                self._shared_client = httpx.Client(
                    timeout=self.timeout_seconds,
                    transport=self._transport,
                    limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
                )
            return self._shared_client

    def delete_object(self, *, institution_id: str, stored_filename: str) -> None:
        try:
            object_key = build_incident_object_key(institution_id, stored_filename)
            url = self._object_endpoint(object_key)
            client = self._get_client()
            client.delete(url, headers=self._auth_headers())
        except (HTTPException, httpx.HTTPError) as exc:
            logger.warning(
                "Supabase private delete skipped (%s).",
                type(exc).__name__,
            )

    def inspect_bucket_readonly(self) -> dict[str, object]:
        """Verify bucket existence and private status using a read-only GET request."""
        encoded_bucket = quote(self.bucket, safe="")
        url = f"{self.supabase_url}/storage/v1/bucket/{encoded_bucket}"
        try:
            client = self._get_client()
            response = client.get(url, headers=self._auth_headers())
            if response.status_code == 200:
                payload = response.json()
                is_public = payload.get("public")
                return {
                    "connected": True,
                    "http_status": 200,
                    "bucket_exists": True,
                    "bucket_private": (is_public is False) if is_public is not None else None,
                    "bucket_name": payload.get("name") or self.bucket,
                    "key_format": "sb_secret"
                    if self.service_role_key.startswith("sb_secret_")
                    else "legacy_jwt",
                }
            if response.status_code == 404:
                error_detail = None
                is_connected = True
                try:
                    payload_404 = response.json()
                    if isinstance(payload_404, dict):
                        code = str(payload_404.get("code") or "")
                        if code.startswith("PGRST"):
                            is_connected = False
                            error_detail = (
                                "SUPABASE_URL appears to point to PostgREST (/rest/v1) "
                                "instead of the Supabase project root URL."
                            )
                except ValueError:
                    pass
                result: dict[str, object] = {
                    "connected": is_connected,
                    "http_status": 404,
                    "bucket_exists": False,
                    "bucket_private": None,
                    "bucket_name": self.bucket,
                    "key_format": "sb_secret"
                    if self.service_role_key.startswith("sb_secret_")
                    else "legacy_jwt",
                }
                if error_detail:
                    result["error"] = error_detail
                return result
            return {
                "connected": response.status_code < 500,
                "http_status": response.status_code,
                "bucket_exists": False,
                "bucket_private": None,
                "bucket_name": self.bucket,
                "key_format": "sb_secret"
                if self.service_role_key.startswith("sb_secret_")
                else "legacy_jwt",
                "error": f"Supabase Storage returned HTTP {response.status_code}.",
            }
        except httpx.HTTPError as exc:
            return {
                "connected": False,
                "http_status": None,
                "bucket_exists": False,
                "bucket_private": None,
                "bucket_name": self.bucket,
                "key_format": "sb_secret"
                if self.service_role_key.startswith("sb_secret_")
                else "legacy_jwt",
                "error": f"Supabase Storage request failed ({type(exc).__name__}).",
            }


_STORAGE_SINGLETON_LOCK = threading.Lock()
_SUPABASE_STORAGE_CACHE: dict[tuple[str, str, str], SupabasePrivateStorage] = {}


def get_attachment_storage(local_root: Path | None = None) -> AttachmentStorage:
    """Return active attachment storage backend (local or cached private Supabase client)."""
    backend = settings.STORAGE_BACKEND.strip().lower()
    if backend == "supabase":
        key_tuple = (
            settings.SUPABASE_URL.strip(),
            settings.SUPABASE_SERVICE_ROLE_KEY.strip(),
            settings.SUPABASE_STORAGE_BUCKET.strip() or "incident-attachments",
        )
        with _STORAGE_SINGLETON_LOCK:
            cached = _SUPABASE_STORAGE_CACHE.get(key_tuple)
            if cached is None:
                cached = SupabasePrivateStorage(
                    supabase_url=key_tuple[0],
                    service_role_key=key_tuple[1],
                    bucket=key_tuple[2],
                )
                _SUPABASE_STORAGE_CACHE.clear()
                _SUPABASE_STORAGE_CACHE[key_tuple] = cached
            return cached
    return LocalAttachmentStorage(root_dir=local_root)
