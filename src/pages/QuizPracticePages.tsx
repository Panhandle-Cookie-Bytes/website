import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock3, Flag, Gamepad2, Heart, Star, Trophy, Users } from "lucide-react";
import { ErrorDialog } from "../components/ErrorDialog";
import { useAuth } from "../contexts/AuthContext";
import {
  advanceQuizAttempt,
  finalizeQuizAttempt,
  getQuizAttemptProgress,
  getQuizAttemptResume,
  getQuizAttemptResults,
  getQuizAttemptSummary,
  listQuizAttempts,
  startQuizAttempt,
  submitQuizAnswer,
} from "../services/quizService";
import { createLiveGame } from "../services/liveGameService";
import { reportPublicQuiz } from "../services/moderationService";
import {
  getPublicQuizDetail,
  getPublicQuizQuestionPreview,
  ratePublicQuiz,
  setQuizFavorite,
} from "../services/quizExplorerService";
import type {
  QuizAnswerFeedback,
  QuizAttemptResultRow,
  QuizAttemptStart,
  QuizAttemptProgress,
  QuizAttemptSummary,
  QuizDetailData,
  QuizQuestionPreview,
  QuizReportReason,
} from "../types/database";
import { getErrorMessage } from "../utils/errorMessage";

export function QuizDetailPage() {
  const { quizId = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizDetailData | null>(null);
  const [preview, setPreview] = useState<QuizQuestionPreview[]>([]);
  const [attemptHistory, setAttemptHistory] = useState<Awaited<ReturnType<typeof listQuizAttempts>>>([]);
  const [personalAttemptCount, setPersonalAttemptCount] = useState(0);
  const [bestScore, setBestScore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportReason, setReportReason] = useState<QuizReportReason>("inappropriate_content");
  const [reportDetails, setReportDetails] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setQuiz(null);
    setPreview([]);
    setAttemptHistory([]);
    setPersonalAttemptCount(0);
    setBestScore(null);
    void Promise.all([
      getPublicQuizDetail(quizId),
      user ? listQuizAttempts(quizId, user.id) : Promise.resolve([]),
    ]).then(async ([quizResult, attemptsResult]) => {
      const questionPreview = quizResult.visibility === "public" && quizResult.allow_question_preview
        ? await getPublicQuizQuestionPreview(quizId)
        : [];
      if (!active) return;
      setQuiz(quizResult);
      setPreview(questionPreview);
      const completed = attemptsResult.filter(({ finished_at }) => finished_at !== null);
      setPersonalAttemptCount(completed.length);
      setAttemptHistory(completed);
      const scores = completed.flatMap(({ score }) => score === null ? [] : [score]);
      setBestScore(scores.length ? Math.max(...scores) : null);
    }).catch((loadError: unknown) => {
      if (active) setError(getErrorMessage(loadError, "Could not load this quiz."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [quizId, user]);

  async function refreshQuiz() {
    const updatedQuiz = await getPublicQuizDetail(quizId);
    setQuiz(updatedQuiz);
  }

  async function handleStart() {
    if (quiz && !quiz.allow_multiple_attempts && personalAttemptCount > 0) return;
    setActionBusy(true);
    setError(null);
    try {
      const questions = await startQuizAttempt(quizId);
      const firstQuestion = questions[0];
      if (!firstQuestion) throw new Error("No questions are available in this quiz.");
      window.sessionStorage.setItem(`quiz-attempt:${firstQuestion.attempt_id}`, JSON.stringify(questions));
      navigate(`/quizzes/${quizId}/take?attempt=${firstQuestion.attempt_id}`);
    } catch (startError) {
      setError(getErrorMessage(startError, "Could not start this quiz."));
      setActionBusy(false);
    }
  }

  async function handleStartLiveGame() {
    setActionBusy(true);
    setError(null);
    try {
      const { gameId } = await createLiveGame(quizId);
      navigate(`/games/${gameId}`);
    } catch (startError) {
      setError(getErrorMessage(startError, "Could not create a live game."));
      setActionBusy(false);
    }
  }

  async function handleFavorite() {
    if (!quiz) return;
    setActionBusy(true);
    setError(null);
    try {
      await setQuizFavorite(quizId, !quiz.is_favorited);
      await refreshQuiz();
    } catch (favoriteError) {
      setError(getErrorMessage(favoriteError, "Could not update your favorites."));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRate(rating: number) {
    setActionBusy(true);
    setError(null);
    try {
      await ratePublicQuiz(quizId, rating);
      await refreshQuiz();
    } catch (ratingError) {
      setError(getErrorMessage(ratingError, "Could not save your rating."));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReportError(null);
    setReportFeedback(null);
    setReportBusy(true);
    try {
      await reportPublicQuiz(quizId, reportReason, reportDetails);
      setReportOpen(false);
      setReportDetails("");
      setReportFeedback("Thanks. Your report was sent to the moderation team.");
    } catch (reportError) {
      setReportError(getErrorMessage(reportError, "Your report could not be submitted."));
    } finally {
      setReportBusy(false);
    }
  }

  if (loading) return <div className="page-status" role="status">Loading quiz details…</div>;
  if (!quiz) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz unavailable</span>
        <h1>We can’t open this quiz.</h1>
        <ErrorDialog message={error ?? "It may be private, a draft, or assigned to another team."} />
        <Link className="button button-primary" to="/explore">Explore public quizzes</Link>
      </section>
    );
  }

  return (
    <section className="public-profile-page quiz-detail-page">
      <Link className="back-link" to={quiz.visibility === "public" ? "/explore" : "/quizzes"}><ArrowLeft size={14} aria-hidden="true" /> Back to {quiz.visibility === "public" ? "quiz explorer" : "quiz library"}</Link>
      <article className="panel quiz-detail-card">
        <div className="quiz-card-topline">
          <span className="program-tag">{quiz.program}</span>
          <span className={`quiz-status-badge quiz-status-${quiz.status}`}>
            {quiz.visibility === "public" ? "Public" : quiz.visibility === "team" ? "Team-only" : quiz.status === "draft" ? "Draft" : "Private"}
          </span>
        </div>
        {quiz.cover_image_url && <img className="quiz-detail-cover" src={quiz.cover_image_url} alt="" />}
        <span className="quiz-card-category">{quiz.category}</span>
        <h1>{quiz.title}</h1>
        <p className="quiz-detail-description">{quiz.description || "A focused multiple-choice knowledge check."}</p>
        {quiz.tags.length > 0 && (
          <div className="quiz-tag-list" aria-label="Quiz tags">
            {quiz.tags.map((tag) => <span className="quiz-tag" key={tag}>{tag}</span>)}
          </div>
        )}
        <div className="quiz-detail-facts">
          <span>{quiz.difficulty} difficulty</span>
          {quiz.competition_season && <span>Season: {quiz.competition_season}</span>}
          <span><BookOpen size={16} aria-hidden="true" /> {quiz.question_count} questions</span>
          <span><Clock3 size={16} aria-hidden="true" /> About {quiz.estimated_minutes} min</span>
          <span>{quiz.play_count} {quiz.play_count === 1 ? "play" : "plays"}</span>
          <span><Star size={16} aria-hidden="true" /> {quiz.average_rating === null ? "Not rated" : `${quiz.average_rating} / 5`}{quiz.rating_count ? ` · ${quiz.rating_count}` : ""}</span>
          <span><Heart size={16} aria-hidden="true" /> {quiz.favorite_count} saved</span>
          {bestScore !== null && <span>Best score: {bestScore}%</span>}
          {user && personalAttemptCount > 0 && <span>Your completed attempts: {personalAttemptCount}</span>}
        </div>
        {quiz.source_references.length > 0 && (
          <section className="quiz-detail-sources" aria-label="Quiz source references">
            <h2>Sources</h2>
            <p>References are provided by the quiz creator; verify details against current official materials.</p>
            <ul>
              {quiz.source_references.map((source, index) => (
                <li key={`${source.question_position}-${index}`}>
                  <span>Question {source.question_position}</span>
                  <div>
                    <strong>{source.source_title || "Source"}</strong>
                    {(source.section_reference || source.page_reference) && (
                      <small>{[source.section_reference, source.page_reference ? `p. ${source.page_reference}` : ""].filter(Boolean).join(" · ")}</small>
                    )}
                    {source.source_url && <a href={source.source_url} target="_blank" rel="noreferrer">Open source</a>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {attemptHistory.length > 0 && (
          <section className="quiz-improvement-history" aria-label="Your recent quiz scores">
            <strong>Your recent scores</strong>
            <ol>
              {attemptHistory.slice(0, 5).map((attempt) => (
                <li key={attempt.started_at}>
                  <time dateTime={attempt.finished_at ?? attempt.started_at}>
                    {new Date(attempt.finished_at ?? attempt.started_at).toLocaleDateString()}
                  </time>
                  <span>{attempt.score === null ? "In progress" : `${attempt.score}%`}</span>
                  {attempt.score !== null && <i style={{ width: `${attempt.score}%` }} />}
                </li>
              ))}
            </ol>
          </section>
        )}
        <div className="quiz-detail-attribution">
          <span>Created by {quiz.creator_username
            ? <Link to={`/users/${quiz.creator_username}`}>{quiz.creator_display_name}</Link>
            : quiz.creator_display_name}</span>
          {quiz.associated_team && <span><Users size={14} aria-hidden="true" /> {quiz.associated_team}</span>}
          <span>Created {new Date(quiz.created_at).toLocaleDateString()}</span>
        </div>
        {error && <ErrorDialog message={error} />}
        <div className="quiz-detail-actions">
          {quiz.status === "published" && (
            user
              ? <button
                className="button button-primary"
                type="button"
                onClick={() => void handleStart()}
                disabled={actionBusy || (!quiz.allow_multiple_attempts && personalAttemptCount > 0)}
              >
                {actionBusy
                  ? "Starting quiz…"
                  : !quiz.allow_multiple_attempts && personalAttemptCount > 0
                    ? "Attempt completed"
                    : "Start practice"} <ArrowRight size={16} aria-hidden="true" />
              </button>
              : <Link className="button button-primary" to={`/sign-in?next=${encodeURIComponent(`/quizzes/${quizId}`)}`}>Sign in to practice <ArrowRight size={16} aria-hidden="true" /></Link>
          )}
          {quiz.status === "published" && !quiz.allow_multiple_attempts && personalAttemptCount > 0 && (
            <p className="notice" role="status">You have already completed this quiz. It only allows one attempt.</p>
          )}
          {quiz.status === "published" && user && (
            <button className="button button-secondary" type="button" onClick={() => void handleStartLiveGame()} disabled={actionBusy}>
              <Gamepad2 size={16} aria-hidden="true" /> Start live game
            </button>
          )}
          {quiz.status === "published" && quiz.visibility === "public" && (
            <Link className="button button-secondary" to={`/leaderboards?scope=quiz&quiz=${encodeURIComponent(quiz.quiz_id)}`}>
              <Trophy size={16} aria-hidden="true" /> Quiz leaderboard
            </Link>
          )}
          {quiz.status === "published" && user ? (
            <button className="button button-secondary" type="button" onClick={() => void handleFavorite()} disabled={actionBusy}>
              <Heart size={16} fill={quiz.is_favorited ? "currentColor" : "none"} aria-hidden="true" />
              {quiz.is_favorited ? "Saved to favorites" : "Save to favorites"}
            </button>
          ) : quiz.status === "published" ? (
            <Link className="button button-secondary" to={`/sign-in?next=${encodeURIComponent(`/quizzes/${quizId}`)}`}>Sign in to save</Link>
          ) : null}
          {quiz.visibility === "public" && quiz.status === "published" && (
            user ? (
              <fieldset className="quiz-rating-control" disabled={actionBusy}>
                <legend>{quiz.my_rating ? "Your rating" : "Rate this quiz"}</legend>
                <div role="group" aria-label="Rate quiz from 1 to 5 stars">
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button
                      className="quiz-rating-star"
                      key={rating}
                      type="button"
                      aria-label={`${rating} out of 5 stars`}
                      aria-pressed={quiz.my_rating === rating}
                      onClick={() => void handleRate(rating)}
                    ><Star size={18} fill={(quiz.my_rating ?? 0) >= rating ? "currentColor" : "none"} aria-hidden="true" /></button>
                  ))}
                </div>
              </fieldset>
            ) : <Link className="quiz-rating-signin" to={`/sign-in?next=${encodeURIComponent(`/quizzes/${quizId}`)}`}>Sign in to rate this quiz</Link>
          )}
          {quiz.is_editor && (
            <Link className="button button-secondary" to={`/quizzes/${quiz.quiz_id}/edit`}>Edit quiz</Link>
          )}
          {quiz.visibility === "public" && quiz.status === "published" && !quiz.is_creator && (
            user && !user.is_anonymous ? (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => {
                  setReportOpen((open) => !open);
                  setReportError(null);
                  setReportFeedback(null);
                }}
              >
                <Flag size={15} aria-hidden="true" /> Report quiz
              </button>
            ) : (
              <Link className="button button-secondary" to={`/sign-in?next=${encodeURIComponent(`/quizzes/${quizId}`)}`}>
                <Flag size={15} aria-hidden="true" /> Sign in to report
              </Link>
            )
          )}
        </div>
        {reportFeedback && <p className="notice notice-success" role="status">{reportFeedback}</p>}
        {reportOpen && (
          <form className="quiz-report-form" onSubmit={(event) => void handleReport(event)}>
            <div>
              <span className="eyebrow">Help keep quizzes safe and accurate</span>
              <h2>Report this quiz</h2>
              <p>Reports are private to the moderation team. Please do not include sensitive personal information.</p>
            </div>
            <label className="field">
              <span>Reason</span>
              <select value={reportReason} onChange={(event) => setReportReason(event.currentTarget.value as QuizReportReason)}>
                <option value="inappropriate_content">Inappropriate content</option>
                <option value="incorrect_answers">Incorrect answers</option>
                <option value="copyright_concern">Copyright concern</option>
                <option value="spam">Spam</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="field">
              <span>Details (optional)</span>
              <textarea
                maxLength={1200}
                rows={4}
                value={reportDetails}
                onChange={(event) => setReportDetails(event.currentTarget.value)}
                placeholder="Add the question number or details that will help moderators review this report."
              />
            </label>
            {reportError && <ErrorDialog message={reportError} />}
            <div className="quiz-detail-actions">
              <button className="button button-primary" type="submit" disabled={reportBusy}>
                <Flag size={15} aria-hidden="true" /> {reportBusy ? "Sending report…" : "Submit report"}
              </button>
              <button className="button button-secondary" type="button" disabled={reportBusy} onClick={() => setReportOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {preview.length > 0 && (
          <section className="quiz-question-preview">
            <div className="quiz-section-heading">
              <div><span className="eyebrow">Creator-enabled preview</span><h2>Preview questions</h2></div>
              <span className="team-count">{preview.length}</span>
            </div>
            {preview.map((question) => (
              <article className="quiz-preview-question" key={question.question_position}>
                <h3>{question.question_position}. {question.prompt}</h3>
                {question.image_url && <img src={question.image_url} alt="" />}
                <ul>{question.options.map((option, index) => <li key={index}>{option}</li>)}</ul>
              </article>
            ))}
            <p className="quiz-preview-note">Answer keys and explanations are hidden in the preview.</p>
          </section>
        )}
      </article>
    </section>
  );
}

export function QuizTakePage() {
  const { quizId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const attemptId = new URLSearchParams(window.location.search).get("attempt") ?? "";
  const navigate = useNavigate();
  const [questions, setQuestions] = useState<QuizAttemptStart[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<QuizAnswerFeedback | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!attemptId) {
      setError("This quiz attempt is missing. Return to the quiz and start a new attempt.");
      setLoading(false);
      return;
    }
    let active = true;
    async function loadAttempt() {
      try {
        const saved = window.sessionStorage.getItem(`quiz-attempt:${attemptId}`);
        let rows: QuizAttemptStart[];
        let progress: QuizAttemptProgress;
        if (saved) {
          try {
            rows = JSON.parse(saved) as QuizAttemptStart[];
          } catch {
            rows = [];
          }
          if (!rows.length || rows.some((row) => row.quiz_id !== quizId || row.attempt_id !== attemptId)) {
            rows = await getQuizAttemptResume(attemptId);
          }
          if (!rows.length || rows.some((row) => row.quiz_id !== quizId || row.attempt_id !== attemptId)) {
            throw new Error("This quiz attempt does not match the selected quiz. Start a new attempt.");
          }
          progress = await getQuizAttemptProgress(attemptId);
        } else {
          [rows, progress] = await Promise.all([
            getQuizAttemptResume(attemptId),
            getQuizAttemptProgress(attemptId),
          ]);
        }
        if (!active) return;
        let restoredFeedback: QuizAnswerFeedback | null = null;
        if (progress.is_answered) {
          if (progress.is_correct === null) throw new Error("The saved answer feedback could not be loaded.");
          restoredFeedback = {
            question_position: progress.question_position,
            is_correct: progress.is_correct,
            explanation: progress.explanation,
          };
        }
        setQuestions(rows);
        setCurrentIndex(progress.question_position - 1);
        setSelectedIndices(progress.selected_option_indices);
        setFeedback(restoredFeedback);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Could not load this quiz attempt.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadAttempt();
    return () => { active = false; };
  }, [attemptId, quizId, searchParams]);

  const currentQuestion = questions[currentIndex];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attemptId || !currentQuestion || !selectedIndices.length || feedback) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submitQuizAnswer(attemptId, currentQuestion.question_id, selectedIndices);
      if (result.question_position !== currentQuestion.question_position) {
        throw new Error("The saved answer does not match the current question. Reload this attempt.");
      }
      setFeedback(result);
    } catch (answerError) {
      setError(answerError instanceof Error ? answerError.message : "Could not save your answer.");
      setBusy(false);
      return;
    }
    setBusy(false);
  }

  async function handleContinue() {
    if (!attemptId || !currentQuestion || (!feedback && currentQuestion.question_type !== "slide")) return;
    setBusy(true);
    setError(null);
    if (currentIndex === questions.length - 1) {
      try {
        await finalizeQuizAttempt(attemptId);
        navigate(`/quizzes/${quizId}/results/${attemptId}`, { replace: true });
      } catch (finishError) {
        setError(finishError instanceof Error ? finishError.message : "Could not finish your attempt.");
        setBusy(false);
      }
      return;
    }
    try {
      const nextPosition = await advanceQuizAttempt(attemptId);
      setCurrentIndex(nextPosition - 1);
      setSelectedIndices([]);
      setFeedback(null);
    } catch (advanceError) {
      setError(advanceError instanceof Error ? advanceError.message : "Could not continue to the next question.");
    }
    setBusy(false);
  }

  if (loading) return <div className="page-status" role="status">Preparing your quiz…</div>;
  if (!questions.length) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz unavailable</span>
        <h1>Your attempt couldn’t be opened.</h1>
        <ErrorDialog message={error ?? "Your quiz attempt could not be opened."} />
        <Link className="button button-primary" to={`/quizzes/${quizId}`}>Return to quiz</Link>
      </section>
    );
  }

  return (
    <section className="account-page quiz-practice-page">
      <Link className="back-link" to={`/quizzes/${quizId}`}><ArrowLeft size={14} aria-hidden="true" /> Leave quiz</Link>
      <header className="page-heading">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz practice</span>
        <h1>{questions[0].quiz_title}</h1>
        <p>{questions.length} questions · One question at a time, at your own pace.</p>
      </header>
      {error && <ErrorDialog message={error} />}
      <form className="quiz-take-form" onSubmit={(event) => void handleSubmit(event)}>
        {currentQuestion && (
          <fieldset className="panel question-take-card" key={currentQuestion.question_id}>
            <legend>
              <span className="question-number">Question {currentIndex + 1} of {questions.length}</span>
              <span className="question-prompt">{currentQuestion.prompt}</span>
            </legend>
            {currentQuestion.question_type === "slide" ? (
              <p className="quiz-slide-description">{currentQuestion.options[0] ?? ""}</p>
            ) : (
              <>
                {currentQuestion.image_url && <img className="quiz-question-image" src={currentQuestion.image_url} alt="" />}
                <p className="quiz-question-help">
                  {currentQuestion.question_type === "multiple_select" ? "Select every answer that applies." : "Choose one answer."}
                </p>
                <div className="quiz-answer-options">
                  {currentQuestion.options.map((option, optionIndex) => (
                    <label
                      className={`quiz-answer-choice${selectedIndices.includes(optionIndex) ? " is-selected" : ""}`}
                      key={optionIndex}
                    >
                      <input
                        type={currentQuestion.question_type === "multiple_select" ? "checkbox" : "radio"}
                        name={currentQuestion.question_id}
                        value={optionIndex}
                        checked={selectedIndices.includes(optionIndex)}
                        disabled={Boolean(feedback) || busy}
                        onChange={(event) => setSelectedIndices((selected) => {
                          if (currentQuestion.question_type !== "multiple_select") return [optionIndex];
                          return event.target.checked
                            ? [...selected, optionIndex].sort((a, b) => a - b)
                            : selected.filter((index) => index !== optionIndex);
                        })}
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
            {feedback && (
              <div className={`quiz-answer-feedback${feedback.is_correct ? " is-correct" : " is-incorrect"}`} role="status">
                <strong>{feedback.is_correct ? "Correct!" : "Not quite."}</strong>
                {feedback.explanation && <p>{feedback.explanation}</p>}
              </div>
            )}
          </fieldset>
        )}
        <div className="quiz-submit-row">
          <span>{currentIndex + (feedback || currentQuestion?.question_type === "slide" ? 1 : 0)} of {questions.length} {currentQuestion?.question_type === "slide" ? "viewed" : "answered"}</span>
          {feedback || currentQuestion?.question_type === "slide" ? (
            <button className="button button-primary" type="button" onClick={() => void handleContinue()} disabled={busy}>
              {busy && currentIndex === questions.length - 1
                ? "Finishing…"
                : currentIndex === questions.length - 1 ? "View results" : "Continue"}
              <CheckCircle2 size={16} aria-hidden="true" />
            </button>
          ) : (
            <button className="button button-primary" type="submit" disabled={busy || !selectedIndices.length}>
              {busy ? "Submitting…" : "Submit answer"} <CheckCircle2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

export function QuizResultsPage() {
  const { quizId = "", attemptId = "" } = useParams();
  const [rows, setRows] = useState<QuizAttemptResultRow[]>([]);
  const [summary, setSummary] = useState<QuizAttemptSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      getQuizAttemptResults(attemptId),
      getQuizAttemptSummary(attemptId),
    ]).then(([result, attemptSummary]) => {
      if (!active) return;
      if (result[0]?.quiz_id !== quizId || attemptSummary.quiz_id !== quizId) {
        throw new Error("These results do not belong to this quiz.");
      }
      setRows(result);
      setSummary(attemptSummary);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your quiz results.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attemptId, quizId]);

  if (loading) return <div className="page-status" role="status">Loading your results…</div>;
  if (!rows.length || !summary) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz results</span>
        <h1>Results are unavailable.</h1>
        <ErrorDialog message={error ?? "Your quiz results could not be loaded."} />
        <Link className="button button-primary" to="/quizzes">Back to quiz library</Link>
      </section>
    );
  }

  const elapsedMinutes = Math.floor(summary.time_spent_seconds / 60);
  const elapsedSeconds = summary.time_spent_seconds % 60;
  return (
    <section className="account-page quiz-results-page">
      <Link className="back-link" to={`/quizzes/${quizId}`}><ArrowLeft size={14} aria-hidden="true" /> Return to quiz</Link>
      <header className="quiz-result-summary panel">
        <span className="eyebrow"><span className="eyebrow-mark" /> Practice complete</span>
        <h1>{summary.quiz_title}</h1>
        <div className="quiz-score-ring" aria-label={`${summary.score} percent weighted score`}>
          <strong>{summary.score}%</strong>
          <span>score</span>
        </div>
        <div className="quiz-result-stat-grid">
          <span><strong>{summary.points_earned}/{summary.points_available}</strong> points</span>
          <span><strong>{Math.round(summary.correct_count * 100 / summary.total_questions)}%</strong> correct</span>
          <span><strong>{summary.correct_count}</strong> correct answers</span>
          <span><strong>{summary.total_questions - summary.correct_count}</strong> incorrect answers</span>
          <span><strong>{elapsedMinutes}:{String(elapsedSeconds).padStart(2, "0")}</strong> time spent</span>
        </div>
        <Link className="button button-primary" to={`/quizzes/${quizId}`}>Retry quiz <ArrowRight size={15} aria-hidden="true" /></Link>
      </header>

      <div className="quiz-results-list">
        {rows.map((row) => (
          <article className={`panel quiz-result-question${row.is_correct === null ? "" : row.is_correct ? " is-correct" : " is-incorrect"}`} key={row.question_id}>
            <span className="question-number">Question {row.question_position}</span>
            <h2>{row.prompt}</h2>
            {row.image_url && <img className="quiz-question-image" src={row.image_url} alt="" />}
            <p className="quiz-selected-answer">
              Your answer: {row.selected_option_indices?.length
                ? row.selected_option_indices.map((index) => row.options[index]).join(", ")
                : row.selected_option_index === null ? "Not answered" : row.options[row.selected_option_index]}
            </p>
            {row.show_correct_answers && (
              <p className="quiz-correct-answer">
                Correct answer: {(row.correct_option_indices ?? (row.correct_option_index === null ? [] : [row.correct_option_index]))
                  .map((index) => row.options[index]).join(", ")}
              </p>
            )}
            {row.show_explanations && row.explanation && <p className="quiz-answer-explanation">{row.explanation}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
