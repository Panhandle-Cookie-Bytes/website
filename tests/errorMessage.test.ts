import assert from "node:assert/strict";
import test from "node:test";
import { getErrorMessage, loadNamedSection } from "../src/utils/errorMessage";

test("preserves messages from Supabase-shaped errors", () => {
  assert.equal(
    getErrorMessage({ code: "42703", message: "column quizzes.foo does not exist" }, "request failed"),
    "column quizzes.foo does not exist",
  );
});

test("adds the failed section name to load errors", async () => {
  await assert.rejects(
    loadNamedSection("Quiz data", async () => {
      throw { message: "permission denied" };
    }),
    /Quiz data: permission denied/,
  );
});
