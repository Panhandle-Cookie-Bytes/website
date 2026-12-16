import { strFromU8, unzipSync } from "fflate";
import type { QuizQuestionInput } from "../types/database";

const REQUIRED_HEADERS = ["question", "answer 1", "answer 2", "answer 3", "answer 4", "correct answer"];
const ALLOWED_TIMES = [10, 20, 30, 45, 60];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;

function getXmlDocument(source: string, label: string): Document {
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (document.querySelector("parsererror")) throw new Error(`The workbook ${label} is malformed.`);
  return document;
}

function columnIndex(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0].toUpperCase();
  if (!letters) throw new Error("The workbook contains a cell with an invalid address.");
  let value = 0;
  for (const letter of letters) {
    value = value * 26 + letter.charCodeAt(0) - 64;
    if (value > 64) throw new Error("The worksheet contains too many columns.");
  }
  return value - 1;
}

function validateArchiveSize(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const firstPossibleOffset = Math.max(0, data.byteLength - 22 - 0xffff);
  let endOffset = -1;
  for (let offset = data.byteLength - 22; offset >= firstPossibleOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50
      && offset + 22 + view.getUint16(offset + 20, true) === data.byteLength) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error("The .xlsx file could not be opened. Check that it is a valid Excel workbook.");

  const entryCount = view.getUint16(endOffset + 10, true);
  const directorySize = view.getUint32(endOffset + 12, true);
  const directoryOffset = view.getUint32(endOffset + 16, true);
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff
    || directoryOffset + directorySize > endOffset) {
    throw new Error("ZIP64 or malformed workbooks are not supported.");
  }

  let cursor = directoryOffset;
  let uncompressedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > data.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("The workbook contains an invalid ZIP directory.");
    }
    const fileSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    if (fileSize === 0xffffffff) throw new Error("ZIP64 workbooks are not supported.");
    uncompressedBytes += fileSize;
    if (uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("The workbook expands beyond the 20 MB import limit.");
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  if (cursor !== directoryOffset + directorySize) {
    throw new Error("The workbook contains an invalid ZIP directory.");
  }
}

function normalizedTarget(target: string): string {
  const pieces: string[] = [];
  for (const piece of target.replace(/\\/g, "/").split("/")) {
    if (!piece || piece === ".") continue;
    if (piece === "..") {
      if (!pieces.length) throw new Error("The workbook has an invalid worksheet path.");
      pieces.pop();
    } else {
      pieces.push(piece);
    }
  }
  const path = target.startsWith("/") ? pieces.join("/") : ["xl", ...pieces].join("/");
  if (!/^xl\/worksheets\/[^/]+\.xml$/i.test(path)) {
    throw new Error("The workbook’s first sheet could not be located.");
  }
  return path;
}

function firstWorksheetPath(files: Record<string, Uint8Array>): string {
  const workbookBytes = files["xl/workbook.xml"];
  const relationshipsBytes = files["xl/_rels/workbook.xml.rels"];
  if (!workbookBytes || !relationshipsBytes) throw new Error("Choose a valid .xlsx workbook.");

  const workbook = getXmlDocument(strFromU8(workbookBytes), "sheet list");
  const relationships = getXmlDocument(strFromU8(relationshipsBytes), "relationships");
  const firstSheet = workbook.querySelector("sheets sheet");
  const relationshipId = firstSheet?.getAttribute("r:id");
  if (!relationshipId) throw new Error("The workbook does not contain a readable worksheet.");

  const relationship = [...relationships.querySelectorAll("Relationship")]
    .find((item) => item.getAttribute("Id") === relationshipId);
  const target = relationship?.getAttribute("Target");
  if (!target) throw new Error("The workbook’s first sheet could not be located.");
  return normalizedTarget(target);
}

function sharedStrings(files: Record<string, Uint8Array>): string[] {
  const bytes = files["xl/sharedStrings.xml"];
  if (!bytes) return [];
  const document = getXmlDocument(strFromU8(bytes), "shared strings");
  return [...document.querySelectorAll("sst > si")]
    .map((item) => [...item.querySelectorAll("t")].map((text) => text.textContent ?? "").join(""));
}

function worksheetRows(
  worksheetBytes: Uint8Array,
  strings: string[],
): string[][] {
  const document = getXmlDocument(strFromU8(worksheetBytes), "worksheet");
  return [...document.querySelectorAll("sheetData > row")]
    .filter((row) => row.getAttribute("hidden") !== "1")
    .map((row) => {
      const cells: string[] = [];
      for (const cell of row.querySelectorAll("c")) {
        if (cell.querySelector("f")) throw new Error("Formula cells are not supported; use plain text and values.");
        const address = cell.getAttribute("r");
        if (!address) throw new Error("The worksheet contains a cell with an invalid address.");
        const index = columnIndex(address);
        const value = cell.querySelector("v")?.textContent ?? "";
        const cellType = cell.getAttribute("t");
        if (cellType === "s") {
          const sharedValue = strings[Number(value)];
          if (sharedValue === undefined) throw new Error("The workbook contains an invalid shared-string reference.");
          cells[index] = sharedValue;
        } else if (cellType === "inlineStr") {
          cells[index] = [...cell.querySelectorAll("is t")]
            .map((text) => text.textContent ?? "")
            .join("");
        } else {
          cells[index] = value;
        }
      }
      return cells;
    });
}

