export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Program = "FLL" | "FTC" | "FRC" | "General FIRST";
export type ProfileVisibility = "private" | "public";
export type TeamVisibility = "private" | "public";
export type TeamRole = "owner" | "coach" | "student";

export type NotificationPreferences = {
  notify_team_invitations: boolean;
  notify_quiz_activity: boolean;
  notify_achievements: boolean;
};

export type Profile = {
  id: string;
  username: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  preferred_program: Program | null;
  profile_visibility: ProfileVisibility;
  public_leaderboard_opt_in: boolean;
  public_stats_opt_in: boolean;
  public_team_affiliations_opt_in: boolean;
  created_at: string;
};

export type ProfileTableRow = Profile & NotificationPreferences & {
  account_deletion_successor_id: string | null;
};

export interface PublicProfile {
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string;
  preferred_program: Program | null;
  created_at: string;
}

export interface PublicProfileStats {
  public_completed_attempts: number;
  unique_public_quizzes_completed: number;
  average_public_score: number | null;
  public_correct_answers: number;
  public_quizzes_created: number;
}

export interface PublicProfileTeam {
  team_name: string;
  team_number: string;
  program: Program;
}

export interface PublicProfileActivity {
  quiz_id: string;
  quiz_title: string;
  program: Program;
  score: number;
  occurred_at: string;
}

export interface AchievementProgress {
  achievement_id: string;
  title: string;
  description: string;
  target_progress: number;
  progress: number;
  earned_at: string | null;
}

export type LeaderboardPeriod = "all_time" | "this_month" | "this_week";

export interface PlayerLeaderboardEntry {
  rank: number;
  display_name: string;
  avatar_path: string | null;
  metric_value: number;
  best_score: number | null;
  completed_count: number;
  correct_answers: number;
}

export interface TeamLeaderboardEntry {
  rank: number;
  display_name: string;
  avatar_path: string | null;
  metric_value: number | null;
  best_score: number | null;
  completed_count: number;
  correct_answers: number;
}

export interface PublicTeamLeaderboardEntry {
  rank: number;
  team_name: string;
  team_number: string;
  program: Program;
  metric_value: number;
  completed_count: number;
  participant_count: number;
}

export interface QuizLeaderboardEntry {
  rank: number;
  display_name: string;
  avatar_path: string | null;
  best_score: number;
  completed_count: number;
  correct_answers: number;
}

export type Team = {
  id: string;
  name: string;
  team_number: string;
  program: Program;
  description: string;
  logo_url: string | null;
  visibility: TeamVisibility;
  owner_id: string;
  owner_role: "coach" | "student";
  created_at: string;
  updated_at: string;
};

export type TeamMember = {
  team_id: string;
  user_id: string;
  role: TeamRole;
  can_assign_quizzes: boolean;
  joined_at: string;
};

export interface TeamMemberAssignmentStats {
  assignment_id: string;
  quiz_id: string;
  quiz_title: string;
  program: string;
  category: string;
  due_at: string | null;
  assigned_at: string;
  assigned_to_user_id: string;
  member_display_name: string;
  attempt_count: number;
  average_score: number | null;
  best_score: number | null;
  latest_score: number | null;
  correct_answers: number;
}

export type TeamInvitation = {
  id: string;
  team_id: string;
  invitation_code_hash: string;
  role: "coach" | "student";
  created_by: string;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
};

export type TeamInvitationPreview = {
  team_id: string;
  team_name: string;
  team_number: string;
  program: Program;
  team_description: string;
  invited_role: "coach" | "student";
  expires_at: string | null;
};

export type TeamChanges = {
  name: string;
  team_number: string;
  program: Program;
  description: string;
  visibility: TeamVisibility;
  owner_role: "coach" | "student";
};

export type QuizStatus = "draft" | "published";
export type QuizVisibility = "private" | "team" | "public";

export type Quiz = {
  id: string;
  created_by: string;
  title: string;
  description: string;
  program: Program;
  category: string;
  competition_season: string | null;
  difficulty: QuizDifficulty;
  visibility: QuizVisibility;
  status: QuizStatus;
  allow_question_preview: boolean;
  team_id: string | null;
  tags: string[];
  cover_image_path: string | null;
  default_question_time_seconds: number;
  randomize_questions: boolean;
  randomize_answers: boolean;
  show_explanations: boolean;
  allow_multiple_attempts: boolean;
  show_correct_answers: boolean;
  allow_public_duplication: boolean;
  allow_team_editing: boolean;
  created_at: string;
  updated_at: string;
};

export type QuizModerationStatus = "active" | "removed";
export type QuizTableRow = Quiz & {
  moderation_status: QuizModerationStatus;
  moderation_removed_at: string | null;
  moderation_removed_by: string | null;
};

export type QuizReportReason =
  | "inappropriate_content"
  | "incorrect_answers"
  | "copyright_concern"
  | "spam"
  | "other";
export type QuizReportStatus = "open" | "reviewing" | "resolved" | "dismissed";

export interface PlatformAdminStats {
  registered_users: number;
  suspended_accounts: number;
  team_count: number;
  public_quiz_count: number;
  open_report_count: number;
  completed_attempt_count: number;
  live_game_count: number;
}

export interface PlatformAdminUser {
  user_id: string;
  email: string | null;
  username: string | null;
  display_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
}

export interface PlatformAdminTeam {
  team_id: string;
  name: string;
  team_number: string;
  program: Program;
  visibility: TeamVisibility;
  owner_display_name: string;
  member_count: number;
  quiz_count: number;
  created_at: string;
}

export interface PlatformAdminQuiz {
  quiz_id: string;
  title: string;
  status: QuizStatus;
  moderation_status: QuizModerationStatus;
  creator_display_name: string;
  creator_username: string | null;
  created_at: string;
  attempt_count: number;
  open_report_count: number;
}

export interface PlatformAdminQuizReport {
  report_id: string;
  quiz_id: string | null;
  quiz_title: string;
  reason: QuizReportReason;
  details: string;
  status: QuizReportStatus;
  reporter_display_name: string;
  created_at: string;
  resolution_note: string;
}

