import assert from "node:assert/strict";
import test from "node:test";
import { parseQuizQuestionRows } from "../src/utils/quizSpreadsheet";

const headers = [
  "Question",
  "Answer 1",
  "Answer 2",
  "Answer 3",
  "Answer 4",
  "Correct Answer",
  "Time Limit (Seconds)",
  "Points",
];

test("imports a four-answer question and defaults optional timer and points", () => {
  const [question] = parseQuizQuestionRows([
    headers.slice(0, 6),
    ["Which team builds robots?", "Team A", "Team B", "Team C", "Team D", "2"],
  ]);
  assert.equal(question.correct_index, 1);
  assert.equal(question.point_value, 1000);
  assert.equal(question.time_limit_seconds, 30);
});

test("accepts exact-answer keys, allowed times, and no-point questions", () => {
  const [question] = parseQuizQuestionRows([
    headers,
    ["Pick the green answer", "red", "blue", "yellow", "green", "green", "60", "0"],
    ["Pick the red answer", "red", "blue", "yellow", "green", "red", "20", "1000"],
  ]);
  assert.equal(question.correct_index, 3);
  assert.equal(question.point_value, 0);
  assert.equal(question.time_limit_seconds, 60);
});

test("allows multiple doubled questions and rejects malformed rows", () => {
  assert.throws(
    () => parseQuizQuestionRows([headers, ["Question", "A", "B", "C", "D", "1", "15", "1000"]]),
    /time must be 10, 20, 30, 45, or 60/,
  );
  const multipleDoublePoints = parseQuizQuestionRows([
    headers,
    ["First", "A", "B", "C", "D", "1", "20", "2000"],
    ["Second", "A", "B", "C", "D", "1", "20", "2000"],
  ]);
  assert.equal(multipleDoublePoints.length, 2);
  assert.ok(multipleDoublePoints.every((question) => question.point_value === 2000));
  assert.throws(
    () => parseQuizQuestionRows([
      headers,
      ["Only", "A", "B", "C", "D", "1", "20", "0"],
    ]),
    /At least one question must award points/,
  );
});
