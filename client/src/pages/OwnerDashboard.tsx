import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { BarChart3, Box, Building2, CalendarCheck, Camera, Check, Clock3, DollarSign, LayoutDashboard, LogOut, Plus, Search, Settings, ShoppingBag, Store as StoreIcon, Trash2, UserRound, UsersRound, X } from "lucide-react";
import { getLatestStaffInvitation, generateStaffInvitation, getSupabaseErrorMessage, listAttendanceRecords, listStaff, listStaffApplications, listStaffStatusLogs, loadAccount, loadCloudRows, recordBusinessSale, resolveProofUrls, reviewStaffApplication, signOut, supabase, upsertCloudRows, uploadProof, type AttendanceRecord, type CloudStore, type StaffApplication, type StaffInvitation, type StaffStatusLog, type StoreRosterMember } from "@/lib/supabase";
import type { BusinessRole } from "@/lib/roleAccess";
import CustomerActionSheet, { CustomerActionCard, type CustomerInquiry, type CustomerSale } from "@/components/CustomerActionCard";
import OwnerSettingsPanel from "@/components/OwnerSettingsPanel";
import SalesWorkspace, { type ManualSaleInput, type NewPhotoSaleItem } from "@/components/SalesWorkspace";
import ManualInventoryEntry, { type ManualInventoryItem } from "@/components/ManualInventoryEntry";
import StaffShiftReport from "@/components/StaffShiftReport";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { trpc } from "@/lib/trpc";

type Tab = "dashboard" | "inventory" | "sales" | "attendance" | "team" | "reports" | "settings";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS" | "Debt"; staff?: string; staff_id?: string; customer?: string; phone?: string; inventory_id?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; costPrice?: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = CustomerInquiry & { sale_id?: string };
type StatusRow = StaffStatusLog;

const naira = (n: number, currencyCode = "NGN") => new Intl.NumberFormat("en-NG", { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(Number(n || 0));
const today = () => new Date().toISOString().slice(0, 10);
const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the captured photo."));
  reader.onerror = () => reject(reader.error || new Error("Could not read the captured photo."));
  reader.readAsDataURL(file);
});
const ownerFirstName = (profileName?: string, metadataName?: string, email?: string) => {
  const emailName = email?.split("@")[0]?.trim().toLowerCase();
  const title = /^(mr|mrs|ms|miss|dr|prof)\.?$/i;
  for (const candidate of [profileName, metadataName]) {
    const fullName = candidate?.trim();
    if (!fullName || fullName.toLowerCase() === emailName) continue;
    const parts = fullName.split(/\s+/);
    const first = title.test(parts[0]) ? parts[1] : parts[0];
    if (first && first.toLowerCase() !== emailName) return first;
  }
  return "";
};

