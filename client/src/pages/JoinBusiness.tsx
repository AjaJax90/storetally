import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { createStaffApplication, findStoreByJoinCode, loadAccount, supabase, supabaseConfigured } from "@/lib/supabase";
import { useLocation } from "wouter";
import { dashboardPathForRole } from "@/lib/roleAccess";

type PendingApplication = { code: string; name: string; email: string; phone: string };

export default function JoinBusiness() {
  const [, navigate] = useLocation();
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get("code")?.toUpperCase() || "");
  const [codeError, setCodeError] = useState("");
  const [storeName, setStoreName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [existingAccount, setExistingAccount] = useState(() => new URLSearchParams(window.location.search).get("existing") === "1");

  const submit = async () => {
    if (!supabaseConfigured || !supabase) return toast.error("Supabase is not configured");
    if (!code.trim() || name.trim().length < 2 || !email.trim() || password.length < 6 || phone.replace(/\D/g, "").length < 7) {
      return toast.error("Complete all required details");
    }

    setBusy(true);
    setCodeError("");
    try {
      const lookup = await findStoreByJoinCode(code);
      if (lookup.status === "expired") {
        const message = "This code is expired. Ask the owner for a new code.";
        setCodeError(message);
        return toast.error(message);
      }
      if (lookup.status !== "valid") {
        const message = "This code is not valid. Check the code and try again.";
        setCodeError(message);
        return toast.error(message);
      }
      setStoreName(lookup.store.name);

      const pending: PendingApplication = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
      };
      if (existingAccount) {
        const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({
          email: pending.email,
          password,
        });
        if (signInError) throw signInError;
        if (!authData.user) throw new Error("Sign in did not return an account.");
        const account = await loadAccount(authData.user);
        const existingStore = account.stores.find((store) => store.id === lookup.store.id);
        if (existingStore) {
          localStorage.setItem("current_store_id", existingStore.id);
          navigate(dashboardPathForRole(existingStore.role) || "/dashboard");
          return;
        }
        if (!account.stores.length) {
          const { error: metadataError } = await supabase.auth.updateUser({ data: { account_type: "staff" } });
          if (metadataError) throw metadataError;
        }
        const application = await createStaffApplication({
          code: pending.code,
          auth_user_id: authData.user.id,
          name: pending.name,
          email: pending.email,
          phone: pending.phone,
        });
        localStorage.removeItem("storetally_pending_staff_application");
        if (application.status === "approved") {
          localStorage.setItem("current_store_id", lookup.store.id);
          toast.success("You already have access to this business.");
          navigate("/dashboard/staff");
        } else {
          toast.success("Application submitted", { description: `Your request to join ${lookup.store.name} is pending owner approval.` });
          navigate("/?staff_pending=1");
        }
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email: pending.email,
        password,
        options: {
          data: {
            name: pending.name,
            phone: pending.phone,
            account_type: "staff",
            staffInvitation: pending,
          },
          emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/auth/callback`,
        },
      });
      if (error) throw error;

      localStorage.setItem("storetally_pending_staff_application", JSON.stringify({
        ...pending,
        storeId: lookup.store.id,
      }));

      if (data.session && data.user) {
        await createStaffApplication({
          code: pending.code,
          auth_user_id: data.user.id,
          name: pending.name,
          email: pending.email,
          phone: pending.phone,
        });
        localStorage.removeItem("storetally_pending_staff_application");
        toast.success("Application submitted", { description: `Your request to join ${lookup.store.name} is pending owner approval.` });
        navigate("/?staff_pending=1");
      } else {
        toast.success("Confirm your email", { description: "Your application will appear for the owner after you confirm your email." });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Please check the invitation code and try again.";
      const emailRateLimited = /rate.?limit|over_email_send_rate_limit|email.*limit/i.test(errorMessage);
      const message = emailRateLimited
        ? "Supabase is temporarily limiting confirmation emails. Wait for the limit to reset before retrying. If this staff account already exists in Supabase, use the existing-account sign-in option instead of creating it again. Configure custom SMTP in Supabase Auth for reliable ongoing invitations."
        : errorMessage;
      if (message.includes("This code is expired.") || message.includes("This code is not valid.")) setCodeError(message);
      if (emailRateLimited) setCodeError(message);
      toast.error(emailRateLimited ? "Confirmation email limit reached" : message, emailRateLimited ? { description: message } : undefined);
    } finally {
      setBusy(false);
    }
  };

  return <main className="auth-page"><section className="auth-card">
    <div className="auth-brand"><div className="brand-mark">ST</div><div><strong>Join StoreTally</strong><span>Apply to join your business</span></div></div>
    <p className="auth-intro">{existingAccount ? "Sign in with your existing account to request access to this business." : "Your application stays pending until the business owner approves it."}</p>
    <label className="auth-label">Business invitation code
      <input value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setCodeError(""); }} placeholder="ABC12345" autoCapitalize="characters" />
    </label>
    {codeError && <p className="danger">{codeError}</p>}
    {storeName && <p className="muted">Joining: {storeName}</p>}
    <label className="auth-label">Full name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ada Okafor" autoComplete="name" /></label>
    <label className="auth-label">Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
    <label className="auth-label">Phone<input value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, ""))} inputMode="tel" placeholder="0813..." autoComplete="tel" /></label>
    <label className="auth-label">Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={existingAccount ? "Your account password" : "6+ characters"} autoComplete={existingAccount ? "current-password" : "new-password"} /></label>
    <button className="primary-button auth-submit" disabled={busy} onClick={() => void submit()}>{busy ? "Submitting…" : "Apply to join"}<ChevronRight size={16} /></button>
    <button type="button" className="text-action create-store-dashboard" onClick={() => setExistingAccount((current) => !current)}>{existingAccount ? "Need a new account? Create one" : "Already have an account? Sign in to apply"}</button>
    <button className="text-action create-store-dashboard" onClick={() => navigate("/")}>Back to login</button>
  </section></main>;
}
