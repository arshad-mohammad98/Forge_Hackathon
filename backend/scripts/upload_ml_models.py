r"""Upload verified ML model artifacts to the private Supabase `ml-models` bucket.

Usage (from ``backend/``):
    .\venv\Scripts\python.exe -m scripts.upload_ml_models
    .\venv\Scripts\python.exe -m scripts.upload_ml_models --release v1-hackathon

Security & Integrity Guarantees:
- Never modifies or retrains local models.
- Never uploads datasets, `.env` files, database files, or attachments.
- Refuses to upload unless the target Supabase bucket exists AND is private.
- Uses versioned object prefixes (`releases/<tag>/...`) with `x-upsert: false` and a
  pre-flight existence check so existing remote artifacts are never overwritten.
- Supports both modern `sb_secret_...` keys (`apikey` header only) and legacy JWTs.
- Immediately downloads uploaded artifacts into an isolated temporary directory, verifies
  exact SHA-256 digests before deserialization, and runs harmless synthetic inference.
- Never prints secrets, API keys, or headers.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import quote

from dotenv import dotenv_values
import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ml.train import MESSAGE_MODEL_FILENAME, METRICS_FILENAME, URL_MODEL_FILENAME
from app.services.analysis_service import (
    analyze_content,
    analyze_message,
    analyze_url,
    clear_model_cache,
    get_models_dir,
)
from app.services.storage_service import (
    PLACEHOLDER_SUPABASE_SECRET_KEYS,
    PLACEHOLDER_SUPABASE_URL,
    SupabasePrivateStorage,
    normalize_supabase_project_url,
)
from scripts.provision_ml_models import (
    _REQUEST_TIMEOUT,
    build_supabase_storage_headers,
    provision_models,
    sha256_file,
    validate_trusted_download_url,
    verify_artifact_compatibility,
)

DEFAULT_ENV_PATH = BACKEND_DIR / ".env"
ALLOWED_ARTIFACT_FILES: tuple[tuple[str, str], ...] = (
    (URL_MODEL_FILENAME, "application/octet-stream"),
    (MESSAGE_MODEL_FILENAME, "application/octet-stream"),
    (METRICS_FILENAME, "application/json"),
)
_RELEASE_TAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$")


@dataclass(frozen=True)
class UploadedArtifactSummary:
    """Credential-free summary for a single uploaded ML artifact."""

    filename: str
    object_key: str
    download_url: str
    size_bytes: int
    sha256: str


def _load_merged_env(env_path: Path = DEFAULT_ENV_PATH) -> dict[str, str]:
    raw_env: dict[str, str] = {}
    if env_path.is_file():
        raw_env = {
            k: str(v)
            for k, v in dotenv_values(env_path).items()
            if v is not None
        }
    return {**raw_env, **os.environ}


def build_default_release_tag(models_dir: Path, digests: dict[str, str]) -> str:
    """Build a readable, immutable release identifier from metrics timestamp and SHA prefix."""
    metrics_path = models_dir / METRICS_FILENAME
    ts_part = "release"
    if metrics_path.is_file():
        try:
            payload = json.loads(metrics_path.read_text(encoding="utf-8"))
            raw_ts = str(payload.get("trained_at") or "").strip()
            compact = re.sub(r"[^0-9T]", "", raw_ts.split(".", 1)[0])
            if len(compact) >= 8:
                ts_part = f"{compact}Z"
        except (ValueError, OSError):
            pass
    short_hash = (digests.get(URL_MODEL_FILENAME) or "00000000")[:8]
    return f"{ts_part}-{short_hash}"


def _build_object_url(supabase_url: str, bucket: str, object_key: str) -> str:
    encoded_bucket = quote(bucket, safe="")
    encoded_key = quote(object_key, safe="/")
    return f"{supabase_url}/storage/v1/object/{encoded_bucket}/{encoded_key}"


def _remote_object_exists(
    *,
    client: httpx.Client,
    supabase_url: str,
    bucket: str,
    object_key: str,
    headers: dict[str, str],
) -> bool:
    """Check whether a remote object already exists without modifying or overwriting it."""
    url = _build_object_url(supabase_url, bucket, object_key)
    resp = client.head(url, headers=headers)
    if resp.status_code == 200:
        return True
    if resp.status_code in {400, 404}:
        return False
    if resp.status_code == 405:
        info_url = f"{supabase_url}/storage/v1/object/info/{quote(bucket, safe='')}/{quote(object_key, safe='/')}"
        info_resp = client.get(info_url, headers=headers)
        if info_resp.status_code == 200:
            return True
        if info_resp.status_code in {400, 404}:
            return False
    raise RuntimeError(
        f"Unexpected HTTP {resp.status_code} while checking existing object '{object_key}'."
    )


def upload_and_verify_artifacts(
    *,
    models_dir: Path | None = None,
    bucket: str = "ml-models",
    release_tag: str | None = None,
    env_path: Path = DEFAULT_ENV_PATH,
    transport: httpx.BaseTransport | None = None,
) -> list[UploadedArtifactSummary]:
    """Validate bucket privacy, upload versioned ML artifacts without overwrite, and verify round-trip."""
    merged = _load_merged_env(env_path)
    supabase_url = normalize_supabase_project_url(merged.get("SUPABASE_URL", ""))
    supabase_key = (
        merged.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or merged.get("SUPABASE_SECRET_KEY", "").strip()
    )
    if not supabase_url or supabase_url == PLACEHOLDER_SUPABASE_URL:
        raise RuntimeError("SUPABASE_URL must be configured before uploading ML artifacts.")
    if not supabase_key or supabase_key in PLACEHOLDER_SUPABASE_SECRET_KEYS:
        raise RuntimeError(
            "SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be configured before uploading."
        )

    validate_trusted_download_url(supabase_url)

    source_dir = (models_dir or get_models_dir()).resolve()
    local_digests: dict[str, str] = {}
    local_paths: dict[str, Path] = {}
    for filename, _content_type in ALLOWED_ARTIFACT_FILES:
        fpath = source_dir / filename
        if not fpath.is_file():
            raise FileNotFoundError(f"Required local artifact missing: {fpath}")
        verify_artifact_compatibility(fpath, artifact_name=filename)
        local_digests[filename] = sha256_file(fpath)
        local_paths[filename] = fpath

    storage_client = SupabasePrivateStorage(
        supabase_url=supabase_url,
        service_role_key=supabase_key,
        bucket=bucket,
        timeout_seconds=30.0,
        transport=transport,
    )
    bucket_info = storage_client.inspect_bucket_readonly()
    if not bucket_info.get("connected"):
        raise RuntimeError(
            f"Unable to connect to Supabase Storage ({bucket_info.get('error', 'unknown error')})."
        )
    if not bucket_info.get("bucket_exists"):
        raise RuntimeError(f"Private bucket '{bucket}' does not exist in Supabase Storage.")
    if bucket_info.get("bucket_private") is not True:
        raise RuntimeError(
            f"Refusing upload: bucket '{bucket}' is not private (public={bucket_info.get('bucket_private')})."
        )

    resolved_tag = (release_tag or build_default_release_tag(source_dir, local_digests)).strip()
    if not _RELEASE_TAG_RE.match(resolved_tag):
        raise ValueError(
            f"Invalid release tag '{resolved_tag}'; expected alphanumeric/dot/dash/underscore (2..64 chars)."
        )

    headers = build_supabase_storage_headers(supabase_key)
    summaries: list[UploadedArtifactSummary] = []

    with httpx.Client(
        timeout=_REQUEST_TIMEOUT,
        follow_redirects=False,
        transport=transport,
    ) as client:
        for filename, _content_type in ALLOWED_ARTIFACT_FILES:
            object_key = f"releases/{resolved_tag}/{filename}"
            if _remote_object_exists(
                client=client,
                supabase_url=supabase_url,
                bucket=bucket,
                object_key=object_key,
                headers=headers,
            ):
                raise RuntimeError(
                    f"Remote object '{bucket}/{object_key}' already exists; "
                    "pass a new --release tag instead of overwriting existing artifacts."
                )

        for filename, content_type in ALLOWED_ARTIFACT_FILES:
            fpath = local_paths[filename]
            object_key = f"releases/{resolved_tag}/{filename}"
            upload_url = _build_object_url(supabase_url, bucket, object_key)
            upload_headers = {
                **headers,
                "Content-Type": content_type,
                "x-upsert": "false",
            }
            payload = fpath.read_bytes()
            resp = client.post(upload_url, headers=upload_headers, content=payload)
            if 300 <= resp.status_code < 400:
                raise RuntimeError(
                    f"Refusing HTTP {resp.status_code} redirect during upload of '{filename}'."
                )
            if resp.status_code == 409:
                raise RuntimeError(
                    f"Remote object '{bucket}/{object_key}' already exists (HTTP 409); never overwriting."
                )
            if resp.status_code >= 400:
                raise RuntimeError(
                    f"Upload failed for '{object_key}' with HTTP {resp.status_code}."
                )
            summaries.append(
                UploadedArtifactSummary(
                    filename=filename,
                    object_key=object_key,
                    download_url=upload_url,
                    size_bytes=len(payload),
                    sha256=local_digests[filename],
                )
            )

    # Round-trip verification in an isolated temporary directory.
    by_name = {item.filename: item for item in summaries}
    env_backup = {
        k: os.environ.get(k)
        for k in (
            "SUPABASE_URL",
            "SUPABASE_SERVICE_ROLE_KEY",
            "SUPABASE_SECRET_KEY",
            "ML_URL_MODEL_URL",
            "ML_URL_MODEL_SHA256",
            "ML_MESSAGE_MODEL_URL",
            "ML_MESSAGE_MODEL_SHA256",
            "ML_METRICS_URL",
            "ML_METRICS_SHA256",
            "ML_MODELS_BUCKET",
            "ML_MODELS_RELEASE_PREFIX",
        )
    }
    try:
        os.environ["SUPABASE_URL"] = supabase_url
        os.environ["SUPABASE_SERVICE_ROLE_KEY"] = supabase_key
        os.environ["ML_URL_MODEL_URL"] = by_name[URL_MODEL_FILENAME].download_url
        os.environ["ML_URL_MODEL_SHA256"] = by_name[URL_MODEL_FILENAME].sha256
        os.environ["ML_MESSAGE_MODEL_URL"] = by_name[MESSAGE_MODEL_FILENAME].download_url
        os.environ["ML_MESSAGE_MODEL_SHA256"] = by_name[MESSAGE_MODEL_FILENAME].sha256
        os.environ["ML_METRICS_URL"] = by_name[METRICS_FILENAME].download_url
        os.environ["ML_METRICS_SHA256"] = by_name[METRICS_FILENAME].sha256
        os.environ["ML_MODELS_BUCKET"] = bucket
        os.environ["ML_MODELS_RELEASE_PREFIX"] = f"releases/{resolved_tag}"

        with tempfile.TemporaryDirectory(prefix="campusguard_ml_verify_") as tmp_dir:
            verify_dir = Path(tmp_dir)
            clear_model_cache()
            provision_result = provision_models(
                models_dir=verify_dir,
                require_models=True,
                force_download=True,
                transport=transport,
            )
            if provision_result.get("status") != "ready":
                raise RuntimeError(f"Round-trip provisioning failed: {provision_result}")

            for item in summaries:
                downloaded = verify_dir / item.filename
                downloaded_sha = sha256_file(downloaded)
                if downloaded_sha != item.sha256:
                    raise RuntimeError(
                        f"Round-trip SHA-256 mismatch for '{item.filename}': "
                        f"expected {item.sha256}, got {downloaded_sha}."
                    )

            clear_model_cache()
            safe_url = analyze_url(
                "https://portal.university.example.test/courses",
                models_dir=verify_dir,
            )
            phish_url = analyze_url(
                "https://paypal-secure-login.example.test/verify?user=123",
                models_dir=verify_dir,
            )
            safe_msg = analyze_message(
                "Reminder: CS lab moves to Room 204 next Monday.",
                models_dir=verify_dir,
            )
            scam_msg = analyze_content(
                "Urgent: verify your campus account password immediately and send 500 usd",
                "http://verify-login.example.test/reset",
                models_dir=verify_dir,
            )
            if "rules-only" in safe_url.model_version or "rules-only" in safe_msg.model_version:
                raise RuntimeError(
                    "Round-trip synthetic inference fell back to rules-only instead of using downloaded models."
                )
            print("Round-trip synthetic inference verification:")
            print(
                f"  - benign URL: classification={safe_url.classification} score={safe_url.risk_score} "
                f"ml_prob={safe_url.ml_probability} model={safe_url.model_version}"
            )
            print(
                f"  - phishing URL: classification={phish_url.classification} score={phish_url.risk_score} "
                f"ml_prob={phish_url.ml_probability} model={phish_url.model_version}"
            )
            print(
                f"  - benign msg: classification={safe_msg.classification} score={safe_msg.risk_score} "
                f"ml_prob={safe_msg.ml_probability} model={safe_msg.model_version}"
            )
            print(
                f"  - combined scam: classification={scam_msg.classification} score={scam_msg.risk_score} "
                f"model={scam_msg.model_version}"
            )
    finally:
        clear_model_cache()
        for k, prev in env_backup.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev

    return summaries


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Upload trained CampusGuard ML artifacts to private Supabase Storage and verify round-trip."
    )
    parser.add_argument(
        "--bucket",
        default=os.getenv("ML_MODELS_BUCKET", "ml-models"),
        help="Target private Supabase Storage bucket name (default: ml-models).",
    )
    parser.add_argument(
        "--release",
        default="",
        help="Optional immutable release version tag under releases/<tag>/.",
    )
    args = parser.parse_args()

    try:
        summaries = upload_and_verify_artifacts(
            bucket=args.bucket.strip() or "ml-models",
            release_tag=args.release.strip() or None,
        )
    except Exception as exc:
        print(f"ERROR: ML upload/verification failed: {exc}", file=sys.stderr)
        return 1

    print("\nUploaded & round-trip verified ML artifacts:")
    release_prefix = summaries[0].object_key.rsplit("/", 1)[0]
    for item in summaries:
        print(
            f"  - {item.filename}: bucket={args.bucket} object={item.object_key} "
            f"bytes={item.size_bytes} sha256={item.sha256}"
        )
    print("\nRecommended Render non-secret artifact configuration:")
    print(f"  ML_MODELS_BUCKET={args.bucket}")
    print(f"  ML_MODELS_RELEASE_PREFIX={release_prefix}")
    for item in summaries:
        if item.filename == URL_MODEL_FILENAME:
            print(f"  ML_URL_MODEL_SHA256={item.sha256}")
        elif item.filename == MESSAGE_MODEL_FILENAME:
            print(f"  ML_MESSAGE_MODEL_SHA256={item.sha256}")
        elif item.filename == METRICS_FILENAME:
            print(f"  ML_METRICS_SHA256={item.sha256}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
