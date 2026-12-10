import { requireSupabase } from "../lib/supabase";
import type {
  LeaderboardPeriod,
  PlayerLeaderboardEntry,
  PublicTeamLeaderboardEntry,
  QuizLeaderboardEntry,
  TeamLeaderboardEntry,
} from "../types/database";

export type GlobalLeaderboardMetric = "top_scores" | "most_correct" | "most_completed";
export type TeamCompetitionMetric = "average_score" | "most_completed";
export type TeamMemberLeaderboardMetric = "highest_scores" | "most_completed";

export async function getPublicPlayerLeaderboard(
  metric: GlobalLeaderboardMetric,
  period: LeaderboardPeriod,
): Promise<PlayerLeaderboardEntry[]> {
  const { data, error } = await requireSupabase().rpc("get_public_player_leaderboard", {
    _metric: metric,
    _period: period,
  });
  if (error) throw error;
  return data.map((entry) => ({ ...entry, metric_value: Number(entry.metric_value) }));
}

export async function getPublicTeamLeaderboard(
  metric: TeamCompetitionMetric,
  period: LeaderboardPeriod,
): Promise<PublicTeamLeaderboardEntry[]> {
  const { data, error } = await requireSupabase().rpc("get_public_team_leaderboard", {
    _metric: metric,
    _period: period,
  });
  if (error) throw error;
  return data.map((entry) => ({ ...entry, metric_value: Number(entry.metric_value) }));
}

export async function getTeamRankings(
  teamId: string,
  metric: TeamMemberLeaderboardMetric,
  period: LeaderboardPeriod,
): Promise<TeamLeaderboardEntry[]> {
  const { data, error } = await requireSupabase().rpc("get_team_rankings", {
    _team_id: teamId,
    _metric: metric,
    _period: period,
  });
  if (error) throw error;
  return data.map((entry) => ({
    ...entry,
    metric_value: entry.metric_value === null ? null : Number(entry.metric_value),
  }));
}

export async function getPublicQuizLeaderboard(
  quizId: string,
  period: LeaderboardPeriod,
): Promise<QuizLeaderboardEntry[]> {
  const { data, error } = await requireSupabase().rpc("get_public_quiz_leaderboard", {
    _quiz_id: quizId,
    _period: period,
  });
  if (error) throw error;
  return data;
}
