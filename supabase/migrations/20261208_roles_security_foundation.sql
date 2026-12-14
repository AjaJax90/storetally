begin;

do $$
declare
  constraint_row record;
  has_staff_role boolean;
  has_mismatched_staff boolean;
  has_cross_store_staff_data boolean;
begin
  if exists (
    select 1
    from public.store_members
    where role is null
       or role not in ('owner', 'manager', 'staff')
  ) then
    raise exception 'Unexpected store_members.role value. Resolve the preflight report before applying this migration.';
  end if;

  if exists (
    select 1
    from public.stores
    left join public.store_members member
      on member.store_id = stores.id
     and member.user_id = stores.owner_user_id
    where member.user_id is null
       or member.role <> 'owner'
  ) or exists (
    select 1
    from public.store_members member
    join public.stores on stores.id = member.store_id
    where member.role = 'owner'
      and member.user_id <> stores.owner_user_id
  ) then
    raise exception 'Store owner IDs and owner memberships disagree. Resolve the preflight report before applying this migration.';
  end if;

  select exists (
    select 1
    from public.attendance_records record
    where not exists (
      select 1 from public.store_staff staff
      where staff.id = record.staff_id
        and staff.store_id = record.store_id
    )
    union all
    select 1
    from public.staff_status_logs record
    where not exists (
      select 1 from public.store_staff staff
      where staff.id = record.staff_id
        and staff.store_id = record.store_id
    )
    union all
    select 1
    from public.visual_checks record
    where not exists (
      select 1 from public.store_staff staff
      where staff.id = record.staff_id
        and staff.store_id = record.store_id
    )
    union all
    select 1
    from public.eod_reconciliations record
    where record.staff_id is not null
      and not exists (
        select 1 from public.store_staff staff
        where staff.id = record.staff_id
          and staff.store_id = record.store_id
      )
  ) into has_cross_store_staff_data;

  if has_cross_store_staff_data then
    raise exception 'Attendance or staff records reference an employee from another business. Resolve the preflight report before applying this migration.';
  end if;

  for constraint_row in
    select conname, pg_get_constraintdef(oid) as definition
    from pg_constraint
    where conrelid = 'public.store_members'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    if constraint_row.conname <> 'store_members_role_check'
       or constraint_row.definition not ilike '%owner%'
       or constraint_row.definition not ilike '%staff%' then
      raise exception 'Unexpected role constraint %: %', constraint_row.conname, constraint_row.definition;
    end if;
    execute format('alter table public.store_members drop constraint %I', constraint_row.conname);
  end loop;

  alter table public.store_members
    alter column role set not null;

  alter table public.store_members
    add constraint store_members_role_check
    check (role in ('owner', 'manager', 'staff'));

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'store_staff'
      and column_name = 'role'
  ) into has_staff_role;

  if has_staff_role then
    execute $query$
      select exists (
        select 1
        from public.store_staff staff
        left join public.store_members member
          on member.store_id = staff.store_id
         and member.user_id = staff.auth_user_id
        where (
          staff.auth_user_id is not null
          and (
            member.user_id is null
            or staff.role is distinct from member.role
          )
        ) or (
          staff.auth_user_id is null
          and staff.role is distinct from 'staff'
        )
      )
    $query$ into has_mismatched_staff;

    if has_mismatched_staff then
      raise exception 'Staff roles disagree with store_members or lack a membership. Resolve the preflight report before applying this migration.';
    end if;

    alter table public.store_staff drop column role;
  end if;

  if exists (
    select 1
    from public.store_members member
    where member.role in ('manager', 'staff')
      and not exists (
        select 1
        from public.store_staff staff
        where staff.store_id = member.store_id
          and staff.auth_user_id = member.user_id
          and staff.active
      )
  ) then
    raise exception 'A manager or staff membership has no active employee profile. Resolve the preflight report before applying this migration.';
  end if;
end;
$$;

