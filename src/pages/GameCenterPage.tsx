import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Gamepad2, Radio, Timer, UsersRound } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { createLiveGame } from "../services/liveGameService";
import { listAccessibleQuizzes, type QuizListItem } from "../services/quizService";
import { canCreateQuizzes } from "../services/teamService";

export function GameCenterPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState("");
  const [timerSeconds, setTimerSeconds] = useState(20);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [speedBonusEnabled, setSpeedBonusEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [permissionLoading, setPermissionLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    if (user.is_anonymous) {
      setLoading(false);
      setPermissionLoading(false);
      return;
    }
    let active = true;
    setCanCreate(false);
    setPermissionLoading(true);
    setPermissionError(null);
    void listAccessibleQuizzes(user.id).then((items) => {
      if (active) {
        const published = items.filter(({ quiz }) => quiz.status === "published");
        setQuizzes(published);
        setSelectedQuizId(published[0]?.quiz.id ?? "");
      }
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your quizzes.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    void canCreateQuizzes().then((allowed) => {
      if (active) setCanCreate(allowed);
    }).catch((permissionLoadError: unknown) => {
      if (active) setPermissionError(permissionLoadError instanceof Error
        ? permissionLoadError.message
        : "Could not check quiz-creation permission.");
    }).finally(() => {
      if (active) setPermissionLoading(false);
    });
    return () => { active = false; };
  }, [user]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedQuizId) return;
    setBusy(true);
    setError(null);
    try {
      const { gameId } = await createLiveGame(selectedQuizId, {
        timerSeconds,
        autoAdvance,
        speedBonusEnabled,
      });
      navigate(`/games/${gameId}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create the game room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-page game-center-page">
      <header className="page-heading">
        <span className="eyebrow"><span className="eyebrow-mark" /> Live competition</span>
        <h1>Live quiz games</h1>
        <p>Host a published quiz for your team or open the guest join page to enter a room code.</p>
      </header>

      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {permissionError && <p className="notice notice-error" role="alert">Quiz-creation access couldn’t be checked: {permissionError}</p>}

      <div className="game-center-grid">
        {user?.is_anonymous ? (
          <div className="account-panel panel game-center-card">
            <div className="game-card-icon"><Radio size={21} aria-hidden="true" /></div>
            <h2>Guest player</h2>
            <p>Guest sessions can join and play games, but only registered accounts can host a room.</p>
            <Link className="button button-secondary game-form-button" to="/games/join">
              Join a game <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <form className="account-panel panel game-center-card" onSubmit={(event) => void handleCreate(event)}>
            <div className="game-card-icon"><Radio size={21} aria-hidden="true" /></div>
            <h2>Host a game</h2>
            <p>Choose a published quiz you can access. The room gets a unique code to share with players.</p>
            {loading ? (
              <p role="status">Loading your published quizzes…</p>
            ) : quizzes.length ? (
              <>
                <label className="field-label" htmlFor="game-quiz">Quiz</label>
                <select
                  id="game-quiz"
                  className="form-control"
                  value={selectedQuizId}
                  onChange={(event) => setSelectedQuizId(event.target.value)}
                  required
                >
                  {quizzes.map(({ quiz }) => (
                    <option key={quiz.id} value={quiz.id}>{quiz.title} · {quiz.program}</option>
                  ))}
                </select>
                <label className="field-label" htmlFor="game-timer"><Timer size={14} aria-hidden="true" /> Question timer</label>
                <select
                  id="game-timer"
                  className="form-control"
                  value={timerSeconds}
                  onChange={(event) => setTimerSeconds(Number(event.target.value))}
                >
                  {[10, 15, 20, 30, 45, 60, 90].map((seconds) => (
                    <option key={seconds} value={seconds}>{seconds} seconds</option>
                  ))}
                </select>
                <label className="game-setting-toggle">
                  <input type="checkbox" checked={autoAdvance} onChange={(event) => setAutoAdvance(event.target.checked)} />
                  <span>Automatically advance after results</span>
                </label>
                <label className="game-setting-toggle">
                  <input type="checkbox" checked={speedBonusEnabled} onChange={(event) => setSpeedBonusEnabled(event.target.checked)} />
                  <span>Enable speed bonus scoring</span>
                </label>
                <button className="button button-primary game-form-button" type="submit" disabled={busy || !selectedQuizId}>
                  {busy ? "Creating room…" : "Create game room"} <ArrowRight size={16} aria-hidden="true" />
                </button>
              </>
            ) : (
              <div className="game-empty-state">
                <Gamepad2 size={22} aria-hidden="true" />
                <span>There are no published quizzes available to host.</span>
                {canCreate && <Link className="text-link" to="/quizzes/create">Create a quiz</Link>}
                {!permissionLoading && !canCreate && !permissionError && <span>Ask a team owner or administrator to enable quiz creation.</span>}
              </div>
            )}
          </form>
        )}

        <div className="account-panel panel game-center-card">
          <div className="game-card-icon"><UsersRound size={21} aria-hidden="true" /></div>
          <h2>Join a game</h2>
          <p>Players can join without creating an account. Enter the short room code and choose a display name.</p>
          <Link className="button button-secondary game-form-button" to="/games/join">
            Enter a game code <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
