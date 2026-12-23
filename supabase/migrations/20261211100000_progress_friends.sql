-- Player progress: finished games (XP is their sum) and friends, for the profile page and friends' leaderboards.
-- Like the content tables, only the Worker reads and writes these (RLS on, no policies).

-- The name friends see, and the code they add you by (10 hex characters, made once per profile).
alter table public.profiles
  add column display_name text check (char_length(display_name) <= 40),
  add column friend_code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 10));

-- One row per finished game. `id` comes from the phone, so uploading the same game twice keeps one row.
-- `xp` is what the server worked out for it (packages/templates xp.ts), never negative.
create table public.game_results (
  id         uuid primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  game_id    text not null,
  won        boolean, -- null: a game with no winner
  players    integer not null check (players between 1 and 64),
  xp         integer not null check (xp >= 0),
  played_at  timestamptz not null,
  created_at timestamptz not null default now()
);
create index game_results_user on public.game_results (user_id, played_at desc);
create index game_results_game on public.game_results (game_id, user_id);

-- A friend request is one row; accepting it makes them friends both ways.
create table public.friendships (
  requester  uuid not null references public.profiles (id) on delete cascade,
  addressee  uuid not null references public.profiles (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create index friendships_addressee on public.friendships (addressee);

alter table public.game_results enable row level security;
alter table public.friendships enable row level security;
