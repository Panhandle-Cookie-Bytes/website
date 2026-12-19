import { requireSupabase } from "../lib/supabase";
import type { LiveGameSnapshotRow } from "../types/database";
import type { Provider, User } from "@supabase/supabase-js";

export interface LiveGameOptions {
  timerSeconds: number;
  autoAdvance: boolean;
}

export function getLiveGameParticipantSessionId(): string {
  const storageKey = "live-game-participant-session";
  let sessionId = window.sessionStorage.getItem(storageKey);
  if (!sessionId) {
    sessionId = typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem(storageKey, sessionId);
  }
  return sessionId;
}

export async function createLiveGame(
  quizId: string,
  options: LiveGameOptions = {
    timerSeconds: 20,
    autoAdvance: false,
  },
): Promise<{ gameId: string; joinCode: string }> {
  const { data, error } = await requireSupabase().rpc("create_live_game", {
    _quiz_id: quizId,
    _timer_seconds: options.timerSeconds,
    _auto_advance: options.autoAdvance,
    _speed_bonus_enabled: true,
    _host_session_id: getLiveGameParticipantSessionId(),
  });
  if (error) throw error;
  const result = data[0];
  if (!result) throw new Error("The game room was not created. Check your game list before retrying.");
  return { gameId: result.game_id, joinCode: result.join_code };
}

export async function ensureLiveGameSession(): Promise<User> {
  const client = requireSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (sessionData.session?.user) return sessionData.session.user;

  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw error;
  if (!data.user) throw new Error("Could not start a guest session. Please try again.");
  return data.user;
}

export async function joinLiveGame(joinCode: string, displayName: string): Promise<string> {
  await ensureLiveGameSession();
  const { data, error } = await requireSupabase().rpc("join_live_game", {
    _join_code: joinCode.trim(),
    _display_name: displayName.trim(),
    _participant_session_id: getLiveGameParticipantSessionId(),
  });
  if (error) throw error;
  if (!data) throw new Error("The game could not be joined. Check the code and try again.");
  return data;
}

export async function linkLiveGameAccount(gameId: string, provider: Provider): Promise<void> {
  const redirectTo = new URL("/auth/callback", window.location.origin);
  redirectTo.searchParams.set("next", `/games/${gameId}`);
  const { error } = await requireSupabase().auth.linkIdentity({
    provider,
    options: { redirectTo: redirectTo.toString() },
  });
  if (error) throw error;
}

export async function getLiveGameSnapshot(gameId: string): Promise<LiveGameSnapshotRow[]> {
  const { data, error } = await requireSupabase().rpc("get_live_game_snapshot", {
    _game_id: gameId,
    _participant_session_id: getLiveGameParticipantSessionId(),
  });
  if (error) throw error;
  if (!data.length) throw new Error("This game could not be found or is unavailable to your account.");
  return data;
}

export async function startLiveGame(gameId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("start_live_game", { _game_id: gameId });
  if (error) throw error;
}

export async function submitLiveGameAnswer(
  gameId: string,
  questionPosition: number,
  selectedOptionIndices: number[],
): Promise<void> {
  const { error } = await requireSupabase().rpc("submit_live_game_answer", {
    _game_id: gameId,
    _question_position: questionPosition,
    _selected_option_indices: selectedOptionIndices,
    _selected_option_index: null,
    _participant_session_id: getLiveGameParticipantSessionId(),
  });
  if (error) throw error;
}

export async function advanceLiveGame(
  gameId: string,
  expectedQuestionPosition: number,
  expiredOnly: boolean,
): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc("advance_live_game", {
    _game_id: gameId,
    _expected_question_position: expectedQuestionPosition,
    _expired_only: expiredOnly,
  });
  if (error) throw error;
  return data;
}

export async function skipLiveGameQuestion(gameId: string, questionPosition: number): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc("skip_live_game_question", {
    _game_id: gameId,
    _expected_question_position: questionPosition,
  });
  if (error) throw error;
  return data;
}

export async function getLiveGameMyQuestionScore(gameId: string, questionPosition: number): Promise<number | null> {
  const { data, error } = await requireSupabase().rpc("get_live_game_my_question_score", {
    _game_id: gameId,
    _question_position: questionPosition,
  });
  if (error) throw error;
  return data;
}

export async function cancelLiveGame(gameId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("cancel_live_game", { _game_id: gameId });
  if (error) throw error;
}

export async function endLiveGame(gameId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("end_live_game", { _game_id: gameId });
  if (error) throw error;
}

export async function removeLiveGamePlayer(gameId: string, playerId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("remove_live_game_player", {
    _game_id: gameId,
    _player_id: playerId,
  });
  if (error) throw error;
}
