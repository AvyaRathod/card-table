'use client';
import { Admin } from '../../admin/Admin';

/** `/admin`: switch games on and off. The admin signs in with a Supabase magic link; the server checks the token on every call. */
export default function AdminPage() {
  return (
    <main className="home">
      <a href="/" className="back-link">
        ← All games
      </a>
      <Admin />
    </main>
  );
}
