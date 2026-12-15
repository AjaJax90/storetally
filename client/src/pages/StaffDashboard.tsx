import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Box, Camera, Check, Clock3, FileText, Image as ImageIcon, LogOut, Plus, Search, ShoppingBag } from "lucide-react";
import { getStaffApplicationForUser, listStaff, loadAccount, loadCloudRows, loadMemberPermissions, recordSmartSale, signOut, supabase, upsertAttendanceRecord, upsertCloudRows, uploadProof, type CloudStore, type StaffPermissions, type StoreStaff } from "@/lib/supabase";
import { dashboardPathForRole, type BusinessRole } from "@/lib/roleAccess";
import CustomerActionSheet, { CustomerActionCard, type CustomerInquiry, type CustomerSale } from "@/components/CustomerActionCard";
import LiveCameraCapture from "@/components/LiveCameraCapture";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { trpc } from "@/lib/trpc";

type Tab = "today" | "inventory" | "inquiries" | "visual" | "report";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS" | "Debt"; staff: string; staff_id?: string; inventory_id?: string; customer?: string; phone?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = CustomerInquiry & { sale_id?: string };
type StatusRow = { id: string; store_id: string; staff_id: string; status: "on_duty" | "on_break" | "off_duty" | "absent"; created_at: string; cash_handled?: number | null };
type NewItemSale = { name: string; price: number; stock: number; photo: File };
type SmartSaleResult = { itemName: string; stockLeft: number };

