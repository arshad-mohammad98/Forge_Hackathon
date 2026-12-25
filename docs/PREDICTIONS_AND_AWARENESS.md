# CampusGuard Module M9 — Predictive Security Intelligence & Cybersecurity Awareness Centre

> **Module Status:** Phase 12 complete (`155` backend tests passing, `14` frontend tests passing, `36` Next.js production routes built, Alembic head `9c2d4e8a1b07`).  
> **Safety & Scientific Boundary:** Statistical volume forecasts estimate **expected aggregate incident report counts** strictly from institutional history (`max(0.0, y_hat)`) for preparedness planning; they **never predict specific future cyberattacks, individual threat actors, or compromised users**. Judge Demo analytics carry prominent **"Synthetic Demo Observations"** / **"Synthetic Demo Aggregate Telemetry"** badges and evaluate in-memory deterministic fixtures inside isolated `CampusGuard Demo University` tenants.

---

## 1. Original Specification Reconciliation

Existing repository documentation (`docs/PROJECT_CONTEXT.md`, `README.md`, `docs/JUDGE_DEMO.md`) and M9 route placeholders (`frontend/src/app/app/predictions/page.tsx`, `frontend/src/app/app/awareness/page.tsx`) were inspected prior to implementation. No external hackathon PDF files exist in the repository.

| Aspect | Prior Placeholder Context | Phase 12 Implemented Architecture |
| :--- | :--- | :--- |
| Predictions scope (`/app/predictions`) | Placeholder warning *"forecast future threat trends"* | Institution-scoped statistical reporting volume estimation using pure-Python chronological walk-forward backtesting (`app/services/prediction_service.py`) across 4 baseline/statistical methods, withholding estimates cleanly whenever data thresholds are unmet. |
| Departmental predictions access | Admin-only placeholder | Administrators view full institutional curves, backtests, and all privacy-guarded department indicators via `GET /api/predictions/overview`. **Faculty** receive strictly their own department's privacy-filtered indicator and awareness priorities via `GET /api/faculty/department-predictions` (`403` for students and `super_admin`). |
| Awareness Centre scope (`/app/awareness`) | Student/Faculty placeholder | Interactive learning hub (`8` curated campus safety tracks, `48` total questions across `multiple_choice`, `scenario`, and `true_false`), server-side grading, instant mistake explanations, 4 milestone achievements, DPDP-compliant rule-based recommendations, plus an Administrator **Admin Analytics** tab (`GET /api/awareness/admin/analytics`) with `< 5` privacy suppression. |
| Database schema impact | None previously | Additive Alembic revision `9c2d4e8a1b07` (`revises 7b4e9d2c1a05`) adding `awareness_module_progress`, `awareness_quiz_attempts`, and `awareness_preferences` with in-transaction PostgreSQL Row-Level Security (`RLS`). |

---

## 2. Part A — Statistical Forecasting Engine (`app/services/prediction_service.py`)

### 2.1 Candidate Methods & Mathematical Formulas

All candidate models operate solely on dense daily submission counts `y[0..n-1]` aligned to the operational `Asia/Kolkata` timezone (`analytics_service._resolve_timezone(None)`), missing dates explicitly filled with `0`, and strict non-negative clamping `max(0.0, y_hat)`:

