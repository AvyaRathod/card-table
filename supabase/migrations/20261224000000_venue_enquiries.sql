-- Cafes and bars asking for a game night (the form on /venues), for the admin. Holds contact details:
-- only the Worker reads and writes it (RLS on, no policies).
create table public.venue_enquiries (
  id         bigint generated always as identity primary key,
  venue      text not null check (length(venue) between 1 and 120),
  name       text not null check (length(name) between 1 and 120),
  area       text not null check (length(area) between 1 and 120),
  contact    text not null check (length(contact) between 1 and 120),
  note       text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index venue_enquiries_created on public.venue_enquiries (created_at);
alter table public.venue_enquiries enable row level security;
