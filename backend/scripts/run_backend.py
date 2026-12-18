r"""Process-scoped backend launcher supporting local SQLite and Supabase cloud modes.

Usage (from backend/):
    .\venv\Scripts\python.exe -m scripts.run_backend --mode local
    .\venv\Scripts\python.exe -m scripts.run_backend --mode cloud

Never writes credentials to disk or prints connection strings, passwords, or keys.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from dotenv import dotenv_values

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_ENV_PATH = BACKEND_DIR / ".env"

_PLACEHOLDER_SUPABASE_URL = "https://your-project.supabase.co"
_PLACEHOLDER_SUPABASE_KEYS = frozenset(
    {
        "your-supabase-service-role-key",
        "your-supabase-secret-key",
    }
)


@dataclass(frozen=True)
class RuntimeModeSummary:
    """Credential-free summary of the selected backend runtime configuration."""

    mode: str
    db_dialect: str
    db_host_pattern: str
    db_port: int | None
    storage_backend: str
    email_backend: str
    evaluation_signup_enabled: str
    demo_mode_enabled: str
    cookie_secure: str


def _mask_db_summary(raw_url: str) -> tuple[str, str, int | None]:
    """Extract dialect, masked host pattern, and port without importing app.core.config."""
    cleaned = raw_url.strip()
    if cleaned.startswith("sqlite"):
        return ("sqlite", "local-file", None)
    # Extract @host:port/path cleanly from the right of userinfo.
    scheme_sep = cleaned.find("://")
    rest = cleaned[scheme_sep + 3 :] if scheme_sep != -1 else cleaned
    authority = rest.split("/", 1)[0].split("?", 1)[0]
    hostport = authority.rsplit("@", 1)[-1]
    parsed = urlsplit(f"https://{hostport}")
    host = (parsed.hostname or "unknown").lower()
    port = parsed.port
    if host.endswith(".pooler.supabase.com"):
        prefix = host.split(".")[0].split("-")[0] or "aws"
        masked_host = f"{prefix}-*.pooler.supabase.com"
    elif host.endswith(".supabase.co"):
        masked_host = "*.supabase.co"
    else:
        masked_host = host
    return ("postgresql", masked_host, port)


def build_runtime_overrides(
    *,
    mode: str,
    env_path: Path = DEFAULT_ENV_PATH,
    host: str = "127.0.0.1",
) -> tuple[dict[str, str], RuntimeModeSummary]:
    """Compute process-scoped env overrides without importing app settings singletons."""
    raw_env = {
        k: str(v)
        for k, v in dotenv_values(env_path).items()
        if v is not None
    }
    merged = {**raw_env, **os.environ}
    normalized_mode = mode.strip().lower()
    if normalized_mode not in {"local", "cloud"}:
        raise ValueError(f"Unsupported backend mode '{mode}'; expected 'local' or 'cloud'.")

    overrides: dict[str, str] = {}
    if normalized_mode == "cloud":
        supa_db = merged.get("SUPABASE_DATABASE_URL", "").strip()
        if not supa_db or not supa_db.lower().startswith(
            ("postgres://", "postgresql://", "postgresql+psycopg://")
        ):
            raise RuntimeError(
                "SUPABASE_DATABASE_URL must be configured with a PostgreSQL URI before launching in cloud mode."
            )

        supa_url = merged.get("SUPABASE_URL", "").strip()
        supa_key = (
            merged.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
            or merged.get("SUPABASE_SECRET_KEY", "").strip()
        )
        if not supa_url or supa_url == _PLACEHOLDER_SUPABASE_URL:
            raise RuntimeError("SUPABASE_URL must be configured before launching in cloud mode.")
        if not supa_key or supa_key in _PLACEHOLDER_SUPABASE_KEYS:
            raise RuntimeError(
                "SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY must be configured for cloud mode."
            )

        overrides["DATABASE_URL"] = supa_db
        overrides["STORAGE_BACKEND"] = "supabase"
        if host in {"127.0.0.1", "localhost"}:
            fe_base = merged.get("FRONTEND_BASE_URL", "http://localhost:3000").strip().lower()
            if fe_base.startswith("http://"):
                overrides["COOKIE_SECURE"] = "false"

        effective_db = supa_db
        effective_storage = "supabase"
        effective_cookie_secure = overrides.get(
            "COOKIE_SECURE", merged.get("COOKIE_SECURE", "false")
        )
    else:
        effective_db = merged.get("DATABASE_URL", "sqlite:///./cyber_platform.db")
        effective_storage = merged.get("STORAGE_BACKEND", "local").strip() or "local"
        effective_cookie_secure = merged.get("COOKIE_SECURE", "false")

    dialect, masked_host, port = _mask_db_summary(effective_db)
    summary = RuntimeModeSummary(
        mode=normalized_mode,
        db_dialect=dialect,
        db_host_pattern=masked_host,
        db_port=port,
        storage_backend=effective_storage,
        email_backend=merged.get("EMAIL_BACKEND", "console").strip() or "console",
        evaluation_signup_enabled=merged.get("EVALUATION_SIGNUP_ENABLED", "false").strip(),
        demo_mode_enabled=merged.get("DEMO_MODE_ENABLED", "false").strip(),
        cookie_secure=str(effective_cookie_secure).strip().lower(),
    )
    return overrides, summary


def main(argv: list[str] | None = None) -> int:
    """Launch Uvicorn with process-scoped local or cloud runtime configuration."""
    parser = argparse.ArgumentParser(
        description="Start CampusGuard FastAPI in local SQLite mode or Supabase cloud mode."
    )
    parser.add_argument(
        "--mode",
        choices=("local", "cloud"),
        default="local",
        help="Runtime target: 'local' keeps .env defaults (SQLite); 'cloud' uses SUPABASE_DATABASE_URL + STORAGE_BACKEND=supabase.",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--forwarded-allow-ips", default="127.0.0.1")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate configuration and print sanitized mode summary without binding a port.",
    )
    args = parser.parse_args(argv)

    overrides, summary = build_runtime_overrides(mode=args.mode, host=args.host)
    for k, v in overrides.items():
        os.environ[k] = v

    os.environ.setdefault("OMP_NUM_THREADS", "1")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

    if "app.core.config" in sys.modules:
        raise RuntimeError(
            "app.core.config must not be imported before runtime overrides are applied."
        )

    db_port_label = f":{summary.db_port}" if summary.db_port else ""
    print(
        f"CampusGuard Backend Launcher -> mode={summary.mode}, "
        f"db={summary.db_dialect} ({summary.db_host_pattern}{db_port_label}), "
        f"storage={summary.storage_backend}, email={summary.email_backend}, "
        f"eval_signup={summary.evaluation_signup_enabled}, demo={summary.demo_mode_enabled}, "
        f"cookie_secure={summary.cookie_secure}, listen={args.host}:{args.port}"
    )

    if args.dry_run:
        return 0

    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))

    import uvicorn

    uvicorn.run(
        "app.main:app",
        host=args.host,
        port=args.port,
        workers=1,
        proxy_headers=True,
        forwarded_allow_ips=args.forwarded_allow_ips,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
