import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Box, Camera, Check, Clock3, DollarSign, FileText, Image as ImageIcon, LogOut, Plus, Search, ShoppingBag } from "lucide-react";
import { getStaffApplicationForUser, listAttendanceRecords, listStaff, listStaffStatusLogs, loadAccount, loadCloudRows, loadMemberPermissions, recordBusinessSale, signOut, supabase, upsertAttendanceRecord, upsertCloudRows, uploadProof, type AttendanceRecord, type CloudStore, type StaffPermissions, type StaffStatusLog, type StoreStaff } from "@/lib/supabase";
import { dashboardPathForRole, type BusinessRole } from "@/lib/roleAccess";
import CustomerActionSheet, { CustomerActionCard, type CustomerInquiry, type CustomerSale } from "@/components/CustomerActionCard";
import LiveCameraCapture from "@/components/LiveCameraCapture";
import ManualInventoryEntry, { type ManualInventoryItem } from "@/components/ManualInventoryEntry";
import StaffShiftReport from "@/components/StaffShiftReport";
import SalesWorkspace, { type ManualSaleInput, type NewPhotoSaleItem } from "@/components/SalesWorkspace";
import { compressInventoryPhoto } from "@/lib/inventoryPhoto";
import { trpc } from "@/lib/trpc";

type Tab = "today" | "inventory" | "sales" | "inquiries" | "visual" | "report";
type Sale = { id: string; date: string; item: string; quantity: number; amount: number; payment: "Cash" | "Transfer" | "POS" | "Debt"; staff: string; staff_id?: string; inventory_id?: string; customer?: string; phone?: string };
type Product = { id: string; name: string; size?: string; category?: string; colour?: string; price: number; quantity: number; image?: string; sku?: string; location?: string; notes?: string; added_by?: string };
type Inquiry = CustomerInquiry & { sale_id?: string };
type StatusRow = StaffStatusLog;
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
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [statuses, setStatuses] = useState<StatusRow[]>([]);
  const [actionOpen, setActionOpen] = useState(false);
  const [cameraAction, setCameraAction] = useState<"check_in" | "on_break" | "on_duty" | "off_duty" | null>(null);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [statusLogError, setStatusLogError] = useState("");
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
        setAttendance(JSON.parse(localStorage.getItem(`storetally-${selected.id}-attendance`) || "[]") as AttendanceRecord[]);
        setStatuses(JSON.parse(localStorage.getItem(`storetally-${selected.id}-statuses`) || "[]") as StatusRow[]);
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
    const [saleRows, inventoryRows, inquiryRows, attendanceRows] = await Promise.all([
      loadCloudRows<Sale>("sales", storeId),
      loadCloudRows<Product>("inventory", storeId),
      loadCloudRows<Inquiry>("inquiries", storeId).catch(() => []),
      listAttendanceRecords(storeId),
    ]);
    let statusRows: StatusRow[] = [];
    try {
      statusRows = await listStaffStatusLogs(storeId);
      setStatusLogError("");
    } catch (error) {
      console.error("StoreTally staff status logs load failed", error);
      setStatusLogError(error instanceof Error ? error.message : "Could not load staff status logs.");
    }
    setSales(saleRows); setProducts(inventoryRows); setInquiries(inquiryRows); setAttendance(attendanceRows); setStatuses(statusRows);
  };

  const mySales = useMemo(() => sales.filter((sale) => sale.staff_id === staff?.id || (!sale.staff_id && Boolean(profileName) && sale.staff === profileName)), [sales, staff, profileName]);
  const todayMySales = useMemo(() => mySales.filter((sale) => sale.date === today()), [mySales]);
  const myStatus = statuses.find((row) => (row as any).staff_id === staff?.id)?.status || "off_duty";
  const statusLabel = myStatus === "on_duty" ? "On Duty" : myStatus === "on_break" ? "On Break" : myStatus === "absent" ? "Absent" : "Off Duty";

  const logStatus = async (status: StatusRow["status"], cash?: number, proofPath?: string) => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    const row = { store_id: store.id, staff_id: staff.id, status, cash_handled: cash ?? null, proof_path: proofPath || null };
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
        const nextAttendance = [record, ...existing.filter((row) => row.staff_id !== staff.id || row.work_date !== record.work_date)] as AttendanceRecord[];
        setAttendance(nextAttendance);
        localStorage.setItem(key, JSON.stringify(nextAttendance));
      }
      await logStatus("on_duty", undefined, proofPath);
      toast.success("Checked in with live selfie");
    } catch (error) {
      toast.error("Check-in failed", { description: error instanceof Error ? error.message : "Could not save your check-in and selfie." });
    } finally {
      setCheckInBusy(false);
    }
  };
  const transitionWithSelfie = async (file: File, status: "on_break" | "on_duty" | "off_duty") => {
    if (!store || !staff || checkInBusy) return;
    setCheckInBusy(true);
    try {
      const proofPath = supabase ? await uploadProof(store.id, file, "attendance") : await fileAsDataUrl(file);
      const cashInput = status === "off_duty" ? window.prompt("Cash you handled today? (optional)") : null;
      const cash = cashInput?.trim() ? Number(cashInput) : undefined;
      if (cashInput?.trim() && (!Number.isFinite(cash) || cash! < 0)) throw new Error("Enter a valid cash amount.");
      const checkedAt = new Date();
      const record = attendance.find((row) => row.staff_id === staff.id && row.work_date === checkedAt.toISOString().slice(0, 10));

      if (status === "off_duty") {
        if (supabase) {
          await upsertAttendanceRecord({
            store_id: store.id,
            staff_id: staff.id,
            work_date: checkedAt.toISOString().slice(0, 10),
            check_out_at: checkedAt.toISOString(),
            check_out_proof_path: proofPath,
            status: "checked_out",
          });
        } else {
          const next = attendance.map((row) => row.id === record?.id ? {
            ...row,
            check_out_at: checkedAt.toISOString(),
            check_out_proof_path: proofPath,
            status: "checked_out" as const,
          } : row);
          setAttendance(next);
          localStorage.setItem(`storetally-${store.id}-attendance`, JSON.stringify(next));
        }
      }

      await logStatus(status, cash, proofPath);
      toast.success(status === "off_duty" ? "Checked out with selfie" : status === "on_break" ? "Break started with selfie" : "Back from break with selfie");
    } catch (error) {
      toast.error("Could not save shift update", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setCheckInBusy(false);
    }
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
    if (!product || !Number.isInteger(sale.quantity) || sale.quantity < 1 || product.quantity < sale.quantity) {
      throw new Error("This item no longer has enough stock. Refresh and try again.");
    }
    if (!Number.isFinite(sale.amount) || sale.amount < 0) throw new Error("Enter a valid sale amount.");
    const result = supabase
      ? await recordBusinessSale({
        storeId: store.id,
        saleId: sale.id,
        inventoryId: product.id,
        quantity: sale.quantity,
        unitPrice: sale.amount / sale.quantity,
        payment: sale.payment,
        customer: sale.customer,
        phone: sale.phone,
      })
      : { itemName: product.name, saleAmount: sale.amount, stockLeft: product.quantity - sale.quantity, inventoryId: product.id };
    const savedSale: Sale = {
      id: sale.id,
      date: sale.date,
      item: result.itemName,
      quantity: sale.quantity,
      amount: result.saleAmount,
      payment: sale.payment,
      staff: staff.name,
      staff_id: staff.id,
      inventory_id: result.inventoryId,
      customer: sale.customer,
      phone: sale.phone,
    };
    const updatedProduct = { ...product, quantity: result.stockLeft };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([savedSale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(products.map((item) => item.id === product.id ? updatedProduct : item)));
    }
    setSales((rows) => [savedSale, ...rows]);
    setProducts((rows) => rows.map((item) => item.id === product.id ? updatedProduct : item));
  };
  const commitSmartSale = async (inventoryId: string | null, newItem?: NewPhotoSaleItem) => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    if (!staffPermissions.can_record_sales) throw new Error("Your owner has disabled sales recording for staff.");
    if (newItem && !staffPermissions.can_add_inventory) throw new Error("Your owner has disabled inventory updates for staff.");

    const saleId = crypto.randomUUID();
    let product: Product;
    let result: { itemName: string; saleAmount: number; stockLeft: number; inventoryId: string };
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
      result = supabase
        ? await recordBusinessSale({ storeId: store.id, saleId, payment: "Cash", quantity: 1, unitPrice: newItem.price, newInventory: product })
        : { itemName: product.name, saleAmount: product.price, unitPrice: product.price, stockLeft: product.quantity - 1, inventoryId: id };
    } else {
      if (!inventoryId) throw new Error("Choose an inventory item first.");
      const current = products.find((item) => item.id === inventoryId);
      if (!current) throw new Error("This item is no longer in this store's inventory.");
      if (!Number.isInteger(Number(current.quantity)) || Number(current.quantity) < 1) throw new Error("Out of Stock");
      product = current;
      result = supabase
        ? await recordBusinessSale({ storeId: store.id, saleId, payment: "Cash", quantity: 1, inventoryId })
        : { itemName: current.name, saleAmount: Number(current.price), unitPrice: Number(current.price), stockLeft: current.quantity - 1, inventoryId: current.id };
    }
    const savedProduct = { ...product, name: result.itemName, quantity: result.stockLeft };

    const sale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: 1,
      amount: result.saleAmount,
      payment: "Cash",
      staff: staff.name,
      staff_id: staff.id,
      inventory_id: result.inventoryId,
    };
    setSales((rows) => [sale, ...rows]);
    setProducts((rows) => newItem
      ? [savedProduct, ...rows]
      : rows.map((item) => item.id === product.id ? savedProduct : item));
    if (!supabase) {
      const nextProducts = newItem
        ? [savedProduct, ...products]
        : products.map((item) => item.id === product.id ? savedProduct : item);
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([sale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(nextProducts));
    }
    toast.success("Sale recorded and inventory updated.", { description: `${result.itemName} · ${result.stockLeft} left` });
  };

  const commitManualSale = async (saleInput: ManualSaleInput) => {
    if (!store || !staff) throw new Error("Staff session is unavailable.");
    if (!staffPermissions.can_record_sales) throw new Error("Your owner has disabled sales recording for staff.");
    const product = products.find((item) => item.id === saleInput.inventoryId);
    if (!product) throw new Error("This item is no longer in this store's inventory.");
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
    const savedSale: Sale = {
      id: saleId,
      date: today(),
      item: result.itemName,
      quantity: saleInput.quantity,
      amount: result.saleAmount,
      payment: saleInput.payment,
      staff: staff.name,
      staff_id: staff.id,
      inventory_id: result.inventoryId,
      customer: saleInput.customer,
      phone: saleInput.phone,
    };
    const updatedProduct = { ...product, quantity: result.stockLeft };
    if (!supabase) {
      localStorage.setItem(`storetally-${store.id}-sales`, JSON.stringify([savedSale, ...sales]));
      localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify(products.map((item) => item.id === product.id ? updatedProduct : item)));
    }
    setSales((rows) => [savedSale, ...rows]);
    setProducts((rows) => rows.map((item) => item.id === product.id ? updatedProduct : item));
    toast.success("Sale recorded and inventory updated.");
  };

  if (!store || !staff) return <main className="auth-page"><section className="auth-card"><p className="muted">Loading staff dashboard…</p></section></main>;
  return <main className="dashboard-shell">
    <header className="dashboard-header"><div><p className="eyebrow">STAFF DASHBOARD</p><h1>{store.name}</h1></div><button className="icon-button" title="Sign out" onClick={async () => { await signOut(); localStorage.removeItem("storetally_current_session"); localStorage.removeItem("current_store_id"); navigate("/"); }}><LogOut size={18} /></button></header>
    <nav className="dashboard-tabs">{([
      ["today", Clock3, "My Today"], ["inventory", Box, "Inventory"], ["sales", DollarSign, "Sales"], ["inquiries", ShoppingBag, "Inquiries"], ["visual", Camera, "Visual Check"],
    ] as const).map(([id, Icon, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}><Icon size={16} /><span>{label}</span></button>)}
      {staffPermissions.can_view_reports && <button className={tab === "report" ? "active" : ""} onClick={() => setTab("report")}><FileText size={16} /><span>Reports</span></button>}
    </nav>
    <div className="dashboard-content">
      {tab === "today" && <section>
        <div className="page-heading"><div><p className="eyebrow">{new Date().toLocaleDateString()}</p><h1>Hello, {profileName}</h1></div></div>
        <div className="metric-grid"><div className="metric-card"><span>MY SALES TODAY</span><strong>{naira(todayMySales.reduce((sum, row) => sum + row.amount, 0), store.currency_code || "NGN")}</strong></div><div className="metric-card"><span>MY ITEMS SOLD</span><strong>{todayMySales.reduce((sum, row) => sum + row.quantity, 0)}</strong></div><div className="metric-card"><span>MY STATUS</span><strong>{statusLabel}</strong></div></div>
        <section className="panel"><div className="panel-head"><h2>Shift status</h2><span>{statusLabel}</span></div>{statusLogError && <p className="manager-inline-note" role="status">{statusLogError}</p>}{myStatus === "off_duty" || myStatus === "absent" ? <button className="primary-button full-button" disabled={checkInBusy} onClick={() => setCameraAction("check_in")}>{checkInBusy ? "Saving shift update…" : "Check In - Start Duty"}</button> : myStatus === "on_break" ? <div className="button-row"><button className="primary-button" disabled={checkInBusy} onClick={() => setCameraAction("on_duty")}>Return from break · selfie</button><button className="outline-button" disabled={checkInBusy} onClick={() => setCameraAction("off_duty")}>Check Out · selfie</button></div> : <div className="button-row"><button className="outline-button" disabled={checkInBusy} onClick={() => setCameraAction("on_break")}>Go on break · selfie</button><button className="primary-button" disabled={checkInBusy} onClick={() => setCameraAction("off_duty")}>Check Out · selfie</button></div>}</section>
        <button className="primary-button full-button" onClick={async () => { try { const ids = await loadCloudRows<Sale>("sales", store.id); const expected = ids.filter((row) => row.date === today()).reduce((sum, row) => sum + row.amount, 0); const cash = window.prompt(`Cash Counted (${store.currency_code || "NGN"})`) || "0"; await supabase!.from("eod_reconciliations").upsert({ store_id: store.id, date: today(), staff_id: staff.id, expected_total: expected, cash_counted: Number(cash), transfer_total: 0, pos_total: 0, variance: Number(cash) - ids.filter((row) => row.date === today() && row.payment === "Cash").reduce((sum, row) => sum + row.amount, 0), notes: "" }, { onConflict: "store_id,date" }); toast.success("End of day saved"); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save EOD"); } }}><Check size={16} /> End of Day</button>
      </section>}
      {tab === "inventory" && <StaffInventory store={store} staff={staff} products={products} setProducts={setProducts} canAddInventory={staffPermissions.can_add_inventory} />}
      {tab === "sales" && <SalesWorkspace
        store={store}
        sales={mySales}
        products={products}
        canReadSales
        canReadInventory
        canRecordSales={staffPermissions.can_record_sales}
        canAddInventory={staffPermissions.can_add_inventory}
        onManualSale={commitManualSale}
        onPhotoSale={async (inventoryId, newItem) => { await commitSmartSale(inventoryId, newItem); }}
      />}
      {tab === "inquiries" && <StaffInquiries
        inquiries={inquiries}
        onOpenAction={() => setActionOpen(true)}
      />}
      {tab === "visual" && <VisualCheck store={store} staff={staff} />}
      {tab === "report" && staffPermissions.can_view_reports && <><StaffReports sales={mySales} currencyCode={store.currency_code || "NGN"} /><StaffShiftReport staff={staff ? [staff] : []} attendance={attendance} statusLogs={statuses} staffId={staff?.id} /></>}
    </div>
    {actionOpen && <CustomerActionSheet onClose={() => setActionOpen(false)} store={store} staffName={staff.name} staffId={staff.id} products={products} onSaveInquiry={saveCustomerInquiry} onSaveSale={saveCustomerSale} allowSale={staffPermissions.can_record_sales} />}
    {cameraAction && <LiveCameraCapture
      title={cameraAction === "check_in" ? "Check in selfie" : cameraAction === "on_break" ? "Break start selfie" : cameraAction === "on_duty" ? "Return from break selfie" : "Check out selfie"}
      unavailableMessage="A live camera selfie is required for this shift update."
      requireUserFacingCamera
      onConfirm={(file) => {
        if (cameraAction === "check_in") void checkInWithSelfie(file);
        else void transitionWithSelfie(file, cameraAction);
      }}
      onClose={() => setCameraAction(null)}
    />}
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
  const [photo, setPhoto] = useState("");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"shelf" | "individual">("shelf");
  const [aiBusy, setAiBusy] = useState(false);
  const [form, setForm] = useState({ name: "", category: "Dress", size: "", colour: "", price: "", qty: "1", sku: "", location: "", notes: "" });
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
      const suggestion = await analyzeClothing.mutateAsync({ imageDataUrl, mode: "shelf" });
      setForm((old) => ({ ...old, name: suggestion.name, category: suggestion.category, size: suggestion.size === "Unknown" ? "" : suggestion.size, colour: suggestion.colour === "Unknown" ? "" : suggestion.colour, price: suggestion.price === null ? old.price : String(suggestion.price), qty: String(suggestion.quantity), notes: suggestion.notes }));
      toast.success("AI suggestions ready", { description: "Review the prefilled details; add a price if no tag was readable." });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The AI service is unavailable. You can enter the item details manually.";
      toast.error(message.includes("Photo is too large") ? message : "Could not analyze this photo", { description: message.includes("Photo is too large") ? undefined : message });
    } finally {
      setAiBusy(false);
    }
  };
  const saveShelfItem = async () => {
    if (!canAddInventory) return toast.error("Your owner has disabled inventory updates for staff.");
    if (!form.name.trim()) return toast.error("Item name is required");
    const item: Product = { id: crypto.randomUUID(), name: form.name, category: form.category, size: form.size, colour: form.colour, price: Number(form.price || 0), quantity: Number(form.qty || 1), sku: form.sku, location: form.location, notes: form.notes, image: photo, added_by: staff.name };
    if (supabase) await upsertCloudRows("inventory", store.id, [item]);
    else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...products]));
    setProducts((rows) => [item, ...rows]);
    toast.success("Item added - owner can see it now");
  };
  const saveIndividualItem = async (item: ManualInventoryItem) => {
    if (!canAddInventory) throw new Error("Your owner has disabled inventory updates for staff.");
    if (supabase) await upsertCloudRows("inventory", store.id, [item]);
    else localStorage.setItem(`storetally-${store.id}-inventory`, JSON.stringify([item, ...products]));
    setProducts((rows) => [item, ...rows]);
  };
  const list = products.filter((item) => !search || `${item.name} ${item.colour} ${item.sku}`.toLowerCase().includes(search.toLowerCase()));

  return <>
    <div className="page-heading"><div><p className="eyebrow">INVENTORY</p><h1>Inventory</h1></div></div>
    {!canAddInventory && <section className="panel"><p className="muted">Your owner has disabled inventory updates for staff.</p></section>}
    <div className="mode-toggle">
      <button type="button" className={mode === "shelf" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("shelf")}><Camera size={16} /> Shelf Snap</button>
      <button type="button" className={mode === "individual" ? "active" : ""} disabled={aiBusy || !canAddInventory} onClick={() => setMode("individual")}><Box size={16} /> Individual Snap</button>
    </div>
    {mode === "individual" ? <ManualInventoryEntry store={store} addedBy={staff.name} disabled={!canAddInventory} onSave={saveIndividualItem} /> : <section className="panel">
      <label className="upload-box"><input type="file" accept="image/*" capture="environment" disabled={aiBusy || !canAddInventory} onChange={(event) => { void savePhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /><Camera size={22} /><strong>{aiBusy ? "Preparing photo and analyzing…" : "Take or upload shelf photo"}</strong><small>{aiBusy ? "Large photos are resized before analysis" : "AI suggests shelf item details for review"}</small></label>
      {photo && <img className="photo-preview" src={photo} alt="Inventory shelf snap" />}
      <div className="form-grid">{([["name","Name"],["category","Category"],["size","Size"],["colour","Colour"],["price","Selling Price"],["qty","Qty"],["sku","SKU"],["location","Shelf Location"]] as [string,string][]).map(([key,label]) => <label key={key}><span>{label}</span><input disabled={!canAddInventory} type={["price","qty"].includes(key) ? "number" : "text"} value={(form as any)[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}</div>
      <button className="primary-button full-button" disabled={!canAddInventory} onClick={() => void saveShelfItem()}><Check size={15} /> Save Shelf Item</button>
    </section>}
    <section className="panel"><div className="history-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search inventory" /></div>{list.map((item) => <div className="inventory-row" key={item.id}>{item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><small>{item.size} · {item.colour} · {naira(item.price, store.currency_code || "NGN")} · Qty {item.quantity}</small>{item.added_by && <small>Added by {item.added_by}</small>}</div></div>)}</section>
  </>;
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
