import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Clipboard,
  Crown,
  LoaderCircle,
  Radio,
  RefreshCw,
  SkipForward,
  Timer,
  Trophy,
  UserRoundX,
  UsersRound,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { ErrorDialog } from "../components/ErrorDialog";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabase";
import {
  advanceLiveGame,
  cancelLiveGame,
  endLiveGame,
  getLiveGameSnapshot,
  getLiveGameMyQuestionScore,
  linkLiveGameAccount,
  removeLiveGamePlayer,
  skipLiveGameQuestion,
  startLiveGame,
  submitLiveGameAnswer,
} from "../services/liveGameService";
import type { LiveGameSnapshotRow } from "../types/database";

function ordinalPlace(place: number) {
  const lastTwoDigits = place % 100;
  const suffix = lastTwoDigits >= 11 && lastTwoDigits <= 13
    ? "th"
    : place % 10 === 1
      ? "st"
      : place % 10 === 2
        ? "nd"
        : place % 10 === 3
          ? "rd"
          : "th";
  return `${place}${suffix}`;
}

export function LiveGamePage() {
  const { gameId = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [rows, setRows] = useState<LiveGameSnapshotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [removingPlayerId, setRemovingPlayerId] = useState<string | null>(null);
  const [linkingProvider, setLinkingProvider] = useState<"google" | "github" | null>(null);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<number[]>([]);
  const [pendingOptions, setPendingOptions] = useState<number[] | null>(null);
  const [earnedPoints, setEarnedPoints] = useState<number | null>(null);
  const [earnedPointsError, setEarnedPointsError] = useState<string | null>(null);
  const [doublePointsKey, setDoublePointsKey] = useState<string | null>(null);
  const lastScoredQuestionKey = useRef<string | null>(null);
  const lastAutoAdvanceKey = useRef<string | null>(null);
  const pendingAutoAdvanceKey = useRef<string | null>(null);
  const autoAdvanceRetryAfter = useRef(0);
  const serverClockAnchor = useRef<{ serverTimeMs: number; receivedAt: number } | null>(null);
  const getEstimatedServerNow = useCallback(() => {
    const anchor = serverClockAnchor.current;
    return anchor
      ? anchor.serverTimeMs + performance.now() - anchor.receivedAt
      : Date.now();
  }, []);

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    const requestStartedAt = performance.now();
    try {
      const nextRows = await getLiveGameSnapshot(gameId);
      const responseReceivedAt = performance.now();
      const serverTimeMs = Date.parse(nextRows[0]?.server_now ?? "");
      if (Number.isFinite(serverTimeMs)) {
        serverClockAnchor.current = {
          serverTimeMs: serverTimeMs + (responseReceivedAt - requestStartedAt) / 2,
          receivedAt: responseReceivedAt,
        };
      }
      setRows(nextRows);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load this game room.");
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    void refresh(true);
    const client = supabase;
    if (!client) return;
    const channel = client
      .channel(`live-game-${gameId}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "live_games",
        filter: `id=eq.${gameId}`,
      }, () => { void refresh(); })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeError(null);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setRealtimeError("Live updates are unavailable. The room will keep checking for updates.");
        }
      });
    return () => { void client.removeChannel(channel); };
  }, [gameId, refresh]);

  const game = rows[0] ?? null;
  const isHost = game?.is_host ?? false;
  const isStudentLive = Boolean(game && !isHost && game.status === "running");
  const isHostLive = Boolean(game && isHost && game.status === "running");
  const isFocusedLive = isStudentLive || isHostLive;
  useEffect(() => {
    if (isFocusedLive) {
      document.body.classList.add("game-player-focus");
      return () => document.body.classList.remove("game-player-focus");
    }
    document.body.classList.remove("game-player-focus");
    return undefined;
  }, [isFocusedLive]);

  useEffect(() => {
    setSelectedOptions([]);
  }, [game?.game_id, game?.current_question_position]);

  const players = useMemo(
    () => rows.filter((row) => row.player_display_name !== null),
    [rows],
  );
  const rankedPlayers = useMemo(
    () => players
      .map((player, originalIndex) => ({ player, originalIndex }))
      .sort((left, right) => (right.player.player_score ?? 0) - (left.player.player_score ?? 0)
        || left.originalIndex - right.originalIndex)
      .map(({ player }) => player),
    [players],
  );
  const ownPlayer = players.find((player) => player.is_current_user) ?? null;
  useEffect(() => {
    if (!game || (game.phase !== "results" && game.phase !== "leaderboard") || isHost || !ownPlayer) {
      if (game?.phase === "question") {
        setEarnedPoints(null);
        setEarnedPointsError(null);
      }
      return;
    }
    const questionKey = `${game.game_id}:${game.current_question_position}`;
    if (lastScoredQuestionKey.current === questionKey) return;
    let active = true;
    setEarnedPoints(null);
    setEarnedPointsError(null);
    void getLiveGameMyQuestionScore(game.game_id, game.current_question_position)
      .then((score) => {
        if (active) {
          setEarnedPoints(score ?? 0);
          lastScoredQuestionKey.current = questionKey;
        }
      })
      .catch((scoreError: unknown) => {
        if (active) {
          const message = scoreError instanceof Error ? scoreError.message : "Could not load points earned for this question.";
          setEarnedPointsError(message);
          setError(message);
        }
      });
    return () => { active = false; };
  }, [game?.current_question_position, game?.game_id, game?.phase, isHost, ownPlayer?.player_id]);
  useEffect(() => {
    if (!game || game.status !== "running" || game.phase !== "question"
      || game.question_type === "slide" || game.question_point_value !== 2000) {
      setDoublePointsKey(null);
      return;
    }
    const key = `${game.game_id}:${game.current_question_position}`;
    setDoublePointsKey(key);
    const timeoutId = window.setTimeout(() => setDoublePointsKey((current) => current === key ? null : current), 7000);
    return () => window.clearTimeout(timeoutId);
  }, [game?.game_id, game?.current_question_position, game?.phase, game?.question_point_value, game?.question_type, game?.status]);
  const activeDeadline = game?.phase === "results"
    ? game.results_deadline
    : game?.phase === "question" ? game.question_deadline : game?.results_deadline;
  const deadlineMs = activeDeadline ? Date.parse(activeDeadline) : null;

  useEffect(() => {
    if (!deadlineMs || game?.status !== "running") {
      setSecondsLeft(0);
      return;
    }
    const updateTime = () => setSecondsLeft(Math.max(0, Math.ceil((deadlineMs - getEstimatedServerNow()) / 1000)));
    updateTime();
    const timerId = window.setInterval(updateTime, 250);
    return () => window.clearInterval(timerId);
  }, [deadlineMs, game?.status, getEstimatedServerNow]);

  useEffect(() => {
    if (game?.status !== "running" || !realtimeError) return;
    const refreshId = window.setInterval(() => { void refresh(); }, 2000);
    return () => window.clearInterval(refreshId);
  }, [game?.status, realtimeError, refresh]);

  useEffect(() => {
    if (!game || game.status !== "running" || secondsLeft > 0
      || (game.phase !== "question" && !game.auto_advance)
      || (!isHost && !ownPlayer)) return;
    const expiredAt = game.phase === "question" ? game.question_deadline : game.results_deadline;
    if (!expiredAt || Date.parse(expiredAt) > getEstimatedServerNow()) return;
    const advanceKey = `${game.game_id}:${game.current_question_position}:${game.phase}`;
    if (lastAutoAdvanceKey.current === advanceKey
      || pendingAutoAdvanceKey.current === advanceKey
      || performance.now() < autoAdvanceRetryAfter.current) return;
    pendingAutoAdvanceKey.current = advanceKey;
    void advanceLiveGame(game.game_id, game.current_question_position, true)
      .then((advanced) => {
        if (advanced) {
          lastAutoAdvanceKey.current = advanceKey;
          return refresh();
        }
        autoAdvanceRetryAfter.current = performance.now() + 800;
        return undefined;
      })
      .catch((advanceError: unknown) => {
        setError(advanceError instanceof Error ? advanceError.message : "The game could not advance automatically.");
        autoAdvanceRetryAfter.current = performance.now() + 1500;
      })
      .finally(() => {
        if (pendingAutoAdvanceKey.current === advanceKey) pendingAutoAdvanceKey.current = null;
      });
  }, [game, getEstimatedServerNow, isHost, ownPlayer, refresh, secondsLeft]);

  async function handleStart() {
    if (!game) return;
    setBusy(true);
    setError(null);
    try {
      await startLiveGame(game.game_id);
      await refresh();
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : "Could not start the game.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvance() {
    if (!game) return;
    setBusy(true);
    setError(null);
    try {
      await advanceLiveGame(game.game_id, game.current_question_position, false);
      await refresh();
    } catch (advanceError) {
      setError(advanceError instanceof Error ? advanceError.message : "Could not advance the game.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipQuestion() {
    if (!game) return;
    setBusy(true);
    setError(null);
    try {
      const skipped = await skipLiveGameQuestion(game.game_id, game.current_question_position);
      await refresh();
      if (!skipped) setError("The question changed before it could be skipped. The game has been refreshed.");
    } catch (skipError) {
      setError(skipError instanceof Error ? skipError.message : "Could not skip this question.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!game) return;
    setBusy(true);
    setError(null);
    try {
      await cancelLiveGame(game.game_id);
      await refresh();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : "Could not cancel the game.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEndGame() {
    if (!game) return;
    setBusy(true);
    setError(null);
    try {
      await endLiveGame(game.game_id);
      navigate("/games");
    } catch (endError) {
      setError(endError instanceof Error ? endError.message : "Could not end the game.");
      setBusy(false);
    }
  }

  async function handleRemovePlayer(playerId: string) {
    if (!game) return;
    setRemovingPlayerId(playerId);
    setError(null);
    try {
      await removeLiveGamePlayer(game.game_id, playerId);
      await refresh();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Could not remove that player.");
    } finally {
      setRemovingPlayerId(null);
    }
  }

  async function handleAnswer(optionIndices: number[]) {
    if (!game || !ownPlayer || game.status !== "running" || game.phase !== "question") return;
    if (!optionIndices.length) return;
    setBusy(true);
    setPendingOptions(optionIndices);
    setError(null);
    try {
      await submitLiveGameAnswer(game.game_id, game.current_question_position, optionIndices);
      await refresh();
    } catch (answerError) {
      setError(answerError instanceof Error ? answerError.message : "Your answer could not be submitted.");
    } finally {
      setPendingOptions(null);
      setBusy(false);
    }
  }

  async function handleCopyCode() {
    if (!game?.join_code) return;
    setError(null);
    try {
      await navigator.clipboard.writeText(game.join_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (copyError) {
      setError(copyError instanceof Error ? `Could not copy the game PIN: ${copyError.message}` : "Could not copy the game PIN.");
    }
  }

  async function handleLinkAccount(provider: "google" | "github") {
    if (!game) return;
    setLinkingProvider(provider);
    setLinkMessage(null);
    setError(null);
    try {
      await linkLiveGameAccount(game.game_id, provider);
      setLinkMessage(`Continue with ${provider === "google" ? "Google" : "GitHub"} to connect your account.`);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : "Could not connect your account.");
      setLinkingProvider(null);
    }
  }

  if (loading) {
    return <section className="account-page game-room-page"><p role="status">Loading game room…</p></section>;
  }

  if (!game) {
    return (
      <section className="account-page game-room-page">
        <ErrorDialog message={error ?? "This game is unavailable."} />
        <Link className="button button-secondary" to="/games/join"><ArrowLeft size={16} aria-hidden="true" /> Join a game</Link>
      </section>
    );
  }

  const ownAnswerSubmitted = ownPlayer?.has_answered_current_question ?? false;
  const isMultiSelect = game.question_type === "multiple_select";
  const isSlide = game.question_type === "slide";
  const doublePointsVisible = doublePointsKey === `${game.game_id}:${game.current_question_position}`;
  const joinUrl = game.join_code
    ? `${window.location.origin}/games/join?pin=${encodeURIComponent(game.join_code)}`
    : null;
  const timerProgressTotal = game.phase === "question" ? game.timer_seconds : 5;
  const maxAnswerCount = Math.max(1, ...(game.answer_counts ?? []));
  const correctAnswerOptions = game.question_options?.filter((_, index) => (
    game.correct_option_indices?.includes(index) ?? game.correct_option_index === index
  )) ?? [];
  const ownScore = ownPlayer?.player_score ?? 0;
  const ownPlaceIndex = rankedPlayers.findIndex((player) => player.is_current_user);
  const ownPlace = ownPlaceIndex >= 0 ? ownPlaceIndex + 1 : null;
  const playersAroundOwnPlace = ownPlaceIndex >= 0
    ? rankedPlayers.slice(Math.max(0, ownPlaceIndex - 1), ownPlaceIndex + 2)
    : [];

  return (
    <section className={`account-page game-room-page${isHost ? " game-room-host" : ""}${isStudentLive ? " game-room-student" : ""}${isHostLive ? " game-room-host-live" : ""}`}>
      {!isFocusedLive && (
        <>
          <Link className="text-link game-back-link" to={isHost ? "/games" : "/games/join"}><ArrowLeft size={15} aria-hidden="true" /> {isHost ? "Games" : "Join games"}</Link>
          <header className="game-room-heading">
            <div>
              <span className="eyebrow"><span className="eyebrow-mark" /> {isHost ? "Host room" : "Player room"}</span>
              <h1>{game.quiz_title}</h1>
              <p>Hosted by {game.host_display_name}</p>
            </div>
            <div className="game-heading-actions">
              <button className="button button-secondary game-refresh-button" type="button" disabled={loading} onClick={() => void refresh(true)}>
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </button>
              <span className={`game-status-badge game-status-${game.status}`}>
                <span aria-hidden="true" /> {game.status}
              </span>
            </div>
          </header>
        </>
      )}

      {error && <ErrorDialog message={error} />}
      {realtimeError && !isStudentLive && <p className="notice game-realtime-notice" role="status">{realtimeError}</p>}
      {isHostLive && (
        <button className="button button-secondary game-host-exit" type="button" disabled={busy} onClick={() => void handleEndGame()}>
          {busy ? "Ending quiz…" : "End quiz"}
        </button>
      )}
      {!isHost && ownPlayer && !isStudentLive && (
        <div className="game-player-hud" aria-label="Your game status">
          <strong>{ownPlayer.player_display_name}</strong>
          <span>{ownPlayer.player_score ?? 0} pts</span>
        </div>
      )}

      {game.status === "lobby" && (
        <div className="account-panel panel game-lobby-panel">
          <div className="game-lobby-intro">
            <div className="game-card-icon"><Radio size={21} aria-hidden="true" /></div>
            <div>
              <h2>{isHost ? "Your room is ready" : "You’re in the lobby"}</h2>
              <p>{isHost ? "Share the PIN or QR code with players. Anyone with the PIN can join as a guest." : "Wait for the host to start. Your guest session reconnects if you refresh this page."}</p>
            </div>
          </div>
          {isHost && game.join_code && (
            <div className="game-share-layout">
              <div className="game-code-share">
                <div><span>Game PIN</span><strong>{game.join_code}</strong></div>
                <button className="button button-secondary" type="button" onClick={() => void handleCopyCode()}>
                  {copied ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />}
                  {copied ? "Copied" : "Copy PIN"}
                </button>
              </div>
              {joinUrl && (
                <div className="game-qr-panel">
                  <QRCodeSVG value={joinUrl} size={160} level="M" title={`Join ${game.quiz_title}`} />
                  <span>Scan to join</span>
                </div>
              )}
            </div>
          )}
          <div className="game-roster-heading"><h3>Players</h3><span>{players.length} joined</span></div>
          <PlayerList players={rankedPlayers} canRemove={isHost} removingPlayerId={removingPlayerId} onRemove={(id) => void handleRemovePlayer(id)} />
          {isHost ? (
            <div className="game-host-actions">
              <button className="button button-secondary" type="button" disabled={busy} onClick={() => void handleCancel()}>
                Cancel room
              </button>
              <button className="button button-primary" type="button" disabled={busy || players.length === 0} onClick={() => void handleStart()}>
                {busy ? "Starting…" : "Start game"} <Radio size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="game-wait-message" role="status"><LoaderCircle size={16} aria-hidden="true" /> Waiting for the host…</p>
          )}
        </div>
      )}

      {game.status === "running" && (
        <div className={`game-play-layout${isHost ? " game-play-host" : ""}${isStudentLive ? " game-play-student" : ""}`}>
          {doublePointsVisible && game.phase === "question" ? (
            <section className="game-double-points-screen" role="status" aria-live="assertive">
              <span>DOUBLE POINTS!!!</span>
            </section>
          ) : isStudentLive && game.phase === "results" ? (
            <section className={`game-player-result-screen${ownPlayer?.your_answer_correct ? " is-correct" : ownAnswerSubmitted ? " is-incorrect" : " is-unanswered"}`}>
              <header className="game-player-result-topline">
                <Link to="/games/join">Quit</Link>
                <span>{game.current_question_position} of {game.question_count}</span>
                <strong>{ownScore}</strong>
              </header>
              <div className="game-player-result-content" aria-live="polite">
                <h2>{ownPlayer?.your_answer_correct ? "Correct" : ownAnswerSubmitted ? "Incorrect" : "Time’s up"}</h2>
                <p className="game-player-result-question">{game.question_prompt}</p>
                <div className="game-player-correct-answer">
                  <span>Correct answer</span>
                  <strong>{correctAnswerOptions.join(", ")}</strong>
                </div>
                {ownPlayer?.your_answer_correct
                  ? <Check size={64} aria-hidden="true" />
                  : <X size={64} aria-hidden="true" />}
                <div className="game-player-result-points">
                  {earnedPoints !== null
                    ? `${earnedPoints} points earned`
                    : earnedPointsError ? "Points unavailable" : "Calculating points…"}
                </div>
              </div>
            </section>
          ) : isStudentLive && game.phase === "leaderboard" ? (
            <section className="game-player-leaderboard-screen">
              <header className="game-player-result-topline">
                <Link to="/games/join">Quit</Link>
                <span>Leaderboard</span>
                <strong>{ownScore} pts</strong>
              </header>
              <div className="game-player-leaderboard-content">
                <div className="game-player-leaderboard-heading">
                  <Trophy size={30} aria-hidden="true" />
                  <h2>Your ranking</h2>
                  {ownPlace !== null && <span>{ordinalPlace(ownPlace)} place</span>}
                </div>
                {playersAroundOwnPlace.length > 0 ? (
                  <ol className="game-player-neighbor-list">
                    {playersAroundOwnPlace.map((player) => (
                      <li className={player.is_current_user ? "is-current-user" : ""} key={player.player_id}>
                        <span>{rankedPlayers.indexOf(player) + 1}</span>
                        <strong>{player.player_display_name}{player.is_current_user ? " (you)" : ""}</strong>
                        <b>{player.player_score ?? 0} pts</b>
                      </li>
                    ))}
                  </ol>
                ) : <p>Your score will appear here when the leaderboard is ready.</p>}
              </div>
            </section>
          ) : isHost && game.phase === "leaderboard" ? (
            <section className="account-panel panel game-host-leaderboard">
              <div className="game-host-leaderboard-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-mark" /> Question {game.current_question_position} complete</span>
                  <h2><Trophy size={21} aria-hidden="true" /> Top 10 leaderboard</h2>
                </div>
                <div className="game-running-host-actions">
                  <button className="button button-primary" type="button" disabled={busy} onClick={() => void handleAdvance()}>
                    {busy ? "Updating…" : game.current_question_position === game.question_count ? "Finish game" : "Next question"}
                    <SkipForward size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <PlayerList players={rankedPlayers.slice(0, 10)} results />
              {players.length > 10 && <p className="game-leaderboard-caption">Showing the top 10 of {players.length} players.</p>}
            </section>
          ) : (
          <>
            {isHost && (
              <div className="game-host-toolbar">
                {game.phase === "question" && !isSlide && (
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => void handleSkipQuestion()}>
                    <SkipForward size={15} aria-hidden="true" /> Skip question
                  </button>
                )}
                <button className="button button-primary game-next-button" type="button" disabled={busy} onClick={() => isSlide ? void handleSkipQuestion() : void handleAdvance()}>
                  {busy
                    ? "Updating…"
                    : game.phase === "question"
                      ? isSlide ? "Next" : "Reveal answer"
                      : game.current_question_position === game.question_count ? "Finish game" : "Show leaderboard"}
                </button>
              </div>
            )}
            <section className={`account-panel panel game-question-panel${isStudentLive ? " game-question-player" : ""}`}>
              <div className="game-question-topline">
                {isHost
                  ? <span>{game.phase === "results" ? "Results" : "Question"} {game.current_question_position} of {game.question_count}</span>
                  : <span className="sr-only">Question {game.current_question_position} of {game.question_count}</span>}
                {!isSlide && (
                  <span className={`game-timer${secondsLeft <= 5 && game.phase === "question" ? " game-timer-urgent" : ""}`}>
                    <Timer size={16} aria-hidden="true" />
                    {game.phase === "results" && !game.auto_advance ? "Results" : `${secondsLeft}s`}
                  </span>
                )}
              </div>
              {!isSlide && (
                <div className="game-timer-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, Math.max(0, (secondsLeft / timerProgressTotal) * 100))}%` }} />
                </div>
              )}
              {isSlide ? (
                <div className="game-slide-content">
                  <h2>{game.question_prompt}</h2>
                  <p>{game.question_options?.[0] ?? ""}</p>
                </div>
              ) : (
                <>
                  <h2>{game.question_prompt}</h2>
                  {isMultiSelect && <p className="game-question-instruction">Select all that apply.</p>}
                </>
              )}

            {game.phase === "question" && isHost && ownAnswerSubmitted && (
              <div className="game-answer-waiting" role="status" aria-live="polite">
                <span className="game-answer-waiting-icon"><Check size={23} aria-hidden="true" /></span>
                <h3>Too fast? Hopefully that was the right answer!</h3>
                <p>Your answer is locked in and hidden until everyone has submitted.</p>
                <strong>Max points: {game.question_point_value ?? 1000}</strong>
                <small>Correct answers earn more when you answer faster.</small>
              </div>
            )}

            {game.phase === "question" && !isSlide && game.question_options && (!ownAnswerSubmitted || !isHost) && (
              <>
                <div className="game-answer-options">
                  {game.question_options.map((option, index) => {
                    const selected = ownAnswerSubmitted
                      ? (ownPlayer?.own_selected_option_indices ?? []).includes(index)
                        || ownPlayer?.own_selected_option_index === index
                      : isMultiSelect
                        ? selectedOptions.includes(index)
                        : ownPlayer?.own_selected_option_index === index;
                    return (
                      <button
                        className={`game-answer-option${selected ? " is-selected" : ""}`}
                        key={`${index}-${option}`}
                        type="button"
                        aria-pressed={selected}
                        disabled={!ownPlayer || ownAnswerSubmitted || busy || secondsLeft === 0}
                        onClick={() => {
                          if (isMultiSelect) {
                            setSelectedOptions((current) => current.includes(index)
                              ? current.filter((selectedIndex) => selectedIndex !== index)
                              : [...current, index].sort((left, right) => left - right));
                          } else {
                            void handleAnswer([index]);
                          }
                        }}
                      >
                        <span className="game-option-letter">{String.fromCharCode(65 + index)}</span>
                        <span>{option}</span>
                        {pendingOptions?.includes(index) && <LoaderCircle size={17} aria-label="Submitting answer" />}
                        {selected && !pendingOptions?.includes(index) && <Check size={17} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                {!ownPlayer && !isHost && <ErrorDialog message="You’re not registered as a player in this room." />}
                {isMultiSelect && !isHost && !ownAnswerSubmitted && (
                  <button
                    className="button button-primary game-submit-answer"
                    type="button"
                    disabled={!ownPlayer || selectedOptions.length === 0 || busy || secondsLeft === 0}
                    onClick={() => void handleAnswer(selectedOptions)}
                  >
                    {busy ? <><LoaderCircle size={16} aria-hidden="true" /> Submitting…</> : "Submit answer"}
                  </button>
                )}
              </>
            )}

            {game.phase === "results" && game.question_options && (
              <div className="game-question-results" aria-live="polite">
                <h3>Answer results</h3>
                {game.question_options.map((option, index) => {
                  const count = game.answer_counts?.[index] ?? 0;
                  const correct = game.correct_option_indices?.includes(index)
                    ?? game.correct_option_index === index;
                  const yourAnswer = (ownPlayer?.own_selected_option_indices ?? []).includes(index)
                    || ownPlayer?.own_selected_option_index === index;
                  return (
                    <div className={`game-result-choice${correct ? " is-correct" : ""}${yourAnswer ? " is-your-answer" : ""}`} key={`${index}-${option}`}>
                      <div className="game-result-choice-label">
                        <span className="game-option-letter">{String.fromCharCode(65 + index)}</span>
                        <span>{option}</span>
                        {correct && <strong>Correct</strong>}
                        {yourAnswer && <em>Your answer</em>}
                        <small>{count}</small>
                      </div>
                      <div className="game-result-track" aria-hidden="true">
                        <span style={{ width: `${Math.max(count > 0 ? 4 : 0, (count / maxAnswerCount) * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
                {ownPlayer && ownAnswerSubmitted && (
                  <p className={`game-answer-feedback${ownPlayer.your_answer_correct ? " is-correct" : " is-incorrect"}`} role="status">
                    {ownPlayer.your_answer_correct ? "Correct answer!" : "Not quite. Keep going!"}
                  </p>
                )}
                {ownPlayer && !ownAnswerSubmitted && <p className="game-answer-feedback">No answer submitted for this question.</p>}
                {!isHost && ownPlayer && earnedPoints !== null && (
                  <div className="game-earned-points" role="status" aria-live="polite">
                    <span>{ownAnswerSubmitted && ownPlayer.your_answer_correct ? "You earned" : "Points earned"}</span>
                    <strong>+{earnedPoints} pts</strong>
                  </div>
                )}
              </div>
            )}
            </section>
          </>
          )}
        </div>
      )}

      {game.status === "completed" && (
        <section className="account-panel panel game-results-panel">
          <div className="game-results-heading">
            <span className="game-card-icon"><Trophy size={22} aria-hidden="true" /></span>
            <div><span className="eyebrow"><span className="eyebrow-mark" /> Game complete</span><h2>Final leaderboard</h2></div>
          </div>
          <ol className="game-podium" aria-label="Top five players">
            {rankedPlayers.slice(0, 5).map((player, index) => (
              <li className={`game-podium-place game-podium-place-${index + 1}`} key={player.player_id}>
                <span>{index + 1}</span>
                <strong>{player.player_display_name}{player.is_current_user ? " (you)" : ""}</strong>
                <b>{player.player_score ?? 0} pts</b>
              </li>
            ))}
          </ol>
          <div className="game-final-standings">
            <h3>All participants <span>{rankedPlayers.length}</span></h3>
            <div className="game-final-standings-scroll">
              <PlayerList players={rankedPlayers} results />
            </div>
          </div>
          {user?.is_anonymous && ownPlayer && (
            <div className="game-link-account">
              <div><h3>Keep your results</h3><p>Connect an account to associate this guest game with your profile.</p></div>
              {linkMessage && <p className="notice notice-success" role="status">{linkMessage}</p>}
              <div className="game-link-buttons">
                <button className="button button-secondary" type="button" disabled={linkingProvider !== null} onClick={() => void handleLinkAccount("google")}>
                  {linkingProvider === "google" ? "Connecting…" : "Connect Google"}
                </button>
                <button className="button button-secondary" type="button" disabled={linkingProvider !== null} onClick={() => void handleLinkAccount("github")}>
                  {linkingProvider === "github" ? "Connecting…" : "Connect GitHub"}
                </button>
              </div>
            </div>
          )}
          <Link className="button button-primary" to="/games/join">Join another game <ArrowLeft size={16} aria-hidden="true" /></Link>
        </section>
      )}

      {game.status === "cancelled" && (
        <section className="account-panel panel game-closed-panel">
          <h2>This game room was cancelled.</h2>
          <p>The host ended this room before the results were finalized.</p>
          <Link className="button button-secondary" to="/games/join">Join another game</Link>
        </section>
      )}
    </section>
  );
}

function PlayerList({
  players,
  compact = false,
  results = false,
  canRemove = false,
  removingPlayerId = null,
  onRemove,
}: {
  players: LiveGameSnapshotRow[];
  compact?: boolean;
  results?: boolean;
  canRemove?: boolean;
  removingPlayerId?: string | null;
  onRemove?: (playerId: string) => void;
}) {
  if (!players.length) {
    return <div className="game-empty-state"><UsersRound size={20} aria-hidden="true" /><span>No players have joined yet.</span></div>;
  }

  return (
    <ol className={`game-player-list${compact ? " game-player-list-compact" : ""}${results ? " game-player-list-results" : ""}${canRemove ? " game-player-list-removable" : ""}`}>
      {players.map((player, index) => {
        const playerId = player.player_id;
        return (
          <li key={playerId ?? `${player.player_display_name}-${index}`}>
            <span className="game-player-rank">{index === 0 && results ? <Crown size={15} aria-label="First place" /> : index + 1}</span>
            <span className="game-player-name">{player.player_display_name}{player.is_current_user ? " (you)" : ""}</span>
            {player.has_answered_current_question && !results && <Check className="game-player-answered" size={15} aria-label="Answered" />}
            <strong>{player.player_score ?? 0}<small> pts</small></strong>
            {canRemove && playerId && onRemove && (
              <button
                className="game-remove-player"
                type="button"
                aria-label={`Remove ${player.player_display_name}`}
                title={`Remove ${player.player_display_name}`}
                disabled={removingPlayerId === playerId}
                onClick={() => onRemove(playerId)}
              >
                {removingPlayerId === playerId
                  ? <LoaderCircle size={15} aria-label="Removing player" />
                  : <UserRoundX size={15} aria-hidden="true" />}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
