# CampusGuard Module M6 — Security Report Exports (PDF & Safe CSV)

> **Location:** `backend/app/services/report_export_service.py` · `GET /api/admin/analytics/export` · `/app/analytics/reports`  
> **Deployment Profile:** Zero external native PDF dependencies (`weasyprint`/`wkhtmltopdf`/Chromium not required). Runs cleanly within Render Free (`INR 0`) CPU/RAM budgets.

---

## 1. Access Control, Rate Limiting & Auditability

- Restricted strictly to authenticated active institution administrators (`require_roles(UserRole.ADMIN)` + `get_institution_scope`). Students, faculty, evaluation students, super admins (`403`), and anonymous callers (`401`) are denied.
- Rate-limited via `check_user_rate_limit("admin:analytics_export", actor.id, max_requests=30, window_seconds=3600)`.
- Exports are **never cached** (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) so downloaded reports always reflect live database state.
- Every successful PDF or CSV export records an atomic `analytics.report_exported` entry in `audit_logs` storing metadata (`format`, `date_range`, `date_from`, `date_to`, `timezone`, `pages` or `row_count`, `is_demo`) without storing exported personal information.

---

## 2. Executive PDF Report (`format=pdf`)

Generated via `_SimplePdfBuilder` in pure Python (ISO 32000-1 PDF 1.4, Type1 Helvetica fonts, `zlib` FlateDecode compression, WinAnsi/ASCII-safe text escaping, automatic page breaks, and `Page X of Y` footers):

1. **Header & Synthetic Demo Watermark:** CampusGuard title, institution name, UTC timestamp, plus explicit `"DEMONSTRATION REPORT -- SYNTHETIC DATA (NOT LIVE TELEMETRY)"` banner whenever `institution.is_demo` is `True`.
2. **Reporting Scope & Active Filters:** Date window, baseline comparison window, reporting timezone (`Asia/Kolkata` default), granularity, department/type/severity/status filters, and telemetry mode.
3. **Executive Security Summary:** Deterministic narrative computed strictly from verified backend metrics.
4. **Executive Incident & Queue Overview:** Period totals vs. open stock counts.
5. **Incident Breakdown Table:** Type, severity, and workflow status counts and share percentages.
6. **Department Security Attention Table:** Attention scores (`0–100`), labels, open high/critical counts, resolution rates, and `Pop-adj` vs. `Report-based` basis.
7. **Response, Resolution & Backlog Aging:** First review, investigation, resolution medians with sample sizes (`n=`), reopened count, and unresolved age buckets.
8. **M4 Potential Campaigns & M5 Governance:** Bounded campaign count (`candidate_cap = 250`), sanitized non-clickable shared indicators, investigation totals, approval outcomes, and median review time.
9. **Limitations & Methodology:** Discloses submission-time heatmap scope, bounded graph caps, non-execution approval policy, and explicit non-certification notice (*"Prototype report -- not a certified audit"*).

---

## 3. Safe Anonymized CSV Export (`format=csv`)

Designed for spreadsheet compatibility without leaking private user text or allowing formula execution:

- **Row Cap & Encoding:** Bounded to `CSV_EXPORT_MAX_ROWS = 5000` ordered newest first, UTF-8 encoded (`text/csv; charset=utf-8`).
- **Spreadsheet Formula Injection Protection:** Every cell passes through `audit_service.sanitize_csv_cell()`, prefixing any string starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading single quote `'`.
- **Included Columns Only:**
  `reference`, `reported_at_local`, `timezone`, `department`, `incident_type`, `severity`, `status`, `ai_category`, `ai_classification`, `ai_risk_score`, `threat_score`, `resolution_outcome`, `resolved_at_local`, `resolution_hours`, `report_origin_notice`
- **Strictly Excluded Data:** Raw incident `description` text, `suspicious_url` values, reporter names/emails, staff assignee emails, internal triage notes, credentials, and IP addresses never enter the CSV export.
- **Demo Origin Marking:** Rows exported inside an isolated judge workspace populate `report_origin_notice` with `"Demonstration report - synthetic data"`.
- **Dashboard & PDF Reconciliation:** CSV exports list incident records *submitted within* the filtered date window (`reported_at_local` inside `[date_from, date_to]`) up to `5,000` rows, matching `overview.headline_stats.incidents_reported_period` when `<= 5,000`. By design, executive overview KPIs and PDF sections also track unresolved stock backlogs (`open_incidents` submitted before or during the period) and `resolved_in_period` (including older reports resolved inside the selected window), which explain any difference between stock/resolution totals and submission-scoped CSV row counts.
