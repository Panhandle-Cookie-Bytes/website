import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Award,
  BookOpenCheck,
  Crown,
  Medal,
  Target,
  Trophy,
  UsersRound,
} from "lucide-react";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { useAuth } from "../contexts/AuthContext";
import {
  getPublicPlayerLeaderboard,
  getPublicQuizLeaderboard,
  getPublicTeamLeaderboard,
  getTeamRankings,
  type GlobalLeaderboardMetric,
  type TeamCompetitionMetric,
  type TeamMemberLeaderboardMetric,
} from "../services/leaderboardService";
import { listPublicQuizzes, type QuizExplorerFilters } from "../services/quizExplorerService";
import { listMyTeams, type MyTeam } from "../services/teamService";
import type {
  LeaderboardPeriod,
  PlayerLeaderboardEntry,
  PublicTeamLeaderboardEntry,
  QuizLeaderboardEntry,
  TeamLeaderboardEntry,
} from "../types/database";

type LeaderboardScope = "global" | "teams" | "quiz";
type LeaderboardRows =
  | PlayerLeaderboardEntry[]
  | PublicTeamLeaderboardEntry[]
  | TeamLeaderboardEntry[]
  | QuizLeaderboardEntry[];

const periods: { value: LeaderboardPeriod; label: string }[] = [
  { value: "all_time", label: "All time" },
  { value: "this_month", label: "This month" },
  { value: "this_week", label: "This week" },
];

const publicQuizFilters: QuizExplorerFilters = {
  program: "",
  category: "",
  difficulty: "",
  search: "",
  sort: "most_popular" as const,
  limit: 60,
  offset: 0,
};

function getInitialScope(value: string | null): LeaderboardScope {
  return value === "teams" || value === "quiz" ? value : "global";
}

function medalForRank(rank: number) {
  if (rank === 1) return <Crown size={17} aria-label="First place" />;
  if (rank <= 3) return <Medal size={17} aria-label={`${rank}${rank === 2 ? "nd" : "rd"} place`} />;
  return <span aria-label={`Rank ${rank}`}>{rank}</span>;
}

