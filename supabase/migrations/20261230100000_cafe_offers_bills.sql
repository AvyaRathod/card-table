-- Partner cafes: offers shown at tables, and bills (docs/partner-cafes/BUILD-PROMPT.md 1.8, 1.9).
-- Only the Worker reads and writes these (RLS on, no policies).

create table public.promotions (
  id              uuid primary key default gen_random_uuid(),
  cafe_id         uuid not null references public.cafes (id) on delete cascade,
  headline        text not null check (char_length(headline) between 1 and 60),
  body            text not null default '' check (char_length(body) <= 240),
  terms           text not null default '' check (char_length(terms) <= 300),
  image_id        uuid,
  trigger_on      text not null check (trigger_on in ('open', 'minutes', 'games')),
  trigger_count   integer, -- minutes of play, or games finished
  min_group       integer check (min_group between 1 and 40),
  max_group       integer check (max_group between 1 and 40),
  from_day        date,
  until_day       date, -- included
  days            smallint[] not null default '{1,2,3,4,5,6,7}', -- 1 = Monday
  start_minute    smallint check (start_minute between 0 and 1439), -- in the cafe's time zone; end before start crosses midnight
  end_minute      smallint check (end_minute between 0 and 1439),
  per_session     integer not null default 1 check (per_session between 1 and 5),
  total_cap       integer check (total_cap > 0),
  redeemed        integer not null default 0,
  position        integer not null default 0,
  state           text not null default 'draft' check (state in ('draft', 'on', 'paused')),
  confirmed_at    timestamptz, -- when the cafe said the offer is allowed where it is
  confirmed_by    text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      text not null,
  unique (cafe_id, id),
  foreign key (cafe_id, image_id) references public.cafe_images (cafe_id, id),
  check ((trigger_on = 'open') = (trigger_count is null)),
  check ((start_minute is null) = (end_minute is null)),
  check (min_group is null or max_group is null or min_group <= max_group),
  check (from_day is null or until_day is null or from_day <= until_day),
  check (total_cap is null or redeemed <= total_cap),
  check (state <> 'on' or confirmed_at is not null)
);
create index promotions_cafe on public.promotions (cafe_id, position);

create table public.promotion_claims (
  id           uuid primary key default gen_random_uuid(),
  cafe_id      uuid not null,
  promotion_id uuid not null,
  session_id   uuid not null,
  code_hash    text not null, -- salted with the cafe's id; the code itself lives only in the cafe's Floor object
  claimed_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  redeemed_at  timestamptz,
  redeemed_by  text,
  foreign key (cafe_id, promotion_id) references public.promotions (cafe_id, id) on delete cascade,
  foreign key (cafe_id, session_id) references public.table_sessions (cafe_id, id) on delete cascade,
  unique (cafe_id, code_hash)
);
create index promotion_claims_promotion on public.promotion_claims (promotion_id, session_id);
create index promotion_claims_session on public.promotion_claims (session_id);

create table public.promotion_events (
  id           bigint generated always as identity primary key,
  promotion_id uuid not null references public.promotions (id) on delete cascade,
  session_id   uuid not null references public.table_sessions (id) on delete cascade,
  kind         text not null check (kind in ('shown', 'closed', 'claimed', 'redeemed')),
  at           timestamptz not null default now()
);
create index promotion_events_promotion on public.promotion_events (promotion_id, at);
create index promotion_events_session on public.promotion_events (session_id);
create index promotion_events_at on public.promotion_events (at);

create table public.bills (
  session_id   uuid primary key,
  cafe_id      uuid not null,
  status       text not null check (status in ('requested', 'ready', 'paid')),
  amount_minor bigint check (amount_minor >= 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  source       text not null default 'staff',
  external_ref text, -- the bill's number in the cafe's own system, once one is connected
  requested_at timestamptz,
  ready_at     timestamptz,
  paid_at      timestamptz,
  updated_at   timestamptz not null default now(),
  updated_by   text not null,
  foreign key (cafe_id, session_id) references public.table_sessions (cafe_id, id) on delete cascade
);
create index bills_cafe on public.bills (cafe_id, paid_at);

alter table public.promotions enable row level security;
alter table public.promotion_claims enable row level security;
alter table public.promotion_events enable row level security;
alter table public.bills enable row level security;
