import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  CircleDollarSign,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  RefreshCw,
  Store,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import {
  listAttendanceRecords,
  listNotifications,
  listStaff,
  listStaffStatusLogs,
  loadAccount,
  loadCloudRows,
  loadRolePermissions,
  recordBusinessSale,
  signOut,
  supabase,
  upsertCloudRows,
  uploadProof,
  type AttendanceRecord,
  type CloudStore,
  type InAppNotification,
  type StoreRosterMember,
} from "@/lib/supabase";
import type { BusinessRole } from "@/lib/roleAccess";
import { dashboardPathForRole } from "@/lib/roleAccess";
import type { CustomerInquiry } from "@/components/CustomerActionCard";
import SalesWorkspace, { type ManualSaleInput, type NewPhotoSaleItem } from "@/components/SalesWorkspace";
import ManualInventoryEntry, { type ManualInventoryItem } from "@/components/ManualInventoryEntry";
import StaffShiftReport from "@/components/StaffShiftReport";

type ManagerTab = "overview" | "staff" | "inventory" | "sales" | "inquiries" | "reports";
type Product = {
  id: string;
  name: string;
  category?: string;
  size?: string;
  colour?: string;
  price: number;
  costPrice?: number;
  quantity: number;
  image?: string;
  sku?: string;
  location?: string;
  notes?: string;
  added_by?: string;
};
type Sale = {
  id: string;
  date: string;
  item: string;
  quantity: number;
  amount: number;
  payment: string;
  staff?: string;
  staff_id?: string;
  customer?: string;
  phone?: string;
  inventory_id?: string;
};
type Inquiry = CustomerInquiry;
type StaffActivity = {
  id: string;
  store_id: string;
  staff_id: string;
  status: "on_duty" | "on_break" | "off_duty" | "absent";
  created_at: string;
  cash_handled?: number | null;
  proof_path?: string | null;
};
type EodReconciliation = { id: string; date: string; variance: number; notes?: string | null };
type InventoryChange = {
  id: string;
  inventory_id: string;
  change_type: "insert" | "update" | "delete";
  changed_by?: string | null;
  previous_data?: Product | null;
  next_data?: Product | null;
  created_at: string;
};
type DailyReport = {
  id: string;
  report_date: string;
  generated_at: string;
  payload: Record<string, unknown>;
  delivery_status: string;
};
type ManagerData = {
  permissions: Set<string>;
  staff: StoreRosterMember[];
  sales: Sale[];
  products: Product[];
  inquiries: Inquiry[];
  attendance: AttendanceRecord[];
  activities: StaffActivity[];
  activitiesError: string;
  eod: EodReconciliation[];
  notifications: InAppNotification[];
  reports: DailyReport[];
  inventoryHistory: InventoryChange[];
  historyError: string;
};

const today = () => new Date().toISOString().slice(0, 10);
const currency = (amount: number, currencyCode = "NGN") =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: currencyCode, maximumFractionDigits: 0 }).format(Number(amount || 0));
const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the captured photo."));
  reader.onerror = () => reject(reader.error || new Error("Could not read the captured photo."));
  reader.readAsDataURL(file);
});
const permissionLabels: Record<string, string> = {
  "attendance.read": "attendance viewing",
  "eod.read": "end-of-day reconciliation viewing",
  "inventory.read": "inventory viewing",
  "inventory.write": "stock updates",
  "inquiries.read": "inquiry viewing",
  "inquiries.write": "inquiry updates",
  "reports.read": "reports",
  "sales.read": "sales viewing",
  "sales.write": "sales recording",
};

const emptyData: ManagerData = {
  permissions: new Set(),
  staff: [],
  sales: [],
  products: [],
  inquiries: [],
  attendance: [],
  activities: [],
  activitiesError: "",
  eod: [],
  notifications: [],
  reports: [],
  inventoryHistory: [],
  historyError: "",
};