create table if not exists public.store_member_permissions (
  store_id text not null,
  user_id uuid not null,
  permission text not null check (permission in (
    'inventory.read', 'inventory.write', 'inventory.delete',
    'sales.read', 'sales.write', 'sales.delete',
    'attendance.read', 'attendance.write', 'attendance.manage',
    'customers.read', 'customers.write',
    'inquiries.read', 'inquiries.write',
    'visual_checks.read', 'visual_checks.write',
    'eod.read', 'eod.write',
    'store_hours.read', 'reports.read',
    'proofs.read', 'proofs.write'
  )),
  source text not null default 'owner_assignment'
    check (source in ('owner_assignment', 'legacy_staff_setting')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (store_id, user_id, permission),
  foreign key (store_id, user_id)
    references public.store_members(store_id, user_id) on delete cascade
);

create index if not exists store_member_permissions_user_idx
  on public.store_member_permissions(user_id, store_id);

grant select on public.store_member_permissions to authenticated;
revoke insert, update, delete on public.store_member_permissions from authenticated;
alter table public.store_member_permissions enable row level security;

create or replace function public.is_store_member(target_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.store_members member
    where member.store_id = target_store_id
      and member.user_id = auth.uid()
      and (
        member.role = 'owner'
        or exists (
          select 1
          from public.store_staff staff
          where staff.store_id = member.store_id
            and staff.auth_user_id = member.user_id
            and staff.active
        )
      )
  );
$$;

create or replace function public.is_store_owner(target_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.store_members member
    where member.store_id = target_store_id
      and member.user_id = auth.uid()
      and member.role = 'owner'
  );
$$;

create or replace function public.has_store_permission(
  target_store_id text,
  target_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.store_members member
    where member.store_id = target_store_id
      and member.user_id = auth.uid()
      and (
        member.role = 'owner'
        or exists (
          select 1
          from public.store_member_permissions permission
          where permission.store_id = member.store_id
            and permission.user_id = member.user_id
            and permission.permission = target_permission
        )
        and exists (
          select 1
          from public.store_staff staff
          where staff.store_id = member.store_id
            and staff.auth_user_id = member.user_id
            and staff.active
        )
      )
  );
$$;

create or replace function public.has_store_manager_permission(
  target_store_id text,
  target_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.store_members member
    join public.store_member_permissions permission
      on permission.store_id = member.store_id
     and permission.user_id = member.user_id
    join public.store_staff staff
      on staff.store_id = member.store_id
     and staff.auth_user_id = member.user_id
     and staff.active
    where member.store_id = target_store_id
      and member.user_id = auth.uid()
      and member.role = 'manager'
      and permission.permission = target_permission
  );
$$;

create or replace function public.is_store_staff_self(
  target_store_id text,
  target_staff_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.store_staff staff
    join public.store_members member
      on member.store_id = staff.store_id
     and member.user_id = staff.auth_user_id
    where staff.id = target_staff_id
      and staff.store_id = target_store_id
      and staff.auth_user_id = auth.uid()
      and staff.active
      and member.role = 'staff'
  );
$$;

revoke all on function public.is_store_member(text) from public;
revoke all on function public.is_store_owner(text) from public;
revoke all on function public.has_store_permission(text, text) from public;
revoke all on function public.has_store_manager_permission(text, text) from public;
revoke all on function public.is_store_staff_self(text, uuid) from public;
grant execute on function public.is_store_member(text) to authenticated;
grant execute on function public.is_store_owner(text) to authenticated;
grant execute on function public.has_store_permission(text, text) to authenticated;
grant execute on function public.has_store_manager_permission(text, text) to authenticated;
grant execute on function public.is_store_staff_self(text, uuid) to authenticated;

alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.inventory enable row level security;
alter table public.sales enable row level security;
alter table public.attendance enable row level security;
alter table public.customers enable row level security;
alter table public.inquiries enable row level security;
alter table public.store_staff enable row level security;
alter table public.attendance_records enable row level security;
alter table public.staff_status_logs enable row level security;
alter table public.visual_checks enable row level security;
alter table public.eod_reconciliations enable row level security;
alter table public.store_hours enable row level security;
alter table public.store_attendance_settings enable row level security;
alter table public.daily_business_reports enable row level security;
alter table public.store_preferences enable row level security;
alter table public.staff_applications enable row level security;
alter table public.store_invitation_codes enable row level security;
alter table public.in_app_notifications enable row level security;

create or replace function public.grant_store_permission(
  p_store_id text,
  p_user_id uuid,
  p_permission text,
  p_granted boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  member_role text;
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only this business owner can change member permissions.';
  end if;

  select role into member_role
  from public.store_members
  where store_id = p_store_id and user_id = p_user_id
  for update;

  if not found or member_role = 'owner' then
    raise exception 'The target must be an existing non-owner member of this business.';
  end if;

  if p_granted then
    insert into public.store_member_permissions(store_id, user_id, permission, source, granted_by)
    values (p_store_id, p_user_id, p_permission, 'owner_assignment', auth.uid())
    on conflict (store_id, user_id, permission) do update
      set source = 'owner_assignment',
          granted_by = auth.uid(),
          granted_at = now();
  else
    delete from public.store_member_permissions
    where store_id = p_store_id
      and user_id = p_user_id
      and permission = p_permission;
  end if;
end;
$$;

revoke all on function public.grant_store_permission(text, uuid, text, boolean) from public;
grant execute on function public.grant_store_permission(text, uuid, text, boolean) to authenticated;

create or replace function public.set_store_member_role(
  p_store_id text,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only this business owner can change member roles.';
  end if;
  if p_role not in ('manager', 'staff') then
    raise exception 'Only manager or staff can be assigned through this operation.';
  end if;
  if not exists (
    select 1 from public.store_members
    where store_id = p_store_id
      and user_id = p_user_id
      and role in ('manager', 'staff')
  ) then
    raise exception 'The target must already be a non-owner business member.';
  end if;
  if not exists (
    select 1 from public.store_staff
    where store_id = p_store_id
      and auth_user_id = p_user_id
  ) then
    raise exception 'The target must have an employee profile in this business.';
  end if;

  update public.store_members
  set role = p_role
  where store_id = p_store_id and user_id = p_user_id;
end;
$$;

revoke all on function public.set_store_member_role(text, uuid, text) from public;
grant execute on function public.set_store_member_role(text, uuid, text) to authenticated;

create or replace function public.remove_store_manager(
  p_store_id text,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_role text;
begin
  if auth.uid() is null or not public.is_store_owner(p_store_id) then
    raise exception 'Only this business owner can remove a manager.';
  end if;
  select role into target_role
  from public.store_members
  where store_id = p_store_id and user_id = p_user_id
  for update;
  if not found or target_role <> 'manager' then
    raise exception 'The target is not a manager in this business.';
  end if;

  update public.store_staff
  set active = false, deactivated_at = now(), updated_at = now()
  where store_id = p_store_id and auth_user_id = p_user_id;
  delete from public.store_members
  where store_id = p_store_id and user_id = p_user_id and role = 'manager';
end;
$$;

revoke all on function public.remove_store_manager(text, uuid) from public;
grant execute on function public.remove_store_manager(text, uuid) to authenticated;

create or replace function public.sync_staff_setting_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected_store_id text;
  settings jsonb;
begin
  affected_store_id := case when tg_op = 'DELETE' then old.store_id else new.store_id end;

  delete from public.store_member_permissions permission
  using public.store_members member
  where permission.store_id = member.store_id
    and permission.user_id = member.user_id
    and permission.source = 'legacy_staff_setting'
    and member.role = 'staff'
    and member.store_id = affected_store_id;

  if tg_op <> 'DELETE' then
    settings := new.staff_permissions;
    insert into public.store_member_permissions(store_id, user_id, permission, source)
    select new.store_id, member.user_id, grants.permission, 'legacy_staff_setting'
    from public.store_members member
    cross join lateral (values
      ('inventory.read', settings ->> 'can_add_inventory'),
      ('inventory.write', settings ->> 'can_add_inventory'),
      ('sales.read', settings ->> 'can_record_sales'),
      ('sales.write', settings ->> 'can_record_sales'),
      ('reports.read', settings ->> 'can_view_reports'),
      ('proofs.read', case
        when settings ->> 'can_add_inventory' = 'true'
          or settings ->> 'can_record_sales' = 'true'
          or settings ->> 'can_view_reports' = 'true'
        then 'true' else 'false' end)
    ) as grants(permission, enabled)
    where member.store_id = new.store_id
      and member.role = 'staff'
      and grants.enabled = 'true'
    on conflict (store_id, user_id, permission) do nothing;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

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
  if exists (
    select 1 from public.store_members
    where store_id = application.store_id
      and user_id = application.auth_user_id
      and role in ('owner', 'manager')
  ) then
    raise exception 'Existing owners and managers must be managed through owner-only role controls.';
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
    on conflict (store_id, user_id) do nothing;
  elsif p_status = 'rejected' and application.auth_user_id is not null then
    update public.store_staff
    set active = false, deactivated_at = now(), updated_at = now()
    where store_id = application.store_id and auth_user_id = application.auth_user_id;
    delete from public.store_members
    where store_id = application.store_id
      and user_id = application.auth_user_id
      and role = 'staff';
  end if;

  return query select * from public.staff_applications where id = p_application_id;
end;
$$;

revoke all on function public.review_staff_application(uuid, text) from public;
grant execute on function public.review_staff_application(uuid, text) to authenticated;

create or replace function public.sync_member_staff_setting_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings jsonb;
begin
  if tg_op = 'UPDATE' then
    delete from public.store_member_permissions
    where store_id = old.store_id
      and user_id = old.user_id
      and source = 'legacy_staff_setting';
  end if;

  if new.role = 'staff' then
    select staff_permissions into settings
    from public.store_preferences
    where store_id = new.store_id;

    if settings is not null then
      insert into public.store_member_permissions(store_id, user_id, permission, source)
      select new.store_id, new.user_id, grants.permission, 'legacy_staff_setting'
      from (values
        ('inventory.read', settings ->> 'can_add_inventory'),
        ('inventory.write', settings ->> 'can_add_inventory'),
        ('sales.read', settings ->> 'can_record_sales'),
        ('sales.write', settings ->> 'can_record_sales'),
        ('reports.read', settings ->> 'can_view_reports'),
        ('proofs.read', case
          when settings ->> 'can_add_inventory' = 'true'
            or settings ->> 'can_record_sales' = 'true'
            or settings ->> 'can_view_reports' = 'true'
          then 'true' else 'false' end)
      ) as grants(permission, enabled)
      where grants.enabled = 'true'
      on conflict (store_id, user_id, permission) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists store_preferences_sync_staff_permissions on public.store_preferences;
create trigger store_preferences_sync_staff_permissions
after insert or update or delete on public.store_preferences
for each row execute function public.sync_staff_setting_permissions();

drop trigger if exists store_members_sync_staff_permissions on public.store_members;
create trigger store_members_sync_staff_permissions
after insert or update on public.store_members
for each row execute function public.sync_member_staff_setting_permissions();

insert into public.store_member_permissions(store_id, user_id, permission, source)
select preferences.store_id, member.user_id, grants.permission, 'legacy_staff_setting'
from public.store_preferences preferences
join public.store_members member on member.store_id = preferences.store_id and member.role = 'staff'
cross join lateral (values
  ('inventory.read', preferences.staff_permissions ->> 'can_add_inventory'),
  ('inventory.write', preferences.staff_permissions ->> 'can_add_inventory'),
  ('sales.read', preferences.staff_permissions ->> 'can_record_sales'),
  ('sales.write', preferences.staff_permissions ->> 'can_record_sales'),
  ('reports.read', preferences.staff_permissions ->> 'can_view_reports'),
  ('proofs.read', case
    when preferences.staff_permissions ->> 'can_add_inventory' = 'true'
      or preferences.staff_permissions ->> 'can_record_sales' = 'true'
      or preferences.staff_permissions ->> 'can_view_reports' = 'true'
    then 'true' else 'false' end)
) as grants(permission, enabled)
where grants.enabled = 'true'
on conflict (store_id, user_id, permission) do nothing;

drop policy if exists store_member_permissions_self_read on public.store_member_permissions;
create policy store_member_permissions_self_read
  on public.store_member_permissions for select
  using (user_id = auth.uid() and public.is_store_member(store_id));
drop policy if exists store_member_permissions_owner_read on public.store_member_permissions;
create policy store_member_permissions_owner_read
  on public.store_member_permissions for select
  using (public.is_store_owner(store_id));

drop policy if exists stores_member_select on public.stores;
create policy stores_member_select on public.stores for select
  using (public.is_store_member(id));
drop policy if exists stores_owner_update on public.stores;
create policy stores_owner_update on public.stores for update
  using (public.is_store_owner(id))
  with check (public.is_store_owner(id));
revoke insert, update on public.stores from authenticated;
grant update (
  name, business_category, location, store_phone, logo_base64,
  owner_phone, description, currency_code, updated_at
)
  on public.stores to authenticated;

drop policy if exists members_self_or_owner_select on public.store_members;
create policy members_self_or_owner_select on public.store_members for select
  using (user_id = auth.uid() or public.is_store_owner(store_id));
drop policy if exists members_owner_insert on public.store_members;
create policy members_owner_insert on public.store_members for insert
  with check (
    (public.is_store_owner(store_id) and role in ('manager', 'staff'))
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
create policy members_owner_update on public.store_members for update
  using (public.is_store_owner(store_id) and user_id <> auth.uid())
  with check (public.is_store_owner(store_id) and user_id <> auth.uid() and role in ('manager', 'staff'));
revoke delete on public.store_members from authenticated;

do $$
declare
  table_name text;
  operation text;
  policy_permission text;
begin
  foreach table_name in array array['inventory', 'sales', 'customers', 'inquiries'] loop
    foreach operation in array array['select', 'insert', 'update', 'delete'] loop
      execute format(
        'drop policy if exists %I on public.%I',
        table_name || '_member_' || operation,
        table_name
      );
    end loop;

    policy_permission := table_name || '.read';
    execute format(
      'create policy %I on public.%I for select using (public.has_store_permission(store_id, %L))',
      table_name || '_member_select', table_name, policy_permission
    );
    policy_permission := table_name || '.write';
    execute format(
      'create policy %I on public.%I for insert with check (public.has_store_permission(store_id, %L))',
      table_name || '_member_insert', table_name, policy_permission
    );
    execute format(
      'create policy %I on public.%I for update using (public.has_store_permission(store_id, %L)) with check (public.has_store_permission(store_id, %L))',
      table_name || '_member_update', table_name, policy_permission, policy_permission
    );
    policy_permission := table_name || '.delete';
    execute format(
      'create policy %I on public.%I for delete using (public.has_store_permission(store_id, %L))',
      table_name || '_member_delete', table_name, policy_permission
    );
  end loop;
end;
$$;

drop policy if exists attendance_member_select on public.attendance;
create policy attendance_member_select on public.attendance for select
  using (
    public.is_store_owner(store_id)
    or (
      exists (
        select 1 from public.store_members member
        where member.store_id = attendance.store_id
          and member.user_id = auth.uid()
          and member.role = 'manager'
      )
      and public.has_store_permission(store_id, 'attendance.read')
    )
  );
drop policy if exists attendance_member_insert on public.attendance;
create policy attendance_member_insert on public.attendance for insert
  with check (
    public.is_store_owner(store_id)
    or (
      exists (
        select 1 from public.store_members member
        where member.store_id = attendance.store_id
          and member.user_id = auth.uid()
          and member.role = 'manager'
      )
      and public.has_store_permission(store_id, 'attendance.write')
    )
  );
drop policy if exists attendance_member_update on public.attendance;
create policy attendance_member_update on public.attendance for update
  using (
    public.is_store_owner(store_id)
    or (
      exists (
        select 1 from public.store_members member
        where member.store_id = attendance.store_id
          and member.user_id = auth.uid()
          and member.role = 'manager'
      )
      and public.has_store_permission(store_id, 'attendance.write')
    )
  )
  with check (
    public.is_store_owner(store_id)
    or (
      exists (
        select 1 from public.store_members member
        where member.store_id = attendance.store_id
          and member.user_id = auth.uid()
          and member.role = 'manager'
      )
      and public.has_store_permission(store_id, 'attendance.write')
    )
  );
drop policy if exists attendance_member_delete on public.attendance;
create policy attendance_member_delete on public.attendance for delete
  using (public.is_store_owner(store_id));

drop policy if exists store_staff_owner_all on public.store_staff;
create policy store_staff_owner_all on public.store_staff for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));
drop policy if exists store_staff_member_read on public.store_staff;
create policy store_staff_member_read on public.store_staff for select
  using (
    (public.is_store_member(store_id) and auth_user_id = auth.uid())
    or exists (
      select 1 from public.store_members member
      where member.store_id = store_staff.store_id
        and member.user_id = auth.uid()
        and member.role = 'manager'
        and public.is_store_member(store_staff.store_id)
    )
  );

drop policy if exists attendance_records_member_read on public.attendance_records;
create policy attendance_records_member_read on public.attendance_records for select
  using (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
    or public.is_store_staff_self(store_id, staff_id)
    or (
      public.has_store_manager_permission(attendance_records.store_id, 'attendance.read')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
  );
drop policy if exists attendance_records_member_write on public.attendance_records;
drop policy if exists attendance_records_owner_update on public.attendance_records;
create policy attendance_records_owner_update on public.attendance_records for update
  using (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
    or (
      public.is_store_staff_self(store_id, staff_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
          and staff.auth_user_id = auth.uid()
      )
    )
    or (
      public.has_store_manager_permission(attendance_records.store_id, 'attendance.write')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
  )
  with check (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
    or (
      public.is_store_staff_self(store_id, staff_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
          and staff.auth_user_id = auth.uid()
      )
    )
    or (
      public.has_store_manager_permission(attendance_records.store_id, 'attendance.write')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
  );
drop policy if exists attendance_records_owner_delete on public.attendance_records;
create policy attendance_records_owner_delete on public.attendance_records for delete
  using (
    public.is_store_owner(store_id)
    and exists (
      select 1 from public.store_staff staff
      where staff.id = attendance_records.staff_id
        and staff.store_id = attendance_records.store_id
    )
  );
drop policy if exists attendance_records_owner_insert on public.attendance_records;
create policy attendance_records_owner_insert on public.attendance_records for insert
  with check (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
    or (
      public.is_store_staff_self(store_id, staff_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
          and staff.auth_user_id = auth.uid()
      )
    )
    or (
      public.has_store_manager_permission(attendance_records.store_id, 'attendance.write')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = attendance_records.staff_id
          and staff.store_id = attendance_records.store_id
      )
    )
  );

drop policy if exists staff_status_member_all on public.staff_status_logs;
drop policy if exists staff_status_read_scoped on public.staff_status_logs;
create policy staff_status_read_scoped on public.staff_status_logs for select
  using (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = staff_status_logs.staff_id
          and staff.store_id = staff_status_logs.store_id
      )
    )
    or public.is_store_staff_self(store_id, staff_id)
    or (
      public.has_store_manager_permission(staff_status_logs.store_id, 'attendance.read')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = staff_status_logs.staff_id
          and staff.store_id = staff_status_logs.store_id
      )
    )
  );
drop policy if exists staff_status_insert_scoped on public.staff_status_logs;
create policy staff_status_insert_scoped on public.staff_status_logs for insert
  with check (
    (
      public.is_store_owner(store_id)
      and exists (
        select 1 from public.store_staff staff
        where staff.id = staff_status_logs.staff_id
          and staff.store_id = staff_status_logs.store_id
      )
    )
    or public.is_store_staff_self(store_id, staff_id)
    or (
      public.has_store_manager_permission(staff_status_logs.store_id, 'attendance.manage')
      and exists (
        select 1 from public.store_staff staff
        where staff.id = staff_status_logs.staff_id
          and staff.store_id = staff_status_logs.store_id
      )
    )
  );
drop policy if exists staff_status_update_scoped on public.staff_status_logs;
create policy staff_status_update_scoped on public.staff_status_logs for update
  using (
    (
      public.is_store_owner(store_id)
      or public.has_store_manager_permission(staff_status_logs.store_id, 'attendance.manage')
    )
    and exists (
      select 1 from public.store_staff staff
      where staff.id = staff_status_logs.staff_id
        and staff.store_id = staff_status_logs.store_id
    )
  )
  with check (
    (
      public.is_store_owner(store_id)
      or public.has_store_manager_permission(staff_status_logs.store_id, 'attendance.manage')
    )
    and exists (
      select 1 from public.store_staff staff
      where staff.id = staff_status_logs.staff_id
        and staff.store_id = staff_status_logs.store_id
    )
  );
drop policy if exists staff_status_delete_scoped on public.staff_status_logs;
create policy staff_status_delete_scoped on public.staff_status_logs for delete
  using (
    (
      public.is_store_owner(store_id)
      or public.has_store_manager_permission(staff_status_logs.store_id, 'attendance.manage')
    )
    and exists (
      select 1 from public.store_staff staff
      where staff.id = staff_status_logs.staff_id
        and staff.store_id = staff_status_logs.store_id
    )
  );

drop policy if exists visual_checks_member_all on public.visual_checks;
drop policy if exists visual_checks_read_scoped on public.visual_checks;
create policy visual_checks_read_scoped on public.visual_checks for select
  using (
    exists (
      select 1 from public.store_staff staff
      where staff.id = visual_checks.staff_id
        and staff.store_id = visual_checks.store_id
    )
    and (
      public.is_store_owner(store_id)
      or public.is_store_staff_self(store_id, staff_id)
      or public.has_store_permission(store_id, 'visual_checks.read')
    )
  );
drop policy if exists visual_checks_insert_scoped on public.visual_checks;
create policy visual_checks_insert_scoped on public.visual_checks for insert
  with check (
    exists (
      select 1 from public.store_staff staff
      where staff.id = visual_checks.staff_id
        and staff.store_id = visual_checks.store_id
    )
    and (
      public.is_store_owner(store_id)
      or public.is_store_staff_self(store_id, staff_id)
      or public.has_store_permission(store_id, 'visual_checks.write')
    )
  );
drop policy if exists visual_checks_update_scoped on public.visual_checks;
create policy visual_checks_update_scoped on public.visual_checks for update
  using (
    exists (
      select 1 from public.store_staff staff
      where staff.id = visual_checks.staff_id
        and staff.store_id = visual_checks.store_id
    )
    and (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'visual_checks.write'))
  )
  with check (
    exists (
      select 1 from public.store_staff staff
      where staff.id = visual_checks.staff_id
        and staff.store_id = visual_checks.store_id
    )
    and (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'visual_checks.write'))
  );
