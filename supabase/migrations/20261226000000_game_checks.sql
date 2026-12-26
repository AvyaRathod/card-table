-- The go-live checklist in /admin: which checks of a game are ticked (ids from apps/web/src/admin/checklist.ts) and what
-- testing found. A game with no row has nothing ticked. Only the Worker reads and writes it (RLS on, no policies).
create table public.game_checks (
  game_id    text primary key,
  done       text[] not null default '{}' check (cardinality(done) <= 40),
  note       text not null default '' check (length(note) <= 2000),
  updated_at timestamptz not null default now(),
  updated_by text not null
);
alter table public.game_checks enable row level security;
