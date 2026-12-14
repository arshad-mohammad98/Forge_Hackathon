"""Evaluate threat, scam/phishing, benign-idiom, and URL behavior on eval_messages.json.

Usage (from ``backend/``):
    python -m app.ml.evaluate_eval_set
"""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.services.analysis_service import analyze_content

DEFAULT_FIXTURE = (
    Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "eval_messages.json"
)
CATEGORIES = ("none", "scam_phishing", "threat_harassment")


def run_evaluation(fixture_path: Path = DEFAULT_FIXTURE) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    cases = json.loads(fixture_path.read_text(encoding="utf-8"))
    rows: list[dict[str, Any]] = []

    tp: dict[str, int] = defaultdict(int)
    fp: dict[str, int] = defaultdict(int)
    fn: dict[str, int] = defaultdict(int)
    support: dict[str, int] = defaultdict(int)

    for case in cases:
        res = analyze_content(case.get("text", ""), case.get("url", ""))
        expected = str(case["expected_category"])
        predicted = res.category
        passed = predicted == expected

        support[expected] += 1
        if passed:
            tp[expected] += 1
        else:
            fp[predicted] += 1
            fn[expected] += 1

        sample = (case.get("text") or case.get("url") or "").strip()
        rows.append(
            {
                "id": case["id"],
                "group": case["group"],
                "sample": sample,
                "expected": expected,
                "predicted": predicted,
                "risk_score": res.risk_score,
                "threat_score": res.threat_score,
                "classification": res.classification,
                "passed": passed,
                "signals": [s.code for s in res.signals],
            }
        )

    per_category: dict[str, dict[str, Any]] = {}
    for cat in CATEGORIES:
        cat_tp = tp[cat]
        cat_fp = fp[cat]
        cat_fn = fn[cat]
        precision = round(cat_tp / (cat_tp + cat_fp), 4) if (cat_tp + cat_fp) > 0 else 0.0
        recall = round(cat_tp / (cat_tp + cat_fn), 4) if (cat_tp + cat_fn) > 0 else 0.0
        per_category[cat] = {
            "support": support[cat],
            "tp": cat_tp,
            "fp": cat_fp,
            "fn": cat_fn,
            "precision": precision,
            "recall": recall,
        }

    summary = {
        "total": len(rows),
        "passed": sum(1 for r in rows if r["passed"]),
        "failed": sum(1 for r in rows if not r["passed"]),
        "per_category": per_category,
    }
    return rows, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate fixed rules+ML pipeline on eval_messages.json")
    parser.add_argument("--fixture", default=str(DEFAULT_FIXTURE))
    args = parser.parse_args()

    rows, summary = run_evaluation(Path(args.fixture))
    print(f"Evaluation dataset: {args.fixture} ({summary['total']} items)")
    print("-" * 124)
    print(
        f"{'ID':<14} {'Expected':<18} {'Predicted':<18} {'Risk':>4} {'Thr':>4} "
        f"{'Class':<12} {'Status':<6} {'Sample'}"
    )
    print("-" * 124)
    for row in rows:
        snippet = row["sample"][:46] + ("..." if len(row["sample"]) > 46 else "")
        status = "PASS" if row["passed"] else "FAIL"
        print(
            f"{row['id']:<14} {row['expected']:<18} {row['predicted']:<18} "
            f"{row['risk_score']:>4} {row['threat_score']:>4} "
            f"{row['classification']:<12} {status:<6} {snippet}"
        )

    print("\n=== Per-Category Precision, Recall & False Positives ===")
    print(f"{'Category':<20} {'Support':>7} {'TP':>5} {'FP':>5} {'FN':>5} {'Precision':>10} {'Recall':>10}")
    for cat in CATEGORIES:
        stats = summary["per_category"][cat]
        print(
            f"{cat:<20} {stats['support']:>7} {stats['tp']:>5} {stats['fp']:>5} "
            f"{stats['fn']:>5} {stats['precision']:>10.4f} {stats['recall']:>10.4f}"
        )

    failures = [r for r in rows if not r["passed"]]
    print(f"\nSummary: {summary['passed']}/{summary['total']} passed, {summary['failed']} failed.")
    if failures:
        print("\n=== Flagged Failures ===")
        for fail in failures:
            print(
                f"FAIL [{fail['id']}] ({fail['group']}): expected={fail['expected']}, "
                f"predicted={fail['predicted']} (class={fail['classification']}, "
                f"risk={fail['risk_score']}, threat={fail['threat_score']})\n"
                f"  Input: {fail['sample']}\n"
                f"  Signals: {fail['signals']}"
            )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
