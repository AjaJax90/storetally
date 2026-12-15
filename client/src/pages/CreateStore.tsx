import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Plus } from "lucide-react";
import { toast } from "sonner";
import { createBusinessForUser, getStaffApplicationForUser, loadAccount, supabase, supabaseConfigured, type CloudAccount } from "@/lib/supabase";
import { useLocation } from "wouter";
import { dashboardPathForRole } from "@/lib/roleAccess";

const businessCategories = [
  "Clothing & Apparel",
  "Grocery & Supermarket",
  "Beauty & Cosmetics",
  "Food & Restaurant",
  "Electronics",
  "Pharmacy & Healthcare",
  "Home & Furniture",
  "General Retail",
  "Other",
];
const MAX_LOGO_SIZE = 3 * 1024 * 1024;

function getErrorDescription(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error !== "object" || error === null) return "Unknown error.";
  const value = error as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
  return [
    value.message,
    value.details,
    value.hint,
    typeof value.code === "string" ? `code=${value.code}` : undefined,
  ].filter((part): part is string => typeof part === "string" && part.length > 0).join(" | ") || "Unknown error.";
}

export default function CreateStore() {
  const [, navigate] = useLocation();
  const [account, setAccount] = useState<CloudAccount>();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [logo, setLogo] = useState<string>();
  const [busy, setBusy] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supabaseConfigured || !supabase) {
      navigate("/");
      return;
    }
    let active = true;
    void loadAccount().then(async (next) => {
      if (!active) return;
      if (!next.stores.some((store) => store.role === "owner") && next.stores.length) {
        navigate(dashboardPathForRole(next.stores[0]?.role) || "/");
        return;
      }
      if (!next.stores.some((store) => store.role === "owner") && !next.stores.length) {
        const application = await getStaffApplicationForUser(next.authUser.id);
        if (!active) return;
        if (application) {
          navigate("/?staff_pending=1");
          return;
        }
      }
      setAccount(next);
      setPhone(next.profile.phone || "");
    }).catch((error) => {
      if (active) {
        toast.error("Could not load your owner account", { description: error instanceof Error ? error.message : "Please sign in again." });
        navigate("/");
      }
    });
    return () => { active = false; };
  }, [navigate]);

  const selectLogo = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Choose an image file for your business logo.");
    if (file.size > MAX_LOGO_SIZE) return toast.error("Logo file is too large", { description: "Choose an image under 3 MB." });
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setLogo(reader.result);
      else toast.error("Could not read the logo file.");
    };
    reader.onerror = () => toast.error("Could not read the logo file.");
    reader.readAsDataURL(file);
  };

  const submit = async () => {
    if (!account || busy) return;
    if (!name.trim() || !category || !phone.trim() || !address.trim()) {
      return toast.error("Complete the business name, category, phone number, and address.");
    }
    setBusy(true);
    try {
      const created = await createBusinessForUser({
        name,
        category,
        phone,
        location: address,
        logoBase64: logo,
      });
      localStorage.setItem("current_store_id", created.id);
      toast.success(account.stores.some((store) => store.role === "owner") ? "Business added" : "First business registered");
      navigate("/dashboard/owner");
    } catch (error) {
      console.error("StoreTally business registration failed", error);
      toast.error("Could not register business", { description: getErrorDescription(error) });
    } finally {
      setBusy(false);
    }
  };

  const hasOwnerBusinesses = account?.stores.some((store) => store.role === "owner") || false;
  return <main className="auth-page create-store-page">
    <section className="auth-card create-store-card">
      <button type="button" className="text-action" onClick={() => navigate(hasOwnerBusinesses ? "/dashboard/owner" : "/")}><ArrowLeft size={15} /> {hasOwnerBusinesses ? "Back to dashboard" : "Back to login"}</button>
      <div className="auth-brand"><div className="brand-mark">ST</div><div><strong>{hasOwnerBusinesses ? "Add a business" : "Register your first business"}</strong><span>{account?.profile.name || "Your StoreTally account"}</span></div></div>
      <p className="auth-intro">Each business has its own inventory, team, sales, attendance, and reports.</p>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label className="auth-label">Business name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. CJ Love Boutique" /></label>
        <label className="auth-label">Business category<select required value={category} onChange={(event) => setCategory(event.target.value)}><option value="" disabled>Select a category</option>{businessCategories.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="auth-label">Business phone number<input required type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Business contact number" /></label>
        <label className="auth-label">Business address<textarea required value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Street, market, city, and state" /></label>
        <div className="business-logo-picker">
          <input ref={logoRef} className="hidden-input" type="file" accept="image/*" onChange={(event) => { selectLogo(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
          {logo ? <img src={logo} alt="Business logo preview" /> : <span><ImagePlus size={20} /></span>}
          <div><strong>Business logo</strong><small>Optional · PNG, JPG, or WebP (max 3 MB)</small></div>
          <button type="button" className="outline-button" onClick={() => logoRef.current?.click()}>{logo ? "Change" : "Upload"}</button>
        </div>
        <button type="submit" className="primary-button full-button" disabled={busy || !account}><Plus size={16} /> {busy ? "Registering…" : hasOwnerBusinesses ? "Add business" : "Create business"}</button>
      </form>
    </section>
  </main>;
}
