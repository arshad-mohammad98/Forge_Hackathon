"""Module M9 Cybersecurity Awareness Centre service: lessons, server-graded quizzes,
explainable recommendations, earned achievements, and privacy-preserving admin aggregates."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta
import secrets
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    AccountStatus,
    AwarenessModuleProgress,
    AwarenessPreference,
    AwarenessQuizAttempt,
    Department,
    Incident,
    IncidentType,
    Institution,
    User,
    UserRole,
)
from app.schemas.awareness import (
    AchievementItem,
    AdminAwarenessAnalyticsResponse,
    AwarenessModuleCard,
    AwarenessModuleDetailResponse,
    AwarenessOverviewResponse,
    AwarenessPreferencesResponse,
    CampusExampleCard,
    DepartmentAwarenessStat,
    LastQuizReviewSummary,
    LearningRecommendationItem,
    LessonCompleteResponse,
    MisunderstoodTopicItem,
    ModuleEngagementItem,
    QuestionFeedbackItem,
    QuizOptionPublic,
    QuizQuestionPublic,
    QuizSubmitRequest,
    QuizSubmitResponse,
)
from app.services import analytics_service
from app.services.awareness_catalog import (
    AWARENESS_MODULES,
    MODULE_BY_SLUG,
    PASS_SCORE_RATIO,
    TOPIC_LABELS,
    AwarenessModuleSpec,
)
from app.services.common import plural_count, utc_now, write_audit_log

NON_CERTIFICATION_NOTICE = (
    "Completed modules and learning milestones track CampusGuard cybersecurity awareness "
    "engagement only and do not constitute formal professional certifications."
)


def _get_module_or_404(slug: str) -> AwarenessModuleSpec:
    spec = MODULE_BY_SLUG.get(slug.strip().lower())
    if spec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Awareness module not found.",
        )
    return spec


def _compute_achievements(
    progress_by_slug: dict[str, AwarenessModuleProgress],
) -> list[AchievementItem]:
    total_modules = len(AWARENESS_MODULES)
    completed_slugs = {
        slug for slug, p in progress_by_slug.items() if p.lesson_completed
    }
    passed_and_done_slugs = {
        slug for slug, p in progress_by_slug.items() if p.lesson_completed and p.passed
    }

    has_first = len(completed_slugs) >= 1
    has_phishing = "phishing" in passed_and_done_slugs and "social_engineering" in passed_and_done_slugs
    has_payments = "qr_safety" in passed_and_done_slugs and "upi_payments" in passed_and_done_slugs
    has_champion = len(passed_and_done_slugs) >= total_modules

    phish_done = int("phishing" in passed_and_done_slugs) + int("social_engineering" in passed_and_done_slugs)
    pay_done = int("qr_safety" in passed_and_done_slugs) + int("upi_payments" in passed_and_done_slugs)

    return [
        AchievementItem(
            key="first_lesson",
            title="First Lesson Completed",
            description="Completed your first campus cybersecurity awareness module.",
            requirement_summary="Complete at least 1 awareness lesson.",
            earned=has_first,
            progress_label=f"{min(1, len(completed_slugs))}/1 lesson",
        ),
        AchievementItem(
            key="phishing_awareness",
            title="Phishing Awareness",
            description="Mastered spotting phishing lures and social engineering pretexts.",
            requirement_summary="Complete lessons & pass quizzes for Phishing and Social Engineering.",
            earned=has_phishing,
            progress_label=f"{phish_done}/2 modules",
        ),
        AchievementItem(
            key="digital_payment_safety",
            title="Digital Payment Safety",
            description="Mastered safe QR scanning and UPI/online campus payment verification.",
            requirement_summary="Complete lessons & pass quizzes for QR Safety and UPI Payments.",
            earned=has_payments,
            progress_label=f"{pay_done}/2 modules",
        ),
        AchievementItem(
            key="campus_safety_champion",
            title="Campus Safety Champion",
            description="Completed all 8 cybersecurity lessons and passed every knowledge check.",
            requirement_summary="Complete & pass all 8 learning modules.",
            earned=has_champion,
            progress_label=f"{len(passed_and_done_slugs)}/{total_modules} modules",
        ),
    ]


def _can_use_optional_interests(user: User) -> tuple[bool, str]:
    if user.consent_withdrawn_at is not None:
        return (
            False,
            "Consent withdrawn: adaptive interest profiling is disabled; showing neutral baseline modules only.",
        )
    if user.is_minor and not user.guardian_consent_confirmed:
        return (
            False,
            "Enhanced youth privacy protection: optional interest profiling disabled; standard curriculum shown.",
        )
    if not user.optional_analytics_consent:
        return (
            True,
            "Basic quiz mistake review enabled. Opt in to Optional Analytics under Profile to tailor interest topics (never shared with external AI).",
        )
    return (
        True,
        "Recommendations reflect only your own quiz review, selected topics, and anonymous campus reporting themes — never external AI.",
    )


def _institution_top_awareness_slugs(
    db: Session,
    *,
    institution_id: str | None,
) -> list[tuple[str, str]]:
    if not institution_id:
        return []
    cutoff = utc_now() - timedelta(days=30)
    rows = db.scalars(
        select(Incident.type).where(
            Incident.institution_id == institution_id,
            Incident.created_at >= cutoff,
        )
    ).all()
    if not rows:
        return []
    counts = Counter(rows)
    mapping: dict[IncidentType, tuple[str, str]] = {
        IncidentType.PHISHING: ("phishing", "Recent campus phishing reporting activity"),
        IncidentType.SUSPICIOUS_LOGIN: ("mfa", "Recent suspicious login & MFA alerts"),
        IncidentType.MALWARE: ("wifi_device_safety", "Recent risky link or file alerts"),
        IncidentType.DATA_EXPOSURE: ("passwords", "Recent credential hygiene reports"),
        IncidentType.OTHER: ("upi_payments", "Recent payment & advance-fee reports"),
    }
    ordered: list[tuple[str, str]] = []
    for i_type, cnt in counts.most_common(3):
        if cnt > 0 and i_type in mapping:
            ordered.append(mapping[i_type])
    return ordered


def _build_personalized_recommendations(
    db: Session,
    *,
    user: User,
    progress_by_slug: dict[str, AwarenessModuleProgress],
    selected_topics: list[str],
    personalization_active: bool,
) -> list[LearningRecommendationItem]:
    recs: list[LearningRecommendationItem] = []
    used_slugs: set[str] = set()

    if personalization_active:
        # 1. Explainable recommendations from learner's own prior missed quiz topics
        for mod in AWARENESS_MODULES:
            prog = progress_by_slug.get(mod.slug)
            if prog and prog.missed_topics_json:
                missed = list(prog.missed_topics_json)
                topics_str = ", ".join(missed[:2])
                recs.append(
                    LearningRecommendationItem(
                        module_slug=mod.slug,
                        module_title=mod.title,
                        priority="high",
                        source="quiz_review",
                        reason=(
                            f"Recommended because you missed {plural_count(len(missed), 'topic')} "
                            f"({topics_str}) in your previous '{mod.title}' attempt."
                        ),
                    )
                )
                used_slugs.add(mod.slug)
                if len(recs) >= 2:
                    break

        # 2. Institutional anonymous reporting priority alignment (only if not consent-withdrawn)
        for slug, prio_label in _institution_top_awareness_slugs(
            db, institution_id=user.institution_id
        ):
            if slug in used_slugs:
                continue
            prog = progress_by_slug.get(slug)
            if prog and prog.lesson_completed and prog.passed:
                continue
            spec = MODULE_BY_SLUG[slug]
            recs.append(
                LearningRecommendationItem(
                    module_slug=slug,
                    module_title=spec.title,
                    priority="medium",
                    source="institutional_priority",
                    reason=(
                        f"Recommended because {prio_label.lower()} is an active institution-wide priority right now."
                    ),
                )
            )
            used_slugs.add(slug)
            if len(recs) >= 3:
                break

        # 3. Learner-selected optional topic interests (if opted into optional_analytics_consent)
        if user.optional_analytics_consent and selected_topics:
            for mod in AWARENESS_MODULES:
                if mod.slug in used_slugs:
                    continue
                if mod.topic_category not in selected_topics:
                    continue
                prog = progress_by_slug.get(mod.slug)
                if prog and prog.lesson_completed and prog.passed:
                    continue
                topic_name = TOPIC_LABELS.get(mod.topic_category, mod.topic_category)
                recs.append(
                    LearningRecommendationItem(
                        module_slug=mod.slug,
                        module_title=mod.title,
                        priority="medium",
                        source="selected_interest",
                        reason=f"Recommended based on your selected learning interest: {topic_name}.",
                    )
                )
                used_slugs.add(mod.slug)
                if len(recs) >= 4:
                    break

    # 4. Fill clean curriculum next step so dashboard always guides next action transparently
    for mod in AWARENESS_MODULES:
        if mod.slug in used_slugs:
            continue
        prog = progress_by_slug.get(mod.slug)
        if not prog or not (prog.lesson_completed and prog.passed):
            recs.append(
                LearningRecommendationItem(
                    module_slug=mod.slug,
                    module_title=mod.title,
                    priority="routine",
                    source="curriculum_next",
                    reason=(
                        f"Next uncompleted module (#{mod.order}) in your CampusGuard safety curriculum."
                    ),
                )
            )
            used_slugs.add(mod.slug)
            if len(recs) >= 3:
                break

    if not recs:
        recs.append(
            LearningRecommendationItem(
                module_slug="phishing",
                module_title=AWARENESS_MODULES[0].title,
                priority="routine",
                source="curriculum_next",
                reason="All modules completed! Revisit Phishing recognition anytime as a quick refresher.",
            )
        )
    return recs[:4]


def get_awareness_overview(
    db: Session,
    *,
    user: User,
) -> AwarenessOverviewResponse:
    """Return full personalized awareness progress, recommendations, achievements, and modules."""
    progress_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.user_id == user.id
            )
        ).all()
    )
    progress_by_slug = {p.module_slug: p for p in progress_rows}

    personalization_active, privacy_notice = _can_use_optional_interests(user)
    pref_row = db.get(AwarenessPreference, user.id)
    selected_topics = (
        list(pref_row.selected_topics_json)
        if (pref_row is not None and user.optional_analytics_consent and personalization_active)
        else []
    )

    recommendations = _build_personalized_recommendations(
        db,
        user=user,
        progress_by_slug=progress_by_slug,
        selected_topics=selected_topics,
        personalization_active=personalization_active,
    )
    recommended_slugs = {r.module_slug for r in recommendations}
    recommended_next_slug = recommendations[0].module_slug if recommendations else None

    completed_count = 0
    passed_count = 0
    best_pcts: list[float] = []
    continue_slug: str | None = None
    cards: list[AwarenessModuleCard] = []

    for mod in AWARENESS_MODULES:
        p = progress_by_slug.get(mod.slug)
        lesson_done = bool(p and p.lesson_completed)
        quiz_passed = bool(p and p.passed)
        if lesson_done:
            completed_count += 1
        if quiz_passed:
            passed_count += 1
        if continue_slug is None and not (lesson_done and quiz_passed):
            continue_slug = mod.slug
        best_pct = (
            round((p.best_score / p.total_questions) * 100.0, 1)
            if p and p.best_score is not None and p.total_questions > 0
            else None
        )
        if best_pct is not None:
            best_pcts.append(best_pct)

        cards.append(
            AwarenessModuleCard(
                slug=mod.slug,
                order=mod.order,
                title=mod.title,
                subtitle=mod.subtitle,
                illustration_key=mod.illustration_key,
                topic_category=mod.topic_category,
                estimated_minutes=mod.estimated_minutes,
                question_count=len(mod.questions),
                lesson_completed=lesson_done,
                best_score=p.best_score if p else None,
                latest_score=p.latest_score if p else None,
                best_score_pct=best_pct,
                attempt_count=p.attempt_count if p else 0,
                passed=quiz_passed,
                is_recommended=mod.slug in recommended_slugs,
            )
        )

    total_modules = len(AWARENESS_MODULES)
    overall_pct = round(
        ((completed_count + passed_count) / (total_modules * 2)) * 100.0, 1
    )
    avg_quiz_pct = round(sum(best_pcts) / len(best_pcts), 1) if best_pcts else None

    achievements = _compute_achievements(progress_by_slug)

    return AwarenessOverviewResponse(
        modules_completed=completed_count,
        total_modules=total_modules,
        quizzes_passed=passed_count,
        overall_progress_pct=overall_pct,
        average_quiz_score_pct=avg_quiz_pct,
        continue_module_slug=continue_slug,
        recommended_next_slug=recommended_next_slug,
        personalization_active=personalization_active,
        privacy_notice=privacy_notice,
        selected_topics=selected_topics,
        available_topics=[
            {"key": k, "label": v} for k, v in TOPIC_LABELS.items()
        ],
        recommendations=recommendations,
        achievements=achievements,
        modules=cards,
        non_certification_notice=NON_CERTIFICATION_NOTICE,
    )


def get_module_detail(
    db: Session,
    *,
    user: User,
    slug: str,
) -> AwarenessModuleDetailResponse:
    """Return lesson details, sanitized questions (ZERO keys/answers), and last submitted review."""
    spec = _get_module_or_404(slug)
    prog = db.scalar(
        select(AwarenessModuleProgress).where(
            AwarenessModuleProgress.user_id == user.id,
            AwarenessModuleProgress.module_slug == spec.slug,
        )
    )
    last_attempt = db.scalar(
        select(AwarenessQuizAttempt)
        .where(
            AwarenessQuizAttempt.user_id == user.id,
            AwarenessQuizAttempt.module_slug == spec.slug,
        )
        .order_by(AwarenessQuizAttempt.submitted_at.desc())
        .limit(1)
    )

    last_review: LastQuizReviewSummary | None = None
    if last_attempt is not None:
        q_map = {q.id: q for q in spec.questions}
        feedback_items: list[QuestionFeedbackItem] = []
        for entry in last_attempt.answers_json or []:
            qid = str(entry.get("question_id", ""))
            q_spec = q_map.get(qid)
            if not q_spec:
                continue
            sel = str(entry.get("selected_option_id", ""))
            feedback_items.append(
                QuestionFeedbackItem(
                    question_id=qid,
                    prompt=q_spec.prompt,
                    topic_tag=q_spec.topic_tag,
                    selected_option_id=sel,
                    correct_option_id=q_spec.correct_option_id,
                    is_correct=(sel == q_spec.correct_option_id),
                    explanation=q_spec.explanation,
                )
            )
        last_review = LastQuizReviewSummary(
            attempt_id=last_attempt.id,
            score=last_attempt.score,
            total_questions=last_attempt.total_questions,
            score_pct=round(last_attempt.score_pct, 1),
            passed=last_attempt.passed,
            submitted_at=last_attempt.submitted_at,
            feedback=feedback_items,
        )

    sanitized_questions = [
        QuizQuestionPublic(
            id=q.id,
            question_type=q.question_type,
            topic_tag=q.topic_tag,
            prompt=q.prompt,
            options=[QuizOptionPublic(id=opt.id, label=opt.label) for opt in q.options],
        )
        for q in spec.questions
    ]

    return AwarenessModuleDetailResponse(
        slug=spec.slug,
        order=spec.order,
        title=spec.title,
        subtitle=spec.subtitle,
        illustration_key=spec.illustration_key,
        topic_category=spec.topic_category,
        estimated_minutes=spec.estimated_minutes,
        learning_objectives=list(spec.learning_objectives),
        explanation_sections=list(spec.explanation_sections),
        campus_example=CampusExampleCard(
            scenario_title=str(spec.campus_example["scenario_title"]),
            sender_or_context=str(spec.campus_example["sender_or_context"]),
            excerpt=str(spec.campus_example["excerpt"]),
            red_flags=list(spec.campus_example["red_flags"]),  # type: ignore[arg-type]
            safe_response=str(spec.campus_example["safe_response"]),
        ),
        key_takeaways=list(spec.key_takeaways),
        lesson_completed=bool(prog and prog.lesson_completed),
        lesson_completed_at=prog.lesson_completed_at if prog else None,
        best_score=prog.best_score if prog else None,
        latest_score=prog.latest_score if prog else None,
        attempt_count=prog.attempt_count if prog else 0,
        passed=bool(prog and prog.passed),
        questions=sanitized_questions,
        last_attempt_review=last_review,
    )


def _get_or_create_progress(
    db: Session,
    *,
    user: User,
    spec: AwarenessModuleSpec,
) -> AwarenessModuleProgress:
    assert user.institution_id is not None
    prog = db.scalar(
        select(AwarenessModuleProgress).where(
            AwarenessModuleProgress.user_id == user.id,
            AwarenessModuleProgress.module_slug == spec.slug,
        )
    )
    if prog is None:
        try:
            with db.begin_nested():
                prog = AwarenessModuleProgress(
                    institution_id=user.institution_id,
                    user_id=user.id,
                    module_slug=spec.slug,
                    lesson_completed=False,
                    total_questions=len(spec.questions),
                    attempt_count=0,
                    passed=False,
                    missed_topics_json=[],
                )
                db.add(prog)
                db.flush()
        except IntegrityError:
            prog = db.scalar(
                select(AwarenessModuleProgress).where(
                    AwarenessModuleProgress.user_id == user.id,
                    AwarenessModuleProgress.module_slug == spec.slug,
                )
            )
            if prog is None:
                raise
    return prog


def _build_duplicate_quiz_response(
    db: Session,
    *,
    user: User,
    spec: AwarenessModuleSpec,
    prior: AwarenessQuizAttempt,
    q_map: dict[str, Any],
) -> QuizSubmitResponse:
    prog = _get_or_create_progress(db, user=user, spec=spec)
    feedback_prior: list[QuestionFeedbackItem] = []
    missed_prior: list[str] = []
    for entry in prior.answers_json or []:
        qid = str(entry.get("question_id", ""))
        q_spec = q_map.get(qid)
        if not q_spec:
            continue
        sel = str(entry.get("selected_option_id", ""))
        ok = sel == q_spec.correct_option_id
        if not ok:
            missed_prior.append(q_spec.topic_tag)
        feedback_prior.append(
            QuestionFeedbackItem(
                question_id=qid,
                prompt=q_spec.prompt,
                topic_tag=q_spec.topic_tag,
                selected_option_id=sel,
                correct_option_id=q_spec.correct_option_id,
                is_correct=ok,
                explanation=q_spec.explanation,
            )
        )
    return QuizSubmitResponse(
        attempt_id=prior.id,
        module_slug=spec.slug,
        score=prior.score,
        total_questions=prior.total_questions,
        score_pct=round(prior.score_pct, 1),
        passed=prior.passed,
        pass_threshold_label=f"At least {int(-(-len(spec.questions) * PASS_SCORE_RATIO // 1))} of {len(spec.questions)} correct (>= 65%)",
        duplicate_prevented=True,
        best_score=prog.best_score or prior.score,
        attempt_count=prog.attempt_count,
        missed_topics=list(dict.fromkeys(missed_prior)),
        newly_unlocked_achievements=[],
        feedback=feedback_prior,
    )


def complete_module_lesson(
    db: Session,
    *,
    user: User,
    slug: str,
    ip_address: str | None,
) -> LessonCompleteResponse:
    """Idempotently mark an awareness lesson completed and award newly unlocked achievements."""
    spec = _get_module_or_404(slug)
    now = utc_now()

    existing_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.user_id == user.id
            )
        ).all()
    )
    before_earned = {
        a.title for a in _compute_achievements({p.module_slug: p for p in existing_rows}) if a.earned
    }

    prog = _get_or_create_progress(db, user=user, spec=spec)
    was_completed = prog.lesson_completed
    if not prog.lesson_completed:
        prog.lesson_completed = True
        prog.lesson_completed_at = now
        write_audit_log(
            db,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            action="awareness.lesson_completed",
            entity_type="awareness_module",
            entity_id=spec.slug,
            metadata={"module_slug": spec.slug},
            ip_address=ip_address,
        )

    db.flush()
    all_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.user_id == user.id
            )
        ).all()
    )
    after_earned = {
        a.title for a in _compute_achievements({p.module_slug: p for p in all_rows}) if a.earned
    }
    newly_unlocked = sorted(after_earned - before_earned)

    comp_cnt = sum(1 for p in all_rows if p.lesson_completed)
    pass_cnt = sum(1 for p in all_rows if p.passed)
    overall_pct = round(((comp_cnt + pass_cnt) / (len(AWARENESS_MODULES) * 2)) * 100.0, 1)

    if not was_completed:
        db.commit()
    else:
        db.commit()

    return LessonCompleteResponse(
        module_slug=spec.slug,
        lesson_completed=True,
        lesson_completed_at=prog.lesson_completed_at or now,
        newly_unlocked_achievements=newly_unlocked,
        overall_progress_pct=overall_pct,
    )


def submit_module_quiz(
    db: Session,
    *,
    user: User,
    slug: str,
    payload: QuizSubmitRequest,
    ip_address: str | None,
) -> QuizSubmitResponse:
    """Grade module quiz server-side with idempotency protection and educational feedback."""
    spec = _get_module_or_404(slug)
    assert user.institution_id is not None

    q_map = {q.id: q for q in spec.questions}

    # Check idempotency key first so double-submits return the exact same graded attempt safely
    if payload.idempotency_key:
        prior = db.scalar(
            select(AwarenessQuizAttempt).where(
                AwarenessQuizAttempt.user_id == user.id,
                AwarenessQuizAttempt.module_slug == spec.slug,
                AwarenessQuizAttempt.submission_idempotency_key == payload.idempotency_key,
            )
        )
        if prior is not None:
            return _build_duplicate_quiz_response(
                db, user=user, spec=spec, prior=prior, q_map=q_map
            )

    submitted_by_q: dict[str, str] = {}
    for item in payload.answers:
        if item.question_id not in q_map:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unknown question_id '{item.question_id}' for module '{spec.slug}'.",
            )
        valid_opts = {o.id for o in q_map[item.question_id].options}
        if item.selected_option_id not in valid_opts:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid option '{item.selected_option_id}' for question '{item.question_id}'.",
            )
        submitted_by_q[item.question_id] = item.selected_option_id

    if len(submitted_by_q) != len(spec.questions):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"All {len(spec.questions)} questions must be answered before submitting.",
        )

    before_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.user_id == user.id
            )
        ).all()
    )
    before_earned = {
        a.title for a in _compute_achievements({p.module_slug: p for p in before_rows}) if a.earned
    }

    now = utc_now()
    score = 0
    missed_topics: list[str] = []
    answers_record: list[dict[str, Any]] = []
    feedback_list: list[QuestionFeedbackItem] = []

    for q_spec in spec.questions:
        sel = submitted_by_q[q_spec.id]
        ok = sel == q_spec.correct_option_id
        if ok:
            score += 1
        else:
            missed_topics.append(q_spec.topic_tag)
        answers_record.append(
            {
                "question_id": q_spec.id,
                "selected_option_id": sel,
                "correct_option_id": q_spec.correct_option_id,
                "is_correct": ok,
                "topic_tag": q_spec.topic_tag,
            }
        )
        feedback_list.append(
            QuestionFeedbackItem(
                question_id=q_spec.id,
                prompt=q_spec.prompt,
                topic_tag=q_spec.topic_tag,
                selected_option_id=sel,
                correct_option_id=q_spec.correct_option_id,
                is_correct=ok,
                explanation=q_spec.explanation,
            )
        )

    total_q = len(spec.questions)
    score_pct = round((score / total_q) * 100.0, 1)
    required_to_pass = int(-(-total_q * PASS_SCORE_RATIO // 1))
    passed = score >= required_to_pass
    dedup_missed = list(dict.fromkeys(missed_topics))

    attempt = AwarenessQuizAttempt(
        institution_id=user.institution_id,
        user_id=user.id,
        module_slug=spec.slug,
        submission_idempotency_key=payload.idempotency_key or secrets.token_hex(12),
        score=score,
        total_questions=total_q,
        score_pct=score_pct,
        passed=passed,
        answers_json=answers_record,
        submitted_at=now,
    )
    try:
        with db.begin_nested():
            db.add(attempt)
            db.flush()
    except IntegrityError:
        if payload.idempotency_key:
            prior = db.scalar(
                select(AwarenessQuizAttempt).where(
                    AwarenessQuizAttempt.user_id == user.id,
                    AwarenessQuizAttempt.module_slug == spec.slug,
                    AwarenessQuizAttempt.submission_idempotency_key == payload.idempotency_key,
                )
            )
            if prior is not None:
                return _build_duplicate_quiz_response(
                    db, user=user, spec=spec, prior=prior, q_map=q_map
                )
        raise

    prog = _get_or_create_progress(db, user=user, spec=spec)
    # Submitting and completing the quiz assumes module engagement; keep lesson_completed independent
    prog.latest_score = score
    prog.best_score = max(prog.best_score or 0, score)
    prog.attempt_count = (prog.attempt_count or 0) + 1
    prog.passed = bool(prog.passed or passed)
    prog.missed_topics_json = dedup_missed
    db.flush()

    all_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.user_id == user.id
            )
        ).all()
    )
    after_earned = {
        a.title for a in _compute_achievements({p.module_slug: p for p in all_rows}) if a.earned
    }
    newly_unlocked = sorted(after_earned - before_earned)

    write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="awareness.quiz_submitted",
        entity_type="awareness_module",
        entity_id=spec.slug,
        metadata={
            "module_slug": spec.slug,
            "score": score,
            "total_questions": total_q,
            "passed": passed,
        },
        ip_address=ip_address,
    )
    db.commit()

    return QuizSubmitResponse(
        attempt_id=attempt.id,
        module_slug=spec.slug,
        score=score,
        total_questions=total_q,
        score_pct=score_pct,
        passed=passed,
        pass_threshold_label=f"At least {required_to_pass} of {total_q} correct (>= 65%)",
        duplicate_prevented=False,
        best_score=prog.best_score or score,
        attempt_count=prog.attempt_count,
        missed_topics=dedup_missed,
        newly_unlocked_achievements=newly_unlocked,
        feedback=feedback_list,
    )


def update_learner_preferences(
    db: Session,
    *,
    user: User,
    selected_topics: list[str],
    ip_address: str | None,
) -> AwarenessPreferencesResponse:
    """Update learner topic interests cleanly while enforcing DPDP consent safeguards."""
    assert user.institution_id is not None
    personalization_active, privacy_notice = _can_use_optional_interests(user)

    if user.consent_withdrawn_at is not None or not user.optional_analytics_consent:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Optional topic interest tailoring requires active Optional Analytics consent in Profile privacy settings."
            ),
        )

    cleaned = [t for t in dict.fromkeys(selected_topics) if t in TOPIC_LABELS]
    pref = db.get(AwarenessPreference, user.id)
    if pref is None:
        pref = AwarenessPreference(
            user_id=user.id,
            institution_id=user.institution_id,
            selected_topics_json=cleaned,
        )
        db.add(pref)
    else:
        pref.selected_topics_json = cleaned

    write_audit_log(
        db,
        institution_id=user.institution_id,
        actor_user_id=user.id,
        action="awareness.preferences_updated",
        entity_type="user",
        entity_id=user.id,
        metadata={"topic_count": len(cleaned)},
        ip_address=ip_address,
    )
    db.commit()

    return AwarenessPreferencesResponse(
        personalization_active=personalization_active,
        selected_topics=cleaned,
        privacy_notice=privacy_notice,
    )


def get_admin_awareness_analytics(
    db: Session,
    *,
    institution_id: str,
) -> AdminAwarenessAnalyticsResponse:
    """Compute strictly privacy-preserving, aggregate-only institutional awareness analytics."""
    inst = db.get(Institution, institution_id)
    if inst is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found.")

    now_utc = utc_now()
    eligible_users = db.execute(
        select(User.id, User.department_id).where(
            User.institution_id == institution_id,
            User.status == AccountStatus.ACTIVE,
            User.erased_at.is_(None),
            User.role.in_([UserRole.STUDENT, UserRole.FACULTY]),
        )
    ).all()
    eligible_ids = {u_id for u_id, _d_id in eligible_users}
    eligible_by_user = {u_id: d_id for u_id, d_id in eligible_users}
    eligible_count = len(eligible_ids)

    prog_rows = list(
        db.scalars(
            select(AwarenessModuleProgress).where(
                AwarenessModuleProgress.institution_id == institution_id
            )
        ).all()
    )
    attempt_rows = list(
        db.scalars(
            select(AwarenessQuizAttempt).where(
                AwarenessQuizAttempt.institution_id == institution_id
            )
        ).all()
    )

    active_participant_ids: set[str] = set()
    completed_lessons_by_user: Counter[str] = Counter()
    passed_quizzes_by_user: Counter[str] = Counter()

    mod_lessons_completed: Counter[str] = Counter()
    mod_passed_count: Counter[str] = Counter()

    for p in prog_rows:
        if p.user_id not in eligible_ids:
            continue
        if p.lesson_completed or p.attempt_count > 0:
            active_participant_ids.add(p.user_id)
        if p.lesson_completed:
            completed_lessons_by_user[p.user_id] += 1
            mod_lessons_completed[p.module_slug] += 1
        if p.passed:
            passed_quizzes_by_user[p.user_id] += 1
            mod_passed_count[p.module_slug] += 1

    active_count = len(active_participant_ids)
    participation_pct = (
        round((active_count / eligible_count) * 100.0, 1)
        if eligible_count > 0
        else 0.0
    )

    total_modules = len(AWARENESS_MODULES)
    total_completed_lessons = sum(completed_lessons_by_user.values())
    completion_pct = (
        round((total_completed_lessons / (eligible_count * total_modules)) * 100.0, 1)
        if eligible_count > 0
        else 0.0
    )
    fully_completed_count = sum(
        1
        for uid in eligible_ids
        if completed_lessons_by_user.get(uid, 0) >= total_modules
        and passed_quizzes_by_user.get(uid, 0) >= total_modules
    )

    mod_scores: dict[str, list[float]] = {m.slug: [] for m in AWARENESS_MODULES}
    mod_attempt_users: dict[str, set[str]] = {m.slug: set() for m in AWARENESS_MODULES}
    mod_attempt_counts: Counter[str] = Counter()
    dept_scores: dict[str, list[float]] = {}
    dept_active_users: dict[str, set[str]] = {}
    missed_topic_counts: Counter[tuple[str, str]] = Counter()
    overall_quiz_scores: list[float] = []
    quiz_takers: set[str] = set()

    for att in attempt_rows:
        if att.user_id not in eligible_ids:
            continue
        quiz_takers.add(att.user_id)
        overall_quiz_scores.append(att.score_pct)
        if att.module_slug in mod_scores:
            mod_scores[att.module_slug].append(att.score_pct)
            mod_attempt_users[att.module_slug].add(att.user_id)
            mod_attempt_counts[att.module_slug] += 1
        d_id = eligible_by_user.get(att.user_id)
        if d_id:
            dept_scores.setdefault(d_id, []).append(att.score_pct)
            dept_active_users.setdefault(d_id, set()).add(att.user_id)
        for ans in att.answers_json or []:
            if not ans.get("is_correct"):
                t_tag = str(ans.get("topic_tag", ""))
                if t_tag:
                    missed_topic_counts[(att.module_slug, t_tag)] += 1

    for p in prog_rows:
        d_id = eligible_by_user.get(p.user_id)
        if d_id and (p.lesson_completed or p.attempt_count > 0):
            dept_active_users.setdefault(d_id, set()).add(p.user_id)

    threshold = analytics_service.PRIVACY_SMALL_GROUP_THRESHOLD
    avg_quiz_score = (
        round(sum(overall_quiz_scores) / len(overall_quiz_scores), 1)
        if len(quiz_takers) >= threshold and overall_quiz_scores
        else None
    )

    module_engagement: list[ModuleEngagementItem] = []
    for mod in AWARENESS_MODULES:
        s_list = mod_scores[mod.slug]
        u_count = len(mod_attempt_users[mod.slug])
        avg_s = round(sum(s_list) / len(s_list), 1) if u_count >= threshold and s_list else None
        sup_reason = (
            None
            if u_count >= threshold or not s_list
            else f"Score suppressed (< {threshold} quiz respondents privacy threshold)"
        )
        module_engagement.append(
            ModuleEngagementItem(
                slug=mod.slug,
                title=mod.title,
                lessons_completed_count=mod_lessons_completed.get(mod.slug, 0),
                quiz_attempts_count=mod_attempt_counts.get(mod.slug, 0),
                passed_count=mod_passed_count.get(mod.slug, 0),
                average_score_pct=avg_s,
                score_suppressed_reason=sup_reason,
            )
        )

    misunderstood_topics: list[MisunderstoodTopicItem] = []
    for (m_slug, t_tag), m_cnt in missed_topic_counts.most_common(6):
        spec = MODULE_BY_SLUG.get(m_slug)
        if not spec:
            continue
        misunderstood_topics.append(
            MisunderstoodTopicItem(
                topic_tag=t_tag,
                module_slug=m_slug,
                module_title=spec.title,
                miss_count=m_cnt,
            )
        )

    dept_rows = list(
        db.scalars(
            select(Department)
            .where(Department.institution_id == institution_id)
            .order_by(Department.name.asc())
        ).all()
    )
    eligible_per_dept: Counter[str] = Counter(
        d_id for _, d_id in eligible_users if d_id is not None
    )
    dept_stats: list[DepartmentAwarenessStat] = []
    for dept in dept_rows:
        elig = eligible_per_dept.get(dept.id, 0)
        act_set = dept_active_users.get(dept.id, set())
        act = len(act_set)
        d_scores = dept_scores.get(dept.id, [])
        if elig < threshold:
            dept_stats.append(
                DepartmentAwarenessStat(
                    department_id=dept.id,
                    department_name=dept.name,
                    eligible_learners=None,
                    active_participants=None,
                    participation_pct=None,
                    average_score_pct=None,
                    privacy_suppressed=True,
                    privacy_note=f"Suppressed (< {threshold} active learners privacy threshold).",
                )
            )
        else:
            part_pct = round((act / elig) * 100.0, 1) if elig > 0 else 0.0
            score_ok = len({a.user_id for a in attempt_rows if eligible_by_user.get(a.user_id) == dept.id}) >= threshold
            avg_d = round(sum(d_scores) / len(d_scores), 1) if (score_ok and d_scores) else None
            dept_stats.append(
                DepartmentAwarenessStat(
                    department_id=dept.id,
                    department_name=dept.name,
                    eligible_learners=elig,
                    active_participants=act,
                    participation_pct=part_pct,
                    average_score_pct=avg_d,
                    privacy_suppressed=not score_ok and bool(d_scores),
                    privacy_note=(
                        "Meets group privacy threshold."
                        if score_ok or not d_scores
                        else f"Average quiz score suppressed (< {threshold} quiz respondents)."
                    ),
                )
            )

    campaigns: list[str] = []
    if misunderstood_topics:
        top = misunderstood_topics[0]
        campaigns.append(
            f"Run a campus micro-briefing on '{top.topic_tag}' ({top.module_title}), the highest missed quiz topic ({top.miss_count} aggregate misses)."
        )
    if eligible_count > 0 and participation_pct < 60.0:
        campaigns.append(
            f"Current awareness participation is {participation_pct:.1f}% ({active_count}/{eligible_count}); feature Phishing & QR Safety in student orientation."
        )
    if not campaigns:
        campaigns.append(
            "Continue refreshing modules ahead of exam registration and stipend disbursement windows."
        )

    return AdminAwarenessAnalyticsResponse(
        generated_at=now_utc,
        institution_name=inst.name,
        is_synthetic_demo_data=bool(inst.is_demo),
        eligible_learners=eligible_count,
        active_participants=active_count,
        participation_pct=participation_pct,
        completion_pct=completion_pct,
        fully_completed_learners=fully_completed_count,
        average_quiz_score_pct=avg_quiz_score,
        denominator_definitions={
            "eligible_learners": "Active, non-erased students and faculty inside the institution.",
            "participation_pct": "Active participants (completed >= 1 lesson or attempted >= 1 quiz) divided by eligible learners.",
            "completion_pct": "Total lessons completed across all eligible learners divided by (eligible learners × 8 modules).",
            "average_quiz_score_pct": f"Mean quiz score across submitted attempts (shown only when >= {threshold} learners have attempted quizzes).",
        },
        privacy_notice=(
            f"Individual quiz responses and learner identities are never exposed. Department breakdowns and quiz averages "
            f"require at least {threshold} distinct eligible/responding learners."
        ),
        module_engagement=module_engagement,
        misunderstood_topics=misunderstood_topics,
        department_participation=dept_stats,
        recommended_campaigns=campaigns,
    )
