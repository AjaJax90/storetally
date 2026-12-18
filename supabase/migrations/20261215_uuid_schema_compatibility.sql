-- Additive compatibility layer for the existing UUID-based Supabase project.
-- This keeps inventory and sales as native tables and does not replace or
-- delete existing rows.

begin;

create extension if not exists pgcrypto;

alter table public.stores
  add column if not exists business_category text,
  add column if not exists description text not null default '',
  add column if not exists currency_code text not null default 'NGN',
  add column if not exists logo_base64 text,
  add column if not exists owner_phone text;

alter table public.inventory
  add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.sales
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists payment_method text;

create or replace function public.sync_inventory_compatibility_data()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  app_data jsonb := coalesce(new.data, '{}'::jsonb);
  app_changed boolean;
begin
  app_changed := tg_op = 'INSERT';
  if tg_op = 'UPDATE' then
    app_changed := new.data is distinct from old.data;
  end if;

  if app_changed and app_data <> '{}'::jsonb then
    new.product_name := coalesce(nullif(btrim(app_data ->> 'name'), ''), new.product_name);
    new.category := coalesce(nullif(app_data ->> 'category', ''), new.category);
    new.sku := coalesce(nullif(app_data ->> 'sku', ''), new.sku);
    new.quantity := coalesce(nullif(app_data ->> 'quantity', '')::integer, new.quantity);
    new.selling_price := coalesce(nullif(app_data ->> 'price', '')::numeric, new.selling_price);
    new.purchase_price := coalesce(nullif(app_data ->> 'costPrice', '')::numeric, new.purchase_price);
    new.image_url := coalesce(nullif(app_data ->> 'image', ''), new.image_url);
  end if;

  new.data := app_data || jsonb_strip_nulls(jsonb_build_object(
    'id', coalesce(app_data ->> 'id', new.id::text),
    'name', new.product_name,
    'category', new.category,
    'sku', new.sku,
    'quantity', new.quantity,
    'price', new.selling_price,
    'costPrice', new.purchase_price,
    'image', new.image_url
  ));
  return new;
end;
$$;

drop trigger if exists inventory_compatibility_data_sync on public.inventory;
create trigger inventory_compatibility_data_sync
  before insert or update on public.inventory
  for each row execute function public.sync_inventory_compatibility_data();

create or replace function public.sync_sales_compatibility_data()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  app_data jsonb := coalesce(new.data, '{}'::jsonb);
  app_changed boolean;
begin
  app_changed := tg_op = 'INSERT';
  if tg_op = 'UPDATE' then
    app_changed := new.data is distinct from old.data;
  end if;

  if app_changed and app_data <> '{}'::jsonb then
    new.product_name := coalesce(nullif(btrim(coalesce(app_data ->> 'item', app_data ->> 'name')), ''), new.product_name);
    new.quantity := coalesce(nullif(app_data ->> 'quantity', '')::integer, new.quantity);
    new.unit_price := coalesce(nullif(app_data ->> 'unit_price', '')::numeric, nullif(app_data ->> 'amount', '')::numeric, new.unit_price);
    new.total_amount := coalesce(nullif(app_data ->> 'total_amount', '')::numeric, nullif(app_data ->> 'amount', '')::numeric, new.total_amount);
    new.payment_method := coalesce(nullif(app_data ->> 'payment', ''), new.payment_method);
    if nullif(app_data ->> 'inventory_id', '') is not null then
      select inventory.id into new.inventory_id
      from public.inventory
      where inventory.store_id = new.store_id
        and (
          inventory.id::text = app_data ->> 'inventory_id'
          or inventory.data ->> 'id' = app_data ->> 'inventory_id'
        )
      limit 1;
        if not found then
          raise exception 'Inventory item was not found in this store.';
        end if;
    end if;
  end if;

  new.data := app_data || jsonb_strip_nulls(jsonb_build_object(
    'id', coalesce(app_data ->> 'id', new.id::text),
    'date', coalesce(app_data ->> 'date', new.sale_date::text),
    'item', new.product_name,
    'inventory_id', coalesce(app_data ->> 'inventory_id', new.inventory_id::text),
    'quantity', new.quantity,
    'amount', new.total_amount,
    'payment', new.payment_method,
    'user_id', new.sold_by
  ));
  return new;
end;
$$;

drop trigger if exists sales_compatibility_data_sync on public.sales;
create trigger sales_compatibility_data_sync
  before insert or update on public.sales
  for each row execute function public.sync_sales_compatibility_data();

update public.inventory
set data = jsonb_build_object(
  'id', id::text,
  'name', product_name,
  'category', category,
  'sku', sku,
  'quantity', quantity,
  'price', selling_price,
  'costPrice', purchase_price,
  'image', image_url
)
where data = '{}'::jsonb;

update public.sales
set data = jsonb_build_object(
  'id', id::text,
  'date', sale_date::text,
  'item', product_name,
  'inventory_id', inventory_id,
  'quantity', quantity,
  'amount', total_amount,
  'payment', payment_method,
  'user_id', sold_by
)
where data = '{}'::jsonb;

create table if not exists public.customers (
  store_id uuid not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);
create table if not exists public.inquiries (
  store_id uuid not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);
create table if not exists public.attendance (
  store_id uuid not null references public.stores(id) on delete cascade,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (store_id, id)
);

