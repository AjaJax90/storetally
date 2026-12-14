export type BusinessRole = "owner" | "manager" | "staff";

export function dashboardPathForRole(role?: BusinessRole | null) {
  if (role === "owner") return "/dashboard/owner";
  if (role === "manager") return "/dashboard/manager";
  if (role === "staff") return "/dashboard/staff";
  return null;
}
