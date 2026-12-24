-- Games players ask for (the form on /about), for the admin. May hold an email to write back to:
-- only the Worker reads and writes it (RLS on, no policies).
create table public.game_requests (
  id         bigint generated always as identity primary key,
  game       text not null check (length(game) between 1 and 80),
  players    text not null default '' check (players in ('', '2', '3-4', '5-8', '9+')),
  how        text not null default '' check (length(how) <= 1000),
  email      text not null default '' check (length(email) <= 120),
  created_at timestamptz not null default now()
);
create index game_requests_created on public.game_requests (created_at);
alter table public.game_requests enable row level security;
