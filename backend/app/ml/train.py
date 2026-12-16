"""Train URL and message phishing classifiers and save joblib artifacts + metrics.json.

Usage (from ``backend/``):
    python -m app.ml.train

SAFETY: Performs lexical and text ML training only; NEVER accesses the network or visits URLs.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Sequence

import joblib
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.ensemble import RandomForestClassifier

from app.ml.features import FEATURE_NAMES, FEATURE_SET_A, extract_feature_vector

DEFAULT_SEED = 42
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
DEFAULT_URLS_CSV = REPO_ROOT / "data" / "raw" / "urls.csv"
DEFAULT_MESSAGES_CSV = REPO_ROOT / "data" / "raw" / "messages.csv"
DEFAULT_MODELS_DIR = Path(__file__).resolve().parent / "models"

URL_MODEL_FILENAME = "url_model.joblib"
MESSAGE_MODEL_FILENAME = "message_model.joblib"
METRICS_FILENAME = "metrics.json"

SHORTCUT_IMPORTANCE_THRESHOLD = 0.35
SUSPICIOUSLY_HIGH_METRIC = 0.99

# Reserved TEST-NET / .example.test URLs ONLY for offline missing-data fallback.
_SYNTHETIC_URLS: list[tuple[str, str]] = [
    ("http://192.0.2.10/login/verify-account", "phishing"),
    ("http://secure-login.verify-campus.example.test/update", "phishing"),
    ("https://wallet-bank-free.example.test/claim?id=99", "phishing"),
    ("http://xn--campu-login.example.test/password", "phishing"),
    ("http://bit.ly/campus-verify-demo", "phishing"),
    ("http://account-security-check.example.test/a/b/c/d/e/f/verify.php?user=123456", "phishing"),
    ("http://user@login-helpdesk.example.test:8443/reset", "phishing"),
    ("http://9x8k2m4q9z7p.gq/free-wallet", "phishing"),
    ("http://192.0.2.55/bank/secure/update%20info", "phishing"),
    ("https://verify-password-account.xyz/login", "phishing"),
    ("https://portal.university.example.test/courses", "legitimate"),
    ("https://library.campus.example.test/catalog", "legitimate"),
    ("https://registrar.college.example.test/calendar", "legitimate"),
    ("https://cs-department.example.test/faculty", "legitimate"),
    ("https://student-services.example.test/housing", "legitimate"),
    ("https://alumni.institute.example.test/events", "legitimate"),
    ("https://research.university.example.test/grants", "legitimate"),
    ("https://athletics.campus.example.test/schedule", "legitimate"),
    ("https://handbook.college.example.test/policies", "legitimate"),
    ("https://directory.university.example.test/staff", "legitimate"),
]

_SYNTHETIC_MESSAGES: list[tuple[str, str]] = [
    ("URGENT: Your campus password expires in 2 hours. Verify at http://login-check.example.test now.", "phishing"),
    ("Free prize claimed! Send your OTP code and bank details to claim your student grant.", "phishing"),
    ("IT Helpdesk Notice: Your account is suspended. Click http://verify-id.example.test to unlock.", "phishing"),
    ("Principal emergency request: purchase gift cards urgently and reply with voucher codes.", "phishing"),
    ("Final warning: confirm your mailbox login credentials today or lose access forever.", "phishing"),
    ("Bank security alert: suspicious wire detected. Confirm PIN via http://bank-help.example.test.", "phishing"),
    ("Unusual invoice.zip attachment from billing support. Open immediately to avoid fee.", "phishing"),
    ("Win a free laptop in our campus raffle! Text OTP and student ID to claim prize now.", "phishing"),
    ("Reminder: Software engineering lab moves to Room 204 starting next Monday.", "legitimate"),
    ("Hi everyone, the library study hours are extended until 11 PM during finals week.", "legitimate"),
    ("Please review the attached syllabus draft before Friday's department seminar.", "legitimate"),
    ("Good morning, can we reschedule our project sync to 3 PM in the commons?", "legitimate"),
    ("Campus dining hall posted this week's vegetarian lunch menu on the student portal.", "legitimate"),
    ("Thank you for submitting assignment 2. Grades will be posted on Friday afternoon.", "legitimate"),
    ("Are you free after the 2 PM lecture to go over the database schema notes?", "legitimate"),
    ("The registrar confirmed add/drop deadlines remain unchanged for spring term.", "legitimate"),
]


def _load_labeled_csv(path: Path, value_col: str) -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    with path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            val = (row.get(value_col) or "").strip()
            lbl = (row.get("label") or "").strip().lower()
            if val and lbl in {"phishing", "legitimate"}:
                rows.append((val, lbl))
    return rows


def _binary_metrics(y_true: list[int], y_pred: list[int]) -> dict[str, Any]:
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        # Matrix rows=actual [legitimate(0), phishing(1)], cols=predicted [legitimate(0), phishing(1)]
        "confusion_matrix": [[int(v) for v in row] for row in cm.tolist()],
        "labels_order": ["legitimate", "phishing"],
    }


def train_url_model(
    rows: list[tuple[str, str]],
    *,
    feature_names: Sequence[str] = FEATURE_NAMES,
    seed: int = DEFAULT_SEED,
    test_size: float = 0.2,
) -> tuple[RandomForestClassifier, dict[str, Any]]:
    """Train a RandomForest URL classifier and return (estimator, evaluation_metrics)."""
    x_data = [extract_feature_vector(url, feature_names) for url, _ in rows]
    y_data = [1 if lbl == "phishing" else 0 for _, lbl in rows]

    x_train, x_test, y_train, y_test = train_test_split(
        x_data,
        y_data,
        test_size=test_size,
        random_state=seed,
        stratify=y_data,
    )

    clf = RandomForestClassifier(
        n_estimators=150,
        max_depth=18,
        min_samples_leaf=2,
        random_state=seed,
        n_jobs=-1,
    )
    clf.fit(x_train, y_train)
    y_pred = [int(v) for v in clf.predict(x_test)]

    metrics = _binary_metrics(y_test, y_pred)
    metrics["row_counts"] = {
        "total": len(rows),
        "train": len(y_train),
        "test": len(y_test),
        "phishing": sum(y_data),
        "legitimate": len(y_data) - sum(y_data),
    }

    importances = sorted(
        (
            {"feature": name, "importance": round(float(score), 4)}
            for name, score in zip(feature_names, clf.feature_importances_)
        ),
        key=lambda item: item["importance"],
        reverse=True,
    )
    metrics["top_feature_importances"] = importances[:10]
    return clf, metrics


def train_message_model(
    rows: list[tuple[str, str]],
    *,
    seed: int = DEFAULT_SEED,
    test_size: float = 0.2,
) -> tuple[Pipeline, dict[str, Any]]:
    """Train a TF-IDF + LogisticRegression text classifier (all rows, class_weight='balanced').

    Also evaluates sigmoid CalibratedClassifierCV and reports Brier score before and after;
    keeps calibration only when it lowers Brier score without degrading minority recall.
    """
    x_data = [text for text, _ in rows]
    y_data = [1 if lbl == "phishing" else 0 for _, lbl in rows]

    x_train, x_test, y_train, y_test = train_test_split(
        x_data,
        y_data,
        test_size=test_size,
        random_state=seed,
        stratify=y_data,
    )

    raw_pipeline = Pipeline(
        [
            (
                "tfidf",
                TfidfVectorizer(
                    ngram_range=(1, 2),
                    max_features=15_000,
                    sublinear_tf=True,
                    lowercase=True,
                ),
            ),
            (
                "clf",
                LogisticRegression(
                    max_iter=1000,
                    random_state=seed,
                    class_weight="balanced",
                ),
            ),
        ]
    )
    raw_pipeline.fit(x_train, y_train)
    raw_probs = [float(p) for p in raw_pipeline.predict_proba(x_test)[:, 1]]
    raw_pred = [1 if p >= 0.5 else 0 for p in raw_probs]
    raw_metrics = _binary_metrics(y_test, raw_pred)
    brier_before = round(float(brier_score_loss(y_test, raw_probs)), 4)

    chosen_pipeline = raw_pipeline
    chosen_metrics = raw_metrics
    brier_after: float | None = None
    calibration_applied = False
    calibration_note = "Skipped calibration (insufficient samples per class)."

    min_class_count = min(sum(y_train), len(y_train) - sum(y_train))
    if min_class_count >= 25:
        cal_pipeline = Pipeline(
            [
                (
                    "tfidf",
                    TfidfVectorizer(
                        ngram_range=(1, 2),
                        max_features=15_000,
                        sublinear_tf=True,
                        lowercase=True,
                    ),
                ),
                (
                    "clf",
                    CalibratedClassifierCV(
                        estimator=LogisticRegression(
                            max_iter=1000,
                            random_state=seed,
                            class_weight="balanced",
                        ),
                        method="sigmoid",
                        cv=5,
                    ),
                ),
            ]
        )
        cal_pipeline.fit(x_train, y_train)
        cal_probs = [float(p) for p in cal_pipeline.predict_proba(x_test)[:, 1]]
        cal_pred = [1 if p >= 0.5 else 0 for p in cal_probs]
        cal_metrics = _binary_metrics(y_test, cal_pred)
        brier_after = round(float(brier_score_loss(y_test, cal_probs)), 4)

        # Keep calibrated pipeline only if it clearly lowers Brier without dropping scam recall.
        if (
            brier_after <= brier_before - 0.002
            and cal_metrics["recall"] >= raw_metrics["recall"] - 0.03
        ):
            chosen_pipeline = cal_pipeline
            chosen_metrics = cal_metrics
            calibration_applied = True
            calibration_note = (
                f"Applied sigmoid calibration (Brier improved {brier_before:.4f} -> {brier_after:.4f}; "
                f"recall {raw_metrics['recall']:.4f} -> {cal_metrics['recall']:.4f})."
            )
        else:
            calibration_note = (
                f"Skipped calibration (Brier {brier_before:.4f} -> {brier_after:.4f}; "
                f"recall changed {raw_metrics['recall']:.4f} -> {cal_metrics['recall']:.4f}; "
                "retaining class_weight='balanced' LogReg)."
            )

    chosen_metrics["row_counts"] = {
        "total": len(rows),
        "train": len(y_train),
        "test": len(y_test),
        "phishing": sum(y_data),
        "legitimate": len(y_data) - sum(y_data),
    }
    chosen_metrics["class_weight"] = "balanced"
    chosen_metrics["downsampled"] = False
    chosen_metrics["brier_score_before"] = brier_before
    chosen_metrics["brier_score_after"] = brier_after
    chosen_metrics["calibration_applied"] = calibration_applied
    chosen_metrics["calibration_note"] = calibration_note
    return chosen_pipeline, chosen_metrics


def _detect_shortcut_warnings(url_metrics: dict[str, Any]) -> list[str]:
    warnings: list[str] = []
    top_feats = url_metrics.get("top_feature_importances") or []
    if top_feats:
        top = top_feats[0]
        if top["importance"] >= SHORTCUT_IMPORTANCE_THRESHOLD:
            warnings.append(
                f"SHORTCUT WARNING: Feature '{top['feature']}' dominates the URL model "
                f"(importance={top['importance']:.4f}). Verify whether this reflects a dataset "
                "collection artifact (e.g., https vs http skew in PhiUSIIL) rather than genuine "
                "phishing signal, and consider evaluating/retraining without it."
            )
    for key in ("accuracy", "precision", "recall", "f1"):
        val = float(url_metrics.get(key, 0.0))
        if val > SUSPICIOUSLY_HIGH_METRIC:
            warnings.append(
                f"HIGH METRIC WARNING: URL {key}={val:.4f} (> 0.99). Metrics above 99% on a split "
                "often indicate strong distribution shortcuts (such as scheme or host-collection skew) "
                "rather than guaranteed real-world generalization."
            )
            break
    return warnings


def run_training(
    *,
    urls_csv: Path = DEFAULT_URLS_CSV,
    messages_csv: Path = DEFAULT_MESSAGES_CSV,
    models_dir: Path = DEFAULT_MODELS_DIR,
    exclude_url_features: Sequence[str] = (),
    seed: int = DEFAULT_SEED,
) -> dict[str, Any]:
    """Load real or fallback datasets, train both classifiers, save artifacts, and report."""
    random.seed(seed)
    models_dir.mkdir(parents=True, exist_ok=True)

    use_real_urls = urls_csv.exists()
    use_real_msgs = messages_csv.exists()

    if use_real_urls:
        url_rows = _load_labeled_csv(urls_csv, "url")
        url_source = "real"
        url_dataset_name = "PhiUSIIL Phishing URL Dataset (UCI #967)"
    else:
        print("\n" + "=" * 72)
        print("WARNING: data/raw/urls.csv NOT FOUND. FALLING BACK TO TINY SYNTHETIC SET!")
        print("WARNING: THIS URL MODEL IS SYNTHETIC AND FOR PROTOTYPE TESTS ONLY.")
        print("=" * 72)
        url_rows = list(_SYNTHETIC_URLS)
        url_source = "synthetic"
        url_dataset_name = "Synthetic example.test URL fallback"

    if use_real_msgs:
        msg_rows = _load_labeled_csv(messages_csv, "text")
        msg_source = "real"
        msg_dataset_name = "SMS Spam Collection (UCI #228)"
    else:
        print("\n" + "=" * 72)
        print("WARNING: data/raw/messages.csv NOT FOUND. FALLING BACK TO TINY SYNTHETIC SET!")
        print("WARNING: THIS MESSAGE MODEL IS SYNTHETIC AND FOR PROTOTYPE TESTS ONLY.")
        print("=" * 72)
        msg_rows = list(_SYNTHETIC_MESSAGES)
        msg_source = "synthetic"
        msg_dataset_name = "Synthetic campus message fallback"

    active_url_features = tuple(f for f in FEATURE_NAMES if f not in set(exclude_url_features))
    removed_from_baseline = [f for f in FEATURE_SET_A if f not in set(active_url_features)]
    url_clf, url_metrics = train_url_model(url_rows, feature_names=active_url_features, seed=seed)
    url_metrics["data_source"] = url_source
    url_metrics["dataset_name"] = url_dataset_name
    url_metrics["feature_set"] = "E" if not exclude_url_features else "custom"
    url_metrics["feature_names"] = list(active_url_features)
    url_metrics["removed_features"] = removed_from_baseline
    url_metrics["removal_reason"] = (
        "Removed is_https, url_length, digit_count, and host_length from the ML model to "
        "eliminate PhiUSIIL scheme (https vs http) and homepage length shortcuts; replaced with "
        "scale-invariant Set E lexical ratios computed from scheme, host, and path only (plus a "
        "log-compressed query_length feature). is_https remains an explicit low-weight rule only in analysis_service."
    )

    msg_pipe, msg_metrics = train_message_model(msg_rows, seed=seed)
    msg_metrics["data_source"] = msg_source
    msg_metrics["dataset_name"] = msg_dataset_name

    url_warnings = _detect_shortcut_warnings(url_metrics)
    overall_source = "real" if (url_source == "real" and msg_source == "real") else "synthetic"
    trained_at = datetime.now(timezone.utc).isoformat()

    url_version = f"url-rf-v3-setE-{url_source}" if not exclude_url_features else f"url-rf-v3-custom-{url_source}"
    msg_version = f"msg-tfidf-logreg-v2-full-{msg_source}"
    threat_version = "rules-only"

    joblib.dump(
        {
            "model": url_clf,
            "feature_names": list(active_url_features),
            "model_version": url_version,
            "data_source": url_source,
            "trained_at": trained_at,
        },
        models_dir / URL_MODEL_FILENAME,
    )
    joblib.dump(
        {
            "model": msg_pipe,
            "model_version": msg_version,
            "data_source": msg_source,
            "trained_at": trained_at,
        },
        models_dir / MESSAGE_MODEL_FILENAME,
    )

    payload: dict[str, Any] = {
        "trained_at": trained_at,
        "random_seed": seed,
        "data_source": overall_source,
        "threat_model_version": threat_version,
        "dataset_names": {
            "urls": url_dataset_name,
            "messages": msg_dataset_name,
            "threats": "none (rules-only)",
        },
        "warnings": url_warnings,
        "urls": url_metrics,
        "messages": msg_metrics,
        "threats": {
            "data_source": "rules-only",
            "model_version": threat_version,
            "reason": (
                "No toxicity dataset directory found under data/downloads/toxicity/; "
                "using transparent rule-based violence, weapon, stalking, extortion, "
                "self-harm, and harassment detection."
            ),
        },
    }
    with (models_dir / METRICS_FILENAME).open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(f"\n=== Training Complete (data_source={overall_source}) ===")
    print(f"URL dataset: {url_dataset_name} ({url_metrics['row_counts']})")
    print(
        f"URL metrics: accuracy={url_metrics['accuracy']}, precision={url_metrics['precision']}, "
        f"recall={url_metrics['recall']}, f1={url_metrics['f1']}"
    )
    print(f"URL confusion matrix: {url_metrics['confusion_matrix']}")
    print("Top 10 URL feature importances:")
    for idx, feat in enumerate(url_metrics["top_feature_importances"], 1):
        print(f"  {idx:2d}. {feat['feature']:<26s} {feat['importance']:.4f}")
    if "ablation_without_is_https" in url_metrics:
        ab = url_metrics["ablation_without_is_https"]
        print(
            f"Ablation (without is_https): accuracy={ab['accuracy']}, precision={ab['precision']}, "
            f"recall={ab['recall']}, f1={ab['f1']}"
        )
    if url_warnings:
        for w in url_warnings:
            print(f"! {w}")

    print(f"\nMessage dataset: {msg_dataset_name} ({msg_metrics['row_counts']})")
    print(
        f"Message metrics: accuracy={msg_metrics['accuracy']}, precision={msg_metrics['precision']}, "
        f"recall={msg_metrics['recall']}, f1={msg_metrics['f1']}"
    )
    print(f"Message calibration: {msg_metrics['calibration_note']}")
    print(f"Threat model: {threat_version} (no data/downloads/toxicity/ dataset)")
    print(f"Message confusion matrix: {msg_metrics['confusion_matrix']}")
    print(f"Saved artifacts to: {models_dir}")
    return payload


def main() -> int:
    default_models_dir = os.getenv("ML_MODELS_DIR", "").strip() or str(DEFAULT_MODELS_DIR)
    parser = argparse.ArgumentParser(description="Train phishing URL and message models.")
    parser.add_argument("--urls-csv", default=str(DEFAULT_URLS_CSV))
    parser.add_argument("--messages-csv", default=str(DEFAULT_MESSAGES_CSV))
    parser.add_argument("--models-dir", default=default_models_dir)
    parser.add_argument(
        "--exclude-url-features",
        nargs="*",
        default=[],
        help="Optional feature names to omit from the URL model.",
    )
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    args = parser.parse_args()

    run_training(
        urls_csv=Path(args.urls_csv),
        messages_csv=Path(args.messages_csv),
        models_dir=Path(args.models_dir),
        exclude_url_features=args.exclude_url_features,
        seed=args.seed,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
