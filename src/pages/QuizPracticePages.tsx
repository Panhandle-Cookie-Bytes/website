import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Clock3, Gamepad2, Heart, Star, Users } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import {
  getQuizAttemptResults,
  listQuizAttempts,
  startQuizAttempt,
  submitQuizAnswer,
} from "../services/quizService";
import { createLiveGame } from "../services/liveGameService";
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
  QuizDetailData,
  QuizQuestionPreview,
} from "../types/database";

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`;
}

export function QuizDetailPage() {
  const { quizId = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizDetailData | null>(null);
  const [preview, setPreview] = useState<QuizQuestionPreview[]>([]);
  const [personalAttemptCount, setPersonalAttemptCount] = useState(0);
  const [bestScore, setBestScore] = useState<number | null>(null);
  const [recentAttempts, setRecentAttempts] = useState<Awaited<ReturnType<typeof listQuizAttempts>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setQuiz(null);
    setPreview([]);
    setPersonalAttemptCount(0);
    setBestScore(null);
    setRecentAttempts([]);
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
      setRecentAttempts(completed);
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

  if (loading) return <div className="page-status" role="status">Loading quiz details…</div>;
  if (!quiz) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz unavailable</span>
        <h1>We can’t open this quiz.</h1>
        <p role="alert">{error ?? "It may be private, a draft, or assigned to another team."}</p>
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
          <span><BookOpen size={16} aria-hidden="true" /> {quiz.question_count} questions</span>
          <span><Clock3 size={16} aria-hidden="true" /> About {quiz.estimated_minutes} min</span>
          <span>{quiz.play_count} {quiz.play_count === 1 ? "play" : "plays"}</span>
          <span><Star size={16} aria-hidden="true" /> {quiz.average_rating === null ? "Not rated" : `${quiz.average_rating} / 5`}{quiz.rating_count ? ` · ${quiz.rating_count}` : ""}</span>
          <span><Heart size={16} aria-hidden="true" /> {quiz.favorite_count} saved</span>
          {bestScore !== null && <span>Best score: {bestScore}%</span>}
          {user && personalAttemptCount > 0 && <span>Your completed attempts: {personalAttemptCount}</span>}
        </div>
        <div className="quiz-detail-attribution">
          <span>Created by {quiz.creator_username
            ? <Link to={`/users/${quiz.creator_username}`}>{quiz.creator_display_name}</Link>
            : quiz.creator_display_name}</span>
          {quiz.associated_team && <span><Users size={14} aria-hidden="true" /> {quiz.associated_team}</span>}
          <span>Created {new Date(quiz.created_at).toLocaleDateString()}</span>
        </div>
        {recentAttempts.length > 1 && (
          <section className="quiz-improvement-history" aria-label="Your recent practice results">
            <h2>Your progress over time</h2>
            <ol>
              {recentAttempts.slice(0, 5).map((attempt) => (
                <li key={attempt.id}>
                  <Link to={`/quizzes/${quizId}/results/${attempt.id}`}>
                    <span>{new Date(attempt.finished_at ?? attempt.started_at).toLocaleDateString()}</span>
                    <strong>{attempt.score === null ? "—" : `${attempt.score}%`}</strong>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
        {error && <p className="notice notice-error" role="alert">{error}</p>}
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
        </div>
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
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [feedback, setFeedback] = useState<QuizAnswerFeedback | null>(null);
  const [questionStartedAt, setQuestionStartedAt] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answerInFlight = useRef(false);

  useEffect(() => {
    if (!attemptId) {
      setError("This quiz attempt is missing. Return to the quiz and start a new attempt.");
      setLoading(false);
      return;
    }
    let active = true;
    try {
      const saved = window.sessionStorage.getItem(`quiz-attempt:${attemptId}`);
      if (!saved) throw new Error("This quiz attempt is no longer available in this browser. Start a new attempt.");
      const rows = JSON.parse(saved) as QuizAttemptStart[];
      if (!rows.length || rows.some((row) => row.quiz_id !== quizId || row.attempt_id !== attemptId)) {
        throw new Error("This quiz attempt does not match the selected quiz. Start a new attempt.");
      }
      if (active) setQuestions(rows);
      const progressJson = window.sessionStorage.getItem(`quiz-progress:${attemptId}`);
      if (progressJson) {
        const progress = JSON.parse(progressJson) as {
          currentIndex: number;
          answers: Record<string, number[]>;
          feedback: QuizAnswerFeedback | null;
          questionStartedAt?: number;
        };
        const startedAt = typeof progress.questionStartedAt === "number" && Number.isFinite(progress.questionStartedAt)
          ? progress.questionStartedAt
          : Date.now();
        setQuestionStartedAt(startedAt);
        if (progress.currentIndex >= 0 && progress.currentIndex < rows.length) {
          setCurrentIndex(progress.currentIndex);
          setAnswers(progress.answers);
          setFeedback(progress.feedback);
        }
      } else {
        setQuestionStartedAt(Date.now());
      }
    } catch (loadError) {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load this quiz attempt.");
    } finally {
      if (active) setLoading(false);
    }
    return () => { active = false; };
  }, [attemptId, quizId, searchParams]);

  const currentQuestion = questions[currentIndex];
  const selectedAnswers = currentQuestion ? answers[currentQuestion.question_id] ?? [] : [];

  async function saveAnswer(selectedOptionIndices: number[], timedOut = false) {
    if (!attemptId || !currentQuestion || feedback || answerInFlight.current) return;
    if (!timedOut && !selectedOptionIndices.length) return;
    answerInFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await submitQuizAnswer(attemptId, currentQuestion.question_id, selectedOptionIndices, timedOut);
      if (result.is_complete) {
        window.sessionStorage.removeItem(`quiz-progress:${attemptId}`);
        window.sessionStorage.removeItem(`quiz-attempt:${attemptId}`);
        navigate(`/quizzes/${quizId}/results/${attemptId}`, { replace: true });
        return;
      }
      const nextQuestionStartedAt = Date.now();
      setFeedback(result);
      setQuestionStartedAt(nextQuestionStartedAt);
      window.sessionStorage.setItem(`quiz-progress:${attemptId}`, JSON.stringify({
        currentIndex,
        answers,
        feedback: result,
        questionStartedAt: nextQuestionStartedAt,
      }));
    } catch (submitError) {
      setError(getErrorMessage(submitError, "Could not save your answer."));
    } finally {
      answerInFlight.current = false;
      setBusy(false);
    }
  }

  function handleSubmitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveAnswer(selectedAnswers);
  }

  useEffect(() => {
    if (!currentQuestion || currentQuestion.time_limit_seconds === null || feedback || questionStartedAt === null || busy) {
      setSecondsRemaining(null);
      return;
    }

    const timeLimitMilliseconds = currentQuestion.time_limit_seconds * 1000;
    const updateTimer = () => {
      const remainingMilliseconds = timeLimitMilliseconds - (Date.now() - questionStartedAt);
      setSecondsRemaining(Math.max(0, Math.ceil(remainingMilliseconds / 1000)));
      if (remainingMilliseconds <= 0) {
        window.clearInterval(timer);
        void saveAnswer([], true);
      }
    };
    const timer = window.setInterval(updateTimer, 250);
    updateTimer();
    return () => window.clearInterval(timer);
  }, [
    answers,
    attemptId,
    busy,
    currentIndex,
    currentQuestion?.question_id,
    currentQuestion?.time_limit_seconds,
    feedback,
    navigate,
    questionStartedAt,
    quizId,
    questions,
  ]);

  function handleContinue() {
    if (feedback && currentIndex < questions.length - 1) {
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      setFeedback(null);
      window.sessionStorage.setItem(`quiz-progress:${attemptId}`, JSON.stringify({
        currentIndex: nextIndex,
        answers,
        feedback: null,
        questionStartedAt,
      }));
    }
  }

  if (loading) return <div className="page-status" role="status">Preparing your quiz…</div>;
  if (!questions.length) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz unavailable</span>
        <h1>Your attempt couldn’t be opened.</h1>
        <p role="alert">{error}</p>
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
        <p>Question {currentIndex + 1} of {questions.length} · Your answer is saved securely when you submit it.</p>
      </header>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {currentQuestion && (
        <form className="quiz-take-form" onSubmit={(event) => void handleSubmitAnswer(event)}>
          <fieldset className="panel question-take-card" key={currentQuestion.question_id}>
            <legend>
              <span className="question-number">Question {currentIndex + 1} of {questions.length}</span>
              <span className="question-prompt">{currentQuestion.prompt}</span>
            </legend>
            {currentQuestion.image_url && <img className="quiz-question-image" src={currentQuestion.image_url} alt="" />}
            {currentQuestion.time_limit_seconds !== null && (
              <p className="quiz-question-time-limit" role="timer">
                Time remaining: {secondsRemaining ?? currentQuestion.time_limit_seconds} seconds
              </p>
            )}
            <div className="quiz-answer-options">
              {currentQuestion.options.map((option, optionIndex) => (
                <label
                  className={`quiz-answer-choice${selectedAnswers.includes(optionIndex) ? " is-selected" : ""}`}
                  key={optionIndex}
                >
                  <input
                    type={currentQuestion.question_type === "multiple_select" ? "checkbox" : "radio"}
                    name={currentQuestion.question_id}
                    value={optionIndex}
                    checked={selectedAnswers.includes(optionIndex)}
                    disabled={Boolean(feedback)}
                    onChange={(event) => setAnswers((existing) => {
                      const selected = existing[currentQuestion.question_id] ?? [];
                      const next = currentQuestion.question_type === "multiple_select"
                        ? event.target.checked
                          ? [...selected, optionIndex].sort((a, b) => a - b)
                          : selected.filter((index) => index !== optionIndex)
                        : [optionIndex];
                      return { ...existing, [currentQuestion.question_id]: next };
                    })}
                  />
                  <span>{option}</span>
                </label>
              ))}
            </div>
            {feedback && (
              <div className={`quiz-answer-feedback${feedback.is_correct ? " is-correct" : " is-incorrect"}`} role="status">
                <strong>{feedback.timed_out ? "Time’s up." : feedback.is_correct ? "Correct!" : "Not quite."}</strong>
                {feedback.timed_out && <p>Your answer was marked incorrect because the time limit expired.</p>}
                {feedback.explanation && <p>{feedback.explanation}</p>}
              </div>
            )}
            <div className="quiz-submit-row">
              <span>{currentQuestion.question_type === "multiple_select" ? "Select every correct answer." : "Choose one answer."}</span>
              {!feedback ? (
                <button className="button button-primary" type="submit" disabled={busy || !selectedAnswers.length}>
                  {busy ? "Saving answer…" : "Submit answer"} <CheckCircle2 size={16} aria-hidden="true" />
                </button>
              ) : (
                <button className="button button-primary" type="button" onClick={handleContinue}>
                  Continue <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}

export function QuizResultsPage() {
  const { quizId = "", attemptId = "" } = useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState<QuizAttemptResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void getQuizAttemptResults(attemptId).then((result) => {
      if (!active) return;
      if (result[0]?.quiz_id !== quizId) throw new Error("These results do not belong to this quiz.");
      setRows(result);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your quiz results.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [attemptId, quizId]);

  async function handleRetry() {
    setRetrying(true);
    setError(null);
    try {
      const questions = await startQuizAttempt(quizId);
      const nextAttemptId = questions[0]?.attempt_id;
      if (!nextAttemptId) throw new Error("A new attempt could not be started.");
      window.sessionStorage.setItem(`quiz-attempt:${nextAttemptId}`, JSON.stringify(questions));
      window.sessionStorage.removeItem(`quiz-progress:${nextAttemptId}`);
      navigate(`/quizzes/${quizId}/take?attempt=${nextAttemptId}`);
    } catch (retryError) {
      setError(getErrorMessage(retryError, "Could not start another attempt."));
      setRetrying(false);
    }
  }

  if (loading) return <div className="page-status" role="status">Loading your results…</div>;
  if (!rows.length) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz results</span>
        <h1>Results are unavailable.</h1>
        <p role="alert">{error}</p>
        <Link className="button button-primary" to="/quizzes">Back to quiz library</Link>
      </section>
    );
  }

  const summary = rows[0];
  return (
    <section className="account-page quiz-results-page">
      <Link className="back-link" to={`/quizzes/${quizId}`}><ArrowLeft size={14} aria-hidden="true" /> Back to quiz</Link>
      <header className="quiz-result-summary panel">
        <span className="eyebrow"><span className="eyebrow-mark" /> Practice complete</span>
        <h1>{summary.quiz_title}</h1>
        <div className="quiz-score-ring" aria-label={`${summary.score} percent`}>
          <strong>{summary.score}%</strong>
          <span>score</span>
        </div>
        <div className="quiz-results-stats">
          <span><strong>{summary.correct_count}</strong> correct</span>
          <span><strong>{summary.total_questions - summary.correct_count}</strong> incorrect</span>
          <span><strong>{formatDuration(summary.time_spent_seconds)}</strong> time spent</span>
        </div>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <div className="quiz-results-actions">
          {summary.allow_multiple_attempts ? (
            <button className="button button-primary" type="button" onClick={() => void handleRetry()} disabled={retrying}>
              {retrying ? "Starting…" : "Retry quiz"} <ArrowRight size={15} aria-hidden="true" />
            </button>
          ) : <span className="quiz-single-attempt-note">This quiz allows one attempt.</span>}
          <Link className="button button-secondary" to={`/quizzes/${quizId}`}>Return to quiz</Link>
        </div>
      </header>

      <div className="quiz-results-list">
        {rows.map((row) => (
          <article className={`panel quiz-result-question${row.is_correct === null ? "" : row.is_correct ? " is-correct" : " is-incorrect"}`} key={row.question_id}>
            <span className="question-number">Question {row.question_position}</span>
            <h2>{row.prompt}</h2>
            {row.image_url && <img className="quiz-question-image" src={row.image_url} alt="" />}
            {row.is_correct !== null && <p className={row.is_correct ? "quiz-correct-answer" : "quiz-answer-explanation"}>{row.is_correct ? "Your answer was correct." : "Your answer was incorrect."}</p>}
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