drop policy if exists visual_checks_delete_scoped on public.visual_checks;
create policy visual_checks_delete_scoped on public.visual_checks for delete
  using (
    exists (
      select 1 from public.store_staff staff
      where staff.id = visual_checks.staff_id
        and staff.store_id = visual_checks.store_id
    )
    and (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'visual_checks.write'))
  );

drop policy if exists eod_member_read on public.eod_reconciliations;
create policy eod_member_read on public.eod_reconciliations for select
  using (
    (staff_id is null or exists (
      select 1 from public.store_staff staff
      where staff.id = eod_reconciliations.staff_id
        and staff.store_id = eod_reconciliations.store_id
    ))
    and (
      public.is_store_owner(store_id)
      or (staff_id is not null and public.is_store_staff_self(store_id, staff_id))
      or public.has_store_permission(store_id, 'eod.read')
    )
  );
drop policy if exists eod_member_insert on public.eod_reconciliations;
create policy eod_member_insert on public.eod_reconciliations for insert
  with check (
    (staff_id is null or exists (
      select 1 from public.store_staff staff
      where staff.id = eod_reconciliations.staff_id
        and staff.store_id = eod_reconciliations.store_id
    ))
    and (
      public.is_store_owner(store_id)
      or (staff_id is not null and public.is_store_staff_self(store_id, staff_id))
      or public.has_store_permission(store_id, 'eod.write')
    )
  );
