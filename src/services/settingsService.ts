import { requireSupabase } from "../lib/supabase";
import type { NotificationPreferences } from "../types/database";

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const { data, error } = await requireSupabase().rpc("get_my_notification_preferences");
  if (error) throw error;
  const preferences = data[0];
  if (!preferences) throw new Error("Your notification preferences could not be found.");
  return preferences;
}

export async function saveNotificationPreferences(preferences: NotificationPreferences): Promise<void> {
  const { error } = await requireSupabase().rpc("update_my_notification_preferences", {
    _notify_team_invitations: preferences.notify_team_invitations,
    _notify_quiz_activity: preferences.notify_quiz_activity,
    _notify_achievements: preferences.notify_achievements,
  });
  if (error) throw error;
}

export async function requestAccountDeletion(successorUsername: string): Promise<void> {
  const { data, error } = await requireSupabase().functions.invoke("delete-account", {
    body: { successorUsername: successorUsername.trim() || null, confirmation: "DELETE" },
  });

  if (error) {
    let message = error.message;
    if ("context" in error && error.context instanceof Response) {
      const payload = await error.context.clone().json().catch(() => null) as { error?: unknown } | null;
      if (payload && typeof payload.error === "string") message = payload.error;
    }
    throw new Error(message);
  }
  if (typeof data !== "object" || data === null || !("deleted" in data) || data.deleted !== true) {
    throw new Error("Account deletion was not confirmed by the server.");
  }
}
