"""Provision trusted ML model artifacts safely during Render build/startup.

Usage (from ``backend/``):
    python -m scripts.provision_ml_models --print-hashes
    python -m scripts.provision_ml_models --require-models
    python -m scripts.provision_ml_models --train-if-missing
    python -m scripts.provision_ml_models --train-if-missing --allow-synthetic-fallback

Why SHA-256 verification matters:
    ``joblib`` files use pickle deserialization internally. Never download `.joblib`
    artifacts into production without verifying a pinned 64-character SHA-256 digest
    before deserialization, even when downloading from a private team bucket.
"""

from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import logging
import os
from pathlib import Path
import posixpath
import re
import sys
from urllib.parse import SplitResult, quote, urlsplit

import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ml.features import FEATURE_NAMES, extract_feature_vector
from app.ml.train import (
    DEFAULT_MESSAGES_CSV,
    DEFAULT_URLS_CSV,
    MESSAGE_MODEL_FILENAME,
    METRICS_FILENAME,
    URL_MODEL_FILENAME,
    run_training,
)
from app.services.analysis_service import clear_model_cache, get_models_dir
from app.services.storage_service import normalize_supabase_project_url

logger = logging.getLogger(__name__)
MAX_ARTIFACT_BYTES = 100 * 1024 * 1024  # 100 MB safety cap per downloaded artifact
_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
_REQUEST_TIMEOUT = httpx.Timeout(60.0, connect=15.0)
_DEFAULT_ML_BUCKET = "ml-models"