drop policy if exists eod_owner_update on public.eod_reconciliations;
create policy eod_owner_update on public.eod_reconciliations for update
  using (
    (staff_id is null or exists (
      select 1 from public.store_staff staff
      where staff.id = eod_reconciliations.staff_id
        and staff.store_id = eod_reconciliations.store_id
    ))
    and (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'eod.write'))
  )
  with check (
    (staff_id is null or exists (
      select 1 from public.store_staff staff
      where staff.id = eod_reconciliations.staff_id
        and staff.store_id = eod_reconciliations.store_id
    ))
    and (public.is_store_owner(store_id) or public.has_store_permission(store_id, 'eod.write'))
  );
drop policy if exists eod_member_delete on public.eod_reconciliations;
create policy eod_member_delete on public.eod_reconciliations for delete
  using (
    public.is_store_owner(store_id)
    and (staff_id is null or exists (
      select 1 from public.store_staff staff
      where staff.id = eod_reconciliations.staff_id
        and staff.store_id = eod_reconciliations.store_id
    ))
  );

drop policy if exists store_hours_member_read on public.store_hours;
create policy store_hours_member_read on public.store_hours for select
  using (public.has_store_permission(store_id, 'store_hours.read'));
drop policy if exists store_hours_owner_all on public.store_hours;
create policy store_hours_owner_all on public.store_hours for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

