"""Pydantic schemas for Module M9 Cybersecurity Awareness Centre & Admin Analytics."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class QuizOptionPublic(BaseModel):
    """Sanitized quiz answer choice sent to learners without revealing correctness."""

    id: str
    label: str


class QuizQuestionPublic(BaseModel):
    """Sanitized knowledge-check question payload (never exposes correct option or key pre-submit)."""

    id: str
    question_type: Literal["multiple_choice", "scenario", "true_false"]
    topic_tag: str
    prompt: str
    options: list[QuizOptionPublic]


class AwarenessModuleCard(BaseModel):
    """Summary card for one of the 8 interactive awareness learning modules."""

    slug: str
    order: int
    title: str
    subtitle: str
    illustration_key: str
    topic_category: str
    estimated_minutes: int
    question_count: int
    lesson_completed: bool
    best_score: int | None = None
    latest_score: int | None = None
    best_score_pct: float | None = None
    attempt_count: int
    passed: bool
    is_recommended: bool = False


class LearningRecommendationItem(BaseModel):
    """Explainable, rule-based personalized learning recommendation."""

    module_slug: str
    module_title: str
    priority: Literal["high", "medium", "routine"]
    source: Literal["quiz_review", "institutional_priority", "selected_interest", "curriculum_next"]
    reason: str


class AchievementItem(BaseModel):
    """Verifiable learning milestone achievement (strictly educational, non-certification)."""

    key: str
    title: str
    description: str
    requirement_summary: str
    earned: bool
    progress_label: str


class AwarenessOverviewResponse(BaseModel):
    """Learner awareness dashboard overview scoped to the signed-in user."""

    model_config = ConfigDict(from_attributes=True)

    modules_completed: int
    total_modules: int
    quizzes_passed: int
    overall_progress_pct: float
    average_quiz_score_pct: float | None = None
    continue_module_slug: str | None = None
    recommended_next_slug: str | None = None
    personalization_active: bool
    privacy_notice: str
    selected_topics: list[str]
    available_topics: list[dict[str, str]]
    recommendations: list[LearningRecommendationItem]
    achievements: list[AchievementItem]
    modules: list[AwarenessModuleCard]
    non_certification_notice: str


class CampusExampleCard(BaseModel):
    """Fictional campus-based educational illustration example."""

    scenario_title: str
    sender_or_context: str
    excerpt: str
    red_flags: list[str]
    safe_response: str


class QuestionFeedbackItem(BaseModel):
    """Graded feedback for one submitted quiz question."""

    question_id: str
    prompt: str
    topic_tag: str
    selected_option_id: str
    correct_option_id: str
    is_correct: bool
    explanation: str


class LastQuizReviewSummary(BaseModel):
    """Most recent submitted quiz result for mistake review inside the module view."""

    attempt_id: str
    score: int
    total_questions: int
    score_pct: float
    passed: bool
    submitted_at: datetime
    feedback: list[QuestionFeedbackItem]


class AwarenessModuleDetailResponse(BaseModel):
    """Full lesson content plus sanitized quiz questions and prior graded feedback if available."""

    slug: str
    order: int
    title: str
    subtitle: str
    illustration_key: str
    topic_category: str
    estimated_minutes: int
    learning_objectives: list[str]
    explanation_sections: list[dict[str, str]]
    campus_example: CampusExampleCard
    key_takeaways: list[str]
    lesson_completed: bool
    lesson_completed_at: datetime | None = None
    best_score: int | None = None
    latest_score: int | None = None
    attempt_count: int
    passed: bool
    questions: list[QuizQuestionPublic]
    last_attempt_review: LastQuizReviewSummary | None = None


class LessonCompleteResponse(BaseModel):
    """Response confirming lesson completion status and any newly unlocked achievements."""

    module_slug: str
    lesson_completed: bool
    lesson_completed_at: datetime
    newly_unlocked_achievements: list[str]
    overall_progress_pct: float


class QuizAnswerSubmission(BaseModel):
    """Single selected option submitted by a learner."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    question_id: str = Field(min_length=2, max_length=64)
    selected_option_id: str = Field(min_length=1, max_length=64)


class QuizSubmitRequest(BaseModel):
    """Complete module quiz submission with optional idempotency key."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    answers: list[QuizAnswerSubmission] = Field(min_length=1, max_length=20)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=64)


class QuizSubmitResponse(BaseModel):
    """Server-graded quiz outcome with per-question educational explanations."""

    attempt_id: str
    module_slug: str
    score: int
    total_questions: int
    score_pct: float
    passed: bool
    pass_threshold_label: str
    duplicate_prevented: bool
    best_score: int
    attempt_count: int
    missed_topics: list[str]
    newly_unlocked_achievements: list[str]
    feedback: list[QuestionFeedbackItem]


class AwarenessPreferencesUpdateRequest(BaseModel):
    """Optional topic interest preferences persisted only with user consent."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    selected_topics: list[str] = Field(default_factory=list, max_length=8)


class AwarenessPreferencesResponse(BaseModel):
    """Saved topic preference state."""

    personalization_active: bool
    selected_topics: list[str]
    privacy_notice: str


class ModuleEngagementItem(BaseModel):
    """Institution-level aggregate module engagement metric."""

    slug: str
    title: str
    lessons_completed_count: int
    quiz_attempts_count: int
    passed_count: int
    average_score_pct: float | None = None
    score_suppressed_reason: str | None = None


class DepartmentAwarenessStat(BaseModel):
    """Department participation & score summary respecting privacy group thresholds."""

    department_id: str
    department_name: str
    eligible_learners: int | None = None
    active_participants: int | None = None
    participation_pct: float | None = None
    average_score_pct: float | None = None
    privacy_suppressed: bool
    privacy_note: str


class MisunderstoodTopicItem(BaseModel):
    """Aggregate frequently missed awareness topic without exposing individual answers."""

    topic_tag: str
    module_slug: str
    module_title: str
    miss_count: int


class AdminAwarenessAnalyticsResponse(BaseModel):
    """Administrator-only institutional awareness aggregates with clear denominators."""

    generated_at: datetime
    institution_name: str
    is_synthetic_demo_data: bool
    eligible_learners: int
    active_participants: int
    participation_pct: float
    completion_pct: float
    fully_completed_learners: int
    average_quiz_score_pct: float | None = None
    denominator_definitions: dict[str, str]
    privacy_notice: str
    module_engagement: list[ModuleEngagementItem]
    misunderstood_topics: list[MisunderstoodTopicItem]
    department_participation: list[DepartmentAwarenessStat]
    recommended_campaigns: list[str]
