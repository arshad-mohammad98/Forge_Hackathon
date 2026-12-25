# CampusGuard Module M9 — Predictive Security Intelligence & Cybersecurity Awareness Centre

> **Module Status:** Phase 12A complete (`156` backend tests passing, `14` frontend tests passing, `36` Next.js production routes built, local & Supabase PostgreSQL Alembic head `9c2d4e8a1b07`).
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

### 2.2 Zero-Leakage Horizon-Specific Backtesting & Empirical Dispersion

- **Horizon-Specific Walk-Forward Evaluation:**
  - Every `7-day` forecast evaluates all 4 candidate models strictly across trailing full `7`-day held-out windows (`origins = range(max(7, n - 21), n - 6)`, up to `15` chronological cutoffs × `7` steps = up to `105` out-of-sample steps).
  - Every `30-day` forecast evaluates all 4 candidates strictly across trailing full `30`-day held-out windows (`origins = range(max(14, n - 44), n - 29)`, up to `15` chronological cutoffs × `30` steps = up to `450` out-of-sample steps). Short 7-day proxy errors are **never** presented as validated 30-day accuracy.
  - Every cutoff `origin` fits strictly on `series[:origin]` and predicts forward with zero future-data leakage.
- **Incomplete Current Day, Timezone & Pre-Onboarding Dates:**
  - All timestamps convert into the operational reporting timezone (`Asia/Kolkata`). Today's in-progress calendar day is excluded cleanly from model calibration/backtesting and surfaced separately as `today_partial_observed` so partial-day troughs do not bias trailing baselines or forecasts.
  - For real institutions, history spans strictly from institution monitoring onset (`min(inst.created_at, earliest_incident_date)`) through `yesterday`; days before onboarding are treated as unmonitored rather than fabricated confirmed zero-report days.
- **Accuracy Metrics & Parsimony Gate:** Candidates are compared using Mean Absolute Error ($\text{MAE}$) and Root Mean Squared Error ($\text{RMSE}$). Complex candidates replace `seasonal_naive_7d` **only** when out-of-sample holdout MAE improves on baseline by strictly more than `0.02` (or ties within `1e-6` with RMSE reduction `> 0.02`). Aggregate estimates (`next_7d_estimate`, `next_30d_estimate`) equal the exact rounded sums of displayed daily points.
- **Empirical Residual Quantiles vs. RMS Fallback Disclosure:**
  - When $\ge 10$ out-of-sample residuals exist at lead step $k$, bounds reflect **non-parametric empirical 15th–85th percentile signed holdout residuals** at each exact step ($\text{lo} = \max(0, \hat{y}_k + \min(0, q_{0.15}))$, $\text{hi} = \max(\hat{y}_k, \hat{y}_k + \max(0, q_{0.85}))$).
  - When $< 10$ splits exist at lead step $k$ (e.g., short `14..20`-day history), the band falls back to empirical RMS scaling $0.85 \times \text{RMS}_{\text{resid}} \times \sqrt{\min(k, H)}$. Both dispersion estimates reflect trailing empirical residual spread (heuristically bounded under `sqrt` lead growth for visual readability, not formal calibrated parametric confidence intervals).

### 2.3 Justified Data Sufficiency Thresholds

| Horizon | Min Complete Historical Days | Min Submitted Incidents | Min Non-Zero Active Days | Below-Threshold Behavior |
| :--- | :---: | :---: | :---: | :--- |
| **7-day forecast** | `14` complete days | `7` reports | `4` active days | Withholds `series` forecast points, `next_7d_estimate`, and `backtest`; explains observed-vs-required counts cleanly. |
| **30-day estimate** | `45` complete days *(>=14d warmup + 30d holdout)* | `20` reports | `8` active days | Sets `thirty_day_supported = false`; withholds validated 30-day projection rather than presenting unvalidated 7-day proxy extrapolation. |

### 2.4 Verified Synthetic Demo Backtest Snapshot (Isolated 60-Day Fixture)

