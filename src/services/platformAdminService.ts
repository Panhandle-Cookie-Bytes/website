import { requireSupabase } from "../lib/supabase";
import type {
  PlatformAdminQuiz,
  PlatformAdminQuizReport,
  PlatformAdminStats,
  PlatformAdminTeam,
  PlatformAdminUser,
  QuizReportStatus,
} from "../types/database";

const PAGE_SIZE = 50;

export async function getPlatformAdminStats(): Promise<PlatformAdminStats> {
  const { data, error } = await requireSupabase().rpc("platform_admin_stats");
  if (error) throw error;
  const stats = data[0];
  if (!stats) throw new Error("Platform statistics could not be loaded.");
  return stats;
}

export async function listPlatformAdminUsers(search: string): Promise<PlatformAdminUser[]> {
  const { data, error } = await requireSupabase().rpc("platform_admin_users", {
    _search: search.trim() || null,
    _limit: PAGE_SIZE,
    _offset: 0,
  });
  if (error) throw error;
  return data;
}

export async function listPlatformAdminTeams(search: string): Promise<PlatformAdminTeam[]> {
  const { data, error } = await requireSupabase().rpc("platform_admin_teams", {
    _search: search.trim() || null,
    _limit: PAGE_SIZE,
    _offset: 0,
  });
  if (error) throw error;
  return data;
}

export async function listPlatformAdminQuizzes(search: string): Promise<PlatformAdminQuiz[]> {
  const { data, error } = await requireSupabase().rpc("platform_admin_public_quizzes", {
    _search: search.trim() || null,
    _limit: PAGE_SIZE,
    _offset: 0,
  });
  if (error) throw error;
  return data;
}

export async function listPlatformAdminReports(status: "all" | QuizReportStatus): Promise<PlatformAdminQuizReport[]> {
  const { data, error } = await requireSupabase().rpc("platform_admin_reports", {
    _status: status,
    _limit: PAGE_SIZE,
    _offset: 0,
  });
  if (error) throw error;
  return data;
}

export async function reviewQuizReport(
  reportId: string,
  status: QuizReportStatus,
  resolutionNote: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("platform_admin_review_quiz_report", {
    _report_id: reportId,
    _status: status,
    _resolution_note: resolutionNote.trim(),
  });
  if (error) throw error;
}

export async function removePublicQuiz(quizId: string, reason: string): Promise<void> {
  const { error } = await requireSupabase().rpc("platform_admin_remove_public_quiz", {
    _quiz_id: quizId,
    _reason: reason.trim(),
  });
  if (error) throw error;
}

export async function restoreModeratedQuiz(quizId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("platform_admin_restore_quiz", {
    _quiz_id: quizId,
  });
  if (error) throw error;
}

export async function moderateAccount(
  userId: string,
  action: "suspend" | "reinstate",
  reason: string,
): Promise<void> {
  const { data, error } = await requireSupabase().functions.invoke("moderate-account", {
    body: { userId, action, reason: reason.trim() },
  });

  if (error) {
    let message = error.message;
    if ("context" in error && error.context instanceof Response) {
      const payload = await error.context.clone().json().catch(() => null) as { error?: unknown } | null;
      if (payload && typeof payload.error === "string") message = payload.error;
    }
    throw new Error(message);
  }
  if (typeof data !== "object" || data === null || !("updated" in data) || data.updated !== true) {
    throw new Error("The account moderation action was not confirmed by the server.");
  }
}
