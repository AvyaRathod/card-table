'use client';
import { Admin } from '../../../admin/Admin';

/** `/admin`: switch games on and off. Signed-out visitors go to /signin first; the server checks the token and the admin role on every call. */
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
