alter table public.stores
  add column if not exists business_category text;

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
  if auth.jwt() -> 'user_metadata' ->> 'staffRole' is not null
     and not exists (
       select 1 from public.store_members
       where user_id = auth.uid() and role = 'owner'
     ) then
    raise exception 'Staff accounts cannot create businesses.';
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
