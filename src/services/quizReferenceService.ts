import { requireSupabase } from "../lib/supabase";
import type { QuizQuestionInput, QuizQuestionSource, QuizSourceReference } from "../types/database";
import { normalizeCompetitionSeason, normalizeQuizSourceReferences } from "../utils/quizReferences";

export async function getQuizContentReferences(quizId: string): Promise<{
  competitionSeason: string | null;
  sourceReferences: QuizQuestionSource[];
}> {
  const { data, error } = await requireSupabase().rpc("get_quiz_content_references", {
    _quiz_id: quizId,
  });
  if (error) throw error;
  const row = data[0];
  return {
    competitionSeason: row?.competition_season ?? null,
    sourceReferences: data.flatMap((source) => source.question_position !== null
      && (source.source_title || source.source_url)
      ? [{
        question_position: source.question_position,
        source_title: source.source_title ?? "",
        section_reference: source.section_reference ?? "",
        page_reference: source.page_reference ?? "",
        source_url: source.source_url ?? "",
      }]
      : []),
  };
}

export async function saveQuizContentReferences(
  quizId: string,
  season: string,
  questions: QuizQuestionInput[],
): Promise<void> {
  const sources: (QuizSourceReference & { question_position: number })[] = [];
  questions.forEach((question, index) => {
    const references = normalizeQuizSourceReferences(question.source_references);
    if (references.length > 5) {
      throw new Error(`Question ${index + 1} can have at most five source references.`);
    }
    sources.push(...references.map((reference) => ({
      ...reference,
      question_position: index + 1,
    })));
  });
  const { error } = await requireSupabase().rpc("set_quiz_content_references", {
    _quiz_id: quizId,
    _competition_season: normalizeCompetitionSeason(season),
    _sources: sources,
  });
  if (error) throw error;
}
