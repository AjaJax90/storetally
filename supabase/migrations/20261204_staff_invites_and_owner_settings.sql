alter table public.stores
  add column if not exists store_phone text,
  add column if not exists description text not null default '',
  add column if not exists currency_code text not null default 'NGN';

create table if not exists public.store_invitation_codes (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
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
where business_join_code is not null
on conflict (code) do nothing;
grant select on public.store_invitation_codes to authenticated;
alter table public.store_invitation_codes enable row level security;
drop policy if exists store_invitation_codes_owner_read on public.store_invitation_codes;
create policy store_invitation_codes_owner_read
  on public.store_invitation_codes for select
  using (public.is_store_owner(store_id));

create or replace function public.rotate_store_invitation_code(p_store_id text, p_code text)
returns table(code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expiry timestamptz := now() + interval '7 days';
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only the store owner can generate an invitation code.';
  end if;
  if p_code !~ '^[A-F0-9]{10}$' then
    raise exception 'Invitation code format is invalid.';
  end if;

  update public.store_invitation_codes
  set revoked_at = now()
  where store_id = p_store_id and revoked_at is null;

  insert into public.store_invitation_codes(store_id, code, expires_at)
  values (p_store_id, p_code, expiry);

  return query select p_code, expiry;
end;
$$;
revoke all on function public.rotate_store_invitation_code(text, text) from public;
grant execute on function public.rotate_store_invitation_code(text, text) to authenticated;

create or replace function public.lookup_store_by_invitation_code(p_code text)
returns table(code_status text, store_id text, store_name text, store_location text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    case when invitation.revoked_at is not null or invitation.expires_at <= now()
      then 'expired' else 'valid' end,
    store.id,
    store.name,
    store.location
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
returns setof public.staff_applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.store_invitation_codes%rowtype;
  existing public.staff_applications%rowtype;
  submitted public.staff_applications%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in to submit a staff application.';
  end if;
  select * into invitation
  from public.store_invitation_codes
  where code = upper(trim(p_code))
  limit 1;
  if not found then
    raise exception 'This code is not valid. Check the code and try again.';
  end if;
  if invitation.revoked_at is not null or invitation.expires_at <= now() then
    raise exception 'This code is expired. Ask the owner for a new code.';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 or nullif(trim(p_email), '') is null then
    raise exception 'Enter your name and email address.';
  end if;
  if lower(trim(p_email)) <> lower(trim(coalesce(auth.jwt() ->> 'email', ''))) then
    raise exception 'The application email must match your confirmed account email.';
  end if;

  select * into existing
  from public.staff_applications
  where store_id = invitation.store_id
    and auth_user_id = auth.uid()
    and status in ('pending', 'approved')
  order by created_at desc
  limit 1;
  if found then
    return next existing;
    return;
  end if;

  insert into public.staff_applications(store_id, auth_user_id, name, email, phone, status)
  values (invitation.store_id, auth.uid(), trim(p_name), trim(p_email), nullif(trim(p_phone), ''), 'pending')
  on conflict (store_id, lower(email)) where status = 'pending'
  do update set auth_user_id = excluded.auth_user_id, name = excluded.name,
                phone = excluded.phone, updated_at = now()
  returning * into submitted;

  return next submitted;
end;
$$;
revoke all on function public.submit_staff_application(text, text, text, text) from public;
grant execute on function public.submit_staff_application(text, text, text, text) to authenticated;

create table if not exists public.store_preferences (
  store_id text primary key references public.stores(id) on delete cascade,
  staff_permissions jsonb not null default '{"can_add_inventory":true,"can_record_sales":true,"can_view_reports":false}'::jsonb,
  notification_preferences jsonb not null default '{"low_stock":true,"new_staff":true,"daily_summary":false}'::jsonb,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.store_preferences to authenticated;
alter table public.store_preferences enable row level security;
drop policy if exists store_preferences_owner_all on public.store_preferences;
create policy store_preferences_owner_all
  on public.store_preferences for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));
drop policy if exists store_preferences_member_read on public.store_preferences;
create policy store_preferences_member_read
  on public.store_preferences for select
  using (public.is_store_member(store_id));

create or replace function public.save_owner_settings(p_store_id text, p_settings jsonb)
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
  if coalesce(jsonb_typeof(p_settings -> 'weekly_hours'), '') <> 'array' then
    raise exception 'Settings must include hours for all seven days.';
  end if;
  if jsonb_array_length(p_settings -> 'weekly_hours') <> 7 then
    raise exception 'Settings must include hours for all seven days.';
  end if;
  if nullif(trim(store_values ->> 'name'), '') is null then
    raise exception 'Store name is required.';
  end if;

  update public.stores
  set name = nullif(trim(store_values ->> 'name'), ''),
      store_phone = nullif(trim(store_values ->> 'phone'), ''),
      location = coalesce(store_values ->> 'address', ''),
      description = coalesce(store_values ->> 'description', ''),
      currency_code = upper(coalesce(store_values ->> 'currency_code', 'NGN')),
      owner_phone = nullif(trim(owner_values ->> 'phone'), ''),
      updated_at = now()
  where id = p_store_id;

  update public.profiles
  set name = coalesce(nullif(trim(owner_values ->> 'name'), ''), ''),
      phone = nullif(trim(owner_values ->> 'phone'), ''),
      updated_at = now()
  where id = auth.uid();

  insert into public.store_preferences(store_id, staff_permissions, notification_preferences, updated_at)
  values (
    p_store_id,
    coalesce(p_settings -> 'staff_permissions', '{"can_add_inventory":true,"can_record_sales":true,"can_view_reports":false}'::jsonb),
    coalesce(p_settings -> 'notification_preferences', '{"low_stock":true,"new_staff":true,"daily_summary":false}'::jsonb),
    now()
  )
  on conflict (store_id) do update
  set staff_permissions = excluded.staff_permissions,
      notification_preferences = excluded.notification_preferences,
      updated_at = now();

  insert into public.store_hours(store_id, day_of_week, open_time, close_time, is_closed, updated_at)
  select p_store_id, hours.day_of_week, hours.open_time, hours.close_time, hours.is_closed, now()
  from jsonb_to_recordset(p_settings -> 'weekly_hours')
    as hours(day_of_week smallint, open_time time, close_time time, is_closed boolean)
  on conflict (store_id, day_of_week) do update
  set open_time = excluded.open_time,
      close_time = excluded.close_time,
      is_closed = excluded.is_closed,
      updated_at = now();
end;
$$;
revoke all on function public.save_owner_settings(text, jsonb) from public;
grant execute on function public.save_owner_settings(text, jsonb) to authenticated;

create or replace function public.review_staff_application(p_application_id uuid, p_status text)
returns setof public.staff_applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application public.staff_applications%rowtype;
begin
  if auth.uid() is null or p_status not in ('approved', 'rejected') then
    raise exception 'Invalid staff application review.';
  end if;

  select * into application
  from public.staff_applications
  where id = p_application_id
  for update;
  if not found or not public.is_store_owner(application.store_id) then
    raise exception 'Staff application not found or not accessible.';
  end if;

  update public.staff_applications
  set status = p_status, reviewed_at = now(), reviewed_by = auth.uid(), updated_at = now()
  where id = p_application_id;

  if p_status = 'approved' and application.auth_user_id is not null then
    insert into public.store_staff(store_id, staff_code, name, phone, email, auth_user_id, active)
    values (
      application.store_id,
      'ST-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
      application.name,
      application.phone,
      application.email,
      application.auth_user_id,
      true
    )
    on conflict (store_id, auth_user_id) do update
    set name = excluded.name, phone = excluded.phone, email = excluded.email,
        active = true, deactivated_at = null, updated_at = now();

    insert into public.store_members(store_id, user_id, role)
    values (application.store_id, application.auth_user_id, 'staff')
    on conflict (store_id, user_id) do update set role = 'staff';
  elsif p_status = 'rejected' and application.auth_user_id is not null then
    update public.store_staff
    set active = false, deactivated_at = now(), updated_at = now()
    where store_id = application.store_id and auth_user_id = application.auth_user_id;
    delete from public.store_members
    where store_id = application.store_id and user_id = application.auth_user_id;
  end if;

  return query select * from public.staff_applications where id = p_application_id;
end;
$$;
revoke all on function public.review_staff_application(uuid, text) from public;
grant execute on function public.review_staff_application(uuid, text) to authenticated;

drop policy if exists inventory_member_insert on public.inventory;
create policy inventory_member_insert on public.inventory for insert
with check (
  public.is_store_owner(store_id)
  or (
    public.is_store_member(store_id)
    and exists (
      select 1 from public.store_members member
      where member.store_id = inventory.store_id
        and member.user_id = auth.uid()
        and member.role = 'staff'
    )
    and coalesce((
      select (preferences.staff_permissions ->> 'can_add_inventory')::boolean
      from public.store_preferences preferences
      where preferences.store_id = inventory.store_id
    ), true)
  )
);

drop policy if exists sales_member_insert on public.sales;
create policy sales_member_insert on public.sales for insert
with check (
  public.is_store_owner(store_id)
  or (
    public.is_store_member(store_id)
    and exists (
      select 1 from public.store_members member
      where member.store_id = sales.store_id
        and member.user_id = auth.uid()
        and member.role = 'staff'
    )
    and coalesce((
      select (preferences.staff_permissions ->> 'can_record_sales')::boolean
      from public.store_preferences preferences
      where preferences.store_id = sales.store_id
    ), true)
  )
);

drop policy if exists sales_member_update on public.sales;
create policy sales_member_update on public.sales for update
using (
  public.is_store_owner(store_id)
  or (
    public.is_store_member(store_id)
    and exists (
      select 1 from public.store_members member
      where member.store_id = sales.store_id
        and member.user_id = auth.uid()
        and member.role = 'staff'
    )
    and coalesce((
      select (preferences.staff_permissions ->> 'can_record_sales')::boolean
      from public.store_preferences preferences
      where preferences.store_id = sales.store_id
    ), true)
  )
)
with check (
  public.is_store_owner(store_id)
  or (
    public.is_store_member(store_id)
    and exists (
      select 1 from public.store_members member
      where member.store_id = sales.store_id
        and member.user_id = auth.uid()
        and member.role = 'staff'
    )
    and coalesce((
      select (preferences.staff_permissions ->> 'can_record_sales')::boolean
      from public.store_preferences preferences
      where preferences.store_id = sales.store_id
    ), true)
  )
);
drop policy if exists sales_member_delete on public.sales;
create policy sales_member_delete on public.sales for delete
using (public.is_store_owner(store_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'staff_applications'
     ) then
    alter publication supabase_realtime add table public.staff_applications;
  end if;
end;
$$;
