import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BarChart3, LockKeyhole, UsersRound } from "lucide-react";
import { AchievementGrid } from "../components/AchievementGrid";
import { ErrorDialog } from "../components/ErrorDialog";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { getPublicProfileAchievements } from "../services/achievementService";
import {
  getPublicProfile,
  getPublicProfileActivity,
  getPublicProfileStats,
  getPublicProfileTeams,
} from "../services/profileService";
import type {
  AchievementProgress,
  PublicProfile,
  PublicProfileActivity,
  PublicProfileStats,
  PublicProfileTeam,
} from "../types/database";

function formatAverageScore(score: number | null): string {
  return score === null ? "—" : `${score.toFixed(1)}%`;
}

export function PublicProfilePage() {
  const { username = "" } = useParams();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [stats, setStats] = useState<PublicProfileStats | null>(null);
  const [teams, setTeams] = useState<PublicProfileTeam[]>([]);
  const [activity, setActivity] = useState<PublicProfileActivity[]>([]);
  const [achievements, setAchievements] = useState<AchievementProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [achievementsLoading, setAchievementsLoading] = useState(true);
  const [achievementsError, setAchievementsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setAchievementsLoading(true);
    setAchievementsError(null);
    void Promise.all([
      getPublicProfile(username),
      getPublicProfileStats(username),
      getPublicProfileTeams(username),
      getPublicProfileActivity(username),
    ]).then(([nextProfile, nextStats, nextTeams, nextActivity]) => {
      if (!active) return;
      setProfile(nextProfile);
      setStats(nextStats);
      setTeams(nextTeams);
      setActivity(nextActivity);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load this profile.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    void getPublicProfileAchievements(username).then((result) => {
      if (active) setAchievements(result);
    }).catch((loadError: unknown) => {
      if (active) setAchievementsError(loadError instanceof Error ? loadError.message : "Achievements could not be loaded.");
    }).finally(() => {
      if (active) setAchievementsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [username]);

  if (loading) return <div className="page-status" role="status">Loading profile…</div>;
  if (error) {
    return <section className="message-page"><span className="eyebrow">Profile</span><h1>We couldn’t load this profile.</h1><ErrorDialog message={error} /><Link className="button button-secondary" to="/"><ArrowLeft size={16} aria-hidden="true" /> Go home</Link></section>;
  }
  if (!profile) {
    return <section className="message-page"><span className="private-mark"><LockKeyhole size={22} aria-hidden="true" /></span><h1>This profile isn’t available.</h1><p>It may be private, or the username may have changed.</p><Link className="button button-secondary" to="/"><ArrowLeft size={16} aria-hidden="true" /> Go home</Link></section>;
  }

  return (
    <section className="public-profile-page">
      <Link className="back-link" to="/"> <ArrowLeft size={15} aria-hidden="true" /> Back to home</Link>
      <article className="public-profile-card panel">
        <div className="profile-cover" />
        <ProfileAvatar path={profile.avatar_url} name={profile.display_name} />
        <div className="public-profile-copy">
          <span className="eyebrow">FIRST community member</span>
          <h1>{profile.display_name}</h1>
          <p className="username-line">@{profile.username}</p>
          {profile.bio && <p className="public-bio">{profile.bio}</p>}
          {profile.preferred_program && <span className="program-tag">{profile.preferred_program}</span>}
          <p className="joined-line">Member since {new Date(profile.created_at).toLocaleDateString(undefined, { year: "numeric", month: "long" })}</p>
        </div>
      </article>

      {stats && (
        <section className="panel public-profile-section">
          <div className="panel-heading">
            <div><span className="eyebrow">Shared public activity</span><h2>Quiz statistics</h2></div>
            <span className="security-icon"><BarChart3 size={18} aria-hidden="true" /></span>
          </div>
          <div className="public-profile-stat-grid">
            <div><strong>{stats.public_completed_attempts}</strong><span>Public quiz completions</span></div>
            <div><strong>{stats.unique_public_quizzes_completed}</strong><span>Different quizzes</span></div>
            <div><strong>{formatAverageScore(stats.average_public_score)}</strong><span>Average score</span></div>
            <div><strong>{stats.public_correct_answers}</strong><span>Correct answers</span></div>
            <div><strong>{stats.public_quizzes_created}</strong><span>Public quizzes created</span></div>
          </div>
        </section>
      )}

      {teams.length > 0 && (
        <section className="panel public-profile-section">
          <div className="panel-heading">
            <div><span className="eyebrow">Shared affiliations</span><h2>Teams</h2></div>
            <span className="security-icon"><UsersRound size={18} aria-hidden="true" /></span>
          </div>
          <ul className="public-profile-team-list">
            {teams.map((team) => (
              <li key={`${team.team_number}-${team.team_name}`}>
                <strong>{team.team_name}</strong>
                <span>Team {team.team_number} · {team.program}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activity.length > 0 && (
        <section className="panel public-profile-section">
          <div className="panel-heading">
            <div><span className="eyebrow">Published public quizzes only</span><h2>Recent activity</h2></div>
          </div>
          <ul className="public-profile-activity">
            {activity.map((item, index) => (
              <li key={`${item.quiz_id}-${item.occurred_at}-${index}`}>
                <div>
                  <span className="program-tag">{item.program}</span>
                  <Link to={`/quizzes/${item.quiz_id}`}>{item.quiz_title}</Link>
                </div>
                <span className="public-profile-activity-meta">
                  <time dateTime={item.occurred_at}>{new Date(item.occurred_at).toLocaleDateString()}</time>
                  <strong>{item.score}%</strong>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {achievementsLoading && <div className="page-status" role="status">Loading achievements…</div>}
      {achievementsError && <ErrorDialog message={`Achievements could not be loaded: ${achievementsError}`} />}
      {!achievementsLoading && !achievementsError && achievements.length > 0 && (
        <section className="panel public-achievements">
          <div className="panel-heading">
            <div><span className="eyebrow">Earned through real activity</span><h2>Achievements</h2></div>
          </div>
          <AchievementGrid achievements={achievements} />
        </section>
      )}
    </section>
  );
}
