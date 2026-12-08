'use client';
import { Admin } from '../../admin/Admin';

/** `/admin`: switch games on and off. Cloudflare Access signs the admin in before this page loads; the server checks again. */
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