| Model Key | Label | Formulation | Limitations Disclosed in UI |
| :--- | :--- | :--- | :--- |
| `seasonal_naive_7d` | **7-day seasonal naive baseline** | $\hat{y}_{t+k} = \max(0,\, y_{t+k-7})$ repeating the weekly campus rhythm (`mean(train)` if `< 7` days). | Assumes next week mirrors the prior week; sensitive to single-week holidays or exam breaks. |
| `moving_average_7d` | **7-day trailing moving average** | $\hat{y}_{t+k} = \max(0,\, \frac{1}{\min(7, |train|)} \sum_{i=\max(0, t-6)}^{t} y_i)$. | Flat projection that lags multi-week momentum shifts and smooths weekday cycles. |
| `exp_smoothing` | **Simple exponential smoothing (SES)** | $L_i = \alpha y_i + (1 - \alpha) L_{i-1}$, selecting $\alpha \in \{0.20, 0.35, 0.50\}$ by lowest in-prefix MAE inside `train[:origin]` only. | Adapts quickly to recent levels without modeling weekly periodicity. |
| `damped_trend_regression` | **Damped trailing linear trend** | Ordinary least-squares linear trend over the trailing $\le 28$ days with `0.55` slope shrinkage and step-wise geometric damping: $\hat{y}_{t+k} = \max\left(0,\, \hat{y}_t + (0.55 \cdot \beta_{\text{OLS}}) \sum_{j=0}^{k-1} 0.85^j\right)$. | Assumes gradual linear momentum and can lag abrupt weekly oscillations. |

### 2.2 Zero-Leakage Chronological Backtesting & Parsimony Selection

- **Walk-Forward Evaluation:** Warmup origin starts at `max(7, n - min(14, max(7, n // 3)))`. At each origin cutoff `origin` (`7..14` origins depending on window length), every candidate fits strictly on `series[:origin]` and predicts `min(7, n - origin)` unseen steps ahead (`horizon_days` evaluation points total), never peaking at future dates.
- **Accuracy Metrics:** Computed across all out-of-sample held-out predictions using Mean Absolute Error ($\text{MAE} = \frac{1}{N}\sum |y - \hat{y}|$) and Root Mean Squared Error ($\text{RMSE} = \sqrt{\frac{1}{N}\sum (y - \hat{y})^2}$).
- **Parsimony Gate:** Complex models (`moving_average_7d`, `exp_smoothing`, `damped_trend_regression`) replace the `seasonal_naive_7d` baseline **only** when their out-of-sample holdout MAE improves on baseline by strictly more than `0.02` (`cand_mae < best_mae - 0.02`), or ties within `1e-6` with an RMSE improvement exceeding `0.02`.
- **Illustrative Error Dispersion Band:** Based strictly on the winning model's out-of-sample chronological holdout residuals ($\text{RMS}_{\text{resid}}$):
  $$\text{half\_width}(k) = 0.85 \times \text{RMS}_{\text{resid}} \times \sqrt{\min(k, 7)}, \quad \text{lower}(k) = \max(0,\, \hat{y}_k - \text{half\_width}(k)), \quad \text{upper}(k) = \hat{y}_k + \text{half\_width}(k)$$
  Visibly labeled in the UI and API response as an **illustrative empirical residual range (not a formal statistical confidence interval)**.

### 2.3 Justified Data Sufficiency Thresholds

| Horizon | Min Total Days | Min Submitted Incidents | Min Non-Zero Active Days | Below-Threshold Behavior |
| :--- | :---: | :---: | :---: | :--- |
| **7-day forecast** | `14` days | `7` reports | `4` active days | Sets `sufficiency.status = "insufficient"`, omits `series` forecast points, omits `next_7d_estimate` / `backtest`, and states exact missing counts (`observed / required`). |
| **30-day estimate** | `28` days | `14` reports | `6` active days | Sets `thirty_day_supported = false`; if 7-day thresholds pass, preserves the 7-day summary while disabling or qualifying 30-day extrapolation cleanly. |

### 2.4 Verified Synthetic Demo Backtest Snapshot (60-Day Window, Isolated Demo Tenant)

Measured via `prediction_service.get_admin_predictions_overview` on an initialized Judge Demo `CampusGuard Demo University` fixture (`60` history days, `143` observations across `53` active days, `14` walk-forward holdout origins / `77` evaluated horizon steps):

| Candidate Model | Selected | Holdout MAE | Holdout RMSE | Beats Baseline (`> 0.02`) |
| :--- | :---: | :---: | :---: | :---: |
| **7-day seasonal naive baseline** | **Yes** | `0.38` | `0.61` | Baseline |
| 7-day trailing moving average | No | `1.02` | `1.17` | No |
| Simple exponential smoothing (SES) | No | `1.05` | `1.22` | No |
| Damped trailing linear trend | No | `1.06` | `1.20` | No |