const today = () => new Date().toISOString().slice(0, 10);
const naira = (value: number, currencyCode = "NGN") => new Intl.NumberFormat("en-NG", { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(Number(value || 0));
const defaultPermissions: StaffPermissions = { can_add_inventory: false, can_record_sales: false, can_view_reports: false };
const demoDefaultPermissions: StaffPermissions = { can_add_inventory: true, can_record_sales: true, can_view_reports: false };
const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the captured selfie."));
  reader.onerror = () => reject(reader.error || new Error("Could not read the captured selfie."));
  reader.readAsDataURL(file);
});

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
  const [checkInCameraOpen, setCheckInCameraOpen] = useState(false);
  const [checkInBusy, setCheckInBusy] = useState(false);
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
  const checkInWithSelfie = async (file: File) => {
    if (!store || !staff || checkInBusy) return;
    setCheckInBusy(true);
    const checkedInAt = new Date();
    try {
      let proofPath: string;
      if (supabase) {
        const { data, error } = await supabase.auth.getUser();
        if (error) throw error;
        if (!data.user || staff.auth_user_id !== data.user.id) throw new Error("Your staff account could not be verified for this shop.");
        proofPath = await uploadProof(store.id, file, "attendance");
        await upsertAttendanceRecord({
          store_id: store.id,
          staff_id: staff.id,
          work_date: checkedInAt.toISOString().slice(0, 10),
          check_in_at: checkedInAt.toISOString(),
          check_in_proof_path: proofPath,
          status: "present",
        });
      } else {
        proofPath = await fileAsDataUrl(file);
        const key = `storetally-${store.id}-attendance`;
        const existing = JSON.parse(localStorage.getItem(key) || "[]") as Array<Record<string, unknown> & { staff_id?: string; work_date?: string }>;
        const record = {
          id: crypto.randomUUID(),
          store_id: store.id,
          staff_id: staff.id,
          user_id: staff.id,
          work_date: checkedInAt.toISOString().slice(0, 10),
          check_in_at: checkedInAt.toISOString(),
          check_in_proof_path: proofPath,
          status: "present",
        };
        localStorage.setItem(key, JSON.stringify([record, ...existing.filter((row) => row.staff_id !== staff.id || row.work_date !== record.work_date)]));
      }
      await logStatus("on_duty");
      toast.success("Checked in with live selfie");
    } catch (error) {
      toast.error("Check-in failed", { description: error instanceof Error ? error.message : "Could not save your check-in and selfie." });
    } finally {
      setCheckInBusy(false);
    }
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
  const commitSmartSale = async (inventoryId: string | null, newItem?: NewItemSale): Promise<SmartSaleResult> => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    if (!staffPermissions.can_record_sales) throw new Error("Your owner has disabled sales recording for staff.");
    if (newItem && !staffPermissions.can_add_inventory) throw new Error("Your owner has disabled inventory updates for staff.");

    const saleId = crypto.randomUUID();
    let product: Product;
    let itemName: string;
    let saleAmount: number;
    let stockLeft: number;

    if (newItem) {
      const name = newItem.name.trim();
      if (!name) throw new Error("Item name is required.");
      if (!Number.isFinite(newItem.price) || newItem.price < 0) throw new Error("Enter a valid item price.");
      if (!Number.isInteger(newItem.stock) || newItem.stock < 1) throw new Error("Stock must be at least one to sell this item.");
      const id = crypto.randomUUID();
      const image = supabase
        ? await uploadProof(store.id, newItem.photo, "inventory")
        : await fileAsDataUrl(newItem.photo);
      product = { id, name, price: newItem.price, quantity: newItem.stock, image, added_by: staff.name };
      if (supabase) {
        const result = await recordSmartSale({ storeId: store.id, staffId: staff.id, saleId, payment: "Cash", newInventory: product });
        itemName = result.itemName;
        saleAmount = result.saleAmount;
        stockLeft = result.stockLeft;
      } else {
        itemName = product.name;
        saleAmount = product.price;
        stockLeft = product.quantity - 1;
      }
      product = { ...product, name: itemName, price: saleAmount, quantity: stockLeft };
    } else {
      if (!inventoryId) throw new Error("Choose an inventory item first.");
      const current = products.find((item) => item.id === inventoryId);
      if (!current) throw new Error("This item is no longer in this store's inventory.");
      if (!Number.isInteger(Number(current.quantity)) || Number(current.quantity) < 1) throw new Error("Out of Stock");
      product = current;
      if (supabase) {
        const result = await recordSmartSale({ storeId: store.id, staffId: staff.id, saleId, payment: "Cash", inventoryId });
        itemName = result.itemName;
        saleAmount = result.saleAmount;
        stockLeft = result.stockLeft;
      } else {
        itemName = current.name;
        saleAmount = Number(current.price);
        stockLeft = current.quantity - 1;
      }
      product = { ...current, name: itemName, price: saleAmount, quantity: stockLeft };
    }

    const sale: Sale = {
      id: saleId,
      date: today(),
      item: itemName,
      quantity: 1,
      amount: saleAmount,
      payment: "Cash",
      staff: staff.name,
      staff_id: staff.id,
      inventory_id: product.id,
    };
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => newItem
      ? [product, ...rows]
      : rows.map((item) => item.id === product.id ? product : item));
    if (!supabase) {
      const nextProducts = newItem
        ? [product, ...products]
        : products.map((item) => item.id === product.id ? product : item);
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(nextProducts));
    }
    toast.success("Sale recorded", { description: `${itemName} · ${stockLeft} left` });
    return { itemName, stockLeft };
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
        <section className="panel"><div className="panel-head"><h2>Shift status</h2><span>{statusLabel}</span></div>{myStatus === "off_duty" || myStatus === "absent" ? <button className="primary-button full-button" disabled={checkInBusy} onClick={() => setCheckInCameraOpen(true)}>{checkInBusy ? "Saving check-in…" : "Check In - Start Duty"}</button> : <div className="button-row"><button className="outline-button" onClick={() => void logStatus("on_break").catch((error) => toast.error(error.message))}>Go on Break</button><button className="outline-button" onClick={() => void logStatus("on_duty").catch((error) => toast.error(error.message))}>Back from Break</button><button className="primary-button" onClick={() => void checkOut().catch((error) => toast.error(error.message))}>Check Out - End Duty</button></div>}</section>
        <SmartRecordSale store={store} products={products} canRecordSale={staffPermissions.can_record_sales} canAddInventory={staffPermissions.can_add_inventory} onRecordSale={commitSmartSale} />
        <button className="primary-button full-button" onClick={async () => { try { const ids = await loadCloudRows<Sale>("sales", store.id); const expected = ids.filter((row) => row.date === today()).reduce((sum, row) => sum + row.amount, 0); const cash = window.prompt(`Cash Counted (${store.currency_code || "NGN"})`) || "0"; await supabase!.from("eod_reconciliations").upsert({ store_id: store.id, date: today(), staff_id: staff.id, expected_total: expected, cash_counted: Number(cash), transfer_total: 0, pos_total: 0, variance: Number(cash) - ids.filter((row) => row.date === today() && row.payment === "Cash").reduce((sum, row) => sum + row.amount, 0), notes: "" }, { onConflict: "store_id,date" }); toast.success("End of day saved"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save EOD"); } }}><Check size={16} /> End of Day</button>
      </section>}
      {tab === "inventory" && <StaffInventory store={store} staff={staff} products={products} setProducts={setProducts} canAddInventory={staffPermissions.can_add_inventory} />}
      {tab === "inquiries" && <StaffInquiries
        inquiries={inquiries}
        onOpenAction={() => setActionOpen(true)}
      />}
      {tab === "visual" && <VisualCheck store={store} staff={staff} />}
      {tab === "report" && staffPermissions.can_view_reports && <StaffReports sales={sales} currencyCode={store.currency_code || "NGN"} />}
    </div>
    {actionOpen && <CustomerActionSheet onClose={() => setActionOpen(false)} store={store} staffName={staff.name} staffId={staff.id} products={products} onSaveInquiry={saveCustomerInquiry} onSaveSale={saveCustomerSale} allowSale={staffPermissions.can_record_sales} />}
    {checkInCameraOpen && <LiveCameraCapture title="Check in selfie" unavailableMessage="Camera is required for check in." requireUserFacingCamera onConfirm={(file) => { void checkInWithSelfie(file); }} onClose={() => setCheckInCameraOpen(false)} />}
  </main>;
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
      setForm((old) => ({ ...old, name: suggestion.name, category: suggestion.category, size: suggestion.size === "Unknown" ? "" : suggestion.size, colour: suggestion.colour === "Unknown" ? "" : suggestion.colour, price: suggestion.price === null ? old.price : String(suggestion.price), qty: String(mode === "shelf" ? suggestion.quantity : 1), notes: suggestion.notes }));
      toast.success("AI suggestions ready", { description: "Review the prefilled details; add a price if no tag was readable." });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The AI service is unavailable. You can enter the item details manually.";
      toast.error(message.includes("Photo is too large") ? message : "Could not analyze this photo", { description: message.includes("Photo is too large") ? undefined : message });
    } finally {
      setAiBusy(false);
    }
  };
  const save = async () => { if (!canAddInventory) return toast.error("Your owner has disabled inventory updates for staff."); if (!form.name.trim()) return toast.error("Item name is required"); const item = { id: crypto.randomUUID(), name: form.name, category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staff.name }; if (supabase) await upsertCloudRows("inventory", store.id, [item]); else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...products])); setProducts((old) => [item, ...old]); toast.success("Item added - owner can see it now"); };
  const list = products.filter((item) => !search || `${item.name} ${item.colour} ${item.sku}`.toLowerCase().includes(search.toLowerCase()));
  return <><div className="page-heading"><div><p className="eyebrow">INVENTORY</p><h1>AI Powered Snap</h1></div></div>{!canAddInventory && <section className="panel"><p className="muted">Your owner has disabled inventory updates for staff.</p></section>}<div className="mode-toggle"><button type="button" className={mode === "shelf" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("shelf")}><Camera size={16} /> AI Powered</button><button type="button" className={mode === "individual" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("individual")}><Box size={16} /> Individual Snap</button></div><section className="panel"><label className="upload-box"><input type="file" accept="image/*" capture="environment" disabled={aiBusy || !canAddInventory} onChange={(e) => { void savePhoto(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} /><Camera size={22} /><strong>{aiBusy ? "Preparing photo and analyzing…" : "Take or upload photo"}</strong><small>{aiBusy ? "Large photos are resized before analysis" : "AI suggests item details and fills in the form"}</small></label>{photo && <img className="photo-preview" src={photo} alt="Detected item" />}<div className="form-grid">{([["name","Name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling Price"],["qty","Qty"],["sku","SKU"],["location","Shelf Location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{label}</span><input disabled={!canAddInventory} type={["price","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div><button className="primary-button full-button" disabled={!canAddInventory} onClick={() => void save()}><Check size={15} /> Save Item</button></section><section className="panel"><div className="history-search"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search inventory" /></div>{list.map((item) => <div className="inventory-row" key={item.id}>{item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><small>{item.size} · {item.colour} · {naira(item.price, store.currency_code || "NGN")} · Qty {item.quantity}</small>{item.added_by && <small>Added by {item.added_by}</small>}</div></div>)}</section></>;
}

function SmartRecordSale({
  store,
  products,
  canRecordSale,
  canAddInventory,
  onRecordSale,
}: {
  store: CloudStore;
  products: Product[];
  canRecordSale: boolean;
  canAddInventory: boolean;
  onRecordSale: (inventoryId: string | null, newItem?: NewItemSale) => Promise<SmartSaleResult>;
}) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState<File>();
  const [matches, setMatches] = useState<Array<{ id: string; confidence: number }>>([]);
  const [selectedId, setSelectedId] = useState("");
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItem, setNewItem] = useState({ name: "", price: "", stock: "1" });
  const identifySaleItem = trpc.inventory.identifySaleItem.useMutation();
  const likelyMatch = (matches[0]?.confidence || 0) >= 0.82;
  const selectedProduct = products.find((item) => item.id === selectedId);

  const analyzePhoto = async (file: File) => {
    setAnalyzing(true);
    setPhoto(undefined);
    setMatches([]);
    setSelectedId("");
    setNewItemOpen(false);
    try {
      const prepared = await compressInventoryPhoto(file);
      setPhoto(prepared);
      const imageDataUrl = await fileAsDataUrl(prepared);
      let inlineImages = 0;
      const items = products.slice(0, 100).map((item) => {
        let image: string | undefined;
        if (item.image?.startsWith("https://")) {
          image = item.image;
        } else if (item.image?.startsWith("data:image/") && item.image.length <= 180_000 && inlineImages < 8) {
          image = item.image;
          inlineImages += 1;
        }
        return {
          id: item.id,
          name: item.name,
          category: item.category,
          size: item.size,
          colour: item.colour,
          image,
        };
      });
      if (products.length > items.length) {
        throw new Error("This store has more inventory items than one photo scan can compare. Narrow the inventory and try again.");
      }
      const result = await identifySaleItem.mutateAsync({ imageDataUrl, items });
      const knownIds = new Set(products.map((item) => item.id));
      const validMatches = result.matches.filter((match) => knownIds.has(match.id));
      setMatches(validMatches);
      setNewItem({
        name: result.guess.name || "",
        price: result.guess.price === null ? "" : String(result.guess.price),
        stock: result.guess.quantity === null ? "1" : String(result.guess.quantity),
      });
      if (!validMatches.length) {
        setNewItemOpen(true);
      } else if (validMatches[0].confidence >= 0.82) {
        setSelectedId(validMatches[0].id);
      }
    } catch (error) {
      toast.error("Could not identify this item", { description: error instanceof Error ? error.message : "Try another live photo." });
    } finally {
      setAnalyzing(false);
    }
  };

  const sellMatch = async () => {
    if (!selectedProduct || saving) return;
    if (selectedProduct.quantity < 1) return toast.error("Out of Stock");
    setSaving(true);
    try {
      await onRecordSale(selectedProduct.id);
      setMatches([]);
      setSelectedId("");
      setPhoto(undefined);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "";
      const outOfStock = /out of stock/i.test(errorMessage);
      toast.error(outOfStock ? "Out of Stock" : "Could not record sale", {
        description: errorMessage && !outOfStock ? errorMessage : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const saveNewItem = async () => {
    if (!photo || saving) return;
    if (!canAddInventory) return toast.error("Your owner has disabled inventory updates for staff.");
    if (!newItem.name.trim() || !newItem.price.trim()) return toast.error("Enter the new item's name and price.");
    const price = Number(newItem.price);
    const stock = Number(newItem.stock);
    if (!Number.isFinite(price) || price < 0) return toast.error("Enter a valid item price.");
    if (!Number.isInteger(stock) || stock < 1) return toast.error("Stock must be at least one to sell this item.");
    setSaving(true);
    try {
      await onRecordSale(null, { name: newItem.name, price, stock, photo });
      setMatches([]);
      setSelectedId("");
      setNewItemOpen(false);
      setPhoto(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the item and record its sale.");
    } finally {
      setSaving(false);
    }
  };

  return <section className="panel">
    <div className="panel-head"><h2>Snap Item to Sell</h2><span>AI inventory match</span></div>
    <p className="muted">Take a live photo to match the item against this store's inventory.</p>
    {canRecordSale
      ? <button type="button" className="primary-button full-button" disabled={analyzing || saving} onClick={() => { setMatches([]); setSelectedId(""); setPhoto(undefined); setNewItemOpen(false); setCameraOpen(true); }}>
          <Camera size={16} /> {analyzing ? "Checking inventory…" : "Snap Item to Sell"}
        </button>
      : <p className="muted">Your owner has disabled sales recording for staff.</p>}
    {analyzing && <p className="muted">Checking this photo against your store's inventory…</p>}
    {!!matches.length && !likelyMatch && <div className="smart-sale-matches">
      <p className="eyebrow">CLOSEST MATCHES</p>
      {matches.map((match) => {
        const product = products.find((item) => item.id === match.id);
        if (!product) return null;
        return <button type="button" className={`smart-sale-match${selectedId === product.id ? " selected" : ""}`} key={product.id} onClick={() => setSelectedId(product.id)}>
          {product.image && <img src={product.image} alt="" />}
          <span><strong>{product.name}</strong><small>{naira(product.price, store.currency_code || "NGN")} · {product.quantity < 1 ? "Out of Stock" : `${product.quantity} left`}</small></span>
          <span className="smart-sale-confidence">{Math.round(match.confidence * 100)}%</span>
        </button>;
      })}
    </div>}
    {selectedProduct && <div className="smart-sale-confirm">
      <div>{selectedProduct.image && <img src={selectedProduct.image} alt="" />}<span><strong>{selectedProduct.name}</strong><small>{naira(selectedProduct.price, store.currency_code || "NGN")} · Stock left: {selectedProduct.quantity}</small></span></div>
      {selectedProduct.quantity < 1
        ? <p className="status absent">Out of Stock</p>
        : <button type="button" className="primary-button" disabled={saving} onClick={() => void sellMatch()}>{saving ? "Saving…" : "Confirm sale"}</button>}
    </div>}
    {matches.length > 0 && <button type="button" className="outline-button full-button" disabled={!canAddInventory} onClick={() => setNewItemOpen((open) => !open)}>New Item</button>}
    {matches.length > 0 && !canAddInventory && <p className="muted">Ask your owner to enable inventory updates to add a new item.</p>}
    {newItemOpen && <div className="smart-sale-new-item">
      <p className="eyebrow">NEW ITEM</p>
      {!canAddInventory
        ? <p className="muted">Ask your owner to enable inventory updates before adding a new item.</p>
        : <>
          <div className="form-grid">
            <label><span>Name</span><input value={newItem.name} onChange={(event) => setNewItem((old) => ({ ...old, name: event.target.value }))} /></label>
            <label><span>Price</span><input type="number" min="0" step="any" value={newItem.price} onChange={(event) => setNewItem((old) => ({ ...old, price: event.target.value }))} /></label>
            <label><span>Stock</span><input type="number" min="1" step="1" value={newItem.stock} onChange={(event) => setNewItem((old) => ({ ...old, stock: event.target.value }))} /></label>
          </div>
          <button type="button" className="primary-button full-button" disabled={saving || !photo} onClick={() => void saveNewItem()}>{saving ? "Saving…" : "Save and Sell"}</button>
        </>}
    </div>}
    {cameraOpen && <LiveCameraCapture
      title="Snap item to sell"
      cameraFacingMode="environment"
      unavailableMessage="Camera is required to snap an item."
      onConfirm={(file) => { void analyzePhoto(file); }}
      onClose={() => setCameraOpen(false)}
    />}
  </section>;
}

function StaffInquiries({
  inquiries,
  onOpenAction,
}: {
  inquiries: Inquiry[];
  onOpenAction: () => void;
}) {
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
