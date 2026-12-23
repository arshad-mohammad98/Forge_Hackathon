"""Lightweight zero-dependency PDF executive report and formula-safe CSV exporter (Module M6).

SAFETY & DEPLOYMENT GUARANTEES:
- Strictly scoped by authenticated `institution_id` and bounded (`CSV_EXPORT_MAX_ROWS = 5000`).
- Never embeds raw report descriptions, suspicious URLs, reporter contact info, or secrets in CSV exports.
- Neutralizes leading spreadsheet formula prefixes via `audit_service.sanitize_csv_cell`.
- Generates multi-page ISO 32000-1 PDF 1.4 documents in pure Python (<1 MiB RAM, zlib-compressed
  streams, Type1 Helvetica fonts, Page X of Y footers) with zero headless browser or native libs.
- Records an `analytics.report_exported` audit entry per export without storing exported PII.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import date, datetime
import io
import textwrap
from typing import Literal
import zlib

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.rate_limit import check_user_rate_limit
from app.models import Incident, Institution, User
from app.schemas.analytics import AnalyticsBundleResponse, DateRangePreset, TrendGranularity
from app.services.analytics_service import (
    _incident_non_date_clauses,
    build_analytics_bundle,
    resolve_analytics_window,
)
from app.services.audit_service import sanitize_csv_cell
from app.services.common import ensure_utc, utc_now, write_audit_log

CSV_EXPORT_MAX_ROWS = 5000


def _pdf_safe_text(value: str) -> str:
    """Normalize text to WinAnsi/ASCII-safe PDF literal escaping parentheses and backslashes."""
    replacements = {
        "\u2014": "--",
        "\u2013": "-",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2022": "-",
        "\u2192": "->",
        "\u20b9": "INR ",
        "\u00a0": " ",
    }
    text = value
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    cleaned = "".join(ch if 32 <= ord(ch) <= 126 or 160 <= ord(ch) <= 255 else "?" for ch in text)
    latin = cleaned.encode("latin-1", errors="replace").decode("latin-1")
    return latin.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


class _SimplePdfBuilder:
    """Minimal multi-page A4 PDF 1.4 canvas builder with zlib stream compression."""

    PAGE_W = 595.28
    PAGE_H = 841.89
    MARGIN_X = 42.0
    TOP_Y = 788.0
    BOTTOM_LIMIT = 56.0

    def __init__(self, *, institution_name: str, is_demo: bool, generated_label: str) -> None:
        self.institution_name = institution_name
        self.is_demo = is_demo
        self.generated_label = generated_label
        self.pages: list[list[str]] = []
        self._y = self.TOP_Y
        self._new_page()

    def _new_page(self) -> None:
        cmds: list[str] = []
        # Subtle pale-sky top banner strip matching CampusGuard blue identity
        cmds.append("0.902 0.941 0.988 rg")
        cmds.append(f"0 {self.PAGE_H - 54:.2f} {self.PAGE_W:.2f} 54 re f")
        cmds.append("0.169 0.424 0.831 rg")
        cmds.append(f"0 {self.PAGE_H - 57:.2f} {self.PAGE_W:.2f} 3 re f")

        cmds.append("BT /F2 12 Tf 0.078 0.137 0.231 rg")
        cmds.append(f"{self.MARGIN_X:.2f} {self.PAGE_H - 26:.2f} Td ({_pdf_safe_text('CampusGuard Security Analytics Report')}) Tj ET")

        meta_line = f"{self.institution_name}  |  Generated {self.generated_label}"
        cmds.append("BT /F1 8.5 Tf 0.322 0.384 0.478 rg")
        cmds.append(f"{self.MARGIN_X:.2f} {self.PAGE_H - 42:.2f} Td ({_pdf_safe_text(meta_line)}) Tj ET")

        y_cursor = self.PAGE_H - 76.0
        if self.is_demo:
            cmds.append("0.992 0.945 0.863 rg")
            cmds.append(f"{self.MARGIN_X:.2f} {y_cursor - 18:.2f} {self.PAGE_W - 2 * self.MARGIN_X:.2f} 20 re f")
            cmds.append("0.541 0.325 0.000 rg BT /F2 9 Tf")
            cmds.append(
                f"{self.MARGIN_X + 8:.2f} {y_cursor - 11:.2f} Td "
                f"({_pdf_safe_text('DEMONSTRATION REPORT -- SYNTHETIC DATA (NOT LIVE TELEMETRY)')}) Tj ET"
            )
            y_cursor -= 30.0

        self.pages.append(cmds)
        self._y = y_cursor

    def _ensure_space(self, needed_height: float) -> None:
        if self._y - needed_height < self.BOTTOM_LIMIT:
            self._new_page()

    def add_section_heading(self, title: str) -> None:
        self._ensure_space(28.0)
        cmds = self.pages[-1]
        self._y -= 6.0
        cmds.append("0.169 0.424 0.831 rg")
        cmds.append(f"{self.MARGIN_X:.2f} {self._y - 2:.2f} 3 13 re f")
        cmds.append("BT /F2 11.5 Tf 0.078 0.137 0.231 rg")
        cmds.append(f"{self.MARGIN_X + 8:.2f} {self._y:.2f} Td ({_pdf_safe_text(title)}) Tj ET")
        self._y -= 14.0
        cmds.append("0.851 0.894 0.949 RG 0.5 w")
        cmds.append(f"{self.MARGIN_X:.2f} {self._y:.2f} m {self.PAGE_W - self.MARGIN_X:.2f} {self._y:.2f} l S")
        self._y -= 12.0

    def add_paragraph(self, text: str, *, font: str = "F1", size: float = 9.5, muted: bool = False) -> None:
        wrapped = textwrap.wrap(text, width=92 if size <= 9.5 else 82) or [""]
        line_h = size + 3.5
        color = "0.322 0.384 0.478 rg" if muted else "0.078 0.137 0.231 rg"
        for line in wrapped:
            self._ensure_space(line_h + 2.0)
            cmds = self.pages[-1]
            cmds.append(f"BT /{font} {size:.1f} Tf {color}")
            cmds.append(f"{self.MARGIN_X:.2f} {self._y:.2f} Td ({_pdf_safe_text(line)}) Tj ET")
            self._y -= line_h
        self._y -= 4.0

    def add_kv_grid(self, pairs: list[tuple[str, str]]) -> None:
        col_w = (self.PAGE_W - 2 * self.MARGIN_X) / 2.0
        for idx in range(0, len(pairs), 2):
            self._ensure_space(16.0)
            cmds = self.pages[-1]
            for sub_i in range(2):
                if idx + sub_i >= len(pairs):
                    break
                label, val = pairs[idx + sub_i]
                x = self.MARGIN_X + sub_i * col_w
                cmds.append("BT /F2 9 Tf 0.322 0.384 0.478 rg")
                cmds.append(f"{x:.2f} {self._y:.2f} Td ({_pdf_safe_text(label + ':')}) Tj ET")
                cmds.append("BT /F1 9.5 Tf 0.078 0.137 0.231 rg")
                cmds.append(f"{x + 128:.2f} {self._y:.2f} Td ({_pdf_safe_text(val[:30])}) Tj ET")
            self._y -= 15.0
        self._y -= 5.0

    def add_table(self, headers: list[str], rows: list[list[str]], col_widths: list[float]) -> None:
        row_h = 15.0
        self._ensure_space(row_h * 2 + 6.0)
        cmds = self.pages[-1]
        total_w = sum(col_widths)
        # Table header strip
        cmds.append("0.902 0.941 0.988 rg")
        cmds.append(f"{self.MARGIN_X:.2f} {self._y - 4:.2f} {total_w:.2f} {row_h:.2f} re f")
        x_cur = self.MARGIN_X + 4.0
        for h_text, w in zip(headers, col_widths):
            cmds.append("BT /F2 8.5 Tf 0.078 0.137 0.231 rg")
            cmds.append(f"{x_cur:.2f} {self._y:.2f} Td ({_pdf_safe_text(h_text)}) Tj ET")
            x_cur += w
        self._y -= row_h

        for r_idx, row in enumerate(rows):
            if self._y - row_h < self.BOTTOM_LIMIT:
                self._new_page()
                cmds = self.pages[-1]
                cmds.append("0.902 0.941 0.988 rg")
                cmds.append(f"{self.MARGIN_X:.2f} {self._y - 4:.2f} {total_w:.2f} {row_h:.2f} re f")
                x_cur = self.MARGIN_X + 4.0
                for h_text, w in zip(headers, col_widths):
                    cmds.append("BT /F2 8.5 Tf 0.078 0.137 0.231 rg")
                    cmds.append(f"{x_cur:.2f} {self._y:.2f} Td ({_pdf_safe_text(h_text)}) Tj ET")
                    x_cur += w
                self._y -= row_h

            cmds = self.pages[-1]
            if r_idx % 2 == 1:
                cmds.append("0.969 0.980 0.996 rg")
                cmds.append(f"{self.MARGIN_X:.2f} {self._y - 4:.2f} {total_w:.2f} {row_h:.2f} re f")
            x_cur = self.MARGIN_X + 4.0
            for cell, w in zip(row, col_widths):
                max_chars = max(8, int((w - 8) / 4.7))
                clipped = cell if len(cell) <= max_chars else f"{cell[: max_chars - 3]}..."
                cmds.append("BT /F1 8.5 Tf 0.078 0.137 0.231 rg")
                cmds.append(f"{x_cur:.2f} {self._y:.2f} Td ({_pdf_safe_text(clipped)}) Tj ET")
                x_cur += w
            self._y -= row_h
        self._y -= 8.0

    def render_bytes(self) -> tuple[bytes, int]:
        total_pages = len(self.pages)
        # Stamp footer with exact Page X of Y on every page
        final_streams: list[bytes] = []
        for idx, cmds in enumerate(self.pages, start=1):
            page_cmds = list(cmds)
            page_cmds.append("0.851 0.894 0.949 RG 0.5 w")
            page_cmds.append(f"{self.MARGIN_X:.2f} 40 m {self.PAGE_W - self.MARGIN_X:.2f} 40 l S")
            footer_left = "CampusGuard Advisory Security Analytics -- Prototype report, not a certified audit"
            footer_right = f"Page {idx} of {total_pages}"
            page_cmds.append("BT /F1 8 Tf 0.322 0.384 0.478 rg")
            page_cmds.append(f"{self.MARGIN_X:.2f} 27 Td ({_pdf_safe_text(footer_left)}) Tj ET")
            page_cmds.append("BT /F1 8 Tf 0.322 0.384 0.478 rg")
            page_cmds.append(f"{self.PAGE_W - self.MARGIN_X - 54:.2f} 27 Td ({_pdf_safe_text(footer_right)}) Tj ET")
            stream_data = "\n".join(page_cmds).encode("latin-1")
            final_streams.append(zlib.compress(stream_data))

        # Assemble ISO 32000-1 PDF objects:
        # 1: Catalog, 2: Pages, 3: Helvetica F1, 4: Helvetica-Bold F2, then 2 objs per page (Page, Contents)
        objects: list[bytes] = [
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"",  # Placeholder for /Pages
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        ]
        page_refs: list[str] = []
        for idx, compressed_stream in enumerate(final_streams):
            page_obj_num = 5 + idx * 2
            content_obj_num = page_obj_num + 1
            page_refs.append(f"{page_obj_num} 0 R")
            page_dict = (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {self.PAGE_W:.2f} {self.PAGE_H:.2f}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_obj_num} 0 R >>"
            ).encode("ascii")
            content_dict = (
                f"<< /Length {len(compressed_stream)} /Filter /FlateDecode >>\nstream\n".encode("ascii")
                + compressed_stream
                + b"\nendstream"
            )
            objects.append(page_dict)
            objects.append(content_dict)

        objects[1] = f"<< /Type /Pages /Kids [{' '.join(page_refs)}] /Count {total_pages} >>".encode("ascii")

        out = io.BytesIO()
        out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: list[int] = [0]
        for num, body in enumerate(objects, start=1):
            offsets.append(out.tell())
            out.write(f"{num} 0 obj\n".encode("ascii"))
            out.write(body)
            out.write(b"\nendobj\n")

        xref_pos = out.tell()
        out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        out.write(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.write(f"{off:010d} 00000 n \n".encode("ascii"))
        out.write(
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return out.getvalue(), total_pages


def _fmt_hours(val: float | None) -> str:
    if val is None:
        return "N/A"
    if val < 1.0:
        return f"{max(1, round(val * 60))} min"
    if val < 48.0:
        return f"{val:.1f} hrs"
    return f"{val / 24.0:.1f} days"


def render_executive_pdf_bytes(bundle: AnalyticsBundleResponse) -> tuple[bytes, int]:
    """Render structured multi-page executive PDF directly from an authorized analytics bundle."""
    f = bundle.filters
    gen_local = bundle.generated_at.strftime("%Y-%m-%d %H:%M UTC")
    builder = _SimplePdfBuilder(
        institution_name=f.institution_name,
        is_demo=f.is_demo,
        generated_label=gen_local,
    )

    builder.add_section_heading("1. Reporting Scope & Active Filters")
    filter_summary = [
        ("Reporting period", f"{f.date_from} to {f.date_to} ({f.date_range})"),
        ("Prior baseline", f"{f.previous_date_from} to {f.previous_date_to}"),
        ("Timezone", f.timezone),
        ("Trend granularity", f.granularity.title()),
        ("Department filter", f.department_name or "All departments"),
        ("Type / Severity", f"{f.category or 'All'} / {f.severity or 'All'}"),
        ("Status filter", f.status or "All statuses"),
        ("Data environment", bundle.data_mode_label),
    ]
    builder.add_kv_grid(filter_summary)

    builder.add_section_heading("2. Executive Security Summary")
    builder.add_paragraph(bundle.executive_summary.text)
    for hl in bundle.executive_summary.highlights:
        builder.add_paragraph(f"- {hl}", size=9.0, muted=True)

    h = bundle.overview.headline_stats
    builder.add_section_heading("3. Executive Incident & Queue Overview")
    builder.add_kv_grid(
        [
            ("Incidents (period)", str(h.incidents_reported_period)),
            ("Prior period incidents", str(h.incidents_reported_previous)),
            ("Total all-time (matching)", str(h.total_incidents_all_time)),
            ("Open triage queue (stock)", str(h.open_incidents)),
            ("High & critical open", str(h.high_critical_open)),
            ("Resolved in period", str(h.resolved_in_period)),
            ("Active investigations", str(h.active_investigations)),
            ("Pending approvals", str(h.pending_approvals)),
            ("Potential campaigns", str(h.potential_campaigns)),
            ("Affected departments", str(h.affected_departments_period)),
        ]
    )

    builder.add_section_heading("4. Incident Breakdown (Type, Severity & Status)")
    dist_rows: list[list[str]] = []
    for item in bundle.distribution.by_type:
        dist_rows.append(["Type", item.label, str(item.count), f"{item.percentage:.1f}%"])
    for item in bundle.distribution.by_severity:
        dist_rows.append(["Severity", item.label, str(item.count), f"{item.percentage:.1f}%"])
    for item in bundle.distribution.by_status:
        dist_rows.append(["Status", item.label, str(item.count), f"{item.percentage:.1f}%"])
    builder.add_table(
        ["Dimension", "Category", "Count", "Share"],
        dist_rows,
        [100.0, 220.0, 95.0, 96.0],
    )

    builder.add_section_heading("5. Department Security Attention Heuristic")
    builder.add_paragraph(bundle.departments.scoring_methodology, size=8.5, muted=True)
    dept_rows = [
        [
            d.department_name,
            f"{d.attention_score}/100 ({d.attention_label})",
            str(d.report_count),
            str(d.open_high_critical_count),
            f"{d.resolution_rate:.1f}%" if d.resolution_rate is not None else "N/A",
            "Pop-adj" if d.population_basis == "population_adjusted" else "Report-based",
        ]
        for d in bundle.departments.departments
    ]
    if dept_rows:
        builder.add_table(
            ["Department", "Attention Score", "Reports", "Open Hi/Crit", "Resolved %", "Basis"],
            dept_rows,
            [135.0, 140.0, 52.0, 62.0, 58.0, 64.0],
        )
    else:
        builder.add_paragraph("No departments match active filter criteria.", size=9.0, muted=True)

    rt = bundle.response_times
    builder.add_section_heading("6. Response, Resolution & Backlog Aging")
    builder.add_kv_grid(
        [
            ("Median time to first review", f"{_fmt_hours(rt.median_time_to_first_review_hours)} (n={rt.first_review_sample_size})"),
            ("Median to investigation", f"{_fmt_hours(rt.median_time_to_investigation_hours)} (n={rt.investigation_sample_size})"),
            ("Median to resolution", f"{_fmt_hours(rt.median_time_to_resolution_hours)} (n={rt.resolution_sample_size})"),
            ("Period resolution rate", f"{rt.resolution_rate_pct:.1f}%" if rt.resolution_rate_pct is not None else "N/A"),
            ("Unresolved backlog", f"{rt.unresolved_count} (median age {_fmt_hours(rt.unresolved_median_age_hours)})"),
            ("Reopened incidents", str(rt.reopened_count)),
        ]
    )
    aging_rows = [[b.label, str(b.count), f"{b.percentage:.1f}%"] for b in rt.aging_buckets]
    builder.add_table(["Open Backlog Age Bucket", "Open Incidents", "Share"], aging_rows, [240.0, 135.0, 136.0])

    camp = bundle.campaigns
    builder.add_section_heading("7. M4 Potential Campaign & M5 Investigation Governance")
    builder.add_kv_grid(
        [
            ("Potential campaigns", f"{camp.potential_campaigns_count} (window: {camp.graph_time_range})"),
            ("Linked incidents", f"{camp.linked_incidents_count} of {camp.total_matching_incidents}"),
            ("M5 investigations (total)", f"{bundle.investigations.investigations_total} ({bundle.investigations.outdated_investigations} outdated)"),
            ("Review queue status", f"{bundle.investigations.pending_recommendations} pending / {bundle.investigations.approved_recommendations} approved / {bundle.investigations.rejected_recommendations} rejected"),
            ("Median review time", f"{_fmt_hours(bundle.investigations.median_review_time_hours)} (n={bundle.investigations.review_sample_size})"),
            ("Candidate graph limit", f"Max {camp.candidate_cap} incidents (truncated={camp.truncated})"),
        ]
    )
    if camp.top_shared_indicators:
        ind_rows = [[ind.kind, ind.indicator, str(ind.incident_count)] for ind in camp.top_shared_indicators]
        builder.add_table(["Indicator Kind", "Sanitized Indicator", "Incidents"], ind_rows, [110.0, 310.0, 91.0])

    builder.add_section_heading("8. Limitations, Methodology & Compliance Disclosure")
    for lim in bundle.executive_summary.limitations:
        builder.add_paragraph(f"- {lim}", size=8.5, muted=True)
    builder.add_paragraph(
        "- Approved recommendations reflect human administrative sign-off for manual follow-up. "
        "CampusGuard does not claim certified legal/statutory audit status.",
        size=8.5,
        muted=True,
    )
    if bundle.filters.is_demo:
        builder.add_paragraph(
            "- Demonstration report -- synthetic data generated for evaluation walkthroughs only.",
            font="F2",
            size=8.5,
            muted=True,
        )

    return builder.render_bytes()


def export_analytics_report(
    db: Session,
    *,
    actor: User,
    institution_id: str,
    export_format: Literal["pdf", "csv"],
    date_range: DateRangePreset = "30d",
    date_from: date | None = None,
    date_to: date | None = None,
    tz_name: str | None = None,
    granularity: TrendGranularity | None = None,
    department_id: str | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = None,
    ip_address: str | None = None,
) -> tuple[bytes, str, str]:
    """Generate rate-limited PDF or formula-safe anonymized CSV analytics export and audit log."""
    check_user_rate_limit(
        "admin:analytics_export",
        actor.id,
        max_requests=30,
        window_seconds=3600,
    )

    institution = db.get(Institution, institution_id)
    if institution is None:
        from fastapi import HTTPException, status as http_status

        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    w = resolve_analytics_window(
        db,
        institution=institution,
        date_range=date_range,
        date_from=date_from,
        date_to=date_to,
        tz_name=tz_name,
        granularity=granularity,
        department_id=department_id,
        category=category,
        severity=severity,
        status_filter=status_filter,
    )

    slug = w.end_date.isoformat()
    if export_format == "pdf":
        bundle = build_analytics_bundle(
            db,
            actor=actor,
            institution_id=institution_id,
            date_range=date_range,
            date_from=date_from,
            date_to=date_to,
            tz_name=tz_name,
            granularity=granularity,
            department_id=department_id,
            category=category,
            severity=severity,
            status_filter=status_filter,
            bypass_cache=True,
        )
        pdf_bytes, page_count = render_executive_pdf_bytes(bundle)
        write_audit_log(
            db,
            institution_id=institution_id,
            actor_user_id=actor.id,
            action="analytics.report_exported",
            entity_type="analytics_report",
            entity_id=institution_id,
            metadata={
                "format": "pdf",
                "date_range": w.date_range,
                "date_from": w.start_date.isoformat(),
                "date_to": w.end_date.isoformat(),
                "timezone": w.tz_name,
                "pages": page_count,
                "is_demo": bool(institution.is_demo),
            },
            ip_address=ip_address,
        )
        db.commit()
        filename = f"campusguard-security-report-{slug}.pdf"
        return pdf_bytes, "application/pdf", filename

    # Safe anonymized CSV export (strictly excludes descriptions, URLs, emails, reporter names)
    rows = list(
        db.scalars(
            select(Incident)
            .options(joinedload(Incident.department))
            .where(
                *_incident_non_date_clauses(institution_id, w),
                Incident.created_at >= w.start_utc,
                Incident.created_at < w.end_utc,
            )
            .order_by(Incident.created_at.desc())
            .limit(CSV_EXPORT_MAX_ROWS)
        ).all()
    )

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(
        [
            "reference",
            "reported_at_local",
            "timezone",
            "department",
            "incident_type",
            "severity",
            "status",
            "ai_category",
            "ai_classification",
            "ai_risk_score",
            "threat_score",
            "resolution_outcome",
            "resolved_at_local",
            "resolution_hours",
            "report_origin_notice",
        ]
    )

    origin_notice = (
        "Demonstration report - synthetic data"
        if institution.is_demo
        else "Institution aggregate analytics export (sensitive content excluded)"
    )

    for row in rows:
        rep_local = ensure_utc(row.created_at).astimezone(w.tz).strftime("%Y-%m-%d %H:%M:%S")
        res_local = ""
        res_hours = ""
        if row.resolved_at is not None:
            r_utc = ensure_utc(row.resolved_at)
            res_local = r_utc.astimezone(w.tz).strftime("%Y-%m-%d %H:%M:%S")
            delta_h = (r_utc - ensure_utc(row.created_at)).total_seconds() / 3600.0
            if delta_h >= 0:
                res_hours = f"{delta_h:.2f}"

        writer.writerow(
            [
                sanitize_csv_cell(row.reference),
                sanitize_csv_cell(rep_local),
                sanitize_csv_cell(w.tz_name),
                sanitize_csv_cell(row.department.name if row.department else "Unassigned"),
                sanitize_csv_cell(row.type.value),
                sanitize_csv_cell(row.severity.value),
                sanitize_csv_cell(row.status.value),
                sanitize_csv_cell(row.category or "unclassified"),
                sanitize_csv_cell(row.ai_classification or "pending"),
                sanitize_csv_cell(row.ai_risk_score if row.ai_risk_score is not None else ""),
                sanitize_csv_cell(row.threat_score if row.threat_score is not None else ""),
                sanitize_csv_cell(row.resolution_outcome.value if row.resolution_outcome else ""),
                sanitize_csv_cell(res_local),
                sanitize_csv_cell(res_hours),
                sanitize_csv_cell(origin_notice),
            ]
        )

    csv_bytes = buf.getvalue().encode("utf-8")
    write_audit_log(
        db,
        institution_id=institution_id,
        actor_user_id=actor.id,
        action="analytics.report_exported",
        entity_type="analytics_report",
        entity_id=institution_id,
        metadata={
            "format": "csv",
            "date_range": w.date_range,
            "date_from": w.start_date.isoformat(),
            "date_to": w.end_date.isoformat(),
            "timezone": w.tz_name,
            "row_count": len(rows),
            "is_demo": bool(institution.is_demo),
        },
        ip_address=ip_address,
    )
    db.commit()
    filename = f"campusguard-analytics-{slug}.csv"
    return csv_bytes, "text/csv; charset=utf-8", filename