*(Resulting synthetic demo projection: `20` reports observed last 7d -> `~20.0` estimated next 7d, `~82.0` estimated next 30d; individual session UUID seeds vary minor seeded noise deterministically, e.g., `1.03 MAE` observed in Chromium screenshot `69_prediction_dashboard.png`.)*

### 2.5 Department Attention Indicators & Privacy Guards

- Reuses M6 `analytics_service.build_analytics_bundle(..., filter_preset="30d")` directly without duplicating scoring SQL.
- Enforces `PRIVACY_SMALL_GROUP_THRESHOLD = 5`: departments with fewer than `5` active members keep `population_adjusted` denominator metrics suppressed (`active_members_count = None`, `"report_based"` fallback basis) and clearly disclose why high reporting volumes can indicate strong security reporting culture rather than unsafe behaviour.

---

## 3. Part B — Cybersecurity Awareness Centre (`app/services/awareness_*`)

### 3.1 Structured Curriculum (`8` Modules, `48` Questions)

All examples use synthetic `.example.test` domains exclusively; quiz answer keys and grading explanations remain server-side until `POST /api/awareness/modules/{slug}/submit-quiz`. Passing threshold is **`>= 4 / 6` (`>= 66.7%`)**; untimed knowledge checks allow unlimited retries while recording `attempt_count`, monotonic `best_score`, and the latest `last_attempt_review`. Duplicate network clicks are prevented via `submission_idempotency_key` (`uq_awareness_attempt_idemp`).

| # | Slug | Module Title | Est. Read | Topic Category | Question Types (`6` / module) |
| :-: | :--- | :--- | :---: | :--- | :--- |
| 1 | `phishing` | **Recognizing phishing messages** | ~4 min | `phishing_scams` | `multiple_choice`, `scenario`, `true_false` |
| 2 | `passwords` | **Safe password practices** | ~4 min | `account_security` | `multiple_choice`, `scenario`, `true_false` |
| 3 | `mfa` | **Multi-factor authentication** | ~4 min | `account_security` | `multiple_choice`, `scenario`, `true_false` |
| 4 | `qr_safety` | **QR code safety** | ~3 min | `payments_qr` | `multiple_choice`, `scenario`, `true_false` |
| 5 | `upi_payments` | **Safe online payments and UPI awareness** | ~4 min | `payments_qr` | `multiple_choice`, `scenario`, `true_false` |
| 6 | `social_engineering` | **Social engineering awareness** | ~4 min | `phishing_scams` | `multiple_choice`, `scenario`, `true_false` |
| 7 | `wifi_device_safety` | **Public Wi-Fi and device safety** | ~4 min | `social_device` | `multiple_choice`, `scenario`, `true_false` |
| 8 | `incident_reporting` | **Reporting suspicious campus activity** | ~3 min | `social_device` | `multiple_choice`, `scenario`, `true_false` |

### 3.2 Verified Learning Milestones (Not Formal Certifications)

- **`First Lesson Completed`** (`1/1` lesson completed)
- **`Phishing Awareness`** (Completed & passed `phishing` + `social_engineering`)
- **`Digital Payment Safety`** (Completed & passed `qr_safety` + `upi_payments`)
- **`Campus Safety Champion`** (Completed lessons & passed quizzes for all `8` modules)

### 3.3 Explainable Recommendations & Privacy / DPDP Safeguards

