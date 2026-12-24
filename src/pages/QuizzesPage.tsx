import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CirclePlus,
  Copy,
  FileEdit,
  Globe,
  Heart,
  Link2,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { ErrorDialog } from "../components/ErrorDialog";
import { useSiteDialog } from "../components/SiteDialog";
import { setQuizFavorite } from "../services/quizExplorerService";
import {
  deleteQuiz,
  duplicateQuiz,
  getQuizManagementStats,
  listAccessibleQuizzes,
  listFavoriteQuizzes,
  setQuizStatus,
  type QuizListItem,
  type QuizManagementStats,
} from "../services/quizService";
import { canCreateQuizzes, listMyTeams, type MyTeam } from "../services/teamService";
import { getErrorMessage, loadNamedSection } from "../utils/errorMessage";
import type { QuizStatus } from "../types/database";

type QuizManagementTab = "created" | "team" | "favorites" | "drafts";

const TAB_LABELS: Record<QuizManagementTab, string> = {
  created: "Created by Me",
  team: "Team Quizzes",
  favorites: "Favorites",
  drafts: "Drafts",
};

function isTeamEditor(quiz: QuizListItem["quiz"], userId: string, teamsById: Map<string, MyTeam>): boolean {
  if (quiz.created_by === userId) return true;
  if (!quiz.allow_team_editing || !quiz.team_id) return false;
  const role = teamsById.get(quiz.team_id)?.role;
  return role === "owner" || role === "coach";
}

