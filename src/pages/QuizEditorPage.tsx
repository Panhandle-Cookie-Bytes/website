import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Eye,
  FileSpreadsheet,
  GripVertical,
  ImagePlus,
  Plus,
  Trash2,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { ErrorDialog, useErrorDialog } from "../components/ErrorDialog";
import { useSiteDialog } from "../components/SiteDialog";
import { FIRST_TOPIC_SUGGESTIONS, QUIZ_CATEGORIES, QUIZ_DIFFICULTIES } from "../content/quizTaxonomy";
import { createQuiz, getQuizEditor, updateQuiz, type QuizChanges } from "../services/quizService";
import { getQuizMediaUrls, uploadQuizImage } from "../services/quizMediaService";
import { canCreateQuizzes, listMyTeams } from "../services/teamService";
import { importQuizSpreadsheet } from "../utils/quizSpreadsheet";
import { getErrorMessage } from "../utils/errorMessage";
import type {
  Program,
  QuizQuestionInput,
  QuizQuestionType,
  QuizSourceReference,
  QuizStatus,
  QuizVisibility,
} from "../types/database";

const programs: Program[] = ["FLL", "FTC", "FRC", "General FIRST"];
const questionTypes: { value: QuizQuestionType; label: string }[] = [
  { value: "multiple_choice", label: "Multiple choice" },
  { value: "true_false", label: "True or false" },
  { value: "multiple_select", label: "Select all that apply" },
  { value: "image_multiple_choice", label: "Image-based multiple choice" },
  { value: "slide", label: "Information slide" },
];
const questionTimeOptions = [10, 20, 30, 45, 60];

type QuizTeam = Awaited<ReturnType<typeof listMyTeams>>[number];

function makeQuestion(): QuizQuestionInput {
  return {
    question_type: "multiple_choice",
    prompt: "",
    options: ["", "", "", ""],
    correct_index: 0,
    correct_indices: [0],
    explanation: "",
    source_references: [],
    image_path: null,
    image_url: null,
    point_value: 1000,
    time_limit_seconds: 30,
  };
}

function makeInitialForm(): QuizChanges {
  return {
    title: "",
    description: "",
    program: "FTC",
    category: QUIZ_CATEGORIES[0],
    competition_season: "",
    difficulty: "Intermediate",
    visibility: "private",
    status: "draft",
    allow_question_preview: false,
    team_id: null,
    tags: [],
    cover_image_path: null,
    default_question_time_seconds: 30,
    randomize_questions: false,
    randomize_answers: false,
    show_explanations: true,
    allow_multiple_attempts: true,
    show_correct_answers: true,
    allow_public_duplication: false,
    allow_team_editing: false,
    questions: [makeQuestion()],
  };
}

function snapshotForm(form: QuizChanges): string {
  return JSON.stringify({
    ...form,
    questions: form.questions.map(({ image_url: _imageUrl, ...question }) => question),
  });
}

function isSingleAnswerType(type: QuizQuestionType): boolean {
  return type !== "multiple_select" && type !== "slide";
}

