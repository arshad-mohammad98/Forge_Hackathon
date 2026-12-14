# Dataset Documentation & Attribution

> **WARNING — DO NOT COMMIT RAW OR DOWNLOADED DATASETS**
>
> `data/downloads/` and `data/raw/` are gitignored and must **never** be committed to version control.
> Real phishing URLs inside these files must be handled strictly as **plain text** — **never fetch, resolve, open, or visit any URL** from these datasets.

---

## 1. URL Phishing Dataset

- **Name:** PhiUSIIL Phishing URL Dataset (UCI Machine Learning Repository `#967`, PrivDiCE redistribution)
- **Source:** https://archive.ics.uci.edu/dataset/967/phiusiil+phishing+url+dataset (Mendeley Data V2 DOI: `https://doi.org/10.17632/shwpxscxy2.2`; Paper DOI: `https://doi.org/10.1016/j.cose.2023.103545`)
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Download Date:** 14 December 2026
- **Downloaded File Used:** `data/downloads/urls/raw/PhiUSIIL_Phishing_URL_Dataset.csv` (`URL` and `label` columns only; all precomputed feature columns, `clean/`, and `splits/` CSVs are ignored so our pipeline computes its own lexical URL features).
- **Raw Schema & Label Polarity:** `URL` strings and binary `label` where `0` = phishing (`100,945` rows) and `1` = legitimate (`134,850` rows).
- **Preparation Output (`data/raw/urls.csv`, columns `url,label`):**
  1. Mapped `0 -> phishing` and `1 -> legitimate`.
  2. Stripped whitespace, dropped empty rows and unmappable labels.
  3. Kept URL-like strings only (prefixing `http://` if a bare host is configured/encountered).
  4. Dropped exact duplicates and deduplicated after lowercasing `(scheme, host)`.
  5. Balanced classes with a fixed seed (`42`) if imbalance exceeded `3:1` (downsample majority to `2:1`) and stratified-sampled to `100,000` rows max if larger (`seed=42`).

---

## 2. Message / SMS Dataset

- **Name:** SMS Spam Collection (Almeida and Hidalgo)
- **Source:** https://archive.ics.uci.edu/dataset/228/sms+spam+collection
- **License:** Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Download Date:** 14 December 2026
- **Downloaded File Used:** `data/downloads/sms/sms_spam_collection (1).csv` (`label` and `message` columns)
- **Prototype Label Decision:** Mapped `spam -> phishing` and `ham -> legitimate`. For this hackathon prototype, unsolicited spam/prize/urgent SMS lures act as the malicious text class for the baseline TF-IDF + Logistic Regression model, while explicit campus/credential/urgency rules in `analysis_service.py` cover institutional email phishing cues absent from SMS spam.
- **Preparation Output (`data/raw/messages.csv`, columns `text,label`):**
  1. Mapped `spam -> phishing` and `ham -> legitimate`.
  2. Stripped whitespace, dropped empty rows, unmappable labels, and exact `(text, label)` duplicates, and truncated text values to `10,000` characters.
  3. Because `ham` outnumbers `spam` by more than `3:1`, downsampled `legitimate` (`ham`) to a `2:1` ratio (`seed=42`).

---

## Reproducing Normalized Datasets

Run from `backend/`:

```bash
python -m scripts.prepare_datasets
```

Default column mappings and label polarity are configurable via `DEFAULT_CONFIG` at the top of `backend/scripts/prepare_datasets.py` or via CLI flags (`--help`).
