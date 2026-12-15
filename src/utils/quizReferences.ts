import type { QuizSourceReference } from "../types/database";

export function normalizeCompetitionSeason(value: string): string | null {
  const season = value.trim();
  if (season.length > 80 || /[\u0000-\u001f\u007f]/.test(season)) {
    throw new Error("Competition season must be 80 characters or fewer and contain no control characters.");
  }
  return season || null;
}

export function normalizeQuizSourceReferences(
  references: QuizSourceReference[],
): QuizSourceReference[] {
  return references.map((reference, index) => {
    const sourceTitle = reference.source_title.trim();
    const sectionReference = reference.section_reference.trim();
    const pageReference = reference.page_reference.trim();
    const sourceUrl = reference.source_url.trim();
    if (!sourceTitle && !sourceUrl) {
      throw new Error(`Source ${index + 1} needs a title or a source link.`);
    }
    if (sourceTitle.length > 160 || sectionReference.length > 120 || pageReference.length > 40) {
      throw new Error(`Source ${index + 1} exceeds a field length limit.`);
    }
    if (sourceUrl.length > 2048) {
      throw new Error(`Source ${index + 1} link must be 2048 characters or fewer.`);
    }
    if (sourceUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(sourceUrl);
      } catch {
        throw new Error(`Source ${index + 1} must use a valid HTTPS link.`);
      }
      if (parsedUrl.protocol !== "https:" || !sourceUrl.startsWith("https://")) {
        throw new Error(`Source ${index + 1} must use a valid HTTPS link.`);
      }
    }
    return {
      source_title: sourceTitle,
      section_reference: sectionReference,
      page_reference: pageReference,
      source_url: sourceUrl,
    };
  });
}
