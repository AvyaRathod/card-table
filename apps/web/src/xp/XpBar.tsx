'use client';
import { levelOf } from '@cardtable/templates';

/** Level badge and the bar toward the next level. */
export function XpBar({ xp }: { xp: number }) {
  const { level, into, need } = levelOf(xp);
  return (
    <div className="xp">
      <span className="xp-level" aria-hidden="true">
        {level}
      </span>
      <div className="xp-body">
        <div className="xp-text">
          <strong>Level {level}</strong>
          <small>
            {into} / {need} XP
          </small>
        </div>
        <div
          className="xp-track"
          role="progressbar"
          aria-label={`Level ${level}: ${into} of ${need} XP to level ${level + 1}`}
          aria-valuemin={0}
          aria-valuemax={need}
          aria-valuenow={into}
        >
          <span style={{ width: `${Math.round((into / need) * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}
