import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { BarChart3, Box, Camera, Check, Clock3, FileText, LogOut, Megaphone, Plus, Search, Settings, ShoppingBag, Trash2, UserRound, UsersRound } from "lucide-react";
import { listStaff, listStaffApplications, loadAccount, loadCloudRows, reviewStaffApplication, signOut, supabase, upsertCloudRows, updateStore, uploadProof, type CloudStore, type StaffApplication, type StoreStaff } from "@/lib/supabase";
import CustomerActionSheet, { CustomerActionCard, type CustomerInquiry, type CustomerSale } from "@/components/CustomerActionCard";
import { trpc } from "@/lib/trpc";

type Tab = "today" | "inventory" | "staff" | "grow" | "report";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS" | "Debt"; staff?: string; staff_id?: string; customer?: string; phone?: string; inventory_id?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; costPrice?: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = CustomerInquiry & { sale_id?: string };
type StatusRow = { id: string; store_id: string; staff_id: string; status: "on_duty" | "on_break" | "off_duty" | "absent"; cash_handled?: number | null; created_at: string };

const naira = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG")}`;
const today = () => new Date().toISOString().slice(0, 10);

export default function OwnerDashboard() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>("today");
  const [store, setStore] = useState<CloudStore>();
  const [userName, setUserName] = useState("Owner");
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [staff, setStaff] = useState<StoreStaff[]>([]);
  const [applications, setApplications] = useState<StaffApplication[]>([]);
  const [statuses, setStatuses] = useState<StatusRow[]>([]);
  const [eod, setEod] = useState<Record<string, unknown>[]>([]);
  const [actionOpen, setActionOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsName, setSettingsName] = useState("");
  const [settingsLocation, setSettingsLocation] = useState("");
  const [settingsPhone, setSettingsPhone] = useState("");

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as { user?: { name?: string; role?: "owner" | "staff" }; store?: any } | null;
        if (!session?.store) return navigate("/");
        const selected: CloudStore = {
          id: session.store.id,
          name: session.store.name,
          location: session.store.location,
          logo_base64: session.store.logo_base64,
          owner_phone: session.store.owner_phone,
          owner_user_id: session.store.owner_user_id,
          role: "owner",
        };
        setStore(selected);
        setUserName(session.user?.name || "Owner");
        setSales(JSON.parse(localStorage.getItem(`storetally-${selected.id}-sales`) || "[]"));
        setProducts(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inventory`) || "[]"));
        setInquiries(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inquiries`) || "[]"));
        return;
      }
      const auth = await supabase.auth.getUser();
      if (!auth.data.user) return navigate("/");
      const account = await loadAccount(auth.data.user);
      const selected = account.stores.find((item) => item.role === "owner") || account.stores[0];
      if (!selected || selected.role !== "owner") return navigate("/dashboard/staff");
      setStore(selected); setUserName(account.profile.name);
      await refresh(selected.id);
      const channel = supabase.channel(`owner-${selected.id}`).on("postgres_changes", { event: "*", schema: "public", table: "sales", filter: `store_id=eq.${selected.id}` }, () => void refresh(selected.id)).subscribe();
      return () => { void supabase?.removeChannel(channel); };
    })();
  }, [navigate]);

  const refresh = async (storeId: string) => {
    const [salesRows, inventoryRows, inquiryRows, staffRows, apps, statusRows, eodRows] = await Promise.all([
      loadCloudRows<Sale>("sales", storeId),
      loadCloudRows<Product>("inventory", storeId),
      loadCloudRows<Inquiry>("inquiries", storeId).catch(() => []),
      listStaff(storeId).catch(() => []),
      listStaffApplications(storeId).catch(() => []),
      supabase ? supabase.from("staff_status_logs").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).then(({ data }) => data || []) : Promise.resolve([]),
      supabase ? supabase.from("eod_reconciliations").select("*").eq("store_id", storeId).order("date", { ascending: false }).then(({ data }) => data || []) : Promise.resolve([]),
    ]);
    setSales(salesRows); setProducts(inventoryRows); setInquiries(inquiryRows); setStaff(staffRows); setApplications(apps); setStatuses(statusRows as StatusRow[]); setEod(eodRows);
  };

  const todaySales = useMemo(() => sales.filter((sale) => sale.date === today()), [sales]);
  const salesTotal = todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
  const itemsSold = todaySales.reduce((sum, sale) => sum + Number(sale.quantity || 0), 0);
  const inquiriesToday = inquiries.filter((item) => item.created_at?.slice(0, 10) === today()).length;
  const latestStatus = (staffId: string) => statuses.find((row) => row.staff_id === staffId);
  const pendingCount = applications.filter((item) => item.status === "pending").length;
  const openSettings = () => {
    if (!store) return;
    setSettingsName(store.name);
    setSettingsLocation(store.location);
    setSettingsPhone(store.owner_phone || "");
    setSettingsOpen(true);
  };
  const saveSettings = async () => {
    if (!store) return;
    const patch = { name: settingsName.trim(), location: settingsLocation.trim(), owner_phone: settingsPhone.trim() };
    if (!patch.name || !patch.location) return toast.error("Store name and location are required");
    try {
      if (supabase) {
        await updateStore(store.id, patch);
      } else {
        const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as { store?: CloudStore } | null;
        if (session?.store) localStorage.setItem("storetally_current_session", JSON.stringify({ ...session, store: { ...session.store, ...patch } }));
      }
      setStore({ ...store, ...patch });
      setSettingsOpen(false);
      toast.success("Store settings saved");
    } catch (error) {
      toast.error("Could not save settings", { description: error instanceof Error ? error.message : "Try again." });
    }
  };

  const saveSale = async (item: Product, qty: number, price: number, payment: Sale["payment"]) => {
    if (!store || !item) return;
    const sale: Sale = { id: crypto.randomUUID(), date: today(), item: item.name, quantity: qty, amount: price * qty, payment, staff: userName };
    await upsertCloudRows("sales", store.id, [sale]);
    await upsertCloudRows("inventory", store.id, products.map((row) => row.id === item.id ? { ...row, quantity: Math.max(0, row.quantity - qty) } : row));
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => rows.map((row) => row.id === item.id ? { ...row, quantity: Math.max(0, row.quantity - qty) } : row));
    toast.success("Sale recorded");
  };

  const saveCustomerInquiry = async (inquiry: CustomerInquiry) => {
    if (supabase) await upsertCloudRows("inquiries", store!.id, [inquiry]);
    else localStorage.setItem(`storetally-${store!.id}-inquiries`, JSON.stringify([inquiry, ...inquiries]));
    setInquiries((rows) => [inquiry, ...rows]);
  };
  const saveCustomerSale = async (sale: CustomerSale) => {
    const product = products.find((item) => item.id === sale.inventory_id);
    if (!product || product.quantity < sale.quantity) throw new Error("This item no longer has enough stock. Refresh and try again.");
    const updatedProduct = { ...product, quantity: product.quantity - sale.quantity };
    if (supabase) {
      await upsertCloudRows("sales", store!.id, [sale]);
      await upsertCloudRows("inventory", store!.id, [updatedProduct]);
    } else {
      localStorage.setItem(`storetally-${store!.id}-sales`, JSON.stringify([sale, ...sales]));
      localStorage.setItem(`storetally-${store!.id}-inventory`, JSON.stringify(products.map((item) => item.id === product.id ? updatedProduct : item)));
    }
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => rows.map((item) => item.id === product.id ? updatedProduct : item));
  };

  const renderToday = () => <Today ownerName={userName} salesTotal={salesTotal} itemsSold={itemsSold} inquiriesToday={inquiriesToday} staff={staff} latestStatus={latestStatus} products={products} onSaveSale={saveSale} onOpenCustomerAction={() => setActionOpen(true)} onRefresh={() => store && void refresh(store.id)} store={store!} staffCount={staff.length} />;

  if (!store) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading owner dashboard…</p></section></main>;
  return <main className="dashboard-shell">
    <header className="dashboard-header"><div><p className="eyebrow">OWNER DASHBOARD</p><h1>{store.name}</h1></div><div className="header-actions"><button type="button" className="icon-button dashboard-settings-button" title="Owner settings" aria-label="Open settings" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={openSettings}><Settings size={18} /></button><button type="button" className="icon-button" title="Sign out" aria-label="Sign out" onClick={async () => { await signOut(); localStorage.removeItem("storetally_current_session"); localStorage.removeItem("current_store_id"); navigate("/"); }}><LogOut size={18} /></button></div></header>
    <nav className="dashboard-tabs">{([
      ["today", Clock3, "Today"], ["inventory", Box, "Inventory"], ["staff", UsersRound, "Staff"], ["grow", Megaphone, "Grow"], ["report", FileText, "Report"],
    ] as const).map(([id, Icon, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={16} /><span>{label}{id === "staff" && pendingCount > 0 ? ` ${pendingCount}` : ""}</span></button>)}</nav>
    <div className="dashboard-content">
      {tab === "today" && renderToday()}
      {tab === "inventory" && <Inventory owner store={store} products={products} setProducts={setProducts} staffName={userName} />}
      {tab === "staff" && <OwnerStaff store={store} staff={staff} applications={applications} statuses={statuses} onReview={async (app, status) => { await reviewStaffApplication(app, status, store.owner_user_id || ""); await refresh(store.id); }} />}
      {tab === "grow" && <Grow sales={sales} inquiries={inquiries} products={products} />}
      {tab === "report" && <Report sales={sales} staff={staff} statuses={statuses} inquiries={inquiries} products={products} eod={eod} />}
    </div>
    {actionOpen && <CustomerActionSheet onClose={() => setActionOpen(false)} store={store} staffName={userName} products={products} onSaveInquiry={saveCustomerInquiry} onSaveSale={saveCustomerSale} />}
    {settingsOpen && <div className="modal-layer" onKeyDown={(event) => { if (event.key === "Escape") setSettingsOpen(false); }}>
      <button type="button" className="sheet-backdrop" aria-label="Close settings" onClick={() => setSettingsOpen(false)} />
      <section className="settings-sheet" role="dialog" aria-modal="true" aria-labelledby="owner-settings-title" style={{ maxHeight: "88vh", overflowY: "auto" }}>
        <div className="sheet-header"><div><p className="eyebrow">OWNER SETTINGS</p><h2 id="owner-settings-title">Store profile</h2></div><button type="button" className="icon-button" aria-label="Close settings" onClick={() => setSettingsOpen(false)}>×</button></div>
        <label className="auth-label">Store name<input value={settingsName} onChange={(event) => setSettingsName(event.target.value)} /></label>
        <label className="auth-label">Location<input value={settingsLocation} onChange={(event) => setSettingsLocation(event.target.value)} /></label>
        <label className="auth-label">Phone<input type="tel" value={settingsPhone} onChange={(event) => setSettingsPhone(event.target.value)} /></label>
        <button type="button" className="primary-button full-button" onClick={() => void saveSettings()}>Save settings</button>
      </section>
    </div>}
  </main>;
}

function Today({ ownerName, salesTotal, itemsSold, inquiriesToday, staff, latestStatus, products, onSaveSale, onOpenCustomerAction, onRefresh, store, staffCount }: {
  ownerName: string; salesTotal: number; itemsSold: number; inquiriesToday: number; staff: StoreStaff[];
  latestStatus: (id: string) => StatusRow | undefined; products: Product[]; onSaveSale: (item: Product, qty: number, price: number, payment: Sale["payment"]) => Promise<void>;
  onOpenCustomerAction: () => void; onRefresh: () => void; store: CloudStore; staffCount: number;
}) {
  const [saleOpen, setSaleOpen] = useState(false);
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [payment, setPayment] = useState<Sale["payment"]>("Cash");
  const chosen = products.find((item) => item.id === itemId);
  const [visual, setVisual] = useState<any[]>([]);
  useEffect(() => { if (!supabase) return; void supabase.from("visual_checks").select("*").eq("store_id", store.id).order("created_at", { ascending: false }).then(({ data }) => setVisual(data || [])); }, [store.id]);
  const submitSale = async () => { if (!chosen) return toast.error("Select an item"); const salePrice = Number(price || chosen.price); await onSaveSale(chosen, qty, salePrice, payment); setSaleOpen(false); };
  return <>
    <div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString()}</p><h1>Good day, {ownerName}</h1></div><button className="outline-button" onClick={onRefresh}>Sync</button></div>
    <div className="metric-grid">
      <div className="metric-card"><span>SALES TODAY</span><strong>{naira(salesTotal)}</strong></div>
      <div className="metric-card"><span>ITEMS SOLD TODAY</span><strong>{itemsSold}</strong></div>
      <div className="metric-card"><span>HOURS OPEN TODAY</span><strong>{new Date().getHours() - 8}h</strong></div>
      <div className="metric-card"><span>CASH VARIANCE</span><strong>₦0</strong><small>Until EOD is done</small></div>
    </div>
    <section className="panel"><div className="panel-head"><h2>Staff live status</h2><span>{staffCount} staff</span></div>{staff.length ? staff.map((person) => { const latest = latestStatus(person.id); const status = latest?.status || (person.active ? "on_duty" : "off_duty"); return <div className="person-row" key={person.id}><div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div><div><strong>{person.name}</strong><small>{status === "on_duty" ? "On Duty" : status === "on_break" ? "On Break" : status === "absent" ? "Absent" : "Off Duty"}{latest ? ` since ${new Date(latest.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</small></div><span className={`status ${status}`}>{status.replace("_", " ")}</span></div>; }) : <Empty action="Invite staff in Staff tab" />}</section>
    <CustomerActionCard onOpen={onOpenCustomerAction} />
    <section className="panel"><div className="panel-head"><h2>Card B Inquiries</h2><span>{inquiriesToday} today</span></div>{inquiriesToday ? <p className="muted">Customer questions are ready to follow up in Grow.</p> : <Empty action="Log a customer question or record a sale with Card B" />}</section>
    <section className="panel"><div className="panel-head"><h2>Record Sale</h2><button className="primary-button" onClick={() => setSaleOpen(true)}><Plus size={15} /> New Sale</button></div>{saleOpen && <div className="form-grid"><select value={itemId} onChange={(e) => { const item = products.find((row) => row.id === e.target.value); setItemId(e.target.value); setPrice(String(item?.price || 0)); }}>{["", ...products].map((item) => typeof item === "string" ? <option key="" value="">Select item</option> : <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} placeholder="Qty" /><input type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" /><select value={payment} onChange={(e) => setPayment(e.target.value as Sale["payment"])}><option>Cash</option><option>Transfer</option><option>POS</option></select><button className="primary-button" onClick={() => void submitSale()}>Save Sale</button></div>}</section>
    <section className="panel"><div className="panel-head"><h2>Visual Checks</h2><span>{visual.filter((row) => row.status === "done").length} done</span></div>{visual.length ? visual.slice(0, 6).map((row) => <div className="person-row" key={row.id}><div><strong>{row.location}</strong><small>{new Date(row.created_at).toLocaleTimeString()}</small></div>{row.before_photo && <img className="thumb" src={row.before_photo} alt="Before" />}{row.after_photo && <img className="thumb" src={row.after_photo} alt="After" />}<span className={`status ${row.status}`}>{row.status}</span></div>) : <Empty action="Staff can add visual checks" />}</section>
  </>;
}

function Inventory({ owner, store, products, setProducts, staffName }: { owner: boolean; store: CloudStore; products: Product[]; setProducts: (updater: Product[] | ((prev: Product[]) => Product[])) => void; staffName: string }) {
  const [mode, setMode] = useState<"shelf" | "individual">("shelf");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [photo, setPhoto] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [form, setForm] = useState({ name: "", category: "Dress", size: "", colour: "", price: "", cost: "", qty: "1", sku: "", location: "", notes: "" });
  const analyzeClothing = trpc.inventory.analyzeClothing.useMutation();
  const list = products.filter((item) => (!search || `${item.name} ${item.colour} ${item.sku}`.toLowerCase().includes(search.toLowerCase())) && (category === "All" || item.category === category));
  const inputPhoto = async (file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast.error("Use a JPEG, PNG, or WebP photo for AI analysis.");
    if (file.size > 5 * 1024 * 1024) return toast.error("Image is too large", { description: "Choose a photo smaller than 5 MB." });
    setAiBusy(true);
    setPhoto("");
    try {
      const url = supabase ? await uploadProof(store.id, file) : URL.createObjectURL(file);
      setPhoto(url);
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected image."));
        reader.onerror = () => reject(reader.error || new Error("Could not read the selected image."));
        reader.readAsDataURL(file);
      });
      const suggestion = await analyzeClothing.mutateAsync({ imageDataUrl, mode });
      setForm((old) => ({ ...old, name: suggestion.name, category: suggestion.category, size: suggestion.size === "Unknown" ? "" : suggestion.size, colour: suggestion.colour === "Unknown" ? "" : suggestion.colour, qty: String(mode === "shelf" ? suggestion.quantity : 1), notes: suggestion.notes }));
      toast.success("AI suggestions ready", { description: "Review and correct the fields before saving." });
    } catch (error) {
      toast.error("Could not analyze this photo", { description: error instanceof Error ? error.message : "The AI service is unavailable. You can enter the item details manually." });
    } finally {
      setAiBusy(false);
    }
  };
  const save = async () => { if (!form.name.trim()) return toast.error("Item name is required"); const item: Product = { id: crypto.randomUUID(), name: form.name.trim(), category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), costPrice: owner ? Number(form.cost || 0) : undefined, quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staffName }; const next = [item, ...products]; if (supabase) await upsertCloudRows("inventory", store.id, [item]); else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(next)); setProducts(next); setForm({ name: "", category: "Dress", size: "", colour: "", price: "", cost: "", qty: "1", sku: "", location: "", notes: "" }); setPhoto(""); toast.success("Item saved"); };
  const remove = async (id: string) => { if (!owner) return toast.error("Ask owner to remove this item"); const next = products.filter((item) => item.id !== id); await upsertCloudRows("inventory", store.id, next); setProducts(next); };
  const categories = ["All", ...Array.from(new Set(products.map((item) => item.category || "Other")))];
  return <>
    <div className="page-heading"><div><p className="eyebrow">STOCK CONTROL</p><h1>AI Powered Snap</h1></div></div>
    <div className="mode-toggle"><button type="button" className={mode === "shelf" ? "active" : ""} disabled={aiBusy} onClick={() => setMode("shelf")}><Camera size={16} /> Shelf Snap</button><button type="button" className={mode === "individual" ? "active" : ""} disabled={aiBusy} onClick={() => setMode("individual")}><Box size={16} /> Individual Snap</button></div>
    <section className="panel"><label className="upload-box"><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={aiBusy} onChange={(e) => { void inputPhoto(e.target.files?.[0]); e.currentTarget.value = ""; }} /><Camera size={22} /><strong>{aiBusy ? "Analyzing clothing…" : "Take or upload photo"}</strong><small>{aiBusy ? "AI is identifying visible clothing details" : "AI suggests name, category, colour and size"}</small></label>{photo && <img className="photo-preview" src={photo} alt="Inventory snap" />}
      <div className="form-grid">
        {([["name","Item name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling price"],...(owner ? [["cost","Cost price"] as [string,string]] : []),["qty","Quantity"],["sku","SKU"],["location","Shelf location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{label}</span><input type={["price","cost","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}
        <label className="full"><span>Notes</span><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
      </div><div className="button-row"><button className="primary-button" onClick={() => void save()}><Check size={15} /> Save All</button><button className="outline-button" onClick={() => setForm({ name: "", category: "Dress", size: "", colour: "", price: "", cost: "", qty: "1", sku: "", location: "", notes: "" })}><Plus size={15} /> Add Another</button></div>
    </section>
    <section className="panel"><div className="panel-head"><h2>Inventory list</h2><span>{list.length} items</span></div><div className="filter-row"><label><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search inventory" /></label><select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>{list.length ? list.map((item) => <article className="inventory-row" key={item.id}>{item.image ? <img src={item.image} alt="" /> : <div className="avatar"><Box size={16} /></div>}<div><strong>{item.name}</strong><small>{item.size || "Free Size"} · {item.colour || "Colour"} · {naira(item.price)}</small>{item.quantity <= 3 && <small className="danger">Low stock</small>}</div><div className="qty-controls"><button onClick={() => setProducts(products.map((row) => row.id === item.id ? { ...row, quantity: row.quantity + 1 } : row))}>+</button><b>{item.quantity}</b><button onClick={() => setProducts(products.map((row) => row.id === item.id ? { ...row, quantity: Math.max(0, row.quantity - 1) } : row))}>−</button></div>{owner && <button className="icon-button" title="Delete" onClick={() => void remove(item.id)}><Trash2 size={15} /></button>}</article>) : <Empty action="Take a photo to add the first item" />}</section>
  </>;
}

function OwnerStaff({ store, staff, applications, statuses, onReview }: { store: CloudStore; staff: StoreStaff[]; applications: StaffApplication[]; statuses: StatusRow[]; onReview: (app: StaffApplication, status: "approved" | "rejected") => Promise<void> }) {
  const join = `${window.location.origin}/join`;
  const copy = () => { navigator.clipboard?.writeText(String((store as any).business_join_code || "")); toast.success("Join code copied"); };
  return <>
    <div className="page-heading"><div><p className="eyebrow">TEAM</p><h1>Staff</h1></div><button className="primary-button" onClick={copy}>Invite Staff</button></div>
    <section className="panel"><div className="panel-head"><h2>Join details</h2></div><code>{(store as any).business_join_code || "Join code will appear after migration"}</code><small>{join}</small></section>
    <section className="panel"><div className="panel-head"><h2>Pending approvals</h2><span>{applications.filter((item) => item.status === "pending").length}</span></div>{applications.filter((item) => item.status === "pending").length ? applications.filter((item) => item.status === "pending").map((app) => <div className="person-row" key={app.id}><div className="avatar">{app.name.slice(0, 2).toUpperCase()}</div><div><strong>{app.name}</strong><small>{app.phone || app.email}</small></div><div className="button-row"><button className="primary-button" onClick={() => void onReview(app, "approved")}>Approve</button><button className="outline-button" onClick={() => void onReview(app, "rejected")}>Reject</button></div></div>) : <Empty action="No staff applications waiting" />}</section>
    <section className="panel"><div className="panel-head"><h2>Staff list</h2></div>{staff.length ? staff.map((person) => { const latest = statuses.find((row) => row.staff_id === person.id); return <div className="person-row" key={person.id}><div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div><div><strong>{person.name}</strong><small>{person.phone || "No phone"} · {latest?.status?.replace("_", " ") || "Off duty"}</small></div></div>; }) : <Empty action="Invite staff to join this store" />}</section>
  </>;
}

function Grow({ sales, inquiries, products }: { sales: Sale[]; inquiries: Inquiry[]; products: Product[] }) {
  const totals = new Map<string, number>();
  sales.forEach((sale) => totals.set(sale.item, (totals.get(sale.item) || 0) + sale.quantity));
  const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <><div className="page-heading"><div><p className="eyebrow">GROW</p><h1>Sales intelligence</h1></div></div><section className="panel"><h2>Top selling items this week</h2>{top.length ? top.map(([name, qty]) => <div className="grow-row" key={name}><strong>{name}</strong><b>{qty} sold</b></div>) : <Empty action="Record a sale to see trends" />}</section><section className="panel"><h2>Sales this week vs last week</h2><BarChart3 size={36} /><p className="muted">Calculated from recorded sales dates.</p></section><section className="panel"><h2>Inquiries converted to sales</h2><strong>{inquiries.filter((item) => item.status === "Sold").length}</strong></section><section className="panel tip"><SparkIcon /><div><strong>Restock tip</strong><p>{top[0] ? `Your ${top[0][0]} sell fastest - restock them.` : "Record sales to generate a restock tip."}</p></div></section></>;
}
function SparkIcon() { return <Megaphone size={20} />; }

function Report({ sales, staff, statuses, inquiries, products, eod }: { sales: Sale[]; staff: StoreStaff[]; statuses: StatusRow[]; inquiries: Inquiry[]; products: Product[]; eod: Record<string, unknown>[] }) {
  const dates = [...new Set(sales.map((sale) => sale.date))].sort().reverse();
  return <><div className="page-heading"><div><p className="eyebrow">REPORT</p><h1>Business report</h1></div></div><section className="panel"><h2>Overall daily sales</h2>{dates.length ? dates.map((date) => { const rows = sales.filter((sale) => sale.date === date); const total = rows.reduce((sum, row) => sum + row.amount, 0); const items = rows.reduce((sum, row) => sum + row.quantity, 0); return <div className="grow-row" key={date}><div><strong>{date}</strong><small>{rows.length} orders · {items} items · {naira(total)}</small></div><b>{naira(Number((eod.find((row) => row.date === date) as any)?.variance || 0))}</b></div>; }) : <Empty action="Record a sale to build report history" />}</section><section className="panel"><h2>Sale attendant time and hours</h2>{staff.length ? staff.map((person) => <div className="grow-row" key={person.id}><strong>{person.name}</strong><small>{statuses.filter((row) => row.staff_id === person.id).length} status events</small></div>) : <Empty action="No staff hours logged" />}</section><section className="panel"><h2>Upcoming notifications</h2>{products.filter((item) => item.quantity <= 3).map((item) => <p key={item.id}>Inventory due: {item.name} - qty {item.quantity}</p>)}{inquiries.filter((item) => item.status === "Open").map((item) => <p key={item.id}>Enquiry: {item.what_asked} - open</p>)}{!eod.length && <p>EOD not done: reconciliation history is empty</p>}</section></>;
}
function Empty({ action }: { action: string }) { return <div className="empty-state"><p className="muted">{action}</p></div>; }