export default function OwnerDashboard() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [store, setStore] = useState<CloudStore>();
  const [businesses, setBusinesses] = useState<CloudStore[]>([]);
  const [userName, setUserName] = useState("");
  const [ownerProfileName, setOwnerProfileName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [staff, setStaff] = useState<StoreRosterMember[]>([]);
  const [applications, setApplications] = useState<StaffApplication[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [statuses, setStatuses] = useState<StatusRow[]>([]);
  const [eod, setEod] = useState<Record<string, unknown>[]>([]);
  const [actionOpen, setActionOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const statusLogWarning = useRef("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabase) {
          const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as { user?: { name?: string; email?: string; phone?: string; role?: BusinessRole }; store?: any } | null;
          if (session?.user?.role !== "owner") return navigate("/");
          if (!session?.store) return navigate("/");
          const selected: CloudStore = {
            id: session.store.id,
            name: session.store.name,
            location: session.store.location,
            store_phone: session.store.store_phone,
            description: session.store.description,
            currency_code: session.store.currency_code || "NGN",
            logo_base64: session.store.logo_base64,
            owner_phone: session.store.owner_phone,
            owner_user_id: session.store.owner_user_id,
            role: "owner",
          };
          if (!active) return;
          setBusinesses([selected]);
          setStore(selected);
          setOwnerProfileName(session.user?.name || "");
          setOwnerPhone(session.user?.phone || selected.owner_phone || "");
          setUserName(ownerFirstName(session.user?.name, "", session.user?.email));
          setSales(JSON.parse(localStorage.getItem(`storetally-${selected.id}-sales`) || "[]"));
          setProducts(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inventory`) || "[]"));
          setInquiries(JSON.parse(localStorage.getItem(`storetally-${selected.id}-inquiries`) || "[]"));
          setAttendanceRecords(JSON.parse(localStorage.getItem(`storetally-${selected.id}-attendance`) || "[]"));
          setStatuses(JSON.parse(localStorage.getItem(`storetally-${selected.id}-statuses`) || "[]"));
          return;
        }
        const auth = await supabase.auth.getUser();
        if (!auth.data.user) return navigate("/");
        const account = await loadAccount(auth.data.user);
        const ownerBusinesses = account.stores.filter((item) => item.role === "owner");
        const preferredId = localStorage.getItem("current_store_id");
        const selected = ownerBusinesses.find((item) => item.id === preferredId) || ownerBusinesses[0];
        if (!selected || selected.role !== "owner") return navigate("/dashboard");
        if (!active) return;
        setBusinesses(ownerBusinesses);
        setStore(selected);
        localStorage.setItem("current_store_id", selected.id);
        setOwnerProfileName(account.profile.name || "");
        setOwnerPhone(account.profile.phone || selected.owner_phone || "");
        setUserName(ownerFirstName(account.profile.name, auth.data.user.user_metadata?.name, auth.data.user.email));
      } catch (error) {
        if (active) toast.error("Could not load owner dashboard", { description: error instanceof Error ? error.message : "Try refreshing." });
      }
    })();
    return () => { active = false; };
  }, [navigate]);

  const loadStatusRows = async (storeId: string) => {
    try {
      const rows = supabase
        ? await listStaffStatusLogs(storeId)
        : JSON.parse(localStorage.getItem(`storetally-${storeId}-statuses`) || "[]") as StatusRow[];
      statusLogWarning.current = "";
      return rows;
    } catch (error) {
      const message = getSupabaseErrorMessage(error);
      console.error("StoreTally staff status logs load failed", error);
      if (statusLogWarning.current !== message) {
        statusLogWarning.current = message;
        toast.error("Could not load staff status logs", {
          description: typeof error === "object" && error !== null && "code" in error && error.code === "42501"
            ? `${message} Confirm you are signed in and rerun the latest compatibility migration; do not grant access to anon.`
            : message,
        });
      }
      return [];
    }
  };

  const refresh = async (storeId: string) => {
    const [salesRows, inventoryRows, inquiryRows, staffRows, apps, attendanceRows, statusRows, eodRows] = await Promise.all([
      loadCloudRows<Sale>("sales", storeId),
      loadCloudRows<Product>("inventory", storeId),
      loadCloudRows<Inquiry>("inquiries", storeId).catch(() => []),
      listStaff(storeId),
      listStaffApplications(storeId),
      listAttendanceRecords(storeId),
      loadStatusRows(storeId),
      supabase ? supabase.from("eod_reconciliations").select("*").eq("store_id", storeId).order("date", { ascending: false }).then(({ data }) => data || []) : Promise.resolve([]),
    ]);
    setSales(salesRows); setProducts(inventoryRows); setInquiries(inquiryRows); setStaff(staffRows); setApplications(apps); setAttendanceRecords(attendanceRows); setStatuses(statusRows as StatusRow[]); setEod(eodRows);
  };

  useEffect(() => {
    if (!store) return;
    let active = true;
    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | undefined;
    const load = async () => {
      try {
        const storeId = store.id;
        if (!supabase) {
          setSales(JSON.parse(localStorage.getItem(`storetally-${storeId}-sales`) || "[]"));
          setProducts(JSON.parse(localStorage.getItem(`storetally-${storeId}-inventory`) || "[]"));
          setInquiries(JSON.parse(localStorage.getItem(`storetally-${storeId}-inquiries`) || "[]"));
          setAttendanceRecords(JSON.parse(localStorage.getItem(`storetally-${storeId}-attendance`) || "[]"));
          setStatuses(JSON.parse(localStorage.getItem(`storetally-${storeId}-statuses`) || "[]"));
          return;
        }
        const [salesRows, inventoryRows, inquiryRows, staffRows, apps, attendanceRows, statusRows, eodRows] = await Promise.all([
          loadCloudRows<Sale>("sales", storeId),
          loadCloudRows<Product>("inventory", storeId),
          loadCloudRows<Inquiry>("inquiries", storeId),
          listStaff(storeId),
          listStaffApplications(storeId),
          listAttendanceRecords(storeId),
          loadStatusRows(storeId),
          supabase.from("eod_reconciliations").select("*").eq("store_id", storeId).order("date", { ascending: false }).then(({ data, error }) => { if (error) throw error; return data || []; }),
        ]);
        if (!active) return;
        setSales(salesRows); setProducts(inventoryRows); setInquiries(inquiryRows); setStaff(staffRows); setApplications(apps); setAttendanceRecords(attendanceRows); setStatuses(statusRows as StatusRow[]); setEod(eodRows);
      } catch (error) {
        console.error("StoreTally owner business data load failed", error);
        if (active) toast.error("Could not load business data", { description: getSupabaseErrorMessage(error) });
      }
    };
    void load();
    if (supabase) {
      channel = supabase.channel(`owner-${store.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter: `store_id=eq.${store.id}` }, () => void load())
        .on("postgres_changes", { event: "*", schema: "public", table: "staff_join_requests", filter: `store_id=eq.${store.id}` }, () => void load())
        .subscribe();
    }
    const interval = window.setInterval(() => { void load(); }, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [store?.id]);

  const switchBusiness = (businessId: string) => {
    const next = businesses.find((business) => business.id === businessId && business.role === "owner");
    if (!next || next.id === store?.id) return;
    localStorage.setItem("current_store_id", next.id);
    setSales([]); setProducts([]); setInquiries([]); setStaff([]); setApplications([]); setAttendanceRecords([]); setStatuses([]); setEod([]);
    setTab("dashboard");
    setActionOpen(false);
    setStore(next);
  };

  const todaySales = useMemo(() => sales.filter((sale) => sale.date === today()), [sales]);
  const salesTotal = todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
  const itemsSold = todaySales.reduce((sum, sale) => sum + Number(sale.quantity || 0), 0);
  const inquiriesToday = inquiries.filter((item) => item.created_at?.slice(0, 10) === today()).length;
  const latestStatus = (staffId: string) => statuses.find((row) => row.staff_id === staffId);
  const pendingCount = applications.filter((item) => item.status === "pending").length;
  const openSettings = () => setSettingsOpen(true);

  const saveSale = async (
    item: Product,
    qty: number,
    price: number,
    payment: Sale["payment"],
    customerDetails?: { customer?: string; phone?: string },
  ) => {
    if (!store || !item) throw new Error("Store session is unavailable.");
    if (!Number.isInteger(qty) || qty < 1 || qty > item.quantity) throw new Error("Enter a quantity within the available stock.");
    if (!Number.isFinite(price) || price < 0) throw new Error("Enter a valid selling price.");
    const saleId = crypto.randomUUID();
    const result = supabase
      ? await recordBusinessSale({
        storeId: store.id,
        saleId,
        inventoryId: item.id,
        quantity: qty,
        unitPrice: price,
        payment,
        customer: customerDetails?.customer,
        phone: customerDetails?.phone,
      })
      : { itemName: item.name, saleAmount: price * qty, stockLeft: item.quantity - qty, inventoryId: item.id };
    const sale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: qty,
      amount: result.saleAmount,
      payment,
      staff: userName,
      inventory_id: result.inventoryId,
      customer: customerDetails?.customer,
      phone: customerDetails?.phone,
    };
    const updatedProduct = { ...item, quantity: result.stockLeft };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(products.map((row) => row.id === item.id ? updatedProduct : row)));
    }
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => rows.map((row) => row.id === item.id ? updatedProduct : row));
    toast.success("Sale recorded and inventory updated.");
  };

  const savePhotoSale = async (inventoryId: string | null, newItem?: NewPhotoSaleItem) => {
    if (!store) throw new Error("Store session is unavailable.");
    if (!newItem) {
      const item = products.find((product) => product.id === inventoryId);
      if (!item) throw new Error("This item is no longer in the inventory.");
      return saveSale(item, 1, item.price, "Cash");
    }
    const name = newItem.name.trim();
    if (!name || !Number.isFinite(newItem.price) || newItem.price < 0) throw new Error("Enter a valid item name and price.");
    if (!Number.isInteger(newItem.stock) || newItem.stock < 1) throw new Error("Stock must be at least one.");
    const productId = crypto.randomUUID();
    const image = supabase ? await uploadProof(store.id, newItem.photo, "inventory") : await fileAsDataUrl(newItem.photo);
    const product: Product = { id: productId, name, price: newItem.price, quantity: newItem.stock, image, added_by: userName };
    const saleId = crypto.randomUUID();
    const result = supabase
      ? await recordBusinessSale({
        storeId: store.id,
        saleId,
        payment: "Cash",
        quantity: 1,
        unitPrice: newItem.price,
        newInventory: product,
      })
      : { itemName: name, saleAmount: newItem.price, stockLeft: newItem.stock - 1, inventoryId: productId };
    const savedProduct = { ...product, name: result.itemName, quantity: result.stockLeft };
    const sale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: 1,
      amount: result.saleAmount,
      payment: "Cash",
      staff: userName,
      inventory_id: result.inventoryId,
    };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([savedProduct, ...products]));
    }
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => [savedProduct, ...rows]);
    toast.success("Item added and sale recorded.");
  };

  const saveCustomerInquiry = async (inquiry: CustomerInquiry) => {
    if (supabase) await upsertCloudRows("inquiries", store!.id, [inquiry]);
    else localStorage.setItem(`storetally-${store!.id}-inquiries`, JSON.stringify([inquiry, ...inquiries]));
    setInquiries((rows) => [inquiry, ...rows]);
  };
  const saveCustomerSale = async (sale: CustomerSale) => {
    const product = products.find((item) => item.id === sale.inventory_id);
    if (!product || !sale.quantity) throw new Error("This item is no longer available.");
    await saveSale(product, sale.quantity, sale.amount / sale.quantity, sale.payment, {
      customer: sale.customer,
      phone: sale.phone,
    });
  };

  const recordManualSale = (sale: ManualSaleInput) => {
    const item = products.find((product) => product.id === sale.inventoryId);
    if (!item) throw new Error("This item is no longer in the inventory.");
    return saveSale(item, sale.quantity, sale.unitPrice, sale.payment, { customer: sale.customer, phone: sale.phone });
  };

  const renderToday = () => <Today ownerName={userName} salesTotal={salesTotal} itemsSold={itemsSold} inquiriesToday={inquiriesToday} staff={staff} latestStatus={latestStatus} products={products} onSaveSale={saveSale} onOpenCustomerAction={() => setActionOpen(true)} onRefresh={() => store && void refresh(store.id)} store={store!} staffCount={staff.length} />;

  if (!store) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading owner dashboard…</p></section></main>;
  return <main className="dashboard-shell">
    <header className="dashboard-header">
      <div><p className="eyebrow">OWNER DASHBOARD</p><h1>{store.name}</h1>
        {businesses.length > 1 && <label className="business-switcher"><StoreIcon size={15} /><span className="sr-only">Switch business</span><select aria-label="Switch business" value={store.id} onChange={(event) => switchBusiness(event.target.value)}>{businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label>}
      </div>
      <div className="header-actions">
        <button type="button" className="primary-button add-business-button" onClick={() => navigate("/create-store")}><Plus size={16} /><span>Add business</span></button>
        <button type="button" className="icon-button dashboard-settings-button" title="Owner settings" aria-label="Open settings" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={openSettings}><Settings size={18} /></button>
        <button type="button" className="icon-button" title="Sign out" aria-label="Sign out" onClick={async () => { await signOut(); localStorage.removeItem("storetally_current_session"); localStorage.removeItem("current_store_id"); navigate("/"); }}><LogOut size={18} /></button>
      </div>
    </header>
    <aside className="owner-sidebar" aria-label="Owner navigation">
      <div className="owner-sidebar-business"><Building2 size={18} /><div><strong>{store.name}</strong><small>{store.business_category || "Business"}</small></div></div>
      {([
        ["dashboard", LayoutDashboard, "Dashboard"],
        ["inventory", Box, "Inventory"],
        ["sales", DollarSign, "Sales"],
        ["attendance", CalendarCheck, "Attendance"],
        ["team", UsersRound, "Team Management"],
        ["reports", BarChart3, "Reports"],
        ["settings", Settings, "Business Settings"],
      ] as const).map(([id, Icon, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => id === "settings" ? setSettingsOpen(true) : setTab(id)}><Icon size={17} /><span>{label}</span>{id === "team" && pendingCount > 0 ? <b className="sidebar-count">{pendingCount}</b> : null}</button>)}
    </aside>
    <div className="dashboard-content owner-dashboard-content">
      {tab === "dashboard" && <OwnerOverview ownerName={userName} store={store} sales={sales} products={products} staffCount={staff.length} pendingCount={pendingCount} onNavigate={setTab} />}
      {tab === "inventory" && <Inventory owner store={store} products={products} setProducts={setProducts} staffName={userName} />}
      {tab === "sales" && <SalesWorkspace
        store={store}
        sales={sales}
        products={products}
        canReadSales
        canReadInventory
        canRecordSales
        canAddInventory
        onManualSale={recordManualSale}
        onPhotoSale={savePhotoSale}
      />}
      {tab === "attendance" && <AttendanceSection staff={staff} statuses={statuses} records={attendanceRecords} />}
      {tab === "team" && <OwnerStaff store={store} staff={staff} applications={applications} statuses={statuses} onReview={async (app, status) => {
        try {
          await reviewStaffApplication(app, status);
          await refresh(store.id);
        } catch (error) {
          toast.error("Could not update staff application", { description: error instanceof Error ? error.message : "Try again." });
        }
      }} />}
      {tab === "reports" && <Report sales={sales} staff={staff} statuses={statuses} attendance={attendanceRecords} inquiries={inquiries} products={products} eod={eod} currencyCode={store.currency_code || "NGN"} />}
    </div>
    {actionOpen && <CustomerActionSheet onClose={() => setActionOpen(false)} store={store} staffName={userName} products={products} onSaveInquiry={saveCustomerInquiry} onSaveSale={saveCustomerSale} />}
    {settingsOpen && <OwnerSettingsPanel store={store} ownerName={ownerProfileName} ownerPhone={ownerPhone} onClose={() => setSettingsOpen(false)} onSaved={(updatedStore, updatedOwnerName, updatedOwnerPhone) => {
      setStore(updatedStore);
      setOwnerProfileName(updatedOwnerName);
      setOwnerPhone(updatedOwnerPhone);
      setUserName(ownerFirstName(updatedOwnerName));
    }} />}
  </main>;
}

function OwnerOverview({ ownerName, store, sales, products, staffCount, pendingCount, onNavigate }: {
  ownerName: string;
  store: CloudStore;
  sales: Sale[];
  products: Product[];
  staffCount: number;
  pendingCount: number;
  onNavigate: (tab: Tab) => void;
}) {
  const todaySales = sales.filter((sale) => sale.date === today());
  const total = todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
  const lowStock = products.filter((product) => product.quantity <= 3).length;
  return <>
    <div className="page-heading"><div><p className="eyebrow">{store.business_category || "BUSINESS"} · {new Date().toLocaleDateString()}</p><h1>{ownerName ? `Good day ${ownerName}` : "Good day"}</h1></div></div>
    <section className="overview-grid" aria-label="Business overview">
      <article><span>Sales today</span><strong>{naira(total, store.currency_code || "NGN")}</strong></article>
      <article><span>Inventory items</span><strong>{products.length}</strong></article>
      <article><span>Team members</span><strong>{staffCount}</strong></article>
      <article><span>Pending team</span><strong>{pendingCount}</strong></article>
    </section>
    <section className="overview-actions">
      <button type="button" onClick={() => onNavigate("inventory")}><Box size={18} /><span><strong>Manage inventory</strong><small>{lowStock ? `${lowStock} low-stock items` : "Stock is up to date"}</small></span></button>
      <button type="button" onClick={() => onNavigate("sales")}><DollarSign size={18} /><span><strong>View sales</strong><small>{todaySales.length} sales recorded today</small></span></button>
      <button type="button" onClick={() => onNavigate("team")}><UsersRound size={18} /><span><strong>Manage team</strong><small>{pendingCount ? `${pendingCount} pending applications` : "View employees"}</small></span></button>
    </section>
  </>;
}

function AttendanceSection({ staff, statuses, records }: { staff: StoreRosterMember[]; statuses: StatusRow[]; records: AttendanceRecord[] }) {
  return <>
    <div className="page-heading"><div><p className="eyebrow">ATTENDANCE</p><h1>Team attendance</h1></div></div>
    <section className="panel"><div className="panel-head"><h2>Today’s status</h2><span>{staff.length} team members</span></div>{staff.length ? staff.map((person) => {
      const latest = statuses.find((row) => row.staff_id === person.id);
      const status = latest?.status || "off_duty";
      return <div className="person-row" key={person.id}><div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div><div><strong>{person.name}</strong><small>{person.role === "owner" ? "Owner" : person.role === "manager" ? "Manager" : "Staff"}</small></div><span className={`status ${status}`}>{status.replace("_", " ")}</span></div>;
    }) : <Empty action="No team members added" />}</section>
    <section className="panel"><div className="panel-head"><h2>Check-in evidence</h2><span>Recent records</span></div>{records.length ? records.slice(0, 20).map((record) => {
      const person = staff.find((member) => member.id === record.staff_id);
      return <div className="grow-row" key={record.id}><div><strong>{person?.name || "Employee"}</strong><small>{record.work_date} · {record.check_in_at ? new Date(record.check_in_at).toLocaleTimeString() : "No check-in time"}</small></div>{record.check_in_proof_path && <a className="text-action" href={record.check_in_proof_path} target="_blank" rel="noreferrer">View selfie</a>}</div>;
    }) : <Empty action="No check-in evidence recorded" />}</section>
  </>;
}

function Today({ ownerName, salesTotal, itemsSold, inquiriesToday, staff, latestStatus, products, onSaveSale, onOpenCustomerAction, onRefresh, store, staffCount }: {
  ownerName: string; salesTotal: number; itemsSold: number; inquiriesToday: number; staff: StoreRosterMember[];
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
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.from("visual_checks").select("*").eq("store_id", store.id).order("created_at", { ascending: false });
        if (error) throw error;
        const rows = await resolveProofUrls(data || [], store.id);
        if (active) setVisual(rows);
      } catch (error) {
        toast.error("Could not load visual checks", { description: error instanceof Error ? error.message : "Try refreshing." });
      }
    })();
    return () => { active = false; };
  }, [store.id]);
  const submitSale = async () => { if (!chosen) return toast.error("Select an item"); const salePrice = Number(price || chosen.price); await onSaveSale(chosen, qty, salePrice, payment); setSaleOpen(false); };
  return <>
    <div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString()}</p><h1>{ownerName ? `Good day ${ownerName}` : "Good day"}</h1></div><button className="outline-button" onClick={onRefresh}>Sync</button></div>
    <div className="metric-grid">
      <div className="metric-card"><span>SALES TODAY</span><strong>{naira(salesTotal, store.currency_code || "NGN")}</strong></div>
      <div className="metric-card"><span>ITEMS SOLD TODAY</span><strong>{itemsSold}</strong></div>
      <div className="metric-card"><span>HOURS OPEN TODAY</span><strong>{new Date().getHours() - 8}h</strong></div>
      <div className="metric-card"><span>CASH VARIANCE</span><strong>{naira(0, store.currency_code || "NGN")}</strong><small>Until EOD is done</small></div>
    </div>
    <section className="panel"><div className="panel-head"><h2>Staff live status</h2><span>{staffCount} staff</span></div>{staff.length ? staff.map((person) => { const latest = latestStatus(person.id); const status = latest?.status || (person.active ? "on_duty" : "off_duty"); return <div className="person-row" key={person.id}><div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div><div><strong>{person.name}</strong><small>{status === "on_duty" ? "On Duty" : status === "on_break" ? "On Break" : status === "absent" ? "Absent" : "Off Duty"}{latest ? ` since ${new Date(latest.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</small></div><span className={`status ${status}`}>{status.replace("_", " ")}</span></div>; }) : <Empty action="Invite staff in Staff tab" />}</section>
    <CustomerActionCard onOpen={onOpenCustomerAction} />
    <section className="panel"><div className="panel-head"><h2>Inquiry &amp; Record Sale</h2><span>{inquiriesToday} today</span></div>{inquiriesToday ? <p className="muted">Customer questions are ready to follow up in Grow.</p> : <Empty action="Log a customer question or record a sale with Card B" />}</section>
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
  const save = async () => { if (!form.name.trim()) return toast.error("Item name is required"); const item: Product = { id: crypto.randomUUID(), name: form.name.trim(), category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), costPrice: owner ? Number(form.cost || 0) : undefined, quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staffName }; const next = [item, ...products]; if (supabase) await upsertCloudRows("inventory", store.id, [item]); else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(next)); setProducts(next); setForm({ name: "", category: "Dress", size: "", colour: "", price: "", cost: "", qty: "1", sku: "", location: "", notes: "" }); setPhoto(""); toast.success("Item saved"); };
  const saveIndividualItem = async (item: ManualInventoryItem) => {
    if (supabase) await upsertCloudRows("inventory", store.id, [item]);
    else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...products]));
    setProducts((current) => [item, ...current]);
  };
  const remove = async (id: string) => { if (!owner) return toast.error("Ask owner to remove this item"); const next = products.filter((item) => item.id !== id); await upsertCloudRows("inventory", store.id, next); setProducts(next); };
  const categories = ["All", ...Array.from(new Set(products.map((item) => item.category || "Other")))];
  return <>
    <div className="page-heading"><div><p className="eyebrow">STOCK CONTROL</p><h1>Inventory</h1></div></div>
    <div className="mode-toggle"><button type="button" className={mode === "shelf" ? "active" : ""} disabled={aiBusy} onClick={() => setMode("shelf")}><Camera size={16} /> Shelf Snap</button><button type="button" className={mode === "individual" ? "active" : ""} disabled={aiBusy} onClick={() => setMode("individual")}><Box size={16} /> Individual Snap</button></div>
    {mode === "individual" ? <ManualInventoryEntry store={store} addedBy={staffName} showCostPrice={owner} onSave={saveIndividualItem} /> : <section className="panel"><label className="upload-box"><input type="file" accept="image/*" capture="environment" disabled={aiBusy} onChange={(e) => { void inputPhoto(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} /><Camera size={22} /><strong>{aiBusy ? "Preparing photo and analyzing…" : "Take or upload shelf photo"}</strong><small>{aiBusy ? "Large photos are resized before analysis" : "AI suggests shelf item details for review"}</small></label>{photo && <img className="photo-preview" src={photo} alt="Inventory shelf snap" />}
      <div className="form-grid">
        {([["name","Item name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling price"],...(owner ? [["cost","Cost price"] as [string,string]] : []),["qty","Quantity"],["sku","SKU"],["location","Shelf location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{["price","cost"].includes(key) ? `${label} (${store.currency_code || "NGN"})` : label}</span><input type={["price","cost","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}
        <label className="full"><span>Notes</span><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
      </div><div className="button-row"><button className="primary-button" onClick={() => void save()}><Check size={15} /> Save All</button><button className="outline-button" onClick={() => setForm({ name: "", category: "Dress", size: "", colour: "", price: "", cost: "", qty: "1", sku: "", location: "", notes: "" })}><Plus size={15} /> Add Another</button></div>
    </section>}
    <section className="panel"><div className="panel-head"><h2>Inventory list</h2><span>{list.length} items</span></div><div className="filter-row"><label><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search inventory" /></label><select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>{list.length ? list.map((item) => <article className="inventory-row" key={item.id}>{item.image ? <img src={item.image} alt="" /> : <div className="avatar"><Box size={16} /></div>}<div><strong>{item.name}</strong><small>{item.size || "Free Size"} · {item.colour || "Colour"} · {naira(item.price, store.currency_code || "NGN")}</small>{item.quantity <= 3 && <small className="danger">Low stock</small>}</div><div className="qty-controls"><button onClick={() => setProducts(products.map((row) => row.id === item.id ? { ...row, quantity: row.quantity + 1 } : row))}>+</button><b>{item.quantity}</b><button onClick={() => setProducts(products.map((row) => row.id === item.id ? { ...row, quantity: Math.max(0, row.quantity - 1) } : row))}>−</button></div>{owner && <button className="icon-button" title="Delete" onClick={() => void remove(item.id)}><Trash2 size={15} /></button>}</article>) : <Empty action="Take a photo to add the first item" />}</section>
  </>;
}

function EmployeeInvitationDialog({ store, onClose }: { store: CloudStore; onClose: () => void }) {
  const join = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/join`;
  const [invitation, setInvitation] = useState<StaffInvitation | null>(null);
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [invitationLoading, setInvitationLoading] = useState(true);
  const [invitationError, setInvitationError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (supabase) {
          const current = await getLatestStaffInvitation(store.id);
          if (active) setInvitation(current);
        } else {
          const saved = JSON.parse(localStorage.getItem(`storetally-${store.id}-invitation`) || "null") as StaffInvitation | null;
          if (active) setInvitation(saved);
        }
      } catch (error) {
        if (active) setInvitationError(error instanceof Error ? error.message : "Could not load the invitation code.");
      } finally {
        if (active) setInvitationLoading(false);
      }
    })();
    return () => { active = false; };
  }, [store.id]);

  const expired = invitation ? Boolean(invitation.revoked_at) || new Date(invitation.expires_at).getTime() <= Date.now() : false;
  const generate = async () => {
    setInvitationBusy(true);
    setInvitationError("");
    try {
      if (supabase) {
        setInvitation(await generateStaffInvitation(store.id));
      } else {
        const bytes = crypto.getRandomValues(new Uint8Array(5));
        const code = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
        const next = { code, expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() };
        localStorage.setItem(`storetally-${store.id}-invitation`, JSON.stringify(next));
        setInvitation(next);
      }
      toast.success("New staff invitation code generated");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not generate an invitation code.";
      setInvitationError(message);
      toast.error("Could not generate invitation code", { description: message });
    } finally {
      setInvitationBusy(false);
    }
  };
  const copy = async () => {
    if (!invitation?.code || expired) return toast.error(expired ? "This code has expired. Generate a new one." : "Generate an invitation code first.");
    try {
      await navigator.clipboard.writeText(`${join}?code=${encodeURIComponent(invitation.code)}`);
      toast.success("Invitation link copied");
    } catch (error) {
      toast.error("Could not copy the invitation link", { description: error instanceof Error ? error.message : "Share the code manually instead." });
    }
  };
  return <div className="modal-layer" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <button type="button" className="sheet-backdrop" aria-label="Close employee invitation" onClick={onClose} />
    <section className="settings-sheet team-invitation-sheet" role="dialog" aria-modal="true" aria-labelledby="employee-invitation-title">
      <div className="sheet-header">
        <div><p className="eyebrow">TEAM MANAGEMENT</p><h2 id="employee-invitation-title">Invite an employee</h2></div>
        <button type="button" className="icon-button" aria-label="Close invitation" onClick={onClose}><X size={18} /></button>
      </div>
      <p className="muted">Generate a one-time join code and share it with the employee. They can apply to join {store.name}; approve their request from Team Management.</p>
      <section className="panel team-invitation-card">
        <div className="panel-head"><h3>Invitation code</h3></div>
        {invitation ? <>
          <code className="team-invitation-code">{invitation.code}</code>
          <p className="muted">{expired ? "This code has expired. Generate a new one to invite employees." : `Expires ${new Date(invitation.expires_at).toLocaleString()}`}</p>
          {!expired && <a className="text-action" href={`${join}?code=${encodeURIComponent(invitation.code)}`}>Open employee join page</a>}
        </> : <p className="muted">No invitation code is available yet. Generate one to get started.</p>}
        {invitationError && <p className="danger" role="alert">{invitationError}</p>}
        <div className="button-row team-invitation-actions">
          <button type="button" className="primary-button" disabled={invitationBusy || invitationLoading} onClick={() => void generate()}>
            {invitationLoading ? "Loading invitation…" : invitationBusy ? "Generating…" : invitation ? "Generate new code" : "Generate invite code"}
          </button>
          {invitation && !expired && <button type="button" className="outline-button" onClick={() => void copy()}>Copy invitation link</button>}
        </div>
      </section>
    </section>
  </div>;
}