export type QuizReport = {
  id: string;
  quiz_id: string | null;
  quiz_title_snapshot: string;
  reported_by: string | null;
  reason: QuizReportReason;
  details: string;
  status: QuizReportStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  resolution_note: string;
  created_at: string;
  updated_at: string;
};

export type QuizReportRateLimit = {
  user_id: string;
  window_started_at: string;
  reports_count: number;
};

export type QuizModerationAction = {
  id: string;
  quiz_id: string | null;
  quiz_title_snapshot: string;
  moderator_id: string;
  action: "removed" | "restored";
  reason: string;
  created_at: string;
};

export type AccountModerationAction = {
  id: string;
  moderator_id: string;
  target_user_id: string | null;
  action: "suspend" | "reinstate";
  reason: string;
  outcome: "pending" | "succeeded" | "failed";
  failure_summary: string;
  created_at: string;
  completed_at: string | null;
};

export type QuizDifficulty = "Beginner" | "Intermediate" | "Advanced" | "Expert";

export type QuizExplorerRow = {
  quiz_id: string;
  title: string;
  description: string;
  creator_display_name: string;
  creator_username: string | null;
  associated_team: string | null;
  program: Program;
  category: string;
  difficulty: QuizDifficulty;
  question_count: number;
  estimated_minutes: number;
  play_count: number;
  favorite_count: number;
  average_rating: number | null;
  rating_count: number;
  created_at: string;
};

export type QuizDetailData = QuizExplorerRow & {
  competition_season: string | null;
  visibility: QuizVisibility;
  status: QuizStatus;
  allow_question_preview: boolean;
  allow_multiple_attempts: boolean;
  is_favorited: boolean;
  my_rating: number | null;
  is_creator: boolean;
  is_editor: boolean;
  tags: string[];
  cover_image_path: string | null;
  cover_image_url: string | null;
  source_references: QuizQuestionSource[];
};

export type QuizSourceReference = {
  source_title: string;
  section_reference: string;
  page_reference: string;
  source_url: string;
};

export type QuizQuestionSource = QuizSourceReference & {
  question_position: number;
};

export type QuizQuestionType =
  | "multiple_choice"
  | "true_false"
  | "multiple_select"
  | "image_multiple_choice"
  | "slide";

export type QuizQuestionPreview = {
  question_position: number;
  prompt: string;
  options: string[];
  image_path: string | null;
  image_url: string | null;
  question_type: QuizQuestionType;
};

export type QuizQuestion = {
  id: string;
  quiz_id: string;
  position: number;
  prompt: string;
  options: string[];
  correct_option_index: number;
  question_type: QuizQuestionType;
  correct_option_indices: number[];
  image_path: string | null;
  point_value: number;
  time_limit_seconds: number | null;
  explanation: string;
  created_at: string;
};

export type QuizQuestionSourceTable = QuizQuestionSource & {
  id: string;
  question_id: string;
  created_at: string;
};

export type QuizQuestionInput = {
  question_type: QuizQuestionType;
  prompt: string;
  options: string[];
  correct_index: number;
  correct_indices: number[];
  explanation: string;
  image_path: string | null;
  image_url?: string | null;
  point_value: number;
  time_limit_seconds: number | null;
  source_references: QuizSourceReference[];
};

export type QuizEditorData = {
  quiz: Quiz;
  questions: QuizQuestionInput[];
};

export type QuizAttemptQuestion = {
  question_id: string;
  question_position: number;
  prompt: string;
  options: string[];
  question_type: QuizQuestionType;
  image_path: string | null;
  image_url: string | null;
  point_value: number;
  time_limit_seconds: number | null;
  show_explanations: boolean;
  show_correct_answers: boolean;
};

export type QuizAttemptStart = {
  attempt_id: string;
  quiz_id: string;
  quiz_title: string;
  question_id: string;
  question_position: number;
  prompt: string;
  options: string[];
  question_type: QuizQuestionType;
  image_path: string | null;
  image_url: string | null;
  point_value: number;
  time_limit_seconds: number | null;
  show_explanations: boolean;
  show_correct_answers: boolean;
};

export type QuizAttemptResultRow = {
  quiz_id: string;
  quiz_title: string;
  score: number;
  correct_count: number;
  total_questions: number;
  finished_at: string;
  question_id: string;
  question_position: number;
  prompt: string;
  options: string[];
  selected_option_index: number | null;
  selected_option_indices: number[] | null;
  correct_option_index: number | null;
  correct_option_indices: number[] | null;
  is_correct: boolean | null;
  explanation: string;
  question_type: QuizQuestionType;
  image_path: string | null;
  image_url: string | null;
  point_value: number;
  show_correct_answers: boolean;
  show_explanations: boolean;
};

export type QuizAttemptSummary = {
  quiz_id: string;
  quiz_title: string;
  score: number;
  correct_count: number;
  total_questions: number;
  finished_at: string;
  time_spent_seconds: number;
  points_earned: number;
  points_available: number;
};

export type QuizAnswerFeedback = {
  question_position: number;
  is_correct: boolean;
  explanation: string;
};

export type QuizAttemptProgress = {
  question_position: number;
  is_answered: boolean;
  selected_option_indices: number[];
  is_correct: boolean | null;
  explanation: string;
};

export type QuizAttemptResumeRow = {
  attempt_id: string;
  quiz_id: string;
  quiz_title: string;
  question_id: string;
  question_position: number;
  prompt: string;
  options: string[];
  question_type: QuizQuestionType;
  image_path: string | null;
  point_value: number;
  time_limit_seconds: number | null;
  show_explanations: boolean;
  show_correct_answers: boolean;
  current_question_position: number;
};

export type TeamQuizAssignment = {
  team_id: string;
  quiz_id: string;
  assigned_by: string;
  due_at: string | null;
  assigned_at: string;
};

