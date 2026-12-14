begin;

create table if not exists public.inventory_history (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  inventory_id text not null,
  change_type text not null check (change_type in ('insert', 'update', 'delete')),
  changed_by uuid references auth.users(id) on delete set null,
  previous_data jsonb,
  next_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists inventory_history_store_created_idx
  on public.inventory_history(store_id, created_at desc);

alter table public.inventory_history enable row level security;
revoke all on public.inventory_history from anon, authenticated;
grant select on public.inventory_history to authenticated;

drop policy if exists inventory_history_member_read on public.inventory_history;
create policy inventory_history_member_read on public.inventory_history for select
  using (
    public.is_store_owner(store_id)
    or public.has_store_permission(store_id, 'inventory.read')
  );

create or replace function public.capture_inventory_history()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.inventory_history(
      store_id, inventory_id, change_type, changed_by, next_data
    )
    values (new.store_id, new.id, 'insert', auth.uid(), new.data);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.store_id is distinct from new.store_id
       or old.id is distinct from new.id
       or old.data is distinct from new.data then
      insert into public.inventory_history(
        store_id, inventory_id, change_type, changed_by, previous_data, next_data
      )
      values (new.store_id, new.id, 'update', auth.uid(), old.data, new.data);
    end if;
    return new;
  end if;

  insert into public.inventory_history(
    store_id, inventory_id, change_type, changed_by, previous_data
  )
  values (old.store_id, old.id, 'delete', auth.uid(), old.data);
  return old;
end;
$$;

revoke all on function public.capture_inventory_history() from public, anon, authenticated;

drop trigger if exists inventory_history_capture on public.inventory;
create trigger inventory_history_capture
  after insert or update or delete on public.inventory
  for each row execute function public.capture_inventory_history();

commit;
