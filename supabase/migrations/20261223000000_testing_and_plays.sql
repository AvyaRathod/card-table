-- A game can be in testing: hidden from players like one that is off (`enabled` false), but admins can host it.
alter table public.game_settings
  add column testing boolean not null default false,
  add constraint game_settings_testing_hidden check (not (testing and enabled));

-- One row per game started in an online room, for the admin's counts. It says nothing about who played.
-- Only the Worker reads and writes it (RLS on, no policies).
create table public.game_plays (
  id         uuid primary key,
  game_id    text not null,
  players    integer not null check (players >= 0),
  rounds     integer not null check (rounds >= 0),
  started_at timestamptz not null,
  ended_at   timestamptz -- null: still going, or everyone left before the end
);
create index game_plays_started on public.game_plays (started_at);
alter table public.game_plays enable row level security;
