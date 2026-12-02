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
  location text not null default '',
  logo_base64 text,
  owner_phone text,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.store_members (
  store_id text not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','staff')),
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
set search_path = public
as $$
  select exists (
    select 1 from public.stores
    where id = target_store_id and owner_user_id = auth.uid()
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
create policy stores_member_select on public.stores for select using (public.is_store_member(id) or owner_user_id = auth.uid());
drop policy if exists stores_owner_insert on public.stores;
create policy stores_owner_insert on public.stores for insert with check (owner_user_id = auth.uid());
drop policy if exists stores_owner_update on public.stores;
create policy stores_owner_update on public.stores for update using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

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
values ('storetally-proofs', 'storetally-proofs', true)
on conflict (id) do update set public = true;

drop policy if exists storetally_proofs_public_read on storage.objects;
create policy storetally_proofs_public_read on storage.objects
for select using (bucket_id = 'storetally-proofs');

drop policy if exists storetally_proofs_member_upload on storage.objects;
create policy storetally_proofs_member_upload on storage.objects
for insert to authenticated
with check (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
);

drop policy if exists storetally_proofs_member_update on storage.objects;
create policy storetally_proofs_member_update on storage.objects
for update to authenticated
using (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
)
with check (
  bucket_id = 'storetally-proofs'
  and public.is_store_member((storage.foldername(name))[1])
);