function OwnerStaff({ store, staff, applications, statuses, onReview }: { store: CloudStore; staff: StoreRosterMember[]; applications: StaffApplication[]; statuses: StatusRow[]; onReview: (app: StaffApplication, status: "approved" | "rejected") => Promise<void> }) {
  const [invitationOpen, setInvitationOpen] = useState(false);
  const employees = staff.filter((person) => person.role !== "owner");
  const managers = employees.filter((person) => person.role === "manager");
  const regularStaff = employees.filter((person) => person.role === "staff");
  const pending = applications.filter((application) => application.status === "pending");
  return <>
    <div className="page-heading team-page-heading"><div><p className="eyebrow">TEAM MANAGEMENT</p><h1>Team</h1></div><button type="button" className="primary-button" onClick={() => setInvitationOpen(true)}><Plus size={16} /> Add Employee</button></div>
    <section className="team-summary" aria-label="Team totals">
      <article><span>Total employees</span><strong>{employees.length}</strong></article>
      <article><span>Managers</span><strong>{managers.length}</strong></article>
      <article><span>Regular staff</span><strong>{regularStaff.length}</strong></article>
      <article><span>Pending join requests</span><strong>{pending.length}</strong></article>
    </section>
    <section className="panel team-table-panel"><div className="panel-head"><h2>Employees</h2><span>{employees.length} people</span></div>
      {employees.length ? <div className="team-table" role="table" aria-label="Business employees">
        <div className="team-table-row team-table-head" role="row"><strong>Employee Name</strong><strong>Role</strong><strong>Status</strong><strong>Actions</strong></div>
        {employees.map((person) => {
          const latest = statuses.find((row) => row.staff_id === person.id);
          const status = person.active ? (latest?.status?.replace("_", " ") || "Active") : "Inactive";
          return <div className="team-table-row" role="row" key={person.id}>
            <div className="team-person"><div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div><div><strong>{person.name}</strong><small>{person.email || person.phone || "No contact"}</small></div></div>
            <span className={`team-role ${person.role === "manager" ? "manager" : "staff"}`}>{person.role === "manager" ? "Manager" : "Staff"}</span>
            <span className="team-status">{status}</span>
            <button type="button" className="icon-button team-action" aria-label={`Manage ${person.name}`} title="Team actions coming next" onClick={() => toast.info("Employee management actions will be added in the next stage.")}><MoreIcon /></button>
          </div>;
        })}
      </div> : <Empty action={pending.length ? "No approved employees yet. Review pending join requests below." : "No employees yet. Share an invitation link with Add Employee."} />}
    </section>
    {pending.length > 0 && <section className="panel"><div className="panel-head"><h2>Pending approvals</h2><span>{pending.length}</span></div>{pending.map((application) => <div className="person-row" key={application.id}><div className="avatar">{application.name.slice(0, 2).toUpperCase()}</div><div><strong>{application.name}</strong><small>{application.email} · {store.name}</small></div><div className="button-row"><button type="button" className="primary-button" onClick={() => void onReview(application, "approved")}>Approve</button><button type="button" className="outline-button" onClick={() => void onReview(application, "rejected")}>Reject</button></div></div>)}</section>}
    {invitationOpen && <EmployeeInvitationDialog store={store} onClose={() => setInvitationOpen(false)} />}
  </>;
}

