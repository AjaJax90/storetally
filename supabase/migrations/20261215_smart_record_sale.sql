begin;

create or replace function public.record_staff_sale(
  p_store_id text,
  p_staff_id uuid,
  p_sale_id text,
  p_payment text,
  p_inventory_id text,
  p_new_inventory jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff_name text;
  v_inventory_id text;
  v_item_name text;
  v_item_data jsonb;
  v_sale_data jsonb;
  v_stock integer;
  v_stock_left integer;
  v_price numeric;
begin
  if not public.is_store_staff_self(p_store_id, p_staff_id) then
    raise exception 'Staff account does not belong to this store.' using errcode = '42501';
  end if;

  if not public.has_store_permission(p_store_id, 'sales.write') then
    raise exception 'Sales recording is not enabled for this staff account.' using errcode = '42501';
  end if;

  if p_payment not in ('Cash', 'Transfer', 'POS', 'Debt') then
    raise exception 'Unsupported sale payment method.';
  end if;

  select name into v_staff_name
  from public.store_staff
  where id = p_staff_id and store_id = p_store_id;

  if p_new_inventory is not null then
    if p_inventory_id is not null then
      raise exception 'Choose an existing item or create a new item, not both.';
    end if;

    if not public.has_store_permission(p_store_id, 'inventory.write') then
      raise exception 'Adding inventory is not enabled for this staff account.' using errcode = '42501';
    end if;

    v_inventory_id := nullif(btrim(p_new_inventory ->> 'id'), '');
    v_item_name := nullif(btrim(p_new_inventory ->> 'name'), '');
    v_stock := coalesce(nullif(p_new_inventory ->> 'quantity', '')::integer, 0);
    v_price := coalesce(nullif(p_new_inventory ->> 'price', '')::numeric, 0);

    if v_inventory_id is null or v_item_name is null then
      raise exception 'New item name and ID are required.';
    end if;
    if v_stock < 1 then
      raise exception 'New item stock must be at least one.';
    end if;
    if v_price < 0 then
      raise exception 'Item price cannot be negative.';
    end if;

    v_stock_left := v_stock - 1;
    v_item_data := p_new_inventory || jsonb_build_object(
      'id', v_inventory_id,
      'name', v_item_name,
      'price', v_price,
      'quantity', v_stock_left
    );
    insert into public.inventory(store_id, id, data)
    values (p_store_id, v_inventory_id, v_item_data);
  else
    if p_inventory_id is null then
      raise exception 'An inventory item is required.';
    end if;

    select data into v_item_data
    from public.inventory
    where store_id = p_store_id and id = p_inventory_id
    for update;

    if not found then
      raise exception 'Inventory item was not found in this store.';
    end if;

    v_item_name := nullif(btrim(v_item_data ->> 'name'), '');
    v_stock := coalesce(nullif(v_item_data ->> 'quantity', '')::integer, 0);
    v_price := coalesce(nullif(v_item_data ->> 'price', '')::numeric, 0);
    if v_item_name is null then
      raise exception 'Inventory item has no name.';
    end if;
    if v_stock < 1 then
      raise exception 'OUT_OF_STOCK';
    end if;
    if v_price < 0 then
      raise exception 'Inventory item price cannot be negative.';
    end if;

    v_stock_left := v_stock - 1;
    v_item_data := jsonb_set(v_item_data, '{quantity}', to_jsonb(v_stock_left), true);
    update public.inventory
    set data = v_item_data, updated_at = now()
    where store_id = p_store_id and id = p_inventory_id;
    v_inventory_id := p_inventory_id;
  end if;

  v_sale_data := jsonb_build_object(
    'id', p_sale_id,
    'date', (now() at time zone 'UTC')::date::text,
    'item', v_item_name,
    'inventory_id', v_inventory_id,
    'quantity', 1,
    'amount', v_price,
    'payment', p_payment,
    'staff', v_staff_name,
    'staff_id', p_staff_id
  );

  insert into public.sales(store_id, id, data)
  values (p_store_id, p_sale_id, v_sale_data);

  return jsonb_build_object(
    'item_name', v_item_name,
    'sale_amount', v_price,
    'stock_left', v_stock_left
  );
end;
$$;

revoke all on function public.record_staff_sale(text, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.record_staff_sale(text, uuid, text, text, text, jsonb) to authenticated;

commit;
