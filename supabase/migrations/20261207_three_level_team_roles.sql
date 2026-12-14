alter table public.store_staff
  add column if not exists role text;

update public.store_staff
set role = 'staff'
where role is null;

alter table public.store_staff
  alter column role set default 'staff',
  alter column role set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'store_staff_role_check'
      and conrelid = 'public.store_staff'::regclass
  ) then
    alter table public.store_staff
      add constraint store_staff_role_check
      check (role in ('manager', 'staff'));
  end if;
end;
$$;

alter table public.store_members
  drop constraint if exists store_members_role_check;

alter table public.store_members
  add constraint store_members_role_check
  check (role in ('owner', 'manager', 'staff'));
