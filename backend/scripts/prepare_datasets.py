"""Prepare normalized URL and message training datasets without fetching URLs.

Reads raw downloaded CSVs from ``data/downloads/``, normalizes labels strictly to
``phishing`` or ``legitimate``, deduplicates/balances/caps with fixed seeds, and
writes:
  - ``data/raw/urls.csv`` (columns: ``url,label``)
  - ``data/raw/messages.csv`` (columns: ``text,label``)

SAFETY: This script performs pure lexical string parsing ONLY. It NEVER fetches,
resolves, opens, or visits any URL in the dataset.
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

MAX_TEXT_LENGTH = 10_000
DEFAULT_SEED = 42
MAX_IMBALANCE_RATIO = 3.0
TARGET_DOWNSAMPLE_RATIO = 2.0
MAX_ROWS = 100_000

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = REPO_ROOT / "data"

# Default label aliases usable when CLI/config overrides point to custom CSVs.
GENERIC_LABEL_ALIASES: dict[str, str] = {
    "phishing": "phishing",
    "phish": "phishing",
    "malicious": "phishing",
    "bad": "phishing",
    "spam": "phishing",
    "1": "phishing",
    "legitimate": "legitimate",
    "legit": "legitimate",
    "benign": "legitimate",
    "good": "legitimate",
    "ham": "legitimate",
    "0": "legitimate",
}

# PhiUSIIL raw CSV uses 0 = phishing and 1 = legitimate (verified on uni-mainz.de vs
# suspicious .gq/.ru rows and documented in data/downloads/urls/README.md).
DEFAULT_CONFIG: dict[str, Any] = {
    "seed": DEFAULT_SEED,
    "max_imbalance_ratio": MAX_IMBALANCE_RATIO,
    "target_downsample_ratio": TARGET_DOWNSAMPLE_RATIO,
    "max_rows": MAX_ROWS,
    "urls": {
        "input_path": str(DATA_DIR / "downloads" / "urls" / "raw" / "PhiUSIIL_Phishing_URL_Dataset.csv"),
        "output_path": str(DATA_DIR / "raw" / "urls.csv"),
        "value_column": "URL",
        "label_column": "label",
        "label_map": {
            "0": "phishing",
            "1": "legitimate",
            "phishing": "phishing",
            "legitimate": "legitimate",
            "bad": "phishing",
            "good": "legitimate",
            "benign": "legitimate",
        },
        "prefix_bare_hosts": True,
    },
    "messages": {
        "input_path": str(DATA_DIR / "downloads" / "sms" / "sms_spam_collection (1).csv"),
        "output_path": str(DATA_DIR / "raw" / "messages.csv"),
        "value_column": "message",
        "label_column": "label",
        # Prototype decision: SMS spam -> phishing, ham -> legitimate.
        "label_map": {
            "spam": "phishing",
            "ham": "legitimate",
            "phishing": "phishing",
            "legitimate": "legitimate",
            "1": "phishing",
            "0": "legitimate",
            "bad": "phishing",
            "good": "legitimate",
            "benign": "legitimate",
        },
    },
}

_BARE_HOST_RE = re.compile(
    r"^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?::\d{1,5})?(?:[/?#].*)?$"
)
_IPV4_HOST_RE = re.compile(
    r"^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?:[/?#].*)?$"
)


@dataclass
class PrepSummary:
    """Summary counts emitted after normalizing a dataset."""

    input_rows: int
    dropped_empty: int
    dropped_unmappable_label: int
    dropped_invalid_value: int
    bare_hosts_prefixed: int
    dropped_duplicates: int
    truncated_rows: int
    downsampled_from: dict[str, int] | None
    capped_from: int | None
    final_counts: dict[str, int]


def normalize_label(raw_label: str | None, label_map: dict[str, str] | None = None) -> str | None:
    """Normalize a raw dataset label into ``phishing`` or ``legitimate`` (or ``None``)."""
    if raw_label is None:
        return None
    cleaned = raw_label.strip().lower()
    if not cleaned:
        return None
    mapping = label_map if label_map is not None else GENERIC_LABEL_ALIASES
    mapped = mapping.get(cleaned)
    if mapped in {"phishing", "legitimate"}:
        return mapped
    return None


def normalize_url_value(raw_url: str, *, prefix_bare_hosts: bool = True) -> tuple[str | None, bool]:
    """Validate and normalize a URL string without performing any network lookup.

    Lowercases scheme and host so duplicate scheme/host variants collapse.
    Returns ``(normalized_url_or_None, was_bare_host_prefixed)``.
    """
    value = raw_url.strip()
    if not value or any(ch.isspace() for ch in value):
        return None, False

    prefixed = False
    if "://" not in value:
        if prefix_bare_hosts and (_BARE_HOST_RE.match(value) or _IPV4_HOST_RE.match(value)):
            value = f"http://{value}"
            prefixed = True
        else:
            return None, False

    try:
        parts = urlsplit(value)
    except ValueError:
        return None, False

    scheme = parts.scheme.lower()
    if scheme not in {"http", "https"}:
        return None, False

    host = (parts.hostname or "").lower().rstrip(".")
    if not host or ("." not in host and host != "localhost" and not _IPV4_HOST_RE.match(host)):
        return None, False

    # Reconstruct netloc preserving optional port without credentials in netloc key.
    try:
        port = parts.port
    except ValueError:
        return None, False

    host_part = f"[{host}]" if ":" in host else host
    netloc = f"{host_part}:{port}" if port is not None else host_part
    normalized = urlunsplit((scheme, netloc, parts.path, parts.query, parts.fragment))
    return normalized, prefixed


def balance_and_cap_rows(
    rows: list[tuple[str, str]],
    *,
    seed: int = DEFAULT_SEED,
    max_imbalance_ratio: float = MAX_IMBALANCE_RATIO,
    target_ratio: float = TARGET_DOWNSAMPLE_RATIO,
    max_rows: int = MAX_ROWS,
) -> tuple[list[tuple[str, str]], dict[str, int] | None, int | None]:
    """Downsample majority class if ratio > 3:1 (to 2:1) and cap total rows with fixed seed."""
    rng = random.Random(seed)
    phishing = [r for r in rows if r[1] == "phishing"]
    legitimate = [r for r in rows if r[1] == "legitimate"]

    downsampled_from: dict[str, int] | None = None
    if phishing and legitimate:
        larger_name, larger, smaller = (
            ("legitimate", legitimate, phishing)
            if len(legitimate) >= len(phishing)
            else ("phishing", phishing, legitimate)
        )
        if len(larger) > max_imbalance_ratio * len(smaller):
            downsampled_from = {"phishing": len(phishing), "legitimate": len(legitimate)}
            target_n = int(round(len(smaller) * target_ratio))
            sampled_larger = rng.sample(larger, k=min(len(larger), target_n))
            if larger_name == "legitimate":
                legitimate = sampled_larger
            else:
                phishing = sampled_larger

    combined = phishing + legitimate
    rng.shuffle(combined)

    capped_from: int | None = None
    if len(combined) > max_rows:
        capped_from = len(combined)
        ph_n = sum(1 for _, lbl in combined if lbl == "phishing")
        leg_n = len(combined) - ph_n
        ph_target = round(max_rows * (ph_n / len(combined)))
        leg_target = max_rows - ph_target
        ph_rows = rng.sample([r for r in combined if r[1] == "phishing"], k=ph_target)
        leg_rows = rng.sample([r for r in combined if r[1] == "legitimate"], k=leg_target)
        combined = ph_rows + leg_rows
        rng.shuffle(combined)

    return combined, downsampled_from, capped_from


def prepare_url_rows(
    raw_rows: list[dict[str, str]],
    *,
    value_column: str = "URL",
    label_column: str = "label",
    label_map: dict[str, str] | None = None,
    prefix_bare_hosts: bool = True,
    seed: int = DEFAULT_SEED,
    max_imbalance_ratio: float = MAX_IMBALANCE_RATIO,
    target_ratio: float = TARGET_DOWNSAMPLE_RATIO,
    max_rows: int = MAX_ROWS,
) -> tuple[list[tuple[str, str]], PrepSummary]:
    """Normalize, deduplicate (scheme+host lowercased), balance, and cap URL rows."""
    seen: set[str] = set()
    cleaned: list[tuple[str, str]] = []
    input_rows = 0
    dropped_empty = 0
    dropped_unmappable = 0
    dropped_invalid = 0
    bare_prefixed = 0
    dropped_dups = 0
    truncated_rows = 0

    for row in raw_rows:
        input_rows += 1
        raw_val = (row.get(value_column) or "").strip()
        raw_lbl = row.get(label_column)
        if not raw_val:
            dropped_empty += 1
            continue
        label = normalize_label(raw_lbl, label_map)
        if label is None:
            dropped_unmappable += 1
            continue
        if len(raw_val) > MAX_TEXT_LENGTH:
            raw_val = raw_val[:MAX_TEXT_LENGTH]
            truncated_rows += 1
        norm_url, was_prefixed = normalize_url_value(raw_val, prefix_bare_hosts=prefix_bare_hosts)
        if norm_url is None:
            dropped_invalid += 1
            continue
        if was_prefixed:
            bare_prefixed += 1
        if norm_url in seen:
            dropped_dups += 1
            continue
        seen.add(norm_url)
        cleaned.append((norm_url, label))

    if max_imbalance_ratio is not None:
        balanced, downsampled_from, capped_from = balance_and_cap_rows(
            cleaned,
            seed=seed,
            max_imbalance_ratio=max_imbalance_ratio,
            target_ratio=target_ratio,
            max_rows=max_rows,
        )
    else:
        rng = random.Random(seed)
        balanced = list(cleaned)
        rng.shuffle(balanced)
        downsampled_from = None
        capped_from = None
        if len(balanced) > max_rows:
            balanced, _, capped_from = balance_and_cap_rows(
                balanced,
                seed=seed,
                max_imbalance_ratio=float("inf"),
                target_ratio=target_ratio,
                max_rows=max_rows,
            )
    counts = Counter(lbl for _, lbl in balanced)
    return balanced, PrepSummary(
        input_rows=input_rows,
        dropped_empty=dropped_empty,
        dropped_unmappable_label=dropped_unmappable,
        dropped_invalid_value=dropped_invalid,
        bare_hosts_prefixed=bare_prefixed,
        dropped_duplicates=dropped_dups,
        truncated_rows=truncated_rows,
        downsampled_from=downsampled_from,
        capped_from=capped_from,
        final_counts={"phishing": counts.get("phishing", 0), "legitimate": counts.get("legitimate", 0)},
    )


def prepare_message_rows(
    raw_rows: list[dict[str, str]],
    *,
    value_column: str = "message",
    label_column: str = "label",
    label_map: dict[str, str] | None = None,
    seed: int = DEFAULT_SEED,
    max_imbalance_ratio: float | None = None,
    target_ratio: float = TARGET_DOWNSAMPLE_RATIO,
    max_rows: int = MAX_ROWS,
) -> tuple[list[tuple[str, str]], PrepSummary]:
    """Normalize, truncate (<=10,000 chars), deduplicate, and cap message rows.

    Keeps ALL deduplicated rows (no majority-class downsampling by default) so the
    message classifier can use ``class_weight="balanced"`` on the complete corpus.
    """
    seen: set[str] = set()
    cleaned: list[tuple[str, str]] = []
    input_rows = 0
    dropped_empty = 0
    dropped_unmappable = 0
    dropped_dups = 0
    truncated_rows = 0

    for row in raw_rows:
        input_rows += 1
        text = (row.get(value_column) or "").strip()
        raw_lbl = row.get(label_column)
        if not text:
            dropped_empty += 1
            continue
        label = normalize_label(raw_lbl, label_map)
        if label is None:
            dropped_unmappable += 1
            continue
        if len(text) > MAX_TEXT_LENGTH:
            text = text[:MAX_TEXT_LENGTH]
            truncated_rows += 1
        if text in seen:
            dropped_dups += 1
            continue
        seen.add(text)
        cleaned.append((text, label))

    if max_imbalance_ratio is not None:
        balanced, downsampled_from, capped_from = balance_and_cap_rows(
            cleaned,
            seed=seed,
            max_imbalance_ratio=max_imbalance_ratio,
            target_ratio=target_ratio,
            max_rows=max_rows,
        )
    else:
        rng = random.Random(seed)
        balanced = list(cleaned)
        rng.shuffle(balanced)
        downsampled_from = None
        capped_from = None
        if len(balanced) > max_rows:
            balanced, _, capped_from = balance_and_cap_rows(
                balanced,
                seed=seed,
                max_imbalance_ratio=float("inf"),
                target_ratio=target_ratio,
                max_rows=max_rows,
            )
    counts = Counter(lbl for _, lbl in balanced)
    return balanced, PrepSummary(
        input_rows=input_rows,
        dropped_empty=dropped_empty,
        dropped_unmappable_label=dropped_unmappable,
        dropped_invalid_value=0,
        bare_hosts_prefixed=0,
        dropped_duplicates=dropped_dups,
        truncated_rows=truncated_rows,
        downsampled_from=downsampled_from,
        capped_from=capped_from,
        final_counts={"phishing": counts.get("phishing", 0), "legitimate": counts.get("legitimate", 0)},
    )


def _read_csv_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", errors="replace", newline="") as f:
        return list(csv.DictReader(f))


def _write_normalized_csv(path: Path, header: tuple[str, str], rows: list[tuple[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(rows)


def _print_summary(name: str, label_map: dict[str, str], summary: PrepSummary, output_path: Path) -> None:
    print(f"\n=== {name} ===")
    print(f"Label mapping used: {json.dumps(label_map)}")
    print(f"Input rows: {summary.input_rows}")
    print(f"Dropped empty rows: {summary.dropped_empty}")
    print(f"Dropped unmappable labels: {summary.dropped_unmappable_label}")
    if summary.dropped_invalid_value:
        print(f"Dropped non-URL values: {summary.dropped_invalid_value}")
    if summary.bare_hosts_prefixed:
        print(f"Bare hosts prefixed with http://: {summary.bare_hosts_prefixed}")
    print(f"Dropped exact/normalized duplicates: {summary.dropped_duplicates}")
    if summary.truncated_rows:
        print(f"Truncated rows (> {MAX_TEXT_LENGTH} chars): {summary.truncated_rows}")
    if summary.downsampled_from:
        print(
            f"Imbalance exceeded 3:1 ({summary.downsampled_from}); downsampled majority to 2:1 -> "
            f"{summary.final_counts}"
        )
    if summary.capped_from is not None:
        print(f"Exceeded {MAX_ROWS} rows ({summary.capped_from}); stratified-sampled to {MAX_ROWS}.")
    print(f"Final counts per label: {summary.final_counts}")
    print(f"Wrote: {output_path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare URL and message CSVs for ML training.")
    parser.add_argument("--url-input", default=DEFAULT_CONFIG["urls"]["input_path"])
    parser.add_argument("--url-column", default=DEFAULT_CONFIG["urls"]["value_column"])
    parser.add_argument("--url-label-column", default=DEFAULT_CONFIG["urls"]["label_column"])
    parser.add_argument("--url-label-map", default=None, help="JSON object overriding URL label mapping")
    parser.add_argument("--url-output", default=DEFAULT_CONFIG["urls"]["output_path"])
    parser.add_argument("--sms-input", default=DEFAULT_CONFIG["messages"]["input_path"])
    parser.add_argument("--sms-text-column", default=DEFAULT_CONFIG["messages"]["value_column"])
    parser.add_argument("--sms-label-column", default=DEFAULT_CONFIG["messages"]["label_column"])
    parser.add_argument("--sms-label-map", default=None, help="JSON object overriding SMS label mapping")
    parser.add_argument("--sms-output", default=DEFAULT_CONFIG["messages"]["output_path"])
    parser.add_argument("--seed", type=int, default=DEFAULT_CONFIG["seed"])
    args = parser.parse_args()

    url_map = json.loads(args.url_label_map) if args.url_label_map else DEFAULT_CONFIG["urls"]["label_map"]
    sms_map = json.loads(args.sms_label_map) if args.sms_label_map else DEFAULT_CONFIG["messages"]["label_map"]

    url_in = Path(args.url_input)
    if not url_in.exists():
        raise FileNotFoundError(f"URL dataset not found: {url_in}")
    url_rows, url_summary = prepare_url_rows(
        _read_csv_rows(url_in),
        value_column=args.url_column,
        label_column=args.url_label_column,
        label_map=url_map,
        prefix_bare_hosts=bool(DEFAULT_CONFIG["urls"]["prefix_bare_hosts"]),
        seed=args.seed,
    )
    url_out = Path(args.url_output)
    _write_normalized_csv(url_out, ("url", "label"), url_rows)
    _print_summary("URL Dataset", url_map, url_summary, url_out)

    sms_in = Path(args.sms_input)
    if not sms_in.exists():
        raise FileNotFoundError(f"Message dataset not found: {sms_in}")
    print("\nNote: Prototype maps SMS `spam` -> `phishing` and `ham` -> `legitimate`.")
    msg_rows, msg_summary = prepare_message_rows(
        _read_csv_rows(sms_in),
        value_column=args.sms_text_column,
        label_column=args.sms_label_column,
        label_map=sms_map,
        seed=args.seed,
    )
    msg_out = Path(args.sms_output)
    _write_normalized_csv(msg_out, ("text", "label"), msg_rows)
    _print_summary("Message Dataset", sms_map, msg_summary, msg_out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
