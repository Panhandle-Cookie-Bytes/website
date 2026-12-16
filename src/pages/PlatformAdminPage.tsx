import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Building2,
  Check,
  Flag,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Users,
} from "lucide-react";
import { ErrorDialog } from "../components/ErrorDialog";
import { useSiteDialog } from "../components/SiteDialog";
import { useAuth } from "../contexts/AuthContext";
import {
  getPlatformAdminStats,
  listPlatformAdminQuizzes,
  listPlatformAdminReports,
  listPlatformAdminTeams,
  listPlatformAdminUsers,
  moderateAccount,
  removePublicQuiz,
  restoreModeratedQuiz,
  reviewQuizReport,
} from "../services/platformAdminService";
import type {
  PlatformAdminQuiz,
  PlatformAdminQuizReport,
  PlatformAdminStats,
  PlatformAdminTeam,
  PlatformAdminUser,
  QuizReportStatus,
} from "../types/database";

type AdminTab = "overview" | "users" | "teams" | "quizzes" | "reports";

const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "users", label: "Users" },
  { id: "teams", label: "Teams" },
  { id: "quizzes", label: "Public quizzes" },
  { id: "reports", label: "Reports" },
];

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

function isSuspended(user: PlatformAdminUser): boolean {
  return Boolean(user.banned_until && new Date(user.banned_until).getTime() > Date.now());
}

function StatCard({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <article className="panel admin-stat-card">
      <span className="admin-stat-icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
      <strong>{value.toLocaleString()}</strong>
    </article>
  );
}

