-- Optional additive migration for individual staff applications.
-- This file is intentionally not executed by the application.
alter table public.stores add column if not exists business_join_code text;
update public.stores
set business_join_code = upper(substr(md5(id || owner_user_id::text), 1, 8))
where business_join_code is null;
create unique index if not exists stores_business_join_code_idx on public.stores(business_join_code);

create table if not exists public.staff_applications (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  name text not null,
  phone text,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended','deactivated')),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_applications_store_status_idx on public.staff_applications(store_id, status, created_at desc);
create unique index if not exists staff_applications_pending_email_idx on public.staff_applications(store_id, lower(email)) where status = 'pending';

grant select, insert, update on public.staff_applications to authenticated;
alter table public.staff_applications enable row level security;
drop policy if exists staff_applications_owner_all on public.staff_applications;
create policy staff_applications_owner_all on public.staff_applications for all using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
drop policy if exists staff_applications_applicant_insert on public.staff_applications;
create policy staff_applications_applicant_insert on public.staff_applications for insert with check (auth_user_id = auth.uid());
drop policy if exists staff_applications_applicant_read on public.staff_applications;
create policy staff_applications_applicant_read on public.staff_applications for select using (auth_user_id = auth.uid());
