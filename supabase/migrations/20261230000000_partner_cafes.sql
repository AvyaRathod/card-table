-- Partner cafes: each cafe's look, people, tables and what happened at them (docs/partner-cafes/BUILD-PROMPT.md).
-- Only the Worker reads and writes these (RLS on, no policies); it checks who may touch which cafe.
-- No guest names, addresses, device ids or places are kept in any of them.

create table public.cafes (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name             text not null check (char_length(name) between 1 and 40),
  status           text not null default 'active' check (status in ('active', 'paused')),
  timezone         text not null,
  currency         text not null check (currency ~ '^[A-Z]{3}$'),
  lat              double precision check (lat between -90 and 90),
  lng              double precision check (lng between -180 and 180),
  radius_m         integer not null default 150 check (radius_m between 50 and 1000),
  theme            jsonb,
  welcome          text not null default '',
  website          text not null default '',
  contact          text not null default '',
  show_bill_amount boolean not null default true,
  wifi_name        text, -- null: no guest Wi-Fi to show
  wifi_password    text not null default '',
  wifi_on_card     boolean not null default false,
  logo_id          uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       text not null,
  check ((lat is null) = (lng is null))
);

create table public.cafe_members (
  cafe_id    uuid not null references public.cafes (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       text not null check (role in ('admin', 'staff')),
  created_at timestamptz not null default now(),
  primary key (cafe_id, user_id)
);
create index cafe_members_user on public.cafe_members (user_id);

create table public.cafe_invites (
  id         uuid primary key default gen_random_uuid(),
  cafe_id    uuid not null references public.cafes (id) on delete cascade,
  role       text not null check (role in ('admin', 'staff')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  used_by    uuid references public.profiles (id) on delete set null,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index cafe_invites_cafe on public.cafe_invites (cafe_id);
create index cafe_invites_used_by on public.cafe_invites (used_by);

-- The cafe's own networks, as the salted hash nearby.ts makes: never an address.
create table public.cafe_networks (
  id         uuid primary key default gen_random_uuid(),
  cafe_id    uuid not null references public.cafes (id) on delete cascade,
  hash       text not null,
  label      text not null,
  added_by   text not null,
  created_at timestamptz not null default now(),
  unique (cafe_id, hash)
);

create table public.cafe_games (
  cafe_id           uuid not null references public.cafes (id) on delete cascade,
  game_id           text not null,
  hidden            boolean not null default false,
  featured_position integer, -- null: not featured
  primary key (cafe_id, game_id)
);

create table public.cafe_images (
  id         uuid primary key default gen_random_uuid(),
  cafe_id    uuid not null references public.cafes (id) on delete cascade,
  kind       text not null check (kind in ('logo', 'promo')),
  mime       text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  bytes      bytea not null check (octet_length(bytes) <= 300000),
  created_at timestamptz not null default now(),
  unique (cafe_id, id)
);
-- A cafe can only wear its own picture.
alter table public.cafes add constraint cafes_logo foreign key (id, logo_id) references public.cafe_images (cafe_id, id);

create table public.cafe_tables (
  id          uuid primary key default gen_random_uuid(),
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  label       text not null check (char_length(label) between 1 and 20),
  token       text not null unique, -- what the QR code holds; kept readable so it can be printed again
  seats       integer check (seats between 1 and 40),
  position    integer not null default 0,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (cafe_id, id)
);
create unique index cafe_tables_label on public.cafe_tables (cafe_id, lower(label)) where archived_at is null;

-- One group's stay at one table. Written by the cafe's Floor object.
create table public.table_sessions (
  id             uuid primary key,
  cafe_id        uuid not null references public.cafes (id) on delete cascade,
  table_id       uuid not null,
  room_code      text,
  started_at     timestamptz not null,
  ended_at       timestamptz,
  end_reason     text check (end_reason in ('paid', 'cleared', 'idle', 'restarted')),
  end_estimated  boolean not null default false,
  opened_by      text not null check (opened_by in ('wifi', 'location', 'staff_code', 'staff')),
  phones         integer not null default 0,
  peak_group     integer not null default 0,
  remote_players integer not null default 0,
  party_size     integer check (party_size between 1 and 60),
  play_seconds   integer not null default 0,
  unique (cafe_id, id),
  foreign key (cafe_id, table_id) references public.cafe_tables (cafe_id, id) on delete cascade,
  check ((ended_at is null) = (end_reason is null))
);
create index table_sessions_cafe on public.table_sessions (cafe_id, started_at);
create index table_sessions_table on public.table_sessions (cafe_id, table_id);
create unique index table_sessions_one_open on public.table_sessions (table_id) where ended_at is null;

create table public.session_phones (
  session_id uuid not null references public.table_sessions (id) on delete cascade,
  phone_id   uuid not null, -- new for every session: the same person can't be followed from visit to visit
  joined_at  timestamptz not null,
  left_at    timestamptz,
  removed    boolean not null default false,
  primary key (session_id, phone_id)
);
create index session_phones_joined on public.session_phones (joined_at);

create table public.session_games (
  id         uuid primary key,
  session_id uuid not null references public.table_sessions (id) on delete cascade,
  play_id    uuid, -- game_plays.id for a game in a room
  game_id    text not null,
  players    integer not null,
  at_table   uuid[] not null default '{}', -- phone ids
  started_at timestamptz not null,
  ended_at   timestamptz,
  finished   boolean not null default false
);
create index session_games_session on public.session_games (session_id);
create index session_games_started on public.session_games (started_at);

-- null = shared by everyone, as before.
alter table public.content_packs add column cafe_id uuid references public.cafes (id) on delete cascade;
create index content_packs_cafe on public.content_packs (cafe_id) where cafe_id is not null;
alter table public.game_plays add column cafe_id uuid references public.cafes (id) on delete set null;
create index game_plays_cafe on public.game_plays (cafe_id, started_at) where cafe_id is not null;

alter table public.cafes enable row level security;
alter table public.cafe_members enable row level security;
alter table public.cafe_invites enable row level security;
alter table public.cafe_networks enable row level security;
alter table public.cafe_games enable row level security;
alter table public.cafe_images enable row level security;
alter table public.cafe_tables enable row level security;
alter table public.table_sessions enable row level security;
alter table public.session_phones enable row level security;
alter table public.session_games enable row level security;
