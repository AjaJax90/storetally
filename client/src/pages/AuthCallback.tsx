import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { createStaffApplication, getStaffApplicationForUser, loadAccount, supabase, supabaseConfigured } from "@/lib/supabase";

type PendingApplication = { code?: string; storeId?: string; name?: string; email?: string; phone?: string };

export default function AuthCallback() {
  const [, navigate] = useLocation();
  const [message, setMessage] = useState("Confirming email...");

  useEffect(() => {
    let active = true;
    (async () => {
      if (!supabaseConfigured || !supabase) {
        navigate("/");
        return;
      }
      const code = new URLSearchParams(window.location.search).get("code");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          console.error("StoreTally auth callback exchange failed", error);
          if (active) { setMessage(error.message); window.setTimeout(() => navigate(`/?auth_error=${encodeURIComponent(error.message)}`), 1200); }
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        console.error("StoreTally STEP", "AuthCallback:noSession", { message: "Confirmation link expired. Please log in again." });
        if (active) { setMessage("Confirmation link expired. Please log in again."); window.setTimeout(() => navigate("/?auth_error=Confirmation%20link%20expired"), 1200); }
        return;
      }
      try {
        const savedApplication = JSON.parse(localStorage.getItem("storetally_pending_staff_application") || "null") as PendingApplication | null;
        const metadataApplication = data.session.user.user_metadata?.staffInvitation as PendingApplication | undefined;
        const pendingStaff = metadataApplication?.code ? metadataApplication : savedApplication;
        if (pendingStaff && data.session.user) {
          try {
            const application = await createStaffApplication({
              ...(pendingStaff.code ? { code: pendingStaff.code } : { store_id: pendingStaff.storeId }),
              auth_user_id: data.session.user.id,
              name: pendingStaff.name || data.session.user.user_metadata?.name || "Staff",
              email: pendingStaff.email || data.session.user.email || "",
              phone: pendingStaff.phone || null,
            });
            localStorage.removeItem("storetally_pending_staff_application");
            navigate(application.status === "approved" ? "/dashboard/staff" : "/?staff_pending=1");
            return;
          } catch (error) {
            const message = error instanceof Error ? error.message : "";
            if (message.includes("This code is expired.")) {
              localStorage.removeItem("storetally_pending_staff_application");
              navigate("/?staff_invite_expired=1");
              return;
            }
            if (message.includes("This code is not valid.")) {
              localStorage.removeItem("storetally_pending_staff_application");
              navigate("/?staff_invite_invalid=1");
              return;
            }
            throw error;
          }
        }
        const account = await loadAccount(data.session.user);
        if (account.stores.length) {
          navigate("/dashboard");
          return;
        }
        const application = await getStaffApplicationForUser(data.session.user.id);
        if (application) {
          navigate("/?staff_pending=1");
          return;
        }
        const metadata = data.session.user.user_metadata || {};
        const staffInvitation = metadata.staffInvitation as PendingApplication | undefined;
        if (metadata.account_type === "staff" || staffInvitation?.code) {
          navigate(staffInvitation?.code ? `/join?code=${encodeURIComponent(staffInvitation.code)}&existing=1` : "/?staff_invite_required=1");
          return;
        }
        navigate("/create-store");
      } catch (error) {
        console.error("StoreTally auth callback completion failed", error);
        if (active) { setMessage(error instanceof Error ? error.message : "We could not finish confirming your email."); window.setTimeout(() => navigate(`/?auth_error=${encodeURIComponent(error instanceof Error ? error.message : "callback failed")}`), 1500); }
      }
    })();
    return () => { active = false; };
  }, [navigate]);

  return <main className="auth-page callback-page"><section className="auth-card callback-card"><div className="brand-mark">ST</div><h1>{message}</h1><p>You can keep this tab open while StoreTally finishes setting up your account.</p></section></main>;
}