export default function ManagerDashboard() {
  const [, navigate] = useLocation();
  const [store, setStore] = useState<CloudStore>();
  const [businesses, setBusinesses] = useState<CloudStore[]>([]);
  const [manager, setManager] = useState<StoreRosterMember>();
  const [profileName, setProfileName] = useState("");
  const [tab, setTab] = useState<ManagerTab>("overview");
  const [data, setData] = useState<ManagerData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [authorizationError, setAuthorizationError] = useState("");
  const [loadError, setLoadError] = useState("");
  const dataRequestId = useRef(0);

  const loadDashboardData = async (storeId: string, userId: string): Promise<ManagerData> => {
    if (!supabase) {
      const permissionsRaw = localStorage.getItem(`storetally-${storeId}-manager-permissions`) || "[]";
      const permissions = new Set(JSON.parse(permissionsRaw) as string[]);
      return {
        ...emptyData,
        permissions,
        sales: JSON.parse(localStorage.getItem(`storetally-${storeId}-sales`) || "[]") as Sale[],
        products: JSON.parse(localStorage.getItem(`storetally-${storeId}-inventory`) || "[]") as Product[],
        inquiries: JSON.parse(localStorage.getItem(`storetally-${storeId}-inquiries`) || "[]") as Inquiry[],
        attendance: JSON.parse(localStorage.getItem(`storetally-${storeId}-attendance`) || "[]") as AttendanceRecord[],
        staff: JSON.parse(localStorage.getItem(`storetally-${storeId}-staff`) || "[]") as StoreRosterMember[],
        activities: JSON.parse(localStorage.getItem(`storetally-${storeId}-statuses`) || "[]") as StaffActivity[],
        eod: JSON.parse(localStorage.getItem(`storetally-${storeId}-eod`) || "[]") as EodReconciliation[],
      };
    }

    const permissions = await loadRolePermissions(storeId, userId);
    const canRead = (name: string) => permissions.has(name);
    const [staff, sales, products, inquiries, attendance, notifications, reports, eod] = await Promise.all([
      listStaff(storeId),
      canRead("sales.read") ? loadCloudRows<Sale>("sales", storeId, { resolveProofs: false }) : Promise.resolve([]),
      canRead("inventory.read") ? loadCloudRows<Product>("inventory", storeId) : Promise.resolve([]),
      canRead("inquiries.read") ? loadCloudRows<Inquiry>("inquiries", storeId) : Promise.resolve([]),
      canRead("attendance.read") ? listAttendanceRecords(storeId) : Promise.resolve([]),
      listNotifications(storeId, userId),
      canRead("reports.read")
        ? (async () => {
          const { data: rows, error } = await supabase!.from("daily_business_reports").select("id,report_date,generated_at,payload,delivery_status").eq("store_id", storeId).order("report_date", { ascending: false }).limit(14);
          if (error) throw error;
          return (rows || []) as DailyReport[];
        })()
        : Promise.resolve([]),
      canRead("eod.read")
        ? (async () => {
          const { data: rows, error } = await supabase!.from("eod_reconciliations").select("id,date,variance,notes").eq("store_id", storeId).order("date", { ascending: false });
          if (error) throw error;
          return (rows || []) as EodReconciliation[];
        })()
        : Promise.resolve([]),
    ]);

    let activities: StaffActivity[] = [];
    let activitiesError = "";
    if (canRead("attendance.read")) {
        try {
          activities = await listStaffStatusLogs(storeId);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Could not load staff status logs.";
          console.error("StoreTally manager staff status logs load failed", error);
          activitiesError = message.includes("permission denied")
            ? `${message}. Confirm you are signed in and rerun the latest compatibility migration; do not grant access to anon.`
            : message;
        }
    }

    let inventoryHistory: InventoryChange[] = [];
    let historyError = "";
    if (canRead("inventory.read")) {
      const { data: changes, error } = await supabase.from("inventory_history")
        .select("id,inventory_id,change_type,changed_by,previous_data,next_data,created_at")
        .eq("store_id", storeId)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) {
        historyError = `Could not load inventory history: ${error.message}`;
      } else {
        inventoryHistory = (changes || []) as InventoryChange[];
      }
    }

    return { permissions, staff, sales, products, inquiries, attendance, activities, activitiesError, eod, notifications, reports, inventoryHistory, historyError };
  };

  const refresh = async (storeId?: string, userId?: string) => {
    const targetStoreId = storeId || store?.id;
    const targetUserId = userId || manager?.auth_user_id || manager?.id;
    if (!targetStoreId || !targetUserId) return;
    const requestId = ++dataRequestId.current;
    setRefreshing(true);
    setLoadError("");
    try {
      const next = await loadDashboardData(targetStoreId, targetUserId);
      if (requestId === dataRequestId.current) setData(next);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load manager data.";
      if (requestId === dataRequestId.current) {
        setLoadError(message);
        toast.error("Could not refresh manager dashboard", { description: message });
      }
    } finally {
      if (requestId === dataRequestId.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  };

  const recordManualSale = async (saleInput: ManualSaleInput) => {
    if (!store || !manager) throw new Error("Manager session is unavailable.");
    if (!data.permissions.has("sales.write")) throw new Error("Sales recording is not enabled for your account.");
    const product = data.products.find((item) => item.id === saleInput.inventoryId);
    if (!product) throw new Error("This item is no longer in the inventory.");
    if (!Number.isInteger(saleInput.quantity) || saleInput.quantity < 1 || saleInput.quantity > product.quantity) {
      throw new Error("Enter a quantity within the available stock.");
    }
    if (!Number.isFinite(saleInput.unitPrice) || saleInput.unitPrice < 0) throw new Error("Enter a valid selling price.");
    const saleId = crypto.randomUUID();
    const result = supabase
      ? await recordBusinessSale({
        storeId: store.id,
        saleId,
        inventoryId: product.id,
        quantity: saleInput.quantity,
        unitPrice: saleInput.unitPrice,
        payment: saleInput.payment,
        customer: saleInput.customer,
        phone: saleInput.phone,
      })
      : {
        itemName: product.name,
        saleAmount: saleInput.unitPrice * saleInput.quantity,
        stockLeft: product.quantity - saleInput.quantity,
        inventoryId: product.id,
      };
    const updatedProduct = { ...product, quantity: result.stockLeft };
    const sale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: saleInput.quantity,
      amount: result.saleAmount,
      payment: saleInput.payment,
      staff: manager.name,
      staff_id: manager.id,
      inventory_id: result.inventoryId,
      customer: saleInput.customer,
      phone: saleInput.phone,
    };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...data.sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(data.products.map((item) => item.id === product.id ? updatedProduct : item)));
    }
    setData((current) => ({
      ...current,
      sales: [sale, ...current.sales],
      products: current.products.map((item) => item.id === product.id ? updatedProduct : item),
    }));
    toast.success("Sale recorded and inventory updated.");
  };

  const recordPhotoSale = async (inventoryId: string | null, newItem?: NewPhotoSaleItem) => {
    if (!store || !manager) throw new Error("Manager session is unavailable.");
    if (!newItem) {
      const product = data.products.find((item) => item.id === inventoryId);
      if (!product) throw new Error("This item is no longer in the inventory.");
      return recordManualSale({ inventoryId: product.id, quantity: 1, unitPrice: product.price, payment: "Cash" });
    }
    if (!data.permissions.has("inventory.write")) throw new Error("Inventory updates are not enabled for your account.");
    const name = newItem.name.trim();
    if (!name || !Number.isFinite(newItem.price) || newItem.price < 0) throw new Error("Enter a valid item name and price.");
    if (!Number.isInteger(newItem.stock) || newItem.stock < 1) throw new Error("Stock must be at least one.");
    const id = crypto.randomUUID();
    const image = supabase ? await uploadProof(store.id, newItem.photo, "inventory") : await fileAsDataUrl(newItem.photo);
    const product: Product = { id, name, price: newItem.price, quantity: newItem.stock, image, added_by: manager.name };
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
      : { itemName: name, saleAmount: newItem.price, stockLeft: newItem.stock - 1, inventoryId: id };
    const savedProduct = { ...product, name: result.itemName, quantity: result.stockLeft };
    const sale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: 1,
      amount: result.saleAmount,
      payment: "Cash",
      staff: manager.name,
      staff_id: manager.id,
      inventory_id: result.inventoryId,
    };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...data.sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([savedProduct, ...data.products]));
    }
    setData((current) => ({ ...current, sales: [sale, ...current.sales], products: [savedProduct, ...current.products] }));
    toast.success("Item added and sale recorded.");
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabase) {
          const session = JSON.parse(localStorage.getItem("storetally_current_session") || "null") as {
            user?: { id?: string; name?: string; role?: BusinessRole; active?: boolean };
            store?: CloudStore;
          } | null;
          if (session?.user?.role !== "manager" || !session.store?.id) {
            navigate(dashboardPathForRole(session?.user?.role) || "/");
            return;
          }
          if (session.user.active === false) {
            setAuthorizationError("This manager account is inactive. Ask the owner to restore access.");
            return;
          }
          const selected = { ...session.store, role: "manager" as const };
          const demoManager: StoreRosterMember = {
            id: session.user.id || "demo-manager",
            store_id: selected.id,
            staff_code: "MGR",
            name: session.user.name || "Manager",
            active: true,
            auth_user_id: session.user.id || "demo-manager",
            role: "manager",
          };
          if (!active) return;
          setStore(selected);
          setBusinesses([selected]);
          setManager(demoManager);
          setProfileName(session.user.name || "Manager");
          localStorage.setItem("current_store_id", selected.id);
          await refresh(selected.id, demoManager.auth_user_id || demoManager.id);
          return;
        }

        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!authData.user) {
          navigate("/");
          return;
        }
        const account = await loadAccount(authData.user);
        const managerBusinesses = account.stores.filter((item) => item.role === "manager");
        const preferredId = localStorage.getItem("current_store_id");
        const selected = managerBusinesses.find((item) => item.id === preferredId) || managerBusinesses[0];
        if (!selected) {
          const otherStore = account.stores.find((item) => item.role === "owner") || account.stores.find((item) => item.role === "staff");
          navigate(dashboardPathForRole(otherStore?.role) || "/");
          return;
        }
        const roster = await listStaff(selected.id);
        const currentManager = roster.find((person) => person.auth_user_id === authData.user!.id);
        if (!currentManager?.active || currentManager.role !== "manager") {
          setAuthorizationError("An active manager membership is required for this shop.");
          return;
        }
        if (!active) return;
        setStore(selected);
        setBusinesses(managerBusinesses);
        setManager(currentManager);
        setProfileName(account.profile.name || "Manager");
        localStorage.setItem("current_store_id", selected.id);
        await refresh(selected.id, authData.user.id);
      } catch (error) {
        if (active) {
          setAuthorizationError(error instanceof Error ? error.message : "Could not verify manager access.");
          setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [navigate]);

  const switchShop = async (storeId: string) => {
    const next = businesses.find((item) => item.id === storeId && item.role === "manager");
    if (!next || next.id === store?.id) return;
    const activeManager = manager;
    setData(emptyData);
    setTab("overview");
    setStore(next);
    localStorage.setItem("current_store_id", next.id);
    await refresh(next.id, activeManager?.auth_user_id || activeManager?.id);
  };

  const todaySales = useMemo(() => data.sales.filter((sale) => sale.date === today()), [data.sales]);
  const lowStock = useMemo(() => data.products.filter((item) => item.quantity <= 3), [data.products]);
  const unresolvedInquiries = useMemo(() => data.inquiries.filter((item) => item.status !== "Sold"), [data.inquiries]);
  const latestActivity = useMemo(() => {
    const latest = new Map<string, StaffActivity>();
    for (const row of data.activities) if (!latest.has(row.staff_id)) latest.set(row.staff_id, row);
    return latest;
  }, [data.activities]);
  const lateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const record of data.attendance) {
      if (record.status === "late") counts.set(record.staff_id, (counts.get(record.staff_id) || 0) + 1);
    }
    return counts;
  }, [data.attendance]);

  const updateStock = async (product: Product, change: number) => {
    if (!store || !data.permissions.has("inventory.write")) return toast.error("Stock updates are not enabled for this manager.");
    const nextQuantity = product.quantity + change;
    if (nextQuantity < 0) return toast.error("Stock quantity cannot be below zero.");
    try {
      await upsertCloudRows("inventory", store.id, [{ ...product, quantity: nextQuantity }]);
      await refresh(store.id, manager?.auth_user_id || manager?.id);
      toast.success("Stock updated");
    } catch (error) {
      toast.error("Could not update stock", { description: error instanceof Error ? error.message : "Try again." });
    }
  };

  const saveInventoryItem = async (item: ManualInventoryItem) => {
    if (!store || !manager) throw new Error("Manager session is unavailable.");
    if (!data.permissions.has("inventory.write")) throw new Error("Inventory updates are not enabled for your account.");
    if (supabase) await upsertCloudRows("inventory", store.id, [item]);
    else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...data.products]));
    setData((current) => ({ ...current, products: [item, ...current.products] }));
  };

  const updateInquiry = async (inquiry: Inquiry, status: Inquiry["status"]) => {
    if (!store || !data.permissions.has("inquiries.write")) return toast.error("Inquiry updates are not enabled for this manager.");
    const updated = {
      ...inquiry,
      status,
      follow_up_status: status === "Followed Up" ? "Followed up" : inquiry.follow_up_status,
    };
    try {
      await upsertCloudRows("inquiries", store.id, [updated]);
      setData((current) => ({ ...current, inquiries: current.inquiries.map((item) => item.id === inquiry.id ? updated : item) }));
      toast.success("Inquiry updated");
    } catch (error) {
      toast.error("Could not update inquiry", { description: error instanceof Error ? error.message : "Try again." });
    }
  };

  const signOutManager = async () => {
    await signOut();
    localStorage.removeItem("storetally_current_session");
    localStorage.removeItem("current_store_id");
    navigate("/");
  };

  if (authorizationError) {
    return <main className="auth-page"><section className="auth-card">
      <div className="brand-mark">ST</div>
      <h1>Manager access required</h1>
      <p className="muted">{authorizationError}</p>
      <button type="button" className="outline-button full-button" onClick={() => void signOutManager()}>Return to sign in</button>
    </section></main>;
  }
  if (loading) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading manager dashboard…</p></section></main>;
  if (!store || !manager) return <main className="auth-page"><section className="auth-card"><p className="muted">Verifying manager access…</p></section></main>;

  const activeStaffCount = data.staff.filter((person) => person.active && person.role === "staff").length;
  const presentToday = data.attendance.filter((record) => record.work_date === today() && ["present", "late", "checked_out"].includes(record.status)).length;
  const pendingNotifications = data.notifications.filter((item) => !item.read_at);

  return <main className="dashboard-shell">
    <header className="dashboard-header">
      <div>
        <p className="eyebrow">MANAGER DASHBOARD</p>
        <h1>{store.name}</h1>
        {businesses.length > 1 && <label className="business-switcher manager-shop-switcher">
          <Store size={15} />
          <span className="sr-only">Switch assigned shop</span>
          <select aria-label="Switch assigned shop" value={store.id} onChange={(event) => void switchShop(event.target.value)}>
            {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
          </select>
        </label>}
      </div>
      <div className="header-actions">
        <button type="button" className="icon-button" title="Refresh dashboard" aria-label="Refresh dashboard" disabled={refreshing} onClick={() => void refresh()}>
          <RefreshCw size={17} className={refreshing ? "manager-refreshing" : ""} />
        </button>
        <button type="button" className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => void signOutManager()}><LogOut size={18} /></button>
      </div>
    </header>

    <aside className="owner-sidebar manager-sidebar" aria-label="Manager navigation">
      <div className="owner-sidebar-business"><Store size={18} /><div><strong>{store.name}</strong><small>Manager workspace</small></div></div>
      {([
        ["overview", LayoutDashboard, "Overview"],
        ["staff", UsersRound, "Staff"],
        ["inventory", Boxes, "Inventory"],
        ["sales", CircleDollarSign, "Sales"],
        ["inquiries", MessageSquareText, "Inquiries"],
        ["reports", BarChart3, "Reports"],
      ] as const).map(([id, Icon, label]) => <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
        <Icon size={17} /><span>{label}</span>
        {id === "inquiries" && unresolvedInquiries.length > 0 && <b className="sidebar-count">{unresolvedInquiries.length}</b>}
      </button>)}
    </aside>

    <div className="dashboard-content owner-dashboard-content manager-dashboard-content">
      {loadError && <div className="manager-error" role="alert">{loadError}</div>}
      {data.permissions.size === 0 && <div className="manager-permission-note">
        <AlertTriangle size={17} />
        <span>No operational permissions have been assigned yet. Ask the owner to grant only the tasks you need.</span>
      </div>}
      {tab === "overview" && <section>
        <div className="page-heading"><div><p className="eyebrow">{store.business_category || "SHOP OPERATIONS"} · {new Date().toLocaleDateString()}</p><h1>Good day {profileName.split(/\s+/)[0] || "Manager"}</h1></div></div>
        <section className="overview-grid" aria-label="Daily shop overview">
          <article><span>Sales today</span><strong>{data.permissions.has("sales.read") ? currency(todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0), store.currency_code) : "Restricted"}</strong></article>
          <article><span>Inventory / low stock</span><strong>{data.permissions.has("inventory.read") ? `${data.products.length} / ${lowStock.length}` : "Restricted"}</strong></article>
          <article><span>Staff present today</span><strong>{data.permissions.has("attendance.read") ? `${presentToday} / ${activeStaffCount}` : "Restricted"}</strong></article>
          <article><span>Open inquiries</span><strong>{data.permissions.has("inquiries.read") ? unresolvedInquiries.length : "Restricted"}</strong></article>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Operational notifications</h2><span>{pendingNotifications.length} unread</span></div>
          {lowStock.length > 0 && data.permissions.has("inventory.read") && <div className="manager-notice"><AlertTriangle size={16} /><span><strong>{lowStock.length} low-stock products</strong><small>Review the inventory section before replenishment.</small></span><button type="button" className="text-action" onClick={() => setTab("inventory")}>Review</button></div>}
          {unresolvedInquiries.length > 0 && data.permissions.has("inquiries.read") && <div className="manager-notice"><MessageSquareText size={16} /><span><strong>{unresolvedInquiries.length} unresolved inquiries</strong><small>Follow up with customers who are waiting.</small></span><button type="button" className="text-action" onClick={() => setTab("inquiries")}>Review</button></div>}
          {pendingNotifications.map((notice) => <div className="manager-notice" key={notice.id}><Bell size={16} /><span><strong>{notice.title}</strong><small>{notice.body} · {dateTime(notice.created_at)}</small></span></div>)}
          {!lowStock.length && !unresolvedInquiries.length && !pendingNotifications.length && <p className="muted">No new operational alerts.</p>}
        </section>
      </section>}

      {tab === "staff" && <section>
        <div className="page-heading"><div><p className="eyebrow">TEAM OPERATIONS</p><h1>Staff</h1></div></div>
        <section className="team-summary">
          <article><span>Active staff</span><strong>{activeStaffCount}</strong></article>
          <article><span>Attendance records</span><strong>{data.permissions.has("attendance.read") ? data.attendance.length : "—"}</strong></article>
          <article><span>Late arrivals</span><strong>{data.permissions.has("attendance.read") ? data.attendance.filter((record) => record.status === "late").length : "—"}</strong></article>
          <article><span>Activity updates</span><strong>{data.permissions.has("attendance.read") ? data.activities.length : "—"}</strong></article>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Assigned shop employees</h2><span>{data.staff.length} people</span></div>
          {data.staff.map((person) => {
            const latest = latestActivity.get(person.id);
            return <article className="person-row" key={person.id}>
              <div className="avatar">{person.name.slice(0, 2).toUpperCase()}</div>
              <div><strong>{person.name}</strong><small>{person.role === "manager" ? "Manager" : "Staff"} · {person.staff_code}</small></div>
              <span className={`status ${latest?.status || (person.active ? "off_duty" : "absent")}`}>{latest?.status?.replace("_", " ") || (person.active ? "No recent status" : "Inactive")}</span>
              {data.permissions.has("attendance.read") && <small className="manager-late-count">{lateCounts.get(person.id) || 0} late</small>}
            </article>;
          })}
          {!data.staff.length && <p className="muted">No employees are assigned to this shop.</p>}
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Attendance history</h2><span>Recent records</span></div>
          {!data.permissions.has("attendance.read") ? <PermissionNotice permission="attendance.read" /> : data.attendance.slice(0, 20).map((record) => {
            const person = data.staff.find((member) => member.id === record.staff_id);
            return <div className="grow-row" key={record.id}>
              <div><strong>{person?.name || "Employee"}</strong><small>{record.work_date} · {dateTime(record.check_in_at)}</small>{record.check_in_proof_path && <a className="text-action" href={record.check_in_proof_path} target="_blank" rel="noreferrer">View check-in selfie</a>}</div>
              <span className={`status ${record.status}`}>{record.status.replace("_", " ")}</span>
            </div>;
          })}
          {data.permissions.has("attendance.read") && !data.attendance.length && <p className="muted">No attendance records are available.</p>}
        </section>
        {data.permissions.has("attendance.read") && <section className="panel">
          <div className="panel-head"><h2>Staff activity</h2><span>Latest updates</span></div>
          {data.activitiesError && <p className="manager-inline-note" role="status">{data.activitiesError}</p>}
          {data.activities.slice(0, 20).map((activity) => <div className="grow-row" key={activity.id}>
            <div><strong>{data.staff.find((person) => person.id === activity.staff_id)?.name || "Employee"}</strong><small>{dateTime(activity.created_at)}</small></div>
            <span className={`status ${activity.status}`}>{activity.status.replace("_", " ")}</span>
          </div>)}
          {!data.activitiesError && !data.activities.length && <p className="muted">No staff activity has been recorded.</p>}
        </section>}
      </section>}

      {tab === "inventory" && <section>
        <div className="page-heading"><div><p className="eyebrow">STOCK CONTROL</p><h1>Inventory</h1></div></div>
        {!data.permissions.has("inventory.read") ? <PermissionNotice permission="inventory.read" /> : <>
          <section className="team-summary">
            <article><span>Products</span><strong>{data.products.length}</strong></article>
            <article><span>Units in stock</span><strong>{data.products.reduce((sum, item) => sum + Number(item.quantity || 0), 0)}</strong></article>
            <article><span>Low stock</span><strong>{lowStock.length}</strong></article>
            <article><span>Discrepancies</span><strong>{data.products.filter((item) => item.quantity < 0).length}</strong></article>
          </section>
          {data.permissions.has("inventory.write") && <ManualInventoryEntry store={store!} addedBy={manager?.name || profileName} onSave={saveInventoryItem} />}
          <section className="panel">
            <div className="panel-head"><h2>Available stock</h2><span>{data.products.length} products</span></div>
            {data.products.map((product) => <article className="inventory-row" key={product.id}>
              {product.image ? <img src={product.image} alt="" /> : <div className="avatar"><Boxes size={16} /></div>}
              <div><strong>{product.name}</strong><small>{product.size || product.category || "Product"} · {product.colour || "—"} · {product.location || "No shelf assigned"}</small>{product.quantity <= 3 && <small className="danger">Low stock</small>}</div>
              <b className="manager-stock-count">{product.quantity}</b>
              {data.permissions.has("inventory.write") && <div className="manager-stock-actions">
                <button type="button" aria-label={`Decrease ${product.name} stock`} disabled={product.quantity <= 0 || refreshing} onClick={() => void updateStock(product, -1)}>−</button>
                <button type="button" aria-label={`Increase ${product.name} stock`} disabled={refreshing} onClick={() => void updateStock(product, 1)}>+</button>
              </div>}
            </article>)}
            {!data.products.length && <p className="muted">No inventory records are available.</p>}
            {data.permissions.has("inventory.read") && !data.permissions.has("inventory.write") && <p className="manager-inline-note">Stock updates are read-only for your current permissions.</p>}
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Inventory history</h2><span>Latest 30 changes</span></div>
            {data.historyError ? <p className="manager-inline-note" role="status">{data.historyError}</p> : data.inventoryHistory.map((change) => {
              const product = change.next_data || change.previous_data;
              return <div className="grow-row" key={change.id}>
                <div><strong>{product?.name || `Product ${change.inventory_id}`}</strong><small>{dateTime(change.created_at)} · {product?.quantity ?? "—"} units</small></div>
                <span className={`status ${change.change_type === "delete" ? "absent" : change.change_type === "insert" ? "done" : "on_break"}`}>{change.change_type}</span>
              </div>;
            })}
            {!data.historyError && !data.inventoryHistory.length && <p className="muted">No stock changes have been recorded yet.</p>}
          </section>
        </>}
      </section>}

      {tab === "sales" && <SalesWorkspace
        store={store!}
        sales={data.sales}
        products={data.products}
        canReadSales={data.permissions.has("sales.read")}
        canReadInventory={data.permissions.has("inventory.read")}
        canRecordSales={data.permissions.has("sales.write")}
        canAddInventory={data.permissions.has("inventory.write")}
        onManualSale={recordManualSale}
        onPhotoSale={recordPhotoSale}
      />}

      {tab === "inquiries" && <section>
        <div className="page-heading"><div><p className="eyebrow">CUSTOMER FOLLOW-UP</p><h1>Inquiries</h1></div></div>
        {!data.permissions.has("inquiries.read") ? <PermissionNotice permission="inquiries.read" /> : <>
          <section className="team-summary">
            <article><span>Total inquiries</span><strong>{data.inquiries.length}</strong></article>
            <article><span>Unresolved</span><strong>{unresolvedInquiries.length}</strong></article>
            <article><span>Followed up</span><strong>{data.inquiries.filter((item) => item.status === "Followed Up").length}</strong></article>
            <article><span>Converted</span><strong>{data.inquiries.filter((item) => item.status === "Sold").length}</strong></article>
          </section>
          <section className="panel">
            <div className="panel-head"><h2>Customer inquiries</h2><span>{unresolvedInquiries.length} unresolved</span></div>
            {data.inquiries.map((inquiry) => <article className="manager-inquiry" key={inquiry.id}>
              {inquiry.inquiry_photo && <img src={inquiry.inquiry_photo} alt={`Item asked about by ${inquiry.customer_name}`} />}
              <div className="manager-inquiry-main">
                <strong>{inquiry.customer_name}</strong>
                <small>{inquiry.phone} · {dateTime(inquiry.created_at)}</small>
                <p>{inquiry.what_asked || inquiry.item}</p>
                <small>Assigned to {inquiry.staff || "shop team"}</small>
              </div>
              {data.permissions.has("inquiries.write")
                ? <select aria-label={`Update inquiry from ${inquiry.customer_name}`} value={inquiry.status} onChange={(event) => void updateInquiry(inquiry, event.target.value as Inquiry["status"])}>
                  <option>Open</option><option>Followed Up</option><option>Sold</option>
                </select>
                : <span className="status">{inquiry.status}</span>}
            </article>)}
            {!data.inquiries.length && <p className="muted">No customer inquiries are available.</p>}
            {!data.permissions.has("inquiries.write") && <p className="manager-inline-note">Inquiry status is read-only for your current permissions.</p>}
          </section>
        </>}
      </section>}

      {tab === "reports" && <section>
        <div className="page-heading"><div><p className="eyebrow">OPERATIONAL REPORTING</p><h1>Reports</h1></div></div>
        {!data.permissions.has("reports.read") ? <PermissionNotice permission="reports.read" /> : <>
          <section className="overview-grid">
            <article><span>Today's sales</span><strong>{data.permissions.has("sales.read") ? currency(todaySales.reduce((sum, sale) => sum + Number(sale.amount || 0), 0), store.currency_code) : "Restricted"}</strong></article>
            <article><span>Attendance today</span><strong>{data.permissions.has("attendance.read") ? `${presentToday} present` : "Restricted"}</strong></article>
            <article><span>Low-stock products</span><strong>{data.permissions.has("inventory.read") ? lowStock.length : "Restricted"}</strong></article>
            <article><span>Unresolved inquiries</span><strong>{data.permissions.has("inquiries.read") ? unresolvedInquiries.length : "Restricted"}</strong></article>
          </section>
          {data.permissions.has("sales.read") && <section className="panel">
            <div className="panel-head"><h2>Sales today</h2><span>{todaySales.length} transactions</span></div>
            {todaySales.map((sale) => <div className="grow-row" key={sale.id}><div><strong>{sale.item}</strong><small>{sale.quantity} units · {sale.payment} · {sale.staff || "Staff"}</small></div><b>{currency(sale.amount, store.currency_code)}</b></div>)}
            {!todaySales.length && <p className="muted">No sales recorded today.</p>}
          </section>}
          {data.permissions.has("inventory.read") && <section className="panel">
            <div className="panel-head"><h2>Inventory snapshot</h2><span>{data.products.length} products · {data.products.reduce((sum, item) => sum + item.quantity, 0)} units</span></div>
            {lowStock.map((item) => <div className="grow-row" key={item.id}><strong>{item.name}</strong><span>{item.quantity} remaining · {item.quantity <= 0 ? "Out of stock" : "Low stock"}</span></div>)}
            {!lowStock.length && <p className="muted">No low-stock products.</p>}
            <details className="report-inventory-details"><summary>View all inventory quantities</summary>{data.products.map((item) => <div className="grow-row" key={item.id}><strong>{item.name}</strong><span>{item.quantity} units{item.location ? ` · ${item.location}` : ""}</span></div>)}</details>
            {data.inventoryHistory.slice(0, 10).map((change) => {
              const product = change.next_data || change.previous_data;
              return <div className="grow-row" key={change.id}><div><strong>{product?.name || "Inventory adjustment"}</strong><small>{change.change_type} · {dateTime(change.created_at)}</small></div><span>{product?.quantity ?? "—"} units</span></div>;
            })}
          </section>}
          {(data.permissions.has("inquiries.read") || data.permissions.has("eod.read")) && <section className="panel">
            <div className="panel-head"><h2>Disputes &amp; exceptions</h2><span>{(data.permissions.has("inquiries.read") ? unresolvedInquiries.length : 0) + (data.permissions.has("eod.read") ? data.eod.filter((entry) => Number(entry.variance) !== 0).length : 0)} items</span></div>
            {data.permissions.has("inquiries.read") && unresolvedInquiries.map((item) => <div className="grow-row" key={item.id}><div><strong>{item.status} inquiry · {item.customer_name}</strong><small>{item.what_asked} · {item.phone}</small></div><span className="status">{item.status}</span></div>)}
            {data.permissions.has("eod.read") && data.eod.filter((entry) => Number(entry.variance) !== 0).map((entry) => <div className="grow-row" key={entry.id}><div><strong>Cash variance · {entry.date}</strong><small>{entry.notes || "End-of-day reconciliation mismatch"}</small></div><b>{currency(entry.variance, store.currency_code)}</b></div>)}
            {!(data.permissions.has("inquiries.read") && unresolvedInquiries.length) && !(data.permissions.has("eod.read") && data.eod.some((entry) => Number(entry.variance) !== 0)) && <p className="muted">No unresolved inquiries or cash variances.</p>}
          </section>}
          {data.permissions.has("attendance.read") ? <StaffShiftReport staff={data.staff} attendance={data.attendance} statusLogs={data.activities} /> : <PermissionNotice permission="attendance.read" />}
          <section className="panel">
            <div className="panel-head"><h2>Daily operational summaries</h2><span>{data.reports.length} reports</span></div>
            {data.reports.map((report) => <div className="grow-row" key={report.id}>
              <div><strong>{report.report_date}</strong><small>Generated {dateTime(report.generated_at)}</small></div>
              <span className="status">{report.delivery_status.replace("_", " ")}</span>
            </div>)}
            {!data.reports.length && <p className="muted">No generated daily reports are available.</p>}
          </section>
        </>}
      </section>}
    </div>
  </main>;
}

function PermissionNotice({ permission }: { permission: string }) {
  return <div className="manager-permission-note">
    <AlertTriangle size={17} />
    <span>This action is unavailable. Ask the owner to grant {permissionLabels[permission] || permission} access for this shop.</span>
  </div>;
}
