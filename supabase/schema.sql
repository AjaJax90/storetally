create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text not null,
  gender text not null check (gender in ('female','male','nonbinary')),
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text;

create table if not exists public.stores (
  id text primary key,
  name text not null,
  business_category text,
  location text not null default '',
  store_phone text,
  logo_base64 text,
  owner_phone text,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.store_members (
  store_id text not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','staff')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);

create table if not exists public.inventory (
  store_id text not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create table if not exists public.sales (
  store_id text not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create table if not exists public.attendance (
  store_id text not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create table if not exists public.customers (
  store_id text not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create table if not exists public.inquiries (
  store_id text not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create or replace function public.is_store_member(target_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.store_members
    where store_id = target_store_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_store_owner(target_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.store_members
    where store_id = target_store_id
      and user_id = auth.uid()
      and role = 'owner'
  );
$$;

grant execute on function public.is_store_member(text) to authenticated;
grant execute on function public.is_store_owner(text) to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.stores to authenticated;
grant select, insert, update on public.store_members to authenticated;
grant select, insert, update, delete on public.inventory, public.sales, public.attendance, public.customers, public.inquiries to authenticated;

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.inventory enable row level security;
alter table public.sales enable row level security;
alter table public.attendance enable row level security;
alter table public.customers enable row level security;
alter table public.inquiries enable row level security;

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select using (id = auth.uid());
drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert with check (id = auth.uid());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists stores_member_select on public.stores;
create policy stores_member_select on public.stores for select using (public.is_store_member(id));
drop policy if exists stores_owner_insert on public.stores;
create policy stores_owner_insert on public.stores for insert with check (owner_user_id = auth.uid());
drop policy if exists stores_owner_update on public.stores;
create policy stores_owner_update on public.stores for update
  using (public.is_store_owner(id))
  with check (public.is_store_owner(id) and owner_user_id = auth.uid());

drop policy if exists members_self_or_owner_select on public.store_members;
create policy members_self_or_owner_select on public.store_members for select using (user_id = auth.uid() or public.is_store_owner(store_id));
drop policy if exists members_owner_insert on public.store_members;
create policy members_owner_insert on public.store_members for insert with check (
  public.is_store_owner(store_id)
  or (
    user_id = auth.uid()
    and role = 'owner'
    and exists (
      select 1 from public.stores
      where stores.id = store_members.store_id
        and stores.owner_user_id = auth.uid()
    )
  )
);
drop policy if exists members_owner_update on public.store_members;
create policy members_owner_update on public.store_members for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));

do $$
declare
  table_name text;
begin
  foreach table_name in array array['inventory','sales','attendance','customers','inquiries'] loop
    execute format('drop policy if exists %I_member_select on public.%I', table_name, table_name);
    execute format('create policy %I_member_select on public.%I for select using (public.is_store_member(store_id))', table_name, table_name);
    execute format('drop policy if exists %I_member_insert on public.%I', table_name, table_name);
    execute format('create policy %I_member_insert on public.%I for insert with check (public.is_store_member(store_id))', table_name, table_name);
    execute format('drop policy if exists %I_member_update on public.%I', table_name, table_name);
    execute format('create policy %I_member_update on public.%I for update using (public.is_store_member(store_id)) with check (public.is_store_member(store_id))', table_name, table_name);
    execute format('drop policy if exists %I_member_delete on public.%I', table_name, table_name);
    execute format('create policy %I_member_delete on public.%I for delete using (public.is_store_member(store_id))', table_name, table_name);
  end loop;
end $$;

create index if not exists store_members_user_idx on public.store_members(user_id);
create index if not exists inventory_store_idx on public.inventory(store_id);
create index if not exists sales_store_idx on public.sales(store_id);
create index if not exists attendance_store_idx on public.attendance(store_id);
create index if not exists customers_store_idx on public.customers(store_id);
create index if not exists inquiries_store_idx on public.inquiries(store_id);

insert into storage.buckets (id, name, public)
values ('storetally-proofs', 'storetally-proofs', false)
on conflict (id) do update set public = false;

drop policy if exists storetally_proofs_public_read on storage.objects;
drop policy if exists storetally_proofs_member_read on storage.objects;
create policy storetally_proofs_member_read on storage.objects
for select to authenticated
using (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
);

drop policy if exists storetally_proofs_member_upload on storage.objects;
create policy storetally_proofs_member_upload on storage.objects
for insert to authenticated
with check (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
  and (
    public.is_store_owner((storage.foldername(name))[1])
    or (storage.foldername(name))[2] = auth.uid()::text
  )
);

drop policy if exists storetally_proofs_member_update on storage.objects;
create policy storetally_proofs_member_update on storage.objects
for update to authenticated
using (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
  and (
    public.is_store_owner((storage.foldername(name))[1])
    or (storage.foldername(name))[2] = auth.uid()::text
  )
)
with check (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
  and (
    public.is_store_owner((storage.foldername(name))[1])
    or (storage.foldername(name))[2] = auth.uid()::text
  )
);

-- Additive staff, attendance and daily-report model. Legacy attendance JSON rows remain intact.
create table if not exists public.store_staff (
  id uuid primary key default gen_random_uuid(), store_id text not null references public.stores(id) on delete cascade,
  staff_code text not null, name text not null, phone text, email text, auth_user_id uuid references auth.users(id) on delete set null,
  active boolean not null default true, deactivated_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (store_id, staff_code), unique (store_id, auth_user_id)
);
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(), store_id text not null references public.stores(id) on delete cascade,
  staff_id uuid not null references public.store_staff(id) on delete restrict, work_date date not null, check_in_at timestamptz, check_out_at timestamptz,
  check_in_proof_path text, check_out_proof_path text, status text not null default 'present' check (status in ('present','absent','late','checked_out','missing_checkout')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (store_id, staff_id, work_date)
);
create table if not exists public.store_attendance_settings (
  store_id text primary key references public.stores(id) on delete cascade, opening_time time not null default '09:00', closing_time time not null default '18:00',
  late_threshold_minutes integer not null default 15 check (late_threshold_minutes between 0 and 720), attendance_method text not null default 'shared_device' check (attendance_method in ('shared_device','individual_login','both')),
  report_time time not null default '18:30', report_email boolean not null default false, report_whatsapp boolean not null default false, updated_at timestamptz not null default now()
);
create table if not exists public.daily_business_reports (
  id uuid primary key default gen_random_uuid(), store_id text not null references public.stores(id) on delete cascade, report_date date not null,
  generated_at timestamptz not null default now(), payload jsonb not null default '{}'::jsonb, pdf_path text, delivery_status text not null default 'in_app', unique (store_id, report_date)
);
create table if not exists public.in_app_notifications (
  id uuid primary key default gen_random_uuid(), store_id text not null references public.stores(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, body text not null, read_at timestamptz, created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.store_staff, public.attendance_records, public.store_attendance_settings, public.daily_business_reports, public.in_app_notifications to authenticated;
alter table public.store_staff enable row level security; alter table public.attendance_records enable row level security; alter table public.store_attendance_settings enable row level security; alter table public.daily_business_reports enable row level security; alter table public.in_app_notifications enable row level security;
drop policy if exists store_staff_owner_all on public.store_staff; create policy store_staff_owner_all on public.store_staff for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_staff_member_read on public.store_staff; create policy store_staff_member_read on public.store_staff for select using (public.is_store_member(store_id));
drop policy if exists attendance_records_member_read on public.attendance_records; create policy attendance_records_member_read on public.attendance_records for select using (public.is_store_member(store_id));
drop policy if exists attendance_records_member_write on public.attendance_records; create policy attendance_records_member_write on public.attendance_records for insert with check (public.is_store_member(store_id));
drop policy if exists attendance_records_owner_update on public.attendance_records; create policy attendance_records_owner_update on public.attendance_records for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists attendance_records_owner_delete on public.attendance_records; create policy attendance_records_owner_delete on public.attendance_records for delete using (public.is_store_owner(store_id));
drop policy if exists attendance_settings_owner_all on public.store_attendance_settings; create policy attendance_settings_owner_all on public.store_attendance_settings for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists reports_owner_all on public.daily_business_reports; create policy reports_owner_all on public.daily_business_reports for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists notifications_self_all on public.in_app_notifications; create policy notifications_self_all on public.in_app_notifications for all using (user_id = auth.uid() and public.is_store_member(store_id)) with check (user_id = auth.uid() and public.is_store_member(store_id));
create index if not exists store_staff_store_idx on public.store_staff(store_id); create index if not exists attendance_records_store_date_idx on public.attendance_records(store_id, work_date desc); create index if not exists reports_store_date_idx on public.daily_business_reports(store_id, report_date desc);
