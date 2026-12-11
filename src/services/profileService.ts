import { requireSupabase } from "../lib/supabase";
import type {
  Profile,
  Program,
  ProfileVisibility,
  PublicProfile,
  PublicProfileActivity,
  PublicProfileStats,
  PublicProfileTeam,
} from "../types/database";

export interface ProfileChanges {
  username: string | null;
  display_name: string;
  bio: string;
  preferred_program: Program | null;
  profile_visibility: ProfileVisibility;
  public_leaderboard_opt_in: boolean;
  public_stats_opt_in: boolean;
  public_team_affiliations_opt_in: boolean;
}

export async function getProfile(userId: string): Promise<Profile> {
  const client = requireSupabase();
  const [profileResult, leaderboardPreference, privacyPreference] = await Promise.all([
    client
      .from("profiles")
      .select("id,username,display_name,avatar_url,bio,preferred_program,profile_visibility,created_at")
      .eq("id", userId)
      .single(),
    client.rpc("get_my_public_leaderboard_opt_in"),
    client.rpc("get_my_profile_privacy_preferences"),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (leaderboardPreference.error) throw leaderboardPreference.error;
  if (privacyPreference.error) throw privacyPreference.error;
  const privacy = privacyPreference.data[0];
  if (!privacy) throw new Error("Your profile privacy settings could not be found.");
  return {
    ...profileResult.data,
    public_leaderboard_opt_in: leaderboardPreference.data,
    ...privacy,
  };
}

export async function getPublicProfile(username: string): Promise<PublicProfile | null> {
  const { data, error } = await requireSupabase().rpc("get_public_profile", {
    _username: username,
  });
  if (error) throw error;
  return data[0] ?? null;
}

export async function getPublicProfileStats(username: string): Promise<PublicProfileStats | null> {
  const { data, error } = await requireSupabase().rpc("get_public_profile_stats", {
    _username: username,
  });
  if (error) throw error;
  const stats = data[0];
  if (!stats) return null;
  return {
    ...stats,
    public_completed_attempts: Number(stats.public_completed_attempts),
    unique_public_quizzes_completed: Number(stats.unique_public_quizzes_completed),
    average_public_score: stats.average_public_score === null ? null : Number(stats.average_public_score),
    public_correct_answers: Number(stats.public_correct_answers),
    public_quizzes_created: Number(stats.public_quizzes_created),
  };
}

export async function getPublicProfileTeams(username: string): Promise<PublicProfileTeam[]> {
  const { data, error } = await requireSupabase().rpc("get_public_profile_teams", {
    _username: username,
  });
  if (error) throw error;
  return data;
}

export async function getPublicProfileActivity(username: string): Promise<PublicProfileActivity[]> {
  const { data, error } = await requireSupabase().rpc("get_public_profile_activity", {
    _username: username,
    _limit: 8,
  });
  if (error) throw error;
  return data;
}

export async function updateProfile(userId: string, changes: ProfileChanges): Promise<Profile> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("profiles")
    .update(changes)
    .eq("id", userId)
    .select("id,username,display_name,avatar_url,bio,preferred_program,profile_visibility,created_at")
    .single();
  if (error) throw error;
  const [leaderboardPreference, privacyPreference] = await Promise.all([
    client.rpc("get_my_public_leaderboard_opt_in"),
    client.rpc("get_my_profile_privacy_preferences"),
  ]);
  if (leaderboardPreference.error) throw leaderboardPreference.error;
  if (privacyPreference.error) throw privacyPreference.error;
  const privacy = privacyPreference.data[0];
  if (!privacy) throw new Error("Your profile privacy settings could not be found.");
  return {
    ...data,
    public_leaderboard_opt_in: leaderboardPreference.data,
    ...privacy,
  };
}

export async function updateAvatarPath(userId: string, path: string | null): Promise<void> {
  const { error } = await requireSupabase()
    .from("profiles")
    .update({ avatar_url: path })
    .eq("id", userId);
  if (error) throw error;
}

export async function getAvatarUrl(path: string): Promise<string> {
  const { data, error } = await requireSupabase()
    .storage
    .from("profile-avatars")
    .createSignedUrl(path, 5 * 60);
  if (error) throw error;
  return data.signedUrl;
}
