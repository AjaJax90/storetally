import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { getStaffApplicationForUser, loadAccount, supabase } from "@/lib/supabase";
import { dashboardPathForRole, type BusinessRole } from "@/lib/roleAccess";

export default function RoleDashboardRedirect() {
  const [, navigate] = useLocation();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabase) {
          const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as { user?: { role?: BusinessRole } } | null;
          navigate(dashboardPathForRole(session?.user?.role) || "/");
          return;
        }
        const { data } = await supabase.auth.getUser();
        if (!data.user) return navigate("/");
        const account = await loadAccount(data.user);
        const preferredId = localStorage.getItem("current_store_id");
        const store = account.stores.find((item) => item.id === preferredId)
          || account.stores.find((item) => item.role === "owner")
          || account.stores.find((item) => item.role === "manager")
          || account.stores.find((item) => item.role === "staff")
          || account.stores[0];
        if (!active) return;
        if (store?.role === "staff") {
          const application = await getStaffApplicationForUser(data.user.id);
          if (application?.store_id === store.id && application.status !== "approved") return navigate("/");
        }
        navigate(dashboardPathForRole(store?.role) || "/");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not determine dashboard access.");
      }
    })();
    return () => { active = false; };
  }, [navigate]);

  if (error) return <main className="auth-page"><section className="auth-card"><p className="muted">{error}</p></section></main>;
  return <main className="auth-page"><section className="auth-card"><p className="muted">Opening your dashboard…</p></section></main>;
}
