-- How a cafe's QR codes look (packages/schema/src/qr.ts QrStyle); null = plain black squares.
alter table public.cafes add column qr_style jsonb;

-- Tagged links to a cafe's page, like one for the window and one for Instagram.
create table public.cafe_links (
  id          uuid primary key default gen_random_uuid(),
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  label       text not null check (char_length(label) between 1 and 40),
  code        text not null unique check (code ~ '^[a-z0-9]{8}$'),
  archived_at timestamptz, -- off the list and no longer counted; what is printed still opens the cafe's page
  created_at  timestamptz not null default now(),
  unique (cafe_id, id)
);
create unique index cafe_links_label on public.cafe_links (cafe_id, lower(label)) where archived_at is null;

-- One row a scan of a table's code or opening of a link. Nothing about who: the id is random and new for every scan.
create table public.qr_scans (
  id       uuid primary key,
  cafe_id  uuid not null references public.cafes (id) on delete cascade,
  table_id uuid,
  link_id  uuid,
  at       timestamptz not null default now(),
  joined   boolean not null default false,
  foreign key (cafe_id, table_id) references public.cafe_tables (cafe_id, id) on delete cascade,
  foreign key (cafe_id, link_id) references public.cafe_links (cafe_id, id) on delete cascade,
  check (num_nonnulls(table_id, link_id) = 1)
);
create index qr_scans_cafe on public.qr_scans (cafe_id, at);
create index qr_scans_table on public.qr_scans (cafe_id, table_id, at) where table_id is not null;
create index qr_scans_link on public.qr_scans (cafe_id, link_id, at) where link_id is not null;
create index qr_scans_at on public.qr_scans (at);

alter table public.cafe_links enable row level security; -- the Worker only, like the other cafe tables
alter table public.qr_scans enable row level security;
