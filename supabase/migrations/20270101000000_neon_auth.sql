-- Sign-in moves from Supabase Auth to Neon Auth (apps/server/src/login.ts). A profile keeps its id, and everything that
-- points at it; auth_id says which sign-in account it belongs to now (null until its owner has signed in once).
create extension if not exists pgcrypto;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_email on auth.users;
drop function public.handle_new_user();
drop function public.handle_user_email();
drop policy "read own profile" on public.profiles;
alter table public.profiles drop constraint profiles_id_fkey;
alter table public.profiles add column auth_id uuid unique;
create unique index profiles_email on public.profiles (lower(email));

-- Supabase's password hashes (bcrypt), so people keep their passwords: each goes when its owner first signs in, and the
-- rest after 10 January 2027. Confirmed email addresses only.
create table public.old_logins (
  email    text primary key check (email = lower(email)),
  password text not null
);
alter table public.old_logins enable row level security; -- the Worker only