export type LiveGameStatus = "lobby" | "running" | "completed" | "cancelled";
export type LiveGamePhase = "question" | "results" | "leaderboard";

export type LiveGameSnapshotRow = {
  game_id: string;
  quiz_id: string;
  quiz_title: string;
  host_display_name: string;
  is_host: boolean;
  join_code: string | null;
  status: LiveGameStatus;
  current_question_position: number;
  question_count: number;
  question_prompt: string | null;
  question_options: string[] | null;
  question_started_at: string | null;
  question_deadline: string | null;
  player_id: string | null;
  phase: LiveGamePhase;
  timer_seconds: number;
  auto_advance: boolean;
  speed_bonus_enabled: boolean;
  results_deadline: string | null;
  answer_counts: number[] | null;
  correct_option_index: number | null;
  your_answer_correct: boolean | null;
  server_now: string;
  player_display_name: string | null;
  player_score: number | null;
  player_streak: number | null;
  is_current_user: boolean;
  has_answered_current_question: boolean;
  own_selected_option_index: number | null;
  own_selected_option_indices: number[] | null;
  question_type: QuizQuestionType | null;
  correct_option_indices: number[] | null;
  question_point_value: number | null;
};

export type LiveGame = {
  id: string;
  quiz_id: string;
  status: LiveGameStatus;
  current_question_position: number;
  question_started_at: string | null;
  question_deadline: string | null;
  created_at: string;
  expires_at: string;
  finished_at: string | null;
  updated_at: string;
  timer_seconds: number;
  auto_advance: boolean;
  speed_bonus_enabled: boolean;
  phase: LiveGamePhase;
  results_deadline: string | null;
};

export type LiveGameSecret = {
  game_id: string;
  host_user_id: string;
  join_code: string;
};

export type LiveGamePlayer = {
  id: string;
  game_id: string;
  user_id: string;
  display_name: string;
  score: number;
  current_streak: number;
  joined_at: string;
  removed_at: string | null;
};

export type LiveGameQuestion = {
  id: string;
  game_id: string;
  position: number;
  prompt: string;
  options: string[];
  correct_option_index: number;
  question_type: QuizQuestionType;
  correct_option_indices: number[];
  point_value: number;
};

export type LiveGameAnswer = {
  game_id: string;
  player_id: string;
  question_id: string;
  selected_option_index: number | null;
  selected_option_indices: number[];
  is_correct: boolean;
  score_awarded: number;
  answered_at: string;
};

export type QuizFavorite = {
  user_id: string;
  quiz_id: string;
  created_at: string;
};

export type QuizRating = {
  user_id: string;
  quiz_id: string;
  rating: number;
  created_at: string;
  updated_at: string;
};

export type TeamInvitationLookupLimit = {
  user_id: string;
  minute_started_at: string;
  minute_attempts: number;
  hour_started_at: string;
  hour_attempts: number;
};

export type LiveGameJoinRateLimit = {
  user_id: string;
  window_started_at: string;
  attempts: number;
};

export type AchievementDefinition = {
  achievement_id: string;
  title: string;
  description: string;
  target_progress: number;
  sort_order: number;
};

export type UserAchievementProgressRow = {
  user_id: string;
  achievement_id: string;
  progress: number;
  earned_at: string | null;
};

export type QuizMediaReference = {
  quiz_id: string;
  image_path: string;
};

type Relationship<
  ForeignKeyName extends string,
  Columns extends string[],
  ReferencedRelation extends string,
  ReferencedColumns extends string[],
