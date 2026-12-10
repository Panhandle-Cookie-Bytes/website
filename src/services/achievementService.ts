import { requireSupabase } from "../lib/supabase";
import type { AchievementProgress } from "../types/database";

export async function getMyAchievementProgress(): Promise<AchievementProgress[]> {
  const { data, error } = await requireSupabase().rpc("get_my_achievement_progress");
  if (error) throw error;
  return data;
}

export async function getPublicProfileAchievements(username: string): Promise<AchievementProgress[]> {
  const { data, error } = await requireSupabase().rpc("get_public_profile_achievements", {
    _username: username,
  });
  if (error) throw error;
  return data;
}
