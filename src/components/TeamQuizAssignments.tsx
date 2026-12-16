import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, CalendarClock, Trash2 } from "lucide-react";
import { ErrorDialog } from "./ErrorDialog";
import { useSiteDialog } from "./SiteDialog";
import {
  assignQuizToAllStudents,
  assignQuizToMember,
  listAssignableQuizzes,
  listTeamAssignedQuizzes,
  removeQuizMemberAssignment,
  removeQuizAssignment,
  type TeamAssignedQuiz,
} from "../services/quizService";
import { listTeamMemberAssignmentStats, type TeamRosterMember } from "../services/teamService";
import type { Quiz, TeamMemberAssignmentStats } from "../types/database";

interface TeamQuizAssignmentsProps {
  teamId: string;
  userId: string;
  ownerRole: "coach" | "student";
  canManage: boolean;
  canAssign: boolean;
  members: TeamRosterMember[];
}

const ALL_NON_COACHES_TARGET = "all-non-coaches";

function localDateTimeToIso(value: string) {
  return value ? new Date(value).toISOString() : null;
}

function dueLabel(value: string | null) {
  if (!value) return "No due date";
  const date = new Date(value);
  return `${date.toLocaleDateString()}${date.getHours() || date.getMinutes() ? ` at ${date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}`;
}

export function TeamQuizAssignments({ teamId, userId, ownerRole, canManage, canAssign, members }: TeamQuizAssignmentsProps) {
  const { confirm } = useSiteDialog();
  const [assignments, setAssignments] = useState<TeamAssignedQuiz[]>([]);
  const [memberAssignments, setMemberAssignments] = useState<TeamMemberAssignmentStats[]>([]);
  const [availableQuizzes, setAvailableQuizzes] = useState<Quiz[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const studentMembers = members.filter((member) => member.role === "student");
  const nonCoachMembers = members.filter((member) =>
    member.role === "student" || (member.role === "owner" && ownerRole === "student"));
  const [dueAt, setDueAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [assigned, available, memberAssigned] = await Promise.all([
      listTeamAssignedQuizzes(teamId, userId),
      canAssign ? listAssignableQuizzes(userId, teamId) : Promise.resolve([]),
      listTeamMemberAssignmentStats(teamId),
    ]);
    setAssignments(assigned);
    setMemberAssignments(memberAssigned);
    setAvailableQuizzes(available.filter((quiz) => !assigned.some((item) => item.quiz.id === quiz.id)));
    setSelectedQuizId((current) => available.some((quiz) =>
      quiz.id === current && !assigned.some((item) => item.quiz.id === quiz.id))
      ? current
      : available.find((quiz) => !assigned.some((item) => item.quiz.id === quiz.id))?.id ?? "");
    const firstStudentId = members.find((member) => member.role === "student")?.user_id;
    const hasNonCoachMembers = members.some((member) =>
      member.role === "student" || (member.role === "owner" && ownerRole === "student"));
    setSelectedUserId((current) => hasNonCoachMembers
      && (current === ALL_NON_COACHES_TARGET || members.some((member) => member.user_id === current && member.role === "student"))
      ? current
      : firstStudentId ?? (hasNonCoachMembers ? ALL_NON_COACHES_TARGET : ""));
  }, [canAssign, members, ownerRole, teamId, userId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void reload().catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load assigned quizzes.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [reload]);

  async function handleAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedQuizId || !nonCoachMembers.length || !selectedUserId
      || (selectedUserId === ALL_NON_COACHES_TARGET
        ? !nonCoachMembers.length
        : !studentMembers.some((member) => member.user_id === selectedUserId))) {
      setError("Choose a published quiz and a student on this team.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    let assignmentSaved = false;
    try {
      const assignedToAll = selectedUserId === ALL_NON_COACHES_TARGET;
      const targetCount = assignedToAll
        ? await assignQuizToAllStudents(teamId, selectedQuizId, localDateTimeToIso(dueAt))
        : 1;
      if (!assignedToAll) {
        await assignQuizToMember(teamId, selectedQuizId, selectedUserId, localDateTimeToIso(dueAt));
      }
      assignmentSaved = true;
      setDueAt("");
      try {
        await reload();
      } catch (reloadError) {
        const reloadMessage = reloadError instanceof Error ? reloadError.message : "Could not reload team assignments.";
        setError(`The quiz was assigned, but the team list could not be refreshed: ${reloadMessage}`);
        return;
      }
      setNotice(assignedToAll
        ? `Quiz assigned to all ${targetCount} non-coach team members. Email notifications are queued for the Google Apps Script.`
        : "Quiz assigned. An email notification is queued for the Google Apps Script.");
    } catch (assignError) {
      setError(assignmentSaved
        ? `The quiz was assigned, but the assignment list could not be refreshed: ${assignError instanceof Error ? assignError.message : "Please refresh the page."}`
        : assignError instanceof Error ? assignError.message : "Could not assign this quiz.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(quizId: string, title: string) {
    if (!await confirm(`Remove "${title}" from this team’s assigned quizzes? Existing quiz attempts are not deleted.`, {
      title: "Remove team assignment?",
      confirmLabel: "Remove",
      cancelLabel: "Cancel",
      destructive: true,
    })) return;
    setBusy(true);
    setError(null);
    try {
      await removeQuizAssignment(teamId, quizId);
      await reload();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Could not remove this assignment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMemberAssignment(assignmentId: string) {
    if (!await confirm("Remove this assigned quiz? Completed attempts will remain in the team’s history.", {
      title: "Remove assigned quiz?",
      confirmLabel: "Remove",
      cancelLabel: "Cancel",
      destructive: true,
    })) return;
    setBusy(true);
    setError(null);
    try {
      await removeQuizMemberAssignment(assignmentId);
      await reload();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Could not remove this assignment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel account-panel team-assigned-quizzes">
      <div className="panel-heading">
        <div><span className="eyebrow">{canManage ? "Coach tools" : "Team practice"}</span><h2>Assigned quizzes</h2></div>
        <span className="security-icon"><BookOpen size={18} aria-hidden="true" /></span>
      </div>
      {error && <ErrorDialog message={error} />}
      {notice && <p className="notice notice-success" role="status">{notice}</p>}

      {canAssign && (
        <form className="team-assign-quiz-form" onSubmit={(event) => void handleAssign(event)}>
          <label className="field">
            <span>Published quiz</span>
            <select value={selectedQuizId} onChange={(event) => setSelectedQuizId(event.target.value)} disabled={availableQuizzes.length === 0}>
              {availableQuizzes.length
                ? availableQuizzes.map((quiz) => (
                  <option value={quiz.id} key={quiz.id}>{quiz.title} · {quiz.program}</option>
                ))
                : <option value="">No quizzes available to assign</option>}
            </select>
          </label>
          <label className="field">
            <span>Assign to</span>
            <select value={selectedUserId} onChange={(event) => setSelectedUserId(event.target.value)} disabled={!nonCoachMembers.length}>
              {nonCoachMembers.length > 0 && <option value={ALL_NON_COACHES_TARGET}>All non-coach team members</option>}
              {studentMembers.map((member) => (
                <option key={member.user_id} value={member.user_id}>{member.profile?.display_name ?? "Team student"}</option>
              ))}
              {!nonCoachMembers.length && <option value="">No non-coach team members</option>}
            </select>
          </label>
          <label className="field">
            <span>Due date <small>optional</small></span>
            <input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
          </label>
          <button className="button button-primary" type="submit" disabled={busy || !selectedQuizId || !selectedUserId || !nonCoachMembers.length}>
            {busy ? "Assigning…" : "Assign quiz"} <ArrowRight size={15} aria-hidden="true" />
          </button>
          {(!availableQuizzes.length || !nonCoachMembers.length) && (
            <p className="field-hint">{!nonCoachMembers.length
              ? "A team needs at least one non-coach member before a quiz can be assigned."
              : <>Only published public quizzes and published quizzes you created can be assigned. <Link to="/quizzes">Open quiz library</Link>.</>}</p>
          )}
        </form>
      )}

      {loading ? (
        <p className="team-empty">Loading assigned quizzes…</p>
      ) : assignments.length ? (
        <div className="team-assignment-list">
          {assignments.map(({ quiz, due_at, attempts }) => (
            <article className="team-assignment-row" key={quiz.id}>
              <span className="team-card-icon"><BookOpen size={18} aria-hidden="true" /></span>
              <div className="team-assignment-copy">
                <Link to={`/quizzes/${quiz.id}`}>{quiz.title}</Link>
                <span>{quiz.program} · {quiz.category}</span>
                <span className="team-assignment-due"><CalendarClock size={13} aria-hidden="true" /> {dueLabel(due_at)}</span>
                {attempts.count > 0 && (
                  <span>{attempts.count} completed attempt{attempts.count === 1 ? "" : "s"}{attempts.latestScore !== null ? ` · Latest ${attempts.latestScore}%` : ""}</span>
                )}
              </div>
              <Link className="button button-secondary button-small" to={`/quizzes/${quiz.id}`}>
                {attempts.count ? "Practice" : "Start"} <ArrowRight size={13} aria-hidden="true" />
              </Link>
              {canManage && (
                <button
                  className="icon-button quiz-delete-button"
                  type="button"
                  aria-label={`Remove ${quiz.title} assignment`}
                  disabled={busy}
                  onClick={() => void handleRemove(quiz.id, quiz.title)}
                ><Trash2 size={15} aria-hidden="true" /></button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="team-empty">
          <p>{canManage
            ? "No quizzes are assigned to this team yet. Publish a quiz and assign it to get started."
            : "Your coach hasn’t assigned any quizzes to this team yet."}</p>
        </div>
      )}
      {!loading && memberAssignments.length > 0 && (
        <div className="team-member-assignment-results">
          <h3>Individual assignments</h3>
          {memberAssignments.map((assignment) => (
            <article className="team-assignment-row" key={assignment.assignment_id}>
              <span className="team-card-icon"><BookOpen size={18} aria-hidden="true" /></span>
              <div className="team-assignment-copy">
                <Link to={`/quizzes/${assignment.quiz_id}`}>{assignment.quiz_title}</Link>
                <span>{assignment.program} · {assignment.category} · Assigned to {assignment.member_display_name}</span>
                <span className="team-assignment-due"><CalendarClock size={13} aria-hidden="true" /> {dueLabel(assignment.due_at)}</span>
                <span>{assignment.attempt_count} completed · {assignment.average_score === null
                  ? "No score yet"
                  : `Average ${Math.round(assignment.average_score)}% · Best ${assignment.best_score ?? 0}% · Latest ${assignment.latest_score ?? 0}% · ${assignment.correct_answers} correct`}</span>
              </div>
              <Link className="button button-secondary button-small" to={`/quizzes/${assignment.quiz_id}`}>
                {assignment.attempt_count ? "Practice" : "Start"} <ArrowRight size={13} aria-hidden="true" />
              </Link>
              {canManage && (
                <button className="icon-button quiz-delete-button" type="button" aria-label={`Remove ${assignment.quiz_title} assignment`} disabled={busy} onClick={() => void handleRemoveMemberAssignment(assignment.assignment_id)}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
