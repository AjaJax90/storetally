import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Box, Camera, Check, Clock3, FileText, Image as ImageIcon, LogOut, Plus, Search, ShoppingBag } from "lucide-react";
import { getStaffApplicationForUser, listStaff, loadAccount, loadCloudRows, loadMemberPermissions, signOut, supabase, upsertCloudRows, uploadProof, type CloudStore, type StaffPermissions, type StoreStaff } from "@/lib/supabase";
import { dashboardPathForRole, type BusinessRole } from "@/lib/roleAccess";
import CustomerActionSheet, { CustomerActionCard, type CustomerInquiry, type CustomerSale } from "@/components/CustomerActionCard";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { trpc } from "@/lib/trpc";

type Tab = "today" | "inventory" | "inquiries" | "visual" | "report";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS" | "Debt"; staff: string; staff_id?: string; inventory_id?: string; customer?: string; phone?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = CustomerInquiry & { sale_id?: string };
type StatusRow = { id: string; store_id: string; staff_id: string; status: "on_duty" | "on_break" | "off_duty" | "absent"; created_at: string; cash_handled?: number | null };

const today = () => new Date().toISOString().slice(0, 10);
const naira = (value: number, currencyCode = "NGN") => new Intl.NumberFormat("en-NG", { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(Number(value || 0));
const defaultPermissions: StaffPermissions = { can_add_inventory: false, can_record_sales: false, can_view_reports: false };
const demoDefaultPermissions: StaffPermissions = { can_add_inventory: true, can_record_sales: true, can_view_reports: false };

export default function StaffDashboard() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>("today");
  const [store, setStore] = useState<CloudStore>();
  const [staff, setStaff] = useState<StoreStaff>();
  const [profileName, setProfileName] = useState("Staff");
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [statuses, setStatuses] = useState<StatusRow[]>([]);
  const [actionOpen, setActionOpen] = useState(false);
  const [staffPermissions, setStaffPermissions] = useState(defaultPermissions);

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        const demo = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as {
          user?: { id?: string; name?: string; email?: string; role?: BusinessRole };
          store?: { id?: string; name?: string; location?: string; store_phone?: string; description?: string; currency_code?: string; owner_phone?: string };
        } | null;
        if (demo?.user?.role !== "staff" || !demo.store?.id) return navigate(dashboardPathForRole(demo?.user?.role) || "/");
        const selected: CloudStore = {
          id: demo.store.id,
          name: demo.store.name || "Store",
          location: demo.store.location || "",
          store_phone: demo.store.store_phone,
          description: demo.store.description,
          currency_code: demo.store.currency_code || "NGN",
          owner_phone: demo.store.owner_phone,
          role: "staff",
        };
        const person: StoreStaff = {
          id: demo.user.id || "demo-staff",
          store_id: selected.id,
          staff_code: "DEMO",
          name: demo.user.name || "Staff",
          email: demo.user.email,
          active: true,
        };
        setStore(selected);
        setStaff(person);
        setProfileName(person.name);
        setSales(JSON.parse(localStorage.getItem(`storetally-${selected.id}-sales`) || "[]") as Sale[]);
        setProducts(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inventory`) || "[]") as Product[]);
        setInquiries(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inquiries`) || "[]") as Inquiry[]);
        const demoSettings = JSON.parse(localStorage.getItem(`storetally-${selected.id}-settings`) || "null") as { staff_permissions?: StaffPermissions } | null;
        setStaffPermissions({ ...demoDefaultPermissions, ...demoSettings?.staff_permissions });
        return;
      }
      const auth = await supabase.auth.getUser();
      if (!auth.data.user) return navigate("/");
      const account = await loadAccount(auth.data.user);
      const preferredId = localStorage.getItem("current_store_id");
      const selected = account.stores.find((item) => item.id === preferredId && item.role === "staff")
        || account.stores.find((item) => item.role === "staff")
        || account.stores[0];
      if (!selected) return navigate("/");
      if (selected.role !== "staff") return navigate(dashboardPathForRole(selected.role) || "/");
      const application = await getStaffApplicationForUser(auth.data.user.id);
      if (application?.store_id === selected.id && application.status !== "approved") return navigate("/");
      setStore(selected); setProfileName(account.profile.name);
      const staffRows = await listStaff(selected.id);
      const person = staffRows.find((row) => row.auth_user_id === auth.data.user!.id);
      if (!person?.active) return navigate("/");
      setStaff(person);
      setStaffPermissions(await loadMemberPermissions(selected.id, auth.data.user.id));
      await refresh(selected.id);
    })();
  }, [navigate]);

  const refresh = async (storeId: string) => {
    const [saleRows, inventoryRows, inquiryRows, statusRows] = await Promise.all([
      loadCloudRows<Sale>("sales", storeId),
      loadCloudRows<Product>("inventory", storeId),
      loadCloudRows<Inquiry>("inquiries", storeId).catch(() => []),
      supabase!.from("staff_status_logs").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).then(({ data }) => data || []),
    ]);
    setSales(saleRows); setProducts(inventoryRows); setInquiries(inquiryRows); setStatuses(statusRows as StatusRow[]);
  };

  const mySales = useMemo(() => sales.filter((sale) => sale.date === today() && (sale.staff_id === staff?.id || sale.staff === profileName)), [sales, staff, profileName]);
  const myStatus = statuses.find((row) => (row as any).staff_id === staff?.id)?.status || "off_duty";
  const statusLabel = myStatus === "on_duty" ? "On Duty" : myStatus === "on_break" ? "On Break" : myStatus === "absent" ? "Absent" : "Off Duty";

  const logStatus = async (status: StatusRow["status"], cash?: number) => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    const row = { store_id: store.id, staff_id: staff.id, status, cash_handled: cash || null };
    if (!supabase) {
      const demoRow = { ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() };
      const next = [demoRow, ...statuses];
      setStatuses(next);
      localStorage.setItem(`storetally-${store.id}-statuses`, JSON.stringify(next));
      return;
    }
    const { error } = await supabase.from("staff_status_logs").insert(row);
    if (error) throw error;
    await refresh(store.id);
  };
  const checkOut = async () => {
    const cash = window.prompt("Cash you handled today? (optional)");
    await logStatus("off_duty", cash ? Number(cash) : undefined);
    toast.success("Checked out");
  };
  const saveCustomerInquiry = async (inquiry: CustomerInquiry) => {
    if (!store) throw new Error("Store session is unavailable.");
    if (supabase) await upsertCloudRows("inquiries", store.id, [inquiry]);
    else localStorage.setItem(`storetally-${store.id}-inquiries`, JSON.stringify([inquiry, ...inquiries]));
    setInquiries((rows) => [inquiry, ...rows]);
  };
  const saveCustomerSale = async (sale: CustomerSale) => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    if (!staffPermissions.can_record_sales) throw new Error("Your owner has disabled sales recording for staff.");
    const product = products.find((item) => item.id === sale.inventory_id);
    if (!product || product.quantity < sale.quantity) throw new Error("This item no longer has enough stock. Refresh and try again.");
    const savedSale = { ...sale, staff: staff.name, staff_id: staff.id };
    const updatedProduct = { ...product, quantity: product.quantity - sale.quantity };
    if (supabase) {
      await upsertCloudRows("sales", store.id, [savedSale]);
      await upsertCloudRows("inventory", store.id, [updatedProduct]);
    } else {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([savedSale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(products.map((item) => item.id === product.id ? updatedProduct : item)));
    }
    setSales((rows) => [savedSale, ...rows]);
    setProducts((rows) => rows.map((item) => item.id === product.id ? updatedProduct : item));
  };

  if (!store || !staff) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading staff dashboard…</p></section></main>;
  return <main className="dashboard-shell">
    <header className="dashboard-header"><div><p className="eyebrow">STAFF DASHBOARD</p><h1>{store.name}</h1></div><button className="icon-button" title="Sign out" onClick={async () => { await signOut(); localStorage.removeItem("storetally_current_session"); localStorage.removeItem("current_store_id"); navigate("/"); }}><LogOut size={18} /></button></header>
    <nav className="dashboard-tabs">{([
      ["today", Clock3, "My Today"], ["inventory", Box, "Inventory"], ["inquiries", ShoppingBag, "Inquiries"], ["visual", Camera, "Visual Check"],
    ] as const).map(([id, Icon, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={16} /><span>{label}</span></button>)}
      {staffPermissions.can_view_reports && <button className={tab === "report" ? "active" : ""} onClick={() => setTab("report")}><FileText size={16} /><span>Reports</span></button>}
    </nav>
    <div className="dashboard-content">
      {tab === "today" && <section>
        <div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString()}</p><h1>Hello, {profileName}</h1></div></div>
        <div className="metric-grid"><div className="metric-card"><span>MY SALES TODAY</span><strong>{naira(mySales.reduce((sum, row) => sum + row.amount, 0), store.currency_code || "NGN")}</strong></div><div className="metric-card"><span>MY ITEMS SOLD</span><strong>{mySales.reduce((sum, row) => sum + row.quantity, 0)}</strong></div><div className="metric-card"><span>MY STATUS</span><strong>{statusLabel}</strong></div></div>
        <CustomerActionCard onOpen={() => setActionOpen(true)} />
        <section className="panel"><div className="panel-head"><h2>Shift status</h2><span>{statusLabel}</span></div>{myStatus === "off_duty" || myStatus === "absent" ? <button className="primary-button full-button" onClick={() => void logStatus("on_duty").catch((error) => toast.error(error.message))}>Check In - Start Duty</button> : <div className="button-row"><button className="outline-button" onClick={() => void logStatus("on_break").catch((error) => toast.error(error.message))}>Go on Break</button><button className="outline-button" onClick={() => void logStatus("on_duty").catch((error) => toast.error(error.message))}>Back from Break</button><button className="primary-button" onClick={() => void checkOut().catch((error) => toast.error(error.message))}>Check Out - End Duty</button></div>}</section>
        {staffPermissions.can_record_sales
          ? <StaffSale store={store} staff={staff} profileName={profileName} products={products} onSaved={async (sale) => { if (supabase) { await upsertCloudRows("sales", store.id, [sale]); await refresh(store.id); } else { const next = [sale, ...sales]; setSales(next); localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify(next)); } }} />
          : <section className="panel"><h2>Record Sale</h2><p className="muted">Your owner has disabled sales recording for staff.</p></section>}
        <button className="primary-button full-button" onClick={async () => { try { const ids = await loadCloudRows<Sale>("sales", store.id); const expected = ids.filter((row) => row.date === today()).reduce((sum, row) => sum + row.amount, 0); const cash = window.prompt(`Cash Counted (${store.currency_code || "NGN"})`) || "0"; await supabase!.from("eod_reconciliations").upsert({ store_id: store.id, date: today(), staff_id: staff.id, expected_total: expected, cash_counted: Number(cash), transfer_total: 0, pos_total: 0, variance: Number(cash) - ids.filter((row) => row.date === today() && row.payment === "Cash").reduce((sum, row) => sum + row.amount, 0), notes: "" }, { onConflict: "store_id,date" }); toast.success("End of day saved"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save EOD"); } }}><Check size={16} /> End of Day</button>
      </section>}
      {tab === "inventory" && <StaffInventory store={store} staff={staff} products={products} setProducts={setProducts} canAddInventory={staffPermissions.can_add_inventory} />}
      {tab === "inquiries" && <StaffInquiries inquiries={inquiries} onOpenAction={() => setActionOpen(true)} />}
      {tab === "visual" && <VisualCheck store={store} staff={staff} />}
      {tab === "report" && staffPermissions.can_view_reports && <StaffReports sales={sales} currencyCode={store.currency_code || "NGN"} />}
    </div>
    {actionOpen && <CustomerActionSheet onClose={() => setActionOpen(false)} store={store} staffName={staff.name} staffId={staff.id} products={products} onSaveInquiry={saveCustomerInquiry} onSaveSale={saveCustomerSale} allowSale={staffPermissions.can_record_sales} />}
  </main>;
}

function StaffSale({ store, staff, profileName, products, onSaved }: { store: CloudStore; staff: StoreStaff; profileName: string; products: Product[]; onSaved: (sale: Sale) => Promise<void> }) {
  const [itemId, setItemId] = useState(""); const [qty, setQty] = useState(1); const [price, setPrice] = useState(""); const [payment, setPayment] = useState<Sale["payment"]>("Cash");
  const selected = products.find((item) => item.id === itemId);
  return <section className="panel"><div className="panel-head"><h2>Record Sale</h2></div><div className="form-grid"><select value={itemId} onChange={(e) => { setItemId(e.target.value); setPrice(String(products.find((item) => item.id === e.target.value)?.price || 0)); }}><option value="">Select item</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} /><input type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} /><select value={payment} onChange={(e) => setPayment(e.target.value as Sale["payment"])}><option>Cash</option><option>Transfer</option><option>POS</option></select><button className="primary-button" disabled={!selected} onClick={() => void onSaved({ id: crypto.randomUUID(), date: today(), item: selected!.name, quantity: qty, amount: Number(price) * qty, payment, staff: profileName, staff_id: staff.id }).then(() => toast.success("Sale recorded"))}>Save Sale</button></div></section>;
}

function StaffReports({ sales, currencyCode }: { sales: Sale[]; currencyCode: string }) {
  const dates = [...new Set(sales.map((sale) => sale.date))].sort().reverse();
  return <><div className="page-heading"><div><p className="eyebrow">REPORTS</p><h1>Store sales</h1></div></div><section className="panel"><h2>Daily sales</h2>{dates.length ? dates.map((date) => {
    const rows = sales.filter((sale) => sale.date === date);
    return <div className="grow-row" key={date}><strong>{date}</strong><span>{rows.length} sales · {naira(rows.reduce((total, row) => total + row.amount, 0), currencyCode)}</span></div>;
  }) : <p className="muted">No sales recorded yet.</p>}</section></>;
}

function StaffInventory({ store, staff, products, setProducts, canAddInventory }: { store: CloudStore; staff: StoreStaff; products: Product[]; setProducts: (updater: Product[] | ((prev: Product[]) => Product[])) => void; canAddInventory: boolean }) {
  const [photo, setPhoto] = useState(""); const [search, setSearch] = useState(""); const [mode, setMode] = useState<"shelf" | "individual">("shelf"); const [aiBusy, setAiBusy] = useState(false); const [form, setForm] = useState({ name: "", category: "Dress", size: "", colour: "", price: "", qty: "1", sku: "", location: "", notes: "" });
  const analyzeClothing = trpc.inventory.analyzeClothing.useMutation();
  const savePhoto = async (file?: File) => {
    if (!file) return;
    if (!canAddInventory) return toast.error("Your owner has disabled inventory updates for staff.");
    setAiBusy(true);
    setPhoto("");
    try {
      const prepared = await compressInventoryPhoto(file);
      const url = supabase ? await uploadProof(store.id, prepared, "inventory") : URL.createObjectURL(prepared);
      setPhoto(url);
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected image."));
        reader.onerror = () => reject(reader.error || new Error("Could not read the selected image."));
        reader.readAsDataURL(prepared);
      });
      const suggestion = await analyzeClothing.mutateAsync({ imageDataUrl, mode });
      setForm((old) => ({ ...old, name: suggestion.name, category: suggestion.category, size: suggestion.size === "Unknown" ? "" : suggestion.size, colour: suggestion.colour === "Unknown" ? "" : suggestion.colour, qty: String(mode === "shelf" ? suggestion.quantity : 1), notes: suggestion.notes }));
      toast.success("AI suggestions ready", { description: "Review and correct the fields before saving." });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The AI service is unavailable. You can enter the item details manually.";
      toast.error(message.includes("Photo is too large") ? message : "Could not analyze this photo", { description: message.includes("Photo is too large") ? undefined : message });
    } finally {
      setAiBusy(false);
    }
  };
  const save = async () => { if (!canAddInventory) return toast.error("Your owner has disabled inventory updates for staff."); if (!form.name.trim()) return toast.error("Item name is required"); const item = { id: crypto.randomUUID(), name: form.name, category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staff.name }; if (supabase) await upsertCloudRows("inventory", store.id, [item]); else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...products])); setProducts((old) => [item, ...old]); toast.success("Item added - owner can see it now"); };
  const list = products.filter((item) => !search || `${item.name} ${item.colour} ${item.sku}`.toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-heading"><div><p className="eyebrow">INVENTORY</p><h1>AI Powered Snap</h1></div></div>{!canAddInventory && <section className="panel"><p className="muted">Your owner has disabled inventory updates for staff.</p></section>}<div className="mode-toggle"><button type="button" className={mode === "shelf" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("shelf")}><Camera size={16} /> Shelf Snap</button><button type="button" className={mode === "individual" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("individual")}><Box size={16} /> Individual Snap</button></div><section className="panel"><label className="upload-box"><input type="file" accept="image/*" capture="environment" disabled={aiBusy || !canAddInventory} onChange={(e) => { void savePhoto(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} /><Camera size={22} /><strong>{aiBusy ? "Preparing photo and analyzing…" : "Take or upload photo"}</strong><small>{aiBusy ? "Large photos are resized before analysis" : "AI suggests name, category, colour and size"}</small></label>{photo && <img className="photo-preview" src={photo} alt="Detected item" />}<div className="form-grid">{([["name","Name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling Price"],["qty","Qty"],["sku","SKU"],["location","Shelf Location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{label}</span><input disabled={!canAddInventory} type={["price","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div><button className="primary-button full-button" disabled={!canAddInventory} onClick={() => void save()}><Check size={15} /> Save Item</button></section><section className="panel"><div className="history-search"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search inventory" /></div>{list.map((item) => <div className="inventory-row" key={item.id}>{item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><small>{item.size} · {item.colour} · {naira(item.price, store.currency_code || "NGN")} · Qty {item.quantity}</small>{item.added_by && <small>Added by {item.added_by}</small>}</div></div>)}</section></>;
}

function StaffInquiries({ inquiries, onOpenAction }: { inquiries: Inquiry[]; onOpenAction: () => void }) {
  const [filter, setFilter] = useState("Open");
  const list = inquiries.filter((row) => filter === "All" || row.status === filter);
  return <><div className="page-heading"><div><p className="eyebrow">CARD B</p><h1>Inquiries</h1></div></div><CustomerActionCard onOpen={onOpenAction} /><section className="panel"><div className="filter-row"><button className={filter === "Open" ? "active" : ""} onClick={() => setFilter("Open")}>Open</button><button className={filter === "Sold" ? "active" : ""} onClick={() => setFilter("Sold")}>Sold</button><button className={filter === "All" ? "active" : ""} onClick={() => setFilter("All")}>All</button></div>{list.length ? list.map((row) => <div className="grow-row" key={row.id}><div><strong>{row.item || row.what_asked}</strong><small>{row.customer_name || "Customer"} · {row.note || row.what_asked}</small></div><span className="status">{row.status}</span></div>) : <p className="muted">No inquiries in this view.</p>}</section></>;
}

function VisualCheck({ store, staff }: { store: CloudStore; staff: StoreStaff }) {
  const [location, setLocation] = useState("Front Display"); const [beforePhoto, setBeforePhoto] = useState(""); const [afterPhoto, setAfterPhoto] = useState("");
  const photo = async (file: File | undefined, kind: "before" | "after") => { if (!file) return; const url = await uploadProof(store.id, file, "visual_checks"); kind === "before" ? setBeforePhoto(url) : setAfterPhoto(url); };
  const save = async () => { if (!supabase) return; const { error } = await supabase.from("visual_checks").insert({ store_id: store.id, staff_id: staff.id, location, before_photo: beforePhoto || null, after_photo: afterPhoto || null, before_at: beforePhoto ? new Date().toISOString() : null, after_at: afterPhoto ? new Date().toISOString() : null, status: beforePhoto && afterPhoto ? "done" : "missing" }); if (error) throw error; toast.success("Visual check saved"); };
  return <><div className="page-heading"><div><p className="eyebrow">ACCOUNTABILITY</p><h1>Visual Check</h1></div></div><section className="panel"><label><span>Location</span><select value={location} onChange={(e) => setLocation(e.target.value)}>{["Front Display","Main Rail","Counter","Window","Shelf 1"].map((item) => <option key={item}>{item}</option>)}</select></label><div className="button-row"><label className="outline-button"><input className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(e) => void photo(e.target.files?.[0], "before")} /><Camera size={15} /> Before Photo</label><label className="outline-button"><input className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(e) => void photo(e.target.files?.[0], "after")} /><ImageIcon size={15} /> After Photo</label></div>{beforePhoto && <img className="photo-preview" src={beforePhoto} alt="Before" />}{afterPhoto && <img className="photo-preview" src={afterPhoto} alt="After" />}<button className="primary-button full-button" onClick={() => void save().catch((error) => toast.error(error.message))}>Save Visual Check</button></section></>;
}