create table if not exists public.store_staff (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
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

create unique index if not exists store_members_store_user_idx
  on public.store_members(store_id, user_id);

create table if not exists public.store_member_permissions (
  store_id uuid not null,
  user_id uuid not null,
  permission text not null check (permission in (
    'inventory.read', 'inventory.write', 'inventory.delete',
    'sales.read', 'sales.write', 'sales.delete',
    'attendance.read', 'attendance.write', 'attendance.manage',
    'customers.read', 'customers.write',
    'inquiries.read', 'inquiries.write',
    'visual_checks.read', 'visual_checks.write',
    'eod.read', 'eod.write', 'store_hours.read', 'reports.read',
    'proofs.read', 'proofs.write'
  )),
  source text not null default 'owner_assignment'
    check (source in ('owner_assignment','legacy_staff_setting','role_default')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (store_id, user_id, permission),
  foreign key (store_id, user_id) references public.store_members(store_id, user_id) on delete cascade
);
create index if not exists store_member_permissions_user_idx
  on public.store_member_permissions(user_id, store_id);

create table if not exists public.store_invitation_codes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists store_invitation_codes_store_created_idx
  on public.store_invitation_codes(store_id, created_at desc);
insert into public.store_invitation_codes(store_id, code, expires_at)
select id, upper(business_join_code), now() + interval '7 days'
from public.stores
where nullif(btrim(business_join_code), '') is not null
on conflict (code) do nothing;

alter table public.staff_join_requests
  add column if not exists applicant_name text not null default '',
  add column if not exists email text not null default '',
  add column if not exists phone text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null;

update public.staff_join_requests join_request
set applicant_name = coalesce(
      nullif(btrim(join_request.applicant_name), ''),
      nullif(profile.full_name, ''),
      nullif(split_part(auth_user.email, '@', 1), ''),
      'Staff'
    ),
    email = coalesce(nullif(btrim(join_request.email), ''), profile.email, auth_user.email, '')
from auth.users auth_user
left join public.profiles profile on profile.id = auth_user.id
where join_request.user_id = auth_user.id
  and (join_request.applicant_name = '' or join_request.email = '');

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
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
create table if not exists public.staff_status_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  staff_id uuid not null references public.store_staff(id) on delete cascade,
  status text not null check (status in ('on_duty','on_break','off_duty','absent')),
  cash_handled numeric(14,2),
  proof_path text,
  created_at timestamptz not null default now()
);
create table if not exists public.visual_checks (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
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
  store_id uuid not null references public.stores(id) on delete cascade,
  date date not null,
  staff_id uuid references public.store_staff(id) on delete set null,
  expected_total numeric(14,2) not null default 0,
  cash_counted numeric(14,2) not null default 0,
  transfer_total numeric(14,2) not null default 0,
  pos_total numeric(14,2) not null default 0,
  variance numeric(14,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  unique (store_id, date)
);
create table if not exists public.store_hours (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  day_of_week smallint,
  open_time time,
  close_time time,
  is_closed boolean not null default false,
  special_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, day_of_week),
  unique (store_id, special_date)
);
create table if not exists public.store_attendance_settings (
  store_id uuid primary key references public.stores(id) on delete cascade,
  opening_time time not null default '09:00',
  closing_time time not null default '18:00',
  late_threshold_minutes integer not null default 15 check (late_threshold_minutes between 0 and 720),
  attendance_method text not null default 'individual_login' check (attendance_method in ('shared_device','individual_login','both')),
  report_time time not null default '18:30',
  report_email boolean not null default false,
  report_whatsapp boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.daily_business_reports (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  report_date date not null,
  generated_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb,
  pdf_path text,
  delivery_status text not null default 'in_app',
  unique (store_id, report_date)
);
create table if not exists public.in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.store_preferences (
  store_id uuid primary key references public.stores(id) on delete cascade,
  staff_permissions jsonb not null default '{"can_add_inventory":true,"can_record_sales":true,"can_view_reports":false}'::jsonb,
  notification_preferences jsonb not null default '{"low_stock":true,"new_staff":true,"daily_summary":false}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.inventory_history (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  inventory_id uuid not null,
  change_type text not null check (change_type in ('insert','update','delete')),
  changed_by uuid references auth.users(id) on delete set null,
  previous_data jsonb,
  next_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists inventory_history_store_created_idx
  on public.inventory_history(store_id, created_at desc);

insert into public.store_member_permissions(store_id, user_id, permission, source)
select member.store_id, member.user_id, grants.permission, 'role_default'
from public.store_members member
cross join lateral (values
  ('inventory.read'),
  ('sales.read'),
  ('attendance.read'),
  ('inquiries.read'),
  ('visual_checks.read'),
  ('eod.read'),
  ('store_hours.read'),
  ('reports.read'),
  ('proofs.read')
) as grants(permission)
where member.role = 'manager'
  and coalesce(member.status::text, 'active') in ('active','approved')
on conflict (store_id, user_id, permission) do nothing;

create or replace function public.is_store_member(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1 from public.store_members member
    where member.store_id = p_store_id
      and member.user_id = auth.uid()
      and coalesce(member.status::text, 'active') in ('active','approved')
  );
$$;

create or replace function public.is_store_owner(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1 from public.store_members member
    where member.store_id = p_store_id
      and member.user_id = auth.uid()
      and member.role = 'owner'
      and coalesce(member.status::text, 'active') in ('active','approved')
  );
$$;

create or replace function public.has_store_permission(p_store_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_store_owner(p_store_id)
    or (
      public.is_store_member(p_store_id)
      and exists (
        select 1 from public.store_member_permissions permission
        where permission.store_id = p_store_id
          and permission.user_id = auth.uid()
          and permission.permission = p_permission
      )
    );
$$;

create or replace function public.is_store_staff_self(p_store_id uuid, p_staff_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1 from public.store_staff staff
    join public.store_members member
      on member.store_id = staff.store_id and member.user_id = staff.auth_user_id
    where staff.id = p_staff_id
      and staff.store_id = p_store_id
      and staff.auth_user_id = auth.uid()
      and staff.active
      and member.role in ('staff','manager')
      and coalesce(member.status::text, 'active') in ('active','approved')
  );
$$;

revoke all on function public.is_store_member(uuid) from public;
revoke all on function public.is_store_owner(uuid) from public;
revoke all on function public.has_store_permission(uuid, text) from public;
revoke all on function public.is_store_staff_self(uuid, uuid) from public;
grant execute on function public.is_store_member(uuid) to authenticated;
grant execute on function public.is_store_owner(uuid) to authenticated;
grant execute on function public.has_store_permission(uuid, text) to authenticated;
grant execute on function public.is_store_staff_self(uuid, uuid) to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select on public.stores, public.store_members to authenticated;
grant select, insert, update, delete on public.inventory, public.sales to authenticated;

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.inventory enable row level security;
alter table public.sales enable row level security;

drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles for select
  using (id = auth.uid());
drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert
  with check (id = auth.uid());
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists stores_member_select on public.stores;
create policy stores_member_select on public.stores for select
  using (public.is_store_member(id));

drop policy if exists members_self_or_owner_select on public.store_members;
create policy members_self_or_owner_select on public.store_members for select
  using (user_id = auth.uid() or public.is_store_owner(store_id));

drop policy if exists storetally_inventory_select on public.inventory;
create policy storetally_inventory_select on public.inventory for select to authenticated
  using (public.has_store_permission(store_id, 'inventory.read'));
drop policy if exists storetally_inventory_insert on public.inventory;
create policy storetally_inventory_insert on public.inventory for insert to authenticated
  with check (public.has_store_permission(store_id, 'inventory.write'));
drop policy if exists storetally_inventory_update on public.inventory;
create policy storetally_inventory_update on public.inventory for update to authenticated
  using (public.has_store_permission(store_id, 'inventory.write'))
  with check (public.has_store_permission(store_id, 'inventory.write'));
drop policy if exists storetally_inventory_delete on public.inventory;
create policy storetally_inventory_delete on public.inventory for delete to authenticated
  using (public.has_store_permission(store_id, 'inventory.delete'));

drop policy if exists storetally_sales_select on public.sales;
create policy storetally_sales_select on public.sales for select to authenticated
  using (public.has_store_permission(store_id, 'sales.read'));
drop policy if exists storetally_sales_insert on public.sales;
create policy storetally_sales_insert on public.sales for insert to authenticated
  with check (public.has_store_permission(store_id, 'sales.write'));
drop policy if exists storetally_sales_update on public.sales;
create policy storetally_sales_update on public.sales for update to authenticated
  using (public.has_store_permission(store_id, 'sales.write'))
  with check (public.has_store_permission(store_id, 'sales.write'));
drop policy if exists storetally_sales_delete on public.sales;
create policy storetally_sales_delete on public.sales for delete to authenticated
  using (public.has_store_permission(store_id, 'sales.delete'));

grant select, insert, update, delete on public.customers, public.inquiries, public.attendance to authenticated;
grant select, insert, update, delete on public.store_staff, public.attendance_records, public.staff_status_logs,
  public.visual_checks, public.eod_reconciliations, public.store_hours, public.store_attendance_settings,
  public.daily_business_reports, public.in_app_notifications, public.store_preferences, public.store_invitation_codes to authenticated;
grant select on public.staff_join_requests to authenticated;
revoke insert, update, delete on public.staff_join_requests from authenticated;
grant select on public.store_member_permissions, public.inventory_history to authenticated;
revoke insert, update, delete on public.store_member_permissions, public.inventory_history from authenticated;

alter table public.customers enable row level security;
alter table public.inquiries enable row level security;
alter table public.attendance enable row level security;
alter table public.store_staff enable row level security;
alter table public.store_member_permissions enable row level security;
alter table public.staff_join_requests enable row level security;
alter table public.store_invitation_codes enable row level security;
alter table public.attendance_records enable row level security;
alter table public.staff_status_logs enable row level security;
alter table public.visual_checks enable row level security;
alter table public.eod_reconciliations enable row level security;
alter table public.store_hours enable row level security;
alter table public.store_attendance_settings enable row level security;
alter table public.daily_business_reports enable row level security;
alter table public.in_app_notifications enable row level security;
alter table public.store_preferences enable row level security;
alter table public.inventory_history enable row level security;

drop policy if exists customers_member_all on public.customers;
drop policy if exists customers_member_read on public.customers;
create policy customers_member_read on public.customers for select
  using (public.has_store_permission(store_id, 'customers.read'));
drop policy if exists customers_member_write on public.customers;
create policy customers_member_write on public.customers for all
  using (public.has_store_permission(store_id, 'customers.write'))
  with check (public.has_store_permission(store_id, 'customers.write'));
drop policy if exists inquiries_member_all on public.inquiries;
drop policy if exists inquiries_member_read on public.inquiries;
create policy inquiries_member_read on public.inquiries for select
  using (public.has_store_permission(store_id, 'inquiries.read'));
drop policy if exists inquiries_member_write on public.inquiries;
create policy inquiries_member_write on public.inquiries for all
  using (public.has_store_permission(store_id, 'inquiries.write'))
  with check (public.has_store_permission(store_id, 'inquiries.write'));
drop policy if exists attendance_member_all on public.attendance;
drop policy if exists attendance_member_read on public.attendance;
create policy attendance_member_read on public.attendance for select
  using (public.has_store_permission(store_id, 'attendance.read'));
drop policy if exists attendance_member_write on public.attendance;
create policy attendance_member_write on public.attendance for all
  using (public.has_store_permission(store_id, 'attendance.write'))
  with check (public.has_store_permission(store_id, 'attendance.write'));
drop policy if exists store_staff_owner_all on public.store_staff;
create policy store_staff_owner_all on public.store_staff for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_staff_member_read on public.store_staff;
create policy store_staff_member_read on public.store_staff for select
  using (public.is_store_member(store_id));
drop policy if exists permissions_member_read on public.store_member_permissions;
create policy permissions_member_read on public.store_member_permissions for select
  using (public.is_store_owner(store_id) or user_id = auth.uid());
drop policy if exists staff_join_requests_owner_read on public.staff_join_requests;
create policy staff_join_requests_owner_read on public.staff_join_requests for select
  using (public.is_store_owner(store_id));
drop policy if exists staff_join_requests_applicant_read on public.staff_join_requests;
create policy staff_join_requests_applicant_read on public.staff_join_requests for select
  using (user_id = auth.uid());
drop policy if exists invitation_owner_read on public.store_invitation_codes;
create policy invitation_owner_read on public.store_invitation_codes for select
  using (public.is_store_owner(store_id));
drop policy if exists attendance_records_member_read on public.attendance_records;
create policy attendance_records_member_read on public.attendance_records for select
  using (public.is_store_member(store_id));
drop policy if exists attendance_records_self_insert on public.attendance_records;
create policy attendance_records_self_insert on public.attendance_records for insert
  with check (public.is_store_staff_self(store_id, staff_id));
drop policy if exists attendance_records_self_update on public.attendance_records;
create policy attendance_records_self_update on public.attendance_records for update
  using (public.is_store_staff_self(store_id, staff_id))
  with check (public.is_store_staff_self(store_id, staff_id));
drop policy if exists attendance_records_owner_all on public.attendance_records;
create policy attendance_records_owner_all on public.attendance_records for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists status_logs_member_all on public.staff_status_logs;
drop policy if exists status_logs_member_read on public.staff_status_logs;
create policy status_logs_member_read on public.staff_status_logs for select
  using (public.is_store_member(store_id));
drop policy if exists status_logs_self_insert on public.staff_status_logs;
create policy status_logs_self_insert on public.staff_status_logs for insert
  with check (public.is_store_owner(store_id) or public.is_store_staff_self(store_id, staff_id));
drop policy if exists status_logs_owner_update on public.staff_status_logs;
create policy status_logs_owner_update on public.staff_status_logs for update
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists status_logs_owner_delete on public.staff_status_logs;
create policy status_logs_owner_delete on public.staff_status_logs for delete
  using (public.is_store_owner(store_id));
drop policy if exists visual_checks_member_all on public.visual_checks;
drop policy if exists visual_checks_member_read on public.visual_checks;
create policy visual_checks_member_read on public.visual_checks for select
  using (public.is_store_member(store_id));
drop policy if exists visual_checks_self_insert on public.visual_checks;
create policy visual_checks_self_insert on public.visual_checks for insert
  with check (
    public.is_store_owner(store_id)
    or (
      public.has_store_permission(store_id, 'visual_checks.write')
      and public.is_store_staff_self(store_id, staff_id)
    )
  );
drop policy if exists visual_checks_owner_update on public.visual_checks;
create policy visual_checks_owner_update on public.visual_checks for update
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists visual_checks_owner_delete on public.visual_checks;
create policy visual_checks_owner_delete on public.visual_checks for delete
  using (public.is_store_owner(store_id));
drop policy if exists eod_member_read on public.eod_reconciliations;
create policy eod_member_read on public.eod_reconciliations for select
  using (public.is_store_member(store_id));
drop policy if exists eod_member_insert on public.eod_reconciliations;
create policy eod_member_insert on public.eod_reconciliations for insert
  with check (public.is_store_member(store_id));
drop policy if exists eod_owner_update on public.eod_reconciliations;
create policy eod_owner_update on public.eod_reconciliations for update
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_hours_member_read on public.store_hours;
create policy store_hours_member_read on public.store_hours for select
  using (public.is_store_member(store_id));
drop policy if exists store_hours_owner_all on public.store_hours;
create policy store_hours_owner_all on public.store_hours for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists attendance_settings_owner_all on public.store_attendance_settings;
create policy attendance_settings_owner_all on public.store_attendance_settings for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists reports_owner_all on public.daily_business_reports;
create policy reports_owner_all on public.daily_business_reports for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists reports_manager_read on public.daily_business_reports;
create policy reports_manager_read on public.daily_business_reports for select
  using (public.has_store_permission(store_id, 'reports.read'));
drop policy if exists notifications_self_all on public.in_app_notifications;
create policy notifications_self_all on public.in_app_notifications for all
  using (user_id = auth.uid() and public.is_store_member(store_id))
  with check (user_id = auth.uid() and public.is_store_member(store_id));
drop policy if exists store_preferences_owner_all on public.store_preferences;
create policy store_preferences_owner_all on public.store_preferences for all
  using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists store_preferences_member_read on public.store_preferences;
create policy store_preferences_member_read on public.store_preferences for select
  using (public.is_store_member(store_id));
drop policy if exists inventory_history_owner_read on public.inventory_history;
create policy inventory_history_owner_read on public.inventory_history for select
  using (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'inventory.read'));

create or replace function public.update_store_profile(p_store_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only the store owner can update this business.';
  end if;
  if p_patch ? 'name' and nullif(trim(p_patch ->> 'name'), '') is null then
    raise exception 'Business name is required.';
  end if;
  update public.stores
  set business_name = case when p_patch ? 'name' then trim(p_patch ->> 'name') else business_name end,
      shop_name = case when p_patch ? 'name' then trim(p_patch ->> 'name') else shop_name end,
      location = case when p_patch ? 'location' then coalesce(p_patch ->> 'location', '') else location end,
      phone = case when p_patch ? 'phone' then nullif(trim(p_patch ->> 'phone'), '') else phone end,
      business_category = case when p_patch ? 'business_category' then p_patch ->> 'business_category' else business_category end,
      description = case when p_patch ? 'description' then coalesce(p_patch ->> 'description', '') else description end,
      currency_code = case when p_patch ? 'currency_code' then upper(coalesce(p_patch ->> 'currency_code', 'NGN')) else currency_code end,
      logo_base64 = case when p_patch ? 'logo_base64' then p_patch ->> 'logo_base64' else logo_base64 end,
      owner_phone = case when p_patch ? 'owner_phone' then p_patch ->> 'owner_phone' else owner_phone end,
      updated_at = now()
  where id = p_store_id;
end;
$$;
revoke all on function public.update_store_profile(uuid, jsonb) from public;
grant execute on function public.update_store_profile(uuid, jsonb) to authenticated;

insert into storage.buckets(id, name, public)
values ('storetally-proofs', 'storetally-proofs', false)
on conflict (id) do update set public = false;
drop policy if exists storetally_proofs_public_read on storage.objects;
drop policy if exists storetally_proofs_member_read on storage.objects;
create policy storetally_proofs_member_read on storage.objects for select to authenticated
  using (
    bucket_id = 'storetally-proofs'
    and public.is_store_member(((storage.foldername(name))[1])::uuid)
    and (
      public.is_store_owner(((storage.foldername(name))[1])::uuid)
      or case (storage.foldername(name))[3]
        when 'inventory' then public.has_store_permission(((storage.foldername(name))[1])::uuid, 'inventory.read')
        when 'attendance' then public.has_store_permission(((storage.foldername(name))[1])::uuid, 'attendance.read')
        when 'inquiries' then public.has_store_permission(((storage.foldername(name))[1])::uuid, 'inquiries.read')
        when 'visual_checks' then public.has_store_permission(((storage.foldername(name))[1])::uuid, 'visual_checks.read')
        else public.has_store_permission(((storage.foldername(name))[1])::uuid, 'proofs.read')
      end
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );
drop policy if exists storetally_proofs_member_upload on storage.objects;
create policy storetally_proofs_member_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'storetally-proofs'
    and public.is_store_member(((storage.foldername(name))[1])::uuid)
    and (
      public.is_store_owner(((storage.foldername(name))[1])::uuid)
      or public.has_store_permission(((storage.foldername(name))[1])::uuid, 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );
drop policy if exists storetally_proofs_member_update on storage.objects;
create policy storetally_proofs_member_update on storage.objects for update to authenticated
  using (
    bucket_id = 'storetally-proofs'
    and public.is_store_member(((storage.foldername(name))[1])::uuid)
    and (
      public.is_store_owner(((storage.foldername(name))[1])::uuid)
      or public.has_store_permission(((storage.foldername(name))[1])::uuid, 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  )
  with check (
    bucket_id = 'storetally-proofs'
    and public.is_store_member(((storage.foldername(name))[1])::uuid)
    and (
      public.is_store_owner(((storage.foldername(name))[1])::uuid)
      or public.has_store_permission(((storage.foldername(name))[1])::uuid, 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );

create or replace function public.create_owner_business(
  p_name text,
  p_category text,
  p_phone text,
  p_address text,
  p_logo_base64 text default null
)
returns public.stores
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  created_store public.stores%rowtype;
  join_code text;
begin
  if auth.uid() is null then raise exception 'Sign in before creating a business.'; end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_category), '') is null
     or nullif(trim(p_phone), '') is null or nullif(trim(p_address), '') is null then
    raise exception 'Business name, category, phone, and address are required.';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Complete your owner profile before creating a business.';
  end if;
  if exists (
    select 1 from public.store_members
    where user_id = auth.uid() and role <> 'owner'
      and coalesce(status::text, 'active') in ('active','approved')
  ) or exists (
    select 1 from public.staff_join_requests
    where user_id = auth.uid() and status = 'pending'
  ) then raise exception 'Staff and manager accounts cannot create businesses.'; end if;

  join_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.stores(
    id, owner_user_id, business_name, shop_name, location, phone,
    business_category, logo_base64, owner_phone, business_join_code
  )
  values (
    gen_random_uuid(), auth.uid(), trim(p_name), trim(p_name), trim(p_address), trim(p_phone),
    trim(p_category), nullif(p_logo_base64, ''), trim(p_phone), join_code
  )
  returning * into created_store;

  insert into public.store_members(id, store_id, user_id, role, status)
  values (gen_random_uuid(), created_store.id, auth.uid(), 'owner', 'active')
  on conflict (store_id, user_id) do update
    set role = 'owner', status = 'active';
  insert into public.store_invitation_codes(store_id, code, expires_at)
  values (created_store.id, join_code, now() + interval '7 days');
  return created_store;
end;
$$;

revoke all on function public.create_owner_business(text, text, text, text, text) from public;
grant execute on function public.create_owner_business(text, text, text, text, text) to authenticated;

create or replace function public.rotate_store_invitation_code(p_store_id uuid, p_code text)
returns table(code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare expiry timestamptz := now() + interval '7 days';
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only the store owner can generate an invitation code.';
  end if;
  if p_code !~ '^[A-F0-9]{10}$' then raise exception 'Invitation code format is invalid.'; end if;
  update public.store_invitation_codes set revoked_at = now()
  where store_id = p_store_id and revoked_at is null;
  insert into public.store_invitation_codes(store_id, code, expires_at)
  values (p_store_id, p_code, expiry);
  update public.stores set business_join_code = p_code where id = p_store_id;
  return query select p_code, expiry;
end;
$$;
revoke all on function public.rotate_store_invitation_code(uuid, text) from public;
grant execute on function public.rotate_store_invitation_code(uuid, text) to authenticated;

create or replace function public.lookup_store_by_invitation_code(p_code text)
returns table(code_status text, store_id uuid, store_name text, store_location text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when invitation.revoked_at is not null or invitation.expires_at <= now()
         then 'expired' else 'valid' end,
         store.id, coalesce(store.business_name, store.shop_name), store.location
  from public.store_invitation_codes invitation
  join public.stores store on store.id = invitation.store_id
  where invitation.code = upper(trim(p_code))
  limit 1;
$$;
revoke all on function public.lookup_store_by_invitation_code(text) from public;
grant execute on function public.lookup_store_by_invitation_code(text) to anon, authenticated;

create or replace function public.submit_staff_application(
  p_code text,
  p_name text,
  p_email text,
  p_phone text default null
)
returns setof public.staff_join_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.store_invitation_codes%rowtype;
  submitted public.staff_join_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to submit a staff application.'; end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_email), '') is null then
    raise exception 'Enter your name and email address.';
  end if;
  select * into invitation from public.store_invitation_codes
  where code = upper(trim(p_code)) limit 1;
  if not found then raise exception 'This code is not valid. Check the code and try again.'; end if;
  if invitation.revoked_at is not null or invitation.expires_at <= now() then
    raise exception 'This code is expired. Ask the owner for a new code.';
  end if;
  if lower(trim(p_email)) <> lower(trim(coalesce(auth.jwt() ->> 'email', ''))) then
    raise exception 'The application email must match your account email.';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'Enter your name before applying.';
  end if;
  select * into submitted from public.staff_join_requests
  where store_id = invitation.store_id and user_id = auth.uid()
    and status in ('pending','approved')
  order by created_at desc limit 1;
  if found then return next submitted; return; end if;

  insert into public.staff_join_requests(
    id, store_id, user_id, code_used, status, applicant_name, email, phone
  )
  values (
    gen_random_uuid(), invitation.store_id, auth.uid(), invitation.code,
    'pending', trim(p_name), lower(trim(p_email)), nullif(trim(p_phone), '')
  )
  returning * into submitted;
  return next submitted;
end;
$$;
revoke all on function public.submit_staff_application(text, text, text, text) from public;
grant execute on function public.submit_staff_application(text, text, text, text) to authenticated;

create or replace function public.review_staff_application(p_application_id uuid, p_status text)
returns setof public.staff_join_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application public.staff_join_requests%rowtype;
  existing_member public.store_members%rowtype;
begin
  if auth.uid() is null or p_status not in ('approved','rejected') then
    raise exception 'Invalid staff application review.';
  end if;
  select * into application from public.staff_join_requests
  where id = p_application_id for update;
  if not found or not public.is_store_owner(application.store_id) then
    raise exception 'Staff application not found or not accessible.';
  end if;
  if application.user_id is null then raise exception 'This application has no linked user account.'; end if;

  update public.staff_join_requests
  set status = p_status, reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_application_id returning * into application;

  if p_status = 'approved' then
    insert into public.store_staff(store_id, staff_code, name, phone, email, auth_user_id)
    values (
      application.store_id,
      'ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      coalesce(nullif(application.applicant_name, ''), application.email),
      application.phone, application.email, application.user_id
    )
    on conflict (store_id, auth_user_id) do update
    set name = excluded.name, phone = excluded.phone, email = excluded.email,
        active = true, deactivated_at = null, updated_at = now();

    select * into existing_member from public.store_members
    where store_id = application.store_id and user_id = application.user_id
    limit 1 for update;
    if found then
      update public.store_members set role = 'staff', status = 'active'
      where id = existing_member.id;
    else
      insert into public.store_members(id, store_id, user_id, role, status)
      values (gen_random_uuid(), application.store_id, application.user_id, 'staff', 'active');
    end if;

    insert into public.store_member_permissions(store_id, user_id, permission, source)
    select application.store_id, application.user_id, permission_name, 'legacy_staff_setting'
    from (values
      ('inventory.read'), ('sales.read'), ('attendance.read'),
      ('attendance.write'), ('customers.read'), ('customers.write'),
      ('inquiries.read'), ('inquiries.write'), ('visual_checks.read'),
      ('visual_checks.write'), ('eod.write'), ('proofs.write')
    ) permissions(permission_name)
    on conflict do nothing;
    if coalesce((select (staff_permissions ->> 'can_add_inventory')::boolean
      from public.store_preferences where store_id = application.store_id), true) then
      insert into public.store_member_permissions(store_id, user_id, permission, source)
      values (application.store_id, application.user_id, 'inventory.write', 'legacy_staff_setting')
      on conflict do nothing;
    end if;
    if coalesce((select (staff_permissions ->> 'can_record_sales')::boolean
      from public.store_preferences where store_id = application.store_id), true) then
      insert into public.store_member_permissions(store_id, user_id, permission, source)
      values (application.store_id, application.user_id, 'sales.write', 'legacy_staff_setting')
      on conflict do nothing;
    end if;
    if coalesce((select (staff_permissions ->> 'can_view_reports')::boolean
      from public.store_preferences where store_id = application.store_id), false) then
      insert into public.store_member_permissions(store_id, user_id, permission, source)
      values (application.store_id, application.user_id, 'reports.read', 'legacy_staff_setting')
      on conflict do nothing;
    end if;
  elsif application.user_id is not null then
    update public.store_staff set active = false, deactivated_at = now(), updated_at = now()
    where store_id = application.store_id and auth_user_id = application.user_id;
    delete from public.store_members
    where store_id = application.store_id and user_id = application.user_id and role <> 'owner';
  end if;
  return next application;
end;
$$;
revoke all on function public.review_staff_application(uuid, text) from public;
grant execute on function public.review_staff_application(uuid, text) to authenticated;

create or replace function public.save_owner_settings(p_store_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  store_values jsonb := p_settings -> 'store';
  owner_values jsonb := p_settings -> 'owner';
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only the store owner can update settings.';
  end if;
  if coalesce(jsonb_typeof(p_settings -> 'weekly_hours'), '') <> 'array'
     or jsonb_array_length(p_settings -> 'weekly_hours') <> 7 then
    raise exception 'Settings must include hours for all seven days.';
  end if;
  if nullif(trim(store_values ->> 'name'), '') is null then raise exception 'Store name is required.'; end if;

  update public.stores
  set business_name = trim(store_values ->> 'name'),
      shop_name = trim(store_values ->> 'name'),
      phone = nullif(trim(store_values ->> 'phone'), ''),
      location = coalesce(store_values ->> 'address', ''),
      description = coalesce(store_values ->> 'description', ''),
      currency_code = upper(coalesce(store_values ->> 'currency_code', 'NGN')),
      owner_phone = nullif(trim(owner_values ->> 'phone'), '')
  where id = p_store_id;
  update public.profiles
  set full_name = coalesce(nullif(trim(owner_values ->> 'name'), ''), full_name)
  where id = auth.uid();

  insert into public.store_preferences(store_id, staff_permissions, notification_preferences, updated_at)
  values (
    p_store_id,
    coalesce(p_settings -> 'staff_permissions', '{"can_add_inventory":true,"can_record_sales":true,"can_view_reports":false}'::jsonb),
    coalesce(p_settings -> 'notification_preferences', '{"low_stock":true,"new_staff":true,"daily_summary":false}'::jsonb),
    now()
  )
  on conflict (store_id) do update set
    staff_permissions = excluded.staff_permissions,
    notification_preferences = excluded.notification_preferences,
    updated_at = now();

  insert into public.store_hours(store_id, day_of_week, open_time, close_time, is_closed, updated_at)
  select p_store_id, hours.day_of_week, hours.open_time, hours.close_time, hours.is_closed, now()
  from jsonb_to_recordset(p_settings -> 'weekly_hours')
    as hours(day_of_week smallint, open_time time, close_time time, is_closed boolean)
  on conflict (store_id, day_of_week) do update set
    open_time = excluded.open_time, close_time = excluded.close_time,
    is_closed = excluded.is_closed, updated_at = now();

  delete from public.store_member_permissions permission
  using public.store_members member
  where permission.store_id = p_store_id
    and permission.store_id = member.store_id
    and permission.user_id = member.user_id
    and member.role = 'staff'
    and permission.permission in ('inventory.write','sales.write','reports.read');

  insert into public.store_member_permissions(store_id, user_id, permission, source)
  select p_store_id, member.user_id, permission_name, 'legacy_staff_setting'
  from public.store_members member
  cross join lateral (
    select 'inventory.write'::text as permission_name
    where coalesce((p_settings -> 'staff_permissions' ->> 'can_add_inventory')::boolean, true)
    union all
    select 'sales.write'::text
    where coalesce((p_settings -> 'staff_permissions' ->> 'can_record_sales')::boolean, true)
    union all
    select 'reports.read'::text
    where coalesce((p_settings -> 'staff_permissions' ->> 'can_view_reports')::boolean, false)
  ) configured
  where member.store_id = p_store_id
    and member.role = 'staff'
    and coalesce(member.status::text, 'active') in ('active','approved')
  on conflict do nothing;
end;
$$;
revoke all on function public.save_owner_settings(uuid, jsonb) from public;
grant execute on function public.save_owner_settings(uuid, jsonb) to authenticated;

create or replace function public.record_staff_sale(
  p_store_id uuid,
  p_staff_id uuid,
  p_sale_id uuid,
  p_payment text,
  p_inventory_id uuid,
  p_new_inventory jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.inventory%rowtype;
  v_staff_name text;
  v_item_name text;
  v_inventory_id uuid;
  v_price numeric;
  v_stock integer;
begin
  if not public.is_store_staff_self(p_store_id, p_staff_id) then
    raise exception 'Staff account does not belong to this store.' using errcode = '42501';
  end if;
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sales recording is not enabled for this staff account.' using errcode = '42501';
  end if;
  if p_payment not in ('Cash','Transfer','POS','Debt') then raise exception 'Unsupported sale payment method.'; end if;

  select name into v_staff_name from public.store_staff
  where id = p_staff_id and store_id = p_store_id;

  if p_new_inventory is not null then
    if p_inventory_id is not null then raise exception 'Choose an existing item or create a new item, not both.'; end if;
    if not public.has_store_permission(p_store_id, 'inventory.write') then
      raise exception 'Adding inventory is not enabled for this staff account.' using errcode = '42501';
    end if;
    v_inventory_id := nullif(p_new_inventory ->> 'id', '')::uuid;
    v_item_name := nullif(btrim(p_new_inventory ->> 'name'), '');
    v_stock := coalesce(nullif(p_new_inventory ->> 'quantity', '')::integer, 0);
    v_price := coalesce(nullif(p_new_inventory ->> 'price', '')::numeric, 0);
    if v_inventory_id is null or v_item_name is null then raise exception 'New item name and ID are required.'; end if;
    if v_stock < 1 then raise exception 'New item stock must be at least one.'; end if;
    if v_price < 0 then raise exception 'Item price cannot be negative.'; end if;
    insert into public.inventory(id, store_id, product_name, category, sku, quantity, selling_price, purchase_price, image_url, data)
    values (
      v_inventory_id, p_store_id, v_item_name, nullif(p_new_inventory ->> 'category', ''),
      nullif(p_new_inventory ->> 'sku', ''), v_stock - 1, v_price,
      nullif(p_new_inventory ->> 'costPrice', '')::numeric,
      coalesce(p_new_inventory ->> 'image', p_new_inventory ->> 'image_url'),
      p_new_inventory || jsonb_build_object('quantity', v_stock - 1)
    );
    v_stock := v_stock - 1;
  else
    if p_inventory_id is null then raise exception 'An inventory item is required.'; end if;
    select * into v_item from public.inventory
    where id = p_inventory_id and store_id = p_store_id for update;
    if not found then raise exception 'Inventory item was not found in this store.'; end if;
    if v_item.quantity < 1 then raise exception 'OUT_OF_STOCK'; end if;
    if v_item.selling_price < 0 then raise exception 'Inventory item price cannot be negative.'; end if;
    v_item_name := v_item.product_name;
    v_price := v_item.selling_price;
    v_stock := v_item.quantity - 1;
    update public.inventory set quantity = v_stock where id = p_inventory_id and store_id = p_store_id;
    v_inventory_id := p_inventory_id;
  end if;

  insert into public.sales(id, store_id, inventory_id, product_name, quantity, unit_price, total_amount, sold_by, sale_date, payment_method, data)
  values (
    p_sale_id, p_store_id, v_inventory_id, v_item_name, 1, v_price, v_price,
    auth.uid(), current_date, p_payment,
    jsonb_build_object(
      'id', p_sale_id, 'date', current_date::text, 'item', v_item_name,
      'inventory_id', v_inventory_id, 'quantity', 1, 'amount', v_price,
      'payment', p_payment, 'staff', v_staff_name, 'staff_id', p_staff_id
    )
  );
  return jsonb_build_object('item_name', v_item_name, 'sale_amount', v_price, 'stock_left', v_stock);
end;
$$;
revoke all on function public.record_staff_sale(uuid, uuid, uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.record_staff_sale(uuid, uuid, uuid, text, uuid, jsonb) to authenticated;

create or replace function public.record_business_sale(
  p_store_id uuid,
  p_sale_id uuid,
  p_payment text,
  p_inventory_id text,
  p_quantity integer,
  p_unit_price numeric,
  p_new_inventory jsonb,
  p_customer_name text,
  p_customer_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.inventory%rowtype;
  v_inventory_id uuid;
  v_inventory_data_id text;
  v_item_name text;
  v_staff_id uuid;
  v_staff_name text;
  v_unit_price numeric;
  v_total numeric;
  v_stock integer;
begin
  if auth.uid() is null or not public.is_store_member(p_store_id) then
    raise exception 'An active store membership is required.' using errcode = '42501';
  end if;
  if p_sale_id is null then raise exception 'A sale ID is required.'; end if;
  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sales recording is not enabled for this account.' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'Sale quantity must be at least one.'; end if;
  if p_payment is null or p_payment not in ('Cash','Transfer','POS','Debt') then
    raise exception 'Unsupported sale payment method.';
  end if;

  select id, name into v_staff_id, v_staff_name
  from public.store_staff
  where store_id = p_store_id and auth_user_id = auth.uid()
    and coalesce(active, true)
  limit 1;
  if v_staff_name is null then
    select full_name into v_staff_name from public.profiles where id = auth.uid();
    v_staff_name := coalesce(v_staff_name, auth.jwt() ->> 'email', 'Store member');
  end if;

  if p_new_inventory is not null then
    if p_inventory_id is not null then raise exception 'Choose an existing item or create a new item, not both.'; end if;
    if not public.has_store_permission(p_store_id, 'inventory.write') then
      raise exception 'Adding inventory is not enabled for this account.' using errcode = '42501';
    end if;
    v_inventory_id := nullif(p_new_inventory ->> 'id', '')::uuid;
    v_item_name := nullif(btrim(p_new_inventory ->> 'name'), '');
    v_stock := coalesce(nullif(p_new_inventory ->> 'quantity', '')::integer, 0);
    v_unit_price := coalesce(p_unit_price, nullif(p_new_inventory ->> 'price', '')::numeric);
    if v_inventory_id is null or v_item_name is null then raise exception 'New item name and ID are required.'; end if;
    if v_stock < p_quantity then raise exception 'New item stock is lower than the sale quantity.'; end if;
    if v_unit_price is null or v_unit_price < 0 or v_unit_price::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Enter a valid item price.';
    end if;
    v_stock := v_stock - p_quantity;
    insert into public.inventory(id, store_id, product_name, category, sku, quantity, selling_price, purchase_price, image_url, data)
    values (
      v_inventory_id, p_store_id, v_item_name, nullif(p_new_inventory ->> 'category', ''),
      nullif(p_new_inventory ->> 'sku', ''), v_stock, v_unit_price,
      nullif(p_new_inventory ->> 'costPrice', '')::numeric,
      coalesce(p_new_inventory ->> 'image', p_new_inventory ->> 'image_url'),
      p_new_inventory || jsonb_build_object('id', v_inventory_id::text, 'quantity', v_stock)
    );
    v_inventory_data_id := coalesce(p_new_inventory ->> 'id', v_inventory_id::text);
  else
    if p_inventory_id is null then raise exception 'An inventory item is required.'; end if;
    select * into v_item
    from public.inventory
    where store_id = p_store_id
      and (id::text = p_inventory_id or data ->> 'id' = p_inventory_id)
    order by (id::text = p_inventory_id) desc
    limit 1
    for update;
    if not found then raise exception 'Inventory item was not found in this store.'; end if;
    if v_item.quantity < p_quantity then raise exception 'OUT_OF_STOCK'; end if;
    v_item_name := v_item.product_name;
    v_unit_price := coalesce(p_unit_price, v_item.selling_price);
    if v_unit_price is null or v_unit_price < 0 or v_unit_price::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Inventory item price is invalid.';
    end if;
    v_stock := v_item.quantity - p_quantity;
    v_inventory_id := v_item.id;
    v_inventory_data_id := coalesce(nullif(v_item.data ->> 'id', ''), v_item.id::text);
    update public.inventory set quantity = v_stock where id = v_item.id and store_id = p_store_id;
  end if;

  v_total := v_unit_price * p_quantity;
  insert into public.sales(id, store_id, inventory_id, product_name, quantity, unit_price, total_amount, sold_by, sale_date, payment_method, data)
  values (
    p_sale_id, p_store_id, v_inventory_id, v_item_name, p_quantity, v_unit_price, v_total,
    auth.uid(), current_date, p_payment,
    jsonb_build_object(
      'id', p_sale_id, 'date', current_date::text, 'item', v_item_name,
      'inventory_id', v_inventory_data_id, 'quantity', p_quantity, 'amount', v_total,
      'payment', p_payment, 'staff', v_staff_name, 'staff_id', v_staff_id,
      'customer', nullif(btrim(p_customer_name), ''),
      'phone', nullif(btrim(p_customer_phone), '')
    )
  );
  return jsonb_build_object(
    'item_name', v_item_name,
    'sale_amount', v_total,
    'unit_price', v_unit_price,
    'stock_left', v_stock,
    'inventory_id', v_inventory_data_id
  );
end;
$$;
revoke all on function public.record_business_sale(uuid, uuid, text, text, integer, numeric, jsonb, text, text) from public, anon;
grant execute on function public.record_business_sale(uuid, uuid, text, text, integer, numeric, jsonb, text, text) to authenticated;

create or replace function public.capture_inventory_history()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.inventory_history(store_id, inventory_id, change_type, changed_by, next_data)
    values (new.store_id, new.id, 'insert', auth.uid(), new.data);
    return new;
  elsif tg_op = 'UPDATE' then
    if old.store_id is distinct from new.store_id or old.data is distinct from new.data then
      insert into public.inventory_history(store_id, inventory_id, change_type, changed_by, previous_data, next_data)
      values (new.store_id, new.id, 'update', auth.uid(), old.data, new.data);
    end if;
    return new;
  end if;
  insert into public.inventory_history(store_id, inventory_id, change_type, changed_by, previous_data)
  values (old.store_id, old.id, 'delete', auth.uid(), old.data);
  return old;
end;
$$;
revoke all on function public.capture_inventory_history() from public, anon, authenticated;
drop trigger if exists inventory_history_capture on public.inventory;
create trigger inventory_history_capture after insert or update or delete on public.inventory
for each row execute function public.capture_inventory_history();

-- Add the new join-request table to realtime if the project's publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public'
         and tablename = 'staff_join_requests'
     ) then
    alter publication supabase_realtime add table public.staff_join_requests;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
