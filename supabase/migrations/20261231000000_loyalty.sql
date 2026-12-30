-- A partner cafe's loyalty programme: members by phone number, and the points each stay gave them. Each cafe has its own;
-- nothing links one person's membership at two cafes.

alter table public.cafes
  add column loyalty_on          boolean not null default false,
  add column loyalty_spend_minor bigint not null default 1000 check (loyalty_spend_minor > 0); -- what earns one point, in paise or cents

create table public.loyalty_members (
  id         uuid primary key default gen_random_uuid(),
  cafe_id    uuid not null references public.cafes (id) on delete cascade,
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (cafe_id, phone),
  unique (cafe_id, id)
);

-- One row for each member who shares in a paid bill, also with 0 points, so that a corrected amount can be shared out again.
-- A member's points are the sum of their rows.
create table public.loyalty_points (
  member_id   uuid not null,
  session_id  uuid not null,
  cafe_id     uuid not null,
  place       smallint not null, -- who gets the odd points first
  points      bigint not null default 0 check (points >= 0),
  spend_minor bigint not null check (spend_minor > 0), -- the cafe's rate on the day
  created_at  timestamptz not null default now(),
  primary key (session_id, member_id),
  foreign key (cafe_id, member_id) references public.loyalty_members (cafe_id, id) on delete cascade,
  foreign key (cafe_id, session_id) references public.table_sessions (cafe_id, id) on delete cascade
);
create index loyalty_points_member on public.loyalty_points (cafe_id, member_id);

alter table public.loyalty_members enable row level security;
alter table public.loyalty_points enable row level security;