export function QuizEditorPage() {
  const { quizId } = useParams();
  const isEditing = Boolean(quizId);
  const { confirm } = useSiteDialog();
  const { showError } = useErrorDialog();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState<QuizChanges>(makeInitialForm);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [teams, setTeams] = useState<QuizTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [createAllowed, setCreateAllowed] = useState<boolean | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dragIndex = useRef<number | null>(null);
  const draftQuizId = useRef(crypto.randomUUID());
  const activeQuizId = quizId ?? draftQuizId.current;
  const activeQuestion = form.questions[activeQuestionIndex];
  const currentSnapshot = snapshotForm(form);
  const hasUnsavedChanges = Boolean(savedSnapshot) && currentSnapshot !== savedSnapshot;

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (!user) {
      setCreateAllowed(false);
      setError("Sign in before creating or editing a quiz.");
      setLoading(false);
      return () => { active = false; };
    }

    void Promise.all([
      listMyTeams(user.id),
      quizId ? getQuizEditor(quizId) : canCreateQuizzes(),
    ]).then(async ([myTeams, editorOrPermission]) => {
      if (!active) return;
      setTeams(myTeams);
      if (typeof editorOrPermission === "boolean") {
        const initialForm = makeInitialForm();
        setCreateAllowed(editorOrPermission);
        setSavedSnapshot(snapshotForm(initialForm));
        return;
      }

      const editor = editorOrPermission;
      const loadedForm: QuizChanges = {
        ...makeInitialForm(),
        title: editor.quiz.title,
        description: editor.quiz.description,
        program: editor.quiz.program,
        category: editor.quiz.category,
        competition_season: editor.quiz.competition_season ?? "",
        difficulty: editor.quiz.difficulty,
        visibility: editor.quiz.visibility,
        status: editor.quiz.status,
        allow_question_preview: editor.quiz.allow_question_preview,
        team_id: editor.quiz.team_id,
        tags: editor.quiz.tags,
        cover_image_path: editor.quiz.cover_image_path,
        default_question_time_seconds: editor.quiz.default_question_time_seconds,
        randomize_questions: editor.quiz.randomize_questions,
        randomize_answers: editor.quiz.randomize_answers,
        show_explanations: editor.quiz.show_explanations,
        allow_multiple_attempts: editor.quiz.allow_multiple_attempts,
        show_correct_answers: editor.quiz.show_correct_answers,
        allow_public_duplication: editor.quiz.allow_public_duplication,
        allow_team_editing: editor.quiz.allow_team_editing,
        questions: editor.questions.length ? editor.questions : [makeQuestion()],
      };
      setForm(loadedForm);
      setCreateAllowed(true);
      const urls = await getQuizMediaUrls([loadedForm.cover_image_path]);
      if (!active) return;
      setCoverImageUrl(loadedForm.cover_image_path ? urls.get(loadedForm.cover_image_path) ?? null : null);
      setSavedSnapshot(snapshotForm(loadedForm));
    }).catch((loadError: unknown) => {
      if (!active) return;
      setError(getErrorMessage(loadError, "Could not load the quiz editor."));
      setCreateAllowed(false);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [quizId, user?.id]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedChanges]);

  function updateForm<K extends keyof QuizChanges>(key: K, value: QuizChanges[K]) {
    setForm((existing) => ({ ...existing, [key]: value }));
  }

  function toggleTopic(topic: string) {
    const selected = form.tags.includes(topic);
    if (!selected && form.tags.length >= 10) {
      showError("Use up to 10 tags, including suggested topics.");
      return;
    }
    updateForm("tags", selected ? form.tags.filter((tag) => tag !== topic) : [...form.tags, topic]);
  }

  function updateQuestion(index: number, changes: Partial<QuizQuestionInput>) {
    setForm((existing) => ({
      ...existing,
      questions: existing.questions.map((question, questionIndex) =>
        questionIndex === index ? { ...question, ...changes } : question),
    }));
  }

  function updateQuestionSource(
    questionIndex: number,
    sourceIndex: number,
    key: keyof QuizSourceReference,
    value: string,
  ) {
    const sources = [...form.questions[questionIndex].source_references];
    sources[sourceIndex] = { ...sources[sourceIndex], [key]: value };
    updateQuestion(questionIndex, { source_references: sources });
  }

  function updateOption(questionIndex: number, optionIndex: number, value: string) {
    const question = form.questions[questionIndex];
    updateQuestion(questionIndex, {
      options: question.options.map((option, index) => index === optionIndex ? value : option),
    });
  }

  function setCorrectChoice(questionIndex: number, optionIndex: number, selected: boolean) {
    const question = form.questions[questionIndex];
    const nextIndices = question.question_type === "multiple_select"
      ? selected
        ? [...new Set([...question.correct_indices, optionIndex])].sort((a, b) => a - b)
        : question.correct_indices.filter((index) => index !== optionIndex)
      : [optionIndex];
    updateQuestion(questionIndex, {
      correct_indices: nextIndices,
      correct_index: nextIndices[0] ?? 0,
    });
  }

  function changeQuestionType(index: number, questionType: QuizQuestionType) {
    const question = form.questions[index];
    const options = questionType === "slide"
      ? [question.options[0] ?? ""]
      : questionType === "true_false"
      ? ["True", "False"]
      : question.question_type === "true_false" || question.question_type === "slide"
        ? ["", "", "", ""]
        : question.options;
    const correctIndices = questionType === "slide"
      ? []
      : questionType === "multiple_select"
      ? question.correct_indices
      : [question.correct_indices[0] ?? 0];
    updateQuestion(index, {
      question_type: questionType,
      options,
      correct_indices: correctIndices,
      correct_index: correctIndices[0] ?? 0,
      point_value: questionType === "slide" ? 0 : question.point_value === 0 ? 1000 : question.point_value,
    });
  }

  function moveQuestion(index: number, target: number) {
    if (target < 0 || target >= form.questions.length || target === index) return;
    setForm((existing) => {
      const questions = [...existing.questions];
      const [moved] = questions.splice(index, 1);
      questions.splice(target, 0, moved);
      return { ...existing, questions };
    });
    setActiveQuestionIndex((current) => {
      if (current === index) return target;
      if (index < current && target >= current) return current - 1;
      if (index > current && target <= current) return current + 1;
      return current;
    });
  }

  function duplicateQuestion(index: number) {
    if (form.questions.length >= 50) return;
    const question = form.questions[index];
    setForm((existing) => ({
      ...existing,
      questions: [
        ...existing.questions.slice(0, index + 1),
        {
          ...question,
          options: [...question.options],
          correct_indices: [...question.correct_indices],
          source_references: question.source_references.map((source) => ({ ...source })),
        },
        ...existing.questions.slice(index + 1),
      ],
    }));
    setActiveQuestionIndex(index + 1);
  }

  function removeQuestion(index: number) {
    if (form.questions.length <= 1) return;
    setForm((existing) => ({
      ...existing,
      questions: existing.questions.filter((_, questionIndex) => questionIndex !== index),
    }));
    setActiveQuestionIndex((current) => current > index
      ? current - 1
      : current === index
        ? Math.min(index, form.questions.length - 2)
        : current);
  }

  function addQuestion() {
    if (form.questions.length >= 50) return;
    setForm((existing) => ({ ...existing, questions: [...existing.questions, makeQuestion()] }));
    setActiveQuestionIndex(form.questions.length);
  }

  function handleDrop(event: DragEvent<HTMLElement>, target: number) {
    event.preventDefault();
    if (dragIndex.current !== null) moveQuestion(dragIndex.current, target);
    dragIndex.current = null;
  }

  async function handleUpload(file: File | undefined, questionIndex?: number) {
    if (!file || !user) return;
    setError(null);
    setUploadingMedia(true);
    try {
      const path = await uploadQuizImage(user.id, activeQuizId, file);
      const urls = await getQuizMediaUrls([path]);
      const url = urls.get(path);
      if (!url) throw new Error("The uploaded image could not be opened.");
      if (questionIndex === undefined) {
        updateForm("cover_image_path", path);
        setCoverImageUrl(url);
      } else {
        updateQuestion(questionIndex, { image_path: path, image_url: url });
      }
    } catch (uploadError) {
      showError(getErrorMessage(uploadError, "Could not upload this image."));
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleCancel() {
    if (hasUnsavedChanges && !await confirm("Discard your unsaved quiz changes?", {
      title: "Discard changes?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      destructive: true,
    })) return;
    navigate("/quizzes");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      showError("Sign in before saving a quiz.");
      return;
    }
    if (!form.title.trim() || !form.category.trim()) {
      showError("Add a quiz title and category before saving.");
      return;
    }
    if (form.visibility === "team" && !form.team_id) {
      showError("Choose a team before making this quiz team-only.");
      return;
    }
    if (form.tags.length > 10 || form.tags.some((tag) => tag.length > 30)) {
      showError("Use up to 10 tags, each no longer than 30 characters.");
      return;
    }
    if (form.questions.length < 1 || form.questions.length > 50) {
      showError("A quiz must have between 1 and 50 questions.");
      return;
    }
    const cleanedQuestions = form.questions.map((question) => {
      const correctIndices = [...new Set(question.correct_indices)].sort((a, b) => a - b);
      return {
        ...question,
        prompt: question.prompt.trim(),
        options: question.options.map((option) => option.trim()),
        correct_index: correctIndices[0] ?? 0,
        correct_indices: correctIndices,
        explanation: question.explanation.trim(),
        time_limit_seconds: question.time_limit_seconds ?? 30,
      };
    });
    const invalidQuestionIndex = cleanedQuestions.findIndex((question) =>
      !question.prompt
      || question.prompt.length > 500
      || (question.question_type !== "slide" && (question.options.length < 2 || question.options.length > 6))
      || (question.question_type !== "slide" && question.options.some((option) => !option || option.length > 200))
      || (question.question_type !== "slide" && question.correct_indices.length < 1)
      || (question.question_type !== "slide" && isSingleAnswerType(question.question_type) && question.correct_indices.length !== 1)
      || (question.question_type !== "slide" && question.options.length > 0 && question.correct_indices.some((index) => index < 0 || index >= question.options.length))
      || (question.question_type === "true_false"
        && (question.options[0] !== "True" || question.options[1] !== "False"))
      || (question.question_type === "image_multiple_choice" && !question.image_path)
      || ![0, 1000, 2000].includes(question.point_value)
      || !questionTimeOptions.includes(question.time_limit_seconds)
      || question.explanation.length > 1000
      || (question.question_type === "slide"
        && (!question.prompt.trim() || !question.options[0]?.trim() || question.options[0].length > 2000)));
    if (invalidQuestionIndex !== -1) {
      showError(`Please complete question ${invalidQuestionIndex + 1}; check its choices, correct answer, points, and image.`);
      return;
    }
    if (cleanedQuestions.every((question) => question.point_value === 0)) {
      showError("At least one question must award points.");
      return;
    }

    const changes: QuizChanges = { ...form, questions: cleanedQuestions };
    setBusy(true);
    try {
      const savedQuizId = isEditing
        ? (await updateQuiz(activeQuizId, changes), activeQuizId)
        : await createQuiz(changes, activeQuizId);
      setSavedSnapshot(snapshotForm(changes));
      navigate(`/quizzes/${savedQuizId}`, { replace: true });
    } catch (saveError) {
      showError(getErrorMessage(saveError, "Could not save your quiz."));
    } finally {
      setBusy(false);
    }
  }

  async function handleSpreadsheetImport(file: File | undefined) {
    if (!file) return;
    setImportBusy(true);
    try {
      const questions = await importQuizSpreadsheet(file);
      setForm((existing) => ({ ...existing, questions }));
      setActiveQuestionIndex(0);
      setImportOpen(false);
    } catch (importError) {
      showError(getErrorMessage(importError, "The spreadsheet could not be imported."));
    } finally {
      setImportBusy(false);
    }
  }

  if (loading) return <div className="page-status" role="status">Loading quiz editor…</div>;
  if (!isEditing && createAllowed === false) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz workshop</span>
        <h1>A personal account is required to create quizzes.</h1>
        <p>Sign in with a personal account to create quizzes.</p>
        {error && <ErrorDialog message={error} />}
        <Link className="button button-primary" to="/quizzes">Back to quizzes</Link>
      </section>
    );
  }
  if (isEditing && error && createAllowed === false) {
    return (
      <section className="message-page">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz workshop</span>
        <h1>This quiz can’t be edited.</h1>
        <ErrorDialog message={error} />
        <Link className="button button-primary" to="/quizzes">Back to quizzes</Link>
      </section>
    );
  }

  return (
    <section className="account-page quiz-editor-page">
      <button className="back-link quiz-editor-cancel" type="button" onClick={handleCancel}>
        <ArrowLeft size={14} aria-hidden="true" /> Back to quizzes
      </button>
      <header className="page-heading">
        <span className="eyebrow"><span className="eyebrow-mark" /> Quiz workshop</span>
        <h1>{isEditing ? "Edit your quiz" : "Create a quiz"}</h1>
        <p>Build a polished quiz, preview it as a learner, and save your work as a draft or publish it.</p>
      </header>

      <form className="quiz-editor-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="quiz-editor-topbar">
          <label className="quiz-editor-title-field">
            <span className="eyebrow">{isEditing ? "Editing quiz" : "New quiz"}</span>
            <input value={form.title} onChange={(event) => updateForm("title", event.target.value)} maxLength={120} placeholder="Name your quiz" required />
          </label>
          <span className="quiz-save-status" role="status">{hasUnsavedChanges ? "Unsaved changes" : "All changes saved"}</span>
        </div>

        <div className="quiz-editor-workspace">
          <aside className="panel account-panel quiz-question-rail" aria-label="Quiz questions">
            <div className="quiz-rail-heading">
              <div><span className="eyebrow">Question list</span><strong>{form.questions.length} / 50</strong></div>
              <button className="button button-secondary button-small" type="button" onClick={() => setImportOpen(true)}>
                <FileSpreadsheet size={14} aria-hidden="true" /> Import XLSX
              </button>
            </div>
            <nav className="quiz-question-list" aria-label="Select a question">
              {form.questions.map((question, questionIndex) => (
                <div
                  className="quiz-question-list-item"
                  key={questionIndex}
                  draggable
                  onDragStart={() => { dragIndex.current = questionIndex; }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => handleDrop(event, questionIndex)}
                  onDragEnd={() => { dragIndex.current = null; }}
                >
                  <GripVertical size={15} aria-hidden="true" />
                  <button
                    className={`quiz-question-list-button${activeQuestionIndex === questionIndex ? " is-active" : ""}`}
                    type="button"
                    aria-pressed={activeQuestionIndex === questionIndex}
                    onClick={() => setActiveQuestionIndex(questionIndex)}
                  >
                    <strong>Question {questionIndex + 1}</strong>
                    <span>{question.prompt.trim() || "Click to add a question"}</span>
                  </button>
                </div>
              ))}
            </nav>
            <button className="button button-secondary quiz-rail-add" type="button" onClick={addQuestion} disabled={form.questions.length >= 50}>
              <Plus size={15} aria-hidden="true" /> Add question
            </button>
          </aside>

          <section className="quiz-question-canvas" aria-label={`Editing question ${activeQuestionIndex + 1}`}>
            <header className="quiz-question-banner">
              <span>Question {activeQuestionIndex + 1} of {form.questions.length}</span>
              <label className="sr-only" htmlFor="active-question-prompt">Question prompt</label>
              <textarea
                id="active-question-prompt"
                value={activeQuestion.prompt}
                onChange={(event) => updateQuestion(activeQuestionIndex, { prompt: event.target.value })}
                maxLength={500}
                rows={3}
                placeholder={activeQuestion.question_type === "slide" ? "Write a slide title" : "Write your question here"}
                required
              />
            </header>
            {activeQuestion.question_type === "slide" ? (
              <label className="field quiz-slide-description">
                <span>Slide description</span>
                <textarea
                  value={activeQuestion.options[0] ?? ""}
                  onChange={(event) => updateOption(activeQuestionIndex, 0, event.target.value)}
                  maxLength={2000}
                  rows={5}
                  placeholder="Add the information to show"
                  required
                />
              </label>
            ) : (
            <>
            <div className="quiz-canvas-image">
              <div className="quiz-media-field">
                <span className="field-title">Question image <small>{activeQuestion.question_type === "image_multiple_choice" ? "required for this question type" : "optional"}</small></span>
                <label className="button button-secondary button-small">
                  <ImagePlus size={15} aria-hidden="true" /> {uploadingMedia ? "Uploading…" : "Choose question image"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingMedia} onChange={(event) => {
                    void handleUpload(event.currentTarget.files?.[0], activeQuestionIndex);
                    event.currentTarget.value = "";
                  }} />
                </label>
              </div>
              {activeQuestion.image_url && (
                <div className="quiz-media-preview quiz-question-media-preview">
                  <img src={activeQuestion.image_url} alt={`Question ${activeQuestionIndex + 1} image preview`} />
                  <button className="text-button" type="button" onClick={() => updateQuestion(activeQuestionIndex, { image_path: null, image_url: null })}>Remove image</button>
                </div>
              )}
            </div>

            <fieldset className="answer-choice-editor">
              <legend>
                Answer choices
                <small>{activeQuestion.question_type === "multiple_select" ? "Check every correct answer." : "Select the marker beside the correct answer."}</small>
              </legend>
              {activeQuestion.options.map((option, optionIndex) => (
                <div
                  className={`answer-option-editor answer-option-color-${optionIndex % 4}${activeQuestion.correct_indices.includes(optionIndex) ? " is-correct" : ""}`}
                  key={optionIndex}
                >
                  <input
                    type={activeQuestion.question_type === "multiple_select" ? "checkbox" : "radio"}
                    name={`correct-${activeQuestionIndex}`}
                    aria-label={`Mark choice ${optionIndex + 1} as correct`}
                    checked={activeQuestion.correct_indices.includes(optionIndex)}
                    onChange={(event) => setCorrectChoice(activeQuestionIndex, optionIndex, event.target.checked)}
                  />
                  <label className="sr-only" htmlFor={`answer-${activeQuestionIndex}-${optionIndex}`}>Answer choice {optionIndex + 1}</label>
                  <input
                    id={`answer-${activeQuestionIndex}-${optionIndex}`}
                    value={option}
                    onChange={(event) => updateOption(activeQuestionIndex, optionIndex, event.target.value)}
                    maxLength={200}
                    placeholder={`Answer choice ${optionIndex + 1}`}
                    readOnly={activeQuestion.question_type === "true_false"}
                    required
                  />
                  <span>{activeQuestion.correct_indices.includes(optionIndex) ? "Correct" : ""}</span>
                  {activeQuestion.options.length > 2 && activeQuestion.question_type !== "true_false" && (
                    <button className="text-button option-remove" type="button" aria-label={`Remove answer choice ${optionIndex + 1}`} onClick={() => {
                      const nextOptions = activeQuestion.options.filter((_, index) => index !== optionIndex);
                      const nextIndices = activeQuestion.correct_indices
                        .filter((index) => index !== optionIndex)
                        .map((index) => index > optionIndex ? index - 1 : index);
                      updateQuestion(activeQuestionIndex, {
                        options: nextOptions,
                        correct_indices: nextIndices,
                        correct_index: nextIndices[0] ?? 0,
                      });
                    }}>Remove</button>
                  )}
                </div>
              ))}
            </fieldset>
            {activeQuestion.question_type !== "true_false" && (
              <button
                className="text-button add-option-button"
                type="button"
                onClick={() => updateQuestion(activeQuestionIndex, { options: [...activeQuestion.options, ""] })}
                disabled={activeQuestion.options.length >= 6}
              ><Plus size={14} aria-hidden="true" /> Add answer choice</button>
            )}
            </>
            )}
            <details className="quiz-question-advanced quiz-question-canvas-details">
              <summary>Explanation and sources</summary>
              <label className="field question-explanation-field">
                <span>Explanation <small>Optional</small></span>
                <textarea value={activeQuestion.explanation} onChange={(event) => updateQuestion(activeQuestionIndex, { explanation: event.target.value })} maxLength={1000} rows={3} placeholder="Explain why this answer is correct." />
              </label>
              <fieldset className="quiz-source-editor">
                <legend>Sources <small>Optional · up to 5</small></legend>
                {activeQuestion.source_references.map((source, sourceIndex) => (
                  <div className="quiz-source-fields" key={sourceIndex}>
                    <label className="field">
                      <span>Source title</span>
                      <input value={source.source_title} onChange={(event) => updateQuestionSource(activeQuestionIndex, sourceIndex, "source_title", event.target.value)} maxLength={160} placeholder="Official manual" />
                    </label>
                    <label className="field">
                      <span>Section</span>
                      <input value={source.section_reference} onChange={(event) => updateQuestionSource(activeQuestionIndex, sourceIndex, "section_reference", event.target.value)} maxLength={120} placeholder="Section or rule number" />
                    </label>
                    <label className="field">
                      <span>Page</span>
                      <input value={source.page_reference} onChange={(event) => updateQuestionSource(activeQuestionIndex, sourceIndex, "page_reference", event.target.value)} maxLength={40} placeholder="Page number" />
                    </label>
                    <label className="field quiz-source-url">
                      <span>HTTPS source link</span>
                      <input type="url" value={source.source_url} onChange={(event) => updateQuestionSource(activeQuestionIndex, sourceIndex, "source_url", event.target.value)} maxLength={2048} placeholder="https://..." />
                    </label>
                    <button className="text-button quiz-source-remove" type="button" onClick={() => updateQuestion(activeQuestionIndex, {
                      source_references: activeQuestion.source_references.filter((_, index) => index !== sourceIndex),
                    })}>Remove source</button>
                  </div>
                ))}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => updateQuestion(activeQuestionIndex, {
                    source_references: [...activeQuestion.source_references, { source_title: "", section_reference: "", page_reference: "", source_url: "" }],
                  })}
                  disabled={activeQuestion.source_references.length >= 5}
                ><Plus size={14} aria-hidden="true" /> Add source</button>
              </fieldset>
            </details>
          </section>

          <aside className="panel account-panel quiz-editor-settings">
            <button className="button button-primary quiz-editor-save-button" type="submit" disabled={busy || uploadingMedia}>
              {busy ? "Saving…" : form.status === "published" ? "Save and publish" : "Save quiz"}
            </button>
            <span className="eyebrow">Question options</span>
            <label className="field">
              <span>Answer type</span>
              <select value={activeQuestion.question_type} onChange={(event) => changeQuestionType(activeQuestionIndex, event.target.value as QuizQuestionType)}>
                {questionTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
            {activeQuestion.question_type !== "slide" && (
              <>
                <label className="field">
                  <span>Time limit</span>
                  <select value={activeQuestion.time_limit_seconds ?? 30} onChange={(event) => updateQuestion(activeQuestionIndex, { time_limit_seconds: Number(event.target.value) })}>
                    {questionTimeOptions.map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Points</span>
                  <select value={activeQuestion.point_value} onChange={(event) => updateQuestion(activeQuestionIndex, { point_value: Number(event.target.value) })}>
                    <option value={1000}>Standard · 1000</option>
                    <option value={2000}>Double · 2000</option>
                    <option value={0}>No points</option>
                  </select>
                </label>
              </>
            )}
            <div className="quiz-question-actions">
              <button className="icon-button quiz-icon-button" type="button" aria-label="Move question up" onClick={() => moveQuestion(activeQuestionIndex, activeQuestionIndex - 1)} disabled={activeQuestionIndex === 0}><ArrowUp size={15} aria-hidden="true" /></button>
              <button className="icon-button quiz-icon-button" type="button" aria-label="Move question down" onClick={() => moveQuestion(activeQuestionIndex, activeQuestionIndex + 1)} disabled={activeQuestionIndex === form.questions.length - 1}><ArrowDown size={15} aria-hidden="true" /></button>
              <button className="icon-button quiz-icon-button" type="button" aria-label="Duplicate question" onClick={() => duplicateQuestion(activeQuestionIndex)} disabled={form.questions.length >= 50}><Copy size={14} aria-hidden="true" /></button>
              <button className="icon-button quiz-delete-button" type="button" aria-label="Delete question" onClick={() => removeQuestion(activeQuestionIndex)} disabled={form.questions.length === 1}><Trash2 size={15} aria-hidden="true" /></button>
            </div>
            <button className="button button-secondary quiz-editor-cancel-button" type="button" onClick={handleCancel}>Cancel</button>
          </aside>
        </div>

        <details className="panel account-panel quiz-details-accordion">
          <summary><span className="eyebrow">Quiz details</span><strong>Description, category, visibility, and publishing</strong></summary>
          <div className="form-stack quiz-details-content">
            <label className="field">
              <span>Description <small>optional · 1,000 characters max</small></span>
              <textarea value={form.description} onChange={(event) => updateForm("description", event.target.value)} maxLength={1000} rows={3} />
            </label>
            <div className="form-row">
              <label className="field">
                <span>FIRST program</span>
                <select value={form.program} onChange={(event) => updateForm("program", event.target.value as Program)}>
                  {programs.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Category</span>
                <select value={form.category} onChange={(event) => updateForm("category", event.target.value)}>
                  {QUIZ_CATEGORIES.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Difficulty</span>
                <select value={form.difficulty} onChange={(event) => updateForm("difficulty", event.target.value as QuizChanges["difficulty"])}>
                  {QUIZ_DIFFICULTIES.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            </div>
            <label className="field">
              <span>Competition season <small>optional · enter the season as named by your team or source</small></span>
              <input value={form.competition_season} onChange={(event) => updateForm("competition_season", event.target.value)} maxLength={80} placeholder="e.g. FTC 2026–2027" />
            </label>
            <div className="form-row">
              <label className="field">
                <span>Visibility</span>
                <select value={form.visibility} onChange={(event) => {
                  const visibility = event.target.value as QuizVisibility;
                  setForm((existing) => ({
                    ...existing,
                    visibility,
                    allow_public_duplication: visibility === "public" ? existing.allow_public_duplication : false,
                  }));
                }}>
                  <option value="private">Private — only you can access it</option>
                  <option value="team">Team — members of your selected team</option>
                  <option value="public">Public — anyone can discover and play</option>
                </select>
              </label>
              <label className="field">
                <span>Associated team <small>optional</small></span>
                <select value={form.team_id ?? ""} onChange={(event) => {
                  const teamId = event.target.value || null;
                  setForm((existing) => ({
                    ...existing,
                    team_id: teamId,
                    allow_team_editing: teamId ? existing.allow_team_editing : false,
                  }));
                }}>
                  <option value="">No associated team</option>
                  {teams.map((team) => <option key={team.id} value={team.id}>{team.name} · {team.team_number}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Quiz status</span>
                <select value={form.status} onChange={(event) => updateForm("status", event.target.value as QuizStatus)}>
                  <option value="draft">Draft — not available to learners</option>
                  <option value="published">Published — ready for practice</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Tags <small>comma-separated · up to 10</small></span>
              <input
                value={form.tags.join(", ")}
                onChange={(event) => updateForm("tags", [...new Set(event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 11))}
                placeholder="e.g. Rover Ruckus, autonomous, strategy"
                maxLength={320}
              />
            </label>
            <fieldset className="quiz-topic-suggestions">
              <legend>Suggested {form.program} topics <small>optional · add relevant topics as tags</small></legend>
              <div>
                {FIRST_TOPIC_SUGGESTIONS[form.program].map((topic) => (
                  <button className={`quiz-topic-chip${form.tags.includes(topic) ? " is-selected" : ""}`} key={topic} type="button" aria-pressed={form.tags.includes(topic)} onClick={() => toggleTopic(topic)}>{topic}</button>
                ))}
              </div>
            </fieldset>
            <div className="quiz-media-field">
              <span className="field-title">Cover image <small>optional · JPG, PNG, or WebP up to 5 MB</small></span>
              <label className="button button-secondary button-small">
                <ImagePlus size={15} aria-hidden="true" /> {uploadingMedia ? "Uploading…" : "Choose cover image"}
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingMedia} onChange={(event) => {
                  void handleUpload(event.currentTarget.files?.[0]);
                  event.currentTarget.value = "";
                }} />
              </label>
              {coverImageUrl && (
                <div className="quiz-media-preview">
                  <img src={coverImageUrl} alt="Quiz cover preview" />
                  <button className="text-button" type="button" onClick={() => {
                    updateForm("cover_image_path", null);
                    setCoverImageUrl(null);
                  }}>Remove cover</button>
                </div>
              )}
            </div>
            <label className="quiz-draft-toggle">
              <input type="checkbox" checked={form.allow_question_preview} onChange={(event) => updateForm("allow_question_preview", event.target.checked)} />
              Allow a preview of the first five questions on the public quiz page
            </label>
          </div>
        </details>

        <details className="panel account-panel quiz-details-accordion">
          <summary><span className="eyebrow">Quiz settings</span><strong>Randomization and learner options</strong></summary>
          <div className="quiz-settings-grid quiz-details-content">
            {([
              ["randomize_questions", "Randomize question order"],
              ["randomize_answers", "Randomize answer order"],
              ["show_explanations", "Show explanations after answering"],
              ["allow_multiple_attempts", "Allow multiple attempts"],
              ["show_correct_answers", "Show correct answers after completion"],
              ["allow_public_duplication", "Allow public duplication"],
              ["allow_team_editing", "Allow team coaches to edit"],
            ] as const).map(([field, label]) => (
              <label className="quiz-draft-toggle" key={field}>
                <input type="checkbox" checked={form[field]} disabled={(field === "allow_public_duplication" && form.visibility !== "public") || (field === "allow_team_editing" && !form.team_id)} onChange={(event) => updateForm(field, event.target.checked)} />
                {label}
              </label>
            ))}
          </div>
        </details>

        <details className="panel account-panel quiz-author-preview">
          <summary><Eye size={16} aria-hidden="true" /> Preview as a learner</summary>
          <h2>{form.title || "Your quiz title"}</h2>
          <p>{form.description || "Your quiz description will appear here."}</p>
          {form.questions.map((question, index) => (
            <article className="quiz-preview-question" key={index}>
              <h3>{index + 1}. {question.prompt || "Your question will appear here."}</h3>
              {question.image_url && <img src={question.image_url} alt="" />}
              <ul>{question.options.map((option, optionIndex) => <li key={optionIndex}>{option || `Answer choice ${optionIndex + 1}`}</li>)}</ul>
            </article>
          ))}
        </details>
      </form>
      {importOpen && (
        <div className="quiz-import-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !importBusy) setImportOpen(false);
        }}>
          <section
            className="panel quiz-import-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quiz-import-title"
            aria-describedby="quiz-import-rules"
          >
            <div className="panel-heading">
              <div><span className="eyebrow">Spreadsheet import</span><h2 id="quiz-import-title">Import quiz questions</h2></div>
              <button className="icon-button quiz-icon-button" type="button" aria-label="Close import dialog" disabled={importBusy} onClick={() => setImportOpen(false)}>×</button>
            </div>
            <p id="quiz-import-rules">Choose an .xlsx file. The first worksheet must have a header row and one question per row. Importing replaces the questions currently in this quiz.</p>
            <div className="quiz-import-rules">
              <strong>Required columns (in any order)</strong>
              <code>Question · Answer 1 · Answer 2 · Answer 3 · Answer 4 · Correct Answer</code>
              <strong>Optional columns</strong>
              <code>Time Limit (Seconds): 10, 20, 30, 45, or 60 (default 30)</code>
              <code>Points: 0, 1000, or 2000 (default 1000; multiple questions can use doubled points)</code>
              <span>Correct Answer can be a number from 1–4 or the exact answer text. Formulas, blank answers, workbooks over 5 MB, or workbooks expanding beyond 20 MB are not supported. At least one question must award points.</span>
            </div>
            <label className="button button-primary quiz-import-file">
              <FileSpreadsheet size={16} aria-hidden="true" /> {importBusy ? "Reading workbook…" : "Choose .xlsx file"}
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={importBusy}
                onChange={(event) => {
                  void handleSpreadsheetImport(event.currentTarget.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
            </label>
          </section>
        </div>
      )}
    </section>
  );
}
