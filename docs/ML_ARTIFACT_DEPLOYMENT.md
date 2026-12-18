# CampusGuard — ML Artifact Deployment Guide

> **Private Hosting Strategy:** Trained Scikit-learn `.joblib` artifacts stay excluded from Git (`.gitignore`) and are stored privately in Supabase Storage (`ml-models` bucket) with pinned SHA-256 checksums.

---

## 1. Tracked vs. Private ML Artifacts

Local model binaries live under `backend/app/ml/models/`:

| File | Tracked in Git? | Role | Size | SHA-256 |
| --- | --- | --- | --- | --- |
| `metrics.json` | Yes | Training metadata, feature set, & evaluation metrics | `4,050 B` | `9062cd74f801dd64de862fad0a3ff886a99b5c770d38a34504ce9dbd22bd7c3a` |
| `url_model.joblib` | **No** (`.gitignore`) | URL phishing RandomForest bundle (`url-rf-v3-setE-real`) | `23,620,126 B` (`22.53 MiB`) | `375b7b5af26c055cbbed5ecfa95b3fdf035bff6d14dce7072a534b559015461a` |
| `message_model.joblib` | **No** (`.gitignore`) | SMS/message TF-IDF + LogisticRegression bundle (`msg-tfidf-logreg-v2-full-real`) | `1,179,568 B` (`1.12 MiB`) | `e9f53090eaaee155952ca032d458774a7c43bee11a6179817b72a25ec271478f` |

Exact runtime library pins in `backend/requirements.txt` and `backend/.python-version` preserve binary compatibility across Windows development and Render Linux deployment:
- **Python:** `3.14.7`
- **scikit-learn:** `1.10.0`
- **joblib:** `1.6.0`
- **numpy:** `2.5.5`
- **scipy:** `1.18.1`

---

## 2. Current Verified Release in Supabase `ml-models`

Uploaded to private Supabase bucket `ml-models` under immutable release prefix:

```text
ML_MODELS_BUCKET=ml-models
ML_MODELS_RELEASE_PREFIX=releases/20261214T161922Z-375b7b5a
```

Remote object paths:
- `releases/20261214T161922Z-375b7b5a/url_model.joblib`
- `releases/20261214T161922Z-375b7b5a/message_model.joblib`
- `releases/20261214T161922Z-375b7b5a/metrics.json`

---

## 3. Security & Integrity Controls

Both [`backend/scripts/upload_ml_models.py`](../backend/scripts/upload_ml_models.py) and [`backend/scripts/provision_ml_models.py`](../backend/scripts/provision_ml_models.py) enforce strict supply-chain protections:

1. **Private Bucket Verification:** `upload_ml_models.py` inspects the target bucket read-only first (`inspect_bucket_readonly()`) and aborts if the bucket does not exist or is public (`bucket_private` must be `True`).
2. **Non-Overwriting Versioned Paths:** Uploads check object existence before `POST`, use immutable `releases/<tag>/...` keys, and send `x-upsert: false` so existing remote artifacts are never overwritten.
3. **Modern Supabase Key Handling:** Supports both `SUPABASE_SECRET_KEY` (`sb_secret_...`, sent solely in the `apikey` header without treating it as a Bearer JWT) and legacy JWT `service_role` keys (`apikey` + `Authorization: Bearer`).
4. **Exact Destination & Anti-Redirect Guard:**
   - Rejects non-HTTPS URLs, embedded credentials, loopback/private/link-local hosts, and HTTP redirects (`follow_redirects=False`).
   - Attaches Supabase auth headers **only** when scheme, hostname, port, and `/storage/v1/object/` path strictly match `SUPABASE_URL`.
5. **SHA-256 Before Deserialization:** `.joblib` payloads stream to a `.tmp` file up to a bounded `100 MB` limit and `15s/60s` timeouts. The 64-character SHA-256 checksum is verified **before** `joblib.load()` is ever invoked.
6. **Compatibility Check Before Atomic Promotion:** Loaded bundles are verified (`"model"` dict structure, `predict_proba` method, 21-feature schema matching `app.ml.features.FEATURE_NAMES`, and synthetic single-sample inference) before `tmp_path.replace(dest_path)`.
7. **Fail-Closed Production Readiness:**
   - Running `python -m scripts.provision_ml_models --require-models` (or setting `REQUIRE_ML_MODELS=true` / `ENV=production`) exits `1` if any trained model cannot be provisioned or verified.
   - `GET /api/ready` returns HTTP `503 not_ready` when trained artifacts are unavailable or corrupt in production, rather than silently returning `200 ready` in `rules_fallback` mode.

---

## 4. Operational Commands

### Inspect Local Hashes (from `backend/`)

```powershell
.\venv\Scripts\python.exe -m scripts.provision_ml_models --print-hashes
```

### Provision in Production (Linux / Render)

```bash
python -m scripts.provision_ml_models --require-models
```

Configuration resolved from Render environment variables:
- `SUPABASE_URL` + `SUPABASE_SECRET_KEY`
- `ML_MODELS_BUCKET=ml-models`
- `ML_MODELS_RELEASE_PREFIX=releases/20261214T161922Z-375b7b5a`
- `ML_URL_MODEL_SHA256`, `ML_MESSAGE_MODEL_SHA256`, `ML_METRICS_SHA256`

*(Alternatively, explicit `ML_URL_MODEL_URL`, `ML_MESSAGE_MODEL_URL`, and `ML_METRICS_URL` values override derived release URLs.)*

### Publishing a Future Model Update

1. Train/validate updated artifacts intentionally offline.
2. Upload under a brand-new immutable release tag (never overwrite prior releases):
   ```powershell
   .\venv\Scripts\python.exe -m scripts.upload_ml_models --release v4-20261226
   ```
3. The script automatically verifies bucket privacy, uploads only the three model files, downloads them into an isolated temporary directory, verifies SHA-256 digests + synthetic inference, and prints the new `ML_MODELS_RELEASE_PREFIX` and SHA-256 values to update in Render.

---

## 5. Recovery & Troubleshooting

- **HTTP `503` on `/api/ready` after deploy:** Confirm `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ML_MODELS_RELEASE_PREFIX`, and all `ML_*_SHA256` values are set accurately in Render. Check Render logs for `ERROR: ML provisioning failed: ...`.
- **SHA-256 mismatch error:** Verify the pinned `ML_URL_MODEL_SHA256` / `ML_MESSAGE_MODEL_SHA256` match `--print-hashes` for the chosen release tag.
- **Dependency version mismatch warning:** Confirm Render used Python `3.14.7` (`backend/.python-version` / `PYTHON_VERSION=3.14.7`) and installed pinned `backend/requirements.txt`.
