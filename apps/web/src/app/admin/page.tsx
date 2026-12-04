'use client';
import { Admin } from '../../admin/Admin';

/** `/admin`: edit the shared Fill the Blank answer cards (needs the admin key). */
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
