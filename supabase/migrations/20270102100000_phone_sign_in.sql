-- Sign-in by mobile number and a texted code (apps/server/src/login.ts) replaces email and password. Accounts from before
-- have no number: nobody can sign in to them any more, but what points at them stays.
drop table public.old_logins;
drop index public.profiles_email;
alter table public.profiles drop column auth_id;
alter table public.profiles add column phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$');
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.cafe_agreements rename column email to account; -- who signed: an email address before, a mobile number now

-- Who is signed in. Only hashes, so a copy of this table lets nobody in. `parent` null = the cookie, which lasts months;
-- otherwise a short token made from that cookie, which goes with it.
create table public.sessions (
  hash       text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  parent     text references public.sessions (hash) on delete cascade,
  expires_at timestamptz not null
);
create index sessions_user on public.sessions (user_id);
create index sessions_parent on public.sessions (parent);
alter table public.sessions enable row level security; -- the Worker only

-- Every code we paid to send, kept a day: the limits in login.ts count these.
create table public.codes_sent (
  id      bigint generated always as identity primary key,
  phone   text not null,
  network text not null, -- hash
  sent_at timestamptz not null default now()
);
create index codes_sent_at on public.codes_sent (sent_at);
alter table public.codes_sent enable row level security; -- the Worker only
