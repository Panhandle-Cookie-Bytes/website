import { requireSupabase } from "../lib/supabase";
import type { QuizReportReason } from "../types/database";

export async function reportPublicQuiz(
  quizId: string,
  reason: QuizReportReason,
  details: string,
): Promise<void> {
  const { error } = await requireSupabase().rpc("report_public_quiz", {
    _quiz_id: quizId,
    _reason: reason,
    _details: details.trim(),
  });
  if (error) throw error;
}