export function LeaderboardPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialTeamId = searchParams.get("team") ?? "";
  const [scope, setScope] = useState<LeaderboardScope>(() => getInitialScope(searchParams.get("scope")));
  const [period, setPeriod] = useState<LeaderboardPeriod>("all_time");
  const [globalMetric, setGlobalMetric] = useState<GlobalLeaderboardMetric>("top_scores");
  const [teamMode, setTeamMode] = useState<"competition" | "members">(initialTeamId ? "members" : "competition");
  const [teamMetric, setTeamMetric] = useState<TeamCompetitionMetric>("average_score");
  const [teamMemberMetric, setTeamMemberMetric] = useState<TeamMemberLeaderboardMetric>("highest_scores");
  const [quizId, setQuizId] = useState(searchParams.get("quiz") ?? "");
  const [publicQuizzes, setPublicQuizzes] = useState<{ quiz_id: string; title: string; program: string }[]>([]);
  const [myTeams, setMyTeams] = useState<MyTeam[]>([]);
  const [teamId, setTeamId] = useState(initialTeamId);
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [quizMetadataError, setQuizMetadataError] = useState<string | null>(null);
  const [teamMetadataError, setTeamMetadataError] = useState<string | null>(null);
  const [rows, setRows] = useState<LeaderboardRows>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isRegisteredUser = Boolean(user && !user.is_anonymous);

  useEffect(() => {
    let active = true;
    setMetadataLoading(true);
    setQuizMetadataError(null);
    setTeamMetadataError(null);
    const tasks = [
      listPublicQuizzes(publicQuizFilters).then((quizzes) => {
        if (!active) return;
        const available = quizzes.map(({ quiz_id, title, program }) => ({ quiz_id, title, program }));
        setPublicQuizzes(available);
        setQuizId((current) => current || available[0]?.quiz_id || "");
      }).catch((loadError: unknown) => {
        if (active) setQuizMetadataError(loadError instanceof Error ? loadError.message : "Public quizzes could not be loaded.");
      }),
      isRegisteredUser && user
        ? listMyTeams(user.id).then((teams) => {
          if (!active) return;
          setMyTeams(teams);
          const availableTeamIds = new Set(teams.map((team) => team.id));
          setTeamId((current) => (
            availableTeamIds.has(current) ? current
              : availableTeamIds.has(initialTeamId) ? initialTeamId
                : teams[0]?.id || ""
          ));
        }).catch((loadError: unknown) => {
          if (active) setTeamMetadataError(loadError instanceof Error ? loadError.message : "Your teams could not be loaded.");
        })
        : Promise.resolve(),
    ];
    void Promise.all(tasks).finally(() => {
      if (active) setMetadataLoading(false);
    });
    return () => {
      active = false;
    };
  }, [initialTeamId, isRegisteredUser, user]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setRows([]);
    setError(null);
    async function loadLeaderboard() {
      try {
        let nextRows: LeaderboardRows;
        if (scope === "global") {
          nextRows = await getPublicPlayerLeaderboard(globalMetric, period);
        } else if (scope === "teams" && teamMode === "competition") {
          nextRows = await getPublicTeamLeaderboard(teamMetric, period);
        } else if (scope === "teams" && isRegisteredUser && teamId) {
          nextRows = await getTeamRankings(teamId, teamMemberMetric, period);
        } else if (scope === "quiz" && quizId) {
          nextRows = await getPublicQuizLeaderboard(quizId, period);
        } else {
          nextRows = [];
        }
        if (active) setRows(nextRows);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "The leaderboard could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadLeaderboard();
    return () => {
      active = false;
    };
  }, [globalMetric, isRegisteredUser, period, quizId, scope, teamId, teamMemberMetric, teamMetric, teamMode]);

  const leaderboardRows = useMemo(() => {
    if (scope === "teams" && teamMode === "competition") {
      return (rows as PublicTeamLeaderboardEntry[]).map((entry) => ({
        rank: entry.rank,
        name: entry.team_name,
        avatarPath: null,
        isTeam: true,
        primaryValue: teamMetric === "average_score" ? `${Math.round(entry.metric_value)}%` : `${entry.completed_count}`,
        primaryLabel: teamMetric === "average_score" ? "team average" : "completions",
        detail: `Team ${entry.team_number} · ${entry.program} · ${entry.participant_count} competitors`,
        secondary: `${entry.completed_count} public quiz completions`,
      }));
    }
    if (scope === "teams") {
      return (rows as TeamLeaderboardEntry[]).map((entry) => ({
        rank: entry.rank,
        name: entry.display_name,
        avatarPath: entry.avatar_path,
        isTeam: false,
        primaryValue: teamMemberMetric === "highest_scores"
          ? entry.best_score === null ? "—" : `${entry.best_score}%`
          : `${entry.completed_count}`,
        primaryLabel: teamMemberMetric === "highest_scores" ? "best score" : "completions",
        detail: `${entry.completed_count} completed`,
        secondary: `${entry.correct_answers} correct answers`,
      }));
    }
    if (scope === "quiz") {
      return (rows as QuizLeaderboardEntry[]).map((entry) => ({
        rank: entry.rank,
        name: entry.display_name,
        avatarPath: entry.avatar_path,
        isTeam: false,
        primaryValue: `${entry.best_score}%`,
        primaryLabel: "best score",
        detail: `${entry.completed_count} completed`,
        secondary: `${entry.correct_answers} correct on best attempt`,
      }));
    }
    return (rows as PlayerLeaderboardEntry[]).map((entry) => ({
      rank: entry.rank,
      name: entry.display_name,
      avatarPath: entry.avatar_path,
      isTeam: false,
      primaryValue: globalMetric === "top_scores"
        ? `${entry.best_score ?? 0}%`
        : `${entry.metric_value}`,
      primaryLabel: globalMetric === "top_scores"
        ? "best score"
        : globalMetric === "most_correct" ? "correct answers" : "completions",
      detail: `${entry.completed_count} completed`,
      secondary: `${entry.correct_answers} correct answers · best ${entry.best_score ?? 0}%`,
    }));
  }, [globalMetric, rows, scope, teamMemberMetric, teamMetric, teamMode]);

  const selectedQuiz = publicQuizzes.find((quiz) => quiz.quiz_id === quizId);

  return (
    <section className="account-page leaderboard-page">
      <header className="page-heading leaderboard-page-heading">
        <span className="eyebrow"><span className="eyebrow-mark" /> Real results, friendly competition</span>
        <h1>Leaderboards &amp; statistics</h1>
        <p>Celebrate quiz progress with privacy-respecting rankings across players, teams, and public quizzes.</p>
      </header>

      <nav className="leaderboard-tabs" aria-label="Leaderboard types">
        <button type="button" className={scope === "global" ? "is-active" : ""} aria-pressed={scope === "global"} onClick={() => setScope("global")}>
          <Trophy size={16} aria-hidden="true" /> Global players
        </button>
        <button type="button" className={scope === "teams" ? "is-active" : ""} aria-pressed={scope === "teams"} onClick={() => setScope("teams")}>
          <UsersRound size={16} aria-hidden="true" /> Teams
        </button>
        <button type="button" className={scope === "quiz" ? "is-active" : ""} aria-pressed={scope === "quiz"} onClick={() => setScope("quiz")}>
          <BookOpenCheck size={16} aria-hidden="true" /> Quiz scores
        </button>
      </nav>

      <section className="panel leaderboard-controls" aria-label="Leaderboard filters">
        <div className="leaderboard-control-copy">
          <span className="eyebrow">
            {scope === "global" ? "Global rankings" : scope === "teams" ? "Team rankings" : "Quiz rankings"}
          </span>
          <h2>{scope === "global"
            ? globalMetric === "top_scores" ? "Top players" : globalMetric === "most_correct" ? "Most questions answered correctly" : "Most quizzes completed"
            : scope === "teams" ? teamMode === "competition" ? "Team competition" : "Team member scores" : "Highest quiz scores"}</h2>
        </div>
        <div className="leaderboard-filter-row">
          {scope === "global" && (
            <label className="leaderboard-filter">
              <span>Rank by</span>
              <select className="form-control" value={globalMetric} onChange={(event) => setGlobalMetric(event.target.value as GlobalLeaderboardMetric)}>
                <option value="top_scores">Highest score</option>
                <option value="most_correct">Correct answers</option>
                <option value="most_completed">Quizzes completed</option>
              </select>
            </label>
          )}
          {scope === "teams" && (
            <div className="leaderboard-subtabs" role="group" aria-label="Team leaderboard view">
              <button type="button" className={teamMode === "competition" ? "is-active" : ""} aria-pressed={teamMode === "competition"} onClick={() => setTeamMode("competition")}>Team competition</button>
              <button type="button" className={teamMode === "members" ? "is-active" : ""} aria-pressed={teamMode === "members"} onClick={() => setTeamMode("members")}>My team</button>
            </div>
          )}
          {scope === "teams" && teamMode === "competition" && (
            <label className="leaderboard-filter">
              <span>Rank teams by</span>
              <select className="form-control" value={teamMetric} onChange={(event) => setTeamMetric(event.target.value as TeamCompetitionMetric)}>
                <option value="average_score">Average score</option>
                <option value="most_completed">Quiz completions</option>
              </select>
            </label>
          )}
          {scope === "teams" && teamMode === "members" && isRegisteredUser && myTeams.length > 0 && (
            <>
              <label className="leaderboard-filter">
                <span>Team</span>
                <select className="form-control" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
                  {myTeams.map((team) => <option key={team.id} value={team.id}>{team.name} · {team.team_number}</option>)}
                </select>
              </label>
              <label className="leaderboard-filter">
                <span>Rank members by</span>
                <select className="form-control" value={teamMemberMetric} onChange={(event) => setTeamMemberMetric(event.target.value as TeamMemberLeaderboardMetric)}>
                  <option value="highest_scores">Highest score</option>
                  <option value="most_completed">Quiz completions</option>
                </select>
              </label>
            </>
          )}
          {scope === "quiz" && (
            <label className="leaderboard-filter leaderboard-quiz-filter">
              <span>Public quiz</span>
              <select className="form-control" value={quizId} onChange={(event) => setQuizId(event.target.value)} disabled={metadataLoading || publicQuizzes.length === 0}>
                {publicQuizzes.length === 0 && <option value="">No public quizzes available</option>}
                {publicQuizzes.map((quiz) => <option key={quiz.quiz_id} value={quiz.quiz_id}>{quiz.title} · {quiz.program}</option>)}
              </select>
            </label>
          )}
          <label className="leaderboard-filter">
            <span>Time period</span>
            <select className="form-control" value={period} onChange={(event) => setPeriod(event.target.value as LeaderboardPeriod)}>
              {periods.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </section>

      {scope === "global" && (
        <p className="leaderboard-privacy-note"><Target size={15} aria-hidden="true" /> Public player boards include only people who opted in from Profile settings. Email addresses and usernames are never shown.</p>
      )}
      {scope === "teams" && teamMode === "competition" && (
        <p className="leaderboard-privacy-note"><Target size={15} aria-hidden="true" /> Team rankings use public quizzes and opt-in participants only; at least three participants are required for a team to appear.</p>
      )}
      {scope === "teams" && teamMode === "members" && (
        <p className="leaderboard-privacy-note"><Target size={15} aria-hidden="true" /> Member rankings are visible only to members of the selected team. Public leaderboard privacy settings do not affect your private team view.</p>
      )}
      {scope === "quiz" && selectedQuiz && (
        <p className="leaderboard-privacy-note"><Target size={15} aria-hidden="true" /> Scores are shown only for this public quiz and only for players who opted in to public leaderboards.</p>
      )}
      {scope === "quiz" && quizMetadataError && <p className="notice notice-error" role="alert">{quizMetadataError}</p>}
      {scope === "teams" && teamMode === "members" && teamMetadataError && <p className="notice notice-error" role="alert">{teamMetadataError}</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}

      {scope === "teams" && teamMode === "members" && !isRegisteredUser ? (
        <div className="panel leaderboard-empty">
          <UsersRound size={25} aria-hidden="true" />
          <h3>Sign in to see your team rankings</h3>
          <p>Team member leaderboards are private to each team.</p>
          <Link className="button button-primary" to="/sign-in?next=%2Fleaderboards%3Fscope%3Dteams">Sign in</Link>
        </div>
      ) : scope === "teams" && teamMode === "members" && isRegisteredUser && !metadataLoading && !teamMetadataError && myTeams.length === 0 ? (
        <div className="panel leaderboard-empty">
          <UsersRound size={25} aria-hidden="true" />
          <h3>You aren’t on a team yet</h3>
          <p>Join or create a team to compare assigned quiz results with teammates.</p>
          <Link className="button button-primary" to="/teams">Explore teams</Link>
        </div>
      ) : loading || (metadataLoading && (scope === "quiz" || (scope === "teams" && teamMode === "members"))) ? (
        <div className="page-status" role="status">Loading leaderboard…</div>
      ) : (scope === "quiz" && quizMetadataError) || (scope === "teams" && teamMode === "members" && teamMetadataError) || error ? (
        null
      ) : !leaderboardRows.length ? (
        <div className="panel leaderboard-empty">
          {scope === "quiz" ? <BookOpenCheck size={25} aria-hidden="true" /> : <Trophy size={25} aria-hidden="true" />}
          <h3>{scope === "quiz" && publicQuizzes.length === 0 ? "No public quizzes available" : "No rankings yet"}</h3>
          <p>{scope === "global"
            ? "Global rankings show registered players who opted in to public leaderboards and have completed at least one quiz."
            : scope === "quiz"
              ? publicQuizzes.length === 0
                ? "A quiz must be published with public visibility before it can have a public leaderboard."
                : "An opted-in player must complete this public quiz before scores appear."
              : teamMode === "competition"
                ? "A public team needs at least three opted-in competitors with completed public quizzes to appear."
                : "Members appear here after completing quizzes assigned to this team."}</p>
          {scope === "global" && (
            <Link
              className="button button-secondary"
              to={isRegisteredUser ? "/settings" : "/sign-in?next=%2Fsettings"}
            >
              {isRegisteredUser ? "Manage leaderboard visibility" : "Sign in to manage visibility"}
            </Link>
          )}
        </div>
      ) : (
        <ol className="leaderboard-list" aria-label="Leaderboard rankings">
          {leaderboardRows.map((entry) => (
            <li className={`leaderboard-row${entry.rank <= 3 ? ` leaderboard-row-top-${entry.rank}` : ""}`} key={`${entry.rank}-${entry.name}`}>
              <span className="leaderboard-rank">{medalForRank(entry.rank)}</span>
              {entry.isTeam
                ? <span className="leaderboard-team-avatar"><UsersRound size={20} aria-hidden="true" /></span>
                : <ProfileAvatar path={entry.avatarPath} name={entry.name} size="small" />}
              <div className="leaderboard-person-copy">
                <strong>{entry.name}</strong>
                <span>{entry.detail}</span>
                <small>{entry.secondary}</small>
              </div>
              <div className="leaderboard-score">
                <strong>{entry.primaryValue}</strong>
                <span>{entry.primaryLabel}</span>
              </div>
              {entry.rank <= 3 && <span className="leaderboard-achievement"><Award size={14} aria-hidden="true" /> Top {entry.rank}</span>}
            </li>
          ))}
        </ol>
      )}
      {scope === "quiz" && selectedQuiz && (
        <Link className="text-link leaderboard-quiz-link" to={`/quizzes/${selectedQuiz.quiz_id}`}>Open {selectedQuiz.title} <BookOpenCheck size={15} aria-hidden="true" /></Link>
      )}
    </section>
  );
}
