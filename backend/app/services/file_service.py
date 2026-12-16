"""Secure file validation and disk storage for incident image attachments."""

import re
import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote

from fastapi import HTTPException, UploadFile

from app.core.config import settings

MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024  # 5 MB per file
MAX_ATTACHMENTS_PER_INCIDENT = 3
UPLOADS_ROOT = Path(__file__).resolve().parents[2] / "uploads"


def get_uploads_root() -> Path:
    """Resolve persistent attachment storage directory (UPLOAD_DIR override when set)."""
    configured = settings.UPLOAD_DIR.strip()
    if configured:
        return Path(configured).resolve()
    return UPLOADS_ROOT.resolve()

_ASCII_FILENAME_SAFE = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass(frozen=True)
class SavedAttachmentFile:
    """Metadata and disk location for a validated, persisted attachment."""

    original_filename: str
    stored_filename: str
    content_type: str
    size_bytes: int
    disk_path: Path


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


def _institution_upload_dir(institution_id: str) -> Path:
    safe_inst_id = re.sub(r"[^A-Za-z0-9_-]", "", institution_id)
    if not safe_inst_id or safe_inst_id != institution_id:
        raise HTTPException(status_code=400, detail="Invalid institution scope.")
    root_dir = get_uploads_root()
    base_dir = (root_dir / "incidents" / safe_inst_id).resolve()
    if not base_dir.is_relative_to(root_dir):
        raise HTTPException(status_code=400, detail="Invalid storage path.")
    return base_dir


def resolve_attachment_path(institution_id: str, stored_filename: str) -> Path:
    """Resolve an existing attachment disk path while blocking path traversal."""
    inst_dir = _institution_upload_dir(institution_id)
    candidate = (inst_dir / stored_filename).resolve()
    if candidate.parent != inst_dir or not candidate.is_file():
        raise HTTPException(status_code=404, detail="Attachment not found.")
    return candidate


def cleanup_saved_files(saved_files: list[SavedAttachmentFile]) -> None:
    """Best-effort cleanup of written files when a database transaction fails."""
    for item in saved_files:
        try:
            item.disk_path.unlink(missing_ok=True)
        except OSError:
            pass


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
    """Validate count, size, and magic bytes, then persist files using UUID names."""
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

    target_dir = _institution_upload_dir(institution_id)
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

            target_dir.mkdir(parents=True, exist_ok=True)
            disk_path = (target_dir / stored_name).resolve()
            if disk_path.parent != target_dir:
                raise HTTPException(status_code=400, detail="Invalid file storage path.")

            disk_path.write_bytes(data)
            saved.append(
                SavedAttachmentFile(
                    original_filename=safe_original,
                    stored_filename=stored_name,
                    content_type=content_type,
                    size_bytes=len(data),
                    disk_path=disk_path,
                )
            )
    except Exception:
        cleanup_saved_files(saved)
        raise

    return saved
