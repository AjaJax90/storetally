import { describe, expect, it } from "vitest";
import { workedMilliseconds } from "./staffShift";

describe("workedMilliseconds", () => {
  it("subtracts break periods from a completed shift", () => {
    const result = workedMilliseconds("2026-12-16", {
      id: "attendance-1",
      store_id: "store-1",
      staff_id: "staff-1",
      work_date: "2026-12-16",
      check_in_at: "2026-12-16T09:00:00.000Z",
      check_out_at: "2026-12-16T17:00:00.000Z",
      status: "checked_out",
    }, [
      { id: "1", store_id: "store-1", staff_id: "staff-1", status: "on_duty", created_at: "2026-12-16T09:00:00.000Z" },
      { id: "2", store_id: "store-1", staff_id: "staff-1", status: "on_break", created_at: "2026-12-16T12:00:00.000Z" },
      { id: "3", store_id: "store-1", staff_id: "staff-1", status: "on_duty", created_at: "2026-12-16T13:00:00.000Z" },
      { id: "4", store_id: "store-1", staff_id: "staff-1", status: "off_duty", created_at: "2026-12-16T17:00:00.000Z" },
    ]);

    expect(result).toBe(7 * 60 * 60 * 1000);
  });

  it("uses check-in and checkout times when no status events exist", () => {
    const result = workedMilliseconds("2026-12-16", {
      id: "attendance-1",
      store_id: "store-1",
      staff_id: "staff-1",
      work_date: "2026-12-16",
      check_in_at: "2026-12-16T09:00:00.000Z",
      check_out_at: "2026-12-16T17:00:00.000Z",
      status: "checked_out",
    }, []);

    expect(result).toBe(8 * 60 * 60 * 1000);
  });
});
