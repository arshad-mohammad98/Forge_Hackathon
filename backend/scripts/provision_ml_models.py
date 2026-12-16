"""Provision trusted ML model artifacts safely during Render build/startup.

Usage (from ``backend/``):
    python -m scripts.provision_ml_models --print-hashes
    python -m scripts.provision_ml_models
    python -m scripts.provision_ml_models --train-if-missing
    python -m scripts.provision_ml_models --train-if-missing --allow-synthetic-fallback

Why SHA-256 verification matters:
    ``joblib`` files use pickle deserialization internally. Never download `.joblib`
    artifacts into production without verifying a pinned SHA-256 digest unless
    downloading directly from an authenticated private bucket controlled by the team.
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ml.train import (
    DEFAULT_MESSAGES_CSV,
    DEFAULT_URLS_CSV,
    MESSAGE_MODEL_FILENAME,
    METRICS_FILENAME,
    URL_MODEL_FILENAME,
    run_training,
)
from app.services.analysis_service import get_models_dir

logger = logging.getLogger(__name__)
MAX_ARTIFACT_BYTES = 100 * 1024 * 1024  # 100 MB safety cap per downloaded artifact


def sha256_file(path: Path) -> str:
    """Compute hex SHA-256 digest of a local file without excessive memory usage."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(256 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _download_verified_file(
    *,
    url: str,
    dest_path: Path,
    expected_sha256: str = "",
    require_sha256: bool = True,
    allow_http: bool = False,
    headers: dict[str, str] | None = None,
    transport: httpx.BaseTransport | None = None,
) -> None:
    parsed = urlsplit(url.strip())
    if parsed.scheme != "https" and not (allow_http and parsed.scheme == "http"):
        raise ValueError(f"Refusing non-HTTPS artifact URL scheme '{parsed.scheme}'.")

    normalized_expected = expected_sha256.strip().lower()
    if require_sha256 and len(normalized_expected) != 64:
        raise ValueError(
            f"A 64-char SHA-256 digest is required before trusting '{dest_path.name}'."
        )

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.with_suffix(dest_path.suffix + ".tmp")

    hasher = hashlib.sha256()
    written = 0
    try:
        with httpx.Client(
            timeout=60.0,
            follow_redirects=True,
            transport=transport,
        ) as client:
            with client.stream("GET", url.strip(), headers=headers) as resp:
                resp.raise_for_status()
                with tmp_path.open("wb") as out:
                    for chunk in resp.iter_bytes(chunk_size=256 * 1024):
                        written += len(chunk)
                        if written > MAX_ARTIFACT_BYTES:
                            raise ValueError(
                                f"Artifact '{dest_path.name}' exceeded max 100 MB limit."
                            )
                        hasher.update(chunk)
                        out.write(chunk)

        actual = hasher.hexdigest()
        if normalized_expected and actual != normalized_expected:
            raise ValueError(
                f"SHA-256 mismatch for '{dest_path.name}': expected {normalized_expected}, got {actual}."
            )
        tmp_path.replace(dest_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def provision_models(
    *,
    models_dir: Path | None = None,
    train_if_missing: bool = False,
    allow_synthetic_fallback: bool = False,
    allow_unverified_urls: bool = False,
    allow_http: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> dict[str, str]:
    """Ensure ML artifacts exist via trusted download or explicit training."""
    target_dir = (models_dir or get_models_dir()).resolve()
    target_dir.mkdir(parents=True, exist_ok=True)

    url_model_path = target_dir / URL_MODEL_FILENAME
    msg_model_path = target_dir / MESSAGE_MODEL_FILENAME
    metrics_path = target_dir / METRICS_FILENAME

    supabase_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")

    def _headers_for(download_url: str) -> dict[str, str] | None:
        if (
            supabase_url
            and supabase_key
            and download_url.startswith(supabase_url)
        ):
            return {
                "Authorization": f"Bearer {supabase_key}",
                "apikey": supabase_key,
            }
        return None

    env_downloads = [
        (
            url_model_path,
            os.getenv("ML_URL_MODEL_URL", "").strip(),
            os.getenv("ML_URL_MODEL_SHA256", "").strip(),
            True,
        ),
        (
            msg_model_path,
            os.getenv("ML_MESSAGE_MODEL_URL", "").strip(),
            os.getenv("ML_MESSAGE_MODEL_SHA256", "").strip(),
            True,
        ),
        (
            metrics_path,
            os.getenv("ML_METRICS_URL", "").strip(),
            "",
            False,
        ),
    ]

    for dest_path, download_url, digest, needs_hash in env_downloads:
        if dest_path.is_file() or not download_url:
            continue
        _download_verified_file(
            url=download_url,
            dest_path=dest_path,
            expected_sha256=digest,
            require_sha256=needs_hash and not allow_unverified_urls,
            allow_http=allow_http,
            headers=_headers_for(download_url),
            transport=transport,
        )
        print(f"Downloaded verified artifact: {dest_path.name} ({dest_path.stat().st_size} bytes)")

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
            missing = []
        else:
            print(
                "Skipping ML training: data/raw/urls.csv or data/raw/messages.csv missing "
                "and --allow-synthetic-fallback was not set."
            )

    if url_model_path.is_file() and msg_model_path.is_file():
        return {"status": "ready", "models_dir": str(target_dir)}

    print(
        "WARNING: ML artifacts unavailable "
        f"({', '.join(missing)}); runtime will use deterministic rules-only fallback."
    )
    return {"status": "rules_fallback", "models_dir": str(target_dir)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision trusted ML artifacts for CampusGuard.")
    parser.add_argument(
        "--print-hashes",
        action="store_true",
        help="Print file sizes and SHA-256 digests of local model artifacts.",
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
        help="Allow downloading artifacts from configured URLs without pinned SHA-256 digests.",
    )
    args = parser.parse_args()

    target_dir = get_models_dir()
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

    result = provision_models(
        models_dir=target_dir,
        train_if_missing=args.train_if_missing,
        allow_synthetic_fallback=args.allow_synthetic_fallback,
        allow_unverified_urls=args.allow_unverified_urls,
    )
    print(f"ML provisioning complete: {result}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
