-- StoreTally additive migration: preserves legacy JSON attendance and all existing business data.
create table if not exists public.store_staff (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  staff_code text not null,
  name text not null,
  phone text,
  email text,
  auth_user_id uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, staff_code),
  unique (store_id, auth_user_id)
);
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  staff_id uuid not null references public.store_staff(id) on delete restrict,
  work_date date not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  check_in_proof_path text,
  check_out_proof_path text,
  status text not null default 'present' check (status in ('present','absent','late','checked_out','missing_checkout')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, staff_id, work_date)
);
create table if not exists public.store_attendance_settings (
  store_id text primary key references public.stores(id) on delete cascade,
  opening_time time not null default '09:00',
  closing_time time not null default '18:00',
  late_threshold_minutes integer not null default 15 check (late_threshold_minutes between 0 and 720),
  attendance_method text not null default 'shared_device' check (attendance_method in ('shared_device','individual_login','both')),
  report_time time not null default '18:30',
  report_email boolean not null default false,
  report_whatsapp boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.daily_business_reports (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  report_date date not null,
  generated_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb,
  pdf_path text,
  delivery_status text not null default 'in_app',
  unique (store_id, report_date)
);
create table if not exists public.in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.store_staff, public.attendance_records, public.store_attendance_settings, public.daily_business_reports, public.in_app_notifications to authenticated;
alter table public.store_staff enable row level security;
alter table public.attendance_records enable row level security;
alter table public.store_attendance_settings enable row level security;
alter table public.daily_business_reports enable row level security;
alter table public.in_app_notifications enable row level security;

drop policy if exists store_staff_owner_all on public.store_staff;
create policy store_staff_owner_all on public.store_staff for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_staff_member_read on public.store_staff;
create policy store_staff_member_read on public.store_staff for select using (public.is_store_member(store_id));
drop policy if exists attendance_records_member_read on public.attendance_records;
create policy attendance_records_member_read on public.attendance_records for select using (public.is_store_member(store_id));
drop policy if exists attendance_records_member_write on public.attendance_records;
create policy attendance_records_member_write on public.attendance_records for insert with check (public.is_store_member(store_id));
drop policy if exists attendance_records_owner_update on public.attendance_records;
create policy attendance_records_owner_update on public.attendance_records for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists attendance_records_owner_delete on public.attendance_records;
create policy attendance_records_owner_delete on public.attendance_records for delete using (public.is_store_owner(store_id));
drop policy if exists attendance_settings_owner_all on public.store_attendance_settings;
create policy attendance_settings_owner_all on public.store_attendance_settings for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists reports_owner_all on public.daily_business_reports;
create policy reports_owner_all on public.daily_business_reports for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists notifications_self_all on public.in_app_notifications;
create policy notifications_self_all on public.in_app_notifications for all using (user_id = auth.uid() and public.is_store_member(store_id)) with check (user_id = auth.uid() and public.is_store_member(store_id));
create index if not exists store_staff_store_idx on public.store_staff(store_id);
create index if not exists attendance_records_store_date_idx on public.attendance_records(store_id, work_date desc);
create index if not exists reports_store_date_idx on public.daily_business_reports(store_id, report_date desc);
create index if not exists notifications_user_idx on public.in_app_notifications(user_id, created_at desc);
