"""CLI entrypoint to preview or execute CampusGuard data retention policies.

Usage:
    cd backend
    python -m scripts.apply_retention --dry-run
    python -m scripts.apply_retention
"""

from __future__ import annotations

import argparse
import os
import sys

if __name__ == "__main__" and "app" not in sys.path:
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.services.retention_service import apply_retention_policies


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Apply documented CampusGuard retention windows cleanly."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Report eligible counts without deleting database rows.",
    )
    args = parser.parse_args(argv)

    db = SessionLocal()
    try:
        summary = apply_retention_policies(db, dry_run=args.dry_run)
        mode = "DRY-RUN" if summary.dry_run else "APPLIED"
        print(
            f"[{mode}] Retention summary at {summary.applied_at.isoformat()}:\n"
            f"  expired_verification_tokens={summary.expired_verification_tokens}\n"
            f"  expired_password_reset_tokens={summary.expired_password_reset_tokens}\n"
            f"  expired_refresh_tokens={summary.expired_refresh_tokens}\n"
            f"  aged_login_history={summary.aged_login_history}\n"
            f"  aged_scan_results={summary.aged_scan_results}\n"
            f"  aged_read_notifications={summary.aged_read_notifications}\n"
            f"  expired_demo_workspaces={summary.expired_demo_workspaces}"
        )
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
