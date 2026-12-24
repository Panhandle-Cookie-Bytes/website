import { requireSupabase } from "../lib/supabase";
import type {
  Program,
  Quiz,
  QuizAnswerFeedback,
  QuizAttemptProgress,
  QuizAttemptResultRow,
  QuizAttemptStart,
  QuizAttemptSummary as QuizAttemptSummaryData,
  QuizEditorData,
  QuizQuestionInput,
  QuizStatus,
  QuizVisibility,
  TeamRole,
} from "../types/database";
import { getQuizMediaUrls } from "./quizMediaService";
import { getQuizContentReferences, saveQuizContentReferences } from "./quizReferenceService";

const QUIZ_COLUMNS = "id,created_by,title,description,program,category,competition_season,difficulty,visibility,status,allow_question_preview,team_id,tags,cover_image_path,default_question_time_seconds,randomize_questions,randomize_answers,show_explanations,allow_multiple_attempts,show_correct_answers,allow_public_duplication,allow_team_editing,created_at,updated_at";
const ASSIGNMENT_COLUMNS = "team_id,quiz_id,assigned_by,due_at,assigned_at";

export interface QuizChanges {
  title: string;
  description: string;
  program: Program;
  category: string;
  competition_season: string;
  difficulty: Quiz["difficulty"];
  visibility: QuizVisibility;
  status: QuizStatus;
  allow_question_preview: boolean;
  team_id: string | null;
  tags: string[];
  cover_image_path: string | null;
  default_question_time_seconds: number;
  randomize_questions: boolean;
  randomize_answers: boolean;
  show_explanations: boolean;
  allow_multiple_attempts: boolean;
  show_correct_answers: boolean;
  allow_public_duplication: boolean;
  allow_team_editing: boolean;
  questions: QuizQuestionInput[];
}

export interface QuizTeamAssignment {
  team_id: string;
  team_name: string;
  due_at: string | null;
  assigned_at: string;
  role: TeamRole;
}

export interface QuizListItem {
  quiz: Quiz;
  attempts: {
    count: number;
    bestScore: number | null;
    latestScore: number | null;
  };
  assignments: QuizTeamAssignment[];
}

export interface QuizManagementStats {
  attempt_count: number;
  completed_count: number;
  average_score: number | null;
  best_score: number | null;
  question_count: number;
  favorite_count: number;
}

export interface TeamAssignedQuiz {
  quiz: Quiz;
  due_at: string | null;
  assigned_at: string;
  attempts: {
    count: number;
    bestScore: number | null;
    latestScore: number | null;
  };
}

export interface QuizAttemptSummary {
  score: number | null;
  finished_at: string | null;
  started_at: string;
}