Measured via isolated SQLAlchemy benchmark (`CampusGuard Demo University`, complete trailing 60-day fixture excluding today's partial count):
- **7-day horizon evaluation (`105` steps across `15` chronological splits):** Selected `seasonal_naive_7d` (`0.59 MAE`, `1.05 RMSE`) using empirical `15th–85th` per-step residual bounds.
- **30-day horizon evaluation (`450` steps across `15` chronological splits):** Selected `seasonal_naive_7d` (`0.47 MAE`, `0.75 RMSE`) using empirical `15th–85th` per-step residual bounds.
*(Exact seeded demo values vary deterministically per isolated session `institution_id`, e.g., `0.73 MAE` / `0.50 MAE` observed in Chromium screenshots `69`–`70`.)*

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
- **Admin Awareness Analytics (`GET /api/awareness/admin/analytics`):** Enforces a minimum `>= 5` respondent privacy threshold before revealing per-module quiz score averages (`Suppressed (<5)` otherwise) and suppresses per-department metrics whenever `eligible_learners < 5` or respondents `< 5`. Inside isolated `CampusGuard Demo University` workspaces (`20` eligible learners across 5 departments), **Computer Science** (`6` eligible, `6` active = `100.0%`, `80.4%` avg) and **Information Technology** (`6` eligible, `5` active = `83.3%`, `80.0%` avg) clear `PRIVACY_SMALL_GROUP_THRESHOLD = 5` transparently while **Electronics & Communication** (`3`), **Mechanical Engineering** (`3`), and **Business Administration** (`2`) stay strictly suppressed (`Protected (<5 threshold)`).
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

### 4.2 Database Migration & Live Supabase Parity
- Migration `backend/alembic/versions/9c2d4e8a1b07_add_m9_awareness_tables.py` creates `awareness_module_progress`, `awareness_quiz_attempts`, and `awareness_preferences` on top of M7 revision `7b4e9d2c1a05`, enables PostgreSQL `ROW LEVEL SECURITY` inside the migration transaction, and revokes `PUBLIC`, `anon`, and `authenticated` table privileges (also synchronized in `backend/scripts/supabase_rls_hardening.sql` and verified by `backend/tests/test_supabase_readiness.py`).
- **Live Supabase Verified State:** Phase 12A created a restore-verified pre-migration logical backup (`supabase_logical_pre_9c2d4e8a1b07_20261225_180214.json`, `366,239` bytes, `31` tables, `473` rows), executed `harden_supabase_exposure --pre-migration`, applied `alembic upgrade 9c2d4e8a1b07`, and ran `harden_supabase_exposure` — confirming `34` tables, `0` rows in new M9 tables, `473` preserved records, RLS enabled on all `34` tables, and `DENIED` across `anon`/`authenticated` role probes.

---

## 5. Cross-Module Integrations

- **Navigation (`frontend/src/components/app/app-shell.tsx`):** Splits `STUDENT_NAV` vs. `FACULTY_NAV` so **Faculty** gains scoped **Department insights** (`/app/predictions`) while **Students** continue seeing **Awareness** (`/app/awareness`) without predictions access. **Administrator** navigation includes **Predictions** and **Awareness**, with duplicate **Digital twin** links consolidated cleanly.
- **Admin Overview Dashboard (`admin-dashboard.tsx`):** Live M9 **Reporting trend & awareness readiness** preview panel linking directly to `/app/predictions` and `/app/awareness?tab=analytics`.
- **Threat Scanner (`M3` -> `M9`):** `/app/scan` renders rule-based lesson callouts linking phishing scans -> `/app/awareness?module=phishing`, financial/UPI lures -> `/app/awareness?module=upi_payments`, and safe scans -> curriculum recommendations.
- **Security Monitoring (`M7` -> `M9`) & Digital Twin (`M8` -> `M9`):** `/app/security-monitoring` links scenario findings to matching awareness tracks and `/app/predictions`; `/app/digital-twin` links post-simulation review to `/app/predictions` and scenario-matched micro-lessons.
- **Interactive Judge Demo (`demo_seed_service.py`, `demo-guided-tour.tsx`):** Guided tour expands to `12` steps including Predictions (`/app/predictions`) and Awareness (`/app/awareness`). Seeded demo `student[0]` begins with `qr_safety` passed at `4/6` with `2` missed topics so explainable mistake recommendations demonstrate immediately.

---

## 6. Measured Performance, Bundle Impact & Screenshot Evidence (`69`–`79`)

- **Backend Operations Benchmark (Isolated SQLite + SQLAlchemy Query Counter):**
  - `demo_start`: `336.96 ms` (`38` SQL queries)
  - `forecast_7d_60d` (cold M6 bundle): `110.40 ms` (`14` queries) · `forecast_30d_60d` (warm M6 cache): `5.69 ms` (`2` queries)
  - `awareness_overview`: `11.53 ms` (`3` queries) · `lesson_complete`: `7.66 ms` (`9` queries) · `quiz_submit`: `11.49 ms` (`12` queries)
  - `awareness_admin_analytics`: `8.34 ms` (`5` queries) · `demo_reset`: `75.35 ms` (`62` queries) · `demo_cleanup_expired`: `18.15 ms` (`33` queries)
- **End-to-End Browser Latency (Isolated Chrome CDP + Production Next/Uvicorn Verification):**
  - `GET /api/predictions/overview`: **`78.75 ms`** mean · `GET /api/awareness/admin/analytics`: **`28.74 ms`** mean (`12.7s` full two-context Judge journey including `Restart Demo` and `Exit Demo`).
- **FastAPI Process Memory (`create_app()` + M9 services active):** **`194.85 MiB`** RSS working set (`250.89 MiB` peak) on Python 3.14 Windows — well inside Render Free `512 MiB` RAM ceiling.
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