def sha256_file(path: Path) -> str:
    """Compute hex SHA-256 digest of a local file without excessive memory usage."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(256 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _effective_port(parsed: SplitResult) -> int | None:
    if parsed.port is not None:
        return parsed.port
    if parsed.scheme == "https":
        return 443
    if parsed.scheme == "http":
        return 80
    return None


def _is_disallowed_ip_or_local_host(hostname: str) -> bool:
    lowered = hostname.strip().lower().rstrip(".")
    if not lowered or lowered in {"localhost", "ip6-localhost"}:
        return True
    if lowered.endswith((".localhost", ".local", ".internal")):
        return True
    try:
        ip_obj = ipaddress.ip_address(lowered)
    except ValueError:
        return False
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_trusted_download_url(
    url: str,
    *,
    allow_http: bool = False,
) -> SplitResult:
    """Validate that a remote artifact URL uses HTTPS and has a safe non-local authority."""
    cleaned = url.strip()
    parsed = urlsplit(cleaned)
    if parsed.scheme != "https" and not (allow_http and parsed.scheme == "http"):
        raise ValueError(f"Refusing non-HTTPS artifact URL scheme '{parsed.scheme}'.")
    if parsed.username or parsed.password:
        raise ValueError("Refusing artifact URL containing embedded user credentials.")
    hostname = (parsed.hostname or "").strip()
    if not hostname:
        raise ValueError("Refusing artifact URL with an empty hostname.")
    if not allow_http and _is_disallowed_ip_or_local_host(hostname):
        raise ValueError(
            f"Refusing untrusted local or private artifact destination host '{hostname}'."
        )
    return parsed


def build_supabase_storage_headers(supabase_key: str) -> dict[str, str]:
    """Build headers supporting modern `sb_secret_` keys and legacy service_role JWTs."""
    key = supabase_key.strip()
    headers = {
        "apikey": key,
        "User-Agent": "CampusGuard-MLProvisioner/1.0",
    }
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def is_exact_supabase_storage_url(
    download_parsed: SplitResult,
    supabase_url: str,
) -> bool:
    """Verify exact scheme, host, port, and Storage `/storage/v1/object/` path match."""
    normalized_supa = normalize_supabase_project_url(supabase_url)
    if not normalized_supa:
        return False
    supa_parsed = urlsplit(normalized_supa)
    if not supa_parsed.hostname:
        return False
    if download_parsed.scheme != supa_parsed.scheme:
        return False
    if (download_parsed.hostname or "").lower() != supa_parsed.hostname.lower():
        return False
    if _effective_port(download_parsed) != _effective_port(supa_parsed):
        return False

    raw_path = download_parsed.path or ""
    if ".." in raw_path.split("/"):
        return False
    norm_path = posixpath.normpath(raw_path)
    return norm_path.startswith("/storage/v1/object/")


def verify_artifact_compatibility(path: Path, *, artifact_name: str) -> dict[str, str]:
    """Verify downloaded artifact schema and scikit-learn compatibility before promotion."""
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"Artifact '{artifact_name}' is missing or empty.")

    if artifact_name == METRICS_FILENAME:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("metrics.json must deserialize into a JSON object.")
        return {
            "artifact": artifact_name,
            "data_source": str(payload.get("data_source", "unknown")),
        }

    import joblib

    bundle = joblib.load(path)
    if not isinstance(bundle, dict) or "model" not in bundle:
        raise ValueError(
            f"ML artifact '{artifact_name}' does not contain the expected model bundle dictionary."
        )
    model = bundle["model"]
    if not hasattr(model, "predict_proba"):
        raise ValueError(
            f"ML artifact '{artifact_name}' model object lacks required predict_proba method."
        )

    if artifact_name == URL_MODEL_FILENAME:
        feature_names = bundle.get("feature_names")
        if list(feature_names or []) != list(FEATURE_NAMES):
            raise ValueError(
                "URL ML model feature schema does not match app.ml.features.FEATURE_NAMES."
            )
        sample_vec = extract_feature_vector("https://portal.university.example.test/courses")
        probs = model.predict_proba([sample_vec])
        if len(probs) != 1 or len(probs[0]) < 2:
            raise ValueError("URL ML model failed compatibility inference sanity check.")
    elif artifact_name == MESSAGE_MODEL_FILENAME:
        probs = model.predict_proba(["Library study hours are extended during finals week."])
        if len(probs) != 1 or len(probs[0]) < 2:
            raise ValueError("Message ML model failed compatibility inference sanity check.")

    return {
        "artifact": artifact_name,
        "model_version": str(bundle.get("model_version", "unknown")),
    }


def _download_verified_file(
    *,
    url: str,
    dest_path: Path,
    expected_sha256: str = "",
    require_sha256: bool = True,
    allow_http: bool = False,
    headers: dict[str, str] | None = None,
    transport: httpx.BaseTransport | None = None,
    verify_compatibility: bool = True,
) -> None:
    validate_trusted_download_url(url, allow_http=allow_http)

    normalized_expected = expected_sha256.strip().lower()
    if require_sha256 and not _SHA256_RE.match(normalized_expected):
        raise ValueError(
            f"A 64-char hex SHA-256 digest is required before trusting '{dest_path.name}'."
        )

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.with_suffix(dest_path.suffix + ".tmp")
    tmp_path.unlink(missing_ok=True)

    hasher = hashlib.sha256()
    written = 0
    try:
        with httpx.Client(
            timeout=_REQUEST_TIMEOUT,
            follow_redirects=False,
            transport=transport,
        ) as client:
            with client.stream("GET", url.strip(), headers=headers) as resp:
                if 300 <= resp.status_code < 400:
                    raise ValueError(
                        f"Refusing HTTP {resp.status_code} redirect while downloading '{dest_path.name}'."
                    )
                resp.raise_for_status()
                declared_len = resp.headers.get("content-length")
                if declared_len and declared_len.isdigit() and int(declared_len) > MAX_ARTIFACT_BYTES:
                    raise ValueError(
                        f"Artifact '{dest_path.name}' exceeded max 100 MB limit."
                    )
                with tmp_path.open("wb") as out:
                    for chunk in resp.iter_bytes(chunk_size=256 * 1024):
                        written += len(chunk)
                        if written > MAX_ARTIFACT_BYTES:
                            raise ValueError(
                                f"Artifact '{dest_path.name}' exceeded max 100 MB limit."
                            )
                        hasher.update(chunk)
                        out.write(chunk)

        if written == 0:
            raise ValueError(f"Downloaded artifact '{dest_path.name}' was empty.")

        actual = hasher.hexdigest()
        if normalized_expected and actual != normalized_expected:
            raise ValueError(
                f"SHA-256 mismatch for '{dest_path.name}': expected {normalized_expected}, got {actual}."
            )

        if verify_compatibility:
            verify_artifact_compatibility(tmp_path, artifact_name=dest_path.name)

        tmp_path.replace(dest_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def _resolve_artifact_download_specs(
    target_dir: Path,
) -> list[tuple[Path, str, str, bool]]:
    supabase_url = normalize_supabase_project_url(os.getenv("SUPABASE_URL", ""))
    bucket = (os.getenv("ML_MODELS_BUCKET") or _DEFAULT_ML_BUCKET).strip() or _DEFAULT_ML_BUCKET
    release_prefix = os.getenv("ML_MODELS_RELEASE_PREFIX", "").strip().strip("/")

    def _default_release_url(filename: str) -> str:
        if not supabase_url or not release_prefix:
            return ""
        encoded_bucket = quote(bucket, safe="")
        encoded_key = quote(f"{release_prefix}/{filename}", safe="/")
        return f"{supabase_url}/storage/v1/object/{encoded_bucket}/{encoded_key}"

    url_model_url = os.getenv("ML_URL_MODEL_URL", "").strip() or _default_release_url(URL_MODEL_FILENAME)
    msg_model_url = os.getenv("ML_MESSAGE_MODEL_URL", "").strip() or _default_release_url(MESSAGE_MODEL_FILENAME)
    metrics_url = os.getenv("ML_METRICS_URL", "").strip() or _default_release_url(METRICS_FILENAME)

    return [
        (
            target_dir / URL_MODEL_FILENAME,
            url_model_url,
            os.getenv("ML_URL_MODEL_SHA256", "").strip(),
            True,
        ),
        (
            target_dir / MESSAGE_MODEL_FILENAME,
            msg_model_url,
            os.getenv("ML_MESSAGE_MODEL_SHA256", "").strip(),
            True,
        ),
        (
            target_dir / METRICS_FILENAME,
            metrics_url,
            os.getenv("ML_METRICS_SHA256", "").strip(),
            False,
        ),
    ]


def provision_models(
    *,
    models_dir: Path | None = None,
    train_if_missing: bool = False,
    allow_synthetic_fallback: bool = False,
    allow_unverified_urls: bool = False,
    allow_http: bool = False,
    require_models: bool | None = None,
    force_download: bool = False,
    verify_compatibility: bool = True,
    transport: httpx.BaseTransport | None = None,
) -> dict[str, str]:
    """Ensure ML artifacts exist via trusted SHA-256 verified download or explicit training."""
    target_dir = (models_dir or get_models_dir()).resolve()
    target_dir.mkdir(parents=True, exist_ok=True)

    is_prod = os.getenv("ENV", "").strip().lower() == "production"
    strict_required = (
        require_models
        if require_models is not None
        else (os.getenv("REQUIRE_ML_MODELS", "").strip().lower() == "true" or is_prod)
    )
    if strict_required and allow_unverified_urls:
        raise ValueError(
            "allow_unverified_urls cannot be used when trained ML models are strictly required."
        )

    supabase_key = (
        os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.getenv("SUPABASE_SECRET_KEY", "").strip()
    )
    supabase_url = normalize_supabase_project_url(os.getenv("SUPABASE_URL", ""))

    def _headers_for(download_url: str) -> dict[str, str] | None:
        if not supabase_url or not supabase_key:
            return None
        parsed = validate_trusted_download_url(download_url, allow_http=allow_http)
        if is_exact_supabase_storage_url(parsed, supabase_url):
            return build_supabase_storage_headers(supabase_key)
        return None

    env_downloads = _resolve_artifact_download_specs(target_dir)
    for dest_path, download_url, digest, needs_hash in env_downloads:
        norm_digest = digest.strip().lower()
        already_exists = dest_path.is_file()
        if already_exists and not force_download:
            if norm_digest:
                existing_digest = sha256_file(dest_path)
                if existing_digest == norm_digest:
                    continue
                if not download_url:
                    raise ValueError(
                        f"Existing '{dest_path.name}' SHA-256 ({existing_digest}) does not match "
                        f"pinned digest {norm_digest} and no download URL was provided."
                    )
            else:
                continue

        if not download_url:
            continue

        _download_verified_file(
            url=download_url,
            dest_path=dest_path,
            expected_sha256=norm_digest,
            require_sha256=needs_hash and not allow_unverified_urls,
            allow_http=allow_http,
            headers=_headers_for(download_url),
            transport=transport,
            verify_compatibility=verify_compatibility,
        )
        clear_model_cache()
        print(f"Downloaded verified artifact: {dest_path.name} ({dest_path.stat().st_size} bytes)")

    url_model_path = target_dir / URL_MODEL_FILENAME
    msg_model_path = target_dir / MESSAGE_MODEL_FILENAME
    metrics_path = target_dir / METRICS_FILENAME

    missing = [
        name
        for name, p in (
            (URL_MODEL_FILENAME, url_model_path),
            (MESSAGE_MODEL_FILENAME, msg_model_path),
        )
        if not p.is_file()
    ]

    if missing and train_if_missing:
        has_real_csvs = DEFAULT_URLS_CSV.is_file() and DEFAULT_MESSAGES_CSV.is_file()
        if has_real_csvs or allow_synthetic_fallback:
            run_training(models_dir=target_dir)
            clear_model_cache()
            missing = []
        else:
            print(
                "Skipping ML training: data/raw/urls.csv or data/raw/messages.csv missing "
                "and --allow-synthetic-fallback was not set."
            )

    if url_model_path.is_file() and msg_model_path.is_file():
        if strict_required and verify_compatibility:
            verify_artifact_compatibility(url_model_path, artifact_name=URL_MODEL_FILENAME)
            verify_artifact_compatibility(msg_model_path, artifact_name=MESSAGE_MODEL_FILENAME)
            if metrics_path.is_file():
                verify_artifact_compatibility(metrics_path, artifact_name=METRICS_FILENAME)
        return {"status": "ready", "models_dir": str(target_dir)}

    if strict_required:
        raise RuntimeError(
            "Required trained ML model artifacts are unavailable "
            f"({', '.join(missing)}) in {target_dir}. Configure pinned private Supabase "
            "ML artifact URLs and SHA-256 checksums before starting deployment."
        )

    print(
        "WARNING: ML artifacts unavailable "
        f"({', '.join(missing)}); runtime will use deterministic rules-only fallback."
    )
    return {"status": "rules_fallback", "models_dir": str(target_dir)}


def verify_local_models(
    *,
    models_dir: Path | None = None,
    url_sha256: str | None = None,
    msg_sha256: str | None = None,
    metrics_sha256: str | None = None,
) -> dict[str, object]:
    """Fast local presence and pinned SHA-256 verification without network or model retraining."""
    target_dir = (models_dir or get_models_dir()).resolve()
    expected_hashes = {
        URL_MODEL_FILENAME: (
            url_sha256 if url_sha256 is not None else os.getenv("ML_URL_MODEL_SHA256", "")
        )
        .strip()
        .lower(),
        MESSAGE_MODEL_FILENAME: (
            msg_sha256 if msg_sha256 is not None else os.getenv("ML_MESSAGE_MODEL_SHA256", "")
        )
        .strip()
        .lower(),
        METRICS_FILENAME: (
            metrics_sha256 if metrics_sha256 is not None else os.getenv("ML_METRICS_SHA256", "")
        )
        .strip()
        .lower(),
    }

    missing: list[str] = []
    mismatches: list[str] = []
    sizes_bytes: dict[str, int] = {}

    for fname in (URL_MODEL_FILENAME, MESSAGE_MODEL_FILENAME):
        fpath = target_dir / fname
        if not fpath.is_file() or fpath.stat().st_size <= 0:
            missing.append(fname)
            continue
        sizes_bytes[fname] = int(fpath.stat().st_size)
        pinned = expected_hashes[fname]
        if pinned and sha256_file(fpath) != pinned:
            mismatches.append(fname)

    metrics_path = target_dir / METRICS_FILENAME
    if metrics_path.is_file() and metrics_path.stat().st_size > 0:
        sizes_bytes[METRICS_FILENAME] = int(metrics_path.stat().st_size)
        if expected_hashes[METRICS_FILENAME] and sha256_file(metrics_path) != expected_hashes[METRICS_FILENAME]:
            mismatches.append(METRICS_FILENAME)
    elif expected_hashes[METRICS_FILENAME]:
        missing.append(METRICS_FILENAME)

    status = "present"
    if missing:
        status = "missing"
    elif mismatches:
        status = "checksum_mismatch"

    return {
        "status": status,
        "models_dir": str(target_dir),
        "missing": missing,
        "mismatches": mismatches,
        "sizes_bytes": sizes_bytes,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision trusted ML artifacts for CampusGuard.")
    parser.add_argument(
        "--print-hashes",
        action="store_true",
        help="Print file sizes and SHA-256 digests of local model artifacts.",
    )
    parser.add_argument(
        "--verify-local",
        action="store_true",
        help="Verify local model artifacts exist and match any configured SHA-256 digests.",
    )
    parser.add_argument(
        "--train-if-missing",
        action="store_true",
        help="Run training when artifacts are absent and local CSV datasets exist.",
    )
    parser.add_argument(
        "--allow-synthetic-fallback",
        action="store_true",
        help="Allow synthetic prototype model generation when raw CSVs are missing.",
    )
    parser.add_argument(
        "--allow-unverified-urls",
        action="store_true",
        help="Development only: allow downloading artifacts without pinned SHA-256 digests.",
    )
    parser.add_argument(
        "--require-models",
        action="store_true",
        help="Exit non-zero if trained ML models are missing or fail verification.",
    )
    parser.add_argument(
        "--force-download",
        action="store_true",
        help="Re-download configured artifacts atomically even if local files exist.",
    )
    args = parser.parse_args()

    target_dir = get_models_dir()
    if args.verify_local:
        local_result = verify_local_models(models_dir=target_dir)
        print(f"ML local verification: {local_result}")
        return 0 if local_result["status"] == "present" else 1

    if args.print_hashes:
        for fname in (URL_MODEL_FILENAME, MESSAGE_MODEL_FILENAME, METRICS_FILENAME):
            fpath = target_dir / fname
            if fpath.is_file():
                print(
                    f"{fname}: {fpath.stat().st_size} bytes "
                    f"({fpath.stat().st_size / (1024 * 1024):.2f} MiB) | sha256={sha256_file(fpath)}"
                )
            else:
                print(f"{fname}: MISSING in {target_dir}")
        return 0

    try:
        result = provision_models(
            models_dir=target_dir,
            train_if_missing=args.train_if_missing,
            allow_synthetic_fallback=args.allow_synthetic_fallback,
            allow_unverified_urls=args.allow_unverified_urls,
            require_models=args.require_models or None,
            force_download=args.force_download,
        )
    except Exception as exc:
        print(f"ERROR: ML provisioning failed: {exc}", file=sys.stderr)
        return 1

    print(f"ML provisioning complete: {result}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
