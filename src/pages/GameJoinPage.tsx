import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Gamepad2 } from "lucide-react";
import { ErrorDialog } from "../components/ErrorDialog";
import { useAuth } from "../contexts/AuthContext";
import { supabase, supabaseConfigError } from "../lib/supabase";
import { joinLiveGame } from "../services/liveGameService";

const JOIN_CODE_PATTERN = /\D/g;
const JOIN_CODE_MIN_LENGTH = 6;
const JOIN_CODE_MAX_LENGTH = 8;

export function GameJoinPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [joinCode, setJoinCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const displayNameTouched = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pin = (searchParams.get("pin") ?? "")
      .replace(JOIN_CODE_PATTERN, "")
      .slice(0, JOIN_CODE_MAX_LENGTH);
    if (pin) setJoinCode(pin);
  }, [searchParams]);

  useEffect(() => {
    if (!user?.is_anonymous && profile?.display_name && !displayNameTouched.current) {
      setDisplayName(profile.display_name);
    }
  }, [user?.is_anonymous, profile?.display_name]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const gameId = await joinLiveGame(joinCode, displayName);
      navigate(`/games/${gameId}`);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "Could not join that game.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-page game-join-page">
      <Link className="text-link game-back-link" to="/"><ArrowLeft size={15} aria-hidden="true" /> Home</Link>
      <div className="account-panel panel game-join-card">
        <div className="game-card-icon"><Gamepad2 size={21} aria-hidden="true" /></div>
        <span className="eyebrow"><span className="eyebrow-mark" /> Play together</span>
        <h1>Join a live quiz</h1>
        <p>Enter the 6–8 digit PIN shown by your host. No account is needed to play.</p>
        {supabaseConfigError && <ErrorDialog message={supabaseConfigError} />}
        {error && <ErrorDialog message={error} />}
        <form className="game-join-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="field-label" htmlFor="game-code">Game PIN</label>
          <input
            id="game-code"
            className="form-control game-code-input"
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value.replace(JOIN_CODE_PATTERN, "").slice(0, JOIN_CODE_MAX_LENGTH))}
            placeholder="123456"
            autoComplete="one-time-code"
            inputMode="numeric"
            minLength={JOIN_CODE_MIN_LENGTH}
            maxLength={JOIN_CODE_MAX_LENGTH}
            required
          />
          <label className="field-label" htmlFor="game-display-name">Display name</label>
          <input
            id="game-display-name"
            className="form-control"
            value={displayName}
            onChange={(event) => {
              displayNameTouched.current = true;
              setDisplayName(event.target.value.slice(0, 24));
            }}
            placeholder="Choose a name for this game"
            autoComplete="nickname"
            minLength={2}
            maxLength={24}
            required
          />
          <button
            className="button button-primary button-wide"
            type="submit"
            disabled={busy || !supabase || joinCode.length < JOIN_CODE_MIN_LENGTH || joinCode.length > JOIN_CODE_MAX_LENGTH || displayName.trim().length < 2}
          >
            {busy ? "Joining…" : "Join game"} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
        <p className="game-guest-note">Your display name is only used in this room. Sign in before joining to use your account, or connect one from the final leaderboard.</p>
      </div>
    </section>
  );
}
