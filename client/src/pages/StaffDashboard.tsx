import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Box, Camera, Check, Clock3, Image as ImageIcon, LogOut, Plus, Search, ShoppingBag } from "lucide-react";
import { listStaff, loadAccount, loadCloudRows, signOut, supabase, upsertCloudRows, uploadProof, type CloudStore, type StoreStaff } from "@/lib/supabase";

type Tab = "today" | "inventory" | "inquiries" | "visual";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS"; staff: string; staff_id?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = { id: string; store_id: string; item: string; customer_name?: string; phone?: string; note?: string; status: "Open" | "Followed Up" | "Sold"; created_at: string; staff: string; sale_id?: string };
type StatusRow = { id: string; status: "on_duty" | "on_break" | "off_duty" | "absent"; created_at: string; cash_handled?: number };

const today = () => new Date().toISOString().slice(0, 10);
const naira = (value: number) => `₦${Number(value || 0).toLocaleString("en-NG")}`;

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

  useEffect(() => {
    void (async () => {
      if (!supabase) return navigate("/");
      const auth = await supabase.auth.getUser();
      if (!auth.data.user) return navigate("/");
      const account = await loadAccount(auth.data.user);
      const selected = account.stores.find((item) => item.role === "staff") || account.stores[0];
      if (!selected || selected.role !== "staff") return navigate("/dashboard/owner");
      setStore(selected); setProfileName(account.profile.name);
      const staffRows = await listStaff(selected.id);
      const person = staffRows.find((row) => row.auth_user_id === auth.data.user!.id);
      if (!person) return navigate("/");
      setStaff(person);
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
    if (!supabase || !store || !staff) return;
    const row = { store_id: store.id, staff_id: staff.id, status, cash_handled: cash || null };
    const { error } = await supabase.from("staff_status_logs").insert(row);
    if (error) throw error;
    await refresh(store.id);
  };
  const checkOut = async () => {
    const cash = window.prompt("Cash you handled today? (optional)");
    await logStatus("off_duty", cash ? Number(cash) : undefined);
    toast.success("Checked out");
  };

  if (!store || !staff) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading staff dashboard…</p></section></main>;
  return <main className="dashboard-shell">
    <header className="dashboard-header"><div><p className="eyebrow">STAFF DASHBOARD</p><h1>{store.name}</h1></div><button className="icon-button" title="Sign out" onClick={async () => { await signOut(); navigate("/"); }}><LogOut size={18} /></button></header>
    <nav className="dashboard-tabs">{([
      ["today", Clock3, "My Today"], ["inventory", Box, "Inventory"], ["inquiries", ShoppingBag, "Inquiries"], ["visual", Camera, "Visual Check"],
    ] as const).map(([id, Icon, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={16} /><span>{label}</span></button>)}</nav>
    <div className="dashboard-content">
      {tab === "today" && <section>
        <div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString()}</p><h1>Hello, {profileName}</h1></div></div>
        <div className="metric-grid"><div className="metric-card"><span>MY SALES TODAY</span><strong>{naira(mySales.reduce((sum, row) => sum + row.amount, 0))}</strong></div><div className="metric-card"><span>MY ITEMS SOLD</span><strong>{mySales.reduce((sum, row) => sum + row.quantity, 0)}</strong></div><div className="metric-card"><span>MY STATUS</span><strong>{statusLabel}</strong></div></div>
        <section className="panel"><div className="panel-head"><h2>Shift status</h2><span>{statusLabel}</span></div>{myStatus === "off_duty" || myStatus === "absent" ? <button className="primary-button full-button" onClick={() => void logStatus("on_duty").catch((error) => toast.error(error.message))}>Check In - Start Duty</button> : <div className="button-row"><button className="outline-button" onClick={() => void logStatus("on_break").catch((error) => toast.error(error.message))}>Go on Break</button><button className="outline-button" onClick={() => void logStatus("on_duty").catch((error) => toast.error(error.message))}>Back from Break</button><button className="primary-button" onClick={() => void checkOut().catch((error) => toast.error(error.message))}>Check Out - End Duty</button></div>}</section>
        <StaffSale store={store} staff={staff} profileName={profileName} products={products} onSaved={async (sale) => { await upsertCloudRows("sales", store.id, [sale]); await refresh(store.id); }} />
        <button className="primary-button full-button" onClick={async () => { try { const ids = await loadCloudRows<Sale>("sales", store.id); const expected = ids.filter((row) => row.date === today()).reduce((sum, row) => sum + row.amount, 0); const cash = window.prompt("Cash Counted (NGN)") || "0"; await supabase!.from("eod_reconciliations").upsert({ store_id: store.id, date: today(), staff_id: staff.id, expected_total: expected, cash_counted: Number(cash), transfer_total: 0, pos_total: 0, variance: Number(cash) - ids.filter((row) => row.date === today() && row.payment === "Cash").reduce((sum, row) => sum + row.amount, 0), notes: "" }, { onConflict: "store_id,date" }); toast.success("End of day saved"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save EOD"); } }}><Check size={16} /> End of Day</button>
      </section>}
      {tab === "inventory" && <StaffInventory store={store} staff={staff} products={products} setProducts={setProducts} />}
      {tab === "inquiries" && <StaffInquiries store={store} staff={profileName} inquiries={inquiries} products={products} onSaved={async (row) => { await upsertCloudRows("inquiries", store.id, [row]); setInquiries((old) => [row, ...old]); }} />}
      {tab === "visual" && <VisualCheck store={store} staff={staff} />}
    </div>
  </main>;
}

function StaffSale({ store, staff, profileName, products, onSaved }: { store: CloudStore; staff: StoreStaff; profileName: string; products: Product[]; onSaved: (sale: Sale) => Promise<void> }) {
  const [itemId, setItemId] = useState(""); const [qty, setQty] = useState(1); const [price, setPrice] = useState(""); const [payment, setPayment] = useState<Sale["payment"]>("Cash");
  const selected = products.find((item) => item.id === itemId);
  return <section className="panel"><div className="panel-head"><h2>Record Sale</h2></div><div className="form-grid"><select value={itemId} onChange={(e) => { setItemId(e.target.value); setPrice(String(products.find((item) => item.id === e.target.value)?.price || 0)); }}><option value="">Select item</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} /><input type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} /><select value={payment} onChange={(e) => setPayment(e.target.value as Sale["payment"])}><option>Cash</option><option>Transfer</option><option>POS</option></select><button className="primary-button" disabled={!selected} onClick={() => void onSaved({ id: crypto.randomUUID(), date: today(), item: selected!.name, quantity: qty, amount: Number(price) * qty, payment, staff: profileName, staff_id: staff.id }).then(() => toast.success("Sale recorded"))}>Save Sale</button></div></section>;
}

function StaffInventory({ store, staff, products, setProducts }: { store: CloudStore; staff: StoreStaff; products: Product[]; setProducts: (updater: Product[] | ((prev: Product[]) => Product[])) => void }) {
  const [photo, setPhoto] = useState(""); const [search, setSearch] = useState(""); const [form, setForm] = useState({ name: "", category: "Dress", size: "", colour: "", price: "", qty: "1", sku: "", location: "", notes: "" });
  const savePhoto = async (file?: File) => { if (!file) return; const url = await uploadProof(store.id, file); setPhoto(url); setForm((old) => ({ ...old, name: "Detected clothing item", size: "M", colour: "Not detected" })); };
  const save = async () => { if (!form.name.trim()) return toast.error("Item name is required"); const item = { id: crypto.randomUUID(), name: form.name, category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staff.name }; await upsertCloudRows("inventory", store.id, [item]); setProducts((old) => [item, ...old]); toast.success("Item added - owner can see it now"); };
  const list = products.filter((item) => !search || `${item.name} ${item.colour} ${item.sku}`.toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-heading"><div><p className="eyebrow">INVENTORY</p><h1>AI Powered Snap</h1></div></div><section className="panel"><label className="upload-box"><input type="file" accept="image/*" capture="environment" onChange={(e) => void savePhoto(e.target.files?.[0])} /><Camera size={22} /><strong>AI Snap</strong><small>Shelf or individual item</small></label>{photo && <img className="photo-preview" src={photo} alt="Detected item" />}<div className="form-grid">{([["name","Name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling Price"],["qty","Qty"],["sku","SKU"],["location","Shelf Location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{label}</span><input type={["price","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div><button className="primary-button full-button" onClick={() => void save()}><Check size={15} /> Save Item</button></section><section className="panel"><div className="history-search"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search inventory" /></div>{list.map((item) => <div className="inventory-row" key={item.id}>{item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><small>{item.size} · {item.colour} · {naira(item.price)} · Qty {item.quantity}</small>{item.added_by && <small>Added by {item.added_by}</small>}</div></div>)}</section></>;
}

function StaffInquiries({ store, staff, inquiries, products, onSaved }: { store: CloudStore; staff: string; inquiries: Inquiry[]; products: Product[]; onSaved: (row: Inquiry) => Promise<void> }) {
  const [filter, setFilter] = useState("Open"); const [item, setItem] = useState(""); const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [note, setNote] = useState(""); const [status, setStatus] = useState<Inquiry["status"]>("Open");
  const save = () => { if (!item.trim()) return toast.error("Item is required"); void onSaved({ id: crypto.randomUUID(), store_id: store.id, item, customer_name: name, phone, note, status, created_at: new Date().toISOString(), staff }).then(() => { setItem(""); setName(""); setPhone(""); setNote(""); toast.success("Inquiry saved"); }); };
  const list = inquiries.filter((row) => filter === "All" || row.status === filter);
  return <><div className="page-heading"><div><p className="eyebrow">CARD B</p><h1>Inquiries</h1></div></div><section className="panel"><div className="form-grid"><input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Item" /><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name optional" /><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone optional" /><textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" /><select value={status} onChange={(e) => setStatus(e.target.value as Inquiry["status"])}><option>Open</option><option>Followed Up</option><option>Sold</option></select><button className="primary-button" onClick={save}>Save Inquiry</button></div></section><section className="panel"><div className="filter-row"><button className={filter === "Open" ? "active" : ""} onClick={() => setFilter("Open")}>Open</button><button className={filter === "Sold" ? "active" : ""} onClick={() => setFilter("Sold")}>Sold</button><button className={filter === "All" ? "active" : ""} onClick={() => setFilter("All")}>All</button></div>{list.length ? list.map((row) => <div className="grow-row" key={row.id}><div><strong>{row.item}</strong><small>{row.customer_name || "Customer"} · {row.note}</small></div><span className="status">{row.status}</span></div>) : <p className="muted">No inquiries in this view.</p>}</section></>;
}

function VisualCheck({ store, staff }: { store: CloudStore; staff: StoreStaff }) {
  const [location, setLocation] = useState("Front Display"); const [beforePhoto, setBeforePhoto] = useState(""); const [afterPhoto, setAfterPhoto] = useState("");
  const photo = async (file: File | undefined, kind: "before" | "after") => { if (!file) return; const url = await uploadProof(store.id, file); kind === "before" ? setBeforePhoto(url) : setAfterPhoto(url); };
  const save = async () => { if (!supabase) return; const { error } = await supabase.from("visual_checks").insert({ store_id: store.id, staff_id: staff.id, location, before_photo: beforePhoto || null, after_photo: afterPhoto || null, before_at: beforePhoto ? new Date().toISOString() : null, after_at: afterPhoto ? new Date().toISOString() : null, status: beforePhoto && afterPhoto ? "done" : "missing" }); if (error) throw error; toast.success("Visual check saved"); };
  return <><div className="page-heading"><div><p className="eyebrow">ACCOUNTABILITY</p><h1>Visual Check</h1></div></div><section className="panel"><label><span>Location</span><select value={location} onChange={(e) => setLocation(e.target.value)}>{["Front Display","Main Rail","Counter","Window","Shelf 1"].map((item) => <option key={item}>{item}</option>)}</select></label><div className="button-row"><label className="outline-button"><input className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(e) => void photo(e.target.files?.[0], "before")} /><Camera size={15} /> Before Photo</label><label className="outline-button"><input className="hidden-input" type="file" accept="image/*" capture="environment" onChange={(e) => void photo(e.target.files?.[0], "after")} /><ImageIcon size={15} /> After Photo</label></div>{beforePhoto && <img className="photo-preview" src={beforePhoto} alt="Before" />}{afterPhoto && <img className="photo-preview" src={afterPhoto} alt="After" />}<button className="primary-button full-button" onClick={() => void save().catch((error) => toast.error(error.message))}>Save Visual Check</button></section></>;
}
