"""Run A-E URL feature ablation on data/raw/urls.csv using fixed seed and 80/20 split.

Usage (from ``backend/``):
    python -m scripts.ablate_urls

SAFETY: Pure lexical ML evaluation only. Never accesses the network or visits URLs.
"""

from __future__ import annotations

import json
from pathlib import Path

from app.ml.features import FEATURE_SETS
from app.ml.train import DEFAULT_SEED, DEFAULT_URLS_CSV, _load_labeled_csv, train_url_model

SET_DESCRIPTIONS: dict[str, str] = {
    "A": "Baseline (all 17 features)",
    "B": "Without is_https",
    "C": "Without is_https, url_length",
    "D": "Without is_https, url_length, digit_count, host_length",
    "E": "Set D + 7 scale/structure lexical features",
}


def run_ablation(urls_csv: Path = DEFAULT_URLS_CSV, seed: int = DEFAULT_SEED) -> dict[str, dict]:
    """Train and evaluate feature sets A through E under identical split and seed."""
    rows = _load_labeled_csv(urls_csv, "url")
    results: dict[str, dict] = {}
    for key in ("A", "B", "C", "D", "E"):
        feature_names = FEATURE_SETS[key]
        _, metrics = train_url_model(rows, feature_names=feature_names, seed=seed, test_size=0.2)
        metrics["description"] = SET_DESCRIPTIONS[key]
        metrics["feature_count"] = len(feature_names)
        results[key] = metrics
    return results


def main() -> int:
    results = run_ablation()
    print("\n=== URL Feature Ablation Comparison (seed=42, 80/20 stratified split) ===")
    header = (
        f"{'Set':<4} {'Feat#':<6} {'Acc':<8} {'Prec':<8} {'Rec':<8} "
        f"{'F1':<8} {'MaxImp':<8} {'Top Feature':<26} {'Confusion Matrix [[TN,FP],[FN,TP]]'}"
    )
    print(header)
    print("-" * len(header))
    for key in ("A", "B", "C", "D", "E"):
        m = results[key]
        top = m["top_feature_importances"][0]
        print(
            f"{key:<4} {m['feature_count']:<6} {m['accuracy']:<8.4f} {m['precision']:<8.4f} "
            f"{m['recall']:<8.4f} {m['f1']:<8.4f} {top['importance']:<8.4f} "
            f"{top['feature']:<26} {m['confusion_matrix']}"
        )

    for key in ("A", "B", "C", "D", "E"):
        m = results[key]
        print(f"\n--- Set {key}: {m['description']} ({m['feature_count']} features) ---")
        print(f"Metrics: acc={m['accuracy']}, prec={m['precision']}, rec={m['recall']}, f1={m['f1']}")
        print(f"Confusion matrix: {m['confusion_matrix']}")
        print("Top 10 feature importances:")
        for rank, item in enumerate(m["top_feature_importances"], 1):
            print(f"  {rank:2d}. {item['feature']:<26} {item['importance']:.4f}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
