-- Parts of Banter that an admin switches on for everyone in /admin. No row = off. Now only 'loyalty' (apps/server/src/loyalty.ts).
create table public.features (
  id         text primary key,
  enabled    boolean not null,
  updated_at timestamptz not null default now(),
  updated_by text not null
);
alter table public.features enable row level security; -- the Worker only
