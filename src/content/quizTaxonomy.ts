import type { QuizDifficulty } from "../types/database";

export const QUIZ_CATEGORIES = [
  "Game Rules",
  "Robot Missions",
  "Engineering",
  "Programming",
  "CAD",
  "Electronics",
  "Mechanical Design",
  "Safety",
  "Scouting",
  "Team Knowledge",
  "Teammate Trivia",
  "General Robotics",
] as const;

export const QUIZ_DIFFICULTIES: QuizDifficulty[] = [
  "Beginner",
  "Intermediate",
  "Advanced",
  "Expert",
];

export const FIRST_TOPIC_SUGGESTIONS: Record<string, string[]> = {
  FLL: ["Robot missions", "Mission scoring", "Competition rules", "Robot design", "Innovation Project"],
  FTC: ["Game manual", "Game rules", "Robot inspection", "Scoring", "Game strategy", "Programming", "Engineering"],
  FRC: ["Game manual", "Game rules", "Robot inspection", "Scoring", "Field elements", "Strategy", "Programming", "Mechanical design", "Electrical systems", "Safety"],
  "General FIRST": ["FIRST history", "Gracious Professionalism", "Coopertition", "Team culture", "Safety", "Engineering principles"],
};
