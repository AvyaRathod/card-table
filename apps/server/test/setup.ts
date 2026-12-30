import { env } from 'cloudflare:test';
import postgres from 'postgres';
import { addSampleGame } from '../../../packages/templates/test/sampleGame';
import { ADMIN_ID, FRIEND_ID, OWNER_A, OWNER_B, PLAYER_ID, STAFF_A } from './helpers';

// Every test file starts from the seeded database (`supabase db start` / `supabase db reset` load supabase/seed.sql).
// The first run keeps a copy of the seeded content (not the first cafes' own) in test_seed; each file then puts it back. Files run one at a time
// (vitest.config.ts) because they share this database.
const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, onnotice: () => {} });
await sql.begin(async (tx) => {
  await tx`CREATE SCHEMA IF NOT EXISTS test_seed`;
  await tx`CREATE TABLE IF NOT EXISTS test_seed.packs AS SELECT * FROM public.content_packs WHERE cafe_id IS NULL`;
  await tx`CREATE TABLE IF NOT EXISTS test_seed.items AS SELECT * FROM public.content_items WHERE pack_id IN (SELECT id FROM test_seed.packs)`;
  await tx`TRUNCATE public.game_settings, public.game_plays, public.game_checks, public.content_items, public.content_packs, public.game_results, public.friendships, public.venue_enquiries, public.game_requests, public.cafes CASCADE`;
  await tx`INSERT INTO public.content_packs SELECT * FROM test_seed.packs`;
  await tx`INSERT INTO public.content_items OVERRIDING SYSTEM VALUE SELECT * FROM test_seed.items`;
  // Sign-ups become players (the auth.users trigger); the admin is promoted the way a real one is.
  await tx`
    INSERT INTO auth.users (id, email, aud, role) VALUES
      (${ADMIN_ID}::uuid, 'admin@example.com', 'authenticated', 'authenticated'),
      (${PLAYER_ID}::uuid, 'player@example.com', 'authenticated', 'authenticated'),
      (${FRIEND_ID}::uuid, 'friend@example.com', 'authenticated', 'authenticated'),
      (${OWNER_A}::uuid, 'owner-a@example.com', 'authenticated', 'authenticated'),
      (${STAFF_A}::uuid, 'staff-a@example.com', 'authenticated', 'authenticated'),
      (${OWNER_B}::uuid, 'owner-b@example.com', 'authenticated', 'authenticated')
    ON CONFLICT (id) DO NOTHING`;
  await tx`UPDATE public.profiles SET display_name = NULL`;
  await tx`UPDATE public.profiles SET role = 'admin' WHERE id = ${ADMIN_ID}::uuid`;
});
await sql.end();
// Rooms are tried with a plain table game that is not in the app.
addSampleGame();