drop policy if exists attendance_settings_owner_all on public.store_attendance_settings;
create policy attendance_settings_owner_all on public.store_attendance_settings for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

drop policy if exists reports_owner_all on public.daily_business_reports;
create policy reports_owner_all on public.daily_business_reports for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));
drop policy if exists reports_member_read on public.daily_business_reports;
create policy reports_member_read on public.daily_business_reports for select
  using (public.has_store_permission(store_id, 'reports.read'));

drop policy if exists store_preferences_member_read on public.store_preferences;
drop policy if exists store_preferences_owner_all on public.store_preferences;
create policy store_preferences_owner_all on public.store_preferences for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

drop policy if exists staff_applications_applicant_insert on public.staff_applications;
drop policy if exists staff_applications_applicant_read on public.staff_applications;
drop policy if exists staff_applications_owner_all on public.staff_applications;
create policy staff_applications_owner_all on public.staff_applications for all
  using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));
create policy staff_applications_applicant_read on public.staff_applications for select
  using (auth.uid() is not null and auth_user_id = auth.uid());
revoke insert, update, delete on public.staff_applications from authenticated;
grant select on public.staff_applications to authenticated;

drop policy if exists storetally_proofs_public_read on storage.objects;
drop policy if exists storetally_proofs_member_upload on storage.objects;
drop policy if exists storetally_proofs_member_update on storage.objects;
drop policy if exists storetally_proofs_member_read on storage.objects;
create policy storetally_proofs_member_read on storage.objects for select to authenticated
  using (
    bucket_id = 'storetally-proofs'
    and public.is_store_member((storage.foldername(name))[1])
    and (
      public.is_store_owner((storage.foldername(name))[1])
      or case (storage.foldername(name))[3]
        when 'inventory' then public.has_store_permission((storage.foldername(name))[1], 'inventory.read')
        when 'attendance' then public.has_store_permission((storage.foldername(name))[1], 'attendance.read')
        when 'inquiries' then public.has_store_permission((storage.foldername(name))[1], 'inquiries.read')
        when 'visual_checks' then public.has_store_permission((storage.foldername(name))[1], 'visual_checks.read')
        else public.has_store_permission((storage.foldername(name))[1], 'proofs.read')
      end
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );
create policy storetally_proofs_member_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'storetally-proofs'
    and public.is_store_member((storage.foldername(name))[1])
    and (
      public.is_store_owner((storage.foldername(name))[1])
      or public.has_store_permission((storage.foldername(name))[1], 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );
create policy storetally_proofs_member_update on storage.objects for update to authenticated
  using (
    bucket_id = 'storetally-proofs'
    and public.is_store_member((storage.foldername(name))[1])
    and (
      public.is_store_owner((storage.foldername(name))[1])
      or public.has_store_permission((storage.foldername(name))[1], 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  )
  with check (
    bucket_id = 'storetally-proofs'
    and public.is_store_member((storage.foldername(name))[1])
    and (
      public.is_store_owner((storage.foldername(name))[1])
      or public.has_store_permission((storage.foldername(name))[1], 'proofs.write')
      or (storage.foldername(name))[2] = auth.uid()::text
    )
  );
update storage.buckets set public = false where id = 'storetally-proofs';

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
begin
  if auth.uid() is null then
    raise exception 'Sign in before creating a business.';
  end if;
  if nullif(trim(p_name), '') is null
     or nullif(trim(p_category), '') is null
     or nullif(trim(p_phone), '') is null
     or nullif(trim(p_address), '') is null then
    raise exception 'Business name, category, phone, and address are required.';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Complete your owner profile before creating a business.';
  end if;
  if not exists (
    select 1 from public.store_members
    where user_id = auth.uid() and role = 'owner'
  ) and exists (
    select 1 from public.store_members
    where user_id = auth.uid()
  ) then
    raise exception 'Only an owner can register another business.';
  end if;
  if exists (
    select 1 from public.staff_applications
    where auth_user_id = auth.uid() and status = 'pending'
  ) then
    raise exception 'A pending staff applicant cannot create a business.';
  end if;

  insert into public.stores(id, name, business_category, location, store_phone, owner_phone, logo_base64, owner_user_id)
  values (
    gen_random_uuid()::text,
    trim(p_name),
    trim(p_category),
    trim(p_address),
    trim(p_phone),
    trim(p_phone),
    nullif(p_logo_base64, ''),
    auth.uid()
  )
  returning * into created_store;

  insert into public.store_members(store_id, user_id, role)
  values (created_store.id, auth.uid(), 'owner');

  return created_store;
end;
$$;

revoke all on function public.create_owner_business(text, text, text, text, text) from public;
grant execute on function public.create_owner_business(text, text, text, text, text) to authenticated;

commit;
