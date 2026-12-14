select
  constraint_row.conname,
  pg_get_constraintdef(constraint_row.oid) as definition
from pg_constraint constraint_row
where constraint_row.conrelid in (
  'public.store_members'::regclass,
  'public.store_staff'::regclass
)
and constraint_row.contype = 'c'
and pg_get_constraintdef(constraint_row.oid) ilike '%role%'
order by constraint_row.conrelid::regclass::text, constraint_row.conname;

select member.store_id, member.user_id, member.role
from public.store_members member
where member.role is null
   or member.role not in ('owner', 'manager', 'staff')
order by member.store_id, member.user_id;

with role_column as (
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'store_staff'
      and column_name = 'role'
  ) as present
)
select
  staff.store_id,
  staff.id as staff_id,
  staff.auth_user_id,
  to_jsonb(staff) ->> 'role' as roster_role,
  member.role as membership_role,
  staff.active,
  role_column.present as store_staff_role_column_present
from public.store_staff staff
cross join role_column
left join public.store_members member
  on member.store_id = staff.store_id
 and member.user_id = staff.auth_user_id
where (
  staff.auth_user_id is not null
  and (
    member.user_id is null
    or (role_column.present and (to_jsonb(staff) ->> 'role') is distinct from member.role)
  )
) or (
  role_column.present
  and staff.auth_user_id is null
  and (to_jsonb(staff) ->> 'role') is distinct from 'staff'
)
order by staff.store_id, staff.id;

select member.store_id, member.user_id, member.role, staff.active as staff_profile_active
from public.store_members member
left join public.store_staff staff
  on staff.store_id = member.store_id
 and staff.auth_user_id = member.user_id
where member.role in ('manager', 'staff')
  and (staff.id is null or staff.active is not true)
order by member.store_id, member.user_id;

select 'attendance_records' as source_table, record.store_id, record.id::text as row_id, record.staff_id
from public.attendance_records record
where not exists (
  select 1 from public.store_staff staff
  where staff.id = record.staff_id and staff.store_id = record.store_id
)
union all
select 'staff_status_logs', record.store_id, record.id::text, record.staff_id
from public.staff_status_logs record
where not exists (
  select 1 from public.store_staff staff
  where staff.id = record.staff_id and staff.store_id = record.store_id
)
union all
select 'visual_checks', record.store_id, record.id::text, record.staff_id
from public.visual_checks record
where not exists (
  select 1 from public.store_staff staff
  where staff.id = record.staff_id and staff.store_id = record.store_id
)
union all
select 'eod_reconciliations', record.store_id, record.id::text, record.staff_id
from public.eod_reconciliations record
where record.staff_id is not null
  and not exists (
    select 1 from public.store_staff staff
    where staff.id = record.staff_id and staff.store_id = record.store_id
  )
order by source_table, store_id, row_id;

select
  stores.id as store_id,
  stores.owner_user_id,
  member.role as owner_membership_role
from public.stores
left join public.store_members member
  on member.store_id = stores.id
 and member.user_id = stores.owner_user_id
where member.user_id is null
   or member.role <> 'owner'
union all
select
  stores.id as store_id,
  stores.owner_user_id,
  member.role as owner_membership_role
from public.store_members member
join public.stores on stores.id = member.store_id
where member.role = 'owner'
  and member.user_id <> stores.owner_user_id
order by store_id, owner_user_id;

select
  schemaname,
  tablename,
  policyname,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname in ('public', 'storage')
  and tablename in (
    'stores', 'store_members', 'inventory', 'sales', 'attendance',
    'customers', 'inquiries', 'store_staff', 'attendance_records',
    'staff_status_logs', 'visual_checks', 'eod_reconciliations',
    'store_hours', 'store_attendance_settings', 'daily_business_reports',
    'store_preferences', 'staff_applications', 'store_invitation_codes',
    'in_app_notifications', 'objects'
  )
order by schemaname, tablename, policyname;

select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where (n.nspname = 'public' and c.relname in (
  'stores', 'store_members', 'inventory', 'sales', 'attendance',
  'customers', 'inquiries', 'store_staff', 'attendance_records',
  'staff_status_logs', 'visual_checks', 'eod_reconciliations',
  'store_hours', 'store_attendance_settings', 'daily_business_reports',
  'store_preferences', 'staff_applications', 'store_invitation_codes',
  'in_app_notifications'
))
or (n.nspname = 'storage' and c.relname = 'objects')
order by n.nspname, c.relname;
