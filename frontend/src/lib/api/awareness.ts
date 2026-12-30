import { apiFetch } from "@/lib/api";
import { cachedSessionRead, invalidateSessionCachePrefix } from "./session-cache";

export interface QuizOptionPublic {
  id: string;
  label: string;
}

export interface QuizQuestionPublic {
  id: string;
  question_type: "multiple_choice" | "scenario" | "true_false";
  topic_tag: string;
  prompt: string;
  options: QuizOptionPublic[];
}

export interface AwarenessModuleCard {
  slug: string;
  order: number;
  title: string;
  subtitle: string;
  illustration_key: string;
  topic_category: string;
  estimated_minutes: number;
  question_count: number;
  lesson_completed: boolean;
  best_score: number | null;
  latest_score: number | null;
  best_score_pct: number | null;
  attempt_count: number;
  passed: boolean;
  is_recommended: boolean;
}

export interface LearningRecommendationItem {
  module_slug: string;
  module_title: string;
  priority: "high" | "medium" | "routine";
  source:
    | "quiz_review"
    | "institutional_priority"
    | "selected_interest"
    | "curriculum_next";
  reason: string;
}

export interface AchievementItem {
  key: string;
  title: string;
  description: string;
  requirement_summary: string;
  earned: boolean;
  progress_label: string;
}

export interface AwarenessOverviewResponse {
  modules_completed: number;
  total_modules: number;
  quizzes_passed: number;
  overall_progress_pct: number;
  average_quiz_score_pct: number | null;
  continue_module_slug: string | null;
  recommended_next_slug: string | null;
  personalization_active: boolean;
  privacy_notice: string;
  selected_topics: string[];
  available_topics: { key: string; label: string }[];
  recommendations: LearningRecommendationItem[];
  achievements: AchievementItem[];
  modules: AwarenessModuleCard[];
  non_certification_notice: string;
}

export interface CampusExampleCard {
  scenario_title: string;
  sender_or_context: string;
  excerpt: string;
  red_flags: string[];
  safe_response: string;
}

export interface QuestionFeedbackItem {
  question_id: string;
  prompt: string;
  topic_tag: string;
  selected_option_id: string;
  correct_option_id: string;
  is_correct: boolean;
  explanation: string;
}

export interface LastQuizReviewSummary {
  attempt_id: string;
  score: number;
  total_questions: number;
  score_pct: number;
  passed: boolean;
  submitted_at: string;
  feedback: QuestionFeedbackItem[];
}

export interface AwarenessModuleDetailResponse {
  slug: string;
  order: number;
  title: string;
  subtitle: string;
  illustration_key: string;
  topic_category: string;
  estimated_minutes: number;
  learning_objectives: string[];
  explanation_sections: { heading: string; body: string }[];
  campus_example: CampusExampleCard;
  key_takeaways: string[];
  lesson_completed: boolean;
  lesson_completed_at: string | null;
  best_score: number | null;
  latest_score: number | null;
  attempt_count: number;
  passed: boolean;
  questions: QuizQuestionPublic[];
  last_attempt_review: LastQuizReviewSummary | null;
}

export interface LessonCompleteResponse {
  module_slug: string;
  lesson_completed: boolean;
  lesson_completed_at: string;
  newly_unlocked_achievements: string[];
  overall_progress_pct: number;
}

export interface QuizSubmitResponse {
  attempt_id: string;
  module_slug: string;
  score: number;
  total_questions: number;
  score_pct: number;
  passed: boolean;
  pass_threshold_label: string;
  duplicate_prevented: boolean;
  best_score: number;
  attempt_count: number;
  missed_topics: string[];
  newly_unlocked_achievements: string[];
  feedback: QuestionFeedbackItem[];
}

export interface AwarenessPreferencesResponse {
  personalization_active: boolean;
  selected_topics: string[];
  privacy_notice: string;
}

export interface ModuleEngagementItem {
  slug: string;
  title: string;
  lessons_completed_count: number;
  quiz_attempts_count: number;
  passed_count: number;
  average_score_pct: number | null;
  score_suppressed_reason: string | null;
}

export interface DepartmentAwarenessStat {
  department_id: string;
  department_name: string;
  eligible_learners: number | null;
  active_participants: number | null;
  participation_pct: number | null;
  average_score_pct: number | null;
  privacy_suppressed: boolean;
  privacy_note: string;
}

export interface MisunderstoodTopicItem {
  topic_tag: string;
  module_slug: string;
  module_title: string;
  miss_count: number;
}

export interface AdminAwarenessAnalyticsResponse {
  generated_at: string;
  institution_name: string;
  is_synthetic_demo_data: boolean;
  eligible_learners: number;
  active_participants: number;
  participation_pct: number;
  completion_pct: number;
  fully_completed_learners: number;
  average_quiz_score_pct: number | null;
  denominator_definitions: Record<string, string>;
  privacy_notice: string;
  module_engagement: ModuleEngagementItem[];
  misunderstood_topics: MisunderstoodTopicItem[];
  department_participation: DepartmentAwarenessStat[];
  recommended_campaigns: string[];
}

export async function getAwarenessOverview(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<AwarenessOverviewResponse> {
  return cachedSessionRead(
    "awareness:overview",
    () =>
      apiFetch<AwarenessOverviewResponse>("/api/awareness/overview", {
        signal: options.signal,
      }),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function getAwarenessModuleDetail(
  slug: string,
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<AwarenessModuleDetailResponse> {
  return cachedSessionRead(
    `awareness:detail:${slug}`,
    () =>
      apiFetch<AwarenessModuleDetailResponse>(
        `/api/awareness/modules/${encodeURIComponent(slug)}`,
        { signal: options.signal },
      ),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}

export async function completeAwarenessLesson(
  slug: string,
): Promise<LessonCompleteResponse> {
  const res = await apiFetch<LessonCompleteResponse>(
    `/api/awareness/modules/${encodeURIComponent(slug)}/complete-lesson`,
    { method: "POST" },
  );
  invalidateSessionCachePrefix("awareness:");
  return res;
}

export async function submitAwarenessQuiz(
  slug: string,
  answers: { question_id: string; selected_option_id: string }[],
  idempotencyKey?: string,
): Promise<QuizSubmitResponse> {
  const res = await apiFetch<QuizSubmitResponse>(
    `/api/awareness/modules/${encodeURIComponent(slug)}/submit-quiz`,
    {
      method: "POST",
      body: JSON.stringify({
        answers,
        idempotency_key: idempotencyKey ?? null,
      }),
    },
  );
  invalidateSessionCachePrefix("awareness:");
  return res;
}

export async function updateAwarenessPreferences(
  selectedTopics: string[],
): Promise<AwarenessPreferencesResponse> {
  const res = await apiFetch<AwarenessPreferencesResponse>(
    "/api/awareness/preferences",
    {
      method: "PUT",
      body: JSON.stringify({ selected_topics: selectedTopics }),
    },
  );
  invalidateSessionCachePrefix("awareness:");
  return res;
}

export async function getAdminAwarenessAnalytics(
  options: { bypassCache?: boolean; signal?: AbortSignal } = {},
): Promise<AdminAwarenessAnalyticsResponse> {
  return cachedSessionRead(
    "awareness:admin-analytics",
    () =>
      apiFetch<AdminAwarenessAnalyticsResponse>(
        "/api/awareness/admin/analytics",
        { signal: options.signal },
      ),
    { ttlMs: 15_000, bypassCache: options.bypassCache, signal: options.signal },
  );
}