Recommendation ranking is strictly deterministic (`quiz_review` missed topics -> `institutional_priority` anonymous 30-day theme alignment -> `selected_interest` optional topic picks -> `curriculum_next` ordering), never invoking external LLMs:
- **Consent Withdrawal (`consent_withdrawn_at` set):** Halts adaptive interest profiling and incident-priority personalization, clearing `AwarenessPreference` and falling back strictly to neutral `curriculum_next` sequencing.
- **Minor Accounts (`is_minor=True` & unverified guardian consent):** Disables optional topic interest profiling and `PUT /api/awareness/preferences` updates automatically.
- **Optional Analytics Opt-Out (`optional_analytics_consent=False`):** Retains learner-only missed quiz question review while rejecting optional interest topic storage (`403` on `/preferences`).
- **Admin Awareness Analytics (`GET /api/awareness/admin/analytics`):** Enforces a minimum `>= 5` respondent privacy threshold before revealing per-module quiz score averages (`Suppressed (<5)` otherwise) and suppresses per-department metrics when `eligible_learners < 5` or active department learners `< 5` (e.g., all `5` seeded 4-member departments in the Judge Demo cleanly display `"Suppressed (< 5 active learners privacy threshold)."` while institution totals reflect `9 / 20` active participants = `45.0%`, `78.7%` mean quiz score).
- **Data Principal Rights (`M10`):** JSON export includes learner module progress, quiz attempt summaries, and preferences; user account erasure purges all 3 M9 tables cleanly; retention job (`apply_retention_policies`) removes aged quiz attempts per `ANALYTICS_RETENTION_DAYS`.

---

## 4. API Endpoints & Database Migration (`9c2d4e8a1b07`)

