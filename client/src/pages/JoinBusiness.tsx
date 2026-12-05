import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { createStaffApplication, findStoreByJoinCode, supabase, supabaseConfigured } from "@/lib/supabase";
import { useLocation } from "wouter";

type PendingApplication = { code: string; name: string; email: string; phone: string; role: string };

export default function JoinBusiness() {
  const [, navigate] = useLocation();
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get("code")?.toUpperCase() || "");
  const [codeError, setCodeError] = useState("");
  const [storeName, setStoreName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("staff");
  const [busy, setBusy] = useState(false);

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
        role,
      };
      const { data, error } = await supabase.auth.signUp({
        email: pending.email,
        password,
        options: {
          data: {
            name: pending.name,
            phone: pending.phone,
            staffRole: role,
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
      const message = error instanceof Error ? error.message : "Please check the invitation code and try again.";
      if (message.includes("This code is expired.") || message.includes("This code is not valid.")) setCodeError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return <main className="auth-page"><section className="auth-card">
    <div className="auth-brand"><div className="brand-mark">ST</div><div><strong>Join StoreTally</strong><span>Apply to join your business</span></div></div>
    <p className="auth-intro">Your application stays pending until the business owner approves it.</p>
    <label className="auth-label">Business invitation code
      <input value={code} onChange={(event) => { setCode(event.target.value.toUpperCase()); setCodeError(""); }} placeholder="ABC12345" autoCapitalize="characters" />
    </label>
    {codeError && <p className="danger">{codeError}</p>}
    {storeName && <p className="muted">Joining: {storeName}</p>}
    <label className="auth-label">Full name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ada Okafor" autoComplete="name" /></label>
    <label className="auth-label">Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
    <label className="auth-label">Phone<input value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, ""))} inputMode="tel" placeholder="0813..." autoComplete="tel" /></label>
    <label className="auth-label">Role<select value={role} onChange={(event) => setRole(event.target.value)}><option value="staff">Staff</option><option value="manager">Manager</option></select></label>
    <label className="auth-label">Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="6+ characters" autoComplete="new-password" /></label>
    <button className="primary-button auth-submit" disabled={busy} onClick={() => void submit()}>{busy ? "Submitting…" : "Apply to join"}<ChevronRight size={16} /></button>
    <button className="text-action create-store-dashboard" onClick={() => navigate("/")}>Back to login</button>
  </section></main>;
}
