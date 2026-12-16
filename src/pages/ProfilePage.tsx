import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Award, Camera, Check, ExternalLink, LockKeyhole, Monitor, Moon, Save, Sun, Trash2 } from "lucide-react";
import { getMyAchievementProgress } from "../services/achievementService";
import { AchievementGrid } from "../components/AchievementGrid";
import { ErrorDialog } from "../components/ErrorDialog";
import { useSiteDialog } from "../components/SiteDialog";
import { PasswordField } from "../components/PasswordField";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { useAppearance, type AppearancePreference } from "../contexts/AppearanceContext";
import { useAuth } from "../contexts/AuthContext";
import { supabase, requireSupabase } from "../lib/supabase";
import { updateAvatarPath, updateProfile } from "../services/profileService";
import { getNotificationPreferences, requestAccountDeletion, saveNotificationPreferences } from "../services/settingsService";
import type { AchievementProgress, NotificationPreferences, ProfileVisibility, Program } from "../types/database";

const programs: Program[] = ["FLL", "FTC", "FRC", "General FIRST"];
const defaultNotificationPreferences: NotificationPreferences = {
  notify_team_invitations: true,
  notify_quiz_activity: true,
  notify_achievements: true,
};

export function ProfilePage() {
  const { user, profile, profileLoading, profileError, refreshProfile, signOut } = useAuth();
  const { confirm } = useSiteDialog();
  const { preference, setPreference } = useAppearance();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageError, setMessageError] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailMessageError, setEmailMessageError] = useState(false);
  const [appearanceMessage, setAppearanceMessage] = useState<string | null>(null);
  const [notificationPreferences, setNotificationPreferences] = useState(defaultNotificationPreferences);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationsSaving, setNotificationsSaving] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState<string | null>(null);
  const [notificationMessageError, setNotificationMessageError] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [accountMessageError, setAccountMessageError] = useState(false);
  const [achievements, setAchievements] = useState<AchievementProgress[]>([]);
  const [achievementsLoading, setAchievementsLoading] = useState(true);
  const [achievementsError, setAchievementsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!user || user.is_anonymous) {
      setNotificationsLoading(false);
      return () => {
        active = false;
      };
    }

    setNotificationsLoading(true);
    void getNotificationPreferences().then((preferences) => {
      if (active) setNotificationPreferences(preferences);
    }).catch((loadError: unknown) => {
      if (active) {
        setNotificationMessageError(true);
        setNotificationMessage(loadError instanceof Error ? loadError.message : "Notification preferences could not be loaded.");
      }
    }).finally(() => {
      if (active) setNotificationsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.is_anonymous]);

  useEffect(() => {
    let active = true;
    if (!user || user.is_anonymous) {
      setAchievements([]);
      setAchievementsError(null);
      setAchievementsLoading(false);
      return () => {
        active = false;
      };
    }

    setAchievementsLoading(true);
    setAchievementsError(null);
    void getMyAchievementProgress().then((result) => {
      if (active) setAchievements(result);
    }).catch((loadError: unknown) => {
      if (active) setAchievementsError(loadError instanceof Error ? loadError.message : "Achievements could not be loaded.");
    }).finally(() => {
      if (active) setAchievementsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.is_anonymous]);

  if (!user) return null;
  const currentUser = user;

  async function handleProfileRetry() {
    try {
      await refreshProfile();
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error
        ? `Your profile could not be loaded: ${error.message}`
        : "Your profile could not be loaded. Check the latest Supabase migrations and project configuration, then retry.");
    }
  }

  async function handleAchievementsRetry() {
    setAchievementsLoading(true);
    setAchievementsError(null);
    try {
      setAchievements(await getMyAchievementProgress());
    } catch (error) {
      setAchievementsError(error instanceof Error ? error.message : "Achievements could not be loaded.");
    } finally {
      setAchievementsLoading(false);
    }
  }

  async function handleProfileSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setMessage(null);
    const formData = new FormData(event.currentTarget);
    const displayName = String(formData.get("displayName") ?? "").trim();
    const rawUsername = String(formData.get("username") ?? "").trim().toLowerCase();
    const bio = String(formData.get("bio") ?? "").trim();
    const rawProgram = String(formData.get("preferredProgram") ?? "");
    const visibility = String(formData.get("visibility") ?? "private");
    const publicLeaderboardOptIn = formData.get("publicLeaderboardOptIn") === "on";
    const publicStatsOptIn = formData.get("publicStatsOptIn") === "on";
    const publicTeamAffiliationsOptIn = formData.get("publicTeamAffiliationsOptIn") === "on";

    try {
      if (!displayName || displayName.length > 60) throw new Error("Display name must be between 1 and 60 characters.");
      if (rawUsername && !/^[a-z0-9@*_.-]{3,24}$/.test(rawUsername)) {
        throw new Error("Usernames must be 3–24 characters and use lowercase letters, numbers, or @, *, _, ., and -.");
      }
      if (bio.length > 240) throw new Error("Your bio must be 240 characters or fewer.");
      if (rawProgram && !programs.includes(rawProgram as Program)) throw new Error("Choose a valid FIRST program.");
      if (visibility !== "public" && visibility !== "private") throw new Error("Choose a valid profile visibility setting.");
      await updateProfile(currentUser.id, {
        display_name: displayName,
        username: rawUsername || null,
        bio,
        preferred_program: (rawProgram || null) as Program | null,
        profile_visibility: visibility as ProfileVisibility,
        public_leaderboard_opt_in: publicLeaderboardOptIn,
        public_stats_opt_in: publicStatsOptIn,
        public_team_affiliations_opt_in: publicTeamAffiliationsOptIn,
      });
      await refreshProfile();
      setMessageError(false);
      setMessage("Your profile has been saved.");
    } catch (error) {
      setMessageError(true);
      const errorText = error instanceof Error ? error.message : "Could not save your profile.";
      setMessage(errorText.includes("profiles_username_unique")
        ? "That username is already taken. Try another one."
        : errorText);
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setMessage(null);
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];
    if (!allowedTypes.includes(file.type)) {
      setMessageError(true);
      setMessage("Choose a JPG, PNG, WebP, or AVIF image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessageError(true);
      setMessage("Profile images must be 5 MB or smaller.");
      return;
    }
    setAvatarBusy(true);
    const path = `${currentUser.id}/avatar`;
    try {
      const { error } = await requireSupabase()
        .storage
        .from("profile-avatars")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      await updateAvatarPath(currentUser.id, path);
      await refreshProfile();
      setMessageError(false);
      setMessage("Profile picture updated.");
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "Could not upload your profile picture.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleAvatarRemove() {
    if (!profile?.avatar_url) return;
    if (!await confirm("Remove your profile picture?", {
      title: "Remove profile picture?",
      confirmLabel: "Remove",
      cancelLabel: "Cancel",
      destructive: true,
    })) return;
    setAvatarBusy(true);
    setMessage(null);
    try {
      const path = profile.avatar_url;
      await updateAvatarPath(currentUser.id, null);
      await refreshProfile();
      const { error } = await requireSupabase().storage.from("profile-avatars").remove([path]);
      if (error) {
        setMessageError(true);
        setMessage(`Your profile picture was removed, but its stored file could not be deleted: ${error.message}`);
        return;
      }
      setMessageError(false);
      setMessage("Profile picture removed.");
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "Could not remove your profile picture.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handlePasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const form = event.currentTarget;
    const formData = new FormData(form);
    const password = String(formData.get("password") ?? "");
    const confirmation = String(formData.get("confirmPassword") ?? "");
    if (password.length < 8) {
      setMessageError(true);
      setMessage("Use a password with at least 8 characters.");
      return;
    }
    if (password !== confirmation) {
      setMessageError(true);
      setMessage("The new passwords don’t match.");
      return;
    }
    setPasswordBusy(true);
    try {
      const { error } = await requireSupabase().auth.updateUser({ password });
      if (error) throw error;
      form.reset();
      setMessageError(false);
      setMessage("Your password has been updated.");
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "Could not update your password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function handleEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const newEmail = String(new FormData(form).get("email") ?? "").trim();
    setEmailMessage(null);
    if (!newEmail || newEmail.toLowerCase() === currentUser.email?.toLowerCase()) {
      setEmailMessageError(true);
      setEmailMessage("Enter a different email address.");
      return;
    }

    setEmailBusy(true);
    try {
      const { error } = await requireSupabase().auth.updateUser({ email: newEmail });
      if (error) throw error;
      form.reset();
      setEmailMessageError(false);
      setEmailMessage("Check your email and follow the verification link to finish changing your address.");
    } catch (error) {
      setEmailMessageError(true);
      setEmailMessage(error instanceof Error ? error.message : "Could not request an email change.");
    } finally {
      setEmailBusy(false);
    }
  }

  function handleAppearanceChange(nextPreference: AppearancePreference) {
    try {
      setPreference(nextPreference);
      setAppearanceMessage("Appearance preference saved on this device.");
    } catch (error) {
      setAppearanceMessage(error instanceof Error ? error.message : "Appearance preference could not be saved.");
    }
  }

  async function handleNotificationSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotificationsSaving(true);
    setNotificationMessage(null);
    try {
      await saveNotificationPreferences(notificationPreferences);
      setNotificationMessageError(false);
      setNotificationMessage("Notification preferences saved.");
    } catch (error) {
      setNotificationMessageError(true);
      setNotificationMessage(error instanceof Error ? error.message : "Notification preferences could not be saved.");
    } finally {
      setNotificationsSaving(false);
    }
  }

  async function handleSignOut() {
    setAccountBusy(true);
    setAccountMessage(null);
    try {
      await signOut();
      navigate("/", { replace: true });
    } catch (error) {
      setAccountMessageError(true);
      setAccountMessage(error instanceof Error ? error.message : "Could not sign out.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleAccountDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const confirmation = String(formData.get("confirmDeletion") ?? "");
    const successorUsername = String(formData.get("successorUsername") ?? "").trim();
    setAccountMessage(null);
    if (confirmation !== "DELETE") {
      setAccountMessageError(true);
      setAccountMessage("Type DELETE exactly to confirm account deletion.");
      return;
    }
    if (!await confirm("Delete your account and anonymize its retained history? This cannot be undone.", {
      title: "Delete account?",
      confirmLabel: "Delete account",
      cancelLabel: "Cancel",
      destructive: true,
    })) return;

    setAccountBusy(true);
    try {
      await requestAccountDeletion(successorUsername);
      const { error } = await requireSupabase().auth.signOut({ scope: "local" });
      if (error) throw new Error("Your account was deleted, but this device could not clear its saved sign-in. Refresh the page to continue.");
      navigate("/", { replace: true });
    } catch (error) {
      setAccountMessageError(true);
      setAccountMessage(error instanceof Error ? error.message : "Account deletion could not be completed.");
    } finally {
      setAccountBusy(false);
    }
  }

  return (
    <div className="account-page">
      <header className="page-heading">
        <span className="eyebrow"><span className="eyebrow-mark" /> Your account</span>
        <h1>Settings</h1>
        <p>Manage your account, appearance, privacy, notifications, and account access.</p>
      </header>

      {message && messageError && <ErrorDialog message={message} />}
      {message && !messageError && <p className="notice notice-success" role="status">{message}</p>}
      {profileError && (
        <>
          <ErrorDialog message={`We couldn’t load your profile. Confirm that all required Supabase migrations have been run for this project, then retry. ${profileError}`} />
          <button className="text-button" type="button" onClick={() => void handleProfileRetry()}>Retry profile load</button>
        </>
      )}
      {profileLoading && <div className="page-status" role="status">Loading your profile…</div>}
      {!profileLoading && profile && (
        <div className="account-grid">
          <aside className="account-summary panel">
            <ProfileAvatar path={profile.avatar_url} name={profile.display_name} />
            <h2>{profile.display_name}</h2>
            <p>{profile.username ? `@${profile.username}` : "Choose a username to create a public profile link."}</p>
            <span className={`privacy-badge ${profile.profile_visibility === "public" ? "privacy-public" : ""}`}>
              {profile.profile_visibility === "public" ? <ExternalLink size={14} aria-hidden="true" /> : <LockKeyhole size={14} aria-hidden="true" />}
              {profile.profile_visibility === "public" ? "Public profile" : "Private profile"}
            </span>
            {profile.profile_visibility === "public" && profile.username && (
              <Link className="text-link summary-link" to={`/users/${profile.username}`}>View public profile <ExternalLink size={15} aria-hidden="true" /></Link>
            )}
            <div className="account-email"><span>Email</span><strong>{currentUser.email}</strong></div>
            <div className="account-email"><span>Member since</span><strong>{new Date(profile.created_at).toLocaleDateString(undefined, { year: "numeric", month: "long" })}</strong></div>
          </aside>

          <div className="account-sections">
            <form className="settings-profile-form" onSubmit={(event) => void handleProfileSave(event)}>
            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Account</span><h2>Your profile</h2></div></div>
              <div className="avatar-edit-row">
                <ProfileAvatar path={profile.avatar_url} name={profile.display_name} size="small" />
                <div><strong>Profile picture</strong><p>JPG, PNG, WebP, or AVIF. Maximum 5 MB.</p></div>
                <label className="button button-secondary button-small upload-button">
                  <Camera size={15} aria-hidden="true" /> {avatarBusy ? "Uploading…" : "Upload"}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(event) => void handleAvatarChange(event)} disabled={avatarBusy || !supabase} />
                </label>
                {profile.avatar_url && (
                  <button className="icon-button" type="button" aria-label="Remove profile picture" title="Remove profile picture" disabled={avatarBusy} onClick={() => void handleAvatarRemove()}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="form-stack profile-form">
                <div className="form-row">
                  <label className="field"><span>Display name</span><input name="displayName" type="text" maxLength={60} defaultValue={profile.display_name} required /></label>
                  <label className="field"><span>Username</span><input name="username" type="text" minLength={3} maxLength={24} pattern="[a-z0-9@*_.-]{3,24}" defaultValue={profile.username ?? ""} placeholder="your_handle" /><small className="field-hint">Optional. 3–24 lowercase letters, numbers, or @, *, _, ., and -.</small></label>
                </div>
                <label className="field"><span>About you <small>optional</small></span><textarea name="bio" rows={3} maxLength={240} defaultValue={profile.bio} placeholder="What are you building or learning?" /><small className="field-hint">Up to 240 characters.</small></label>
                <label className="field"><span>Preferred FIRST program</span><select name="preferredProgram" defaultValue={profile.preferred_program ?? ""}><option value="">Not set</option>{programs.map((program) => <option key={program} value={program}>{program}</option>)}</select></label>
              </div>
            </section>

            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Privacy</span><h2>Public profile settings</h2></div><span className="security-icon"><LockKeyhole size={17} aria-hidden="true" /></span></div>
              <div className="form-stack profile-form">
                <label className="field"><span>Profile visibility</span><select name="visibility" defaultValue={profile.profile_visibility}><option value="private">Private — no public profile page</option><option value="public">Public — shareable by username</option></select></label>
                <label className="game-setting-toggle profile-leaderboard-toggle">
                  <input
                    name="publicLeaderboardOptIn"
                    type="checkbox"
                    defaultChecked={profile.public_leaderboard_opt_in}
                  />
                  <span>
                    Show my display name and statistics on public leaderboards
                    <small>Off by default. When off, your name and results are excluded from global and quiz leaderboards, and earned badges stay off your public profile. This is separate from sharing profile statistics. Your picture appears only when your profile is public; team leaderboards remain visible to teammates.</small>
                  </span>
                </label>
                <label className="game-setting-toggle profile-leaderboard-toggle">
                  <input
                    name="publicStatsOptIn"
                    type="checkbox"
                    defaultChecked={profile.public_stats_opt_in}
                  />
                  <span>
                    Show quiz statistics and recent activity on my public profile
                    <small>Only completed attempts for currently published public quizzes are included. Private and team-only quizzes are never shown.</small>
                  </span>
                </label>
                <label className="game-setting-toggle profile-leaderboard-toggle">
                  <input
                    name="publicTeamAffiliationsOptIn"
                    type="checkbox"
                    defaultChecked={profile.public_team_affiliations_opt_in}
                  />
                  <span>
                    Share my public team affiliations
                    <small>Only teams marked public appear on your profile. Private team affiliations are never shown.</small>
                  </span>
                </label>
                <div className="form-actions">
                  {profile.profile_visibility === "public" && profile.username && <Link className="text-link" to={`/users/${profile.username}`}>Preview profile <ExternalLink size={15} aria-hidden="true" /></Link>}
                  <button className="button button-primary" type="submit" disabled={saving}><Save size={16} aria-hidden="true" /> {saving ? "Saving…" : "Save changes"}</button>
                </div>
              </div>
            </section>
            </form>

            <section className="panel account-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">Earned through real activity</span><h2>Achievements</h2></div>
                <span className="security-icon"><Award size={18} aria-hidden="true" /></span>
              </div>
              <p className="panel-description">Progress is based on completed quizzes, published quizzes, and verified live-game answers.</p>
              {achievementsLoading && <div className="page-status" role="status">Loading achievements…</div>}
              {achievementsError && (
                <>
                  <ErrorDialog message={`Achievements could not be loaded: ${achievementsError}`} />
                  <button className="text-button" type="button" onClick={() => void handleAchievementsRetry()}>Retry achievements</button>
                </>
              )}
              {!achievementsLoading && !achievementsError && <AchievementGrid achievements={achievements} showProgress />}
            </section>

            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Account</span><h2>Email address</h2></div><span className="security-icon"><Check size={17} aria-hidden="true" /></span></div>
              <p className="panel-description">Email changes take effect only after you verify the new address.</p>
              {emailMessage && emailMessageError && <ErrorDialog message={emailMessage} />}
              {emailMessage && !emailMessageError && <p className="notice notice-success" role="status">{emailMessage}</p>}
              <form className="form-stack" onSubmit={(event) => void handleEmailChange(event)}>
                <label className="field"><span>New email</span><input name="email" type="email" autoComplete="email" placeholder="new@example.com" required /></label>
                <div className="form-actions"><span /><button className="button button-secondary" type="submit" disabled={emailBusy}>{emailBusy ? "Requesting…" : "Change email"} <Check size={16} aria-hidden="true" /></button></div>
              </form>
            </section>

            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Account security</span><h2>Change password</h2></div><span className="security-icon"><LockKeyhole size={17} aria-hidden="true" /></span></div>
              <p className="panel-description">Use a unique password with at least 8 characters.</p>
              <form className="form-stack" onSubmit={(event) => void handlePasswordChange(event)}>
                <div className="form-row">
                  <PasswordField name="password" label="New password" autoComplete="new-password" minLength={8} required />
                  <PasswordField name="confirmPassword" label="Confirm new password" autoComplete="new-password" minLength={8} required />
                </div>
                <div className="form-actions"><span /><button className="button button-secondary" type="submit" disabled={passwordBusy}>{passwordBusy ? "Updating…" : "Update password"} <Check size={16} aria-hidden="true" /></button></div>
              </form>
            </section>

            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Appearance</span><h2>Color mode</h2></div><span className="security-icon"><Sun size={18} aria-hidden="true" /></span></div>
              <p className="panel-description">Choose light colors, the original dark palette, or follow your device setting.</p>
              <div className="appearance-options" role="group" aria-label="Choose color mode">
                <button className={`appearance-choice${preference === "light" ? " is-selected" : ""}`} type="button" aria-pressed={preference === "light"} onClick={() => handleAppearanceChange("light")}>
                  <Sun size={17} aria-hidden="true" />
                  <span className="appearance-choice-label"><strong>Light mode</strong><small>Light palette</small></span>
                  <span className="appearance-swatch appearance-swatch-light" aria-hidden="true" />
                </button>
                <button className={`appearance-choice${preference === "dark" ? " is-selected" : ""}`} type="button" aria-pressed={preference === "dark"} onClick={() => handleAppearanceChange("dark")}>
                  <Moon size={17} aria-hidden="true" />
                  <span className="appearance-choice-label"><strong>Dark mode</strong><small>Original palette</small></span>
                  <span className="appearance-swatch appearance-swatch-dark" aria-hidden="true" />
                </button>
                <button className={`appearance-choice${preference === "system" ? " is-selected" : ""}`} type="button" aria-pressed={preference === "system"} onClick={() => handleAppearanceChange("system")}>
                  <Monitor size={17} aria-hidden="true" />
                  <span className="appearance-choice-label"><strong>System</strong><small>Use device setting</small></span>
                  <span className="appearance-swatch appearance-swatch-system" aria-hidden="true" />
                </button>
              </div>
              {appearanceMessage && <p className="settings-inline-status" role="status"><Monitor size={14} aria-hidden="true" />{appearanceMessage}</p>}
            </section>

            <section className="panel account-panel">
              <div className="panel-heading"><div><span className="eyebrow">Notifications</span><h2>Notification preferences</h2></div><span className="security-icon"><Award size={18} aria-hidden="true" /></span></div>
              <p className="panel-description">These preferences are saved to your account. Notification delivery is not yet enabled by the platform.</p>
              {notificationMessage && notificationMessageError && <ErrorDialog message={notificationMessage} />}
              {notificationMessage && !notificationMessageError && <p className="notice notice-success" role="status">{notificationMessage}</p>}
              {currentUser.is_anonymous ? <p className="panel-description">Create a permanent account to manage notification preferences.</p> : notificationsLoading ? <div className="page-status" role="status">Loading notification preferences…</div> : (
                <form className="form-stack" onSubmit={(event) => void handleNotificationSave(event)}>
                  <label className="game-setting-toggle profile-leaderboard-toggle">
                    <input type="checkbox" checked={notificationPreferences.notify_team_invitations} onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setNotificationPreferences((current) => ({ ...current, notify_team_invitations: checked }));
                    }} />
                    <span>Team invitations<small>Allow notifications about team invites and membership changes.</small></span>
                  </label>
                  <label className="game-setting-toggle profile-leaderboard-toggle">
                    <input type="checkbox" checked={notificationPreferences.notify_quiz_activity} onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setNotificationPreferences((current) => ({ ...current, notify_quiz_activity: checked }));
                    }} />
                    <span>Quiz activity<small>Allow notifications about assigned quizzes and quiz activity.</small></span>
                  </label>
                  <label className="game-setting-toggle profile-leaderboard-toggle">
                    <input type="checkbox" checked={notificationPreferences.notify_achievements} onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setNotificationPreferences((current) => ({ ...current, notify_achievements: checked }));
                    }} />
                    <span>Achievement notifications<small>Allow notifications when you earn an achievement.</small></span>
                  </label>
                  <div className="form-actions"><span /><button className="button button-secondary" type="submit" disabled={notificationsSaving}>{notificationsSaving ? "Saving…" : "Save preferences"} <Save size={16} aria-hidden="true" /></button></div>
                </form>
              )}
            </section>

            <section className="panel account-panel settings-account-management">
              <div className="panel-heading"><div><span className="eyebrow">Account management</span><h2>Sign out or delete account</h2></div><span className="security-icon"><Trash2 size={17} aria-hidden="true" /></span></div>
              <p className="panel-description">Sign out on this device, or request permanent account deletion.</p>
              {accountMessage && accountMessageError && <ErrorDialog message={accountMessage} />}
              {accountMessage && !accountMessageError && <p className="notice notice-success" role="status">{accountMessage}</p>}
              <button className="button button-secondary" type="button" disabled={accountBusy} onClick={() => void handleSignOut()}>{accountBusy ? "Working…" : "Sign out"}</button>
              {!currentUser.is_anonymous && (
                <>
                  <div className="danger-zone">
                    <div>
                      <h3>Delete account</h3>
                      <p>Your sign-in and personal profile details are removed. Quiz history and team/game records needed for continuity are retained under “Deleted user”; privacy and notification sharing are turned off. Your created quizzes are transferred to the active account you name below, and your profile picture is deleted.</p>
                      <p>Transfer ownership of every team in <Link className="text-link" to="/teams">Team Settings</Link> before continuing. Team ownership cannot be transferred here.</p>
                    </div>
                    <form className="form-stack" onSubmit={(event) => void handleAccountDeletion(event)}>
                      <label className="field"><span>Successor username for your quizzes <small>Required only if you created quizzes</small></span><input name="successorUsername" type="text" minLength={3} maxLength={24} pattern="[a-zA-Z0-9@*_.-]{3,24}" autoComplete="off" /></label>
                      <label className="field"><span>Type DELETE to confirm</span><input name="confirmDeletion" type="text" autoComplete="off" required /></label>
                      <button className="button button-danger" type="submit" disabled={accountBusy}>{accountBusy ? "Deleting…" : "Delete my account"} <Trash2 size={15} aria-hidden="true" /></button>
                    </form>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