export function PlatformAdminPage() {
  const { isPlatformAdmin, platformAdminLoading, platformAdminError } = useAuth();
  const { confirm: showConfirm, prompt: showPrompt } = useSiteDialog();
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [reportStatus, setReportStatus] = useState<"all" | QuizReportStatus>("open");
  const [stats, setStats] = useState<PlatformAdminStats | null>(null);
  const [users, setUsers] = useState<PlatformAdminUser[]>([]);
  const [teams, setTeams] = useState<PlatformAdminTeam[]>([]);
  const [quizzes, setQuizzes] = useState<PlatformAdminQuiz[]>([]);
  const [reports, setReports] = useState<PlatformAdminQuizReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (platformAdminLoading || platformAdminError || !isPlatformAdmin) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setLoadError(null);
    setActionError(null);

    const request = activeTab === "overview"
      ? getPlatformAdminStats().then((result) => {
        if (active) setStats(result);
      })
      : activeTab === "users"
        ? listPlatformAdminUsers(appliedSearch).then((result) => {
          if (active) setUsers(result);
        })
        : activeTab === "teams"
          ? listPlatformAdminTeams(appliedSearch).then((result) => {
            if (active) setTeams(result);
          })
          : activeTab === "quizzes"
            ? listPlatformAdminQuizzes(appliedSearch).then((result) => {
              if (active) setQuizzes(result);
            })
            : listPlatformAdminReports(reportStatus).then((result) => {
              if (active) setReports(result);
            });

    void request.catch((error: unknown) => {
      if (active) setLoadError(getErrorMessage(error, "The administration data could not be loaded."));
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [
    activeTab,
    appliedSearch,
    isPlatformAdmin,
    platformAdminError,
    platformAdminLoading,
    refreshKey,
    reportStatus,
  ]);

  function refresh() {
    setRefreshKey((current) => current + 1);
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(search.trim());
  }

  async function handleAccountAction(account: PlatformAdminUser) {
    const action = isSuspended(account) ? "reinstate" : "suspend";
    const promptMessage = action === "suspend"
      ? `Enter a reason to suspend ${account.email ?? account.display_name ?? "this account"}.`
      : `Enter a reason to reinstate ${account.email ?? account.display_name ?? "this account"}.`;
    const reason = await showPrompt(promptMessage, {
      title: action === "suspend" ? "Suspend account" : "Reinstate account",
      confirmLabel: "Continue",
    });
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setActionError("Provide a reason of at least five characters.");
      return;
    }
    if (!await showConfirm(
      action === "suspend"
        ? "Suspend this account until a platform administrator reinstates it?"
        : "Reinstate this account?",
      {
        title: action === "suspend" ? "Confirm account suspension" : "Confirm account reinstatement",
        confirmLabel: action === "suspend" ? "Suspend" : "Reinstate",
        cancelLabel: "Cancel",
        destructive: action === "suspend",
      },
    )) return;

    setBusyId(account.user_id);
    setActionError(null);
    setFeedback(null);
    try {
      await moderateAccount(account.user_id, action, reason);
      setFeedback(action === "suspend" ? "Account suspended." : "Account reinstated.");
      refresh();
    } catch (error) {
      setActionError(getErrorMessage(error, "The account action could not be completed."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveQuiz(quiz: PlatformAdminQuiz) {
    const reason = await showPrompt(`Why are you removing “${quiz.title}” from public access?`, {
      title: "Moderate public quiz",
      confirmLabel: "Continue",
    });
    if (reason === null) return;
    if (reason.trim().length < 5) {
      setActionError("Provide a moderation reason of at least five characters.");
      return;
    }
    if (!await showConfirm(
      "Remove this quiz from public access? It will become a private draft, active team assignments will be removed, and attempt history will be retained.",
      {
        title: "Remove quiz from public access?",
        confirmLabel: "Remove quiz",
        cancelLabel: "Cancel",
        destructive: true,
      },
    )) return;

    setBusyId(quiz.quiz_id);
    setActionError(null);
    setFeedback(null);
    try {
      await removePublicQuiz(quiz.quiz_id, reason);
      setFeedback("Quiz removed from public access. Its creator cannot republish it until it is restored by a platform administrator.");
      refresh();
    } catch (error) {
      setActionError(getErrorMessage(error, "The quiz could not be moderated."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestoreQuiz(quiz: PlatformAdminQuiz) {
    if (!await showConfirm(
      `Restore “${quiz.title}” to its creator’s private drafts? It will remain unpublished until the creator publishes it.`,
      { title: "Restore quiz?", confirmLabel: "Restore", cancelLabel: "Cancel" },
    )) return;

    setBusyId(quiz.quiz_id);
    setActionError(null);
    setFeedback(null);
    try {
      await restoreModeratedQuiz(quiz.quiz_id);
      setFeedback("Quiz restored as a private draft.");
      refresh();
    } catch (error) {
      setActionError(getErrorMessage(error, "The quiz could not be restored."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleReportReview(
    report: PlatformAdminQuizReport,
    status: QuizReportStatus,
  ) {
    let resolutionNote = "";
    if (status === "resolved" || status === "dismissed") {
      const input = await showPrompt("Add an optional resolution note for the audit record.", {
        title: "Resolution note",
        confirmLabel: "Save note",
      });
      if (input === null) return;
      resolutionNote = input;
    }

    setBusyId(report.report_id);
    setActionError(null);
    setFeedback(null);
    try {
      await reviewQuizReport(report.report_id, status, resolutionNote);
      setFeedback(`Report marked ${status}.`);
      refresh();
    } catch (error) {
      setActionError(getErrorMessage(error, "The report could not be updated."));
    } finally {
      setBusyId(null);
    }
  }

  if (platformAdminLoading) {
    return <div className="page-status" role="status">Verifying platform administrator access…</div>;
  }
  if (platformAdminError) {
    return (
      <section className="message-page">
        <span className="eyebrow"><Shield size={15} aria-hidden="true" /> Administration</span>
        <h1>Administrator access could not be checked.</h1>
        <ErrorDialog message={platformAdminError} />
        <button className="button button-secondary" type="button" onClick={() => window.location.reload()}>
          <RefreshCw size={15} aria-hidden="true" /> Reload and try again
        </button>
      </section>
    );
  }
  if (!isPlatformAdmin) {
    return (
      <section className="message-page">
        <span className="eyebrow"><Shield size={15} aria-hidden="true" /> Restricted area</span>
        <h1>Platform administrator access required.</h1>
        <p>This area is separate from team coach and team owner permissions.</p>
      </section>
    );
  }

  return (
    <section className="container-narrow admin-page">
      <header className="admin-page-heading">
        <div>
          <span className="eyebrow"><Shield size={15} aria-hidden="true" /> Platform controls</span>
          <h1>Administration</h1>
          <p>Review reports, moderate public quizzes, and manage account access.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={refresh} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      <div className="admin-tabs" role="tablist" aria-label="Administration sections">
        {ADMIN_TABS.map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? "is-active" : ""}
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setLoadError(null);
              setActionError(null);
              setFeedback(null);
            }}
          >
            {tab.id === "overview" && <Shield size={15} aria-hidden="true" />}
            {tab.id === "users" && <Users size={15} aria-hidden="true" />}
            {tab.id === "teams" && <Building2 size={15} aria-hidden="true" />}
            {tab.id === "quizzes" && <BookOpen size={15} aria-hidden="true" />}
            {tab.id === "reports" && <Flag size={15} aria-hidden="true" />}
            {tab.label}
          </button>
        ))}
      </div>

      {(activeTab === "users" || activeTab === "teams" || activeTab === "quizzes") && (
        <form className="admin-search" onSubmit={handleSearch}>
          <label className="field">
            <span>Search {activeTab === "users" ? "accounts" : activeTab === "teams" ? "teams" : "public quizzes"}</span>
            <input
              type="search"
              maxLength={120}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder={activeTab === "users" ? "Email, username, or display name" : activeTab === "teams" ? "Team name or number" : "Quiz title or creator"}
            />
          </label>
          <button className="button button-secondary" type="submit"><Search size={15} aria-hidden="true" /> Search</button>
        </form>
      )}

      {activeTab === "reports" && (
        <label className="field admin-report-filter">
          <span>Report status</span>
          <select value={reportStatus} onChange={(event) => setReportStatus(event.currentTarget.value as "all" | QuizReportStatus)}>
            <option value="open">Open</option>
            <option value="reviewing">Reviewing</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All reports</option>
          </select>
        </label>
      )}

      {feedback && <p className="notice notice-success" role="status">{feedback}</p>}
      {actionError && <ErrorDialog message={actionError} />}
      {loadError && <ErrorDialog message={loadError} />}
      {loading && <p className="page-status" role="status">Loading administration data…</p>}

      {!loading && !loadError && activeTab === "overview" && stats && (
        <div className="admin-stats-grid">
          <StatCard icon={<Users size={19} />} label="Registered users" value={stats.registered_users} />
          <StatCard icon={<Ban size={19} />} label="Suspended accounts" value={stats.suspended_accounts} />
          <StatCard icon={<Building2 size={19} />} label="Teams" value={stats.team_count} />
          <StatCard icon={<BookOpen size={19} />} label="Public quizzes" value={stats.public_quiz_count} />
          <StatCard icon={<Flag size={19} />} label="Open reports" value={stats.open_report_count} />
          <StatCard icon={<Check size={19} />} label="Completed attempts" value={stats.completed_attempt_count} />
          <StatCard icon={<AlertTriangle size={19} />} label="Active live games" value={stats.live_game_count} />
        </div>
      )}

      {!loading && !loadError && activeTab === "users" && (
        <div className="admin-table-wrap">
          {users.length === 0 ? <p className="admin-empty">No registered users match this search.</p> : (
            <table className="admin-table">
              <thead><tr><th>Account</th><th>Created</th><th>Last sign-in</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {users.map((account) => {
                  const suspended = isSuspended(account);
                  return (
                    <tr key={account.user_id}>
                      <td><strong>{account.display_name || account.username || "Unnamed account"}</strong><small>{account.email || "No email address"}</small></td>
                      <td>{formatDate(account.created_at)}</td>
                      <td>{formatDate(account.last_sign_in_at)}</td>
                      <td><span className={`admin-status${suspended ? " is-suspended" : ""}`}>{suspended ? "Suspended" : "Active"}</span></td>
                      <td>
                        <button
                          className={`button ${suspended ? "button-secondary" : "button-danger"}`}
                          type="button"
                          disabled={busyId === account.user_id}
                          onClick={() => void handleAccountAction(account)}
                        >
                          {suspended ? <RotateCcw size={14} aria-hidden="true" /> : <Ban size={14} aria-hidden="true" />}
                          {busyId === account.user_id ? "Saving…" : suspended ? "Reinstate" : "Suspend"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!loading && !loadError && activeTab === "teams" && (
        <div className="admin-table-wrap">
          {teams.length === 0 ? <p className="admin-empty">No teams match this search.</p> : (
            <table className="admin-table">
              <thead><tr><th>Team</th><th>Program</th><th>Owner</th><th>Members</th><th>Quizzes</th><th>Privacy</th><th>Created</th></tr></thead>
              <tbody>
                {teams.map((team) => (
                  <tr key={team.team_id}>
                    <td><strong>{team.name}</strong><small>Team {team.team_number}</small></td>
                    <td>{team.program}</td>
                    <td>{team.owner_display_name}</td>
                    <td>{team.member_count}</td>
                    <td>{team.quiz_count}</td>
                    <td>{team.visibility}</td>
                    <td>{formatDate(team.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!loading && !loadError && activeTab === "quizzes" && (
        <div className="admin-table-wrap">
          {quizzes.length === 0 ? <p className="admin-empty">No public or moderated quizzes match this search.</p> : (
            <table className="admin-table">
              <thead><tr><th>Quiz</th><th>Creator</th><th>Attempts</th><th>Reports</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {quizzes.map((quiz) => (
                  <tr key={quiz.quiz_id}>
                    <td><strong>{quiz.title}</strong><small>Created {formatDate(quiz.created_at)}</small></td>
                    <td>{quiz.creator_display_name}{quiz.creator_username ? <small>@{quiz.creator_username}</small> : null}</td>
                    <td>{quiz.attempt_count}</td>
                    <td>{quiz.open_report_count}</td>
                    <td><span className={`admin-status${quiz.moderation_status === "removed" ? " is-suspended" : ""}`}>{quiz.moderation_status === "removed" ? "Removed" : "Published"}</span></td>
                    <td>
                      {quiz.moderation_status === "removed" ? (
                        <button className="button button-secondary" type="button" disabled={busyId === quiz.quiz_id} onClick={() => void handleRestoreQuiz(quiz)}>
                          <RotateCcw size={14} aria-hidden="true" /> {busyId === quiz.quiz_id ? "Saving…" : "Restore"}
                        </button>
                      ) : (
                        <button className="button button-danger" type="button" disabled={busyId === quiz.quiz_id} onClick={() => void handleRemoveQuiz(quiz)}>
                          <AlertTriangle size={14} aria-hidden="true" /> {busyId === quiz.quiz_id ? "Saving…" : "Remove"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!loading && !loadError && activeTab === "reports" && (
        <div className="admin-table-wrap">
          {reports.length === 0 ? <p className="admin-empty">No reports in this status.</p> : (
            <table className="admin-table">
              <thead><tr><th>Quiz report</th><th>Reason</th><th>Reporter</th><th>Submitted</th><th>Status and actions</th></tr></thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={report.report_id}>
                    <td>
                      <strong>{report.quiz_title}</strong>
                      <small>{report.details || "No additional details."}</small>
                      {report.resolution_note && <small>Resolution: {report.resolution_note}</small>}
                    </td>
                    <td>{report.reason.replace(/_/g, " ")}</td>
                    <td>{report.reporter_display_name}</td>
                    <td>{formatDate(report.created_at)}</td>
                    <td>
                      <span className="admin-status">{report.status}</span>
                      <div className="admin-row-actions">
                        {report.status === "open" && (
                          <button className="button button-secondary" type="button" disabled={busyId === report.report_id} onClick={() => void handleReportReview(report, "reviewing")}>
                            Review
                          </button>
                        )}
                        {(report.status === "open" || report.status === "reviewing") && (
                          <>
                            <button className="button button-secondary" type="button" disabled={busyId === report.report_id} onClick={() => void handleReportReview(report, "resolved")}>
                              Resolve
                            </button>
                            <button className="button button-secondary" type="button" disabled={busyId === report.report_id} onClick={() => void handleReportReview(report, "dismissed")}>
                              Dismiss
                            </button>
                          </>
                        )}
                        {report.status !== "open" && report.status !== "reviewing" && (
                          <button className="button button-secondary" type="button" disabled={busyId === report.report_id} onClick={() => void handleReportReview(report, "open")}>
                            Reopen
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <p className="admin-security-note">
        <Shield size={15} aria-hidden="true" />
        Platform roles are separate from team roles. Quiz removal unpublishes and privatizes content, removes active team assignments, and retains attempt history.
      </p>
    </section>
  );
}
