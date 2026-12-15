import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeCompetitionSeason,
  normalizeQuizSourceReferences,
} from "../src/utils/quizReferences";

describe("normalizeCompetitionSeason", () => {
  it("preserves creator-entered seasons without hardcoding competition years", () => {
    assert.equal(normalizeCompetitionSeason("  FTC 2026–2027  "), "FTC 2026–2027");
    assert.equal(normalizeCompetitionSeason("   "), null);
  });

  it("rejects oversized or control-character season values", () => {
    assert.throws(() => normalizeCompetitionSeason("s".repeat(81)), /80 characters/);
    assert.throws(() => normalizeCompetitionSeason("FTC\u0000season"), /control characters/);
  });
});

describe("normalizeQuizSourceReferences", () => {
  it("trims and preserves manual, section, page, and HTTPS source details", () => {
    assert.deepEqual(normalizeQuizSourceReferences([{
      source_title: " Official game manual ",
      section_reference: "  G.2 ",
      page_reference: " 14 ",
      source_url: " https://example.org/manual ",
    }]), [{
      source_title: "Official game manual",
      section_reference: "G.2",
      page_reference: "14",
      source_url: "https://example.org/manual",
    }]);
  });

  it("requires a title or a valid HTTPS source link", () => {
    assert.throws(() => normalizeQuizSourceReferences([{
      source_title: "",
      section_reference: "",
      page_reference: "",
      source_url: "",
    }]), /title or a source link/);
    for (const sourceUrl of ["http://example.org", "HTTPS://example.org", "not a URL"]) {
      assert.throws(() => normalizeQuizSourceReferences([{
        source_title: "Manual",
        section_reference: "",
        page_reference: "",
        source_url: sourceUrl,
      }]), /valid HTTPS link/);
    }
  });
});
