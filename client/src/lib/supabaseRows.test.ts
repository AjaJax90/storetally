import { describe, expect, it } from "vitest";
import { mapSupabaseDataRow } from "./supabaseRows";

describe("mapSupabaseDataRow", () => {
  it("maps normalized inventory while retaining its database UUID", () => {
    const row = mapSupabaseDataRow("inventory", {
      id: "72a6e2d4-8ec0-4b13-83df-481b0cac1936",
      data: {},
      product_name: "Blue dress",
      category: "Dress",
      quantity: 4,
      selling_price: 18000,
      purchase_price: 9000,
      image_url: "dress.jpg",
    });

    expect(row).toMatchObject({
      id: "72a6e2d4-8ec0-4b13-83df-481b0cac1936",
      name: "Blue dress",
      category: "Dress",
      quantity: 4,
      price: 18000,
      costPrice: 9000,
      image: "dress.jpg",
    });
  });

  it("keeps app IDs and details stored in compatibility data", () => {
    const row = mapSupabaseDataRow("inventory", {
      id: "72a6e2d4-8ec0-4b13-83df-481b0cac1936",
      data: { id: "legacy-item-1", name: "Original item name", price: 1200 },
      product_name: "Original item name",
      quantity: 2,
      selling_price: 1200,
    });

    expect(row.id).toBe("legacy-item-1");
    expect(row.name).toBe("Original item name");
    expect(row.price).toBe(1200);
    expect(row.quantity).toBe(2);
  });

  it("maps normalized sales into the dashboard sale shape", () => {
    const row = mapSupabaseDataRow("sales", {
      id: "72a6e2d4-8ec0-4b13-83df-481b0cac1936",
      data: {},
      product_name: "Blue dress",
      quantity: 2,
      total_amount: 36000,
      sale_date: "2026-12-15",
      payment_method: "Cash",
    });

    expect(row).toMatchObject({
      item: "Blue dress",
      quantity: 2,
      amount: 36000,
      date: "2026-12-15",
      payment: "Cash",
    });
  });
});