### 4.1 API Surface
- **Predictive Security Intelligence:**
  - `GET /api/predictions/overview?horizon_days=7|30&history_days=30|60|90|180` (`admin` only)
  - `GET /api/faculty/department-predictions` (`faculty` only, strictly scoped to caller's department)
- **Cybersecurity Awareness Centre:**
  - `GET /api/awareness/overview` (`student`, `faculty`, `admin`)
  - `GET /api/awareness/modules/{slug}` (`student`, `faculty`, `admin`, answer keys stripped)
  - `POST /api/awareness/modules/{slug}/complete-lesson` (`student`, `faculty`, `admin`, audited)
  - `POST /api/awareness/modules/{slug}/submit-quiz` (`student`, `faculty`, `admin`, idempotent + audited)
  - `PUT /api/awareness/preferences` (`student`, `faculty`, `admin`, DPDP consent-checked + audited)
  - `GET /api/awareness/admin/analytics` (`admin` only)

### 4.2 Database Migration & Production Parity
- Migration `backend/alembic/versions/9c2d4e8a1b07_add_m9_awareness_tables.py` creates `awareness_module_progress`, `awareness_quiz_attempts`, and `awareness_preferences` on top of M7 revision `7b4e9d2c1a05`, enables PostgreSQL `ROW LEVEL SECURITY` inside the migration transaction, and revokes `PUBLIC`, `anon`, and `authenticated` table privileges (also synchronized in `backend/scripts/supabase_rls_hardening.sql` and verified by `backend/tests/test_supabase_readiness.py`).
- **Deployment Reminder:** Before deploying Phase 12 to live Render/Supabase production (currently on `7b4e9d2c1a05`), run the authorized migration `python -m alembic upgrade 9c2d4e8a1b07` followed by `harden_supabase_exposure.py` against Supabase Session Pooler.

---

## 5. Cross-Module Integrations

- **Navigation (`frontend/src/components/app/app-shell.tsx`):** Splits `STUDENT_NAV` vs. `FACULTY_NAV` so **Faculty** gains scoped **Department insights** (`/app/predictions`) while **Students** continue seeing **Awareness** (`/app/awareness`) without predictions access. **Administrator** navigation includes **Predictions** and **Awareness**, with duplicate **Digital twin** links consolidated cleanly.
- **Admin Overview Dashboard (`admin-dashboard.tsx`):** Live M9 **Reporting trend & awareness readiness** preview panel linking directly to `/app/predictions` and `/app/awareness?tab=analytics`.
- **Threat Scanner (`M3` -> `M9`):** `/app/scan` renders rule-based lesson callouts linking phishing scans -> `/app/awareness?module=phishing`, financial/UPI lures -> `/app/awareness?module=upi_payments`, and safe scans -> curriculum recommendations.
- **Security Monitoring (`M7` -> `M9`) & Digital Twin (`M8` -> `M9`):** `/app/security-monitoring` links scenario findings to matching awareness tracks and `/app/predictions`; `/app/digital-twin` links post-simulation review to `/app/predictions` and scenario-matched micro-lessons.
- **Interactive Judge Demo (`demo_seed_service.py`, `demo-guided-tour.tsx`):** Guided tour expands to `12` steps including Predictions (`/app/predictions`) and Awareness (`/app/awareness`). Seeded demo `student[0]` begins with `qr_safety` passed at `4/6` with `2` missed topics so explainable mistake recommendations demonstrate immediately.

---

## 6. Measured Performance, Bundle Impact & Screenshot Evidence (`69`–`79`)

- **Backend Endpoint Mean Warm Latency (Isolated Chromium + Production Next/Uvicorn Verification):**
  - `GET /api/predictions/overview`: **`38.33 ms`**
  - `GET /api/awareness/admin/analytics`: **`17.33 ms`**
- **FastAPI Process Memory (`create_app()` + M9 services active):** **`192.68 MiB`** RSS working set (`250.65 MiB` peak) on Python 3.14 Windows — well inside Render Free `512 MiB` RAM ceiling.
- **Compiled Next.js 16 Client JS Footprint (`npm run build`):**
  - `/app/predictions`: `14` page script chunks = **`818.00 KiB` raw (`266.83 KiB` gzipped)** total shared+route JS; **`+7.78 KiB` raw (`+2.72 KiB` gzip)** client entry delta over `/app/profile`.
  - `/app/awareness`: `14` page script chunks = **`818.05 KiB` raw (`266.84 KiB` gzipped)** total; **`+7.82 KiB` raw (`+2.72 KiB` gzip)** client entry delta over `/app/profile`.
- **Responsive Overflow Sweep (`0` horizontal overflow):** Verified `scrollWidth <= innerWidth` across `1366×768`, `768×1024`, `390×844`, and `360×800`.

### Visual Verification Catalog (`docs/screenshots/`)

| # | Screenshot File | View Verified |
| :-: | :--- | :--- |
| 69 | `69_prediction_dashboard.png` | Admin Predictive Security Intelligence KPI cards, `"Synthetic Demo Observations"` & non-attack ethical disclaimer |
| 70 | `70_forecast_chart.png` | Observed + 30d dashed forecast `ComposedChart` with residual range, formula limitations & backtest comparison table |
| 71 | `71_department_indicators.png` | Reporting category trend chart (`Phishing`, `Susp. login`, `Malware`, `Data exposure`, `Other`), M9 awareness priorities & M6 dept indicators |
| 72 | `72_awareness_centre.png` | Student Cybersecurity Awareness Centre with rule-based missed-topic recommendations & consent notices |
| 73 | `73_interactive_lesson.png` | Interactive `Recognizing phishing messages` module header with SVG artwork, `.example.test` breakdown & objectives |
| 74 | `74_quiz_question.png` | Accessible `<fieldset>`/`<legend>` quiz cards (`Multiple choice`, `True / false`, `Scenario`) |
| 75 | `75_quiz_results.png` | Graded server quiz results (`5 / 6`, `83.3%`), per-question explanations & retry controls |
| 76 | `76_learning_progress.png` | Complete 8-module SVG illustration catalog (`1 attempt` / `0 attempts` counters) & 4 verified milestones |
| 77 | `77_admin_awareness_analytics.png` | Admin **Awareness Analytics** view with `45%` participation, `78.8%` score, `Suppressed (<5)` module guards & misunderstood topic bars |
| 78 | `78_mobile_awareness.png` | Mobile `390×844` responsive Awareness Centre layout (`0` horizontal overflow) |
| 79 | `79_mobile_predictions.png` | Mobile `360×800` responsive Predictions header, controls & KPI stack (`0` horizontal overflow) |