> = {
  foreignKeyName: ForeignKeyName;
  columns: Columns;
  isOneToOne: boolean;
  referencedRelation: ReferencedRelation;
  referencedColumns: ReferencedColumns;
};

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: ProfileTableRow;
        Insert: {
          id: string;
          username?: string | null;
          display_name?: string;
          avatar_url?: string | null;
          bio?: string;
          preferred_program?: Program | null;
          profile_visibility?: ProfileVisibility;
          public_leaderboard_opt_in?: boolean;
          public_stats_opt_in?: boolean;
          public_team_affiliations_opt_in?: boolean;
          notify_team_invitations?: boolean;
          notify_quiz_activity?: boolean;
          notify_achievements?: boolean;
          account_deletion_successor_id?: string | null;
          created_at?: string;
        };
        Update: {
          username?: string | null;
          display_name?: string;
          avatar_url?: string | null;
          bio?: string;
          preferred_program?: Program | null;
          profile_visibility?: ProfileVisibility;
          public_leaderboard_opt_in?: boolean;
          public_stats_opt_in?: boolean;
          public_team_affiliations_opt_in?: boolean;
          notify_team_invitations?: boolean;
          notify_quiz_activity?: boolean;
          notify_achievements?: boolean;
          account_deletion_successor_id?: string | null;
        };
        Relationships: [
          Relationship<"profiles_account_deletion_successor_id_fkey", ["account_deletion_successor_id"], "profiles", ["id"]>
        ];
      };
      teams: {
        Row: Team;
        Insert: {
          id?: string;
          name: string;
          team_number: string;
          program: Program;
          description?: string;
          logo_url?: string | null;
          visibility?: TeamVisibility;
          owner_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          team_number?: string;
          program?: Program;
          description?: string;
          logo_url?: string | null;
          visibility?: TeamVisibility;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [
          Relationship<"teams_owner_id_fkey", ["owner_id"], "profiles", ["id"]>
        ];
      };
      team_members: {
        Row: TeamMember;
        Insert: {
          team_id: string;
          user_id: string;
          role: TeamRole;
          joined_at?: string;
        };
        Update: {
          role?: TeamRole;
          joined_at?: string;
        };
        Relationships: [
          Relationship<"team_members_team_id_fkey", ["team_id"], "teams", ["id"]>,
          Relationship<"team_members_user_id_fkey", ["user_id"], "profiles", ["id"]>
        ];
      };
      team_invitations: {
        Row: TeamInvitation;
        Insert: {
          id?: string;
          team_id: string;
          invitation_code_hash: string;
          role: "coach" | "student";
          created_by: string;
          expires_at?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          role?: "coach" | "student";
          expires_at?: string | null;
          is_active?: boolean;
        };
        Relationships: [
          Relationship<"team_invitations_team_id_fkey", ["team_id"], "teams", ["id"]>,
          Relationship<"team_invitations_created_by_fkey", ["created_by"], "profiles", ["id"]>
        ];
      };
      quizzes: {
        Row: QuizTableRow;
        Insert: {
          id?: string;
          created_by: string;
          title: string;
          description?: string;
          program: Program;
          category: string;
          competition_season?: string | null;
          difficulty?: QuizDifficulty;
          visibility?: QuizVisibility;
          status?: QuizStatus;
          allow_question_preview?: boolean;
          team_id?: string | null;
          tags?: string[];
          cover_image_path?: string | null;
          default_question_time_seconds?: number;
          randomize_questions?: boolean;
          randomize_answers?: boolean;
          show_explanations?: boolean;
          allow_multiple_attempts?: boolean;
          show_correct_answers?: boolean;
          allow_public_duplication?: boolean;
          allow_team_editing?: boolean;
          moderation_status?: QuizModerationStatus;
          moderation_removed_at?: string | null;
          moderation_removed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          description?: string;
          program?: Program;
          category?: string;
          competition_season?: string | null;
          difficulty?: QuizDifficulty;
          visibility?: QuizVisibility;
          status?: QuizStatus;
          allow_question_preview?: boolean;
          team_id?: string | null;
          tags?: string[];
          cover_image_path?: string | null;
          default_question_time_seconds?: number;
          randomize_questions?: boolean;
          randomize_answers?: boolean;
          show_explanations?: boolean;
          allow_multiple_attempts?: boolean;
          show_correct_answers?: boolean;
          allow_public_duplication?: boolean;
          allow_team_editing?: boolean;
          moderation_status?: QuizModerationStatus;
          moderation_removed_at?: string | null;
          moderation_removed_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          Relationship<"quizzes_created_by_fkey", ["created_by"], "profiles", ["id"]>,
          Relationship<"quizzes_team_id_fkey", ["team_id"], "teams", ["id"]>,
          Relationship<"quizzes_moderation_removed_by_fkey", ["moderation_removed_by"], "profiles", ["id"]>
        ];
      };
      quiz_questions: {
        Row: QuizQuestion;
        Insert: {
          id?: string;
          quiz_id: string;
          position: number;
          prompt: string;
          options: string[];
          correct_option_index: number;
          question_type?: QuizQuestionType;
          correct_option_indices?: number[];
          image_path?: string | null;
          point_value?: number;
          time_limit_seconds?: number | null;
          explanation?: string;
          created_at?: string;
        };
        Update: {
          position?: number;
          prompt?: string;
          options?: string[];
          correct_option_index?: number;
          question_type?: QuizQuestionType;
          correct_option_indices?: number[];
          image_path?: string | null;
          point_value?: number;
          time_limit_seconds?: number | null;
          explanation?: string;
        };
        Relationships: [
          Relationship<"quiz_questions_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>
        ];
      };
      quiz_question_sources: {
        Row: QuizQuestionSourceTable;
        Insert: {
          id?: string;
          question_id: string;
          source_title?: string;
          section_reference?: string;
          page_reference?: string;
          source_url?: string;
          created_at?: string;
        };
        Update: {
          source_title?: string;
          section_reference?: string;
          page_reference?: string;
          source_url?: string;
        };
        Relationships: [
          Relationship<"quiz_question_sources_question_id_fkey", ["question_id"], "quiz_questions", ["id"]>
        ];
      };
      team_quiz_assignments: {
        Row: TeamQuizAssignment;
        Insert: {
          team_id: string;
          quiz_id: string;
          assigned_by: string;
          due_at?: string | null;
          assigned_at?: string;
        };
        Update: {
          assigned_by?: string;
          due_at?: string | null;
          assigned_at?: string;
        };
        Relationships: [
          Relationship<"team_quiz_assignments_team_id_fkey", ["team_id"], "teams", ["id"]>,
          Relationship<"team_quiz_assignments_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>,
          Relationship<"team_quiz_assignments_assigned_by_fkey", ["assigned_by"], "profiles", ["id"]>
        ];
      };
      quiz_attempts: {
        Row: {
          id: string;
          quiz_id: string;
          user_id: string;
          started_at: string;
          finished_at: string | null;
          score: number | null;
          correct_count: number | null;
          total_questions: number;
          current_question_position: number;
          quiz_title_snapshot: string;
          show_explanations: boolean;
          show_correct_answers: boolean;
        };
        Insert: {
          id?: string;
          quiz_id: string;
          user_id: string;
          started_at?: string;
          finished_at?: string | null;
          score?: number | null;
          correct_count?: number | null;
          quiz_title_snapshot?: string;
          show_explanations?: boolean;
          show_correct_answers?: boolean;
          total_questions: number;
          current_question_position?: number;
        };
        Update: {
          finished_at?: string | null;
          score?: number | null;
          correct_count?: number | null;
          current_question_position?: number;
        };
        Relationships: [
          Relationship<"quiz_attempts_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>,
          Relationship<"quiz_attempts_user_id_fkey", ["user_id"], "profiles", ["id"]>
        ];
      };
      quiz_attempt_answers: {
        Row: {
          attempt_id: string;
          question_id: string;
          selected_option_index: number | null;
          selected_option_indices: number[];
          is_correct: boolean;
        };
        Insert: {
          attempt_id: string;
          question_id: string;
          selected_option_index?: number | null;
          selected_option_indices?: number[];
          is_correct: boolean;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"quiz_attempt_answers_attempt_id_fkey", ["attempt_id"], "quiz_attempts", ["id"]>
        ];
      };
      quiz_attempt_questions: {
        Row: {
          attempt_id: string;
          question_id: string;
          question_position: number;
          question_type: QuizQuestionType;
          prompt: string;
          options: string[];
          correct_option_indices: number[];
          explanation: string;
          image_path: string | null;
          point_value: number;
          time_limit_seconds: number | null;
        };
        Insert: {
          attempt_id: string;
          question_id: string;
          question_position: number;
          question_type: QuizQuestionType;
          prompt: string;
          options: string[];
          correct_option_indices: number[];
          explanation: string;
          image_path?: string | null;
          point_value: number;
          time_limit_seconds?: number | null;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"quiz_attempt_questions_attempt_id_fkey", ["attempt_id"], "quiz_attempts", ["id"]>
        ];
      };
      live_games: {
        Row: LiveGame;
        Insert: {
          id?: string;
          quiz_id: string;
          status?: LiveGameStatus;
          current_question_position?: number;
          question_started_at?: string | null;
          question_deadline?: string | null;
          created_at?: string;
          expires_at?: string;
          finished_at?: string | null;
          updated_at?: string;
          timer_seconds?: number;
          auto_advance?: boolean;
          speed_bonus_enabled?: boolean;
          phase?: LiveGamePhase;
          results_deadline?: string | null;
        };
        Update: {
          status?: LiveGameStatus;
          current_question_position?: number;
          question_started_at?: string | null;
          question_deadline?: string | null;
          expires_at?: string;
          finished_at?: string | null;
          updated_at?: string;
          timer_seconds?: number;
          auto_advance?: boolean;
          speed_bonus_enabled?: boolean;
          phase?: LiveGamePhase;
          results_deadline?: string | null;
        };
        Relationships: [
          Relationship<"live_games_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>
        ];
      };
      live_game_secrets: {
        Row: LiveGameSecret;
        Insert: {
          game_id: string;
          host_user_id: string;
          join_code: string;
        };
        Update: {
          join_code?: string;
        };
        Relationships: [
          Relationship<"live_game_secrets_game_id_fkey", ["game_id"], "live_games", ["id"]>,
          Relationship<"live_game_secrets_host_user_id_fkey", ["host_user_id"], "profiles", ["id"]>
        ];
      };
      live_game_players: {
        Row: LiveGamePlayer;
        Insert: {
          id?: string;
          game_id: string;
          user_id: string;
          display_name: string;
          score?: number;
          current_streak?: number;
          joined_at?: string;
          removed_at?: string | null;
        };
        Update: {
          display_name?: string;
          score?: number;
          current_streak?: number;
          removed_at?: string | null;
        };
        Relationships: [
          Relationship<"live_game_players_game_id_fkey", ["game_id"], "live_games", ["id"]>,
          Relationship<"live_game_players_user_id_fkey", ["user_id"], "profiles", ["id"]>
        ];
      };
      live_game_questions: {
        Row: LiveGameQuestion;
        Insert: {
          id?: string;
          game_id: string;
          position: number;
          prompt: string;
          options: string[];
          correct_option_index: number;
          question_type?: LiveGameQuestion["question_type"];
          correct_option_indices?: number[];
          point_value?: number;
        };
        Update: {
          position?: number;
          prompt?: string;
          options?: string[];
          correct_option_index?: number;
          question_type?: LiveGameQuestion["question_type"];
          correct_option_indices?: number[];
          point_value?: number;
        };
        Relationships: [
          Relationship<"live_game_questions_game_id_fkey", ["game_id"], "live_games", ["id"]>
        ];
      };
      live_game_answers: {
        Row: LiveGameAnswer;
        Insert: {
          game_id: string;
          player_id: string;
          question_id: string;
          selected_option_index?: number | null;
          selected_option_indices: number[];
          is_correct: boolean;
          score_awarded: number;
          answered_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"live_game_answers_player_id_game_id_fkey", ["player_id", "game_id"], "live_game_players", ["id", "game_id"]>,
          Relationship<"live_game_answers_question_id_game_id_fkey", ["question_id", "game_id"], "live_game_questions", ["id", "game_id"]>
        ];
      };
      quiz_favorites: {
        Row: QuizFavorite;
        Insert: {
          user_id: string;
          quiz_id: string;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"quiz_favorites_user_id_fkey", ["user_id"], "profiles", ["id"]>,
          Relationship<"quiz_favorites_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>
        ];
      };
      quiz_ratings: {
        Row: QuizRating;
        Insert: {
          user_id: string;
          quiz_id: string;
          rating: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          rating?: number;
          updated_at?: string;
        };
        Relationships: [
          Relationship<"quiz_ratings_user_id_fkey", ["user_id"], "profiles", ["id"]>,
          Relationship<"quiz_ratings_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>
        ];
      };
      team_invitation_lookup_limits: {
        Row: TeamInvitationLookupLimit;
        Insert: {
          user_id: string;
          minute_started_at: string;
          minute_attempts: number;
          hour_started_at: string;
          hour_attempts: number;
        };
        Update: {
          minute_started_at?: string;
          minute_attempts?: number;
          hour_started_at?: string;
          hour_attempts?: number;
        };
        Relationships: [
          Relationship<"team_invitation_lookup_limits_user_id_fkey", ["user_id"], "profiles", ["id"]>
        ];
      };
      live_game_join_rate_limits: {
        Row: LiveGameJoinRateLimit;
        Insert: {
          user_id: string;
          window_started_at: string;
          attempts: number;
        };
        Update: {
          window_started_at?: string;
          attempts?: number;
        };
        Relationships: [];
      };
      achievement_definitions: {
        Row: AchievementDefinition;
        Insert: {
          achievement_id: string;
          title: string;
          description: string;
          target_progress: number;
          sort_order: number;
        };
        Update: {
          title?: string;
          description?: string;
          target_progress?: number;
          sort_order?: number;
        };
        Relationships: [];
      };
      user_achievement_progress: {
        Row: UserAchievementProgressRow;
        Insert: {
          user_id: string;
          achievement_id: string;
          progress?: number;
          earned_at?: string | null;
        };
        Update: {
          progress?: number;
          earned_at?: string | null;
        };
        Relationships: [
          Relationship<"user_achievement_progress_user_id_fkey", ["user_id"], "profiles", ["id"]>,
          Relationship<"user_achievement_progress_achievement_id_fkey", ["achievement_id"], "achievement_definitions", ["achievement_id"]>
        ];
      };
      quiz_media_references: {
        Row: QuizMediaReference;
        Insert: {
          quiz_id: string;
          image_path: string;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"quiz_media_references_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>
        ];
      };
      platform_administrators: {
        Row: {
          user_id: string;
          granted_by: string | null;
          granted_at: string;
          grant_reason: string;
        };
        Insert: {
          user_id: string;
          granted_by?: string | null;
          granted_at?: string;
          grant_reason: string;
        };
        Update: {
          granted_by?: string | null;
          grant_reason?: string;
        };
        Relationships: [
          Relationship<"platform_administrators_user_id_fkey", ["user_id"], "profiles", ["id"]>,
          Relationship<"platform_administrators_granted_by_fkey", ["granted_by"], "profiles", ["id"]>
        ];
      };
      quiz_reports: {
        Row: QuizReport;
        Insert: {
          id?: string;
          quiz_id?: string | null;
          quiz_title_snapshot: string;
          reported_by?: string | null;
          reason: QuizReportReason;
          details?: string;
          status?: QuizReportStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          resolution_note?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: QuizReportStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          resolution_note?: string;
          updated_at?: string;
        };
        Relationships: [
          Relationship<"quiz_reports_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>,
          Relationship<"quiz_reports_reported_by_fkey", ["reported_by"], "profiles", ["id"]>,
          Relationship<"quiz_reports_reviewed_by_fkey", ["reviewed_by"], "profiles", ["id"]>
        ];
      };
      quiz_report_rate_limits: {
        Row: QuizReportRateLimit;
        Insert: QuizReportRateLimit;
        Update: {
          window_started_at?: string;
          reports_count?: number;
        };
        Relationships: [
          Relationship<"quiz_report_rate_limits_user_id_fkey", ["user_id"], "profiles", ["id"]>
        ];
      };
      quiz_moderation_actions: {
        Row: QuizModerationAction;
        Insert: {
          id?: string;
          quiz_id?: string | null;
          quiz_title_snapshot: string;
          moderator_id: string;
          action: "removed" | "restored";
          reason: string;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [
          Relationship<"quiz_moderation_actions_quiz_id_fkey", ["quiz_id"], "quizzes", ["id"]>,
          Relationship<"quiz_moderation_actions_moderator_id_fkey", ["moderator_id"], "profiles", ["id"]>
        ];
      };
      account_moderation_actions: {
        Row: AccountModerationAction;
        Insert: {
          id?: string;
          moderator_id: string;
          target_user_id?: string | null;
          action: "suspend" | "reinstate";
          reason: string;
          outcome?: "pending" | "succeeded" | "failed";
          failure_summary?: string;
          created_at?: string;
          completed_at?: string | null;
        };
        Update: {
          outcome?: "pending" | "succeeded" | "failed";
          failure_summary?: string;
          completed_at?: string | null;
        };
        Relationships: [
          Relationship<"account_moderation_actions_moderator_id_fkey", ["moderator_id"], "profiles", ["id"]>,
          Relationship<"account_moderation_actions_target_user_id_fkey", ["target_user_id"], "profiles", ["id"]>
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      create_team: {
        Args: {
          _name: string;
          _team_number: string;
          _program: Program;
          _description: string;
          _visibility: TeamVisibility;
          _owner_role: "coach" | "student";
        };
        Returns: string;
      };
      update_team: {
        Args: {
          _team_id: string;
          _name: string;
          _team_number: string;
          _program: Program;
          _description: string;
          _visibility: TeamVisibility;
          _owner_role: "coach" | "student";
        };
        Returns: undefined;
      };
      can_create_quizzes: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      create_team_invitation: {
        Args: {
          _team_id: string;
          _role: "coach" | "student";
          _expires_at?: string | null;
        };
        Returns: {
          invitation_code: string;
          expires_at: string | null;
          invited_role: string;
        }[];
      };
      preview_team_invitation: {
        Args: { _code: string };
        Returns: TeamInvitationPreview[];
      };
      join_team_with_invitation: {
        Args: { _code: string };
        Returns: string;
      };
      deactivate_team_invitation: {
        Args: { _invitation_id: string };
        Returns: undefined;
      };
      set_team_member_role: {
        Args: { _team_id: string; _user_id: string; _new_role: Exclude<TeamRole, "owner"> };
        Returns: undefined;
      };
      set_team_member_quiz_assignment_approval: {
        Args: { _team_id: string; _user_id: string; _approved: boolean };
        Returns: undefined;
      };
      remove_team_member: {
        Args: { _team_id: string; _user_id: string };
        Returns: undefined;
      };
      leave_team: {
        Args: { _team_id: string };
        Returns: undefined;
      };
      transfer_team_ownership: {
        Args: { _team_id: string; _new_owner_id: string };
        Returns: undefined;
      };
      delete_team: {
        Args: { _team_id: string };
        Returns: undefined;
      };
      can_access_quiz: {
        Args: { _quiz_id: string };
        Returns: boolean;
      };
      create_quiz: {
        Args: {
          _quiz_id: string;
          _title: string;
          _description: string;
          _program: Program;
          _category: string;
          _visibility: QuizVisibility;
          _status: QuizStatus;
          _difficulty: QuizDifficulty;
          _allow_question_preview: boolean;
          _team_id: string | null;
          _tags: string[];
          _cover_image_path: string | null;
          _default_question_time_seconds: number;
          _randomize_questions: boolean;
          _randomize_answers: boolean;
          _show_explanations: boolean;
          _allow_multiple_attempts: boolean;
          _show_correct_answers: boolean;
          _allow_public_duplication: boolean;
          _allow_team_editing: boolean;
          _questions: Json;
        };
        Returns: string;
      };
      update_quiz: {
        Args: {
          _quiz_id: string;
          _title: string;
          _description: string;
          _program: Program;
          _category: string;
          _visibility: QuizVisibility;
          _status: QuizStatus;
          _difficulty: QuizDifficulty;
          _allow_question_preview: boolean;
          _team_id: string | null;
          _tags: string[];
          _cover_image_path: string | null;
          _default_question_time_seconds: number;
          _randomize_questions: boolean;
          _randomize_answers: boolean;
          _show_explanations: boolean;
          _allow_multiple_attempts: boolean;
          _show_correct_answers: boolean;
          _allow_public_duplication: boolean;
          _allow_team_editing: boolean;
          _questions: Json;
        };
        Returns: undefined;
      };
      get_quiz_editor: {
        Args: { _quiz_id: string };
        Returns: {
          quiz_id: string;
          title: string;
          description: string;
          program: string;
          category: string;
          visibility: string;
          status: string;
          question_id: string | null;
          question_position: number | null;
          prompt: string | null;
          options: string[] | null;
          correct_option_index: number | null;
          explanation: string | null;
          question_type: QuizQuestionType | null;
          correct_option_indices: number[] | null;
          image_path: string | null;
          point_value: number | null;
          time_limit_seconds: number | null;
        }[];
      };
      get_quiz_content_references: {
        Args: { _quiz_id: string };
        Returns: {
          competition_season: string | null;
          question_position: number | null;
          source_title: string | null;
          section_reference: string | null;
          page_reference: string | null;
          source_url: string | null;
        }[];
      };
      set_quiz_content_references: {
        Args: {
          _quiz_id: string;
          _competition_season: string | null;
          _sources: Json;
        };
        Returns: undefined;
      };
      start_quiz_attempt: {
        Args: { _quiz_id: string };
        Returns: Omit<QuizAttemptStart, "image_url">[];
      };
      submit_quiz_answer: {
        Args: {
          _attempt_id: string;
          _question_id: string;
          _selected_option_indices: number[];
        };
        Returns: QuizAnswerFeedback[];
      };
      advance_quiz_attempt: {
        Args: { _attempt_id: string };
        Returns: number;
      };
      get_quiz_attempt_progress: {
        Args: { _attempt_id: string };
        Returns: QuizAttemptProgress[];
      };
      get_quiz_attempt_resume: {
        Args: { _attempt_id: string };
        Returns: QuizAttemptResumeRow[];
      };
      finalize_quiz_attempt: {
        Args: { _attempt_id: string };
        Returns: QuizAttemptSummary[];
      };
      get_quiz_attempt_summary: {
        Args: { _attempt_id: string };
        Returns: QuizAttemptSummary[];
      };
      get_quiz_attempt_results: {
        Args: { _attempt_id: string };
        Returns: Omit<QuizAttemptResultRow, "image_url">[];
      };
      assign_quiz_to_team: {
        Args: { _team_id: string; _quiz_id: string; _due_at?: string | null };
        Returns: undefined;
      };
      assign_quiz_to_member: {
        Args: { _team_id: string; _quiz_id: string; _user_id: string; _due_at?: string | null };
        Returns: string;
      };
      assign_quiz_to_all_students: {
        Args: { _team_id: string; _quiz_id: string; _due_at?: string | null };
        Returns: number;
      };
      remove_quiz_member_assignment: {
        Args: { _assignment_id: string };
        Returns: undefined;
      };
      get_team_member_assignment_stats: {
        Args: { _team_id: string };
        Returns: TeamMemberAssignmentStats[];
      };
      remove_quiz_assignment: {
        Args: { _team_id: string; _quiz_id: string };
        Returns: undefined;
      };
      get_popular_public_quizzes: {
        Args: { _limit?: number };
        Returns: {
          id: string;
          title: string;
          description: string;
          program: Program;
          category: string;
          visibility: TeamVisibility;
          status: QuizStatus;
          created_at: string;
          updated_at: string;
          attempt_count: number;
        }[];
      };
      get_quiz_explorer: {
        Args: {
          _program?: string | null;
          _category?: string | null;
          _difficulty?: string | null;
          _search?: string | null;
          _sort?: string | null;
          _limit?: number | null;
          _offset?: number | null;
        };
        Returns: QuizExplorerRow[];
      };
      get_quiz_detail: {
        Args: { _quiz_id: string };
        Returns: Omit<QuizDetailData, "cover_image_url" | "competition_season" | "source_references">[];
      };
      get_public_quiz_question_preview: {
        Args: { _quiz_id: string };
        Returns: Omit<QuizQuestionPreview, "image_url">[];
      };
      set_quiz_favorite: {
        Args: { _quiz_id: string; _favorited: boolean };
        Returns: undefined;
      };
      get_my_favorite_quizzes: {
        Args: Record<string, never>;
        Returns: Quiz[];
      };
      set_quiz_status: {
        Args: { _quiz_id: string; _status: QuizStatus };
        Returns: undefined;
      };
      duplicate_quiz: {
        Args: { _quiz_id: string };
        Returns: string;
      };
      delete_quiz: {
        Args: { _quiz_id: string };
        Returns: undefined;
      };
      get_quiz_management_stats: {
        Args: { _quiz_id: string };
        Returns: {
          attempt_count: number;
          completed_count: number;
          average_score: number | null;
          best_score: number | null;
          question_count: number;
          favorite_count: number;
        }[];
      };
      rate_public_quiz: {
        Args: { _quiz_id: string; _rating: number };
        Returns: undefined;
      };
      get_home_dashboard_stats: {
        Args: Record<string, never>;
        Returns: {
          quizzes_completed: number;
          average_score: number | null;
          correct_answers: number;
          current_streak: number;
        }[];
      };
      get_home_recent_activity: {
        Args: { _limit?: number };
        Returns: {
          activity_type: "completed" | "created";
          attempt_id: string | null;
          quiz_id: string;
          quiz_title: string;
          program: Program;
          score: number | null;
          correct_count: number | null;
          total_questions: number | null;
          occurred_at: string;
        }[];
      };
      create_live_game: {
        Args: {
          _quiz_id: string;
          _timer_seconds?: number;
          _auto_advance?: boolean;
          _speed_bonus_enabled?: boolean;
          _host_session_id?: string;
        };
        Returns: { game_id: string; join_code: string }[];
      };
      join_live_game: {
        Args: { _join_code: string; _display_name: string; _participant_session_id: string };
        Returns: string;
      };
      get_live_game_snapshot: {
        Args: { _game_id: string; _participant_session_id: string };
        Returns: LiveGameSnapshotRow[];
      };
      start_live_game: {
        Args: { _game_id: string };
        Returns: undefined;
      };
      submit_live_game_answer: {
        Args: {
          _game_id: string;
          _question_position: number;
          _selected_option_indices: number[];
          _selected_option_index?: number | null;
          _participant_session_id?: string;
        };
        Returns: undefined;
      };
      advance_live_game: {
        Args: {
          _game_id: string;
          _expected_question_position: number;
          _expired_only?: boolean;
        };
        Returns: boolean;
      };
      skip_live_game_question: {
        Args: { _game_id: string; _expected_question_position: number };
        Returns: boolean;
      };
      get_live_game_my_question_score: {
        Args: { _game_id: string; _question_position: number };
        Returns: number | null;
      };
      end_live_game: {
        Args: { _game_id: string };
        Returns: undefined;
      };
      remove_live_game_player: {
        Args: { _game_id: string; _player_id: string };
        Returns: undefined;
      };
      cancel_live_game: {
        Args: { _game_id: string };
        Returns: undefined;
      };
      get_team_dashboard_stats: {
        Args: { _team_id: string };
        Returns: {
          member_count: number;
          student_count: number;
          coach_count: number;
          leadership_count: number;
          assigned_quiz_count: number;
          completed_attempt_count: number;
          active_learner_count: number;
        }[];
      };
      get_team_activity: {
        Args: { _team_id: string; _limit?: number };
        Returns: {
          attempt_id: string;
          member_display_name: string;
          quiz_id: string;
          quiz_title: string;
          score: number;
          correct_count: number;
          total_questions: number;
          occurred_at: string;
        }[];
      };
      get_team_leaderboard: {
        Args: { _team_id: string };
        Returns: {
          member_display_name: string;
          average_score: number | null;
          completed_attempts: number;
          correct_answers: number;
        }[];
      };
      get_public_player_leaderboard: {
        Args: { _metric?: string; _period?: string };
        Returns: PlayerLeaderboardEntry[];
      };
      get_public_team_leaderboard: {
        Args: { _metric?: string; _period?: string };
        Returns: PublicTeamLeaderboardEntry[];
      };
      get_team_rankings: {
        Args: { _team_id: string; _metric?: string; _period?: string };
        Returns: TeamLeaderboardEntry[];
      };
      get_public_quiz_leaderboard: {
        Args: { _quiz_id: string; _period?: string };
        Returns: QuizLeaderboardEntry[];
      };
      get_my_public_leaderboard_opt_in: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      get_my_achievement_progress: {
        Args: Record<string, never>;
        Returns: AchievementProgress[];
      };
      get_public_profile_achievements: {
        Args: { _username: string };
        Returns: AchievementProgress[];
      };
      get_my_profile_privacy_preferences: {
        Args: Record<string, never>;
        Returns: {
          public_stats_opt_in: boolean;
          public_team_affiliations_opt_in: boolean;
        }[];
      };
      get_my_notification_preferences: {
        Args: Record<string, never>;
        Returns: NotificationPreferences[];
      };
      update_my_notification_preferences: {
        Args: {
          _notify_team_invitations: boolean;
          _notify_quiz_activity: boolean;
          _notify_achievements: boolean;
        };
        Returns: undefined;
      };
      prepare_my_account_deletion: {
        Args: { _successor_username: string | null };
        Returns: undefined;
      };
      get_public_profile: {
        Args: { _username: string };
        Returns: PublicProfile[];
      };
      get_public_profile_stats: {
        Args: { _username: string };
        Returns: PublicProfileStats[];
      };
      get_public_profile_teams: {
        Args: { _username: string };
        Returns: PublicProfileTeam[];
      };
      get_public_profile_activity: {
        Args: { _username: string; _limit?: number };
        Returns: PublicProfileActivity[];
      };
      is_platform_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      platform_admin_is_target_admin: {
        Args: { _user_id: string };
        Returns: boolean;
      };
      report_public_quiz: {
        Args: {
          _quiz_id: string;
          _reason: QuizReportReason;
          _details?: string;
        };
        Returns: string;
      };
      platform_admin_stats: {
        Args: Record<string, never>;
        Returns: PlatformAdminStats[];
      };
      platform_admin_users: {
        Args: {
          _search?: string | null;
          _limit?: number;
          _offset?: number;
        };
        Returns: PlatformAdminUser[];
      };
      platform_admin_teams: {
        Args: {
          _search?: string | null;
          _limit?: number;
          _offset?: number;
        };
        Returns: PlatformAdminTeam[];
      };
      platform_admin_public_quizzes: {
        Args: {
          _search?: string | null;
          _limit?: number;
          _offset?: number;
        };
        Returns: PlatformAdminQuiz[];
      };
      platform_admin_reports: {
        Args: {
          _status?: "all" | QuizReportStatus;
          _limit?: number;
          _offset?: number;
        };
        Returns: PlatformAdminQuizReport[];
      };
      platform_admin_review_quiz_report: {
        Args: {
          _report_id: string;
          _status: QuizReportStatus;
          _resolution_note?: string;
        };
        Returns: undefined;
      };
      platform_admin_remove_public_quiz: {
        Args: { _quiz_id: string; _reason: string };
        Returns: undefined;
      };
      platform_admin_restore_quiz: {
        Args: { _quiz_id: string };
        Returns: undefined;
      };
      set_team_logo: {
        Args: { _team_id: string; _logo_path: string | null };
        Returns: undefined;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}