export async function listQuizAttempts(quizId: string, userId: string): Promise<QuizAttemptSummary[]> {
  const { data, error } = await requireSupabase()
    .from("quiz_attempts")
    .select("score,finished_at,started_at")
    .eq("quiz_id", quizId)
    .eq("user_id", userId)
    .order("started_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function listAccessibleQuizzes(userId: string): Promise<QuizListItem[]> {
  const client = requireSupabase();
  const { data: quizzes, error: quizzesError } = await client
    .from("quizzes")
    .select(QUIZ_COLUMNS)
    .order("updated_at", { ascending: false });
  if (quizzesError) throw quizzesError;
  if (!quizzes.length) return [];

  const quizIds = quizzes.map(({ id }) => id);
  const { data: memberships, error: membershipsError } = await client
    .from("team_members")
    .select("team_id,role")
    .eq("user_id", userId);
  if (membershipsError) throw membershipsError;

  const { data: attempts, error: attemptsError } = await client
    .from("quiz_attempts")
    .select("quiz_id,score,started_at")
    .eq("user_id", userId)
    .in("quiz_id", quizIds)
    .order("started_at", { ascending: false });
  if (attemptsError) throw attemptsError;

  const teamIds = memberships.map(({ team_id }) => team_id);
  const { data: rawAssignments, error: assignmentsError } = teamIds.length
    ? await client
      .from("team_quiz_assignments")
      .select(ASSIGNMENT_COLUMNS)
      .in("team_id", teamIds)
      .in("quiz_id", quizIds)
    : { data: [], error: null };
  if (assignmentsError) throw assignmentsError;

  const assignmentTeamIds = [...new Set(rawAssignments.map(({ team_id }) => team_id))];
  const { data: teams, error: teamsError } = assignmentTeamIds.length
    ? await client.from("teams").select("id,name").in("id", assignmentTeamIds)
    : { data: [], error: null };
  if (teamsError) throw teamsError;

  const teamNames = new Map(teams.map(({ id, name }) => [id, name]));
  const teamRoles = new Map(memberships.map(({ team_id, role }) => [team_id, role]));
  const attemptsByQuiz = new Map<string, typeof attempts>();
  for (const attempt of attempts) {
    const quizAttempts = attemptsByQuiz.get(attempt.quiz_id) ?? [];
    quizAttempts.push(attempt);
    attemptsByQuiz.set(attempt.quiz_id, quizAttempts);
  }
  const assignmentsByQuiz = new Map<string, QuizTeamAssignment[]>();
  for (const assignment of rawAssignments) {
    const quizAssignments = assignmentsByQuiz.get(assignment.quiz_id) ?? [];
    quizAssignments.push({
      team_id: assignment.team_id,
      team_name: teamNames.get(assignment.team_id) ?? "Team",
      due_at: assignment.due_at,
      assigned_at: assignment.assigned_at,
      role: teamRoles.get(assignment.team_id) ?? "student",
    });
    assignmentsByQuiz.set(assignment.quiz_id, quizAssignments);
  }

  return quizzes.map((quiz) => {
    const quizAttempts = attemptsByQuiz.get(quiz.id) ?? [];
    const scores = quizAttempts.flatMap(({ score }) => score === null ? [] : [score]);
    return {
      quiz,
      attempts: {
        count: scores.length,
        bestScore: scores.length ? Math.max(...scores) : null,
        latestScore: scores[0] ?? null,
      },
      assignments: assignmentsByQuiz.get(quiz.id) ?? [],
    };
  });
}

export async function getQuiz(quizId: string): Promise<Quiz> {
  const { data, error } = await requireSupabase()
    .from("quizzes")
    .select(QUIZ_COLUMNS)
    .eq("id", quizId)
    .single();
  if (error) throw error;
  return data;
}

export async function getQuizEditor(quizId: string): Promise<QuizEditorData> {
  const [editorResult, quiz, references] = await Promise.all([
    requireSupabase().rpc("get_quiz_editor", { _quiz_id: quizId }),
    getQuiz(quizId),
    getQuizContentReferences(quizId),
  ]);
  const { data, error } = editorResult;
  if (error) throw error;
  const firstRow = data[0];
  if (!firstRow) throw new Error("This quiz could not be found or you do not have permission to edit it.");
  const imageUrls = await getQuizMediaUrls(data.map((row) => row.image_path));
  return {
    quiz,
    questions: data.flatMap((row) => row.question_id && row.prompt && row.options && row.correct_option_index !== null
      ? [{
        question_type: row.question_type ?? "multiple_choice",
        prompt: row.prompt,
        options: row.options,
        correct_index: row.correct_option_index,
        correct_indices: row.correct_option_indices ?? [row.correct_option_index],
        explanation: row.explanation ?? "",
        source_references: references.sourceReferences
          .filter((source) => source.question_position === row.question_position)
          .map(({ question_position: _position, ...source }) => source),
        image_path: row.image_path,
        image_url: row.image_path ? imageUrls.get(row.image_path) ?? null : null,
        point_value: row.point_value ?? 1,
        time_limit_seconds: row.time_limit_seconds,
      }]
      : []),
  };
}

function quizRpcArguments(quizId: string, changes: QuizChanges) {
  return {
    _quiz_id: quizId,
    _title: changes.title,
    _description: changes.description,
    _program: changes.program,
    _category: changes.category,
    _difficulty: changes.difficulty,
    _visibility: changes.visibility,
    _status: changes.status,
    _allow_question_preview: changes.allow_question_preview,
    _team_id: changes.team_id,
    _tags: changes.tags,
    _cover_image_path: changes.cover_image_path,
    _default_question_time_seconds: changes.default_question_time_seconds,
    _randomize_questions: changes.randomize_questions,
    _randomize_answers: changes.randomize_answers,
    _show_explanations: changes.show_explanations,
    _allow_multiple_attempts: changes.allow_multiple_attempts,
    _show_correct_answers: changes.show_correct_answers,
    _allow_public_duplication: changes.allow_public_duplication,
    _allow_team_editing: changes.allow_team_editing,
    _questions: changes.questions.map(({ source_references: _sources, ...question }) => question),
  };
}

export async function createQuiz(changes: QuizChanges, quizId: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc("create_quiz", {
    ...quizRpcArguments(quizId, changes),
  });
  if (error) throw error;
  if (!data) throw new Error("The quiz was saved without an ID. Check your quiz list before retrying.");
  await saveQuizContentReferences(data, changes.competition_season, changes.questions);
  return data;
}

export async function updateQuiz(quizId: string, changes: QuizChanges): Promise<void> {
  const { error } = await requireSupabase().rpc("update_quiz", {
    ...quizRpcArguments(quizId, changes),
  });
  if (error) throw error;
  await saveQuizContentReferences(quizId, changes.competition_season, changes.questions);
}

export async function listFavoriteQuizzes(): Promise<Quiz[]> {
  const { data, error } = await requireSupabase().rpc("get_my_favorite_quizzes");
  if (error) throw error;
  return data;
}

export async function setQuizStatus(quizId: string, status: QuizStatus): Promise<void> {
  const { error } = await requireSupabase().rpc("set_quiz_status", {
    _quiz_id: quizId,
    _status: status,
  });
  if (error) throw error;
}

export async function duplicateQuiz(quizId: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc("duplicate_quiz", {
    _quiz_id: quizId,
  });
  if (error) throw error;
  if (!data) throw new Error("The duplicate quiz was not created. Check your quiz list before retrying.");
  return data;
}

export async function deleteQuiz(quizId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("delete_quiz", {
    _quiz_id: quizId,
  });
  if (error) throw error;
}

export async function getQuizManagementStats(quizId: string): Promise<QuizManagementStats> {
  const { data, error } = await requireSupabase().rpc("get_quiz_management_stats", {
    _quiz_id: quizId,
  });
  if (error) throw error;
  const stats = data[0];
  if (!stats) throw new Error("Quiz statistics could not be found.");
  return {
    ...stats,
    attempt_count: Number(stats.attempt_count),
    completed_count: Number(stats.completed_count),
    average_score: stats.average_score === null ? null : Number(stats.average_score),
    best_score: stats.best_score === null ? null : Number(stats.best_score),
    question_count: Number(stats.question_count),
    favorite_count: Number(stats.favorite_count),
  };
}

export async function startQuizAttempt(quizId: string): Promise<QuizAttemptStart[]> {
  const { data, error } = await requireSupabase().rpc("start_quiz_attempt", { _quiz_id: quizId });
  if (error) throw error;
  if (!data.length) throw new Error("This quiz does not have any available questions.");
  const imageUrls = await getQuizMediaUrls(data.map((question) => question.image_path));
  return data.map((question) => ({
    ...question,
    image_url: question.image_path ? imageUrls.get(question.image_path) ?? null : null,
  }));
}

export async function submitQuizAnswer(
  attemptId: string,
  questionId: string,
  selectedOptionIndices: number[],
): Promise<QuizAnswerFeedback> {
  const { data, error } = await requireSupabase().rpc("submit_quiz_answer", {
    _attempt_id: attemptId,
    _question_id: questionId,
    _selected_option_indices: selectedOptionIndices,
  });
  if (error) throw error;
  const feedback = data[0];
  if (!feedback) throw new Error("Your answer was not saved. Check this attempt before retrying.");
  return feedback;
}

export async function advanceQuizAttempt(attemptId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc("advance_quiz_attempt", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  if (!data) throw new Error("The quiz could not advance to the next question.");
  return data;
}

export async function getQuizAttemptProgress(attemptId: string): Promise<QuizAttemptProgress> {
  const { data, error } = await requireSupabase().rpc("get_quiz_attempt_progress", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  const progress = data[0];
  if (!progress) throw new Error("The quiz attempt could not be resumed.");
  if (progress.is_answered && progress.is_correct === null) {
    throw new Error("The saved answer feedback could not be loaded.");
  }
  return progress;
}

export async function getQuizAttemptResume(attemptId: string): Promise<QuizAttemptStart[]> {
  const { data, error } = await requireSupabase().rpc("get_quiz_attempt_resume", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  if (!data.length) throw new Error("The quiz attempt could not be resumed.");
  const imageUrls = await getQuizMediaUrls(data.map((question) => question.image_path));
  return data.map((question) => ({
    attempt_id: question.attempt_id,
    quiz_id: question.quiz_id,
    quiz_title: question.quiz_title,
    question_id: question.question_id,
    question_position: question.question_position,
    prompt: question.prompt,
    options: question.options,
    question_type: question.question_type,
    image_path: question.image_path,
    image_url: question.image_path ? imageUrls.get(question.image_path) ?? null : null,
    point_value: question.point_value,
    time_limit_seconds: question.time_limit_seconds,
    show_explanations: question.show_explanations,
    show_correct_answers: question.show_correct_answers,
  }));
}

export async function finalizeQuizAttempt(attemptId: string): Promise<QuizAttemptSummaryData> {
  const { data, error } = await requireSupabase().rpc("finalize_quiz_attempt", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  const summary = data[0];
  if (!summary) throw new Error("The quiz attempt could not be finalized.");
  return summary;
}

export async function getQuizAttemptSummary(attemptId: string): Promise<QuizAttemptSummaryData> {
  const { data, error } = await requireSupabase().rpc("get_quiz_attempt_summary", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  const summary = data[0];
  if (!summary) throw new Error("Completed quiz attempt not found.");
  return summary;
}

export async function getQuizAttemptResults(attemptId: string): Promise<QuizAttemptResultRow[]> {
  const { data, error } = await requireSupabase().rpc("get_quiz_attempt_results", {
    _attempt_id: attemptId,
  });
  if (error) throw error;
  if (!data.length) throw new Error("Completed quiz results could not be found.");
  const imageUrls = await getQuizMediaUrls(data.map((question) => question.image_path));
  return data.map((question) => ({
    ...question,
    image_url: question.image_path ? imageUrls.get(question.image_path) ?? null : null,
  }));
}

export async function listAssignableQuizzes(userId: string, teamId: string): Promise<Quiz[]> {
  const { data, error } = await requireSupabase()
    .from("quizzes")
    .select(QUIZ_COLUMNS)
    .eq("status", "published")
    .order("title", { ascending: true });
  if (error) throw error;
  return data.filter((quiz) => quiz.visibility === "public"
    || quiz.created_by === userId
    || (quiz.visibility === "team" && quiz.team_id === teamId));
}

export async function assignQuizToTeam(teamId: string, quizId: string, dueAt: string | null): Promise<void> {
  const { error } = await requireSupabase().rpc("assign_quiz_to_team", {
    _team_id: teamId,
    _quiz_id: quizId,
    _due_at: dueAt,
  });
  if (error) throw error;
}

export async function assignQuizToMember(
  teamId: string,
  quizId: string,
  userId: string,
  dueAt: string | null,
): Promise<string> {
  const { data, error } = await requireSupabase().rpc("assign_quiz_to_member", {
    _team_id: teamId,
    _quiz_id: quizId,
    _user_id: userId,
    _due_at: dueAt,
  });
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The assignment was not saved; check the team assignments before retrying.");
  return data;
}

export async function assignQuizToAllStudents(
  teamId: string,
  quizId: string,
  dueAt: string | null,
): Promise<number> {
  const { data, error } = await requireSupabase().rpc("assign_quiz_to_all_students", {
    _team_id: teamId,
    _quiz_id: quizId,
    _due_at: dueAt,
  });
  if (error) throw error;
  if (typeof data !== "number" || !Number.isInteger(data)) {
    throw new Error("The team assignments were not saved; check the assignment list before retrying.");
  }
  if (data < 1) throw new Error("This team has no students to assign the quiz to.");
  return data;
}

export async function removeQuizMemberAssignment(assignmentId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("remove_quiz_member_assignment", {
    _assignment_id: assignmentId,
  });
  if (error) throw error;
}

export async function removeQuizAssignment(teamId: string, quizId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("remove_quiz_assignment", {
    _team_id: teamId,
    _quiz_id: quizId,
  });
  if (error) throw error;
}

export async function listTeamAssignedQuizzes(
  teamId: string,
  userId: string,
): Promise<TeamAssignedQuiz[]> {
  const client = requireSupabase();
  const { data: assignments, error: assignmentsError } = await client
    .from("team_quiz_assignments")
    .select(ASSIGNMENT_COLUMNS)
    .eq("team_id", teamId)
    .order("assigned_at", { ascending: false });
  if (assignmentsError) throw assignmentsError;
  if (!assignments.length) return [];

  const quizIds = assignments.map(({ quiz_id }) => quiz_id);
  const [{ data: quizzes, error: quizzesError }, { data: attempts, error: attemptsError }] = await Promise.all([
    client.from("quizzes").select(QUIZ_COLUMNS).in("id", quizIds),
    client.from("quiz_attempts").select("quiz_id,score,started_at")
      .eq("user_id", userId).in("quiz_id", quizIds).order("started_at", { ascending: false }),
  ]);
  if (quizzesError) throw quizzesError;
  if (attemptsError) throw attemptsError;

  const quizzesById = new Map(quizzes.map((quiz) => [quiz.id, quiz]));
  const attemptsByQuiz = new Map<string, typeof attempts>();
  for (const attempt of attempts) {
    const quizAttempts = attemptsByQuiz.get(attempt.quiz_id) ?? [];
    quizAttempts.push(attempt);
    attemptsByQuiz.set(attempt.quiz_id, quizAttempts);
  }

  return assignments.flatMap((assignment) => {
    const quiz = quizzesById.get(assignment.quiz_id);
    if (!quiz) return [];
    const quizAttempts = attemptsByQuiz.get(quiz.id) ?? [];
    const scores = quizAttempts.flatMap(({ score }) => score === null ? [] : [score]);
    return [{
      quiz,
      due_at: assignment.due_at,
      assigned_at: assignment.assigned_at,
      attempts: {
        count: scores.length,
        bestScore: scores.length ? Math.max(...scores) : null,
        latestScore: scores[0] ?? null,
      },
    }];
  });
}
