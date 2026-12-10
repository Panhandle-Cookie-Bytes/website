import { Award, Check } from "lucide-react";
import type { AchievementProgress } from "../types/database";

interface AchievementGridProps {
  achievements: AchievementProgress[];
  showProgress?: boolean;
}

export function AchievementGrid({ achievements, showProgress = false }: AchievementGridProps) {
  return (
    <div className="achievement-grid">
      {achievements.map((achievement) => {
        const earned = Boolean(achievement.earned_at);
        const percent = Math.min(100, Math.round((achievement.progress / achievement.target_progress) * 100));
        return (
          <article
            className={`achievement-card${earned ? " is-earned" : ""}`}
            key={achievement.achievement_id}
          >
            <span className="achievement-icon">
              {earned ? <Check size={19} aria-hidden="true" /> : <Award size={19} aria-hidden="true" />}
            </span>
            <div className="achievement-copy">
              <h3>{achievement.title}</h3>
              <p>{achievement.description}</p>
              {showProgress && !earned && (
                <>
                  <div
                    className="achievement-progress"
                    role="progressbar"
                    aria-label={`${achievement.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={achievement.target_progress}
                    aria-valuenow={achievement.progress}
                  >
                    <span style={{ width: `${percent}%` }} />
                  </div>
                  <small>{achievement.progress} of {achievement.target_progress}</small>
                </>
              )}
              {earned && <small className="achievement-earned-label">Earned</small>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
