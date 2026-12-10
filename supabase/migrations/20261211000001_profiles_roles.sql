-- Roles: everyone who signs up is a player. Admins have no sign-up: create the user in the Supabase dashboard
-- (Authentication > Users), then promote them in SQL:  update public.profiles set role = 'admin' where email = '...';
create type public.app_role as enum ('player', 'admin');

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  role       public.app_role not null default 'player',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
-- A signed-in user may read their own row. No insert/update/delete policies: nobody can change a role over the API.
create policy "read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- Every new auth user gets a player profile.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Keep the profile's email in step when a user changes theirs.
create function public.handle_user_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;
create trigger on_auth_user_email after update of email on auth.users for each row execute function public.handle_user_email();

-- Users who existed before this migration.
insert into public.profiles (id, email) select id, email from auth.users on conflict (id) do nothing;
