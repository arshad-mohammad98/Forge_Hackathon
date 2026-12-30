"""Secure file validation and attachment persistence via active storage backend."""

import re
import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote

from fastapi import HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

from app.core.config import settings
from app.services.storage_service import (
    LocalAttachmentStorage,
    UPLOADS_ROOT as _DEFAULT_UPLOADS_ROOT,
    build_incident_object_key,
    get_attachment_storage,
)

MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024  # 5 MB per file
MAX_ATTACHMENTS_PER_INCIDENT = 3
UPLOADS_ROOT = _DEFAULT_UPLOADS_ROOT

_ASCII_FILENAME_SAFE = re.compile(r"[^A-Za-z0-9._-]+")


def get_uploads_root() -> Path:
    """Resolve persistent local attachment root (UPLOAD_DIR override when set)."""
    configured = settings.UPLOAD_DIR.strip()
    if configured:
        return Path(configured).resolve()
    return UPLOADS_ROOT.resolve()


@dataclass(frozen=True)
class SavedAttachmentFile:
    """Metadata and storage reference for a validated, persisted attachment."""

    institution_id: str
    original_filename: str
    stored_filename: str
    content_type: str
    size_bytes: int
    object_key: str
    disk_path: Path | None = None


def detect_allowed_image_type(data: bytes) -> tuple[str, str]:
    """Validate image format strictly via file magic bytes (PNG, JPEG, WEBP)."""
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return ("image/png", ".png")
    if len(data) >= 4 and data[:3] == b"\xff\xd8\xff":
        return ("image/jpeg", ".jpg")
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ("image/webp", ".webp")
    raise HTTPException(
        status_code=422,
        detail="Unsupported file format. Only valid PNG, JPEG, and WEBP images are allowed.",
    )


def sanitize_original_filename(raw_name: str | None, fallback_ext: str) -> str:
    """Strip paths and control characters from an uploaded filename for safe metadata."""
    candidate = (raw_name or "").replace("\x00", "")
    candidate = PureWindowsPath(candidate).name
    candidate = PurePosixPath(candidate).name
    candidate = "".join(ch for ch in candidate if ord(ch) >= 32 and ch not in {'"', "\\"})
    candidate = candidate.strip()
    if not candidate:
        return f"attachment{fallback_ext}"
    return candidate[:200]


def build_safe_content_disposition(original_filename: str) -> str:
    """Construct a header-injection-safe Content-Disposition attachment header."""
    cleaned = sanitize_original_filename(original_filename, ".bin")
    ascii_fallback = _ASCII_FILENAME_SAFE.sub("_", cleaned).strip("._") or "attachment"
    if len(ascii_fallback) > 120:
        ascii_fallback = ascii_fallback[:120]
    encoded_utf8 = quote(cleaned, safe="")
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded_utf8}'


def resolve_attachment_path(institution_id: str, stored_filename: str) -> Path:
    """Resolve an existing local attachment disk path while blocking path traversal."""
    return LocalAttachmentStorage(root_dir=get_uploads_root()).resolve_path(
        institution_id, stored_filename
    )


def cleanup_saved_files(saved_files: list[SavedAttachmentFile]) -> None:
    """Best-effort cleanup of stored objects when a database transaction fails."""
    if not saved_files:
        return
    storage = get_attachment_storage(local_root=get_uploads_root())
    for item in saved_files:
        storage.delete_object(
            institution_id=item.institution_id,
            stored_filename=item.stored_filename,
        )


async def _read_bounded_upload(upload: UploadFile) -> bytes:
    """Read upload bytes incrementally, failing fast if size exceeds 5 MB."""
    chunks: list[bytes] = []
    total = 0
    chunk_size = 256 * 1024
    while True:
        chunk = await upload.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_ATTACHMENT_BYTES:
            raise HTTPException(
                status_code=422,
                detail="Attachment exceeds the maximum allowed size of 5 MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def validate_and_save_incident_attachments(
    *,
    institution_id: str,
    files: list[UploadFile],
) -> list[SavedAttachmentFile]:
    """Validate count, size, and magic bytes, then persist files via active storage backend."""
    # Swagger UI can emit a single unnamed 0-byte UploadFile placeholder when left blank.
    effective_files: list[UploadFile] = []
    for upload in files:
        if upload.filename == "" and (upload.size is None or upload.size == 0):
            peek = await upload.read(1)
            if not peek:
                continue
            await upload.seek(0)
        effective_files.append(upload)

    if len(effective_files) > MAX_ATTACHMENTS_PER_INCIDENT:
        raise HTTPException(
            status_code=422,
            detail=f"At most {MAX_ATTACHMENTS_PER_INCIDENT} image attachments are allowed per incident.",
        )

    if not effective_files:
        return []

    storage = get_attachment_storage(local_root=get_uploads_root())
    saved: list[SavedAttachmentFile] = []

    try:
        for upload in effective_files:
            data = await _read_bounded_upload(upload)
            if not data:
                raise HTTPException(
                    status_code=422,
                    detail="Uploaded image file is empty.",
                )

            content_type, ext = detect_allowed_image_type(data)
            safe_original = sanitize_original_filename(upload.filename, ext)
            stored_name = f"{uuid.uuid4()}{ext}"
            object_key = build_incident_object_key(institution_id, stored_name)

            disk_path = await run_in_threadpool(
                storage.save_bytes,
                institution_id=institution_id,
                stored_filename=stored_name,
                data=data,
                content_type=content_type,
            )
            saved.append(
                SavedAttachmentFile(
                    institution_id=institution_id,
                    original_filename=safe_original,
                    stored_filename=stored_name,
                    content_type=content_type,
                    size_bytes=len(data),
                    object_key=object_key,
                    disk_path=disk_path,
                )
            )
    except Exception:
        await run_in_threadpool(cleanup_saved_files, saved)
        raise

    return saved


__all__ = [
    "MAX_ATTACHMENTS_PER_INCIDENT",
    "MAX_ATTACHMENT_BYTES",
    "SavedAttachmentFile",
    "UPLOADS_ROOT",
    "build_safe_content_disposition",
    "cleanup_saved_files",
    "detect_allowed_image_type",
    "get_uploads_root",
    "resolve_attachment_path",
    "sanitize_original_filename",
    "validate_and_save_incident_attachments",
]