function MoreIcon() { return <span aria-hidden="true">•••</span>; }

function Grow({ sales, inquiries, products }: { sales: Sale[]; inquiries: Inquiry[]; products: Product[] }) {
  const totals = new Map<string, number>();
  sales.forEach((sale) => totals.set(sale.item, (totals.get(sale.item) || 0) + sale.quantity));
  const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <><div className="page-heading"><div><p className="eyebrow">GROW</p><h1>Sales intelligence</h1></div></div><section className="panel"><h2>Top selling items this week</h2>{top.length ? top.map(([name, qty]) => <div className="grow-row" key={name}><strong>{name}</strong><b>{qty} sold</b></div>) : <Empty action="Record a sale to see trends" />}</section><section className="panel"><h2>Sales this week vs last week</h2><BarChart3 size={36} /><p className="muted">Calculated from recorded sales dates.</p></section><section className="panel"><h2>Inquiries converted to sales</h2><strong>{inquiries.filter((item) => item.status === "Sold").length}</strong></section><section className="panel tip"><SparkIcon /><div><strong>Restock tip</strong><p>{top[0] ? `Your ${top[0][0]} sell fastest - restock them.` : "Record sales to generate a restock tip."}</p></div></section></>;
}
function SparkIcon() { return <BarChart3 size={20} />; }

