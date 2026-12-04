-- StoreTally role-dashboard operational tables
create table if not exists public.staff_status_logs (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  staff_id uuid not null references public.store_staff(id) on delete cascade,
  status text not null check (status in ('on_duty','on_break','off_duty','absent')),
  cash_handled numeric(14,2),
  created_at timestamptz not null default now()
);

create table if not exists public.visual_checks (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  staff_id uuid not null references public.store_staff(id) on delete cascade,
  location text not null,
  before_photo text,
  after_photo text,
  before_at timestamptz,
  after_at timestamptz,
  status text not null default 'missing' check (status in ('done','missing')),
  created_at timestamptz not null default now()
);

create table if not exists public.eod_reconciliations (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  date date not null,
  staff_id uuid references public.store_staff(id) on delete set null,
  expected_total numeric(14,2) not null default 0,
  cash_counted numeric(14,2) not null default 0,
  transfer_total numeric(14,2) not null default 0,
  pos_total numeric(14,2) not null default 0,
  variance numeric(14,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  unique(store_id, date)
);

create table if not exists public.store_hours (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  day_of_week smallint,
  open_time time,
  close_time time,
  is_closed boolean not null default false,
  special_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id, day_of_week),
  unique(store_id, special_date)
);

alter table public.stores add column if not exists visual_check_locations jsonb not null default '["Front Display","Main Rail","Counter","Window","Shelf 1"]'::jsonb;
alter table public.stores add column if not exists low_stock_threshold integer not null default 3;

grant select, insert, update, delete on public.staff_status_logs, public.visual_checks, public.eod_reconciliations, public.store_hours to authenticated;
alter table public.staff_status_logs enable row level security;
alter table public.visual_checks enable row level security;
alter table public.eod_reconciliations enable row level security;
alter table public.store_hours enable row level security;

drop policy if exists staff_status_member_all on public.staff_status_logs;
create policy staff_status_member_all on public.staff_status_logs for all using (public.is_store_member(store_id)) with check (public.is_store_member(store_id));
drop policy if exists visual_checks_member_all on public.visual_checks;
create policy visual_checks_member_all on public.visual_checks for all using (public.is_store_member(store_id)) with check (public.is_store_member(store_id));
drop policy if exists eod_member_read on public.eod_reconciliations;
create policy eod_member_read on public.eod_reconciliations for select using (public.is_store_member(store_id));
drop policy if exists eod_member_insert on public.eod_reconciliations;
create policy eod_member_insert on public.eod_reconciliations for insert with check (public.is_store_member(store_id));
drop policy if exists eod_owner_update on public.eod_reconciliations;
create policy eod_owner_update on public.eod_reconciliations for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_hours_member_read on public.store_hours;
create policy store_hours_member_read on public.store_hours for select using (public.is_store_member(store_id));
drop policy if exists store_hours_owner_all on public.store_hours;
create policy store_hours_owner_all on public.store_hours for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));