export function QuizzesPage() {
  const { user } = useAuth();
  const { confirm } = useSiteDialog();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);
  const [teams, setTeams] = useState<MyTeam[]>([]);
  const [favorites, setFavorites] = useState<QuizListItem["quiz"][]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [programFilter, setProgramFilter] = useState("all");
  const [activeTab, setActiveTab] = useState<QuizManagementTab>("created");
  const [canCreate, setCanCreate] = useState(false);
  const [permissionLoading, setPermissionLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [busyQuizId, setBusyQuizId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [statsQuizId, setStatsQuizId] = useState<string | null>(null);
  const [stats, setStats] = useState<QuizManagementStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const statsRequestId = useRef(0);

  const userId = user?.id;

  const loadData = useCallback(async (showLoading = true) => {
    if (!userId) return;
    if (showLoading) setLoading(true);
    setError(null);
    setPermissionError(null);
    if (showLoading) setPermissionLoading(true);
    try {
      const [nextQuizzes, nextTeams, nextFavorites, permission] = await Promise.all([
        loadNamedSection("Quiz data", () => listAccessibleQuizzes(userId)),
        loadNamedSection("Team data", () => listMyTeams(userId)),
        loadNamedSection("Favorite quizzes", () => listFavoriteQuizzes()),
        canCreateQuizzes()
          .then((value) => ({ value, error: null as string | null }))
          .catch((permissionError: unknown) => ({
            value: false,
            error: getErrorMessage(permissionError, "Could not check quiz-creation permission."),
          })),
      ]);
      setQuizzes(nextQuizzes);
      setTeams(nextTeams);
      setFavorites(nextFavorites);
      setCanCreate(permission.value);
      setPermissionError(permission.error);
    } catch (loadError: unknown) {
      setError(`Could not load your quizzes: ${getErrorMessage(loadError, "request failed")}`);
    } finally {
      if (showLoading) {
        setLoading(false);
        setPermissionLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const teamsById = useMemo(
    () => new Map(teams.map((team): [string, MyTeam] => [team.id, team])),
    [teams],
  );
  const itemsByTab = useMemo(() => {
    const accessibleById = new Map(quizzes.map((item): [string, QuizListItem] => [item.quiz.id, item]));
    const favoriteItems = favorites.map((quiz): QuizListItem => accessibleById.get(quiz.id) ?? ({
      quiz,
      attempts: { count: 0, bestScore: null, latestScore: null },
      assignments: [],
    }));

    return {
      created: quizzes.filter(({ quiz }) => quiz.created_by === userId),
      team: quizzes.filter(({ quiz, assignments }) =>
        Boolean(quiz.team_id && teamsById.has(quiz.team_id)) || assignments.length > 0),
      favorites: favoriteItems,
      drafts: quizzes.filter(({ quiz }) =>
        quiz.status === "draft" && userId !== undefined && isTeamEditor(quiz, userId, teamsById)),
    };
  }, [favorites, quizzes, teamsById, userId]);

  const query = search.trim().toLowerCase();
  const visibleQuizzes = useMemo(() => itemsByTab[activeTab].filter(({ quiz, assignments }) => {
    if (programFilter !== "all" && quiz.program !== programFilter) return false;
    if (!query) return true;
    const teamName = quiz.team_id ? teamsById.get(quiz.team_id)?.name ?? "" : "";
    return quiz.title.toLowerCase().includes(query)
      || quiz.description.toLowerCase().includes(query)
      || quiz.category.toLowerCase().includes(query)
      || teamName.toLowerCase().includes(query)
      || assignments.some(({ team_name }) => team_name.toLowerCase().includes(query));
  }), [activeTab, itemsByTab, programFilter, query, teamsById]);

  async function performAction(
    quizId: string,
    action: () => Promise<string | void>,
    successMessage: string,
    destination?: (result: string) => string,
  ) {
    setBusyQuizId(quizId);
    setFeedback(null);
    try {
      const result = await action();
      setFeedback({ message: successMessage, error: false });
      if (destination && typeof result === "string") {
        navigate(destination(result));
      } else {
        await loadData(false);
      }
    } catch (actionError: unknown) {
      setFeedback({
        message: getErrorMessage(actionError, "That quiz action could not be completed."),
        error: true,
      });
    } finally {
      setBusyQuizId(null);
    }
  }

  async function confirmDelete(quiz: QuizListItem["quiz"]) {
    const confirmed = await confirm(
      "By deleting this quiz, you are also deleting any past quiz history, team assignments, and/or live game results. Are you sure you want to delete?",
      { title: "Delete quiz?", confirmLabel: "Yes", cancelLabel: "No", destructive: true },
    );
    if (!confirmed) return;
    void performAction(quiz.id, () => deleteQuiz(quiz.id), "Quiz deleted.");
  }

  async function toggleStats(quizId: string) {
    const requestId = ++statsRequestId.current;
    if (statsQuizId === quizId) {
      setStatsQuizId(null);
      setStats(null);
      setStatsError(null);
      setStatsLoading(false);
      return;
    }
    setStatsQuizId(quizId);
    setStats(null);
    setStatsError(null);
    setStatsLoading(true);
    try {
      const nextStats = await getQuizManagementStats(quizId);
      if (statsRequestId.current === requestId) setStats(nextStats);
    } catch (loadError: unknown) {
      if (statsRequestId.current === requestId) {
        setStatsError(loadError instanceof Error ? loadError.message : "Could not load quiz statistics.");
      }
    } finally {
      if (statsRequestId.current === requestId) setStatsLoading(false);
    }
  }

  async function copyQuizLink(quizId: string) {
    try {
      const url = new URL(`/quizzes/${quizId}`, window.location.origin).toString();
      await navigator.clipboard.writeText(url);
      setFeedback({ message: "Quiz link copied.", error: false });
    } catch (copyError: unknown) {
      setFeedback({
        message: copyError instanceof Error ? copyError.message : "Could not copy the quiz link.",
        error: true,
      });
    }
  }

  const tabOrder: QuizManagementTab[] = ["created", "team", "favorites", "drafts"];
  const activeItems = itemsByTab[activeTab];

  return (
    <section className="account-page quizzes-page">
      <header className="page-heading quiz-library-heading">
        <div>
          <span className="eyebrow"><span className="eyebrow-mark" /> Your quiz workspace</span>
          <h1>My Quizzes</h1>
          <p>Manage the quizzes you create, your team’s work, saved favorites, and drafts.</p>
        </div>
        {!permissionLoading && canCreate && (
          <Link className="button button-primary" to="/quizzes/create">
            <CirclePlus size={16} aria-hidden="true" /> Create a quiz
          </Link>
        )}
      </header>

      {error && <ErrorDialog message={error} />}
      {permissionError && <ErrorDialog message={`Quiz-creation access couldn’t be checked: ${permissionError}`} />}
      {!permissionLoading && !canCreate && !permissionError && (
        <p className="home-permission-note">Sign in with a personal account to create quizzes.</p>
      )}
      {feedback?.error
        ? <ErrorDialog message={feedback.message} />
        : feedback && <p className="notice notice-success" role="status">{feedback.message}</p>}

      <div className="quiz-management-tabs" role="tablist" aria-label="My quizzes">
        {tabOrder.map((tab) => (
          <button
            aria-selected={activeTab === tab}
            aria-controls={`quiz-panel-${tab}`}
            className={`quiz-management-tab${activeTab === tab ? " is-active" : ""}`}
            id={`quiz-tab-${tab}`}
            key={tab}
            onClick={() => {
              setActiveTab(tab);
              statsRequestId.current += 1;
              setStatsQuizId(null);
              setStats(null);
              setStatsLoading(false);
            }}
            role="tab"
            type="button"
          >
            {TAB_LABELS[tab]} <span>{itemsByTab[tab].length}</span>
          </button>
        ))}
      </div>

      <div className="quiz-library-stats">
        <span><BookOpen size={16} aria-hidden="true" /> {quizzes.length} accessible quizzes</span>
        <span><Users size={15} aria-hidden="true" /> {itemsByTab.team.length} team quizzes</span>
        <span><Heart size={15} aria-hidden="true" /> {favorites.length} saved favorites</span>
      </div>

      <div className="quiz-filter-bar panel">
        <label className="quiz-search">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search quizzes</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search quizzes, topics, or teams…" />
        </label>
        <label className="quiz-filter-select">
          <span className="sr-only">Filter by program</span>
          <select value={programFilter} onChange={(event) => setProgramFilter(event.target.value)}>
            <option value="all">All programs</option>
            <option value="FTC">FTC</option>
            <option value="FLL">FLL</option>
            <option value="FRC">FRC</option>
            <option value="General FIRST">General FIRST</option>
          </select>
        </label>
      </div>

      {loading ? (
        <p className="page-status" role="status">Loading your quizzes…</p>
      ) : error ? null : visibleQuizzes.length ? (
        <div
          aria-labelledby={`quiz-tab-${activeTab}`}
          className="quiz-card-grid"
          id={`quiz-panel-${activeTab}`}
          role="tabpanel"
        >
          {visibleQuizzes.map(({ quiz, attempts, assignments }) => {
            const isOwner = quiz.created_by === userId;
            const canEdit = userId !== undefined && isTeamEditor(quiz, userId, teamsById);
            const canDuplicate = canEdit || (
              quiz.status === "published"
              && quiz.visibility === "public"
              && quiz.allow_public_duplication
            );
            const isSelectedStats = statsQuizId === quiz.id;
            const selectedStats = isSelectedStats ? stats : null;

            return (
              <article className="panel quiz-card" key={quiz.id}>
                <div className="quiz-card-topline">
                  <span className="program-tag">{quiz.program}</span>
                  <span className={`quiz-status-badge quiz-status-${quiz.status}`}>{quiz.status}</span>
                </div>
                <span className="quiz-card-category">{quiz.category}</span>
                <h2>
                  {quiz.status === "published"
                    ? <Link to={`/quizzes/${quiz.id}`}>{quiz.title}</Link>
                    : quiz.title}
                </h2>
                <p>{quiz.description || "A focused robotics knowledge check. Open the quiz to see more details."}</p>
                <div className="quiz-card-meta">
                  <span>
                    {quiz.visibility === "public"
                      ? <><Globe size={12} aria-hidden="true" /> Public quiz</>
                      : isOwner ? "Your private quiz" : "Team quiz"}
                  </span>
                  <span>{attempts.count ? `${attempts.count} of your attempts` : "No attempts from you"}</span>
                </div>
                {assignments.length > 0 && (
                  <div className="quiz-assignment-tags">
                    {assignments.map((assignment) => (
                      <span key={assignment.team_id}>{assignment.team_name}</span>
                    ))}
                  </div>
                )}
                {attempts.latestScore !== null && (
                  <p className="quiz-latest-score">Latest score <strong>{attempts.latestScore}%</strong></p>
                )}

                <div className="quiz-card-actions quiz-management-actions">
                  {quiz.status === "published" && (
                    <Link className="text-link" to={`/quizzes/${quiz.id}`}>
                      View quiz <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  )}
                  {canEdit && (
                    <Link className="button button-secondary quiz-action-button" to={`/quizzes/${quiz.id}/edit`}>
                      <FileEdit size={14} aria-hidden="true" /> Edit
                    </Link>
                  )}
                  {canDuplicate && (
                    <button
                      className="button button-secondary quiz-action-button"
                      disabled={busyQuizId === quiz.id}
                      onClick={() => {
                        void performAction(
                          quiz.id,
                          () => duplicateQuiz(quiz.id),
                          "Quiz duplicated as a private draft.",
                          (newQuizId) => `/quizzes/${newQuizId}/edit`,
                        );
                      }}
                      type="button"
                    >
                      <Copy size={14} aria-hidden="true" /> Duplicate
                    </button>
                  )}
                  {canEdit && (
                    <button
                      className="button button-secondary quiz-action-button"
                      disabled={busyQuizId === quiz.id}
                      onClick={() => {
                        const nextStatus: QuizStatus = quiz.status === "published" ? "draft" : "published";
                        void performAction(
                          quiz.id,
                          () => setQuizStatus(quiz.id, nextStatus),
                          nextStatus === "published" ? "Quiz published." : "Quiz unpublished.",
                        );
                      }}
                      type="button"
                    >
                      {quiz.status === "published" ? "Unpublish" : "Publish"}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      className="button button-secondary quiz-action-button"
                      disabled={statsLoading && isSelectedStats}
                      onClick={() => void toggleStats(quiz.id)}
                      type="button"
                    >
                      <BarChart3 size={14} aria-hidden="true" /> Statistics
                    </button>
                  )}
                  {isOwner && (
                    <button
                      className="button button-secondary quiz-action-button quiz-management-danger"
                      disabled={busyQuizId === quiz.id}
                      onClick={() => confirmDelete(quiz)}
                      type="button"
                    >
                      <Trash2 size={14} aria-hidden="true" /> Delete
                    </button>
                  )}
                  {activeTab === "favorites" && (
                    <button
                      className="button button-secondary quiz-action-button"
                      disabled={busyQuizId === quiz.id}
                      onClick={() => void performAction(
                        quiz.id,
                        async () => { await setQuizFavorite(quiz.id, false); },
                        "Removed from Favorites.",
                      )}
                      type="button"
                    >
                      <Heart size={14} aria-hidden="true" /> Remove favorite
                    </button>
                  )}
                  <button
                    className="button button-secondary quiz-action-button"
                    onClick={() => void copyQuizLink(quiz.id)}
                    type="button"
                  >
                    <Link2 size={14} aria-hidden="true" /> Share
                  </button>
                </div>

                {isSelectedStats && (
                  <div className="quiz-management-stats" aria-live="polite">
                    {statsLoading ? (
                      <p role="status">Loading statistics…</p>
                    ) : statsError ? (
                      <ErrorDialog message={statsError} />
                    ) : selectedStats ? (
                      <>
                        <span><strong>{selectedStats.attempt_count}</strong> attempts</span>
                        <span><strong>{selectedStats.completed_count}</strong> completed</span>
                        <span><strong>{selectedStats.average_score === null ? "—" : `${selectedStats.average_score}%`}</strong> average score</span>
                        <span><strong>{selectedStats.best_score === null ? "—" : `${selectedStats.best_score}%`}</strong> best score</span>
                        <span><strong>{selectedStats.question_count}</strong> questions</span>
                        <span><strong>{selectedStats.favorite_count}</strong> favorites</span>
                      </>
                    ) : null}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="panel quiz-empty-state">
          <span className="team-empty-icon"><BookOpen size={23} aria-hidden="true" /></span>
          <h2>
            {query || programFilter !== "all"
              ? "No quizzes match those filters."
              : activeItems.length
                ? "No quizzes match those filters."
                : `${TAB_LABELS[activeTab]} is empty.`}
          </h2>
          <p>
            {query || programFilter !== "all"
              ? "Try a different search or program."
              : activeTab === "created"
                ? canCreate ? "Create your first quiz to see it here." : "Create quizzes with a personal account."
                : activeTab === "team"
                  ? "Quizzes assigned to your teams will appear here."
                  : activeTab === "favorites"
                    ? "Save quizzes from the explorer to find them here."
                    : "Drafts you own or can edit will appear here."}
          </p>
          {activeTab === "created" && !query && programFilter === "all" && canCreate && (
            <Link className="button button-primary" to="/quizzes/create">Create a quiz</Link>
          )}
        </div>
      )}
    </section>
  );
}