function Report({ sales, staff, statuses, attendance, inquiries, products, eod, currencyCode }: { sales: Sale[]; staff: StoreRosterMember[]; statuses: StatusRow[]; attendance: AttendanceRecord[]; inquiries: Inquiry[]; products: Product[]; eod: Record<string, unknown>[]; currencyCode: string }) {
  const dates = [...new Set([...sales.map((sale) => sale.date), ...eod.map((row) => String(row.date || ""))].filter(Boolean))].sort().reverse();
  const lowStock = products.filter((item) => item.quantity <= 3);
  const variances = eod.filter((row) => Number(row.variance || 0) !== 0);
  const openInquiries = inquiries.filter((item) => item.status !== "Sold");
  return <>
    <div className="page-heading"><div><p className="eyebrow">REPORT</p><h1>Business report</h1></div></div>
    <section className="panel"><h2>Overall daily sales</h2>{dates.length ? dates.map((date) => {
      const rows = sales.filter((sale) => sale.date === date);
      const total = rows.reduce((sum, row) => sum + row.amount, 0);
      const items = rows.reduce((sum, row) => sum + row.quantity, 0);
      const reconciliation = eod.find((row) => row.date === date);
      return <div className="grow-row" key={date}>
        <div><strong>{date}</strong><small>{rows.length} orders · {items} items · {naira(total, currencyCode)}</small></div>
        <b>{reconciliation ? `Variance ${naira(Number(reconciliation.variance || 0), currencyCode)}` : "Not reconciled"}</b>
      </div>;
    }) : <Empty action="Record a sale to build report history" />}</section>
    <section className="panel"><div className="panel-head"><h2>Inventory snapshot</h2><span>{products.length} products · {products.reduce((sum, item) => sum + item.quantity, 0)} units</span></div>
      {lowStock.length ? lowStock.map((item) => <div className="grow-row" key={item.id}><strong>{item.name}</strong><span>{item.quantity} remaining · {item.quantity <= 0 ? "Out of stock" : "Low stock"}</span></div>) : <p className="muted">No low-stock items.</p>}
      <details className="report-inventory-details"><summary>View all inventory quantities</summary>{products.map((item) => <div className="grow-row" key={item.id}><strong>{item.name}</strong><span>{item.quantity} units{item.location ? ` · ${item.location}` : ""}</span></div>)}</details>
    </section>
    <section className="panel"><div className="panel-head"><h2>Disputes &amp; exceptions</h2><span>{variances.length + openInquiries.length} items</span></div>
      {variances.map((row) => <div className="grow-row" key={`variance-${String(row.id || row.date)}`}><div><strong>Cash variance · {String(row.date || "Date unavailable")}</strong><small>{String(row.notes || "End-of-day reconciliation mismatch")}</small></div><b>{naira(Number(row.variance || 0), currencyCode)}</b></div>)}
      {openInquiries.map((item) => <div className="grow-row" key={item.id}><div><strong>Open customer inquiry · {item.customer_name}</strong><small>{item.what_asked} · {item.phone}</small></div><span className="status">{item.status}</span></div>)}
      {!variances.length && !openInquiries.length && <p className="muted">No cash variances or unresolved inquiries.</p>}
    </section>
    <StaffShiftReport staff={staff} attendance={attendance} statusLogs={statuses} />
  </>;
}
function Empty({ action }: { action: string }) { return <div className="empty-state"><p className="muted">{action}</p></div>; }
