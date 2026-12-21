"""Service layer for standalone content/URL threat scans, history, and model metadata."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.explainer import explain
from app.core.config import settings
from app.core.privacy import can_send_content_to_external_ai, redact_pii
from app.ml.features import FEATURE_NAMES
from app.models import ScanInputType, ScanResult, User
from app.schemas.scan import (
    ModelInfoResponse,
    PaginatedScanHistoryResponse,
    ScanHistoryItem,
    ScanRequest,
    ScanResultResponse,
)
from app.services.analysis_service import (
    AnalysisResult,
    AnalysisSignal,
    _load_joblib_bundle,
    analyze_content,
    analyze_url,
    extract_single_pure_url,
    get_models_dir,
)
from app.services.common import write_audit_log

MAX_PREVIEW_CHARS = 200


def _build_storage_text(*, content: str | None, url: str | None) -> str:
    if content and url:
        return f"URL: {url}\n{content}"
    if url:
        return url
    return content or ""


def run_user_scan(
    db: Session,
    *,
    user: User,
    payload: ScanRequest,
    ip_address: str | None,
    models_dir: Path | None = None,
) -> ScanResultResponse:
    """Analyze URL/message input, store truncated preview + hash, audit, and explain."""
    if payload.content is not None and payload.url is not None:
        input_type = ScanInputType.COMBINED
        analysis: AnalysisResult = analyze_content(
            payload.content,
            payload.url,
            models_dir=models_dir,
        )
    elif payload.url is not None:
        input_type = ScanInputType.URL
        analysis = analyze_url(payload.url, models_dir=models_dir)
    else:
        pure_url = extract_single_pure_url(payload.content, payload.url)
        if pure_url is not None:
            input_type = ScanInputType.URL
            analysis = analyze_url(pure_url, models_dir=models_dir)
        else:
            input_type = ScanInputType.MESSAGE
            # Extract inline URLs cleanly and combine with message text.
            analysis = analyze_content(payload.content or "", "", models_dir=models_dir)

    raw_text = _build_storage_text(content=payload.content, url=payload.url)
    preview = redact_pii(raw_text).redacted_text[:MAX_PREVIEW_CHARS]
    digest = hashlib.sha256(raw_text.encode("utf-8")).hexdigest()
    allow_llm = can_send_content_to_external_ai(
        is_minor=user.is_minor,
        ai_redacted_llm_consent=user.ai_redacted_llm_consent,
        consent_withdrawn_at=user.consent_withdrawn_at,
        erased_at=user.erased_at,
        is_demo=user.is_demo,
        is_evaluation=user.is_evaluation,
        demo_allow_external_llm=settings.DEMO_ALLOW_EXTERNAL_LLM,
        evaluation_allow_external_llm=settings.EVALUATION_ALLOW_EXTERNAL_LLM,
    )
    explanation = explain(analysis, raw_text, allow_llm=allow_llm)
    serialized_signals = [sig.model_dump() for sig in analysis.signals]

    record = ScanResult(
        institution_id=user.institution_id,
        user_id=user.id,
        input_type=input_type,
        input_preview=preview,
        input_sha256=digest,
        category=analysis.category,
        risk_score=analysis.risk_score,
        threat_score=analysis.threat_score,
        classification=analysis.classification,
        signals=serialized_signals,
        explanation=explanation,
        model_version=analysis.model_version,
    )
    db.add(record)
    db.flush()

    # Record audit entry with identifiers and scores only; never store user-submitted text.
    write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="scan.executed",
        entity_type="scan_result",
        entity_id=record.id,
        metadata={
            "input_type": input_type.value,
            "category": analysis.category,
            "classification": analysis.classification,
            "risk_score": analysis.risk_score,
            "threat_score": analysis.threat_score,
            "model_version": analysis.model_version,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(record)

    return ScanResultResponse(
        id=record.id,
        input_type=input_type,
        input_preview=record.input_preview,
        input_sha256=record.input_sha256,
        category=analysis.category,
        risk_score=analysis.risk_score,
        threat_score=analysis.threat_score,
        classification=analysis.classification,
        signals=analysis.signals,
        recommendations=analysis.recommendations,
        explanation=explanation,
        model_version=analysis.model_version,
        threat_model_version=analysis.threat_model_version,
        disclaimer=analysis.disclaimer,
        truncated=analysis.truncated,
        warnings=analysis.warnings,
        created_at=record.created_at,
    )


def list_user_scan_history(
    db: Session,
    *,
    user: User,
    limit: int,
    offset: int,
) -> PaginatedScanHistoryResponse:
    """List paginated scan results scoped strictly to the authenticated user."""
    filters = [ScanResult.user_id == user.id]
    if user.institution_id is not None:
        filters.append(ScanResult.institution_id == user.institution_id)

    total = db.scalar(select(func.count(ScanResult.id)).where(*filters)) or 0
    rows = list(
        db.scalars(
            select(ScanResult)
            .where(*filters)
            .order_by(ScanResult.created_at.desc())
            .limit(limit)
            .offset(offset)
        ).all()
    )

    items = [
        ScanHistoryItem(
            id=row.id,
            input_type=row.input_type,
            input_preview=row.input_preview,
            input_sha256=row.input_sha256,
            category=row.category,
            risk_score=row.risk_score,
            threat_score=row.threat_score,
            classification=row.classification,
            signals=[AnalysisSignal.model_validate(s) for s in (row.signals or [])],
            explanation=row.explanation,
            model_version=row.model_version,
            created_at=row.created_at,
        )
        for row in rows
    ]
    return PaginatedScanHistoryResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )


def get_model_info(models_dir: Path | None = None) -> ModelInfoResponse:
    """Load ML metrics, loaded artifact status, feature set, and degraded mode flags."""
    base_dir = models_dir or get_models_dir()
    metrics_path = base_dir / "metrics.json"
    metrics: dict[str, Any] = {}
    if metrics_path.is_file():
        metrics = json.loads(metrics_path.read_text(encoding="utf-8"))

    url_bundle = _load_joblib_bundle(str(base_dir / "url_model.joblib"))
    msg_bundle = _load_joblib_bundle(str(base_dir / "message_model.joblib"))

    models_loaded = {
        "url_classifier": url_bundle is not None,
        "message_classifier": msg_bundle is not None,
    }

    versions: list[str] = []
    if msg_bundle is not None:
        versions.append(str(msg_bundle.get("model_version", "msg-tfidf-logreg-v2")))
    if url_bundle is not None:
        versions.append(str(url_bundle.get("model_version", "url-rf-set-e-v3")))
    model_version = "+".join(versions) if versions else "rules-only"

    missing_files: list[str] = []
    if url_bundle is None:
        missing_files.append("url_model.joblib")
    if msg_bundle is None:
        missing_files.append("message_model.joblib")

    degraded_mode = len(missing_files) > 0
    degraded_reason: str | None = None
    if len(missing_files) == 2:
        degraded_reason = (
            "Trained ML model artifacts (url_model.joblib, message_model.joblib) are unavailable; "
            "scans use deterministic rules-only fallback scoring without ML probabilities."
        )
    elif len(missing_files) == 1:
        degraded_reason = (
            f"ML artifact {missing_files[0]} is unavailable; affected scans fall back "
            "to deterministic rules only."
        )

    if len(missing_files) == 2:
        data_source = "rules-only"
    elif len(missing_files) == 1:
        data_source = "partial"
    else:
        data_source = str(metrics.get("data_source", "unknown"))

    urls_meta = metrics.get("urls", {}) if isinstance(metrics.get("urls"), dict) else {}
    dataset_names = metrics.get("dataset_names", {})
    if not isinstance(dataset_names, dict):
        dataset_names = {}

    return ModelInfoResponse(
        model_version=model_version,
        threat_model_version=str(metrics.get("threat_model_version", "rules-only")),
        data_source=data_source,
        models_loaded=models_loaded,
        degraded_mode=degraded_mode,
        degraded_reason=degraded_reason,
        dataset_names={str(k): str(v) for k, v in dataset_names.items()},
        trained_at=str(metrics["trained_at"]) if metrics.get("trained_at") else None,
        feature_set=str(urls_meta["feature_set"]) if urls_meta.get("feature_set") else None,
        feature_names=[
            str(f) for f in urls_meta.get("feature_names", list(FEATURE_NAMES))
        ],
        removed_features=[str(f) for f in urls_meta.get("removed_features", [])],
        removal_reason=(
            str(urls_meta["removal_reason"]) if urls_meta.get("removal_reason") else None
        ),
        metrics=metrics,
    )
