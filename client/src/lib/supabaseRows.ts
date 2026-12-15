export function mapSupabaseDataRow(table: string, row: Record<string, unknown>) {
  const stored = row.data && typeof row.data === "object" ? row.data as Record<string, unknown> : {};
  let value: Record<string, unknown> = { ...stored, id: stored.id || row.id };

  if (table === "inventory") {
    value = {
      ...value,
      name: value.name || row.product_name,
      category: value.category || row.category,
      sku: value.sku || row.sku,
      quantity: value.quantity ?? row.quantity,
      price: value.price ?? row.selling_price,
      costPrice: value.costPrice ?? row.purchase_price,
      image: value.image || row.image_url,
    };
  } else if (table === "sales") {
    const saleDate = value.date || row.sale_date;
    value = {
      ...value,
      date: typeof saleDate === "string" ? saleDate.slice(0, 10) : saleDate,
      item: value.item || row.product_name,
      quantity: value.quantity ?? row.quantity,
      amount: value.amount ?? row.total_amount,
      payment: value.payment || row.payment_method,
      inventory_id: value.inventory_id || row.inventory_id,
      sold_by: value.sold_by || row.sold_by,
    };
  }

  return value;
}
