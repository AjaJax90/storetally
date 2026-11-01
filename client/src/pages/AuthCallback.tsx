import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { loadAccount, supabase, supabaseConfigured } from "@/lib/supabase";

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
          if (active) setMessage(error.message);
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        if (active) setMessage("Confirmation link expired. Please log in again.");
        return;
      }
      try {
        const account = await loadAccount(data.session.user);
        navigate(account.stores.length ? "/dashboard" : "/create-store");
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "We could not finish confirming your email.");
      }
    })();
    return () => { active = false; };
  }, [navigate]);

  return <main className="auth-page callback-page"><section className="auth-card callback-card"><div className="brand-mark">ST</div><h1>{message}</h1><p>You can keep this tab open while StoreTally finishes setting up your account.</p></section></main>;
}
