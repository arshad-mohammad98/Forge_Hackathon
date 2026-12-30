"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock3,
  Info,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import {
  BackendStartupBanner,
  useBackendReadiness,
} from "@/components/app/backend-startup-banner";
import { PageHeader } from "@/components/app/page-header";
import {
  CardGridSkeleton,
  formatPortalDateTime,
  PortalErrorState,
} from "@/components/app/portal-states";
import { RoleGuard } from "@/components/app/role-guard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type AwarenessModuleDetailResponse,
  type AwarenessOverviewResponse,
  completeAwarenessLesson,
  getAwarenessModuleDetail,
  getAwarenessOverview,
  type QuizSubmitResponse,
  submitAwarenessQuiz,
  updateAwarenessPreferences,
} from "@/lib/api/awareness";
import { formatApiError } from "@/lib/api/error-messages";
import {
  fetchWithColdStartRecovery,
  retryBackendConnection,
} from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { pluralCount, pluralWord } from "@/lib/format";
import { cn } from "cn";

import { AdminAwarenessAnalyticsPanel } from "./admin-awareness-analytics";
import { AwarenessModuleIllustration } from "./awareness-illustrations";

function questionTypeLabel(qType: string): string {
  if (qType === "true_false") return "True / false";
  if (qType === "multiple_choice") return "Multiple choice";
  if (qType === "scenario") return "Scenario";
  const formatted = qType.replaceAll("_", " ");
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function createAttemptIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 32);
  }
  return `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function AwarenessHub() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedModule = searchParams.get("module");
  const requestedTab = searchParams.get("tab");

  const { user, demoSessionEpoch } = useAuth();
  const isAdmin = user?.role === "admin";
  const wakeState = useBackendReadiness();

  const selectedSlug = requestedModule;
  const activeTab: "learn" | "analytics" =
    requestedTab === "analytics" && isAdmin && !selectedSlug ? "analytics" : "learn";
  const [overview, setOverview] = useState<AwarenessOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [moduleDetail, setModuleDetail] =
    useState<AwarenessModuleDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(Boolean(selectedSlug));
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqSeqRef = useRef(0);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [attemptKey, setAttemptKey] = useState<string>(() =>
    createAttemptIdempotencyKey(),
  );
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [completingLesson, setCompletingLesson] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizSubmitResponse | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [lessonFeedback, setLessonFeedback] = useState<string | null>(null);

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefFeedback, setPrefFeedback] = useState<string | null>(null);

  const loadOverview = useCallback(async (bypassCache = true) => {
    setLoading(true);
    try {
      const res = await fetchWithColdStartRecovery(() =>
        getAwarenessOverview({ bypassCache }),
      );
      setOverview(res);
      setError(null);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () => getAwarenessOverview({ signal: controller.signal }),
      { signal: controller.signal },
    )
      .then((res) => {
        if (!active) return;
        setOverview(res);
        setError(null);
      })
      .catch((err) => {
        if (active && !(err instanceof Error && err.name === "AbortError")) {
          setError(err);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [demoSessionEpoch]);

  const fetchAndShowModuleDetail = useCallback(
    async (slug: string, options: { bypassCache?: boolean; signal?: AbortSignal } = {}) => {
      const reqSeq = ++detailReqSeqRef.current;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const detail = await fetchWithColdStartRecovery(
          () =>
            getAwarenessModuleDetail(slug, {
              bypassCache: options.bypassCache,
              signal: options.signal,
            }),
          { signal: options.signal },
        );
        if (detailReqSeqRef.current === reqSeq && !options.signal?.aborted) {
          setModuleDetail(detail);
          setDetailError(null);
        }
      } catch (err) {
        if (
          detailReqSeqRef.current === reqSeq &&
          !options.signal?.aborted &&
          !(err instanceof Error && err.name === "AbortError")
        ) {
          setDetailError(
            formatApiError(err, "Unable to load this learning module."),
          );
        }
      } finally {
        if (detailReqSeqRef.current === reqSeq && !options.signal?.aborted) {
          setDetailLoading(false);
        }
      }
    },
    [],
  );

  const openModule = useCallback(
    async (slug: string, updateUrl = true) => {
      setDetailError(null);
      setQuizResult(null);
      setQuizError(null);
      setLessonFeedback(null);
      setSelectedAnswers({});
      setAttemptKey(createAttemptIdempotencyKey());
      if (updateUrl && slug !== selectedSlug) {
        setDetailLoading(true);
        router.replace(`/app/awareness?module=${encodeURIComponent(slug)}`, {
          scroll: false,
        });
        return;
      }
      await fetchAndShowModuleDetail(slug, { bypassCache: !updateUrl });
    },
    [fetchAndShowModuleDetail, router, selectedSlug],
  );

  useEffect(() => {
    if (!selectedSlug) {
      return undefined;
    }
    let active = true;
    const reqSeq = ++detailReqSeqRef.current;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () => getAwarenessModuleDetail(selectedSlug, { signal: controller.signal }),
      { signal: controller.signal },
    )
      .then((detail) => {
        if (!active || detailReqSeqRef.current !== reqSeq || controller.signal.aborted) {
          return;
        }
        setModuleDetail(detail);
        setDetailError(null);
        setQuizResult(null);
        setQuizError(null);
        setLessonFeedback(null);
        setSelectedAnswers({});
        setAttemptKey(createAttemptIdempotencyKey());
      })
      .catch((err) => {
        if (
          !active ||
          detailReqSeqRef.current !== reqSeq ||
          controller.signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setDetailError(formatApiError(err, "Unable to load this learning module."));
      })
      .finally(() => {
        if (active && detailReqSeqRef.current === reqSeq && !controller.signal.aborted) {
          setDetailLoading(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedSlug, demoSessionEpoch]);

  const effectiveDetailLoading =
    Boolean(selectedSlug) &&
    (detailLoading || (moduleDetail?.slug !== selectedSlug && !detailError));

  const handleCloseModule = () => {
    setModuleDetail(null);
    setDetailLoading(false);
    setDetailError(null);
    setQuizResult(null);
    setLessonFeedback(null);
    router.replace("/app/awareness", { scroll: false });
    void loadOverview(false);
  };

  const handleCompleteLesson = async () => {
    if (!moduleDetail) return;
    setCompletingLesson(true);
    setQuizError(null);
    try {
      const res = await completeAwarenessLesson(moduleDetail.slug);
      setModuleDetail((prev) =>
        prev
          ? {
              ...prev,
              lesson_completed: true,
              lesson_completed_at: res.lesson_completed_at,
            }
          : prev,
      );
      const badgeNote =
        res.newly_unlocked_achievements.length > 0
          ? ` Unlocked ${pluralWord(res.newly_unlocked_achievements.length, "milestone")}: ${res.newly_unlocked_achievements.join(", ")}.`
          : "";
      setLessonFeedback(`Lesson marked completed.${badgeNote}`);
      void loadOverview();
    } catch (err) {
      setQuizError(formatApiError(err, "Unable to save lesson completion."));
    } finally {
      setCompletingLesson(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!moduleDetail) return;
    const total = moduleDetail.questions.length;
    const answeredCount = moduleDetail.questions.filter(
      (q) => Boolean(selectedAnswers[q.id]),
    ).length;
    if (answeredCount < total) {
      setQuizError(
        `Please select an answer for all ${total} knowledge check questions (${answeredCount}/${total} answered).`,
      );
      return;
    }

    setSubmittingQuiz(true);
    setQuizError(null);
    try {
      const payloadAnswers = moduleDetail.questions.map((q) => ({
        question_id: q.id,
        selected_option_id: selectedAnswers[q.id],
      }));
      const res = await submitAwarenessQuiz(
        moduleDetail.slug,
        payloadAnswers,
        attemptKey,
      );
      setQuizResult(res);
      setModuleDetail((prev) =>
        prev
          ? {
              ...prev,
              best_score: res.best_score,
              latest_score: res.score,
              attempt_count: res.attempt_count,
              passed: prev.passed || res.passed,
            }
          : prev,
      );
      void loadOverview();
    } catch (err) {
      setQuizError(formatApiError(err, "Unable to grade your quiz submission."));
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const handleRetryQuiz = () => {
    setQuizResult(null);
    setQuizError(null);
    setSelectedAnswers({});
    setAttemptKey(createAttemptIdempotencyKey());
  };

  const handleToggleTopicPref = async (topicKey: string) => {
    if (!overview) return;
    const current = overview.selected_topics;
    const next = current.includes(topicKey)
      ? current.filter((t) => t !== topicKey)
      : [...current, topicKey];
    setSavingPrefs(true);
    setPrefFeedback(null);
    try {
      const res = await updateAwarenessPreferences(next);
      setOverview((prev) =>
        prev ? { ...prev, selected_topics: res.selected_topics } : prev,
      );
      setPrefFeedback("Updated learning preferences.");
      void loadOverview();
    } catch (err) {
      setPrefFeedback(
        formatApiError(
          err,
          "Enable Optional Analytics consent in Profile privacy settings to customize topic interests.",
        ),
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const totalQ = moduleDetail?.questions.length ?? 0;
  const answeredQ =
    moduleDetail?.questions.filter((q) => Boolean(selectedAnswers[q.id]))
      .length ?? 0;

  return (
    <RoleGuard allowedRoles={["student", "faculty", "admin"]}>
      <div className="space-y-5" data-testid="awareness-centre-root">
        <PageHeader
          title="Cybersecurity Awareness Centre"
          description="Bite-sized campus cybersecurity lessons, interactive knowledge checks, personalized review tips, and verified milestones."
          actions={
            isAdmin ? (
              <div
                role="tablist"
                aria-label="Awareness centre view"
                className="inline-flex rounded-md border border-border bg-surface p-0.5 shadow-sm"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "learn"}
                  data-testid="tab-awareness-learn"
                  onClick={() => router.replace("/app/awareness", { scroll: false })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "learn"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <BookOpen className="size-3.5" aria-hidden="true" />
                  <span>Learning Hub</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "analytics"}
                  data-testid="tab-awareness-analytics"
                  onClick={() =>
                    router.replace("/app/awareness?tab=analytics", {
                      scroll: false,
                    })
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors",
                    activeTab === "analytics"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <BarChart3 className="size-3.5" aria-hidden="true" />
                  <span>Admin Analytics</span>
                </button>
              </div>
            ) : undefined
          }
        />

        <BackendStartupBanner
          wakeState={wakeState}
          onRetry={() => void retryBackendConnection()}
        />

        {activeTab === "analytics" && isAdmin ? (
          <AdminAwarenessAnalyticsPanel />
        ) : selectedSlug ? (
          /* Interactive Lesson & Server-Graded Quiz View */
          <div className="space-y-5" data-testid="awareness-lesson-view">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCloseModule}
                data-testid="back-to-awareness-hub-btn"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                <span>All 8 modules</span>
              </Button>

              {moduleDetail && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">
                    Module {moduleDetail.order} of 8
                  </Badge>
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Clock3 className="size-3.5" aria-hidden="true" />
                    ~{moduleDetail.estimated_minutes} min read
                  </span>
                  {moduleDetail.lesson_completed && (
                    <Badge variant="teal" className="gap-1">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      <span>Lesson completed</span>
                    </Badge>
                  )}
                  {moduleDetail.passed && (
                    <Badge variant="default" className="gap-1">
                      <Award className="size-3" aria-hidden="true" />
                      <span>Quiz passed ({moduleDetail.best_score}/{moduleDetail.questions.length})</span>
                    </Badge>
                  )}
                </div>
              )}
            </div>

            {effectiveDetailLoading ? (
              <CardGridSkeleton count={3} />
            ) : detailError || !moduleDetail ? (
              <PortalErrorState
                error={new Error(detailError || "Module failed to load")}
                onRetry={() => void openModule(selectedSlug, false)}
              />
            ) : (
              <>
                {/* Lesson Header & Objectives */}
                <Card accent="blue">
                  <CardContent className="grid gap-5 pt-5 md:grid-cols-[200px_1fr]">
                    <AwarenessModuleIllustration
                      illustrationKey={moduleDetail.illustration_key}
                      className="h-auto w-full rounded-lg"
                    />
                    <div className="space-y-3">
                      <h2 className="font-serif text-2xl font-semibold text-foreground">
                        {moduleDetail.title}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {moduleDetail.subtitle}
                      </p>
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-foreground">
                          Learning objectives
                        </p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {moduleDetail.learning_objectives.map((obj) => (
                            <li key={obj} className="flex items-start gap-1.5">
                              <CheckCircle2
                                className="mt-0.5 size-3.5 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                              <span>{obj}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Concise Explanations & Fictional Campus Example */}
                <section className="grid gap-4 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-7">
                    {moduleDetail.explanation_sections.map((sec) => (
                      <Card key={sec.heading}>
                        <CardHeader className="pb-2">
                          <CardTitle className="text-base">{sec.heading}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-sm leading-relaxed text-muted-foreground">
                          {sec.body}
                        </CardContent>
                      </Card>
                    ))}

                    <Card accent="teal">
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base">Key takeaways</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2 text-xs">
                        {moduleDetail.key_takeaways.map((tk) => (
                          <p
                            key={tk}
                            className="flex items-start gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-foreground"
                          >
                            <ShieldCheck
                              className="mt-0.5 size-3.5 shrink-0 text-teal-dark"
                              aria-hidden="true"
                            />
                            <span>{tk}</span>
                          </p>
                        ))}
                      </CardContent>
                    </Card>
                  </div>

                  <div className="space-y-4 lg:col-span-5">
                    <Card
                      accent="amber"
                      className="border-amber/50 bg-surface"
                      data-testid="fictional-campus-example"
                    >
                      <CardHeader className="border-b border-border pb-3">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="amber">Fictional Campus Example</Badge>
                          <span className="text-[11px] text-muted-foreground">
                            Safe illustration only
                          </span>
                        </div>
                        <CardTitle className="mt-1.5 text-base">
                          {moduleDetail.campus_example.scenario_title}
                        </CardTitle>
                        <CardDescription className="text-xs font-mono">
                          {moduleDetail.campus_example.sender_or_context}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3 pt-3 text-xs">
                        <blockquote className="rounded-md border border-border bg-background p-3 italic text-foreground">
                          {moduleDetail.campus_example.excerpt}
                        </blockquote>
                        <div>
                          <p className="font-semibold text-foreground">Red flags to notice</p>
                          <ul className="mt-1 space-y-1 text-muted-foreground">
                            {moduleDetail.campus_example.red_flags.map((rf) => (
                              <li key={rf}>• {rf}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-md border border-teal/40 bg-teal-tint/45 p-2.5">
                          <p className="font-semibold text-teal-dark">Safe campus action</p>
                          <p className="mt-0.5 text-foreground">
                            {moduleDetail.campus_example.safe_response}
                          </p>
                        </div>
                      </CardContent>
                    </Card>

                    <Card accent="blue">
                      <CardContent className="space-y-2.5 pt-4 text-xs">
                        <p className="font-semibold text-foreground">
                          Ready for the knowledge check?
                        </p>
                        <p className="text-muted-foreground">
                          Mark this short lesson completed after reading, then complete the {totalQ}-question untimed check below.
                        </p>
                        <Button
                          type="button"
                          variant={moduleDetail.lesson_completed ? "outline" : "default"}
                          className="w-full"
                          disabled={completingLesson}
                          onClick={handleCompleteLesson}
                          data-testid="complete-lesson-btn"
                        >
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          <span>
                            {moduleDetail.lesson_completed
                              ? "Lesson completed"
                              : completingLesson
                                ? "Saving progress..."
                                : "Mark lesson as completed"}
                          </span>
                        </Button>
                        {lessonFeedback && (
                          <p
                            className="rounded border border-teal/50 bg-teal-tint/45 px-2.5 py-2 font-medium text-teal-dark"
                            data-testid="lesson-complete-banner"
                          >
                            {lessonFeedback}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </section>

                {/* Interactive Server-Graded Knowledge Check Quiz */}
                <Card accent="blue" data-testid="awareness-quiz-card">
                  <CardHeader className="border-b border-border pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle>Interactive knowledge check ({totalQ} questions)</CardTitle>
                        <CardDescription className="text-xs">
                          Untimed, keyboard-accessible quiz. Graded securely on the server with step-by-step explanations.
                        </CardDescription>
                      </div>
                      <Badge variant="outline">No countdown timer</Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-4">
                    {quizResult ? (
                      /* Graded Results & Mistake Review */
                      <div className="space-y-4" data-testid="awareness-quiz-results">
                        <div
                          className={cn(
                            "rounded-lg border p-4",
                            quizResult.passed
                              ? "border-teal/50 bg-teal-tint/40"
                              : "border-amber/60 bg-amber-tint/40",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {quizResult.passed ? (
                                <CheckCircle2 className="size-5 text-teal-dark" aria-hidden="true" />
                              ) : (
                                <AlertTriangle className="size-5 text-amber-dark" aria-hidden="true" />
                              )}
                              <h3 className="font-serif text-xl font-semibold text-foreground">
                                Score: {quizResult.score} / {quizResult.total_questions} ({quizResult.score_pct}%)
                              </h3>
                            </div>
                            <Badge variant={quizResult.passed ? "teal" : "amber"}>
                              {quizResult.passed ? "Passed module" : "Review recommended"}
                            </Badge>
                          </div>
                          <p className="mt-1.5 text-xs text-foreground">
                            {quizResult.pass_threshold_label}. Best recorded score:{" "}
                            <strong>
                              {quizResult.best_score}/{quizResult.total_questions}
                            </strong>{" "}
                            (attempt #{quizResult.attempt_count}).
                          </p>
                          {quizResult.newly_unlocked_achievements.length > 0 && (
                            <p className="mt-2 text-xs font-semibold text-primary-dark">
                              Achievement unlocked:{" "}
                              {quizResult.newly_unlocked_achievements.join(", ")}
                            </p>
                          )}
                        </div>

                        <div className="space-y-3">
                          <h4 className="text-sm font-semibold text-foreground">
                            Review answers &amp; explanations
                          </h4>
                          {quizResult.feedback.map((item, idx) => (
                            <div
                              key={item.question_id}
                              className={cn(
                                "rounded-lg border p-3.5 text-xs",
                                item.is_correct
                                  ? "border-teal/40 bg-surface"
                                  : "border-amber/60 bg-amber-tint/20",
                              )}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-foreground">
                                  Q{idx + 1}. {item.prompt}
                                </span>
                                <Badge
                                  variant={item.is_correct ? "teal" : "amber"}
                                  className="gap-1 shrink-0"
                                >
                                  {item.is_correct ? (
                                    <>
                                      <CheckCircle2 className="size-3" aria-hidden="true" />
                                      <span>Correct</span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="size-3" aria-hidden="true" />
                                      <span>Incorrect · {item.topic_tag}</span>
                                    </>
                                  )}
                                </Badge>
                              </div>
                              <p className="mt-2 leading-relaxed text-muted-foreground">
                                <strong className="text-foreground">Explanation: </strong>
                                {item.explanation}
                              </p>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="button"
                            onClick={handleRetryQuiz}
                            data-testid="retry-quiz-btn"
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            <span>Retry knowledge check</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={handleCloseModule}
                          >
                            Back to Awareness Hub
                          </Button>
                        </div>
                      </div>
                    ) : (
                      /* Interactive Accessible Questions */
                      <div className="space-y-5" data-testid="awareness-quiz-questions">
                        {moduleDetail.last_attempt_review && (
                          <div className="rounded-md border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground">
                            Previous attempt ({formatPortalDateTime(moduleDetail.last_attempt_review.submitted_at)}):{" "}
                            <strong className="text-foreground">
                              {moduleDetail.last_attempt_review.score}/{moduleDetail.last_attempt_review.total_questions} ({moduleDetail.last_attempt_review.score_pct}%)
                            </strong>
                            .
                          </div>
                        )}

                        {moduleDetail.questions.map((q, idx) => (
                          <fieldset
                            key={q.id}
                            className="space-y-2.5 rounded-lg border border-border bg-background/45 p-4"
                          >
                            <legend className="px-1 text-sm font-semibold text-foreground">
                              Q{idx + 1}. {q.prompt}
                            </legend>
                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <Badge variant="outline">
                                {questionTypeLabel(q.question_type)}
                              </Badge>
                              <span>Topic: {q.topic_tag}</span>
                            </div>
                            <div className="grid gap-2 pt-1">
                              {q.options.map((opt) => {
                                const chosen = selectedAnswers[q.id] === opt.id;
                                return (
                                  <label
                                    key={opt.id}
                                    data-testid={`quiz-opt-${q.id}-${opt.id}`}
                                    className={cn(
                                      "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-xs transition-colors focus-within:ring-2 focus-within:ring-ring",
                                      chosen
                                        ? "border-primary bg-primary-tint/55 font-medium text-foreground"
                                        : "border-border bg-surface text-foreground hover:border-primary/50",
                                    )}
                                  >
                                    <input
                                      type="radio"
                                      name={`quiz-${q.id}`}
                                      value={opt.id}
                                      checked={chosen}
                                      onChange={() => {
                                        setSelectedAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: opt.id,
                                        }));
                                        if (quizError) setQuizError(null);
                                      }}
                                      className="mt-0.5 accent-primary"
                                    />
                                    <span className="leading-relaxed">{opt.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        ))}

                        {quizError && (
                          <div className="rounded-md border border-danger/40 bg-danger-subtle px-3.5 py-2.5 text-xs text-danger">
                            {quizError}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {answeredQ} of {totalQ} answered
                          </span>
                          <Button
                            type="button"
                            onClick={handleSubmitQuiz}
                            disabled={submittingQuiz}
                            data-testid="submit-quiz-btn"
                          >
                            {submittingQuiz ? "Grading..." : "Submit answers"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        ) : loading ? (
          <CardGridSkeleton count={4} />
        ) : error || !overview ? (
          <PortalErrorState error={error} onRetry={() => void loadOverview()} />
        ) : (
          /* Main Learner Awareness Dashboard */
          <div className="space-y-5" data-testid="awareness-dashboard-view">
            {/* Progress & Continue Learning Hero Summary */}
            <section className="grid gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
              <Card accent="blue" className="border-t-[3px] border-t-primary">
                <CardHeader className="pb-1.5">
                  <CardDescription className="text-xs">Modules completed</CardDescription>
                  <CardTitle className="font-serif text-3xl font-normal tabular-nums text-primary-dark">
                    {overview.modules_completed} / {overview.total_modules}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs tabular-nums text-muted-foreground">
                  {pluralCount(overview.quizzes_passed, "knowledge check")} passed
                </CardContent>
              </Card>

              <Card accent="teal" className="border-t-[3px] border-t-teal">
                <CardHeader className="pb-1.5">
                  <CardDescription className="text-xs">Overall mastery progress</CardDescription>
                  <CardTitle className="font-serif text-3xl font-normal tabular-nums text-teal-dark">
                    {overview.overall_progress_pct}%
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div
                    role="progressbar"
                    aria-valuenow={Math.round(overview.overall_progress_pct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Overall awareness curriculum progress"
                    className="h-2 w-full overflow-hidden rounded-full bg-background"
                  >
                    <div
                      className="h-full rounded-full bg-teal transition-all duration-300"
                      style={{ width: `${overview.overall_progress_pct}%` }}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card accent="blue" className="border-t-[3px] border-t-primary">
                <CardHeader className="pb-1.5">
                  <CardDescription className="text-xs">Knowledge check average</CardDescription>
                  <CardTitle className="font-serif text-3xl font-normal tabular-nums text-foreground">
                    {overview.average_quiz_score_pct !== null
                      ? `${overview.average_quiz_score_pct}%`
                      : "No attempts"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Best attempt per attempted module
                </CardContent>
              </Card>

              <Card accent="amber" className="border-t-[3px] border-t-amber">
                <CardHeader className="pb-1.5">
                  <CardDescription className="text-xs">Continue learning</CardDescription>
                  <CardTitle className="text-base font-semibold text-foreground">
                    {overview.modules.find(
                      (m) =>
                        m.slug ===
                        (overview.recommended_next_slug ??
                          overview.continue_module_slug),
                    )?.title ?? "All modules completed"}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {(overview.recommended_next_slug ?? overview.continue_module_slug) && (
                    <Button
                      type="button"
                      size="xs"
                      onClick={() =>
                        void openModule(
                          overview.recommended_next_slug ??
                            overview.continue_module_slug ??
                            "phishing",
                        )
                      }
                      data-testid="continue-learning-btn"
                    >
                      <span>Continue lesson</span>
                      <ArrowRight className="size-3" aria-hidden="true" />
                    </Button>
                  )}
                </CardContent>
              </Card>
            </section>

            {/* Personalized Recommendations & Topic Interests */}
            <section className="grid gap-4 lg:grid-cols-12">
              <Card accent="blue" className="lg:col-span-7" data-testid="personalized-recommendations-card">
                <CardHeader className="border-b border-border pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-primary" aria-hidden="true" />
                      <CardTitle className="text-base">Recommended next lessons</CardTitle>
                    </div>
                    <Badge variant="outline">Tailored locally</Badge>
                  </div>
                  <CardDescription className="text-xs">
                    {overview.privacy_notice}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5 pt-3.5 text-xs">
                  {overview.recommendations.map((rec) => (
                    <div
                      key={rec.module_slug}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-background/60 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {rec.module_title}
                          </span>
                          <Badge
                            className="capitalize"
                            variant={
                              rec.priority === "high"
                                ? "amber"
                                : rec.priority === "medium"
                                  ? "default"
                                  : "teal"
                            }
                          >
                            {rec.priority}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground">{rec.reason}</p>
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="shrink-0"
                        onClick={() => void openModule(rec.module_slug)}
                      >
                        <span>Start</span>
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card accent="teal" className="lg:col-span-5">
                <CardHeader className="border-b border-border pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">Your learning interests</CardTitle>
                    {!overview.personalization_active && (
                      <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                  </div>
                  <CardDescription className="text-xs">
                    Optional topic preferences (manage consent anytime in Profile)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5 pt-3.5 text-xs">
                  <div className="grid gap-2">
                    {overview.available_topics.map((topic) => {
                      const active = overview.selected_topics.includes(topic.key);
                      return (
                        <button
                          key={topic.key}
                          type="button"
                          disabled={savingPrefs || !overview.personalization_active}
                          onClick={() => void handleToggleTopicPref(topic.key)}
                          className={cn(
                            "flex items-center justify-between rounded-md border px-3 py-2 text-left transition-colors",
                            active
                              ? "border-primary bg-primary-tint/55 font-medium text-primary-dark"
                              : "border-border bg-surface text-foreground hover:bg-background",
                            !overview.personalization_active && "opacity-60 cursor-not-allowed",
                          )}
                        >
                          <span>{topic.label}</span>
                          {active && <CheckCircle2 className="size-3.5 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                  {prefFeedback && (
                    <p className="text-[11px] text-primary-dark">{prefFeedback}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    <Info className="mr-1 inline size-3 text-primary" aria-hidden="true" />
                    Learning records never leave CampusGuard and integrate with DPDP export/erasure under{" "}
                    <Link href="/app/profile" className="text-primary hover:underline">
                      Profile
                    </Link>
                    .
                  </p>
                </CardContent>
              </Card>
            </section>

            {/* 8 Learning Modules Catalog */}
            <section className="space-y-3" data-testid="awareness-modules-grid">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  Interactive security modules (8 lessons)
                </h2>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => void loadOverview()}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Sync progress</span>
                </Button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {overview.modules.map((mod) => (
                  <Card
                    key={mod.slug}
                    accent={mod.passed ? "teal" : mod.is_recommended ? "amber" : "blue"}
                    className="flex flex-col justify-between transition-shadow hover:shadow-md"
                    data-testid={`module-card-${mod.slug}`}
                  >
                    <CardContent className="space-y-3 pt-4">
                      <AwarenessModuleIllustration
                        illustrationKey={mod.illustration_key}
                        className="h-auto w-full rounded-md"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        <span className="font-medium text-muted-foreground">
                          Lesson {mod.order} · ~{mod.estimated_minutes} min
                        </span>
                        {mod.passed ? (
                          <Badge variant="teal" className="gap-1">
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            <span>Passed</span>
                          </Badge>
                        ) : mod.lesson_completed ? (
                          <Badge variant="default">Lesson read</Badge>
                        ) : mod.is_recommended ? (
                          <Badge variant="amber">Recommended</Badge>
                        ) : (
                          <Badge variant="outline">{mod.question_count} checks</Badge>
                        )}
                      </div>

                      <div>
                        <h3 className="font-serif text-base font-semibold text-foreground">
                          {mod.title}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {mod.subtitle}
                        </p>
                      </div>
                    </CardContent>

                    <div className="border-t border-border px-5 py-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {mod.best_score !== null
                            ? `Best: ${mod.best_score}/${mod.question_count} (${mod.best_score_pct}%)`
                            : "Not attempted yet"}
                        </span>
                        <span>
                          {mod.attempt_count === 1 ? "1 attempt" : `${mod.attempt_count} attempts`}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={mod.passed ? "outline" : "default"}
                        className="w-full"
                        onClick={() => void openModule(mod.slug)}
                        data-testid={`open-module-${mod.slug}`}
                      >
                        <span>{mod.passed ? "Review & retry" : "Open module"}</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>

            {/* Earned Achievements (Strictly Educational Milestones) */}
            <Card accent="blue" data-testid="awareness-achievements-card">
              <CardHeader className="border-b border-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Award className="size-4 text-primary" aria-hidden="true" />
                    <CardTitle className="text-base">Verified learning achievements</CardTitle>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {overview.non_certification_notice}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 xl:grid-cols-4">
                {overview.achievements.map((ach) => (
                  <div
                    key={ach.key}
                    className={cn(
                      "rounded-lg border p-3.5 text-xs",
                      ach.earned
                        ? "border-teal/50 bg-teal-tint/35"
                        : "border-border bg-background/50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{ach.title}</span>
                      <Badge variant={ach.earned ? "teal" : "outline"}>
                        {ach.earned ? "Earned" : ach.progress_label}
                      </Badge>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-muted-foreground">
                      {ach.description}
                    </p>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Requirement: {ach.requirement_summary}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
