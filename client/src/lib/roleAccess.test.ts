import { describe, expect, it } from "vitest";
import { dashboardPathForRole } from "./roleAccess";

describe("dashboardPathForRole", () => {
  it("routes owners and staff only to their own dashboards", () => {
    expect(dashboardPathForRole("owner")).toBe("/dashboard/owner");
    expect(dashboardPathForRole("staff")).toBe("/dashboard/staff");
  });

  it("routes managers to a separate dashboard", () => {
    expect(dashboardPathForRole("manager")).toBe("/dashboard/manager");
  });

  it("does not route unknown roles", () => {
    expect(dashboardPathForRole(null)).toBeNull();
  });
});