function cell(row: string[], headers: Map<string, number>, name: string): string {
  const index = headers.get(name);
  return index === undefined ? "" : (row[index] ?? "").trim();
}

export function parseQuizQuestionRows(rows: string[][]): QuizQuestionInput[] {
  const headerRowIndex = rows.findIndex((row) => row.some((value) => value.trim()));
  if (headerRowIndex < 0) throw new Error("The worksheet is empty.");
  const headers = new Map<string, number>();
  rows[headerRowIndex].forEach((value, index) => {
    const header = value.trim().toLowerCase();
    if (!header) return;
    if (headers.has(header)) throw new Error(`The "${value.trim()}" column appears more than once.`);
    headers.set(header, index);
  });
  const missingHeaders = REQUIRED_HEADERS.filter((header) => !headers.has(header));
  if (missingHeaders.length) {
    throw new Error(`Add these required columns to the first row: ${missingHeaders.join(", ")}.`);
  }

  const questions: QuizQuestionInput[] = [];
  for (const [rowIndex, row] of rows.slice(headerRowIndex + 1).entries()) {
    if (!row.some((value) => value.trim())) continue;
    const questionNumber = rowIndex + 1;
    const prompt = cell(row, headers, "question");
    const options = [1, 2, 3, 4].map((index) => cell(row, headers, `answer ${index}`));
    const correctAnswer = cell(row, headers, "correct answer");
    const rawTime = cell(row, headers, "time limit (seconds)");
    const rawPoints = cell(row, headers, "points");
    const time = rawTime ? Number(rawTime) : 30;
    const points = rawPoints ? Number(rawPoints) : 1000;

    if (!prompt || prompt.length > 500) throw new Error(`Question ${questionNumber}: enter a question (500 characters max).`);
    if (options.some((option) => !option || option.length > 200)) {
      throw new Error(`Question ${questionNumber}: provide all four answers (200 characters max each).`);
    }
    if (!ALLOWED_TIMES.includes(time)) {
      throw new Error(`Question ${questionNumber}: time must be 10, 20, 30, 45, or 60 seconds.`);
    }
    if (![0, 1000, 2000].includes(points)) {
      throw new Error(`Question ${questionNumber}: points must be 0, 1000, or 2000.`);
    }
    const matchingAnswers = options.flatMap((option, index) =>
      option.toLowerCase() === correctAnswer.toLowerCase() ? [index] : []);
    const answerIndex = /^[1-4]$/.test(correctAnswer)
      ? Number(correctAnswer) - 1
      : matchingAnswers.length === 1 ? matchingAnswers[0] : -1;
    if (answerIndex < 0 || !correctAnswer) {
      throw new Error(`Question ${questionNumber}: correct answer must be 1–4 or match an answer exactly.`);
    }

    questions.push({
      question_type: "multiple_choice",
      prompt,
      options,
      correct_index: answerIndex,
      correct_indices: [answerIndex],
      explanation: "",
      source_references: [],
      image_path: null,
      image_url: null,
      point_value: points,
      time_limit_seconds: time,
    });
    if (questions.length > 50) throw new Error("A quiz can contain no more than 50 questions.");
  }

  if (!questions.length) throw new Error("Add at least one question below the header row.");
  if (questions.filter((question) => question.point_value === 2000).length > 1) {
    throw new Error("Only one question can be doubled in a quiz.");
  }
  if (questions.every((question) => question.point_value === 0)) {
    throw new Error("At least one question must award points.");
  }
  return questions;
}

export async function importQuizSpreadsheet(file: File): Promise<QuizQuestionInput[]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Choose an .xlsx workbook.");
  if (file.size === 0 || file.size > MAX_FILE_BYTES) throw new Error("The workbook must be between 1 byte and 5 MB.");

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error("The workbook could not be read from this file.");
  }
  validateArchiveSize(bytes);

  let files: ReturnType<typeof unzipSync>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("The .xlsx file could not be opened. Check that it is a valid Excel workbook.");
  }
  const path = firstWorksheetPath(files);
  const worksheet = files[path];
  if (!worksheet) throw new Error("The workbook’s first worksheet could not be read.");
  return parseQuizQuestionRows(worksheetRows(worksheet, sharedStrings(files)));
}
