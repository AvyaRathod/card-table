-- What a cafe's admin agreed to before getting in, with the words as they were that day. Only the Worker reads and writes it.
create table public.cafe_agreements (
  id        uuid primary key default gen_random_uuid(),
  cafe_id   uuid not null references public.cafes (id) on delete cascade,
  cafe_name text not null,
  agreement jsonb not null,
  name      text not null check (char_length(name) between 2 and 80),
  user_id   uuid references public.profiles (id) on delete set null,
  email     text not null,
  signed_at timestamptz not null default now()
);
create index cafe_agreements_cafe on public.cafe_agreements (cafe_id, signed_at);
create index cafe_agreements_user on public.cafe_agreements (user_id);
alter table public.cafe_agreements enable row level security;
