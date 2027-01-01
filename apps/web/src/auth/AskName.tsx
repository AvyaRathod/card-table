'use client';
import { useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import { setName } from '../profile';

/** Right after signing in, for an account that has no name yet. */
export function AskName({ onDone }: { onDone: (name: string) => void }) {
  const [name, setDraft] = useState('');
  return (
    <form className="signin" onSubmit={(e) => (e.preventDefault(), name.trim() && (setName(name), onDone(name.trim())))} aria-labelledby="askname-title">
      <h2 id="askname-title">What’s your name?</h2>
      <p className="muted">Friends see it at the table and on leaderboards. You can change it any time.</p>
      <div className="profile-row">
        <Avatar name={name} />
        <label className="grow">
          Your name
          <input autoFocus required maxLength={40} value={name} onChange={(e) => setDraft(e.target.value)} autoComplete="nickname" placeholder="e.g. Asha" />
        </label>
      </div>
      <button type="submit" className="btn primary" disabled={!name.trim()}>
        Continue
      </button>
    </form>
  );
}
